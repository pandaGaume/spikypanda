/**
 * The graph controller against a stand-in studio.
 *
 * These cover the four places the adapter makes a promise the layers below do
 * not keep on their own:
 *
 * 1. `UIItemBase.setProperty` writes to a read-only property anyway, through
 *    its reflective fallback. The adapter has to refuse first.
 * 2. A batch has to be validated whole, or a rejected entry leaves a node half
 *    configured and a sweep cell silently means something else.
 * 3. A capture has to stay index-aligned even when a sample is missing, since
 *    a shortened series misaligns every later point against its timestamp.
 * 4. Every mutation has to emit a change, because that signal is the only
 *    reason the view can remain a view.
 *
 * The viewer and runner are duck-typed, as `session-builder.test.ts` already
 * does: the controller only reads `nodes`, `serialize` and the registries, so no
 * DOM is needed. Testing the controller rather than the adapter is deliberate:
 * the logic is what these assert, and it carries no transport.
 */
import { GraphController, type ControllerResult } from "spikypanda-mcp/graph.controller";
import { editable, NodeRegistry, viewable } from "spikypanda-core";
import { UIItemBase } from "spikypanda-nodeeditor";
import type { GraphRunner } from "spikypanda-nodeeditor";

/** A node whose properties are reflected from public fields, like every real one. */
class MotorStub {
    public gravity = 9.81;
    public yawDeg = 0;
    public current = 0;
    /** Advanced by the fake session so captures have something to record. */
    public tick = 0;
}

/**
 * A node that declares nothing but implements `Inspectable`, one property being
 * read-only with a hint. It exercises the reflective fallback's refusal path.
 */
class DeclaredStub {
    private _severity = 0;
    public getDisplayName(): string {
        return "Declared";
    }
    public getProperties() {
        return [
            { key: "severity", value: this._severity, editable: true, type: "number" as const },
            { key: "airGap", value: 5e-4, editable: false, type: "number" as const, hint: "fixed by the machine geometry" },
        ];
    }
    public setProperty(key: string, value: unknown): void {
        if (key === "severity") this._severity = Number(value);
    }
}

function makeNode(id: string, data: object) {
    return { id, label: id, typeId: `Test.${id}`, item: new UIItemBase(data), inputs: [], outputs: [] };
}

/**
 * A node that declares its properties with the editor decorators, the way the
 * 596 decorated properties across the plugins do. `noise` is public and
 * undecorated on purpose: the declared path must leave it out.
 */
class DecoratedStub {
    @editable("number", { unit: { quantity: "Frequency", unit: "Hz" } })
    public frequency = 50;

    @editable("number", { unit: { quantity: "Current", unit: "amp" } })
    public current = 0;

    @viewable("number", { unit: { quantity: "Torque", unit: "Nm" } })
    public torque = 0;

    /** Internal machinery. Reflection would surface it; declaration must not. */
    public noise = 0;
}

/** Models both silent validation and a setter that throws after its write. */
class GuardedStub {
    private _gain = 2;

    @editable("number")
    public get gain(): number {
        return this._gain;
    }
    public set gain(value: number) {
        if (value < 0) return;
        this._gain = value;
        if (value === 13) throw new Error("unsupported gain");
    }
}

function makeRunner() {
    const motor = new MotorStub();
    const declared = new DeclaredStub();
    const decorated = new DecoratedStub();
    const nodes = [makeNode("motor", motor), makeNode("fault", declared), makeNode("pmsm", decorated)];
    const session = {
        tickIndex: 0,
        simRate: 0,
        run(_t: number) {
            motor.tick += 1;
            // A signal with a value that changes every tick, so a capture is
            // distinguishable from a constant.
            motor.current = motor.gravity * motor.tick;
        },
    };
    const registry = new NodeRegistry();
    const viewer = {
        nodes,
        connections: [] as unknown[],
        load: () => {},
        getNodeRegistry: () => registry,
        getLinkRegistry: () => null,
        serialize: () => ({ nodes: nodes.map((n) => ({ id: n.id })), connections: [] }),
    };
    // The runner's contract as the controller uses it: `step` bootstraps a
    // session when idle (as the real GraphRunner does), advances the clock
    // and runs the session at the new time; a session's `run` bumps its
    // `tickIndex` (the controller counts ticks to detect a stalled run).
    const liveSession = session as unknown as { tickIndex: number; run(t: number): void };
    const baseRun = liveSession.run.bind(liveSession);
    liveSession.run = (t: number) => {
        baseRun(t);
        liveSession.tickIndex += 1;
    };
    const runner = {
        viewer,
        session: session as unknown,
        t: 0,
        state: "paused",
        stop() {},
        pause() {},
        step(dt: number) {
            if (!this.session) {
                this.session = session;
                this.state = "paused";
            }
            this.t += dt;
            (this.session as typeof liveSession).run(this.t);
        },
    };
    return { runner: runner as unknown as GraphRunner, motor, declared, decorated, registry };
}

