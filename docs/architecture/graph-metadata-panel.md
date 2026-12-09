# Graph metadata panel in the editor: plan and design

9 December 2026. Status: built the same day, with section 8 (agent view)
first. Choices made on the open questions: entry by empty selection only,
extensions read-only, English labels, `graph_overview` as its own tool.
Not built: the breadcrumb root label from `displayName` (the breadcrumb is
hidden at root depth, so it would only show inside a sub-graph).

The graph's metadata (graph-core 0.4.0 `IMetadata`: `name`, `displayName`,
`description`, `grammar`, `grammars`, `extensions`) is saved with the
`.spikypanda` document and editable over MCP (`graph_set_metadata`). This
document specifies how a person edits it in node-editor-v2.

## 1. Where it appears

In the right column, the **Properties** panel (`PropertyEditor`). Today an
empty selection shows the placeholder "Select a node or connection". The
proposal: an empty selection shows the **graph** instead. Clicking on an
empty part of the canvas (which already clears the selection) is the gesture
for "the graph itself", the same way clicking a node shows that node.

- Header: "Graph" and, when inside a sub-graph, the breadcrumb level label
  ("Graph · Rotor"), since each level is its own document with its own metadata.
- The old hint stays as one muted line under the header: "Select a node or a
  connection to edit it."
- Multi-selection and single selection are unchanged.

## 2. Layout of the section

Top to bottom, one column, the panel's existing field grid and styles:

| Row | Control | Commit | Notes |
|---|---|---|---|
| Name | single-line input, monospace | on blur or Enter | identifier; whitespace refused inline |
| Display name | single-line input | on blur or Enter | shown in the breadcrumb root when set |
| Description | textarea, 3 rows, grows | on blur | human summary |
| MCP grammar | locale tabs: `Default`, then one tab per translation, then `+` | | see 3 |
| Extensions | collapsed, read-only JSON, item count in the summary | none | edited over MCP only, in this version |

An empty field means "absent": clearing a field and leaving it removes the
field (`null` in `updateMetadata`), so the saved file never holds empty
strings.

## 3. Grammar tabs

- `Default` edits `grammar`; each other tab edits `grammars[locale]`.
- Each tab has two textareas: **What it does** (`description`, 3 rows) and
  **How to drive it** (`instructions`, 6 rows, monospace, for step lists).
- `+` opens a small inline input for a locale code (`fr`, `fr-CA`), refused
  when empty, containing whitespace, or already present. The new tab starts
  empty: a translation is never pre-filled from `grammar`, by graph-core's
  rule that translations are never merged.
- A translation tab has a remove button (trash icon) with a one-step confirm
  ("Remove the fr translation?"), since its text is lost.
- A line under the tabs says which grammar a client in that locale receives,
  using `grammarFor`: on a `fr-CA` tab with no `fr-CA` entry it would read
  "Clients in fr-CA get the fr grammar".

## 4. Behaviour

- **Single source of rules.** Every commit builds a `MetadataPatch` for the
  one field that changed, runs `checkMetadata` on the result of
  `updateMetadata`, and writes `viewer.metadata` only when it is valid. A
  problem shows under its field (danger text, 13 px) and nothing is written.
  The panel has no validation code of its own.
- **Commit on blur, not per keystroke.** One write per edit keeps the MCP
  change events and a future undo history to one entry per edit.
- **Read-only without `write` permission.** Inputs are read-only, `+` and
  remove are hidden; the panel still shows everything (a reader can see what
  a graph is for).
- **Live updates.** When metadata changes from elsewhere (MCP
  `graph_set_metadata`, `graph_load`, a file load, a drill-down) the panel
  re-renders, except the field that has focus, which keeps the user's text
  and shows a small "changed elsewhere" note until blur.
- **Panel edits reach MCP clients.** A write from the panel must emit the
  `spk://graph` resource change, as a write over MCP does.

## 5. Changes needed below the panel

1. `GraphViewer.onMetadataChanged` is a single callback slot; the panel and
   the MCP controller both need it. Replace it with an observable
   (`onMetadataChangedObservable`, core `Observable`), keep the old slot as a
   deprecated alias for one release, and subscribe the `GraphController` to
   it so panel writes emit `URI_GRAPH`.
2. Bug found while planning: **New** (`viewer.clear()` then lifecycle nodes)
   keeps the previous graph's metadata, because `clear()` does not touch it.
   New must reset it (`viewer.metadata = undefined` in the New handler; not in
   `clear()`, which drill-down also calls before loading).
