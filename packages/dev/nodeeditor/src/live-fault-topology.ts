import { isIntegrable } from "spikypanda-core";
import type { IChannel, IOlink, IRuntimeNode, Session } from "spikypanda-core";
import type { GraphViewer } from "./components/graph-viewer";
import type { Connection } from "./connection";
import { isRuntimeChannel, materializeConnectionLink } from "./link-model";
import type { NodeUI } from "./node-ui";
import type { Port } from "./port";

type FaultNode = IRuntimeNode & {
    applyTo?: unknown;
    faultOutputTargets?: unknown;
    inputPorts?: ReadonlyArray<{ slot: string | number }>;
};

interface Endpoints {
    from: IRuntimeNode;
    to: IRuntimeNode;
}

function runtimeNode(node: NodeUI): IRuntimeNode | undefined {
    const data = node.item?.data as Partial<IRuntimeNode> | null | undefined;
    return data && typeof data.fire === "function" && typeof data.add === "function" && typeof data.opsc === "function" ? (data as IRuntimeNode) : undefined;
}

function isFaultNode(node: IRuntimeNode): boolean {
    const fault = node as FaultNode;
    return typeof fault.applyTo === "function" || (fault.faultOutputTargets !== null && typeof fault.faultOutputTargets === "object");
}

function canAddLive(node: IRuntimeNode): boolean {
    const descriptor = node as IRuntimeNode & { buildStateView?: unknown; toSolverDescriptor?: unknown; nodes?: unknown; links?: unknown };
    return (
        !isIntegrable(node) &&
        typeof descriptor.buildStateView !== "function" &&
        typeof descriptor.toSolverDescriptor !== "function" &&
        !(Array.isArray(descriptor.nodes) && Array.isArray(descriptor.links))
    );
}

function isFaultConnection(conn: Connection, endpoints: Endpoints): boolean {
    if (isFaultNode(endpoints.from) || isFaultNode(endpoints.to)) return true;
    const declarations = (endpoints.to as FaultNode).inputPorts;
    return /^fault_\d+$/.test(conn.to.name) && Array.isArray(declarations) && declarations.some((port) => port && /^fault_\d+$/.test(String(port.slot)));
}

/**
 * Own the runtime cables of a running viewer and reconcile its fault branches.
 * The bootstrap's other nodes and cables remain fixed. Call between traversals;
 * existing model state, solvers, time, and analyzer history belong to the session.
 */
export class LiveFaultTopology {
    private readonly _fixedNodes: ReadonlyArray<IRuntimeNode>;
    private readonly _fixedConnections = new Map<Connection, IOlink>();
    private readonly _unmappedLinks: ReadonlyArray<IChannel>;
    private _connections: Map<Connection, IOlink>;
    private _disposed = false;

    public constructor(
        private readonly _viewer: GraphViewer,
        private readonly _session: Session,
        connectionLinks: ReadonlyMap<Connection, IOlink>
    ) {
        this._connections = new Map(connectionLinks);
        this._fixedNodes = [..._session.graph.nodes].filter((node) => !isFaultNode(node) || !canAddLive(node));
        const endpoints = this._endpoints();
        for (const [conn, link] of connectionLinks) {
            const ends = endpoints.get(conn);
            if (!ends || !isFaultConnection(conn, ends)) this._fixedConnections.set(conn, link);
        }
        const mapped = new Set(connectionLinks.values());
        this._unmappedLinks = (_session.graph.links as ReadonlyArray<IChannel>).filter((link) => !mapped.has(link));
    }