/** Unwrap a successful result's body, failing loudly on an unexpected error. */
function payload(result: ControllerResult): Record<string, unknown> {
    if (!result.ok) throw new Error(`expected success, got: ${result.error}`);
    return result.data as Record<string, unknown>;
}

describe("node configuration", () => {
    it("reports reflected properties as such, so their metadata is not over-trusted", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        const out = payload(await controller.executeToolAsync("", "node_describe", { nodeId: "motor" }));
        expect(out.propertySource).toBe("reflected");
        expect((out.properties as Array<{ key: string }>).map((p) => p.key)).toEqual(expect.arrayContaining(["gravity", "yawDeg"]));
    });

    it("describes a decorated node from its declaration, so internals stay out", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        const out = payload(await controller.executeToolAsync("", "node_describe", { nodeId: "pmsm" }));
        expect(out.propertySource).toBe("declared");
        // Exactly the declared set: `noise` is public and must not appear, and
        // neither must anything UIItemBase would have reflected.
        expect((out.properties as Array<{ key: string }>).map((p) => p.key).sort()).toEqual(["current", "frequency", "torque"]);
    });

    it("carries the declared unit and editability, which reflection cannot infer", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        const out = payload(await controller.executeToolAsync("", "node_describe", { nodeId: "pmsm" }));
        const byKey = new Map((out.properties as Array<{ key: string; unit: string | null; editable: boolean }>).map((p) => [p.key, p]));
        expect(byKey.get("frequency")?.unit).toBe("Hz");
        expect(byKey.get("current")?.unit).toBe("A");
        // `@viewable` is a statement, not a guess from the value's JS type:
        // torque is a number like the others and is still not writable.
        expect(byKey.get("torque")?.editable).toBe(false);
        expect(byKey.get("frequency")?.editable).toBe(true);
    });

    it("refuses a read-only property and hands back the node's own hint", async () => {
        const { runner, declared } = makeRunner();
        const controller = new GraphController(runner);
        const result = await controller.executeToolAsync("", "node_set_property", { nodeId: "fault", key: "airGap", value: 1 });
        expect(result.ok).toBe(false);
        expect(result.ok === false && result.error).toContain("fixed by the machine geometry");
        // The refusal must be real: UIItemBase alone would have written it.
        expect(declared.getProperties().find((p) => p.key === "airGap")?.value).toBeCloseTo(5e-4);
    });

    it("refuses a write to a @viewable property, which reflection would have allowed", async () => {
        const { runner, decorated } = makeRunner();
        const controller = new GraphController(runner);
        const result = await controller.executeToolAsync("", "node_set_property", { nodeId: "pmsm", key: "torque", value: 3 });
        expect(result.ok).toBe(false);
        expect(result.ok === false && result.error).toContain("read-only");
        expect(decorated.torque).toBe(0);
    });

    it("writes a declared property, so declaring is not the same as freezing", async () => {
        const { runner, decorated } = makeRunner();
        const controller = new GraphController(runner);
        const result = await controller.executeToolAsync("", "node_set_property", { nodeId: "pmsm", key: "frequency", value: 60 });
        expect(result.ok).toBe(true);
        expect(decorated.frequency).toBe(60);
    });

    it("applies a batch only when every entry is valid", async () => {
        const { runner, motor } = makeRunner();
        const controller = new GraphController(runner);
        const result = await controller.executeToolAsync("", "node_set_properties", {
            nodeId: "motor",
            properties: { gravity: 1.62, nonexistent: 3 },
        });
        expect(result.ok).toBe(false);
        // Nothing applied: a half-configured node is a different experiment.
        expect(motor.gravity).toBeCloseTo(9.81);
    });

    it("writes a valid batch as a unit", async () => {
        const { runner, motor } = makeRunner();
        const controller = new GraphController(runner);
        await controller.executeToolAsync("", "node_set_properties", { nodeId: "motor", properties: { gravity: 0, yawDeg: 90 } });
        expect(motor.gravity).toBe(0);
        expect(motor.yawDeg).toBe(90);
    });
});

