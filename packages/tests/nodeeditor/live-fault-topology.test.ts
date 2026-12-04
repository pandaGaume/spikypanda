import { isApplyToRelation, LinkRegistry, NodeRegistry } from "spikypanda-core";
import type { IDeclaresPorts, Kernel, RuntimeNode } from "spikypanda-core";
import { GraphViewer } from "../../dev/nodeeditor/src/components/graph-viewer";
import type { Connection } from "../../dev/nodeeditor/src/connection";
import { EditorRegistry } from "../../dev/nodeeditor/src/editor-registry";
import { GraphRunner } from "../../dev/nodeeditor/src/graph-runner";
import { UIItemBase } from "../../dev/nodeeditor/src/inspectable";
import type { NodeUI } from "../../dev/nodeeditor/src/node-ui";
import type { Port } from "../../dev/nodeeditor/src/port";
import type { NodeDef, PortDef, PortType } from "../../dev/nodeeditor/src/types";
import { VariadicReconciler } from "../../dev/nodeeditor/src/variadic-reconciler";
import { controlSimSubPlugin } from "../../dev/plugins/control/src/sim/index";
import { createFftNode, createWindowNode } from "../../dev/plugins/dsp/src/nodes/factories";
import { ScalarBufferNode } from "../../dev/plugins/dsp/src/stream/buffer.node";
import { NumberConstantNode } from "../../dev/plugins/logic/src/nodes/constant";
import { DcMotorDynamicNode } from "../../dev/plugins/physics/src/electric/motor-dc/dynamic.node";
import { RotorEccentricityFaultNode } from "../../dev/plugins/physics/src/mechanical/fault/rotor-eccentricity.node";
import { createEarthSceneItem } from "../../dev/plugins/physics/src/scene/index";
import { FrameCollector } from "../dsp/helpers";

/** Only rendering is replaced. Connections, removals, variadic reconciliation,
 * session construction, scheduling, integration and DSP are real. */
class FakeElement {
    public readonly children: FakeElement[] = [];
    public parentElement: FakeElement | null = null;
    public className = "";
    public textContent = "";
    public hidden = false;
    public readonly classList = { add(): void {}, remove(): void {} };
    public appendChild(child: FakeElement): FakeElement {
        this.children.push(child);
        child.parentElement = this;
        return child;
    }
    public remove(): void {
        if (!this.parentElement) return;
        const index = this.parentElement.children.indexOf(this);
        if (index >= 0) this.parentElement.children.splice(index, 1);
        this.parentElement = null;
    }
    public replaceChildren(): void { for (const child of [...this.children]) child.remove(); }
    public setAttribute(): void {}
    public createSVGPoint(): { x: number; y: number } { return { x: 0, y: 0 }; }
    public getScreenCTM(): null { return null; }
}

function viewerHarness(): GraphViewer {
    const viewer = Object.create(GraphViewer.prototype) as GraphViewer;
    Object.assign(viewer, {
        nodes: [], connections: [], selectedNodes: new Set<NodeUI>(),
        svg: new FakeElement(), host: new FakeElement(),
        currentProfile: { connectionStroke: "#fff" }, dashboard: null,
        onConnectionAdded: jest.fn(), onConnectionRemoved: jest.fn(),
        onNodeAdded: jest.fn(), onNodeRemoved: jest.fn(), onSelectionChanged: null,
    });
    let nodeIndex = 0;
    viewer.addNode = (def: NodeDef): NodeUI => {
        const makePort = (name: string, type: PortType, direction: "input" | "output"): Port => ({
            name, type, direction, getCenter: () => ({ x: 0, y: 0 }),
        }) as Port;
        const ports = (definitions: Omit<PortDef, "direction">[], direction: "input" | "output") =>
            definitions.map((port) => makePort(port.name, port.type, direction));
        const node = {
            id: `live_${nodeIndex++}`, label: def.label, typeId: def.typeId,
            item: new UIItemBase(def.data),
            inputs: ports(def.inputs, "input"), outputs: ports(def.outputs, "output"),
            controlInputs: [], controlOutputs: [], variadicInput: def.variadicInput,
            getAllPorts(this: NodeUI): Port[] { return [...this.inputs, ...this.outputs]; },
            addInput(this: NodeUI, name: string, type: PortType): Port {
                const port = makePort(name, type, "input");
                this.inputs.push(port);
                return port;
            },
            removeInput(this: NodeUI, port: Port): boolean {
                const index = this.inputs.indexOf(port);
                if (index < 0) return false;
                this.inputs.splice(index, 1);
                return true;
            },
            dispose(): void {},
        } as unknown as NodeUI;
        viewer.nodes.push(node);
        viewer.onNodeAdded?.(node);
        return node;
    };
    return viewer;
}

