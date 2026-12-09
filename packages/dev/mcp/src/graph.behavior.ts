/**
 * Behavior: what the world sees. Schemas only, no execution.
 *
 * The separation matters more here than it looks. The adapter can be swapped
 * (a different host, a headless session, a test double) without a client
 * noticing, and this file can be read as the API contract without chasing
 * implementation.
 *
 * Two conventions run through the surface.
 *
 * **Nodes are addressed by id, never by label.** Labels are for humans, they
 * are not unique, and two nodes of the same type routinely share one. Every
 * tool that takes a node takes `nodeId`, obtained from `graph_describe`.
 *
 * **There is no verb per question.** Gravity, orientation and fault severity
 * are properties of nodes, so they are set through `node_set_property` like
 * anything else. A `sim_toggle_gravity` would put state outside the graph,
 * where neither the view nor another client could see it.
 */
import { McpBehavior, type McpBehaviorOptions, type McpResource, type McpResourceTemplate, type McpTool } from "@cyanmycelium/mcp-core";
import type { GraphAdapter } from "./graph.adapter.js";
import { catalogueTools } from "./catalogue.js";
import { grammarProfilesFor } from "./grammars/profiles.js";
import { URI_GRAPH, URI_GRAPH_OVERVIEW, URI_GRAPH_STATE, URI_PLUGINS, URI_REGISTRY } from "./resource.uri.js";
import { METADATA_JSON_SCHEMA } from "spikypanda-core";

/** Reused by every tool that addresses a single node. */
const NODE_ID_PROPERTY = {
    nodeId: { type: "string", description: "Node id from `graph_describe`. Labels are never accepted: they are not unique." },
} as const;

/**
 * graph-core's JSON Schema of `IMetadata`, each field also accepting `null`
 * (which removes it in `graph_set_metadata`).
 */
const METADATA_PATCH_PROPERTIES = Object.fromEntries(
    Object.entries(METADATA_JSON_SCHEMA.properties).map(([key, schema]) => [key, { ...schema, type: [schema.type, "null"] }])
);

const NODE_CONFIGURATION_SCHEMA = {
    type: "object",
    properties: { ...NODE_ID_PROPERTY, properties: { type: "object", description: "Property keys from node_describe and their requested values, in the node's declared units." } },
    required: ["nodeId", "properties"],
} as const;

const CAPTURE_SIGNAL_SCHEMA = {
    type: "object",
    properties: { ...NODE_ID_PROPERTY, property: { type: "string", description: "Numeric property key from node_describe. A port name alone is not a property." } },
    required: ["nodeId", "property"],
} as const;

export class GraphBehavior extends McpBehavior {
    public static readonly NAMESPACE = "spk";

    public constructor(adapter: GraphAdapter, options: McpBehaviorOptions = {}) {
        super(adapter, { ...options, namespace: options.namespace ?? GraphBehavior.NAMESPACE });
    }

    protected override _buildResources(): McpResource[] {
        return [
            { uri: URI_PLUGINS, name: "Plugins", mimeType: "application/json" },
            { uri: URI_REGISTRY, name: "Node catalogue", mimeType: "application/json" },
            { uri: URI_GRAPH, name: "Graph", mimeType: "application/json" },
            { uri: URI_GRAPH_OVERVIEW, name: "Graph overview", mimeType: "application/json" },
            { uri: URI_GRAPH_STATE, name: "Simulation state", mimeType: "application/json" },
        ];
    }

    protected override _buildTemplate(): McpResourceTemplate[] {
        return [
            {
                uriTemplate: "spk://graph/node/{nodeId}",
                name: "Graph node",
                description: "Properties of a live graph node. Encode the node id as a URI path component.",
                mimeType: "application/json",
            },
            {
                uriTemplate: "spk://capture/{captureId}",
                name: "Capture",
                description: "The recorded samples of an armed capture, with aligned simulation timestamps and signal values.",
                mimeType: "application/json",
            },
        ];
    }

    protected override _buildGrammars() {
        return grammarProfilesFor({ tools: this._buildTools(), resources: this._buildResources(), templates: this._buildTemplate() });
    }

    protected override _buildTools(): McpTool[] {
        return [...this._catalogueTools(), ...this._graphTools(), ...this._nodeTools(), ...this._simulationTools(), ...this._captureTools()];
    }

