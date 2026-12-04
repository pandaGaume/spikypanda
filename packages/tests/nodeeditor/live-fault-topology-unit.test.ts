import { FaultableNode, RuntimeGraph, RuntimeNode, Session } from "spikypanda-core";
import type { IChannel, IFaultContext, IOlink, IPortDescriptor, ISession } from "spikypanda-core";
import type { GraphViewer } from "../../dev/nodeeditor/src/components/graph-viewer";
import { deriveLinkKind } from "../../dev/nodeeditor/src/connection";
import type { Connection } from "../../dev/nodeeditor/src/connection";
import { materializeConnectionLink, isRuntimeChannel } from "../../dev/nodeeditor/src/link-model";
import { LiveFaultTopology } from "../../dev/nodeeditor/src/live-fault-topology";
import type { NodeUI } from "../../dev/nodeeditor/src/node-ui";
import type { Port } from "../../dev/nodeeditor/src/port";
import type { PortType } from "../../dev/nodeeditor/src/types";
import { DcMotorDynamicNode } from "../../dev/plugins/physics/src/electric/motor-dc/dynamic.node";
import { EccentricityFaultNode } from "../../dev/plugins/physics/src/mechanical/fault/eccentricity.node";
import { FaultModulatorNode } from "../../dev/plugins/physics/src/mechanical/fault/modulator.node";

class ConstantSource extends RuntimeNode {
    public resets = 0;
    public readonly inputPorts: ReadonlyArray<IPortDescriptor> = [];
    public readonly outputPorts: ReadonlyArray<IPortDescriptor> = [{ slot: "value", type: "float", optional: false }];
    public constructor(public value = 2) {
        super();
    }
    public override reset(): void {
        this.resets++;
    }
    public override fire(session: ISession): void {
        this.publishAll(session, "value", this.value);
    }
}

class Collector extends RuntimeNode {
    public resets = 0;
    public readonly history: number[] = [];
    public readonly inputPorts: ReadonlyArray<IPortDescriptor> = [{ slot: "value", type: "float", optional: true }];
    public readonly outputPorts: ReadonlyArray<IPortDescriptor> = [{ slot: "value", type: "float", optional: false }];
    public override reset(): void {
        this.resets++;
        this.history.length = 0;
    }
    public override fire(session: ISession): void {
        const value = this.consumeLatest(session, "value") as number;
        this.history.push(value);
        this.publishAll(session, "value", value);
    }
}

class FaultModel extends FaultableNode {
    public resets = 0;
    public tau = 0;
    public override reset(session: ISession): void {
        super.reset(session);
        this.resets++;
    }
    public override fire(session: ISession, t: number): void {
        super.fire(session, t);
        this.tau = this.getFault("tau");
    }
}

class OperatorFault extends RuntimeNode {
    public readonly inputPorts: ReadonlyArray<IPortDescriptor> = [];
    public readonly outputPorts: ReadonlyArray<IPortDescriptor> = [{ slot: "applyTo", type: "fault", optional: false }];
    public applyTo(_target: unknown, ctx: IFaultContext): void {
        ctx.accumulate("tau", 3);
    }
}

function node(data: RuntimeNode): NodeUI {
    const declared = data as RuntimeNode & { inputPorts?: ReadonlyArray<IPortDescriptor>; outputPorts?: ReadonlyArray<IPortDescriptor> };
    const ports = (values: ReadonlyArray<IPortDescriptor> | undefined, direction: "input" | "output"): Port[] =>
        (values ?? []).map((value) => ({ name: String(value.slot), type: (value.type ?? "any") as PortType, direction }) as Port);
    return {
        item: { data },
        inputs: ports(declared.inputPorts, "input"),
        outputs: ports(declared.outputPorts, "output"),
        controlInputs: ports(data.controlInputPorts, "input"),
        controlOutputs: ports(data.controlOutputPorts, "output"),
    } as unknown as NodeUI;
}

function connection(fromNode: NodeUI, toNode: NodeUI, fromName: string, toName: string): Connection {
    const from = fromNode.outputs.find((port) => port.name === fromName)!;
    let to = toNode.inputs.find((port) => port.name === toName);
    if (!to && /^fault_\d+$/.test(toName)) {
        to = { name: toName, type: "any", direction: "input" } as Port;
        toNode.inputs.push(to);
    }
    if (!from || !to) throw new Error("Missing test port");
    return { from, to, linkKind: deriveLinkKind(from.type, to.type), item: { data: undefined } } as unknown as Connection;
}