    public reconcile(): void {
        if (this._disposed) return;
        const endpoints = this._endpoints();
        const nodes = new Set(this._fixedNodes);
        const eligible = (node: IRuntimeNode): boolean => nodes.has(node) || canAddLive(node);
        for (const node of this._viewer.nodes) {
            const data = runtimeNode(node);
            if (data && isFaultNode(data) && eligible(data)) nodes.add(data);
        }
        const desired = new Set<Connection>();
        for (const [conn, ends] of endpoints) {
            if (conn.linkKind === "config" || !isFaultConnection(conn, ends) || !eligible(ends.from) || !eligible(ends.to)) continue;
            nodes.add(ends.from);
            nodes.add(ends.to);
            desired.add(conn);
        }
        // New helpers are admitted only upstream of an admitted fault branch.
        // Existing main nodes never gain unrelated incoming cables mid-run.
        const fixed = new Set(this._fixedNodes);
        let changed = true;
        while (changed) {
            changed = false;
            for (const [conn, ends] of endpoints) {
                if (conn.linkKind !== "data" || !nodes.has(ends.to) || fixed.has(ends.to) || !eligible(ends.from)) continue;
                desired.add(conn);
                if (!nodes.has(ends.from)) {
                    nodes.add(ends.from);
                    changed = true;
                }
            }
        }

        const nextConnections = new Map(this._fixedConnections);
        const created: IOlink[] = [];
        try {
            for (const conn of desired) {
                const ends = endpoints.get(conn)!;
                let link = this._connections.get(conn);
                if (!link) {
                    link = materializeConnectionLink({ typeId: conn.typeId, data: conn.item?.data }, conn.linkKind, ends.from, ends.to, conn.from.name, conn.to.name) ?? undefined;
                    if (!link) continue;
                    created.push(link);
                    if (conn.linkKind === "data" && !isRuntimeChannel(link)) throw new Error("A live fault data connection must implement IChannel.");
                }
                nextConnections.set(conn, link);
            }
            const nextData = new Set<IChannel>(this._unmappedLinks);
            for (const [conn, link] of nextConnections) {
                if (conn.linkKind === "data" && isRuntimeChannel(link)) nextData.add(link);
            }
            const nextLinks = [...this._session.graph.links].filter((link) => nextData.has(link)) as IChannel[];
            for (const link of nextData) if (!nextLinks.includes(link)) nextLinks.push(link);
            const nextNodes = [...this._session.graph.nodes].filter((node) => nodes.has(node));
            for (const node of nodes) if (!nextNodes.includes(node)) nextNodes.push(node);
            const currentNodes = this._session.graph.nodes;
            const currentLinks = this._session.graph.links;
            if (
                nextNodes.length !== currentNodes.length ||
                nextNodes.some((node, index) => node !== currentNodes[index]) ||
                nextLinks.length !== currentLinks.length ||
                nextLinks.some((link, index) => link !== currentLinks[index])
            ) {
                // Retired links must remain attached until Session has purged
                // their destination slots and remapped pending publications.
                this._session.reconcileTopology(nextNodes, nextLinks);
            }
        } catch (error) {
            this._disposeLinks(created);
            throw error;
        }
        const retained = new Set(nextConnections.values());
        const retired = [...this._connections.values()].filter((link) => !retained.has(link));
        this._connections = nextConnections;
        this._disposeLinks(retired);
    }

    /** Release all bootstrap and newly materialized cables exactly once. */
    public dispose(): void {
        if (this._disposed) return;
        this._disposed = true;
        this._disposeLinks([...this._connections.values(), ...this._unmappedLinks]);
        this._connections.clear();
    }

    private _endpoints(): Map<Connection, Endpoints> {
        const outputs = new Map<Port, IRuntimeNode>();
        const inputs = new Map<Port, IRuntimeNode>();
        for (const node of this._viewer.nodes) {
            const data = runtimeNode(node);
            if (!data) continue;
            for (const port of [...node.outputs, ...(node.controlOutputs ?? [])]) outputs.set(port, data);
            for (const port of [...node.inputs, ...(node.controlInputs ?? [])]) inputs.set(port, data);
        }
        const endpoints = new Map<Connection, Endpoints>();
        for (const conn of this._viewer.connections) {
            const from = outputs.get(conn.from);
            const to = inputs.get(conn.to);
            if (from && to) endpoints.set(conn, { from, to });
        }
        return endpoints;
    }

    private _disposeLinks(links: ReadonlyArray<IOlink>): void {
        for (const link of new Set(links)) {
            try {
                link.dispose();
            } catch {
                /* Continue releasing the remaining cables. */
            }
        }
    }
}