    private _catalogueTools(): McpTool[] {
        return [
            {
                name: "plugin_list",
                description:
                    "Summarise the studio catalogue by node category. Categories are a proxy for provenance; the registry does not record which plugin registered each type.",
                inputSchema: { type: "object", properties: {} },
            },
            {
                name: "plugin_load",
                description:
                    "Load and activate a plugin bundle in the studio through the host loader. Return activated and missing plugins, added type ids and their count. A loaded bundle may add no type; inspect addedCount.",
                inputSchema: {
                    type: "object",
                    properties: {
                        url: {
                            type: "string",
                            description: "URL of the bundle, relative to the studio page or absolute. Must be same-origin unless the server sends CORS headers.",
                        },
                        globalName: { type: "string", description: 'The UMD global the bundle publishes, e.g. "SpkPluginTensegrity".' },
                        id: { type: "string", description: "Plugin id passed to activate(). Defaults to `globalName`." },
                    },
                    required: ["url", "globalName"],
                },
            },
            // The three catalogue tools, shared with the runtime surface (catalogue.ts).
            ...catalogueTools(),
        ];
    }

    private _graphTools(): McpTool[] {
        return [
            {
                name: "graph_describe",
                description:
                    "Return the graph currently shown by the studio, in the editor serialization format, with its metadata (name, displayName, description, MCP grammars) when it has any, node ids, types, layout and connections. Obtain node ids here before addressing instances.",
                inputSchema: {
                    type: "object",
                    properties: { locale: { type: "string", description: "Locale code such as fr or fr-CA. When given, the result also holds grammar: the graph's MCP grammar for that locale (the exact code, then the language without the region, then the default grammar)." } },
                },
            },
            {
                name: "graph_load",
                description:
                    "Replace the studio graph with a serialized document. Refuse missing node types; load their plugin first. Successful loading discards all armed captures. This changes the visible graph.",
                inputSchema: {
                    type: "object",
                    properties: { graph: { description: "Serialized graph, as the string produced by `graph_save` or as the equivalent object." } },
                    required: ["graph"],
                },
            },
            {
                name: "graph_save",
                description: "Serialize the current studio graph and return it in the graph field, suitable for graph_load. This does not save a file on disk.",
                inputSchema: { type: "object", properties: {} },
            },
            {
                name: "graph_overview",
                description:
                    "Return what the visible graph is, in one read: its metadata and its MCP grammar for the locale (read its instructions first), then every node with its type's purpose and its own metadata, then the links. No positions and no property values; use graph_describe and node_describe for those.",
                inputSchema: {
                    type: "object",
                    properties: { locale: { type: "string", description: "Locale code such as fr or fr-CA, used to choose each grammar (the exact code, then the language without the region, then the default grammar). Default: the default grammar." } },
                },
            },
            {
                name: "graph_set_metadata",
                description:
                    "Change the metadata of the visible graph, or of one node with nodeId: its name, displayName, description, MCP grammar and its translations. Each field given replaces that field as a whole; null removes it; fields not given are kept. The metadata is saved with the graph. Return the metadata after the change.",
                inputSchema: {
                    type: "object",
                    properties: { nodeId: { type: "string", description: "Node id from graph_describe. Absent: the metadata of the graph itself." }, ...METADATA_PATCH_PROPERTIES },
                },
            },
            {
                name: "graph_export_svg",
                description:
                    "Render the visible graph as an SVG document, with node positions from the canvas layout, or as a PNG rendered from it. Options limit ports to connected ones or hide them, cut the graph to a set of nodes, change link shape, skin and text size, or place boxes in compact columns. Return width, height, node and link counts, then the SVG text or one PNG image.",
                inputSchema: {
                    type: "object",
                    properties: {
                        format: { type: "string", enum: ["svg", "png"], description: "svg returns the document as text; png returns an image. Default svg." },
                        skin: { type: "string", description: "Skin name, such as light, dark or helios. Default: the skin on screen." },
                        ports: { type: "string", enum: ["all", "connected", "none"], description: "Ports to draw. With none, links meet the box sides. Default all." },
                        portLabels: { type: "boolean", description: "Draw port names. Default true." },
                        nodeIds: { type: "array", items: { type: "string" }, description: "Only these nodes, from graph_describe, and the links between them. Default every node." },
                        links: { type: "string", enum: ["bezier", "orthogonal", "straight"], description: "Link shape. Default bezier, as on the canvas." },
                        background: { type: "boolean", description: "Paint the skin background. Default true; false gives a transparent image." },
                        fontScale: { type: "number", description: "Text size factor, from 0.5 to 3. Default 1. Large values can make boxes overlap." },
                        linkWidth: { type: "number", description: "Link width in pixels, from 0.5 to 8. Default 2." },
                        padding: { type: "number", description: "Margin around the drawing in pixels, from 0 to 400. Default 40." },
                        scale: { type: "number", description: "Pixel ratio of the PNG, from 1 to 4. Default 2. Ignored for svg." },
                        layout: { type: "string", enum: ["canvas", "compact"], description: "canvas keeps the positions on screen; compact puts boxes in columns by link depth, for a page narrower than the canvas. The canvas is not changed. Default canvas." },
                        columnGap: { type: "number", description: "Compact layout: gap between columns in pixels, from 0 to 600." },
                        rowGap: { type: "number", description: "Compact layout: gap between boxes of a column in pixels, from 0 to 400." },
                    },
                },
            },
            {
                name: "graph_add_node",
                description:
                    "Instantiate a registered type in the visible graph, with ports and runtime data provided by its registry factory. Return the new instance id and its property description.",
                inputSchema: {
                    type: "object",
                    properties: {
                        type: { type: "string", description: "Node type id from `registry_list_nodes`." },
                        x: { type: "number", description: "Canvas x position. Layout only." },
                        y: { type: "number", description: "Canvas y position. Layout only." },
                    },
                    required: ["type"],
                },
            },
            {
                name: "graph_connect",
                description:
                    "Connect an output port to an input port on the visible graph. Port names come from node_list_ports. The editor resolves link type and compatibility; an invalid node, port or link is refused.",
                inputSchema: {
                    type: "object",
                    properties: {
                        from: {
                            type: "object",
                            description: "Source, as { nodeId, port } naming an output port.",
                            properties: { nodeId: { type: "string" }, port: { type: "string" } },
                            required: ["nodeId", "port"],
                        },
                        to: {
                            type: "object",
                            description: "Destination, as { nodeId, port } naming an input port.",
                            properties: { nodeId: { type: "string" }, port: { type: "string" } },
                            required: ["nodeId", "port"],
                        },
                    },
                    required: ["from", "to"],
                },
            },
            {
                name: "sweep_run",
                description:
                    "Run configurations sequentially on the current studio session. For each cell, configure nodes, run settleSteps without recording, then capture captureSteps. Session state and simulation time continue between cells; this is not an independent reset per cell. Existing captures are discarded. The call is synchronous and returns full windows without decimation; use bounded batches to control execution time and response size.",
                inputSchema: {
                    type: "object",
                    properties: {
                        cells: {
                            type: "array",
                            description: "One entry per cell: { label?, nodes: [{ nodeId, properties }] }.",
                            items: {
                                type: "object",
                                properties: {
                                    label: { type: "string", description: "Free-form name echoed back in the results." },
                                    nodes: { type: "array", description: "Node ids and property maps to configure for this cell.", items: NODE_CONFIGURATION_SCHEMA },
                                },
                                required: ["nodes"],
                            },
                        },
                        signals: { type: "array", description: "Numeric node properties to record in every cell, as { nodeId, property }.", items: CAPTURE_SIGNAL_SCHEMA },
                        dt: { type: "number", description: "Seconds per tick." },
                        settleSteps: { type: "integer", description: "Ticks to run before recording, so transients decay. Not recorded." },
                        captureSteps: { type: "integer", description: "Ticks to record. For a periodic reading, span a whole number of periods." },
                    },
                    required: ["cells", "signals", "dt", "captureSteps"],
                },
            },
            {
                name: "graph_configure",
                description:
                    "Configure several nodes in one call. Validate all ids, property names and editability before writing. If a setter fails, restore configured values where possible and report the failure. Setter side effects outside these values are not transactional. Inspect returned properties for accepted or transformed values.",
                inputSchema: {
                    type: "object",
                    properties: {
                        nodes: {
                            type: "array",
                            description: "One entry per node: { nodeId, properties: { key: value } }.",
                            items: NODE_CONFIGURATION_SCHEMA,
                        },
                    },
                    required: ["nodes"],
                },
            },
        ];
    }