function addRuntime(viewer: GraphViewer, label: string, typeId: string, data: RuntimeNode & IDeclaresPorts): NodeUI {
    const ports = (descriptors: IDeclaresPorts["inputPorts"]) => descriptors.map((port) => ({
        name: String(port.slot), type: (port.type ?? "any") as PortType,
    }));
    return viewer.addNode({
        label, typeId, data, inputs: ports(data.inputPorts), outputs: ports(data.outputPorts),
        ...(data instanceof DcMotorDynamicNode ? { variadicInput: { prefix: "fault_", type: "any" as PortType } } : {}),
    });
}

function output(node: NodeUI, name: string): Port { return node.outputs.find((port) => port.name === name)!; }
function input(node: NodeUI, name: string): Port { return node.inputs.find((port) => port.name === name)!; }
function applyToCount(motor: DcMotorDynamicNode): number { return motor.opsc().filter(isApplyToRelation).length; }

function simulationHarness() {
    const viewer = viewerHarness();
    const voltage = new NumberConstantNode();
    voltage.value = 12;
    const motor = new DcMotorDynamicNode();
    // At 12 V these defaults have a steady state of 6 A and 600 rad/s.
    motor.initialArmatureCurrent = 6;
    motor.initialAngularVelocity = 600;
    const buffer = new ScalarBufferNode();
    buffer.frameSize = 512;
    buffer.hopLength = 512;
    const window = createWindowNode() as Kernel & IDeclaresPorts;
    const fft = createFftNode() as Kernel & IDeclaresPorts & { outputType: number };
    fft.outputType = 1;
    const spectrum = new FrameCollector();
    const sourceUi = addRuntime(viewer, "Voltage", "Logic.Constant:number", voltage);
    const motorUi = addRuntime(viewer, "Motor", "Physics.Electric.Motor.DC:dynamic", motor);
    const bufferUi = addRuntime(viewer, "Buffer", "DSP.Stream:buffer", buffer);
    const windowUi = addRuntime(viewer, "Window", "DSP.Window:window", window);
    const fftUi = addRuntime(viewer, "FFT", "DSP.Transform:fft", fft);
    const sinkUi = viewer.addNode({ label: "Spectrum probe", data: spectrum, inputs: [{ name: "spectrum", type: "tensor" }], outputs: [] });
    viewer.addNode({ label: "Earth", typeId: "Physics.Scene:earth", data: createEarthSceneItem(), inputs: [], outputs: [] });
    viewer.connect(output(sourceUi, "value"), input(motorUi, "armatureVoltage"));
    viewer.connect(output(motorUi, "armatureCurrent"), input(bufferUi, "value"));
    viewer.connect(output(bufferUi, "frame"), windowUi.inputs[0]);
    viewer.connect(windowUi.outputs[0], fftUi.inputs[0]);
    viewer.connect(fftUi.outputs[0], input(sinkUi, "spectrum"));
    const variadic = new VariadicReconciler(viewer);
    const callbacks = {
        added: viewer.onConnectionAdded, removed: viewer.onConnectionRemoved,
        nodeAdded: viewer.onNodeAdded, nodeRemoved: viewer.onNodeRemoved,
    };
    const runner = new GraphRunner(viewer);
    const errors: Error[] = [];
    runner.onError = (error) => errors.push(error);
    const addFault = (severity = 0.25) => {
        const fault = new RotorEccentricityFaultNode();
        fault.severity = severity;
        const ui = addRuntime(viewer, "Eccentricity", "Physics.Mechanical.Fault:rotor-eccentricity", fault);
        return { fault, ui, connect: (slot = "fault_0"): Connection => viewer.connect(output(ui, "applyTo"), input(motorUi, slot))! };
    };
    return { viewer, runner, motor, motorUi, buffer, window, fft, spectrum, variadic, callbacks, errors, addFault };
}

let previousDocument: PropertyDescriptor | undefined;
let previousRaf: PropertyDescriptor | undefined;
let previousCancelRaf: PropertyDescriptor | undefined;
let now: number;
let nextRaf: number;
let raf: Map<number, FrameRequestCallback>;
const activeRunners: GraphRunner[] = [];

/** A frame can contain many genuine fixed simulation ticks. */
function frame(milliseconds = 20): void {
    now += milliseconds;
    const callbacks = [...raf.values()];
    raf.clear();
    for (const callback of callbacks) callback(now);
}
function frames(count: number): void { for (let index = 0; index < count; index++) frame(); }
function latestRotorBin(spectrum: FrameCollector): number {
    const last = spectrum.frames[spectrum.frames.length - 1];
    expect(last?.shape).toEqual([257]);
    // 600 rad/s is 95.5 Hz, close to bin 5 at 10 kHz / 512 samples.
    return last.values[5];
}

