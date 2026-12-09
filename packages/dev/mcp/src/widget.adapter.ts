/**
 * Adapter: the MCP surface over `WidgetController`.
 *
 * Translation only. A snapshot becomes one JSON text block that lists the
 * tiles in order, followed by one image block per tile in the same order, so a
 * client that keeps only the images can still pair them with their node ids.
 * The base64 data is not repeated in the JSON.
 */
import { McpAdapterBase, McpToolResults, type McpResourceContent, type McpToolResult } from "@cyanmycelium/mcp-core";
import { WidgetController, type WidgetControllerOptions, type WidgetHost, type WidgetSnapshotResult } from "./widget.controller.js";

const SCHEME = "spk";

export class WidgetAdapter extends McpAdapterBase {
    private readonly _controller: WidgetController;

    public constructor(host: WidgetHost, options: WidgetControllerOptions = {}) {
        super(SCHEME);
        this._controller = new WidgetController(host, options);
    }

    public get controller(): WidgetController {
        return this._controller;
    }

    public async readResourceAsync(_uri: string): Promise<McpResourceContent | undefined> {
        return undefined;
    }

    public async executeToolAsync(_uri: string, toolName: string, args: Record<string, unknown>): Promise<McpToolResult> {
        const result = await this._controller.executeToolAsync(toolName, args);
        if (!result.ok) return McpToolResults.error(result.error);
        if (toolName !== "widget_snapshot") return McpToolResults.json(result.data);

        const { snapshots, failed } = result.data as WidgetSnapshotResult;
        const summary = {
            snapshots: snapshots.map(({ png: _png, ...meta }, index) => ({ image: index, ...meta })),
            failed,
        };
        return {
            content: [
                { type: "text", text: JSON.stringify(summary) },
                ...snapshots.map((snapshot) => ({ type: "image" as const, data: snapshot.png, mimeType: "image/png" })),
            ],
            structuredContent: summary,
        };
    }
}
