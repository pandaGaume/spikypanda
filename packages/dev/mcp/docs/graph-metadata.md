# Graph metadata over MCP

9 December 2026. Tools `graph_overview` and `graph_set_metadata`, the
resource `spk://graph/overview`, and the `locale` option of `graph_describe`,
in the graph behavior (`spk`).

## Where the metadata comes from

The fields are those of `IMetadata` in `@cyanmycelium/graph-core` (0.3.0 for
the types, 0.4.0 for the helpers in its `graph.metadata.ts`), not a SpikyPanda
format:

| Field | Type | Meaning |
|---|---|---|
| `name` | string, no spaces | Stable identifier, never translated. |
| `displayName` | string | Human-readable label. |
| `description` | string | Human-readable summary. |
| `grammar` | `{ description?, instructions? }` | MCP grammar in the document's language: what the graph does, and how to drive it. |
| `grammars` | `{ [locale]: { description?, instructions? } }` | Translations of `grammar` by locale code (`fr`, `fr-CA`). |
| `extensions` | object | Free additions, under prefixed keys. |

graph-core puts `metadata` on every graph item (`GraphItem.metadata`), so a
node or a link carries its own inside its saved `data` with no SpikyPanda code.
This page is about the metadata of the graph itself.

## In the `.spikypanda` document

The editor holds no graph-core `Graph` while editing, so `GraphViewer` keeps
the graph's metadata (`viewer.metadata`, a deep copy on read and on write,
`onMetadataChanged` after a change) and writes it under `model.metadata`:

```json
{ "version": 4, "layout": { ... }, "model": { "metadata": { "name": "..." }, "nodes": [ ... ], "connections": [ ... ] }, "dashboards": [ ... ] }
```

- A graph without metadata saves as before: no `metadata` key.
- An older file without the key loads unchanged, with no metadata.
- `load()` also reads the top-level `metadata` of the `serialize()` shape,
  which is what `graph_save` returns, so `graph_save` then `graph_load` keeps it.
- Each sub-graph level is its own document and keeps its own metadata.
- A session built from the editor, and `instantiateDocument` in core, copy it
  onto the `RuntimeGraph`. `buildDocument` in core takes it as an optional
  last argument.

## `graph_describe`

Returns the metadata at the top of the result when the graph has any. With
`locale`, the result also holds `grammar`: the graph's grammar for that locale,
chosen as graph-core documents it (the exact code, then the language without
the region, then `grammar`; a translation is never merged with `grammar`).
`null` when no grammar applies. The rule is graph-core's `grammarFor`,
re-exported by core.

## `graph_overview` and `spk://graph/overview`

What the graph is, for an agent, in one read. Same content for the tool and
the resource; the tool takes `locale`.

```json
{
  "graph": { "name": "...", "displayName": "...", "description": "...", "grammar": { "description": "...", "instructions": "..." } },
  "nodes": [
    { "id": "node_1", "label": "Motor", "type": "Physics.Motor", "purpose": "...", "metadata": { "name": null, "displayName": "...", "description": null, "grammar": { "...": "..." } }, "inputs": ["voltage"], "outputs": ["current"] }
  ],
  "links": [{ "from": "node_1.current", "to": "node_2.signal" }]
}
```

- `graph` and each node's `metadata` are `null` when the item has none; each
  `grammar` is already chosen for the locale with `grammarFor`.
- `purpose` is the type's signature purpose from the registry, `null` when
  the plugin signed nothing. It is not translated.
- No positions and no property values: those are `graph_describe` and
  `node_describe`.
- The resource changes whenever `spk://graph` does.

## `graph_set_metadata`

Without `nodeId` it changes the graph's own metadata; with `nodeId` the
metadata of that node's runtime item (a graph-core `GraphItem`, which saves it
in its own `data`; a node whose item is not one is refused).

The rules are graph-core's: the fields given go through `checkMetadata` before
anything is written (an unknown field, a `name` with whitespace or a grammar
with another key than `description` and `instructions` is refused, with
graph-core's messages), then `updateMetadata` applies them: each field given
replaces that field as a whole (a new `grammar` does not keep the old
`instructions`), `null` removes it, fields not given are kept. When no field is
left the graph has no metadata. The input schema is graph-core's
`METADATA_JSON_SCHEMA`, each field also accepting `null`. Returns
`{ metadata }`, `null` when none is left, and emits a change of the graph
resource.

## Tests

`packages/tests/mcp/graph.metadata.test.ts`: save then load, older files,
the `graph_save` shape, the tool's partial update and refusals, the locale
lookup, and the core document path.
