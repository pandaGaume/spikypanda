import { NodeRegistry, RuntimeNode } from "spikypanda-core";
import type { IConnectionEndpoint, IPortDescriptor } from "spikypanda-core";
import { GraphViewer } from "../../dev/nodeeditor/src/components/graph-viewer";
import type { Connection } from "../../dev/nodeeditor/src/connection";
import { DebugBus, type IDebugEntry } from "../../dev/nodeeditor/src/debug-bus";
import { UIItemBase } from "../../dev/nodeeditor/src/inspectable";
import type { NodeUI } from "../../dev/nodeeditor/src/node-ui";
import type { Port } from "../../dev/nodeeditor/src/port";
import type { NodeDef, PortDef } from "../../dev/nodeeditor/src/types";

const WARNING = "This input does not support the source's <custom-mode>.";

class ScalarSource extends RuntimeNode {
    public readonly inputPorts: ReadonlyArray<IPortDescriptor> = [];
    public readonly outputPorts: ReadonlyArray<IPortDescriptor> = [{ slot: "value", type: "float", optional: false }];
    public constructor(public compatible: boolean) { super(); }
}

class RestrictedTarget extends RuntimeNode {
    public readonly inputPorts: ReadonlyArray<IPortDescriptor> = [{ slot: "input", type: "float", optional: true }];
    public readonly outputPorts: ReadonlyArray<IPortDescriptor> = [];
    public validateInputConnection(source: IConnectionEndpoint): string | undefined {
        return (source.node as ScalarSource).compatible ? undefined : WARNING;
    }
}

class FakeElement {
    public readonly children: FakeElement[] = [];
    public parentElement: FakeElement | null = null;
    public className = "";
    public textContent = "";
    public hidden = false;
    private readonly attributes = new Map<string, string>();
    public readonly classList = {
        add: (...names: string[]) => { this.className = [...new Set([...this.className.split(" ").filter(Boolean), ...names])].join(" "); },
        remove: (...names: string[]) => { this.className = this.className.split(" ").filter((name) => !names.includes(name)).join(" "); },
    };
    public constructor(public readonly tagName: string) {}
    public appendChild(child: FakeElement): FakeElement {
        child.parentElement?.removeChild(child);
        this.children.push(child);
        child.parentElement = this;
        return child;
    }
    public removeChild(child: FakeElement): void {
        const index = this.children.indexOf(child);
        if (index >= 0) this.children.splice(index, 1);
        child.parentElement = null;
    }
    public replaceChildren(): void { for (const child of [...this.children]) this.removeChild(child); }
    public remove(): void { this.parentElement?.removeChild(this); }
    public setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
    public getAttribute(name: string): string | null { return this.attributes.get(name) ?? null; }
    public createSVGPoint(): { x: number; y: number } { return { x: 0, y: 0 }; }
    public getScreenCTM(): null { return null; }
}

interface HarnessState {
    nodes: NodeUI[];
    connections: Connection[];
    host: HTMLElement;
    viewport: HTMLDivElement;
    svg: SVGSVGElement;
    currentProfile: { connectionStroke: string };
    dashboard: null;
    selectedNodes: Set<NodeUI>;
    onConnectionAdded: null;
    onConnectionRemoved: null;
    onSelectionChanged: null;
    addNode(def: NodeDef, x?: number, y?: number): NodeUI;
}

