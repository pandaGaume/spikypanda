import { RuntimeGraphBuilder, Session } from "spikypanda-core";
import type { GraphViewer } from "../../dev/nodeeditor/src/components/graph-viewer";
import { LiveBinder } from "../../dev/nodeeditor/src/live-binder";
import { FeedbackChannelNode } from "../../dev/plugins/control/src/feedback/channel.node";
import { NumberConstantNode } from "../../dev/plugins/logic/src/nodes/constant";
import { TurbinePayloadNode } from "../../dev/plugins/physics/src/mechanical/load/turbine-payload.node";

function viewerWithBinding(source: unknown, target: unknown, fromSlot: string, toSlot: string): GraphViewer {
    const from = { name: fromSlot };
    const to = { name: toSlot };
    return {
        nodes: [
            { inputs: [], outputs: [from], item: { data: source } },
            { inputs: [to], outputs: [], item: { data: target } },
        ],
        connections: [{ from, to }],
        onConnectionAdded: null,
        onConnectionRemoved: null,
    } as unknown as GraphViewer;
}

afterEach(() => jest.restoreAllMocks());

describe("LiveBinder writable targets", () => {
    test("Feedback still feeds the turbine runtime without subscribing or writing to its read-only speed getter", () => {
        const warnings = jest.spyOn(console, "warn").mockImplementation(() => undefined);
        const speed = new NumberConstantNode();
        speed.value = 120;
        const feedback = new FeedbackChannelNode();
        const turbine = new TurbinePayloadNode();
        const subscriptions = jest.spyOn(feedback.onPropertyChanged, "add");
        const binder = new LiveBinder(viewerWithBinding(feedback, turbine, "output", "angularVelocity"));
        const graph = new RuntimeGraphBuilder()
            .withMode("dynamic")
            .withNodes(speed, feedback, turbine)
            .withChannel(speed, feedback, "value", "input")
            .withChannel(feedback, turbine, "output", "angularVelocity")
            .build();
        const session = new Session(graph);

        for (let tick = 0; tick < 10; tick++) session.run(tick * 1e-4);
        expect(turbine.angularVelocity).toBe(120);
        speed.value = 200;
        for (let tick = 10; tick < 20; tick++) session.run(tick * 1e-4);
        expect(turbine.angularVelocity).toBe(200);
        expect(subscriptions).not.toHaveBeenCalled();
        expect(feedback.onPropertyChanged.hasObservers()).toBe(false);
        expect(warnings).not.toHaveBeenCalled();
        binder.dispose();
    });

    test("inherited editable setters still receive the seed and subsequent property changes", () => {
        class EditableTarget extends NumberConstantNode {}
        const source = new NumberConstantNode();
        source.value = 7;
        const target = new EditableTarget();
        const subscriptions = jest.spyOn(source.onPropertyChanged, "add");
        const binder = new LiveBinder(viewerWithBinding(source, target, "value", "value"));

        expect(target.value).toBe(7);
        source.value = 9;
        expect(target.value).toBe(9);
        expect(subscriptions).toHaveBeenCalledTimes(1);
        binder.dispose();
        source.value = 10;
        expect(target.value).toBe(9);
    });

    test("an inherited non-writable data property is skipped before seeding or subscribing", () => {
        const warnings = jest.spyOn(console, "warn").mockImplementation(() => undefined);
        const source = new NumberConstantNode();
        source.value = 7;
        const target = Object.create(Object.freeze({ inputValue: 42 })) as { inputValue: number };
        const subscriptions = jest.spyOn(source.onPropertyChanged, "add");
        const binder = new LiveBinder(viewerWithBinding(source, target, "value", "inputValue"));

        source.value = 9;
        expect(target.inputValue).toBe(42);
        expect(subscriptions).not.toHaveBeenCalled();
        expect(warnings).not.toHaveBeenCalled();
        binder.dispose();
    });

    test.each([["value", "_enable"], ["_enabled", "value"]])("control slots remain unbound: %s to %s", (fromSlot, toSlot) => {
        const source = new NumberConstantNode();
        source.value = 7;
        const target = new NumberConstantNode();
        const subscriptions = jest.spyOn(source.onPropertyChanged, "add");
        const binder = new LiveBinder(viewerWithBinding(source, target, fromSlot, toSlot));

        source.value = 9;
        expect(target.value).toBe(0);
        expect(subscriptions).not.toHaveBeenCalled();
        binder.dispose();
    });
});
