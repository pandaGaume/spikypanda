import { Channel, FaultableNode, RuntimeGraph, RuntimeNode, Session } from "spikypanda-core";
import type { INodeState, IPortDescriptor, ISession } from "spikypanda-core";

class Source extends RuntimeNode {
    public resets = 0;
    public readonly outputPorts: ReadonlyArray<IPortDescriptor> = [{ slot: "out", optional: false, capacity: 4 }];
    public constructor(public value: unknown = 1) { super(); }
    public override fire(session: ISession): void { this.publishAll(session, "out", this.value); }
    public override reset(): void { this.resets++; }
}

interface HistoryState extends INodeState { samples: number[] }
class History extends RuntimeNode {
    public resets = 0;
    public readonly inputPorts: ReadonlyArray<IPortDescriptor> = [
        { slot: "sample", optional: false }, { slot: "bias", optional: true, kind: "signal" },
    ];
    public createNodeState(): HistoryState { return { linksReady: 0, samples: [] }; }
    public override fire(session: ISession): void {
        const state = session.nodeStateOf(this) as HistoryState;
        const value = this.consumeLatest(session, "sample");
        if (typeof value === "number") state.samples.push(value);
    }
    public override reset(session: ISession): void {
        this.resets++;
        (session.nodeStateOf(this) as HistoryState).samples.length = 0;
    }
}

function wire(from: RuntimeNode | undefined, to: RuntimeNode, slot = "sample"): Channel {
    return new Channel(from, to, "out", false, undefined, true, slot);
}

test("reconciliation retains FFT-like history, input maps, buffers, clocks, and solver state", () => {
    const source = new Source(2), bias = new Source(7), history = new History();
    const sampleLink = wire(source, history), biasLink = wire(bias, history, "bias");
    const graph = new RuntimeGraph([source, bias, history], [sampleLink, biasLink], "dynamic");
    const session = new Session(graph);
    const step = jest.fn(() => ({ t: 1, microSteps: 1, maxError: 0, rhsEvals: 1 }));
    const reseed = jest.fn();
    const solver = { step, reseed };
    session.attachSolver(solver);
    session.simRate = 12200;
    session.running = true;
    session.run(0);
    session.run(1);
    session.deliverLinkRef({ kind: "linkRef", linkIndex: 0, value: 3 });
    const state = session.nodeStateOf(history) as HistoryState;
    const buffers = state.inputBuffers!, signals = state.inputSignals!, buffer = buffers.get("sample");
    const samples = state.samples;
    const added = new Source(0);

    session.reconcileTopology([history, source, bias, added], [sampleLink, biasLink]);

    expect(session.graph).toBe(graph);
    expect(session.nodeStateOf(history)).toBe(state);
    expect(state.samples).toBe(samples);
    expect(samples).toEqual([2, 2]);
    expect(state.inputBuffers).toBe(buffers);
    expect(state.inputSignals).toBe(signals);
    expect(buffers.get("sample")).toBe(buffer);
    expect(buffer).toEqual([3]);
    expect(signals.get("bias")).toBe(7);
    expect(state.linksReady).toBe(1);
    expect(session.requiredInputsOf(history)).toBe(1);
    expect(session.solvers).toEqual([solver]);
    expect(step).toHaveBeenCalledTimes(1);
    expect(reseed).not.toHaveBeenCalled();
    expect([session.currentTick, session.lastT, session.tickIndex, session.simRate, session.running]).toEqual([1, 0, 2, 12200, true]);
    expect([source.resets, bias.resets, history.resets, added.resets]).toEqual([1, 1, 1, 1]);
});

test("pending and deferred references follow retained link identities and drop removed wires and nodes", () => {
    const removed = new History(), retained = new History();
    const gone = wire(undefined, removed), kept = wire(undefined, retained);
    const session = new Session(new RuntimeGraph([removed, retained], [gone, kept], "dynamic"));
    const payload = { sample: 7 };
    session.publish(0, "discard queue");
    session.publish(1, payload);
    session.publish(0, "discard deferred", { validAtTick: 5 });
    session.publish(1, payload, { validAtTick: 6 });
    session.queue.push(removed, retained);

    session.reconcileTopology([retained], [kept]);

    expect(session.queue).toEqual([{ kind: "linkRef", linkIndex: 0, value: payload }, retained]);
    expect(session.deferred).toEqual([{ kind: "linkRef", linkIndex: 0, value: payload, validAtTick: 6 }]);
    expect((session.deferred[0]).value).toBe(payload);
    expect(session.tickIndex).toBe(0);
});