describe("graph configuration", () => {
    it("validates every node before applying any property", async () => {
        const { runner, motor } = makeRunner();
        const controller = new GraphController(runner);
        const changed: string[] = [];
        controller.onChanged = (uri) => changed.push(uri);

        const result = await controller.executeToolAsync("", "graph_configure", {
            nodes: [
                { nodeId: "motor", properties: { gravity: 1.62 } },
                { nodeId: "missing", properties: { frequency: 60 } },
            ],
        });

        expect(result.ok).toBe(false);
        expect(motor.gravity).toBe(9.81);
        expect(changed).toEqual([]);
    });

    it("refuses a later read-only property without changing an earlier node", async () => {
        const { runner, motor, decorated } = makeRunner();
        const controller = new GraphController(runner);
        const result = await controller.executeToolAsync("", "graph_configure", {
            nodes: [
                { nodeId: "motor", properties: { gravity: 0 } },
                { nodeId: "pmsm", properties: { frequency: 60, torque: 3 } },
            ],
        });
        expect(result.ok).toBe(false);
        expect(motor.gravity).toBe(9.81);
        expect(decorated.frequency).toBe(50);
        expect(decorated.torque).toBe(0);
    });

    it("notifies only after the complete valid configuration is visible", async () => {
        const { runner, motor, decorated } = makeRunner();
        const controller = new GraphController(runner);
        const observed: number[][] = [];
        controller.onChanged = () => observed.push([motor.gravity, decorated.frequency]);

        const out = payload(
            await controller.executeToolAsync("", "graph_configure", {
                nodes: [
                    { nodeId: "motor", properties: { gravity: 0 } },
                    { nodeId: "pmsm", properties: { frequency: 60 } },
                ],
            })
        );

        expect(out.applied).toEqual([
            { nodeId: "motor", keys: ["gravity"] },
            { nodeId: "pmsm", keys: ["frequency"] },
        ]);
        expect(observed.length).toBeGreaterThan(0);
        expect(observed.every(([gravity, frequency]) => gravity === 0 && frequency === 60)).toBe(true);
    });

    it.each([-1, 13])("restores earlier writes when a setter refuses or throws for %s", async (gain) => {
        const { runner, motor } = makeRunner();
        const guarded = new GuardedStub();
        (runner.viewer.nodes as unknown as Array<unknown>).push(makeNode("guarded", guarded));
        const controller = new GraphController(runner);
        const changed: string[] = [];
        controller.onChanged = (uri) => changed.push(uri);

        const result = await controller.executeToolAsync("", "graph_configure", {
            nodes: [
                { nodeId: "motor", properties: { gravity: 0, yawDeg: 90 } },
                { nodeId: "guarded", properties: { gain } },
            ],
        });

        expect(result.ok).toBe(false);
        expect(motor.gravity).toBe(9.81);
        expect(motor.yawDeg).toBe(0);
        expect(guarded.gain).toBe(2);
        expect(changed).toEqual([]);
    });

    it("accepts a requested value that already matches the node", async () => {
        const { runner, motor } = makeRunner();
        const controller = new GraphController(runner);
        const result = await controller.executeToolAsync("", "graph_configure", {
            nodes: [{ nodeId: "motor", properties: { gravity: 9.81 } }],
        });
        expect(result.ok).toBe(true);
        expect(motor.gravity).toBe(9.81);
    });
});