3. Breadcrumb root label: `displayName` when set, else today's label.

## 6. Code shape

- `packages/dev/nodeeditor/src/components/graph-metadata-form.ts`: DOM-free
  model of the form (current metadata, active tab, per-field draft and
  problem, `commit(field)`, `addLocale`, `removeLocale`, `resolvedFor(locale)`).
  Pure logic, testable in Jest without a DOM.
- `packages/dev/nodeeditor/src/components/graph-metadata-section.ts`: the DOM
  view, mounted by `PropertyEditor` on empty selection, built with the panel's
  existing classes (`ne-property-editor-grid`, `-subhead`), plus a few rules
  in the panel CSS for tabs and textareas.
- `PropertyEditor` gets the viewer (option `viewer`) to read and write
  metadata and to subscribe; `node-editor-v2.js` passes it.
- Strings: the editor UI is English today; the labels go through the same
  place as the other panel strings (no French in code), see the open question.

## 7. Plan

| Step | Content | Check |
|---|---|---|
| 1 | Observable on the viewer, controller subscription, New resets metadata, breadcrumb label | Jest: panel-style write emits `URI_GRAPH`; New clears |
| 2 | `GraphMetadataForm` (logic) | Jest: commit, empty means removed, refusals, locale add/remove, `resolvedFor` |
| 3 | `GraphMetadataSection` (DOM) and `PropertyEditor` empty-selection mount | live in the Studio: edit, reload file, read over MCP |
| 4 | Live updates both ways, focus kept, read-only mode | live: MCP write while the panel is open; `r-x` permissions |
| 5 | Bundles, `?v=`, doc update in `packages/dev/mcp/docs/graph-metadata.md` | Studio hard refresh |

Node and link metadata (graph-core puts `metadata` on every item) is out of
scope here; the same section, collapsed under a node's properties, is the
natural next step once the graph panel is accepted.

## 8. What an agent reads over the Studio MCP

Requirement (9 December 2026): an agent connected to the Studio MCP must
learn what the graph is from its metadata, together with a description of
every node, in one read.

Today `graph_describe` returns the graph's metadata (and its grammar for a
locale), then the layout shape of each node (id, label, type, ports,
position) and the connections. It does not say what a node is for: the
purpose lives in the registry (`registry_describe_node`, the type's
signature), and a node's own metadata (graph-core puts `metadata` on every
item) is not returned at all. An agent has to call one tool per type.

Proposal: a tool `graph_overview` and the resource `spk://graph/overview`,
the same content, locale-aware (`locale`, default the document's language):

```json
{
  "graph": { "name": "...", "displayName": "...", "description": "...", "grammar": { "description": "...", "instructions": "..." } },
  "nodes": [
    {
      "id": "node_3", "label": "Motor", "type": "Physics.Motor:rs385",
      "purpose": "from the type's signature, in the locale",
      "metadata": { "displayName": "...", "description": "...", "grammar": { "...": "for the locale" } },
      "inputs": ["voltage"], "outputs": ["current", "speed"]
    }
  ],
  "links": [{ "from": "node_1.voltage", "to": "node_3.voltage" }]
}
```

- `graph.grammar` and each node's `grammar` are resolved with `grammarFor`,
  so the agent gets one grammar per item, in its language, never a merge.
- No positions, colours or property values: what the graph is, not how it is
  drawn or set. Values stay in `node_describe`.
- `purpose` comes from the registry signature (null when the plugin signed
  nothing); `metadata` from the node item itself when it has any.
- The graph's grammar `instructions` are the first thing an agent should
  read: the `graph_describe` and `graph_overview` descriptions in the
  grammars say so.
- The resource emits a change whenever the graph or its metadata changes,
  so a client that subscribed re-reads it.
- Node metadata becomes editable over MCP by a `nodeId` on
  `graph_set_metadata` (absent: the graph), with the same rules.

This is independent of the panel and can land first.

## 9. Open questions

1. Is an empty selection the right entry, or should the graph section also be
   reachable by a toolbar button ("Graph info")?
2. Extensions: read-only JSON as proposed, or a raw JSON editor?
3. UI language: English labels as the rest of the editor, or localized labels
   (the editor has no locale mechanism yet)?
4. Agent view: a new `graph_overview` tool and resource as in 8, or the same
   content folded into `graph_describe` (one tool, but a larger answer that
   mixes drawing data with meaning)?
