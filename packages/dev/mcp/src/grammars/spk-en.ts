// Generated from ../../grammars/spk-en.json. The grammar parity test verifies this bundled mirror.
export default {
    tools: {
        plugin_list: {
            description: "Summarise the studio catalogue by node category. Categories are a proxy for provenance; the registry does not record which plugin registered each type.",
        },
        plugin_load: {
            description:
                "Load and activate a plugin bundle in the studio through the host loader. Return activated and missing plugins, added type ids and their count. A loaded bundle may add no type; inspect addedCount.",
            properties: {
                url: "Bundle URL, relative to the studio page or absolute. Loading is subject to the page and server origin policies.",
                globalName: "UMD global exported by the bundle, for example SpkPluginPhysics.",
                id: "Plugin id passed to activate; defaults to globalName.",
            },
        },
        registry_list_nodes: {
            description:
                "List registered node types with ports, declared units, stream or signal kinds, signatures, standards and resolved documentation paths. This lists the current host registry, not installed packages.",
            properties: {
                locale: "Documentation locale, such as fr or en; English is the fallback. docLocales lists the available locales.",
            },
        },
        registry_search: {
            description:
                "Search registered signatures by required output quantities and units, capability tags or purpose text. Return ranked matches and the number of types carrying a signature; unsigned types cannot establish a semantic match.",
            properties: {
                requiredOutputs: "Requested outputs as { quantity, unit? }. Quantity and unit must match the registry vocabulary.",
                "requiredOutputs.quantity": "Quantity kind to produce, for example Concentration.",
                "requiredOutputs.unit": "Optional unit in the signature vocabulary, for example ppm.",
                capabilities: "Capability tags declared by signatures, such as prediction or exchange.",
                text: "Words searched in the purpose of each signed type.",
                limit: "Maximum match count; defaults to 10.",
            },
        },
        registry_describe_node: {
            description:
                "Describe one registered type with its ports, declared units and stream or signal kinds, signature and documentation paths. Use this contract before instantiating or wiring it.",
            properties: {
                type: "Exact node type id from registry_list_nodes or registry_search.",
                locale: "Documentation locale, such as fr or en; English is the fallback. docLocales lists the available locales.",
            },
        },
        registry_thing_model: {
            description:
                "Build a W3C WoT Thing Model for one registered type, using its declared property schemas, UCUM units, available QUDT annotations and port links. It describes a type without instance addresses or forms.",
            properties: {
                type: "Exact node type id from registry_list_nodes or registry_search.",
                locale: "Documentation locale, such as fr or en; English is the fallback. docLocales lists the available locales.",
            },
        },
        graph_describe: {
            description:
                "Return the graph currently shown by the studio, in the editor serialization format, with its metadata (name, displayName, description, MCP grammars) when it has any, node ids, types, layout and connections. Obtain node ids here before addressing instances.",
            properties: {
                locale: "Locale code such as fr or fr-CA. When given, the result also holds grammar: the graph's MCP grammar for that locale (the exact code, then the language without the region, then the default grammar).",
            },
        },
        graph_load: {
            description:
                "Replace the studio graph with a serialized document. Refuse missing node types; load their plugin first. Successful loading discards all armed captures. This changes the visible graph.",
            properties: {
                graph: "Editor graph object or its JSON text. graph_save returns it in the graph field; pass that field, not the whole result envelope.",
            },
        },
        graph_save: {
            description: "Serialize the current studio graph and return it in the graph field, suitable for graph_load. This does not save a file on disk.",
        },
        graph_overview: {
            description:
                "Return what the visible graph is, in one read: its metadata and its MCP grammar for the locale (read its instructions first), then every node with its type's purpose and its own metadata, then the links. No positions and no property values; use graph_describe and node_describe for those.",
            properties: {
                locale: "Locale code such as fr or fr-CA, used to choose each grammar (the exact code, then the language without the region, then the default grammar). Default: the default grammar.",
            },
        },
        graph_set_metadata: {
            description:
                "Change the metadata of the visible graph, or of one node with nodeId: its name, displayName, description, MCP grammar and its translations. Each field given replaces that field as a whole; null removes it; fields not given are kept. The metadata is saved with the graph. Return the metadata after the change.",
            properties: {
                nodeId: "Node id from graph_describe. Absent: the metadata of the graph itself.",
                name: "Stable identifier: no spaces, never translated.",
                displayName: "Human-readable label.",
                description: "Human-readable summary.",
                grammar: "MCP grammar in the document's language: { description, instructions }, both text. description says what the graph does; instructions say how to drive it.",
                "grammar.description": "What the graph does, for a client choosing among graphs.",
                "grammar.instructions": "How to drive the graph, for a client that has chosen it.",
                grammars: "Translations of the grammar by locale code (fr, fr-CA), each { description, instructions }. A translation replaces grammar as a whole for its locale.",
                extensions: "Free additions, under prefixed keys.",
            },
        },
        graph_export_svg: {
            description:
                "Render the visible graph as an SVG document, with node positions from the canvas layout, or as a PNG rendered from it. Options limit ports to connected ones or hide them, cut the graph to a set of nodes, change link shape, skin and text size, or place boxes in compact columns. Return width, height, node and link counts, then the SVG text or one PNG image.",
            properties: {
                format: "svg returns the document as text; png returns an image. Default svg.",
                skin: "Skin name, such as light, dark or helios. Default: the skin on screen.",
                ports: "Ports to draw: all, connected or none. With none, links meet the box sides. Default all.",
                portLabels: "Draw port names. Default true.",
                nodeIds: "Only these nodes, from graph_describe, and the links between them. Default every node.",
                links: "Link shape: bezier, orthogonal or straight. Default bezier, as on the canvas.",
                background: "Paint the skin background. Default true; false gives a transparent image.",
                fontScale: "Text size factor, from 0.5 to 3. Default 1. Large values can make boxes overlap.",
                linkWidth: "Link width in pixels, from 0.5 to 8. Default 2.",
                padding: "Margin around the drawing in pixels, from 0 to 400. Default 40.",
                scale: "Pixel ratio of the PNG, from 1 to 4. Default 2. Ignored for svg.",
                layout: "canvas keeps the positions on screen; compact puts boxes in columns by link depth, for a page narrower than the canvas. The canvas is not changed. Default canvas.",
                columnGap: "Compact layout: gap between columns in pixels, from 0 to 600.",
                rowGap: "Compact layout: gap between boxes of a column in pixels, from 0 to 400.",
            },
        },
        graph_add_node: {
            description:
                "Instantiate a registered type in the visible graph, with ports and runtime data provided by its registry factory. Return the new instance id and its property description.",
            properties: {
                type: "Exact node type id from registry_list_nodes or registry_search.",
                x: "Canvas x coordinate; layout only, defaults to 100.",
                y: "Canvas y coordinate; layout only, defaults to 100.",
            },
        },
        graph_connect: {
            description:
                "Connect an output port to an input port on the visible graph. Port names come from node_list_ports. The editor resolves link type and compatibility; an invalid node, port or link is refused.",
            properties: {
                from: "Source { nodeId, port }, identifying an output.",
                "from.nodeId": "Node id from graph_describe; use the id, not its display label.",
                "from.port": "Exact output port name from node_list_ports.",
                to: "Destination { nodeId, port }, identifying an input.",
                "to.nodeId": "Node id from graph_describe; use the id, not its display label.",
                "to.port": "Exact input port name from node_list_ports.",
            },
        },
        graph_configure: {
            description:
                "Configure several nodes in one call. Validate all ids, property names and editability before writing. If a setter fails, restore configured values where possible and report the failure. Setter side effects outside these values are not transactional. Inspect returned properties for accepted or transformed values.",
            properties: {
                nodes: "Non-empty list of { nodeId, properties: { key: value } }.",
                "nodes.nodeId": "Node id from graph_describe; use the id, not its display label.",
                "nodes.properties": "Property keys and requested values, in the units declared by the node. Setters may clamp or transform values; read the returned properties.",
            },
        },
        sweep_run: {
            description:
                "Run configurations sequentially on the current studio session. For each cell, configure nodes, run settleSteps without recording, then capture captureSteps. Session state and simulation time continue between cells; this is not an independent reset per cell. Existing captures are discarded. The call is synchronous and returns full windows without decimation; use bounded batches to control execution time and response size.",
            properties: {
                cells: "Non-empty ordered list of { label?, nodes: [{ nodeId, properties }] }. Order matters when residual state persists.",
                "cells.label": "Optional label echoed in the result.",
                "cells.nodes": "Node configurations for this cell, using graph_configure semantics.",
                "cells.nodes.nodeId": "Node id from graph_describe; use the id, not its display label.",
                "cells.nodes.properties":
                    "Property keys and requested values, in the units declared by the node. Setters may clamp or transform values; read the returned properties.",
                signals: "Numeric properties recorded in every cell, as { nodeId, property }.",
                "signals.nodeId": "Node id from graph_describe; use the id, not its display label.",
                "signals.property": "Numeric property key from node_describe. A port name without a corresponding property cannot be captured.",
                dt: "Positive simulation seconds per tick; keep the intended integration and acquisition rates.",
                settleSteps: "Non-negative settling ticks per cell; defaults to 0. No samples are recorded during this phase.",
                captureSteps: "Positive integer number of recorded ticks per cell. Choose a sufficient window, preferably whole rotation periods for synchronous analysis.",
            },
        },
        node_describe: {
            description:
                "Describe one visible node: its instance id, type, ports and properties with current values, editor kinds, declared units and editability. propertySource distinguishes declared metadata from reflection. Live object values may be represented by type tags.",
            properties: {
                nodeId: "Node id from graph_describe; use the id, not its display label.",
            },
        },
        node_thing_description: {
            description:
                "Build the W3C WoT Thing Description 1.1 of a live node. Include declared properties, read-only status, bounds, UCUM units and available QUDT annotations, with forms pointing to its resource URI.",
            properties: {
                nodeId: "Node id from graph_describe; use the id, not its display label.",
            },
        },
        node_list_ports: {
            description:
                "List the exact input and output port names of one visible node. This describes ports; use node_describe to find numeric properties available for capture.",
            properties: {
                nodeId: "Node id from graph_describe; use the id, not its display label.",
            },
        },
        node_get_property: {
            description: "Read one property with its current value, declared type, unit and editability. Properties and output ports are separate contracts.",
            properties: {
                nodeId: "Node id from graph_describe; use the id, not its display label.",
                key: "Property key from node_describe; respect its kind, declared unit and editability.",
            },
        },
        node_set_property: {
            description:
                "Write one editable property through the node setter. Gravity, attitude and fault severity are configured as node properties. Return the resulting property description; the setter may transform the requested value.",
            properties: {
                nodeId: "Node id from graph_describe; use the id, not its display label.",
                key: "Property key from node_describe; respect its kind, declared unit and editability.",
                value: "Required requested value, matching the node property kind and declared unit.",
            },
        },
        node_set_properties: {
            description:
                "Configure several properties of one node after validating their names and editability. Report setter failures and attempt to restore configured values. Setter side effects outside these values are not transactional; inspect returned properties.",
            properties: {
                nodeId: "Node id from graph_describe; use the id, not its display label.",
                properties: "Property keys and requested values, in the units declared by the node. Setters may clamp or transform values; read the returned properties.",
            },
        },
        sim_status: {
            description:
                "Return the visible runner state, hasSession, simulation time t in seconds, tickIndex and simRate in hertz when a session exists. An idle runner normally has no session.",
        },
        sim_run: {
            description:
                "Advance the visible studio runner by explicit ticks and sample armed captures after each tick. Pause Play first; create a session at t=0 when idle. Subsequent calls continue the same session. Execution is synchronous, with no tool-level tick or sample limit; use bounded calls and a time step appropriate for the model. Report when the session stops advancing.",
            properties: {
                steps: "Positive integer tick count. The requested simulated span is steps multiplied by dt.",
                dt: "Positive simulation seconds per tick. Captures contain one sample per requested tick; internal substeps are not separately captured.",
            },
        },
        sim_reset: {
            description:
                "Stop the visible runner and tear down its session. The next sim_run creates a fresh session automatically. Armed capture definitions and their existing samples remain; re-arm or clear them before a new independent recording.",
        },
        capture_arm: {
            description:
                "Arm numeric node properties for sampling during subsequent sim_run ticks. Arming an existing capture name replaces its window. Read values through capture_read or its capture resource. Captures do not record ordinary Play ticks or every internal solver substep. Memory grows with the requested samples; no automatic decimation or export file is provided.",
            properties: {
                captureId: "Capture name; defaults to default. Reuse an existing name to replace its window.",
                signals: "Non-empty list of numeric properties as { nodeId, property }. Inspect node_describe first.",
                "signals.nodeId": "Node id from graph_describe; use the id, not its display label.",
                "signals.property": "Numeric property key from node_describe. A port name without a corresponding property cannot be captured.",
            },
        },
        capture_read: {
            description:
                "Return the full capture window with simulation timestamps t in seconds and one value array per signal, aligned by index. Missing or non-numeric samples retain their positions: internally NaN, serialized as null in JSON. No decimation or pagination is applied.",
            properties: {
                captureId: "Capture name; defaults to default. Reuse an existing name to replace its window.",
            },
        },
        capture_clear: {
            description: "Delete one capture and stop recording it. Other captures and the current simulation session remain.",
            properties: {
                captureId: "Capture name; defaults to default. Reuse an existing name to replace its window.",
            },
        },
        document_validate: {
            description:
                "Check a document specification against the current runtime registry without instantiating a session. Return ok and problems for structural and declared-unit checks. A valid structure does not prove numerical stability or the physical accuracy of a model.",
            properties: {
                spec: "Document specification { nodes, connections }. This builds a document from registered types, rather than loading an existing serialized graph.",
                "spec.nodes": "Node specifications with unique ids and registered typeIds.",
                "spec.nodes.id": "Unique id within this document, reused by connections, settings and probes.",
                "spec.nodes.typeId": "Exact node type id from registry_list_nodes or registry_search.",
                "spec.nodes.params": "Initial properties applied through node setters, in the node declared units.",
                "spec.nodes.label": "Optional display label; addressing still uses id.",
                "spec.nodes.x": "Optional canvas x coordinate; layout only. Missing positions receive an automatic grid layout.",
                "spec.nodes.y": "Optional canvas y coordinate; layout only. Missing positions receive an automatic grid layout.",
                "spec.connections": "Connections between exact node ids and port names.",
                "spec.connections.from": "Source output as [nodeId, portName] or { node: nodeId, port: portName }.",
                "spec.connections.to": "Destination input as [nodeId, portName] or { node: nodeId, port: portName }.",
            },
        },
        document_build: {
            description:
                "Build and serialize a document through the registry, applying initial parameters through node setters. Return its sha256 and node ids. With name, store it for later runtime calls; otherwise return its JSON text. The default store is in memory and this call does not replace the studio graph.",
            properties: {
                spec: "Document specification { nodes, connections }. This builds a document from registered types, rather than loading an existing serialized graph.",
                "spec.nodes": "Node specifications with unique ids and registered typeIds.",
                "spec.nodes.id": "Unique id within this document, reused by connections, settings and probes.",
                "spec.nodes.typeId": "Exact node type id from registry_list_nodes or registry_search.",
                "spec.nodes.params": "Initial properties applied through node setters, in the node declared units.",
                "spec.nodes.label": "Optional display label; addressing still uses id.",
                "spec.nodes.x": "Optional canvas x coordinate; layout only. Missing positions receive an automatic grid layout.",
                "spec.nodes.y": "Optional canvas y coordinate; layout only. Missing positions receive an automatic grid layout.",
                "spec.connections": "Connections between exact node ids and port names.",
                "spec.connections.from": "Source output as [nodeId, portName] or { node: nodeId, port: portName }.",
                "spec.connections.to": "Destination input as [nodeId, portName] or { node: nodeId, port: portName }.",
                name: "Optional store key; an existing key is replaced. Without it, the document JSON is returned.",
            },
        },
        document_instantiate: {
            description:
                "Instantiate a document in a fresh runtime session without running it. Supply name or document. Return missing type ids, skipped connections, instantiated nodes, sceneBound and document sha256; inspect all of these before a run.",
            properties: {
                name: "Stored document name. When non-empty, it takes precedence over document.",
                document: "Serialized .spikypanda document as JSON text or object, used when name is absent.",
            },
        },
        session_run: {
            description:
                "Run a document in a fresh runtime session from t=0, independently of the visible studio runner. Apply settings before resetting the session. Tick count is round(duration/dt), limited to 2000000 by default. Keep at most 4096 samples per probe by default, raising sampleEvery automatically; this is stride selection without an anti-alias filter. Return the effective stride, series, first/last/min/max of retained samples, wall time in ms and document sha256. Host limits may differ.",
            properties: {
                name: "Stored document name. When non-empty, it takes precedence over document.",
                document: "Serialized .spikypanda document as JSON text or object, used when name is absent.",
                dt: "Positive session seconds per tick.",
                duration: "Non-negative session duration in seconds. Tick count is round(duration/dt); the last executed time is (ticks-1)*dt.",
                probes: "Non-empty list of numeric node properties as { node, property }. Output port names alone are not probes.",
                "probes.node": "Node id in the document.",
                "probes.property": "Numeric property name read after each retained tick.",
                sampleEvery:
                    "Requested sample stride, at least 1, rounded to an integer; defaults to 1 and may be increased by the sample limit. Effective sample rate is 1/(dt*sampleEvery).",
                settings: "Optional property writes before session reset, as { node, property, value }; use node declared units.",
                "settings.node": "Node id in the document.",
                "settings.property": "Editable property key; initial-condition settings take effect on reset.",
                "settings.value": "Requested property value in the node declared unit.",
            },
        },
        widget_list: {
            description:
                "List the widget tiles on the studio dashboard: node id, label, widget type and size on screen in CSS pixels. Only tiled nodes can be rendered by widget_snapshot.",
        },
        widget_snapshot: {
            description:
                "Render dashboard tiles to PNG as they are drawn, with header, axes and legend. Each tile is repainted from the current session first; run the simulation before. Return a JSON list of the tiles, then one image per tile in the same order. A tile that fails is listed in failed; method canvas means the HTML parts are missing.",
            properties: {
                nodeIds: "Node ids of the tiles to render, from widget_list. Omit for every tile.",
                scale: "Pixel ratio of the PNG, from 1 to 4. Default 2.",
            },
        },
    },
    resources: {
        "spk://plugins": {
            title: "Catalogue categories",
            description: "Registered node counts by category on the studio host; category is a provenance proxy.",
        },
        "spk://registry": {
            title: "Node catalogue",
            description: "Current host registry with type ids, ports, declared units, signatures and documentation paths.",
        },
        "spk://graph": {
            title: "Studio graph",
            description: "Serialized graph currently displayed in the studio.",
        },
        "spk://graph/overview": {
            title: "Studio graph overview",
            description: "What the graph is, for an agent: the graph's metadata and grammar, each node's purpose and metadata, and the links. No layout and no values.",
        },
        "spk://graph/state": {
            title: "Studio simulation state",
            description: "Runner state, session presence, simulation time in seconds, tick index and simulation rate in hertz.",
        },
        "spk://documents": {
            title: "Stored documents",
            description: "Names of documents kept by this runtime host. The default store is in memory.",
        },
        "spk://events": {
            title: "Runtime events",
            description: "Ordered host event log with sequence cursor and cumulative eviction count. Event production depends on the host.",
        },
    },
    templates: {
        "spk://graph/node/{nodeId}": {
            title: "Graph node properties",
            description: "Current description of one live node. Encode nodeId as a URI path component.",
        },
        "spk://capture/{captureId}": {
            title: "Recorded capture",
            description: "Full capture window with aligned times and signal arrays. Encode captureId as a URI path component. Non-finite JSON values are null.",
        },
        "spk://events{?since}": {
            title: "Events since a cursor",
            description: "Read events after the sequence since. Compare seq and dropped to detect restarts or evictions.",
        },
    },
};
