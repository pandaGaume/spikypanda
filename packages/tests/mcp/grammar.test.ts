import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { McpGrammar, type McpTool } from "@cyanmycelium/mcp-core";
import { LoopbackTransport, McpServerBuilder, type McpServer } from "@cyanmycelium/mcp-core/server";
import { NodeRegistry } from "spikypanda-core";
import type { GraphRunner } from "spikypanda-nodeeditor";
import { GraphAdapter } from "spikypanda-mcp/graph.adapter";
import { GraphBehavior } from "spikypanda-mcp/graph.behavior";
import { RuntimeBehavior } from "spikypanda-mcp/runtime.behavior";
import { WidgetAdapter } from "spikypanda-mcp/widget.adapter";
import { WidgetBehavior } from "spikypanda-mcp/widget.behavior";
import en from "spikypanda-mcp/grammars/spk-en";
import fr from "spikypanda-mcp/grammars/spk-fr";

interface Schema {
    properties?: Record<string, Schema>;
    items?: Schema;
    required?: string[];
}

function propertyPaths(schema: Schema, prefix = ""): string[] {
    return Object.entries(schema.properties ?? {}).flatMap(([name, value]) => {
        const path = `${prefix}${name}`;
        return [path, ...propertyPaths(value, `${path}.`), ...(value.items ? propertyPaths(value.items, `${path}.`) : [])];
    });
}

function surfaces() {
    const studio = new GraphBehavior(new GraphAdapter({} as GraphRunner));
    const runtime = RuntimeBehavior.on(new NodeRegistry());
    const widget = new WidgetBehavior(new WidgetAdapter({ tiles: () => [] }));
    const tools = [...new Map([...studio.getTools(), ...runtime.getTools(), ...widget.getTools()].map((tool) => [tool.name, tool])).values()];
    const resources = [...new Map([...studio.getResources(), ...runtime.getResources()].map((resource) => [resource.uri, resource])).values()];
    const templates = [...studio.getResourceTemplates(), ...runtime.getResourceTemplates()];
    return { studio, runtime, widget, tools, resources, templates };
}

function localizedServer(behavior: GraphBehavior | RuntimeBehavior, locale: string): McpServer {
    const [transport] = LoopbackTransport.createPair();
    const server = new McpServerBuilder()
        .withTransport(transport)
        .register(behavior)
        .withGrammarResolver(() => `default:${locale}`)
        .build() as McpServer;
    const initialized = server.initialize({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "grammar-test", version: "1" } },
    });
    expect(initialized.error).toBeUndefined();
    return server;
}