beforeAll(() => {
    controlSimSubPlugin.activate({
        id: "Control.Sim", nodes: new NodeRegistry(), links: new LinkRegistry(),
        editors: new EditorRegistry(), assetUrl: (path: string) => path,
    });
});

beforeEach(() => {
    previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    previousRaf = Object.getOwnPropertyDescriptor(globalThis, "requestAnimationFrame");
    previousCancelRaf = Object.getOwnPropertyDescriptor(globalThis, "cancelAnimationFrame");
    Object.defineProperty(globalThis, "document", { configurable: true, value: {
        createElement: () => new FakeElement(), createElementNS: () => new FakeElement(),
    } });
    now = 0;
    nextRaf = 0;
    raf = new Map();
    Object.defineProperty(globalThis, "requestAnimationFrame", { configurable: true, value: (callback: FrameRequestCallback) => {
        const id = ++nextRaf;
        raf.set(id, callback);
        return id;
    } });
    Object.defineProperty(globalThis, "cancelAnimationFrame", { configurable: true, value: (id: number) => raf.delete(id) });
    jest.spyOn(performance, "now").mockImplementation(() => now);
});

afterEach(() => {
    for (const runner of activeRunners.splice(0)) runner.dispose();
    for (const [name, descriptor] of [["document", previousDocument], ["requestAnimationFrame", previousRaf], ["cancelAnimationFrame", previousCancelRaf]] as const) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
    }
    jest.restoreAllMocks();
});