function fixture(initialNodes?: NodeUI[], initialConnections: Connection[] = []) {
    const source = new ConstantSource();
    const collector = new Collector();
    const model = new FaultModel();
    const sourceUi = node(source),
        collectorUi = node(collector),
        modelUi = node(model);
    const main = connection(sourceUi, collectorUi, "value", "value");
    const viewer = { nodes: initialNodes ?? [sourceUi, collectorUi, modelUi], connections: initialNodes ? initialConnections : [main] } as unknown as GraphViewer;
    const connectionLinks = new Map<Connection, IOlink>();
    const links: IChannel[] = [];
    for (const conn of viewer.connections) {
        const from = viewer.nodes.find((n) => n.outputs.includes(conn.from))!.item.data as RuntimeNode;
        const to = viewer.nodes.find((n) => n.inputs.includes(conn.to))!.item.data as RuntimeNode;
        const link = materializeConnectionLink(undefined, conn.linkKind, from, to, conn.from.name, conn.to.name)!;
        connectionLinks.set(conn, link);
        if (isRuntimeChannel(link)) links.push(link);
    }
    const session = new Session(
        new RuntimeGraph(
            viewer.nodes.map((n) => n.item.data as RuntimeNode),
            links,
            "dynamic"
        )
    );
    const topology = new LiveFaultTopology(viewer, session, connectionLinks);
    return { viewer, session, topology, source, collector, model, modelUi, main, connectionLinks };
}

function modulator(): FaultModulatorNode {
    const fault = new FaultModulatorNode();
    fault.frequencyHz = 0;
    fault.amplitude = 2;
    fault.phase = Math.PI / 2;
    return fault;
}

