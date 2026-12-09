/**
 * Graph metadata (graph-core `IMetadata`: name, displayName, description,
 * MCP grammars): kept by the GraphViewer, written in the `.spikypanda`
 * document under `model.metadata`, read and changed through MCP.
 *
 * The viewer is a real `GraphViewer` built without its constructor: Jest runs
 * without a DOM, and an empty graph is enough for the metadata path of
 * `save()` / `load()` / `serialize()`, which is the code under test.
 */
import { buildDocument, checkDocument, grammarFor, instantiateDocument, NodeRegistry, type IMetadata } from "spikypanda-core";
import { GraphViewer, type GraphRunner } from "spikypanda-nodeeditor";
import { GraphController } from "spikypanda-mcp/graph.controller";
import { URI_GRAPH } from "spikypanda-mcp/resource.uri";

const METADATA: IMetadata = {
    name: "rs385-pitch-sweep",
    displayName: "RS-385 pitch sweep",
    description: "Motor current and vibration over a sweep of the shaft pitch.",
    grammar: { description: "Sweeps the pitch of an RS-385 motor.", instructions: "Set pitch on the Scene node, then run." },
    grammars: { fr: { description: "Balaye l'inclinaison d'un moteur RS-385.", instructions: "Régler pitch sur le nœud Scene, puis lancer." } },
    extensions: { "spk:origin": "report" },
};

/** A GraphViewer with no DOM and an empty graph. */
function emptyViewer(): GraphViewer {
    const viewer = Object.create(GraphViewer.prototype) as GraphViewer;
    const fields = viewer as unknown as Record<string, unknown>;
    fields.nodes = [];
    fields.connections = [];
    fields.selectedNodes = new Set();
    fields.dashboard = null;
    fields.onSelectionChanged = null;
    fields.onMetadataChanged = null;
    fields._registry = null;
    fields._linkRegistry = null;
    return viewer;
}

describe("GraphViewer metadata", () => {
    it("survives save then load, whole and as a copy", () => {
        const source = emptyViewer();
        source.metadata = METADATA;
        const json = source.save();
        expect(JSON.parse(json).model.metadata).toEqual(METADATA);

        const target = emptyViewer();
        target.load(json);
        expect(target.metadata).toEqual(METADATA);
        expect(target.serialize().metadata).toEqual(METADATA);

        // The getter hands out a copy: mutating it changes nothing.
        target.metadata!.grammar!.instructions = "changed";
        expect(target.metadata).toEqual(METADATA);
    });

    it("loads an older file without metadata, and clears what was there", () => {
        const viewer = emptyViewer();
        viewer.metadata = METADATA;
        viewer.load(JSON.stringify({ version: 4, layout: { nodes: [], connections: [] }, model: { nodes: [], connections: [] }, dashboards: [] }));
        expect(viewer.metadata).toBeUndefined();
        expect("metadata" in viewer.serialize()).toBe(false);
        expect("metadata" in JSON.parse(viewer.save()).model).toBe(false);
    });

    it("loads the serialize() shape that graph_save returns", () => {
        const source = emptyViewer();
        source.metadata = METADATA;
        const target = emptyViewer();
        target.load(JSON.stringify(source.serialize()));
        expect(target.metadata).toEqual(METADATA);
    });

    it("tells the host when the metadata changes", () => {
        const viewer = emptyViewer();
        const seen: Array<IMetadata | undefined> = [];
        viewer.onMetadataChanged = (metadata) => seen.push(metadata);
        viewer.metadata = { name: "a" };
        viewer.metadata = undefined;
        expect(seen).toEqual([{ name: "a" }, undefined]);
    });
});