describe("reflected values that are not transport material", () => {
    /**
     * Found against the live studio, not here: real nodes hold live objects in
     * public fields (link observers, parent references, scene views) and those
     * form cycles. `JSON.stringify` throws on the first one and takes the whole
     * tool call down. The stand-in nodes above are too tidy to reproduce it,
     * which is exactly why this case is pinned.
     */
    it("survives a property whose value is a cyclic object", async () => {
        const { runner } = makeRunner();
        const cyclic: Record<string, unknown> = { name: "observer" };
        cyclic.self = cyclic; // the cycle
        const node = makeNode("cyclic", { gain: 2, observers: cyclic });
        (runner.viewer.nodes as unknown as Array<unknown>).push(node);

        const controller = new GraphController(runner);
        const out = payload(await controller.executeToolAsync("", "node_describe", { nodeId: "cyclic" }));

        // The call must succeed, and the result must be serializable.
        expect(() => JSON.stringify(out)).not.toThrow();

        const properties = out.properties as Array<{ key: string; value: unknown; editable?: boolean }>;
        const scalar = properties.find((p) => p.key === "gain");
        const object = properties.find((p) => p.key === "observers");
        // The scalar is untouched; the object is tagged, kept visible, and
        // marked non-editable rather than dropped.
        expect(scalar?.value).toBe(2);
        expect(typeof object?.value).toBe("string");
        expect(object?.editable).toBe(false);
    });

    it("keeps arrays of primitives, which are genuinely useful", async () => {
        const { runner } = makeRunner();
        const node = makeNode("coeffs", { taps: [0.1, 0.2, 0.3] });
        (runner.viewer.nodes as unknown as Array<unknown>).push(node);

        const controller = new GraphController(runner);
        const out = payload(await controller.executeToolAsync("", "node_describe", { nodeId: "coeffs" }));
        const taps = (out.properties as Array<{ key: string; value: unknown }>).find((p) => p.key === "taps");
        expect(taps?.value).toEqual([0.1, 0.2, 0.3]);
    });
});

describe("capture", () => {
    it("serves the notified capture URI with the same window as capture_read", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        const changed: string[] = [];
        controller.onChanged = (uri) => changed.push(uri);
        const captureId = "brushless/run 1";
        const uri = "spk://capture/brushless%2Frun%201";
        await controller.executeToolAsync("", "capture_arm", { captureId, signals: [{ nodeId: "motor", property: "current" }] });
        expect(changed).toContain(uri);
        const armed = await controller.readResourceAsync(uri);
        expect(armed?.mimeType).toBe("application/json");
        expect(JSON.parse(armed!.text).samples).toBe(0);

        await controller.executeToolAsync("", "sim_run", { steps: 3, dt: 0.1 });
        const resource = await controller.readResourceAsync(uri);
        const window = payload(await controller.executeToolAsync("", "capture_read", { captureId }));
        expect(resource?.uri).toBe(uri);
        expect(JSON.parse(resource!.text)).toEqual(window);
        expect(window.samples).toBe(3);

        await controller.executeToolAsync("", "capture_clear", { captureId });
        expect(changed[changed.length - 1]).toBe(uri);
        expect(await controller.readResourceAsync(uri)).toBeUndefined();
    });

    it("leaves missing and malformed capture URIs unresolved", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        expect(await controller.readResourceAsync("spk://capture/missing")).toBeUndefined();
        expect(await controller.readResourceAsync("spk://capture/%broken")).toBeUndefined();
    });

    it("records one aligned sample per tick", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        await controller.executeToolAsync("", "capture_arm", { signals: [{ nodeId: "motor", property: "current" }] });
        await controller.executeToolAsync("", "sim_run", { steps: 5, dt: 0.1 });
        const out = payload(await controller.executeToolAsync("", "capture_read", {}));

        expect(out.samples).toBe(5);
        expect((out.t as number[]).length).toBe(5);
        const values = (out.signals as Array<{ values: number[] }>)[0].values;
        expect(values.length).toBe(5);
        // 9.81 * tick, so strictly increasing and never constant.
        expect(values[4]).toBeGreaterThan(values[0]);
    });

    it("starts a session when the runner is idle, so a freshly loaded graph can be stepped", async () => {
        const { runner } = makeRunner();
        (runner as unknown as { session: unknown; state: string }).session = null;
        (runner as unknown as { session: unknown; state: string }).state = "idle";
        const controller = new GraphController(runner);
        await controller.executeToolAsync("", "capture_arm", { signals: [{ nodeId: "motor", property: "current" }] });
        const out = payload(await controller.executeToolAsync("", "sim_run", { steps: 4, dt: 0.5 }));
        expect(runner.session).not.toBeNull();
        expect(out.from).toBe(0);
        expect(out.to).toBeCloseTo(2, 9);
        expect(payload(await controller.executeToolAsync("", "capture_read", {})).samples).toBe(4);
        // the runner's clock moved with the run, so the next run continues from here
        const again = payload(await controller.executeToolAsync("", "sim_run", { steps: 2, dt: 0.5 }));
        expect(again.from).toBeCloseTo(2, 9);
        expect(again.to).toBeCloseTo(3, 9);
    });

    it("re-arming resets rather than appending two spans of time", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        await controller.executeToolAsync("", "capture_arm", { signals: [{ nodeId: "motor", property: "current" }] });
        await controller.executeToolAsync("", "sim_run", { steps: 3, dt: 0.1 });
        await controller.executeToolAsync("", "capture_arm", { signals: [{ nodeId: "motor", property: "current" }] });
        await controller.executeToolAsync("", "sim_run", { steps: 2, dt: 0.1 });
        expect(payload(await controller.executeToolAsync("", "capture_read", {})).samples).toBe(2);
    });

    it("refuses to arm on a property the node does not have", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        const result = await controller.executeToolAsync("", "capture_arm", { signals: [{ nodeId: "motor", property: "nope" }] });
        expect(result.ok).toBe(false);
    });
});

