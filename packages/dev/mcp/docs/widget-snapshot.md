# Widget snapshots over MCP

Added on 9 December 2026. The studio publishes a second behavior, `WidgetBehavior`
(namespace `spk-widget`), next to `GraphBehavior` in the same broker slot. It
renders the dashboard tiles to PNG, as the user sees them.

## Why

`capture_arm`, `capture_read` and `sweep_run` return the series a widget plots,
but not the widget: its window, its scales, its FFT settings, its labels. A
report built from captures redraws the plots and has to reproduce those
settings by hand. `widget_snapshot` returns the widget itself.

## Tools

| Tool | Arguments | Result |
|---|---|---|
| `widget_list` | none | `{ tiles: [{ nodeId, label, renderableType, width, height }] }`, size on screen in CSS pixels |
| `widget_snapshot` | `nodeIds?: string[]` (default: every tile), `scale?: number` from 1 to 4 (default 2) | one JSON text block, then one `image/png` block per tile in the same order |

The JSON block is `{ snapshots: [{ image, nodeId, label, renderableType, width, height, scale, method, fallbackReason? }], failed: [{ nodeId, error }] }`.
`image` is the index of the tile's image among the image blocks. The base64
data is not repeated in the JSON.

Refusals: an id that is not a tile (the message lists the tiled ids), a `scale`
outside 1 to 4, an empty dashboard. A tile that fails to render is reported in
`failed` and the others are still returned; the call fails only when no tile
renders.

## Typical use

```text
sim_reset
sim_run { steps: 6000, dt: 8e-5 }      # or sweep_run, cell by cell
widget_snapshot { nodeIds: ["node_15", "node_24"], scale: 2 }
```

A snapshot reflects the session as it stands. Each selected tile is repainted
first (`IRenderable.repaint()`), because the dashboard repaints on animation
frames and a hidden page gets none: without it, a picture taken after `sim_run`
would show an older state. Measured on the RS-385 graph: 10 tiles at scale 2 in
0.5 s, about 0.78 MB of response.

## How a tile is rendered

A tile is not one canvas: uPlot draws plot and axes on a canvas, but the tile
header, legends, knobs and markdown cells are HTML. `rasterizeElement`
(`src/widget.raster.ts`) therefore:

1. clones the tile with every computed style written inline, each canvas
   replaced by an image of its pixels (an SVG image does not see the page's
   style sheets, so inline styles are required);
2. draws the clone through an SVG `foreignObject` onto a canvas at `scale`;
   `method: "dom"`.

If the browser refuses that path, it composes the tile's canvases on the tile
background instead; `method: "canvas"`, with `fallbackReason`. The header and any
HTML part are then missing.

Limits: pseudo-elements (`::before`, `::after`) are not copied; a tile with no
size on screen (dashboard panel collapsed) cannot be rendered.

## Wiring

- `Dashboard.tiles()` (nodeeditor) exposes the mounted tiles as
  `IDashboardTile { nodeId, label, renderableType, element, repaint() }`.
- `publishToBroker(runner, { widgets: dashboard })` registers the behavior. The
  studio page passes its dashboard (`node-editor-v2.js`). Without `widgets`, the
  behavior is not registered and its tools are not listed.
- Layers: `WidgetBehavior` (schemas) over `WidgetAdapter` (MCP content blocks)
  over `WidgetController` (selection, repaint, errors; rasterizer injected, so
  `packages/tests/mcp/widget.controller.test.ts` runs in Node).
- Descriptions in `grammars/spk-en.json` and `grammars/spk-fr.json`, and their
  bundled mirrors.

After a change, rebuild and redeploy both `nodeeditor.js` and `SpkMcp.js` into
`packages/host/www/bundle/`, and change their `?v=` in
`packages/host/www/node-editor-v2/index.html`.
