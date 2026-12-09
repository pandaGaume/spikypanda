/**
 * Behavior: the dashboard widgets, as images. Schemas only, no execution.
 *
 * Its own behavior rather than two more tools on `GraphBehavior`, because it
 * needs something the graph does not have: the dashboard the studio draws. A
 * host that publishes a graph without a dashboard (a test, a headless page)
 * simply does not register it, and its clients never see tools that could only
 * fail.
 */
import { McpBehavior, type McpBehaviorOptions, type McpTool } from "@cyanmycelium/mcp-core";
import type { WidgetAdapter } from "./widget.adapter.js";
import { grammarProfilesFor } from "./grammars/profiles.js";

export class WidgetBehavior extends McpBehavior {
    public static readonly NAMESPACE = "spk-widget";

    public constructor(adapter: WidgetAdapter, options: McpBehaviorOptions = {}) {
        super(adapter, { ...options, namespace: options.namespace ?? WidgetBehavior.NAMESPACE });
    }

    protected override _buildGrammars() {
        return grammarProfilesFor({ tools: this._buildTools(), resources: [], templates: [] });
    }

    protected override _buildTools(): McpTool[] {
        return [
            {
                name: "widget_list",
                description:
                    "List the widget tiles on the studio dashboard: node id, label, widget type and size on screen in CSS pixels. Only tiled nodes can be rendered by widget_snapshot.",
                inputSchema: { type: "object", properties: {} },
            },
            {
                name: "widget_snapshot",
                description:
                    "Render dashboard tiles to PNG as they are drawn, with header, axes and legend. Each tile is repainted from the current session first; run the simulation before. Return a JSON list of the tiles, then one image per tile in the same order. A tile that fails is listed in failed; method canvas means the HTML parts are missing.",
                inputSchema: {
                    type: "object",
                    properties: {
                        nodeIds: { type: "array", items: { type: "string" }, description: "Node ids of the tiles to render, from widget_list. Omit for every tile." },
                        scale: { type: "number", description: "Pixel ratio of the PNG, from 1 to 4. Default 2." },
                    },
                },
            },
        ];
    }
}