describe("sweep", () => {
    it("returns one window per cell and never records the settle phase", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        const out = payload(
            await controller.executeToolAsync("", "sweep_run", {
                cells: [
                    { label: "earth", nodes: [{ nodeId: "motor", properties: { gravity: 9.81 } }] },
                    { label: "orbital", nodes: [{ nodeId: "motor", properties: { gravity: 0 } }] },
                ],
                signals: [{ nodeId: "motor", property: "current" }],
                dt: 0.1,
                settleSteps: 4,
                captureSteps: 3,
            })
        );

        const results = out.results as Array<{ label: string; t: number[]; signals: Array<{ values: number[] }> }>;
        expect(results.length).toBe(2);
        expect(results.map((r) => r.label)).toEqual(["earth", "orbital"]);
        // captureSteps only: the four settle ticks are run but not recorded.
        for (const cell of results) expect(cell.t.length).toBe(3);
        // Gravity 0 in the second cell drives the signal to zero, which is the
        // whole point of sweeping the property rather than restarting.
        expect(results[1].signals[0].values.every((v) => v === 0)).toBe(true);
    });

    it("rejects a grid with no capture window", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        const result = await controller.executeToolAsync("", "sweep_run", {
            cells: [{ nodes: [] }],
            signals: [{ nodeId: "motor", property: "current" }],
            dt: 0.1,
            captureSteps: 0,
        });
        expect(result.ok).toBe(false);
    });
});

describe("change notification", () => {
    it("emits on every mutation, which is what lets the view stay a view", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        const seen: string[] = [];
        controller.onChanged = (uri: string) => seen.push(uri);

        await controller.executeToolAsync("", "node_set_property", { nodeId: "motor", key: "gravity", value: 1.62 });
        await controller.executeToolAsync("", "sim_run", { steps: 1, dt: 0.1 });

        expect(seen).toContain("spk://graph/node/motor");
        expect(seen).toContain("spk://graph");
        expect(seen).toContain("spk://graph/state");
    });

    it("stays silent when a mutation is refused", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        const seen: string[] = [];
        controller.onChanged = (uri: string) => seen.push(uri);

        await controller.executeToolAsync("", "node_set_property", { nodeId: "fault", key: "airGap", value: 1 });
        expect(seen).toEqual([]);
    });
});

/**
 * The WoT surface.
 *
 * What is worth asserting is conformance, not shape: a Thing Description that
 * a validator rejects is worse than no Thing Description, because it is
 * offered as a standard and is not one. The three mandatory points of TD 1.1
 * are `title`, `security` and non-empty `forms`, and each has been omitted by
 * an implementation at some point precisely because nothing local breaks.
 */
describe("Thing Description", () => {
    it("carries what TD 1.1 makes mandatory", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        const td = payload(await controller.executeToolAsync("", "node_thing_description", { nodeId: "pmsm" }));
        expect(td["@context"]).toContain("https://www.w3.org/2022/wot/td/v1.1");
        expect(td.title).toBeTruthy();
        // A local graph has no authentication, which is still a security
        // configuration and is spelled out rather than omitted.
        expect(td.security).toBe("nosec_sc");
        expect((td.securityDefinitions as Record<string, { scheme: string }>).nosec_sc.scheme).toBe("nosec");
        for (const affordance of Object.values(td.properties as Record<string, { forms?: unknown[] }>)) {
            expect(Array.isArray(affordance.forms)).toBe(true);
            expect(affordance.forms!.length).toBeGreaterThan(0);
        }
    });

    it("puts the canonical unit in `unit` and the ontology alongside", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        const td = payload(await controller.executeToolAsync("", "node_thing_description", { nodeId: "pmsm" }));
        const props = td.properties as Record<string, Record<string, unknown>>;
        expect(props.frequency.unit).toBe("Hz");
        expect(props.frequency["qudt:unit"]).toBe("unit:HZ");
        expect(props.frequency.type).toBe("number");
        expect(props.current["qudt:unit"]).toBe("unit:A");
        // `readOnly` defaults to false in TD 1.1, so it is emitted only where
        // it is true.
        expect(props.torque.readOnly).toBe(true);
        expect(props.frequency.readOnly).toBeUndefined();
    });

    it("describes only what the node declares", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        const td = payload(await controller.executeToolAsync("", "node_thing_description", { nodeId: "pmsm" }));
        expect(Object.keys(td.properties as object).sort()).toEqual(["current", "frequency", "torque"]);
    });
});

