import type { ICartesian3, IHasTransform, IMatrix4, IPoseSource, IPoseVector, IQuaternion } from "./geometry.interfaces";
import { Cartesian3 } from "./geometry.cartesian";
import { Matrix4 } from "./geometry.matrix";
import { Quaternion } from "./geometry.quarternion";

/**
 * The transform tree of SpikyPanda, computed OUTSIDE the graph.
 *
 * A graph node (`@cyanmycelium/graph-core`) stores a pose as plain data:
 * `position`, `orientation`, `scale`, and a `parent` derived from the `child`
 * relation. It composes no matrix. This module composes them, and caches the
 * result against the two counters a node exposes: `poseVersion` (its own pose
 * changed) and `frameVersion` (its frame in the world may have changed: its
 * pose, its parent relation, or an ancestor).
 *
 * A node of the sim layer may still answer for itself: `TransformNode`,
 * `SimGraphNode` and `SceneItem` implement `localTransform()` /
 * `worldTransform()` (a port-fed override, a scene-bound parent). The `...Of`
 * functions below dispatch to those methods when a node has them, so a chain
 * mixes plain nodes and sim nodes freely.
 */

interface IVersionedPose {
    readonly poseVersion: number;
    readonly frameVersion: number;
    touchPose(): void;
}

interface ICachedTransforms {
    poseVersion: number;
    local?: Matrix4;
    frameVersion: number;
    world?: Matrix4;
}

const IDENTITY_QUAT: IQuaternion = Object.freeze(new Quaternion(0, 0, 0, 1));
const UNIT_SCALE: ICartesian3 = Object.freeze(new Cartesian3(1, 1, 1));
const POSE_TRANSLATION: Cartesian3 = new Cartesian3();
const POSE_SCALE: Cartesian3 = new Cartesian3(1, 1, 1);
const SCRATCH_PARENT: Matrix4 = new Matrix4();

const CACHE = new WeakMap<object, ICachedTransforms>();

function isVersioned(source: object): source is IVersionedPose {
    const candidate = source as Partial<IVersionedPose>;
    return typeof candidate.poseVersion === "number" && typeof candidate.frameVersion === "number" && typeof candidate.touchPose === "function";
}

function answersForItself(source: object): source is Pick<IHasTransform, "localTransform" | "worldTransform"> {
    const candidate = source as Partial<IHasTransform>;
    return typeof candidate.localTransform === "function" && typeof candidate.worldTransform === "function";
}

function asMatrix4(matrix: IMatrix4): Matrix4 {
    return matrix instanceof Matrix4 ? matrix : new Matrix4().copyFrom(matrix);
}

function composeLocalMatrix(position: IPoseVector | undefined, orientation: IQuaternion | undefined, scale: IPoseVector | undefined): Matrix4 {
    if (position === undefined && orientation === undefined && scale === undefined) {
        return new Matrix4(); // the constructor defaults to identity
    }
    POSE_TRANSLATION.x = position?.x ?? 0;
    POSE_TRANSLATION.y = position?.y ?? 0;
    POSE_TRANSLATION.z = position?.z ?? 0;
    let scaleVec: ICartesian3 = UNIT_SCALE;
    if (scale !== undefined) {
        POSE_SCALE.x = scale.x ?? 1;
        POSE_SCALE.y = scale.y ?? 1;
        POSE_SCALE.z = scale.z ?? 1;
        scaleVec = POSE_SCALE;
    }
    return new Matrix4().composeInPlace(scaleVec, orientation ?? IDENTITY_QUAT, POSE_TRANSLATION);
}

function cacheOf(source: IVersionedPose): ICachedTransforms {
    let entry = CACHE.get(source);
    if (entry === undefined) {
        entry = { poseVersion: source.poseVersion, frameVersion: source.frameVersion };
        CACHE.set(source, entry);
    }
    if (entry.poseVersion !== source.poseVersion) {
        entry.poseVersion = source.poseVersion;
        entry.local = undefined;
    }
    if (entry.frameVersion !== source.frameVersion) {
        entry.frameVersion = source.frameVersion;
        entry.world = undefined;
    }
    return entry;
}

/**
 * `world = parentWorld × local`, written into `out`. The parent is copied
 * first, so `out` may be the parent world itself.
 */
export function composeWorldInto(local: IMatrix4, parentWorld: IMatrix4, out: Matrix4): Matrix4 {
    SCRATCH_PARENT.copyFrom(parentWorld);
    SCRATCH_PARENT.multiplyToRef(local, out);
    return out;
}

/**
 * The local pose of a node as a column-major 4×4, composed from its
 * `position` / `orientation` / `scale` data (identity when all are unset).
 * This is the BASE composition: it ignores any `localTransform()` the node
 * defines, and is what such a method falls back on.
 *
 * Cached per node until its `poseVersion` moves. The matrix is borrowed:
 * do not mutate it, copy it to keep it.
 */
export function composeLocalTransform(source: IPoseSource): Matrix4 {
    if (!isVersioned(source)) {
        return composeLocalMatrix(source.position, source.orientation, source.scale);
    }
    const entry = cacheOf(source);
    return (entry.local ??= composeLocalMatrix(source.position, source.orientation, source.scale));
}

/**
 * The world pose of a node: `worldTransformOf(parent) × localTransformOf(node)`,
 * or the local pose itself for a root (the very same matrix). This is the
 * BASE composition, and is what a node's own `worldTransform()` falls back on.
 *
 * Cached per node until its `frameVersion` moves, which graph-core pushes
 * down the `child` relation: a change of pose or of parent anywhere above
 * reaches every descendant. The matrix is borrowed: do not mutate it.
 */
export function composeWorldTransform(source: IPoseSource): Matrix4 {
    const local = asMatrix4(localTransformOf(source));
    const parent = source.parent;
    if (parent === undefined) {
        return local; // root: world IS local
    }
    if (!isVersioned(source)) {
        return composeWorldInto(local, worldTransformOf(parent), new Matrix4());
    }
    const entry = cacheOf(source);
    return (entry.world ??= composeWorldInto(local, worldTransformOf(parent), new Matrix4()));
}

/**
 * The local pose of a node: its own `localTransform()` when it defines one
 * (a sim node with a port-fed override), else the base composition.
 */
export function localTransformOf(source: IPoseSource): IMatrix4 {
    return answersForItself(source) ? source.localTransform() : composeLocalTransform(source);
}

/**
 * The world pose of a node: its own `worldTransform()` when it defines one
 * (a sim node, a scene), else the base composition along the parent chain.
 */
export function worldTransformOf(source: IPoseSource): IMatrix4 {
    return answersForItself(source) ? source.worldTransform() : composeWorldTransform(source);
}

/**
 * Declares that the pose of a node was mutated IN PLACE
 * (`node.position.x = ...`), which no setter can observe: its cached local
 * and world matrices, and the world of every descendant, recompose on the
 * next read. Reassigning `position` / `orientation` / `scale`, or changing a
 * parent, needs no such call.
 */
export function invalidateTransform(source: IPoseSource): void {
    if (isVersioned(source)) {
        source.touchPose();
    }
}
