/**
 * The runtime surface's tools, as plain data: the catalogue (shared), the
 * documents, the sessions. Kept apart from the behavior so a test can read
 * them without loading the MCP server library.
 */
import { catalogueTools } from "./catalogue.js";

const SPEC_SCHEMA = {
    type: "object",
    description: "A document spec: node ids with their type ids and parameters, and the wires between ports; positions are laid out when absent",
    properties: {
        nodes: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    id: { type: "string" },
                    typeId: { type: "string" },
                    params: { type: "object" },
                    label: { type: "string" },
                    x: { type: "number" },
                    y: { type: "number" },
                },
                required: ["id", "typeId"],
            },
        },
        connections: {
            type: "array",
            items: {
                type: "object",
                properties: { from: { description: "[nodeId, outputPort] or { node, port }" }, to: { description: "[nodeId, inputPort] or { node, port }" } },
                required: ["from", "to"],
            },
        },
    },
    required: ["nodes", "connections"],
} as const;

const DOCUMENT_PROPERTIES = {
    name: { type: "string", description: "Stored document name; a non-empty name takes precedence over document." },
    document: { description: "Serialized .spikypanda JSON text or object, used when name is absent." },
} as const;

export interface RuntimeToolDefinition {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
}

export function runtimeTools(): RuntimeToolDefinition[] {
    return [
        ...catalogueTools(),
        {
            name: "document_validate",
            description:
                "Check a document specification against the current runtime registry without instantiating a session. Return ok and problems for structural and declared-unit checks. A valid structure does not prove numerical stability or the physical accuracy of a model.",
            inputSchema: { type: "object", properties: { spec: SPEC_SCHEMA }, required: ["spec"] },
        },
        {
            name: "document_build",
            description:
                "Build and serialize a document through the registry, applying initial parameters through node setters. Return its sha256 and node ids. With name, store it for later runtime calls; otherwise return its JSON text. The default store is in memory and this call does not replace the studio graph.",
            inputSchema: { type: "object", properties: { spec: SPEC_SCHEMA, name: { type: "string", description: "Store the document under this name" } }, required: ["spec"] },
        },
        {
            name: "document_instantiate",
            description:
                "Instantiate a document in a fresh runtime session without running it. Supply name or document. Return missing type ids, skipped connections, instantiated nodes, sceneBound and document sha256; inspect all of these before a run.",
            inputSchema: { type: "object", properties: { ...DOCUMENT_PROPERTIES } },
        },
        {
            name: "session_run",
            description:
                "Run a document in a fresh runtime session from t=0, independently of the visible studio runner. Apply settings before resetting the session. Tick count is round(duration/dt), limited to 2000000 by default. Keep at most 4096 samples per probe by default, raising sampleEvery automatically; this is stride selection without an anti-alias filter. Return the effective stride, series, first/last/min/max of retained samples, wall time in ms and document sha256. Host limits may differ.",
            inputSchema: {
                type: "object",
                properties: {
                    ...DOCUMENT_PROPERTIES,
                    dt: { type: "number", description: "Positive session seconds per tick." },
                    duration: { type: "number", description: "Non-negative session duration in seconds; tick count is round(duration/dt)." },
                    probes: {
                        type: "array",
                        description: "Numeric node properties to read at retained ticks, as { node, property }.",
                        items: { type: "object", properties: { node: { type: "string" }, property: { type: "string" } }, required: ["node", "property"] },
                    },
                    sampleEvery: {
                        type: "number",
                        description: "Requested sample stride, at least 1, rounded to an integer. It may be raised to respect the host sample limit, without anti-alias filtering.",
                    },
                    settings: {
                        type: "array",
                        description: "Property writes before session reset, as { node, property, value }, in the node's declared units.",
                        items: { type: "object", properties: { node: { type: "string" }, property: { type: "string" }, value: {} }, required: ["node", "property", "value"] },
                    },
                },
                required: ["dt", "duration", "probes"],
            },
        },
    ];
}