/**
 * Loading a plugin, and refusing a graph that needs one.
 *
 * These two belong together: the second is what makes the first necessary.
 * A catalogue that can grow after boot means a saved graph can outlive the
 * plugin that gave it meaning, and the dangerous outcome is not an error, it
 * is a graph that loads cleanly and does nothing.
 */
describe("plugins", () => {
    it("refuses to load a plugin when the host supplied no loader", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        const r = await controller.executeToolAsync("", "plugin_load", { url: "../bundle/X.js", globalName: "X" });
        expect(r.ok).toBe(false);
        expect(r.ok === false && r.error).toContain("without a plugin loader");
    });

    it("reports the types a plugin added, so a plugin that adds none is visible", async () => {
        const { runner, registry } = makeRunner();
        const loader = jest.fn(async () => {
            registry.register("Tensegrity.Element:bar", () => ({}) as never, {
                label: "Bar",
                inputPorts: [],
                outputPorts: [],
            });
            return { activated: ["tensegrity"], missing: [] };
        });
        const controller = new GraphController(runner, { pluginLoader: loader });
        const r = payload(await controller.executeToolAsync("", "plugin_load", { url: "../bundle/T.js", globalName: "SpkPluginTensegrity" }));
        expect(loader).toHaveBeenCalledWith({ url: "../bundle/T.js", globalName: "SpkPluginTensegrity", id: "SpkPluginTensegrity" });
        expect(r.added).toEqual(["Tensegrity.Element:bar"]);
        expect(r.addedCount).toBe(1);
        expect(r.activated).toEqual(["tensegrity"]);
    });

    it("hands back the loader's failure rather than a bare false", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner, {
            pluginLoader: async () => {
                throw new Error('failed to load "../bundle/T.js" (missing, blocked by CSP, or cross-origin without CORS)');
            },
        });
        const r = await controller.executeToolAsync("", "plugin_load", { url: "../bundle/T.js", globalName: "T" });
        expect(r.ok).toBe(false);
        expect(r.ok === false && r.error).toContain("blocked by CSP");
    });

    it("refuses a graph whose node types are missing, and names them", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        const graph = {
            nodes: [
                { id: "n1", typeId: "Tensegrity.Element:cable" },
                { id: "n2", typeId: "Tensegrity.Element:bar" },
            ],
            connections: [],
        };
        const r = await controller.executeToolAsync("", "graph_load", { graph });
        expect(r.ok).toBe(false);
        // Both names, because fixing one at a time is the slow way to find out
        // the whole plugin is absent.
        expect(r.ok === false && r.error).toContain("Tensegrity.Element:cable");
        expect(r.ok === false && r.error).toContain("Tensegrity.Element:bar");
        expect(r.ok === false && r.error).toContain("plugin_load");
    });

    it("loads a graph whose types are all present", async () => {
        const { runner, registry } = makeRunner();
        registry.register("Tensegrity.Element:bar", () => ({}) as never, { label: "Bar", inputPorts: [], outputPorts: [] });
        const controller = new GraphController(runner);
        const r = await controller.executeToolAsync("", "graph_load", { graph: { nodes: [{ id: "n1", typeId: "Tensegrity.Element:bar" }], connections: [] } });
        expect(r.ok).toBe(true);
    });

    it("loads a graph whose nodes carry no type, which predates type tracking", async () => {
        const { runner } = makeRunner();
        const controller = new GraphController(runner);
        const r = await controller.executeToolAsync("", "graph_load", { graph: { nodes: [{ id: "n1", label: "Legacy" }], connections: [] } });
        expect(r.ok).toBe(true);
    });
});
