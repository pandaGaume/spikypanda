import { NodeRegistry, RuntimeNode } from "spikypanda-core";
import { GraphViewer } from "../../dev/nodeeditor/src/components/graph-viewer";
import type { Connection } from "../../dev/nodeeditor/src/connection";
import { UIItemBase } from "../../dev/nodeeditor/src/inspectable";
import type { NodeUI } from "../../dev/nodeeditor/src/node-ui";
import type { Port } from "../../dev/nodeeditor/src/port";
import type { IPluginContext } from "../../dev/nodeeditor/src/plugin.interfaces";
import type { NodeDef, PortDirection, PortType } from "../../dev/nodeeditor/src/types";
import { VariadicReconciler } from "../../dev/nodeeditor/src/variadic-reconciler";
import { motorDcSubPlugin } from "../../dev/plugins/physics/src/electric/motor-dc/index";

function viewerHarness(): GraphViewer {
    const viewer = Object.create(GraphViewer.prototype) as GraphViewer;
    const state = viewer as unknown as {
        nodes: NodeUI[]; connections: Connection[]; svg: SVGSVGElement;
        currentProfile: { connectionStroke: string }; dashboard: null;
        clear(): void; addNode(def: NodeDef): NodeUI;
    };
    state.nodes = [];
    state.connections = [];
    state.dashboard = null;
    state.currentProfile = { connectionStroke: "#fff" };
    state.svg = { appendChild() {}, createSVGPoint: () => ({}), getScreenCTM: () => null } as unknown as SVGSVGElement;
    state.clear = () => { state.nodes.length = 0; state.connections.length = 0; };
    const port = (name: string, type: PortType, direction: PortDirection): Port =>
        ({ name, type, direction, getCenter: () => ({ x: 0, y: 0 }) }) as Port;
    state.addNode = (def) => {
        const inputs = def.inputs.map((p) => port(p.name, p.type, "input"));
        const outputs = def.outputs.map((p) => port(p.name, p.type, "output"));
        const node = {
            id: `node_${state.nodes.length}`, typeId: def.typeId, label: def.label,
            inputs, outputs,
            controlInputs: (def.controlInputs ?? []).map((p) => port(p.name, p.type, "input")),
            controlOutputs: (def.controlOutputs ?? []).map((p) => port(p.name, p.type, "output")),
            variadicInput: def.variadicInput, item: new UIItemBase(def.data),
            addInput(name: string, type: PortType): Port { const p = port(name, type, "input"); inputs.push(p); return p; },
            removeInput(p: Port): boolean { const i = inputs.indexOf(p); if (i < 0) return false; inputs.splice(i, 1); return true; },
            removeOutput(p: Port): boolean { const i = outputs.indexOf(p); if (i < 0) return false; outputs.splice(i, 1); return true; },
        } as unknown as NodeUI;
        state.nodes.push(node);
        return node;
    };
    return viewer;
}

test.each([{ slots: [0, 2] }, { slots: [0, 1] }])("load preserves fault ports $slots and control wiring", ({ slots }) => {
    const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    Object.defineProperty(globalThis, "document", { configurable: true, value: {
        createElementNS: () => ({ setAttribute() {}, classList: { add() {} }, remove() {} }),
    } });
    try {
        const registry = new NodeRegistry();
        motorDcSubPlugin.activate({ nodes: registry, assetUrl: (path: string) => path } as unknown as IPluginContext);
        registry.register("Test:fault", () => new RuntimeNode(), {
            label: "Fault", inputPorts: [], outputPorts: [{ slot: "applyTo", type: "fault", optional: true }],
        });
        const motorType = "Physics.Electric.Motor.DC:dynamic";
        const meta = registry.meta(motorType)!;
        const inputs = meta.inputPorts.map((p) => ({ name: String(p.slot), type: p.type, direction: "input" }));
        for (let i = 1; i <= Math.max(...slots) + 1; i++) inputs.push({ name: `fault_${i}`, type: "any", direction: "input" });
        const nodes = [
            { id: "first", typeId: "Test:fault", inputs: [], outputs: [{ name: "applyTo", type: "fault", direction: "output" }] },
            { id: "second", typeId: "Test:fault", inputs: [], outputs: [{ name: "applyTo", type: "fault", direction: "output" }] },
            { id: "motor", typeId: motorType, inputs, outputs: [] },
        ];
        const connections = [
            { fromNodeId: "first", fromPortIndex: 0, fromControl: true, toNodeId: "motor", toPortIndex: 0, toControl: true },
            ...slots.map((slot, i) => ({ fromNodeId: i === 0 ? "first" : "second", fromPortIndex: 0,
                toNodeId: "motor", toPortIndex: inputs.findIndex((p) => p.name === `fault_${slot}`) })),
        ];
        const viewer = viewerHarness();
        const added: Array<{ slot: string; connections: number }> = [];
        viewer.onConnectionAdded = (conn) => { added.push({ slot: conn.to.name, connections: viewer.connections.length }); };
        new VariadicReconciler(viewer);
        const handler = viewer.onConnectionAdded;
        viewer.load(JSON.stringify({ version: 4, layout: { nodes, connections } }), registry);

        expect(viewer.connections).toHaveLength(3);
        expect(added).toEqual(["_enable", ...slots.map((n) => `fault_${n}`)].map((slot) => ({ slot, connections: 3 })));
        expect(viewer.onConnectionAdded).toBe(handler);
        const motor = viewer.nodes.find((n) => n.typeId === motorType)!;
        expect(motor.controlInputs.map((p) => p.name)).toContain("_enable");
        expect(viewer.connections[0].to).toBe(motor.controlInputs[0]);
        expect(viewer.connections.slice(1).every((c) => motor.inputs.includes(c.to) && c.linkKind === "structural")).toBe(true);
        const nextSlot = Math.max(...slots) + 1;
        const trailing = motor.inputs.find((p) => p.name === `fault_${nextSlot}`)!;
        expect(viewer.connect(viewer.nodes[0].outputs[0], trailing)).not.toBeNull();
        expect(motor.inputs.some((p) => p.name === `fault_${nextSlot + 1}`)).toBe(true);
        expect(added).toHaveLength(4);
    } finally {
        if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
        else delete (globalThis as unknown as { document?: Document }).document;
    }
});
