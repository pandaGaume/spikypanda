import { McpGrammar, type McpGrammarData } from "@cyanmycelium/mcp-core";
import en from "./spk-en.js";
import fr from "./spk-fr.js";

interface GrammarSurface {
    tools: ReadonlyArray<{ name: string }>;
    resources: ReadonlyArray<{ uri: string }>;
    templates: ReadonlyArray<{ uriTemplate: string }>;
}

/** Localise each host's own surface, without advertising another host's tools. */
export function grammarProfilesFor(surface: GrammarSurface): Map<string, McpGrammar> {
    const profiles = new Map<string, McpGrammar>();
    for (const [locale, data] of [
        ["en", en],
        ["fr", fr],
    ] as const) {
        const source = data as McpGrammarData;
        const select = <T>(entries: Record<string, T> | undefined, names: ReadonlyArray<string>): Record<string, T> =>
            Object.fromEntries(names.filter((name) => entries?.[name] !== undefined).map((name) => [name, entries![name]]));
        profiles.set(
            `default:${locale}`,
            McpGrammar.fromJSON({
                tools: select(
                    source.tools,
                    surface.tools.map((tool) => tool.name)
                ),
                resources: select(
                    source.resources,
                    surface.resources.map((resource) => resource.uri)
                ),
                templates: select(
                    source.templates,
                    surface.templates.map((template) => template.uriTemplate)
                ),
            })
        );
    }
    return profiles;
}