function listedTools(behavior: GraphBehavior | RuntimeBehavior, locale: string): McpTool[] {
    const server = localizedServer(behavior, locale);
    const listed = server.toolsList({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    expect(listed.error).toBeUndefined();
    return (listed.result as { tools: McpTool[] }).tools;
}

describe("MCP grammar coverage and installed-core localisation", () => {
    it.each([
        ["en", en],
        ["fr", fr],
    ] as const)("keeps the bundled %s module identical to its editable JSON", (locale, grammar) => {
        const source = readFileSync(resolve(__dirname, `../../dev/mcp/grammars/spk-${locale}.json`), "utf8");
        expect(grammar).toEqual(JSON.parse(source));
        expect(source).not.toContain(String.fromCharCode(0x2014));
    });

    it.each([
        ["en", en],
        ["fr", fr],
    ] as const)("covers every actual tool, parameter, resource and template in %s", (_locale, grammar) => {
        const surface = surfaces();
        expect(McpGrammar.fromJSON(grammar).check(surface)).toEqual([]);
        expect(Object.keys(grammar.tools).sort()).toEqual(surface.tools.map((tool) => tool.name).sort());
        expect(Object.keys(grammar.resources).sort()).toEqual(surface.resources.map((resource) => resource.uri).sort());
        expect(Object.keys(grammar.templates).sort()).toEqual(surface.templates.map((template) => template.uriTemplate).sort());
        const entries = grammar.tools as Record<string, { description: string; properties?: Record<string, string> }>;
        for (const tool of surface.tools) {
            expect(entries[tool.name].description.trim().length).toBeGreaterThan(0);
            expect(Object.keys(entries[tool.name].properties ?? {}).sort()).toEqual(propertyPaths(tool.inputSchema as Schema).sort());
            for (const text of Object.values(entries[tool.name].properties ?? {})) expect(text.trim().length).toBeGreaterThan(0);
        }
    });

    it("keeps Studio, runtime and widget profiles restricted to their own published surfaces", () => {
        const { studio, runtime, widget } = surfaces();
        for (const behavior of [studio, runtime, widget]) {
            expect(behavior.listGrammarKeys()).toEqual(["default:en", "default:fr"]);
            for (const locale of ["en", "fr"]) {
                const grammar = behavior.getGrammar(`default:${locale}`)!;
                expect(grammar.check({ tools: behavior.getTools(), resources: behavior.getResources(), templates: behavior.getResourceTemplates() })).toEqual([]);
                expect(Object.keys(grammar.toJSON().tools ?? {}).sort()).toEqual(
                    behavior
                        .getTools()
                        .map((tool) => tool.name)
                        .sort()
                );
            }
        }
    });

    it("publishes French wording for nested Studio array members through core 1.6", () => {
        const { studio } = surfaces();
        const sweep = listedTools(studio, "fr").find((tool) => tool.name === "sweep_run")!;
        expect(sweep.description).toBe(fr.tools.sweep_run.description);
        const schema = sweep.inputSchema as Schema;
        const nodeId = schema.properties!.cells.items!.properties!.nodes.items!.properties!.nodeId;
        expect((nodeId as { description?: string }).description).toBe(fr.tools.sweep_run.properties["cells.nodes.nodeId"]);
        const signal = schema.properties!.signals.items!.properties!.property;
        expect((signal as { description?: string }).description).toBe(fr.tools.sweep_run.properties["signals.property"]);
    });

    it.each(["en", "fr"])("localises runtime tools and nested document parameters in %s without provider wiring", (locale) => {
        const { runtime } = surfaces();
        const grammar = locale === "fr" ? fr : en;
        const tools = listedTools(runtime, locale);
        expect(tools).toHaveLength(7);
        const build = tools.find((tool) => tool.name === "document_build")!;
        expect(build.description).toBe(grammar.tools.document_build.description);
        const schema = build.inputSchema as Schema;
        const typeId = schema.properties!.spec.properties!.nodes.items!.properties!.typeId;
        expect((typeId as { description?: string }).description).toBe(grammar.tools.document_build.properties["spec.nodes.typeId"]);
    });

    it("localises the dynamic resource contracts advertised by the Studio", () => {
        const { studio } = surfaces();
        const server = localizedServer(studio, "fr");
        const listed = server.resourcesTemplatesList({ jsonrpc: "2.0", id: 3, method: "resources/templates/list" });
        expect(listed.error).toBeUndefined();
        const templates = (listed.result as { resourceTemplates: Array<{ uriTemplate: string; description?: string }> }).resourceTemplates;
        expect(templates.map((template) => template.uriTemplate).sort()).toEqual(["spk://capture/{captureId}", "spk://graph/node/{nodeId}"]);
        expect(templates.find((template) => template.uriTemplate === "spk://capture/{captureId}")?.description).toBe(fr.templates["spk://capture/{captureId}"].description);
    });

    it("declares the value required for a property write, while reads need only the node and key", () => {
        const { studio } = surfaces();
        const tools = new Map(studio.getTools().map((tool) => [tool.name, tool]));
        expect((tools.get("node_set_property")!.inputSchema as Schema).required).toContain("value");
        expect((tools.get("node_get_property")!.inputSchema as Schema).required).toEqual(["nodeId", "key"]);
    });
});
