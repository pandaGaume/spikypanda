// Owned by @cyanmycelium/graph-core since Core 1.1: this file only keeps the import path alive.
export { CloneMetadataKey, IsCloneable, cloneable, hasFrameVersions, hasPosition, isEnabled, isGraph, isNode, isOlink, supportsEnabling } from "@cyanmycelium/graph-core";
// The position of a node is plain data in graph-core: `{ x, y, z }`. Named
// here so that Core's own `ICartesian3` (a vector with methods) keeps its name.
export type { ICartesian3 as INodePosition } from "@cyanmycelium/graph-core";
export type { ICloneable, IEnabled, IFrameVersions, IGraph, IGraphItem, IHasBag, IHasPose, IHasPosition, IIDentifiable, ILinkSet, INode, INodeSet, IOlink, ITaggable, ITyped } from "@cyanmycelium/graph-core";
