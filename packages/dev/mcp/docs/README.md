# Documentation of `@spiky-panda/mcp`

## `studio-mcp-upgrade-report.fr.html`

[Rapport de mise à jour MCP du Studio, 5 décembre 2026, complété le 9 décembre](studio-mcp-upgrade-report.fr.html)
en français : versions installées, contrôles de compatibilité, correctifs,
grammaires, provider 0.6.0 (appelant divulgué par le broker, inscrit dans le
journal du runtime ; jamais reçu par le Studio dans le navigateur) et
évolutions restantes pour les campagnes de simulation.

Ce rapport local est distinct du compte rendu historique ci-dessous et n'en
remplace pas l'artefact publié.

## `widget-snapshot.md`

[Widget snapshots over MCP](widget-snapshot.md), 9 December 2026: the
`widget_list` and `widget_snapshot` tools, which render the dashboard tiles to
PNG as drawn, how a tile is rendered, its limits and its wiring.

## `graph-export-svg.md`

[Graph export over MCP](graph-export-svg.md), 9 December 2026: the
`graph_export_svg` tool, which renders the graph to SVG or PNG with options for
documents (ports, node subset, link shape, skin, text size, compact layout).

## `graph-metadata.md`

[Graph metadata over MCP](graph-metadata.md), 9 December 2026: the graph's
`name`, `displayName`, `description` and MCP grammars (graph-core `IMetadata`),
saved under `model.metadata`, read by `graph_describe` and changed by
`graph_set_metadata`.

## `broker-field-report.html`

Integration report written for the `@cyanmycelium/mcp-broker` maintainers, covering
the wiring of this package's browser-hosted MCP server into a broker slot.

It is kept here rather than in a general docs folder because it is integration
knowledge about the dependency this package is built on: the transport pairing it
documents is the reason `provider.ts` uses `DirectTransport` and not
`MultiplexTransport`, and anyone changing that line should read it first.

The file is the **source** of the published artifact. To revise it, edit this file
and republish it against the existing artifact URL rather than creating a second
one, so the link already handed to the team keeps working.

Published at: https://claude.ai/code/artifact/fcbf10f4-cdb0-4e04-8c9b-079444b84124
