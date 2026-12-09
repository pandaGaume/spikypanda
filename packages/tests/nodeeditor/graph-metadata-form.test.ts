/**
 * The logic of the graph metadata section of the property panel
 * (`GraphMetadataForm`), without a DOM. The holder is a plain object, as the
 * viewer is to the form: a `metadata` property, read and replaced whole.
 */
import type { IMetadata } from "spikypanda-core";
import { GraphMetadataForm, type MetadataHolder } from "spikypanda-nodeeditor";

function holder(metadata?: IMetadata): MetadataHolder & { writes: number } {
    let current = metadata ? structuredClone(metadata) : undefined;
    const h = {
        writes: 0,
        get metadata() {
            return current ? structuredClone(current) : undefined;
        },
        set metadata(value: IMetadata | undefined) {
            h.writes += 1;
            current = value ? structuredClone(value) : undefined;
        },
    };
    return h;
}

describe("GraphMetadataForm", () => {
    it("writes a text field, and an empty one removes it", () => {
        const h = holder();
        const form = new GraphMetadataForm(h);
        expect(form.commitText("displayName", "Pitch sweep")).toEqual([]);
        expect(form.commitText("name", "  sweep  ")).toEqual([]);
        expect(h.metadata).toEqual({ displayName: "Pitch sweep", name: "sweep" });
        expect(form.commitText("displayName", "")).toEqual([]);
        expect(form.commitText("name", "")).toEqual([]);
        expect(h.metadata).toBeUndefined();
    });

    it("refuses with graph-core's message and writes nothing", () => {
        const h = holder({ name: "sweep" });
        const form = new GraphMetadataForm(h);
        expect(form.commitText("name", "two words")).toEqual(["name must be a non-empty identifier with no whitespace"]);
        expect(h.writes).toBe(0);
        expect(form.text("name")).toBe("sweep");
    });

    it("writes the default grammar field by field, and removes it when emptied", () => {
        const h = holder();
        const form = new GraphMetadataForm(h);
        form.commitGrammar("description", "Sweeps the pitch.");
        form.commitGrammar("instructions", "Set pitch, then run.");
        expect(h.metadata).toEqual({ grammar: { description: "Sweeps the pitch.", instructions: "Set pitch, then run." } });
        form.commitGrammar("description", "");
        form.commitGrammar("instructions", "");
        expect(h.metadata).toBeUndefined();
    });

    it("adds an empty translation, makes it active, and writes to it only", () => {
        const h = holder({ grammar: { description: "en", instructions: "steps" } });
        const form = new GraphMetadataForm(h);
        expect(form.addLocale(" fr ")).toEqual([]);
        expect(form.activeLocale).toBe("fr");
        expect(form.grammarText("description")).toBe("");
        form.commitGrammar("description", "fr");
        expect(h.metadata).toEqual({ grammar: { description: "en", instructions: "steps" }, grammars: { fr: { description: "fr" } } });
        // An emptied translation keeps its tab.
        form.commitGrammar("description", "");
        expect(h.metadata!.grammars).toEqual({ fr: {} });
        expect(form.locales()).toEqual(["fr"]);
    });

    it.each([
        ["", "Enter a locale code without spaces, such as fr or fr-CA"],
        ["fr CA", "Enter a locale code without spaces, such as fr or fr-CA"],
        ["fr", "The fr translation is already there"],
    ])("refuses the locale %p", (code, problem) => {
        const form = new GraphMetadataForm(holder({ grammars: { fr: {} } }));
        expect(form.addLocale(code)).toEqual([problem]);
    });

    it("removes a translation and goes back to the default tab", () => {
        const h = holder({ grammars: { fr: { description: "fr" }, de: { description: "de" } } });
        const form = new GraphMetadataForm(h);
        form.activeLocale = "fr";
        form.removeLocale("fr");
        expect(form.activeLocale).toBeNull();
        expect(h.metadata).toEqual({ grammars: { de: { description: "de" } } });
        form.removeLocale("de");
        expect(h.metadata).toBeUndefined();
    });

    it("says which grammar a locale gets, as grammarFor chooses it", () => {
        const form = new GraphMetadataForm(holder({ grammar: { description: "en" }, grammars: { fr: { description: "fr" }, "fr-CA": {} } }));
        expect(form.resolution("fr-CA")).toEqual({ source: "exact", locale: "fr-CA" });
        expect(form.resolution("fr-BE")).toEqual({ source: "language", locale: "fr" });
        expect(form.resolution("de")).toEqual({ source: "default" });
        expect(new GraphMetadataForm(holder({ name: "x" })).resolution("de")).toEqual({ source: "none" });
    });

    it("falls back to the default tab when the active translation disappears", () => {
        const h = holder({ grammars: { fr: {} } });
        const form = new GraphMetadataForm(h);
        form.activeLocale = "fr";
        h.metadata = undefined;
        expect(form.activeLocale).toBeNull();
    });

    it("shows extensions as JSON, read only", () => {
        expect(new GraphMetadataForm(holder({ extensions: { "spk:origin": "report" } })).extensionsText()).toBe('{\n  "spk:origin": "report"\n}');
        expect(new GraphMetadataForm(holder()).extensionsText()).toBe("");
    });
});