describe("live fault topology in GraphRunner", () => {
    test("adding and removing ApplyTo changes the FFT while preserving the running motor and its DSP history", () => {
        const h = simulationHarness();
        activeRunners.push(h.runner);
        h.runner.play();
        frames(25);
        expect(h.errors).toEqual([]);
        expect(h.spectrum.frames.length).toBeGreaterThan(5);
        const healthyBin = latestRotorBin(h.spectrum);
        const session = h.runner.session!;
        const originalChannels = [...session.graph.links];
        const originalSolvers = [...session.solvers];
        const bufferState = session.nodeStateOf(h.buffer);
        const fftState = session.nodeStateOf(h.fft);
        const originalBuffer = (h.buffer as unknown as { _buffer: Float32Array })._buffer;
        const resets = [jest.spyOn(session, "reset"), jest.spyOn(h.motor, "reset"), jest.spyOn(h.buffer, "reset"), jest.spyOn(h.window, "reset"), jest.spyOn(h.fft, "reset")];
        const before = {
            t: h.runner.t, tick: session.tickIndex, current: h.motor.armatureCurrent,
            speed: h.motor.angularVelocity, angle: h.motor.rotorAngle, frames: h.buffer.frameCount,
            partialSamples: (h.buffer as unknown as { _count: number })._count,
        };
        const fault = h.addFault();
        const connection = fault.connect();
        expect(connection.linkKind).toBe("structural");
        expect(h.runner.session).toBe(session);
        expect(h.runner.t).toBe(before.t);
        expect(session.tickIndex).toBe(before.tick);
        expect(h.motor.armatureCurrent).toBe(before.current);
        expect(h.motor.angularVelocity).toBe(before.speed);
        expect(h.motor.rotorAngle).toBe(before.angle);
        expect(h.buffer.frameCount).toBe(before.frames);
        expect((h.buffer as unknown as { _count: number })._count).toBe(before.partialSamples);

        frame(0.11);
        expect(h.runner.session).toBe(session);
        expect(session.tickIndex).toBeGreaterThan(before.tick);
        expect(session.nodeStateOf(h.buffer)).toBe(bufferState);
        expect(session.nodeStateOf(h.fft)).toBe(fftState);
        expect((h.buffer as unknown as { _count: number })._count).toBe(before.partialSamples + 1);
        expect(Math.abs(h.motor.fluxModulation)).toBeGreaterThan(1e-6);
        expect(applyToCount(h.motor)).toBe(1);
        frames(15);
        const faultyBin = latestRotorBin(h.spectrum);
        expect(faultyBin).toBeGreaterThan(healthyBin * 100 + 0.1);
        const lastFaultTick = session.tickIndex;
        const lastFaultFrame = h.buffer.frameCount;
        h.viewer.removeNode(fault.ui);
        frame(0.11);
        expect(h.motor.fluxModulation).toBe(0);
        expect(applyToCount(h.motor)).toBe(0);
        frames(30);
        expect(latestRotorBin(h.spectrum)).toBeLessThan(faultyBin / 10);
        expect(h.runner.state).toBe("playing");
        expect(h.runner.session).toBe(session);
        expect(h.runner.t).toBeGreaterThan(before.t);
        expect(session.tickIndex).toBeGreaterThan(lastFaultTick);
        expect(h.buffer.frameCount).toBeGreaterThan(lastFaultFrame);
        expect(session.graph.links.length).toBe(originalChannels.length);
        originalChannels.forEach((channel, index) => expect(session.graph.links[index]).toBe(channel));
        expect(session.solvers.length).toBe(originalSolvers.length);
        originalSolvers.forEach((solver, index) => expect(session.solvers[index]).toBe(solver));
        expect((h.buffer as unknown as { _buffer: Float32Array })._buffer).toBe(originalBuffer);
        for (const reset of resets) expect(reset).not.toHaveBeenCalled();
        expect(h.errors).toEqual([]);
    });

    test("paused edits apply on step and resume without adding duplicate relations or resetting the FFT", () => {
        const h = simulationHarness();
        activeRunners.push(h.runner);
        h.runner.play();
        frames(4);
        h.runner.pause();
        const session = h.runner.session!;
        const initialTime = h.runner.t;
        const initialFrames = h.buffer.frameCount;
        const reset = jest.spyOn(h.buffer, "reset");
        const fault = h.addFault();
        const first = fault.connect();
        expect(h.runner.t).toBe(initialTime);
        expect(h.buffer.frameCount).toBe(initialFrames);
        expect(raf.size).toBe(0);
        h.runner.step(1 / h.runner.simRate);
        expect(applyToCount(h.motor)).toBe(1);
        expect(Math.abs(h.motor.fluxModulation)).toBeGreaterThan(0.01);

        h.viewer.removeConnection(first);
        h.runner.step(1 / h.runner.simRate);
        expect(applyToCount(h.motor)).toBe(0);
        expect(h.motor.fluxModulation).toBe(0);
        fault.connect();
        h.runner.play();
        frames(4);
        expect(applyToCount(h.motor)).toBe(1);
        h.runner.pause();
        h.viewer.removeNode(fault.ui);
        h.runner.play();
        frames(4);
        expect(h.runner.session).toBe(session);
        expect(h.motor.fluxModulation).toBe(0);
        expect(applyToCount(h.motor)).toBe(0);
        expect(h.buffer.frameCount).toBeGreaterThan(initialFrames);
        expect(reset).not.toHaveBeenCalled();
        expect(h.errors).toEqual([]);
    });

    test("stop and replay dispose every live relation once and dispose restores the viewer callbacks", () => {
        const h = simulationHarness();
        activeRunners.push(h.runner);
        h.runner.play();
        frames(2);
        const fault = h.addFault();
        fault.connect();
        frame();
        for (let iteration = 0; iteration < 3; iteration++) {
            expect(applyToCount(h.motor)).toBe(1);
            const previousSession = h.runner.session;
            h.runner.stop();
            expect(h.runner.session).toBeNull();
            expect(h.runner.t).toBe(0);
            expect(applyToCount(h.motor)).toBe(0);
            expect(raf.size).toBe(0);
            h.runner.play();
            frame();
            expect(h.runner.session).not.toBe(previousSession);
            expect(applyToCount(h.motor)).toBe(1);
        }
        h.runner.dispose();
        h.runner.dispose();
        expect(h.runner.session).toBeNull();
        expect(raf.size).toBe(0);
        expect(applyToCount(h.motor)).toBe(0);
        expect(h.viewer.onConnectionAdded).toBe(h.callbacks.added);
        expect(h.viewer.onConnectionRemoved).toBe(h.callbacks.removed);
        expect(h.viewer.onNodeAdded).toBe(h.callbacks.nodeAdded);
        expect(h.viewer.onNodeRemoved).toBe(h.callbacks.nodeRemoved);
        h.viewer.removeNode(fault.ui);
        expect(applyToCount(h.motor)).toBe(0);
        expect(h.errors).toEqual([]);
        h.variadic.dispose();
    });

    test("free-running frames apply live edits and stop reconciles a pending paused removal", () => {
        const h = simulationHarness();
        activeRunners.push(h.runner);
        h.runner.play();
        h.runner.mode = "free";
        frame();
        const session = h.runner.session!;
        const reset = jest.spyOn(h.motor, "reset");
        const fault = h.addFault();
        frame();
        expect(h.motor.fluxModulation).toBe(0);
        fault.connect();
        frame();
        expect(applyToCount(h.motor)).toBe(1);
        expect(Math.abs(h.motor.fluxModulation)).toBeGreaterThan(0.01);
        expect(h.runner.session).toBe(session);
        h.runner.pause();
        h.viewer.removeNode(fault.ui);
        h.runner.stop();
        expect(h.motor.fluxModulation).toBe(0);
        expect(applyToCount(h.motor)).toBe(0);
        expect(h.runner.session).toBeNull();
        expect(reset).not.toHaveBeenCalled();
        expect(h.errors).toEqual([]);
    });
});