function viewerHarness() {
    const viewer = Object.create(GraphViewer.prototype) as GraphViewer;
    const state = viewer as unknown as HarnessState;
    const host = new FakeElement("DIV");
    const viewport = host.appendChild(new FakeElement("DIV"));
    viewport.className = "ne-viewport";
    const svg = viewport.appendChild(new FakeElement("SVG"));
    state.host = host as unknown as HTMLElement;
    state.viewport = viewport as unknown as HTMLDivElement;
    state.svg = svg as unknown as SVGSVGElement;
    state.nodes = [];
    state.connections = [];
    state.dashboard = null;
    state.selectedNodes = new Set();
    state.currentProfile = { connectionStroke: "#fff" };
    state.onConnectionAdded = null;
    state.onConnectionRemoved = null;
    state.onSelectionChanged = null;
    let nodeIndex = 0;
    state.addNode = (def, x = 0, y = 0) => {
        const port = (definition: Omit<PortDef, "direction">, direction: "input" | "output"): Port => ({
            ...definition, direction, getCenter: () => ({ x: 0, y: 0 }),
        }) as Port;
        const node = {
            id: `test_${nodeIndex++}`, label: def.label, typeId: def.typeId, x, y,
            anchors: [{ x, y }], item: new UIItemBase(def.data),
            inputs: def.inputs.map((p) => port(p, "input")),
            outputs: def.outputs.map((p) => port(p, "output")),
            controlInputs: (def.controlInputs ?? []).map((p) => port(p, "input")),
            controlOutputs: (def.controlOutputs ?? []).map((p) => port(p, "output")),
            getAllPorts(this: NodeUI): Port[] { return [...this.inputs, ...this.outputs, ...this.controlInputs, ...this.controlOutputs]; },
            setAnchorPosition(): void {},
            dispose(): void {},
        } as unknown as NodeUI;
        state.nodes.push(node);
        return node;
    };
    const panel = () => host.children.find((child) => child.className === "ne-connection-warnings");
    const warningItems = () => panel()?.children.flatMap((child) => child.tagName === "UL" ? child.children : []) ?? [];
    return { viewer, host, viewport, panel, warningItems };
}

function nodeRegistry(): NodeRegistry {
    const registry = new NodeRegistry();
    for (const compatible of [false, true]) {
        registry.register(compatible ? "Test:good" : "Test:bad", () => new ScalarSource(compatible), {
            label: compatible ? "Good source" : "Bad source", inputPorts: [],
            outputPorts: [{ slot: "value", type: "float", optional: false }],
        });
    }
    registry.register("Test:target", () => new RestrictedTarget(), {
        label: "Target", inputPorts: [{ slot: "input", type: "float", optional: true }], outputPorts: [],
    });
    registry.register("Test:matrix", () => new RuntimeNode(), {
        label: "Matrix target", inputPorts: [{ slot: "input", type: "matrix44", optional: true }], outputPorts: [],
    });
    return registry;
}

function addRegistered(viewer: GraphViewer, registry: NodeRegistry, type: string, label?: string): NodeUI {
    const meta = registry.meta(type)!;
    return viewer.addNode({
        label: label ?? meta.label, typeId: type, data: registry.create(type),
        inputs: meta.inputPorts.map((p) => ({ name: String(p.slot), type: p.type as PortDef["type"] })),
        outputs: meta.outputPorts.map((p) => ({ name: String(p.slot), type: p.type as PortDef["type"] })),
    });
}

let previousDocument: PropertyDescriptor | undefined;
beforeEach(() => {
    previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    Object.defineProperty(globalThis, "document", { configurable: true, value: {
        createElement: (tag: string) => new FakeElement(tag.toUpperCase()),
        createElementNS: (_namespace: string, tag: string) => new FakeElement(tag.toUpperCase()),
    } });
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
    if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
    else delete (globalThis as unknown as { document?: Document }).document;
    jest.restoreAllMocks();
});