    private _nodeTools(): McpTool[] {
        return [
            {
                name: "node_describe",
                description:
                    "Describe one visible node: its instance id, type, ports and properties with current values, editor kinds, declared units and editability. propertySource distinguishes declared metadata from reflection. Live object values may be represented by type tags.",
                inputSchema: { type: "object", properties: { ...NODE_ID_PROPERTY }, required: ["nodeId"] },
            },
            {
                name: "registry_thing_model",
                description:
                    "Build a W3C WoT Thing Model for one registered type, using its declared property schemas, UCUM units, available QUDT annotations and port links. It describes a type without instance addresses or forms.",
                inputSchema: {
                    type: "object",
                    properties: {
                        type: { type: "string", description: "Node type id as listed by `registry_list_nodes`." },
                        locale: { type: "string", description: "Preferred documentation locale." },
                    },
                    required: ["type"],
                },
            },
            {
                name: "node_thing_description",
                description:
                    "Build the W3C WoT Thing Description 1.1 of a live node. Include declared properties, read-only status, bounds, UCUM units and available QUDT annotations, with forms pointing to its resource URI.",
                inputSchema: { type: "object", properties: { ...NODE_ID_PROPERTY }, required: ["nodeId"] },
            },
            {
                name: "node_list_ports",
                description:
                    "List the exact input and output port names of one visible node. This describes ports; use node_describe to find numeric properties available for capture.",
                inputSchema: { type: "object", properties: { ...NODE_ID_PROPERTY }, required: ["nodeId"] },
            },
            {
                name: "node_get_property",
                description: "Read one property with its current value, declared type, unit and editability. Properties and output ports are separate contracts.",
                inputSchema: {
                    type: "object",
                    properties: { ...NODE_ID_PROPERTY, key: { type: "string", description: "Property key from `node_describe`." } },
                    required: ["nodeId", "key"],
                },
            },
            {
                name: "node_set_property",
                description:
                    "Write one editable property through the node setter. Gravity, attitude and fault severity are configured as node properties. Return the resulting property description; the setter may transform the requested value.",
                inputSchema: {
                    type: "object",
                    properties: {
                        ...NODE_ID_PROPERTY,
                        key: { type: "string", description: "Property key." },
                        value: { description: "New value, matching the property's declared type." },
                    },
                    required: ["nodeId", "key", "value"],
                },
            },
            {
                name: "node_set_properties",
                description:
                    "Configure several properties of one node after validating their names and editability. Report setter failures and attempt to restore configured values. Setter side effects outside these values are not transactional; inspect returned properties.",
                inputSchema: {
                    type: "object",
                    properties: { ...NODE_ID_PROPERTY, properties: { type: "object", description: "Property keys and their new values." } },
                    required: ["nodeId", "properties"],
                },
            },
        ];
    }