test("rewritten channel indices keep cached publish and consume routing correct after reorder and removal", () => {
    const first = new Source(11), second = new Source(22), a = new History(), b = new History();
    const toA = wire(first, a), toB = wire(second, b);
    const session = new Session(new RuntimeGraph([first, second, a, b], [toA, toB], "dynamic"));
    session.run(0);
    session.reconcileTopology([first, second, a, b], [toB, toA]);
    session.run(1);
    expect((session.nodeStateOf(a) as HistoryState).samples).toEqual([11, 11]);
    expect((session.nodeStateOf(b) as HistoryState).samples).toEqual([22, 22]);
    expect((toA as Channel & { _idx?: number })._idx).toBe(1);
    expect((toB as Channel & { _idx?: number })._idx).toBe(0);

    session.reconcileTopology([first, second, a, b], [toB]);
    session.run(2);
    expect((toA as Channel & { _idx?: number })._idx).toBeUndefined();
    expect((session.nodeStateOf(b) as HistoryState).samples).toEqual([22, 22, 22]);
    expect((session.nodeStateOf(a) as HistoryState).samples).toEqual([11, 11]);
});

test("only slots whose incoming link sets change lose buffered and held values", () => {
    const a = new Source(), b = new Source(), history = new History();
    const sample = wire(a, history), bias = wire(a, history, "bias");
    const session = new Session(new RuntimeGraph([a, b, history], [sample, bias], "dynamic"));
    session.deliverLinkRef({ kind: "linkRef", linkIndex: 0, value: 8 });
    session.deliverLinkRef({ kind: "linkRef", linkIndex: 1, value: 9 });
    const state = session.nodeStateOf(history)!;
    const buffer = state.inputBuffers!.get("sample");
    const replacement = wire(b, history, "bias");
    session.reconcileTopology([a, b, history], [sample, replacement]);
    expect(state.inputBuffers!.get("sample")).toBe(buffer);
    expect(buffer).toEqual([8]);
    expect(state.inputSignals!.has("bias")).toBe(false);
    expect(session.readSignal(1)).toBeUndefined();
    expect(state.inputCapacity!.get("bias")).toBe(4);
    expect(state.linksReady).toBe(1);
});

test("adding and removing a non-gating fault stream affects a retained model without resetting it", () => {
    class Model extends FaultableNode {
        public resets = 0;
        public torque = 0;
        public override fire(session: ISession, t: number): void { super.fire(session, t); this.torque = this.getFault("tau"); }
        public override reset(session: ISession): void { super.reset(session); this.resets++; }
    }
    const pose = new Source([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const model = new Model(), fault = new Source(0.25);
    const placement = wire(pose, model, "parentWorld");
    const session = new Session(new RuntimeGraph([pose, model], [placement], "dynamic"));
    session.run(0);
    const state = session.nodeStateOf(model);
    const faultLink = wire(fault, model, "fault_1");
    session.reconcileTopology([pose, model, fault], [placement, faultLink]);
    session.run(1);
    session.run(2);
    expect(model.torque).toBe(0.25);
    faultLink.dispose();
    session.reconcileTopology([pose, model], [placement]);
    session.run(3);
    expect(model.torque).toBe(0);
    expect(session.nodeStateOf(model)).toBe(state);
    expect(model.resets).toBe(1);
    expect(fault.resets).toBe(1);
    expect(session.tickIndex).toBe(4);
});

test("a failing new-node reset restores the previous topology, state, pending work, and channel indices", () => {
    const source = new Source(1), history = new History();
    const link = wire(source, history);
    const graph = new RuntimeGraph([source, history], [link], "dynamic");
    const session = new Session(graph);
    session.run(0);
    session.deliverLinkRef({ kind: "linkRef", linkIndex: 0, value: 8 });
    session.publish(0, 9, { validAtTick: 8 });
    const state = session.nodeStateOf(history)!;
    const buffer = state.inputBuffers!.get("sample");
    class Broken extends RuntimeNode { public override reset(): never { throw new Error("reset failed"); } }
    const broken = new Broken();
    expect(() => session.reconcileTopology([history, broken, source], [])).toThrow("reset failed");
    expect(graph.nodes).toEqual([source, history]);
    expect(graph.links).toEqual([link]);
    expect(session.nodeStateOf(history)).toBe(state);
    expect(state.inputBuffers!.get("sample")).toBe(buffer);
    expect(buffer).toEqual([8]);
    expect(session.requiredInputsOf(history)).toBe(1);
    expect(session.deferred).toEqual([{ kind: "linkRef", linkIndex: 0, value: 9, validAtTick: 8 }]);
    expect((link as Channel & { _idx?: number })._idx).toBe(0);
    expect([source.resets, history.resets, session.tickIndex]).toEqual([1, 1, 1]);
});

test("topology edits are rejected while an async traversal is active", async () => {
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const waiting = new Promise<void>(resolve => { release = resolve; });
    class Waiting extends RuntimeNode {
        public override async fireAsync(): Promise<void> { enter(); await waiting; }
    }
    const node = new Waiting();
    const session = new Session(new RuntimeGraph([node], [], "dynamic"));
    const running = session.runAsync(0);
    await entered;
    try { expect(() => session.reconcileTopology([], [])).toThrow("active async traversal"); }
    finally { release(); await running; }
    expect(session.graph.nodes).toEqual([node]);
});
