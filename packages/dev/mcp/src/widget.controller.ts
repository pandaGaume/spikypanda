/**
 * Controller: images of the dashboard widgets, with no MCP in sight.
 *
 * The graph controller hands out numbers: captures and sweeps record the
 * series a widget plots. What it cannot hand out is what the user sees, the
 * widget as drawn, with its scale, its window and its FFT settings. This reads
 * the dashboard the studio shows and renders its tiles, so a report can carry
 * the widget itself rather than a plot redrawn from the same data.
 *
 * It holds no state. The tiles are the dashboard's, the pixels are the
 * widgets', and a snapshot reflects the session as it stands: run the
 * simulation first (`sim_run`, `sweep_run`), then take the picture.
 *
 * Each tile is repainted before it is rendered. The dashboard repaints on
 * animation frames, and a hidden page, or a session advanced by `sim_run`
 * since the last frame, would otherwise give a picture of an older state.
 */
import type { IDashboardTile } from "spikypanda-nodeeditor";
import { fail, ok, type ControllerResult } from "./result.js";
import { rasterizeElement, type WidgetImage, type WidgetRasterizer } from "./widget.raster.js";

/** Where the tiles come from: the studio's `Dashboard`, or a test double. */
export interface WidgetHost {
    tiles(): ReadonlyArray<IDashboardTile>;
}

export interface WidgetControllerOptions {
    /** Renders one tile. Defaults to the DOM rasterizer. */
    readonly rasterize?: WidgetRasterizer;
    /**
     * Waits for repaints to reach the screen. uPlot commits its redraw in a
     * microtask, so the default yields one macrotask, without relying on an
     * animation frame a hidden page never gets.
     */
    readonly settle?: () => Promise<void>;
}

/** One rendered tile, as returned to the adapter. */
export interface WidgetSnapshot extends WidgetImage {
    readonly nodeId: string;
    readonly label: string;
    readonly renderableType: string;
    readonly scale: number;
}

export interface WidgetSnapshotResult {
    readonly snapshots: WidgetSnapshot[];
    readonly failed: Array<{ readonly nodeId: string; readonly error: string }>;
}

const DEFAULT_SCALE = 2;
const MAX_SCALE = 4;

export class WidgetController {
    private readonly _host: WidgetHost;
    private readonly _rasterize: WidgetRasterizer;
    private readonly _settle: () => Promise<void>;

    public constructor(host: WidgetHost, options: WidgetControllerOptions = {}) {
        this._host = host;
        this._rasterize = options.rasterize ?? rasterizeElement;
        this._settle = options.settle ?? (() => new Promise((resolve) => setTimeout(resolve, 0)));
    }

    public async executeToolAsync(toolName: string, args: Record<string, unknown>): Promise<ControllerResult> {
        switch (toolName) {
            case "widget_list":
                return this.list();
            case "widget_snapshot":
                return this.snapshot(args);
            default:
                return fail(`unknown tool: ${toolName}`);
        }
    }

    /** The tiles on the dashboard, with their size on screen. */
    public list(): ControllerResult {
        return ok({
            tiles: this._host.tiles().map((tile) => {
                const rect = tile.element.getBoundingClientRect();
                return {
                    nodeId: tile.nodeId,
                    label: tile.label,
                    renderableType: tile.renderableType,
                    width: Math.round(rect.width),
                    height: Math.round(rect.height),
                };
            }),
        });
    }

    /**
     * Render the requested tiles, or all of them. A tile that fails to render
     * is reported in `failed` and the others are still returned; an unknown
     * node id refuses the whole call, since it is a mistake in the request.
     */
    public async snapshot(args: Record<string, unknown>): Promise<ControllerResult> {
        const scale = args["scale"] ?? DEFAULT_SCALE;
        if (typeof scale !== "number" || !Number.isFinite(scale) || scale < 1 || scale > MAX_SCALE) {
            return fail(`scale must be a number from 1 to ${MAX_SCALE}`);
        }
        const requested = args["nodeIds"];
        if (requested !== undefined && (!Array.isArray(requested) || requested.some((id) => typeof id !== "string"))) {
            return fail("nodeIds must be an array of node id strings");
        }

        const tiles = this._host.tiles();
        if (tiles.length === 0) return fail("the dashboard has no tile; add a widget node to the dashboard first");
        let selected: IDashboardTile[] = [...tiles];
        if (requested !== undefined && requested.length > 0) {
            const byId = new Map(tiles.map((tile) => [tile.nodeId, tile]));
            const unknown = (requested as string[]).filter((id) => !byId.has(id));
            if (unknown.length > 0) {
                return fail(`not on the dashboard: ${unknown.join(", ")}; tiled nodes are ${tiles.map((tile) => tile.nodeId).join(", ")}`);
            }
            selected = [...new Set(requested as string[])].map((id) => byId.get(id)!);
        }

        const failed: Array<{ nodeId: string; error: string }> = [];
        const ready: IDashboardTile[] = [];
        for (const tile of selected) {
            try {
                tile.repaint();
                ready.push(tile);
            } catch (error) {
                failed.push({ nodeId: tile.nodeId, error: `repaint failed: ${messageOf(error)}` });
            }
        }
        await this._settle();

        const snapshots: WidgetSnapshot[] = [];
        for (const tile of ready) {
            try {
                const image = await this._rasterize(tile.element, scale);
                snapshots.push({ nodeId: tile.nodeId, label: tile.label, renderableType: tile.renderableType, scale, ...image });
            } catch (error) {
                failed.push({ nodeId: tile.nodeId, error: messageOf(error) });
            }
        }
        const result: WidgetSnapshotResult = { snapshots, failed };
        return snapshots.length > 0 ? ok(result) : fail(`no tile rendered: ${failed.map((entry) => `${entry.nodeId}: ${entry.error}`).join("; ")}`);
    }
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