    private _simulationTools(): McpTool[] {
        return [
            {
                name: "sim_status",
                description:
                    "Return the visible runner state, hasSession, simulation time t in seconds, tickIndex and simRate in hertz when a session exists. An idle runner normally has no session.",
                inputSchema: { type: "object", properties: {} },
            },
            {
                name: "sim_run",
                description:
                    "Advance the visible studio runner by explicit ticks and sample armed captures after each tick. Pause Play first; create a session at t=0 when idle. Subsequent calls continue the same session. Execution is synchronous, with no tool-level tick or sample limit; use bounded calls and a time step appropriate for the model. Report when the session stops advancing.",
                inputSchema: {
                    type: "object",
                    properties: {
                        steps: { type: "integer", description: "Number of ticks to advance. Must be positive." },
                        dt: {
                            type: "number",
                            description:
                                "Seconds per tick. Must be positive. Match the graph's own time step; too coarse a dt changes the result rather than merely coarsening it.",
                        },
                    },
                    required: ["steps", "dt"],
                },
            },
            {
                name: "sim_reset",
                description:
                    "Stop the visible runner and tear down its session. The next sim_run creates a fresh session automatically. Armed capture definitions and their existing samples remain; re-arm or clear them before a new independent recording.",
                inputSchema: { type: "object", properties: {} },
            },
        ];
    }

    private _captureTools(): McpTool[] {
        return [
            {
                name: "capture_arm",
                description:
                    "Arm numeric node properties for sampling during subsequent sim_run ticks. Arming an existing capture name replaces its window. Read values through capture_read or its capture resource. Captures do not record ordinary Play ticks or every internal solver substep. Memory grows with the requested samples; no automatic decimation or export file is provided.",
                inputSchema: {
                    type: "object",
                    properties: {
                        captureId: { type: "string", description: 'Name for this capture. Defaults to "default".' },
                        signals: {
                            type: "array",
                            description: "Signals to record, as { nodeId, property }.",
                            items: CAPTURE_SIGNAL_SCHEMA,
                        },
                    },
                    required: ["signals"],
                },
            },
            {
                name: "capture_read",
                description:
                    "Return the full capture window with simulation timestamps t in seconds and one value array per signal, aligned by index. Missing or non-numeric samples retain their positions: internally NaN, serialized as null in JSON. No decimation or pagination is applied.",
                inputSchema: { type: "object", properties: { captureId: { type: "string", description: 'Capture name. Defaults to "default".' } } },
            },
            {
                name: "capture_clear",
                description: "Delete one capture and stop recording it. Other captures and the current simulation session remain.",
                inputSchema: { type: "object", properties: { captureId: { type: "string", description: 'Capture name. Defaults to "default".' } } },
            },
        ];
    }
}