describe("GraphViewer connection warnings", () => {
    test("a typed data connection with a model warning remains connected and has a visible diagnostic", () => {
        const harness = viewerHarness();
        const registry = nodeRegistry();
        const source = addRegistered(harness.viewer, registry, "Test:bad");
        const target = addRegistered(harness.viewer, registry, "Test:target");
        const connection = harness.viewer.connect(source.outputs[0], target.inputs[0])!;

        expect(connection.linkKind).toBe("data");
        expect(harness.viewer.connections).toContain(connection);
        expect(harness.viewer.connectionWarnings.get(connection)?.join(" ")).toContain(WARNING);
        const descriptor = Object.getOwnPropertyDescriptor(GraphViewer.prototype, "connectionWarnings")!;
        expect(descriptor.get).toBeDefined();
        expect(descriptor.set).toBeUndefined();
        expect(harness.panel()?.getAttribute("role")).toBe("status");
        expect(harness.panel()?.hidden).toBe(false);
        expect(harness.panel()?.parentElement).toBe(harness.host);
        expect(harness.panel()?.parentElement).not.toBe(harness.viewport);
        expect(harness.warningItems()[0].textContent).toContain("Bad source.value -> Target.input:");
        expect(harness.warningItems()[0].textContent).toContain(WARNING);
        expect(harness.warningItems()[0].children).toHaveLength(0);
    });

    test("valid connections have no warnings and an explicit rescan reflects model changes", () => {
        const harness = viewerHarness();
        const registry = nodeRegistry();
        const source = addRegistered(harness.viewer, registry, "Test:good");
        const target = addRegistered(harness.viewer, registry, "Test:target");
        const connection = harness.viewer.connect(source.outputs[0], target.inputs[0])!;
        expect(harness.viewer.connectionWarnings.size).toBe(0);

        (source.item.data as ScalarSource).compatible = false;
        harness.viewer.validateConnections();
        expect(harness.viewer.connectionWarnings.has(connection)).toBe(true);
        (source.item.data as ScalarSource).compatible = true;
        harness.viewer.validateConnections();
        expect(harness.viewer.connectionWarnings.size).toBe(0);
        expect(harness.panel()?.hidden).toBe(true);
    });

    test("removing one warned connection preserves the other warning, while clear removes all", () => {
        const harness = viewerHarness();
        const registry = nodeRegistry();
        const badA = addRegistered(harness.viewer, registry, "Test:bad", "Source A");
        const badB = addRegistered(harness.viewer, registry, "Test:bad", "Source B");
        const targetA = addRegistered(harness.viewer, registry, "Test:target", "Target A");
        const targetB = addRegistered(harness.viewer, registry, "Test:target", "Target B");
        const first = harness.viewer.connect(badA.outputs[0], targetA.inputs[0])!;
        const second = harness.viewer.connect(badB.outputs[0], targetB.inputs[0])!;
        expect(harness.viewer.connectionWarnings.size).toBe(2);

        harness.viewer.removeConnection(first);
        expect(harness.viewer.connectionWarnings.has(first)).toBe(false);
        expect(harness.viewer.connectionWarnings.has(second)).toBe(true);
        expect(harness.warningItems()).toHaveLength(1);
        expect(harness.warningItems()[0].textContent).toContain("Source B.value -> Target B.input");
        harness.viewer.clear();
        expect(harness.viewer.connections).toHaveLength(0);
        expect(harness.viewer.nodes).toHaveLength(0);
        expect(harness.viewer.connectionWarnings.size).toBe(0);
        expect(harness.panel()?.hidden).toBe(true);
    });

    test("loading a saved graph revalidates its connections against the restored models", () => {
        const registry = nodeRegistry();
        const original = viewerHarness();
        const source = addRegistered(original.viewer, registry, "Test:bad");
        const target = addRegistered(original.viewer, registry, "Test:target");
        original.viewer.connect(source.outputs[0], target.inputs[0]);
        const saved = original.viewer.save();
        const restored = viewerHarness();
        restored.viewer.load(saved, registry);

        expect(restored.viewer.connections).toHaveLength(1);
        expect(restored.viewer.connectionWarnings.size).toBe(1);
        const connection = restored.viewer.connections[0];
        expect(restored.viewer.connectionWarnings.get(connection)?.join(" ")).toContain(WARNING);
        expect(restored.warningItems()[0].textContent).toContain("Bad source.value -> Target.input");
        expect(restored.panel()?.hidden).toBe(false);
    });

    test("a rejected saved connection stays visible after later saved connections load successfully", () => {
        const registry = nodeRegistry();
        const original = viewerHarness();
        const source = addRegistered(original.viewer, registry, "Test:good");
        const matrix = addRegistered(original.viewer, registry, "Test:matrix");
        const target = addRegistered(original.viewer, registry, "Test:target");
        original.viewer.connect(source.outputs[0], target.inputs[0]);
        const saved = JSON.parse(original.viewer.save());
        saved.layout.connections.unshift({
            id: "rejected-saved-connection", fromNodeId: source.id, fromPortIndex: 0,
            toNodeId: matrix.id, toPortIndex: 0,
        });
        const restored = viewerHarness();

        expect(() => restored.viewer.load(JSON.stringify(saved), registry)).not.toThrow();
        expect(restored.viewer.connections).toHaveLength(1);
        expect(restored.viewer.connectionWarnings.size).toBe(0);
        expect(restored.panel()?.hidden).toBe(false);
        expect(restored.warningItems().some((item) => item.textContent.includes("Connection not added:") && item.textContent.includes("Matrix target.input"))).toBe(true);
        restored.viewer.validateConnections();
        expect(restored.panel()?.hidden).toBe(false);
    });

    test("saved connections with missing nodes or ports warn without crashing and clear removes their warnings", () => {
        const registry = nodeRegistry();
        const original = viewerHarness();
        const source = addRegistered(original.viewer, registry, "Test:good");
        const target = addRegistered(original.viewer, registry, "Test:target");
        original.viewer.connect(source.outputs[0], target.inputs[0]);
        const snapshot = original.viewer.save();

        for (const missing of ["node", "port"] as const) {
            const saved = JSON.parse(snapshot);
            if (missing === "node") saved.layout.connections[0].toNodeId = "missing-node";
            else saved.layout.connections[0].toPortIndex = 99;
            const restored = viewerHarness();

            expect(() => restored.viewer.load(JSON.stringify(saved), registry)).not.toThrow();
            expect(restored.viewer.connections).toHaveLength(0);
            expect(restored.panel()?.hidden).toBe(false);
            expect(restored.warningItems().some((item) => item.textContent.includes("Connection not restored:") && item.textContent.includes(`saved ${missing} is missing`))).toBe(true);
            restored.viewer.clear();
            expect(restored.panel()?.hidden).toBe(true);
            expect(restored.warningItems()).toHaveLength(0);
        }
    });

    test("a typed rejection reaches DebugBus and stays visible until a successful connection or clear", () => {
        const harness = viewerHarness();
        const registry = nodeRegistry();
        const source = addRegistered(harness.viewer, registry, "Test:good");
        const matrix = addRegistered(harness.viewer, registry, "Test:matrix");
        const target = addRegistered(harness.viewer, registry, "Test:target");
        const entries: IDebugEntry[] = [];
        const subscription = DebugBus.instance.addHandler((entry) => entries.push(entry));
        try {
            expect(harness.viewer.connect(source.outputs[0], matrix.inputs[0])).toBeNull();
            expect(entries.some((entry) => entry.level === "warn" && entry.source === "graph-viewer" && entry.message.includes("matrix44"))).toBe(true);
            expect(harness.viewer.connections).toHaveLength(0);
            expect(harness.viewer.connectionWarnings.size).toBe(0);
            expect(harness.warningItems()[0].textContent).toContain("Connection not added:");
            harness.viewer.validateConnections();
            expect(harness.panel()?.hidden).toBe(false);

            harness.viewer.connect(source.outputs[0], target.inputs[0]);
            expect(harness.panel()?.hidden).toBe(true);
            expect(harness.viewer.connect(source.outputs[0], matrix.inputs[0])).toBeNull();
            harness.viewer.clear();
            expect(harness.panel()?.hidden).toBe(true);
        } finally {
            subscription.dispose();
        }
    });
});
