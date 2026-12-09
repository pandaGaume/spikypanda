/**
 * The widget snapshot service against a stand-in dashboard.
 *
 * The rasterizer is injected, so these run in Node without a DOM. They cover
 * what the controller and adapter promise on their own:
 *
 * 1. Every selected tile is repainted, and all repaints happen before the
 *    first render, so a picture reflects the session as it stands.
 * 2. An unknown node id refuses the call; a tile that fails to render is
 *    reported and the others are still returned.
 * 3. The MCP result lists the tiles in one JSON block, then one image block
 *    per tile in the same order, without repeating the base64 in the JSON.
 */
import type { IDashboardTile } from "spikypanda-nodeeditor";
import { WidgetAdapter } from "spikypanda-mcp/widget.adapter";
import { WidgetBehavior } from "spikypanda-mcp/widget.behavior";
import { WidgetController, type WidgetHost } from "spikypanda-mcp/widget.controller";
import type { WidgetRasterizer } from "spikypanda-mcp/widget.raster";

function tile(nodeId: string, log: string[], width = 400, height = 240): IDashboardTile {
    const element = { id: nodeId, getBoundingClientRect: () => ({ width, height }) } as unknown as HTMLElement;
    return { nodeId, label: `label ${nodeId}`, renderableType: "Viz.Plot:line", element, repaint: () => log.push(`repaint ${nodeId}`) };
}

function host(tiles: IDashboardTile[]): WidgetHost {
    return { tiles: () => tiles };
}

function rasterizer(log: string[], failOn?: string): WidgetRasterizer {
    return async (element, scale) => {
        const id = (element as unknown as { id: string }).id;
        log.push(`render ${id}`);
        if (id === failOn) throw new Error("decode failed");
        return { png: `png-of-${id}`, width: 400, height: 240, method: "dom" };
    };
}

describe("WidgetController", () => {
    it("lists the tiles with their size on screen", async () => {
        const log: string[] = [];
        const controller = new WidgetController(host([tile("node_8", log), tile("node_9", log, 300, 200)]));
        const result = await controller.executeToolAsync("widget_list", {});
        expect(result).toEqual({
            ok: true,
            data: {
                tiles: [
                    { nodeId: "node_8", label: "label node_8", renderableType: "Viz.Plot:line", width: 400, height: 240 },
                    { nodeId: "node_9", label: "label node_9", renderableType: "Viz.Plot:line", width: 300, height: 200 },
                ],
            },
        });
    });

    it("repaints every selected tile before rendering any, after one settle", async () => {
        const log: string[] = [];
        const controller = new WidgetController(host([tile("a", log), tile("b", log), tile("c", log)]), {
            rasterize: rasterizer(log),
            settle: async () => void log.push("settle"),
        });
        const result = await controller.snapshot({ nodeIds: ["c", "a"], scale: 1 });
        expect(result.ok).toBe(true);
        expect(log).toEqual(["repaint c", "repaint a", "settle", "render c", "render a"]);
        const data = (result as { data: { snapshots: Array<{ nodeId: string; scale: number }> } }).data;
        expect(data.snapshots.map((snapshot) => [snapshot.nodeId, snapshot.scale])).toEqual([
            ["c", 1],
            ["a", 1],
        ]);
    });

    it("renders every tile when no id is given, at scale 2 by default", async () => {
        const log: string[] = [];
        const controller = new WidgetController(host([tile("a", log), tile("b", log)]), { rasterize: rasterizer(log), settle: async () => undefined });
        const result = await controller.snapshot({});
        const data = (result as { data: { snapshots: Array<{ nodeId: string; scale: number }> } }).data;
        expect(data.snapshots.map((snapshot) => snapshot.nodeId)).toEqual(["a", "b"]);
        expect(data.snapshots.every((snapshot) => snapshot.scale === 2)).toBe(true);
    });

    it("refuses an id that is not on the dashboard and names the tiled ones", async () => {
        const log: string[] = [];
        const controller = new WidgetController(host([tile("a", log)]), { rasterize: rasterizer(log), settle: async () => undefined });
        const result = await controller.snapshot({ nodeIds: ["a", "zz"] });
        expect(result).toEqual({ ok: false, error: "not on the dashboard: zz; tiled nodes are a" });
        expect(log).toEqual([]);
    });

    it.each([[0.5], [5], ["2"]])("refuses scale %p", async (scale) => {
        const controller = new WidgetController(host([tile("a", [])]), { rasterize: rasterizer([]), settle: async () => undefined });
        const result = await controller.snapshot({ scale });
        expect(result.ok).toBe(false);
    });

    it("refuses when the dashboard has no tile", async () => {
        const controller = new WidgetController(host([]), { rasterize: rasterizer([]), settle: async () => undefined });
        expect((await controller.snapshot({})).ok).toBe(false);
    });

    it("keeps the other tiles when one fails, and fails only when none renders", async () => {
        const log: string[] = [];
        const controller = new WidgetController(host([tile("a", log), tile("b", log)]), { rasterize: rasterizer(log, "a"), settle: async () => undefined });
        const result = await controller.snapshot({});
        expect(result).toMatchObject({ ok: true, data: { snapshots: [{ nodeId: "b" }], failed: [{ nodeId: "a", error: "decode failed" }] } });

        const lone = new WidgetController(host([tile("a", [])]), { rasterize: rasterizer([], "a"), settle: async () => undefined });
        expect(await lone.snapshot({})).toEqual({ ok: false, error: "no tile rendered: a: decode failed" });
    });
});

describe("WidgetAdapter and WidgetBehavior", () => {
    it("returns a JSON summary, then one image per tile in the same order", async () => {
        const log: string[] = [];
        const adapter = new WidgetAdapter(host([tile("a", log), tile("b", log)]), { rasterize: rasterizer(log), settle: async () => undefined });
        const result = await adapter.executeToolAsync("", "widget_snapshot", { nodeIds: ["b", "a"] });
        expect(result.isError).toBeUndefined();
        expect(result.content.map((block) => block.type)).toEqual(["text", "image", "image"]);
        const summary = JSON.parse((result.content[0] as { text: string }).text);
        expect(summary.snapshots.map((entry: { image: number; nodeId: string }) => [entry.image, entry.nodeId])).toEqual([
            [0, "b"],
            [1, "a"],
        ]);
        expect(JSON.stringify(summary)).not.toContain("png-of-");
        expect(result.content.slice(1)).toEqual([
            { type: "image", data: "png-of-b", mimeType: "image/png" },
            { type: "image", data: "png-of-a", mimeType: "image/png" },
        ]);
    });

    it("reports a refused call as a tool error", async () => {
        const adapter = new WidgetAdapter(host([]));
        const result = await adapter.executeToolAsync("", "widget_snapshot", {});
        expect(result.isError).toBe(true);
    });

    it("publishes widget_list and widget_snapshot under its own namespace", () => {
        const behavior = new WidgetBehavior(new WidgetAdapter(host([])));
        expect(behavior.namespace).toBe("spk-widget");
        expect(behavior.getTools().map((tool) => tool.name)).toEqual(["widget_list", "widget_snapshot"]);
    });
});
