# Graph export over MCP

9 December 2026. Tool `graph_export_svg`, in the graph behavior (`spk`).

## What it does

It renders the visible graph with `GraphViewer.renderSVG`, the same drawing
as the toolbar's Export SVG button, and returns either the SVG text or a PNG
rendered from it in the page. The canvas is never changed: every option acts
on the drawing only.

The result starts with a JSON text block: `format`, `width`, `height`,
`nodes` and `links` drawn, and the `options` that were applied. With
`format: "svg"` the same block carries `svg`. With `format: "png"` a second
block is an `image/png`, at `scale` times the SVG size.

## Options

| Option | Values | Default | Effect |
|---|---|---|---|
| `format` | `svg`, `png` | `svg` | Text or image. PNG needs the browser host. |
| `skin` | a registered skin (`light`, `dark`, `helios`, ...) | skin on screen | Colours. An unknown name is refused with the list. |
| `ports` | `all`, `connected`, `none` | `all` | Ports drawn. A hidden port still carries its links, at the middle of the box side. |
| `portLabels` | boolean | `true` | Port names. |
| `nodeIds` | node ids from `graph_describe` | every node | Only these nodes and the links between them. An unknown id is refused. |
| `links` | `bezier`, `orthogonal`, `straight` | `bezier` | Link shape. |
| `layout` | `canvas`, `compact` | `canvas` | `compact` places boxes in columns by link depth. |
| `columnGap`, `rowGap` | px | 90, 24 (times `fontScale`) | Gaps of the compact layout. |
| `fontScale` | 0.5 to 3 | 1 | Text size and row height. With `canvas`, large values can make boxes overlap. |
| `linkWidth` | 0.5 to 8 | 2 | Link stroke. |
| `background` | boolean | `true` | `false` gives a transparent image. |
| `padding` | 0 to 400 | 40 | Margin. |
| `scale` | 1 to 4 | 2 | PNG pixel ratio. |

Every option is checked before the viewer draws, so a typo is an error, not a
silent fallback.

## Compact layout

A canvas layout is made for a screen: a graph of 36 nodes spans about
3600 px, and at the width of a page its text is under 2 points. `compact`
gives each box a column one step right of its deepest source; a box with no
source sits just left of its first consumer. Inside a column, boxes follow the
mean row of their sources so links run mostly level, and columns are centred
on the tallest. A node shown as several widgets (a Feedback Channel) is placed
widget by widget, which also breaks its loop. Box widths follow their text,
not the widget the canvas shows inside the node.

The text size relative to the drawing width is set by the number of columns
and the longest names, not by `fontScale`. For a report page, cut the graph
with `nodeIds`, narrow the gaps, and give the figure a landscape page if it
has more than five or six columns.

## Example

The RS-385 report (`report/rs385/rs385-pitch-sweep.fr.docx`, figure 1) uses:

```json
{ "format": "png", "skin": "light", "ports": "connected", "layout": "compact",
  "fontScale": 1.3, "linkWidth": 2.5, "columnGap": 55, "rowGap": 18,
  "padding": 24, "scale": 2.5, "nodeIds": ["<the 14 physics nodes>"] }
```

## Wiring

- `packages/dev/nodeeditor/src/components/graph-viewer.ts`: `renderSVG`,
  `SvgExportOptions`, `compactLayout`, `linkPath`. `exportSVG(skin)` still works.
- `packages/dev/mcp/src/graph.controller.ts`: `_graphExportSvg` validates and
  calls the viewer; PNG goes through the injected `rasterizeSvg`
  (`widget.raster.ts`), passed by `provider.ts`.
- `packages/dev/mcp/src/graph.adapter.ts`: a PNG becomes an image block.
- Grammars: `grammars/spk-en.json`, `spk-fr.json` and their TS mirrors.
- Tests: `packages/tests/mcp/graph.export.test.ts`.
