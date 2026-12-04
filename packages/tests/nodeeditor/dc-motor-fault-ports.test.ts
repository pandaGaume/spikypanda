import { LinkRegistry, NodeRegistry } from "spikypanda-core";
import type { INodeMeta } from "spikypanda-core";
import { GraphViewer } from "../../dev/nodeeditor/src/components/graph-viewer";
import { enrichNodeDefFromMeta } from "../../dev/nodeeditor/src/node-def";
import { EditorRegistry } from "../../dev/nodeeditor/src/editor-registry";
import type { NodeDef, PortDef, PortType, SerializedConnection, SerializedGraph } from "../../dev/nodeeditor/src/types";
import { VariadicReconciler } from "../../dev/nodeeditor/src/variadic-reconciler";
import { motorDcSubPlugin } from "../../dev/plugins/physics/src/electric/motor-dc/index";

const MOTOR_TYPE = "Physics.Electric.Motor.DC:dynamic";

interface HarnessPort {
    name: string;
    type: PortType;
    direction: "input" | "output";
}

interface HarnessNode {
    id: string;
    label: string;
    typeId?: string;
    x: number;
    y: number;
    inputs: HarnessPort[];
    outputs: HarnessPort[];
    controlInputs: HarnessPort[];
    controlOutputs: HarnessPort[];
    variadicInput?: NodeDef["variadicInput"];
    addInput(name: string, type: PortType): void;
    removeInput(port: HarnessPort): boolean;
}

interface HarnessConnection {
    from: HarnessPort;
    to: HarnessPort;
}

function makeNode(id: string, def: NodeDef): HarnessNode {
    const ports = (definitions: Omit<PortDef, "direction">[], direction: "input" | "output") => definitions.map((port) => ({ ...port, direction }));
    return {
        id,
        label: def.label,
        typeId: def.typeId,
        x: 0,
        y: 0,
        inputs: ports(def.inputs, "input"),
        outputs: ports(def.outputs, "output"),
        controlInputs: [],
        controlOutputs: [],
        variadicInput: def.variadicInput,
        addInput(name, type): void {
            this.inputs.push({ name, type, direction: "input" });
        },
        removeInput(port): boolean {
            const index = this.inputs.indexOf(port);
            if (index < 0) return false;
            this.inputs.splice(index, 1);
            return true;
        },
    };
}

function registeredMotor(): { meta: INodeMeta; definition: NodeDef } {
    const registry = new NodeRegistry();
    motorDcSubPlugin.activate({
        id: "Physics.Electric.Motor.DC",
        nodes: registry,
        links: new LinkRegistry(),
        editors: new EditorRegistry(),
        assetUrl: (path: string) => path,
    });
    const meta = registry.meta(MOTOR_TYPE)!;
    return {
        meta,
        definition: enrichNodeDefFromMeta({
            label: meta.label,
            typeId: MOTOR_TYPE,
            inputs: meta.inputPorts.map((port) => ({ name: String(port.slot), type: (port.type ?? "any") as PortType })),
            outputs: meta.outputPorts.map((port) => ({ name: String(port.slot), type: (port.type ?? "any") as PortType })),
        }, meta, registry.create(MOTOR_TYPE)),
    };
}

function createHarness(definition: NodeDef, savedConnections: SerializedConnection[] = []) {
    const motor = makeNode("motor", definition);
    const faults = [0, 1, 2].map((index) => makeNode("fault-" + index, {
        label: "Fault " + index,
        inputs: [],
        outputs: [{ name: "applyTo", type: "fault" }],
    }));
    const nodes = [motor, ...faults];
    const viewer = Object.create(GraphViewer.prototype) as GraphViewer;
    const state = viewer as unknown as {
        nodes: HarnessNode[];
        connections: HarnessConnection[];
        onConnectionAdded: ((connection: HarnessConnection) => void) | null;
        onConnectionRemoved: ((connection: HarnessConnection) => void) | null;
        removeNodePort(node: HarnessNode, port: HarnessPort): boolean;
    };
    state.nodes = nodes;
    state.connections = savedConnections.map((saved) => ({
        from: nodes.find((node) => node.id === saved.fromNodeId)!.outputs[saved.fromPortIndex],
        to: nodes.find((node) => node.id === saved.toNodeId)!.inputs[saved.toPortIndex],
    }));
    state.onConnectionAdded = null;
    state.onConnectionRemoved = null;
    state.removeNodePort = (node, port) => node.removeInput(port);
    new VariadicReconciler(viewer);
    return {
        motor,
        viewer,
        connections: state.connections,
        faultNames: () => motor.inputs.filter((port) => port.name.startsWith("fault_")).map((port) => port.name),
        connect(index: number, name: string): HarnessConnection {
            const to = motor.inputs.find((port) => port.name === name);
            if (!to) throw new Error("Missing fault input: " + name);
            const connection = { from: faults[index].outputs[0], to };
            state.connections.push(connection);
            state.onConnectionAdded?.(connection);
            return connection;
        },
        disconnect(connection: HarnessConnection): void {
            state.connections.splice(state.connections.indexOf(connection), 1);
            state.onConnectionRemoved?.(connection);
        },
    };
}

describe("DC Motor Dynamic fault inputs", () => {
    test("each connected fault leaves a new available input", () => {
        const { definition } = registeredMotor();
        const harness = createHarness(definition);
        const fixedInputs = harness.motor.inputs.filter((port) => !port.name.startsWith("fault_"));
        expect(harness.faultNames()).toEqual(["fault_0"]);
        harness.connect(0, "fault_0");
        expect(harness.faultNames()).toEqual(["fault_0", "fault_1"]);
        harness.connect(1, "fault_1");
        expect(harness.faultNames()).toEqual(["fault_0", "fault_1", "fault_2"]);
        expect(harness.motor.inputs.filter((port) => !port.name.startsWith("fault_"))).toEqual(fixedInputs);
    });

    test("removing a fault preserves later wires and trims only unused trailing inputs", () => {
        const harness = createHarness(registeredMotor().definition);
        const first = harness.connect(0, "fault_0");
        const second = harness.connect(1, "fault_1");
        harness.disconnect(first);
        expect(harness.connections).toEqual([second]);
        expect(harness.motor.inputs).toContain(second.to);
        expect(second.to.name).toBe("fault_1");
        expect(harness.faultNames()).toEqual(["fault_0", "fault_1", "fault_2"]);
        harness.disconnect(second);
        expect(harness.faultNames()).toEqual(["fault_0"]);
    });

    test("serialized ports recover their variadic metadata and keep growing after reload", () => {
        const { meta, definition } = registeredMotor();
        const original = createHarness(definition);
        original.connect(0, "fault_0");
        original.connect(1, "fault_1");
        const saved = JSON.parse(JSON.stringify(original.viewer.serialize())) as SerializedGraph;
        const savedMotor = saved.nodes.find((node) => node.id === "motor")!;
        const restoredDefinition = enrichNodeDefFromMeta({
            label: savedMotor.label,
            typeId: savedMotor.typeId,
            inputs: savedMotor.inputs,
            outputs: savedMotor.outputs,
        }, meta);
        const restored = createHarness(restoredDefinition, saved.connections);
        expect(restored.connections.map((connection) => connection.to.name)).toEqual(["fault_0", "fault_1"]);
        restored.connect(2, "fault_2");
        expect(restored.faultNames()).toEqual(["fault_0", "fault_1", "fault_2", "fault_3"]);
    });
});