describe("LiveFaultTopology", () => {
    test("adds a real numeric torque fault without resetting retained state, clock, or history", () => {
        const f = fixture();
        f.session.run(1);
        const state = f.session.nodeStateOf(f.model);
        const history = f.collector.history;
        const main = f.session.graph.links[0];
        const fault = modulator(),
            faultUi = node(fault);
        f.viewer.nodes.push(faultUi);
        f.viewer.connections.push(connection(faultUi, f.modelUi, "outputSignal", "fault_1"));
        const reconcile = jest.spyOn(f.session, "reconcileTopology");
        f.topology.reconcile();
        f.topology.reconcile();
        expect(reconcile).toHaveBeenCalledTimes(1);
        expect(f.session.currentTick).toBe(1);
        expect(f.session.tickIndex).toBe(1);
        expect(f.session.nodeStateOf(f.model)).toBe(state);
        expect(f.session.graph.links[0]).toBe(main);
        expect(f.collector.history).toBe(history);
        expect(history).toEqual([2]);
        expect(f.model.resets).toBe(1);
        f.session.run(2);
        expect(f.model.tau).toBe(2);
        expect(history).toEqual([2, 2]);
        f.topology.dispose();
    });

    test("removes a fault cable and then its node while leaving the main cable and history live", () => {
        const f = fixture(),
            fault = modulator(),
            faultUi = node(fault);
        const wire = connection(faultUi, f.modelUi, "outputSignal", "fault_1");
        f.viewer.nodes.push(faultUi);
        f.viewer.connections.push(wire);
        f.topology.reconcile();
        f.session.run(1);
        expect(f.model.tau).toBe(2);
        const faultLink = f.session.graph.links[1];
        const dispose = jest.spyOn(faultLink, "dispose");
        f.viewer.connections.splice(f.viewer.connections.indexOf(wire), 1);
        f.topology.reconcile();
        f.session.run(2);
        expect(dispose).toHaveBeenCalledTimes(1);
        expect(f.model.tau).toBe(0);
        expect(f.session.nodeStateOf(f.model)?.inputBuffers?.has("fault_1")).toBe(false);
        f.viewer.nodes.splice(f.viewer.nodes.indexOf(faultUi), 1);
        f.topology.reconcile();
        expect(f.session.nodeStateOf(fault)).toBeUndefined();
        expect(f.collector.history).toEqual([2, 2]);
        f.topology.dispose();
        expect(dispose).toHaveBeenCalledTimes(1);
    });

    test("adds and detaches ApplyTo operators exactly once", () => {
        const f = fixture(),
            fault = new OperatorFault(),
            faultUi = node(fault);
        const wire = connection(faultUi, f.modelUi, "applyTo", "fault_1");
        f.viewer.nodes.push(faultUi);
        f.viewer.connections.push(wire);
        f.topology.reconcile();
        f.topology.reconcile();
        f.session.run(1);
        expect(f.model.tau).toBe(3);
        expect(f.model.opsc().filter((link) => link.type === "applyTo")).toHaveLength(1);
        expect(f.session.graph.links).toHaveLength(1);
        f.viewer.connections.splice(f.viewer.connections.indexOf(wire), 1);
        f.topology.reconcile();
        expect(f.model.opsc().filter((link) => link.type === "applyTo")).toHaveLength(0);
        f.session.run(2);
        expect(f.model.tau).toBe(0);
        f.topology.dispose();
    });

    test("schedules a newly added legacy D4 source while preserving its DC incompatibility", () => {
        const dc = new DcMotorDynamicNode(),
            dcUi = node(dc),
            f = fixture([dcUi]);
        const d4 = new EccentricityFaultNode(),
            d4Ui = node(d4);
        d4.severity = 1;
        const fire = jest.spyOn(d4, "fire");
        f.viewer.nodes.push(d4Ui);
        f.viewer.connections.push(connection(d4Ui, dcUi, "flux", "fault_1"));
        f.topology.reconcile();
        f.session.run(1);
        expect(fire).toHaveBeenCalledTimes(1);
        expect(d4.flux_delta).toBe(0.5);
        expect(dc.fluxModulation).toBe(0);
        f.topology.dispose();
    });

    test("admits new upstream helpers for numeric faults and keeps unrelated edits outside the live graph", () => {
        const f = fixture(),
            fault = modulator(),
            faultUi = node(fault),
            helper = new Collector(),
            helperUi = node(helper),
            source = new ConstantSource(),
            sourceUi = node(source);
        const unrelated = new Collector(),
            unrelatedUi = node(unrelated);
        f.viewer.nodes.push(faultUi, helperUi, sourceUi, unrelatedUi);
        f.viewer.connections.push(
            connection(faultUi, f.modelUi, "outputSignal", "fault_1"),
            connection(helperUi, faultUi, "value", "amplitude"),
            connection(sourceUi, helperUi, "value", "value"),
            connection(sourceUi, unrelatedUi, "value", "value")
        );
        f.viewer.connections.splice(f.viewer.connections.indexOf(f.main), 1);
        f.topology.reconcile();
        f.session.run(1);
        expect(f.model.tau).toBe(2);
        expect(f.session.graph.nodes).toContain(helper);
        expect(f.session.graph.nodes).toContain(source);
        expect(f.session.graph.nodes).not.toContain(unrelated);
        expect(f.collector.history).toEqual([2]);
        f.topology.dispose();
    });

    test("keeps bootstrap main nodes even when removed from the editable viewer", () => {
        const f = fixture();
        f.viewer.nodes.splice(
            f.viewer.nodes.findIndex((n) => n.item.data === f.collector),
            1
        );
        f.viewer.connections.length = 0;
        f.topology.reconcile();
        f.session.run(1);
        expect(f.session.graph.nodes).toContain(f.collector);
        expect(f.collector.history).toEqual([2]);
        f.topology.dispose();
    });

    test("purges bootstrap fault channels before disposing them and owns all retained bootstrap links", () => {
        const fault = modulator(),
            faultUi = node(fault),
            model = new FaultModel(),
            modelUi = node(model);
        const wire = connection(faultUi, modelUi, "outputSignal", "fault_1");
        const f = fixture([faultUi, modelUi], [wire]),
            old = f.connectionLinks.get(wire)!;
        const dispose = jest.spyOn(old, "dispose");
        const original = f.session.reconcileTopology.bind(f.session);
        jest.spyOn(f.session, "reconcileTopology").mockImplementation((nodes, links) => {
            expect(old.ofin).toBe(model);
            expect(model.opsc()).toContain(old);
            original(nodes, links);
        });
        f.viewer.connections.length = 0;
        f.viewer.nodes.splice(f.viewer.nodes.indexOf(faultUi), 1);
        f.topology.reconcile();
        expect(dispose).toHaveBeenCalledTimes(1);
        expect(model.opsc()).not.toContain(old);
        f.topology.dispose();
        expect(dispose).toHaveBeenCalledTimes(1);

        const retained = fixture(),
            main = retained.connectionLinks.get(retained.main)!;
        const disposeMain = jest.spyOn(main, "dispose");
        retained.topology.dispose();
        retained.topology.dispose();
        retained.topology.reconcile();
        expect(disposeMain).toHaveBeenCalledTimes(1);
    });

    test("rolls back newly materialized links when session reconciliation rejects the edit", () => {
        const f = fixture(),
            fault = modulator(),
            faultUi = node(fault);
        f.viewer.nodes.push(faultUi);
        f.viewer.connections.push(connection(faultUi, f.modelUi, "outputSignal", "fault_1"));
        const reconcile = jest.spyOn(f.session, "reconcileTopology").mockImplementation(() => {
            throw new Error("Rejected topology");
        });
        expect(() => f.topology.reconcile()).toThrow("Rejected topology");
        expect(fault.onsc()).toHaveLength(0);
        expect(f.model.opsc()).toHaveLength(0);
        expect(f.source.onsc()).toHaveLength(1);
        reconcile.mockRestore();
        f.topology.reconcile();
        f.session.run(1);
        expect(f.model.tau).toBe(2);
        expect(fault.onsc()).toHaveLength(1);
        f.topology.dispose();
    });

    test.each(["integrable", "scene", "solver", "graph"])("does not hot-add a new %s descriptor through a fault branch", (kind) => {
        const f = fixture();
        const data = Object.assign(new ConstantSource(), { faultOutputTargets: { value: ["tau"] } });
        if (kind === "integrable") Object.assign(data, { stateSize: 1, gatherState: () => undefined, writeState: () => undefined, rhs: () => undefined });
        if (kind === "scene") Object.assign(data, { buildStateView: () => null });
        if (kind === "solver") Object.assign(data, { toSolverDescriptor: () => ({}) });
        if (kind === "graph") Object.assign(data, { nodes: [], links: [] });
        const ui = node(data);
        f.viewer.nodes.push(ui);
        f.viewer.connections.push(connection(ui, f.modelUi, "value", "fault_1"));
        f.topology.reconcile();
        expect(f.session.graph.nodes).not.toContain(data);
        expect(f.session.graph.links).toHaveLength(1);
        f.topology.dispose();
    });
});