describe("graph metadata through MCP", () => {
    function setup() {
        const viewer = emptyViewer();
        const controller = new GraphController({ viewer } as unknown as GraphRunner);
        const changed: string[] = [];
        controller.onChanged = (uri) => changed.push(uri);
        return { viewer, controller, changed };
    }

    it("graph_set_metadata sets the fields given, keeps the others, and null removes one", async () => {
        const { viewer, controller, changed } = setup();
        expect(await controller.executeToolAsync("", "graph_set_metadata", { name: "sweep", displayName: "Sweep" })).toEqual({ ok: true, data: { metadata: { name: "sweep", displayName: "Sweep" } } });
        expect(changed).toEqual([URI_GRAPH]);

        const grammar = { description: "What it does", instructions: "How to drive it" };
        await controller.executeToolAsync("", "graph_set_metadata", { grammar, displayName: null });
        expect(viewer.metadata).toEqual({ name: "sweep", grammar });

        // A field given replaces the field whole: no merge inside grammar.
        await controller.executeToolAsync("", "graph_set_metadata", { grammar: { description: "Only this" } });
        expect(viewer.metadata).toEqual({ name: "sweep", grammar: { description: "Only this" } });

        await controller.executeToolAsync("", "graph_set_metadata", { name: null, grammar: null });
        expect(viewer.metadata).toBeUndefined();
    });

    it("graph_describe returns the metadata, and the grammar for a locale", async () => {
        const { viewer, controller } = setup();
        viewer.metadata = METADATA;
        const plain = await controller.executeToolAsync("", "graph_describe", {});
        expect(plain.ok && (plain.data as { metadata: IMetadata }).metadata).toEqual(METADATA);

        const fr = await controller.executeToolAsync("", "graph_describe", { locale: "fr-CA" });
        expect(fr.ok && (fr.data as { grammar: unknown }).grammar).toEqual(METADATA.grammars!.fr);
        const de = await controller.executeToolAsync("", "graph_describe", { locale: "de" });
        expect(de.ok && (de.data as { grammar: unknown }).grammar).toEqual(METADATA.grammar);
    });

    it("written metadata ends up in graph_save, and graph_load brings it back", async () => {
        const { controller } = setup();
        await controller.executeToolAsync("", "graph_set_metadata", METADATA as Record<string, unknown>);
        const saved = await controller.executeToolAsync("", "graph_save", {});
        const other = setup();
        const loaded = await other.controller.executeToolAsync("", "graph_load", { graph: (saved as { data: { graph: unknown } }).data.graph });
        expect(loaded.ok).toBe(true);
        expect(other.viewer.metadata).toEqual(METADATA);
    });

    it.each([
        [{}, "give at least one of name, displayName, description, grammar, grammars, extensions"],
        [{ skill: "x" }, 'unknown field "skill"; fields are name, displayName, description, grammar, grammars, extensions'],
        [{ name: "two words" }, "name must be a non-empty identifier with no whitespace"],
        [{ displayName: 3 }, "displayName must be a string"],
        [{ grammar: "text" }, "grammar must be an object { description, instructions }"],
        [{ grammar: { description: "a", steps: "b" } }, 'grammar: unknown field "steps"; fields are description, instructions'],
        [{ grammars: { fr: { instructions: 1 } } }, "grammars.fr.instructions must be a string"],
        [{ grammars: [] }, "grammars must be an object keyed by locale code"],
        [{ extensions: "x" }, "extensions must be an object"],
        [{ name: "ok", grammar: 1 }, "grammar must be an object { description, instructions }"],
    ])("graph_set_metadata refuses %p and writes nothing", async (args, error) => {
        const { viewer, controller, changed } = setup();
        expect(await controller.executeToolAsync("", "graph_set_metadata", args)).toEqual({ ok: false, error });
        expect(viewer.metadata).toBeUndefined();
        expect(changed).toEqual([]);
    });
});

describe("graph metadata in core documents", () => {
    it("grammarFor, re-exported from graph-core: the exact locale, then the language, then grammar", () => {
        const metadata: IMetadata = { grammar: { description: "en" }, grammars: { fr: { description: "fr" }, "fr-CA": { instructions: "ca" } } };
        expect(grammarFor(metadata, "fr-CA")).toEqual({ instructions: "ca" });
        expect(grammarFor(metadata, "fr-BE")).toEqual({ description: "fr" });
        expect(grammarFor(metadata, "de")).toEqual({ description: "en" });
        expect(grammarFor(metadata)).toEqual({ description: "en" });
        expect(grammarFor(undefined, "fr")).toBeUndefined();
    });

    it("buildDocument writes it and instantiateDocument puts it on the runtime graph", () => {
        const doc = checkDocument(buildDocument(new NodeRegistry(), [], [], [], METADATA));
        expect(doc.model.metadata).toEqual(METADATA);
        const loaded = instantiateDocument(doc, new NodeRegistry());
        expect(loaded.graph.metadata).toEqual(METADATA);
        expect(instantiateDocument(checkDocument(buildDocument(new NodeRegistry(), [], [])), new NodeRegistry()).graph.metadata).toBeUndefined();
    });
});
