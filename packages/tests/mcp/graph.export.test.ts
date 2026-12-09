/**
 * `graph_export_svg` against a stand-in viewer.
 *
 * The drawing itself is the viewer's (`GraphViewer.renderSVG`, which needs a
 * DOM); these cover what the controller and adapter promise: every option is
 * checked before the viewer is asked, only the options given are passed on,
 * and a PNG comes back as an image block, not as base64 inside the JSON.
 */
import type { GraphRunner } from "spikypanda-nodeeditor";
import { GraphAdapter } from "spikypanda-mcp/graph.adapter";
import { GraphController } from "spikypanda-mcp/graph.controller";

function setup() {
    const calls: Array<Record<string, unknown>> = [];
    const viewer = {
        nodes: [{ id: "node_1" }, { id: "node_2" }],
        skins: { names: () => ["dark", "light", "helios"] },
        renderSVG: (options: Record<string, unknown>) => {
            calls.push(options);
            return { svg: "<svg/>", width: 300, height: 200, nodes: 2, links: 1 };
        },
    };
    const runner = { viewer } as unknown as GraphRunner;
    const rasterized: Array<[string, number, number, number]> = [];
    const rasterizeSvg = async (svg: string, width: number, height: number, scale: number) => {
        rasterized.push([svg, width, height, scale]);
        return "PNGDATA";
    };
    return { runner, calls, rasterized, rasterizeSvg };
}

describe("graph_export_svg", () => {
    it("returns the SVG with its size and counts, passing only the options given", async () => {
        const { runner, calls } = setup();
        const result = await new GraphController(runner).executeToolAsync("", "graph_export_svg", { skin: "light", ports: "connected", links: "orthogonal", fontScale: 1.4 });
        expect(result).toEqual({
            ok: true,
            data: { format: "svg", width: 300, height: 200, nodes: 2, links: 1, options: { skin: "light", ports: "connected", links: "orthogonal", fontScale: 1.4 }, svg: "<svg/>" },
        });
        expect(calls).toEqual([{ skin: "light", ports: "connected", links: "orthogonal", fontScale: 1.4 }]);
    });

    it.each([
        [{ skin: "pastel" }, "unknown skin \"pastel\"; skins are dark, light, helios"],
        [{ ports: "some" }, "ports must be one of all, connected, none"],
        [{ links: "curvy" }, "links must be one of bezier, orthogonal, straight"],
        [{ format: "jpg" }, "format must be one of svg, png"],
        [{ layout: "grid" }, "layout must be one of canvas, compact"],
        [{ columnGap: -1 }, "columnGap must be a number from 0 to 600"],
        [{ fontScale: 5 }, "fontScale must be a number from 0.5 to 3"],
        [{ portLabels: "no" }, "portLabels must be a boolean"],
        [{ nodeIds: ["node_1", "node_9"] }, "not in the graph: node_9"],
    ])("refuses %p before drawing", async (args, error) => {
        const { runner, calls } = setup();
        expect(await new GraphController(runner).executeToolAsync("", "graph_export_svg", args)).toEqual({ ok: false, error });
        expect(calls).toEqual([]);
    });

    it("refuses PNG without a rasterizer, since it needs a browser", async () => {
        const { runner } = setup();
        const result = await new GraphController(runner).executeToolAsync("", "graph_export_svg", { format: "png" });
        expect(result.ok).toBe(false);
    });

    it("returns a PNG as one image block after its description", async () => {
        const { runner, rasterized, rasterizeSvg } = setup();
        const adapter = new GraphAdapter(runner, { rasterizeSvg });
        const result = await adapter.executeToolAsync("", "graph_export_svg", { format: "png", scale: 3, nodeIds: ["node_2"] });
        expect(rasterized).toEqual([["<svg/>", 300, 200, 3]]);
        expect(result.content.map((block) => block.type)).toEqual(["text", "image"]);
        expect(result.content[1]).toEqual({ type: "image", data: "PNGDATA", mimeType: "image/png" });
        const meta = JSON.parse((result.content[0] as { text: string }).text);
        expect(meta).toEqual({ format: "png", scale: 3, width: 300, height: 200, nodes: 2, links: 1, options: { nodeIds: ["node_2"] } });
    });
});
