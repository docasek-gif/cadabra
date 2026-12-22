// The engine: turns a feature tree into a solid with the OpenCascade CAD kernel,
// then into triangles the screen can draw. No screen, no worker in here, so the
// same code runs in the background worker and in the Node tests.
//
// Rule (kid-friendly, like Tinkercad): all solids are joined, then every hole
// cuts all of them, in whatever order they were added.
//
// buildTree() never throws. Any problem becomes a FeatureError naming the shape.
import {
  draw,
  drawCircle,
  getOC,
  makeBaseBox,
  makeCylinder,
  makeSphere,
  measureVolume,
  type Shape3D,
} from 'replicad';
import type { Feature, FeatureTree } from '../model/featureTree';
import { counterClockwise } from '../model/outline';
import { wordOutlines } from './letters';
import { MESSAGES, type FeatureError } from '../model/validate';
import { validateTreeFull } from '../model/validateContent';
import { validateTeenFull } from '../model/teenValidate';
import { rollbackOf, rolledBackTo, teenItems } from '../model/teenTree';
import { featureHeight, shapeFrame, type Frame } from '../model/geometry';
import { mulVec, rotMatrix, rotOf, type Rot } from '../model/rotation';
import { applyTeen } from './teenCore';
import { MESH_OPTIONS, readTopo } from './topo';
import type { PartTopo } from '../model/partRefs';
import type { Tried } from '../model/fixIts';

export interface MeshData {
  vertices: Float32Array; // x, y, z for each point (mm)
  normals: Float32Array; // which way each point faces, for shading
  triangles: Uint32Array; // three point numbers per triangle
  edges: Float32Array; // pairs of points: the outline drawn on top
  /** The kernel's faces: (first triangle index, index count) pairs into `triangles`. Teen
   * mode uses them to find the flat face that was clicked. */
  faces?: Uint32Array;
}

export interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
}

export interface BuiltModel {
  mesh: MeshData;
  volume: number; // mm³
  bounds: Bounds | null; // null when there is nothing to show
  buildMs: number;
}

export type BuildResult =
  /** `skipped`: teen steps left out because they can't be built (kid mode, `skipBroken`). */
  | { ok: true; model: BuiltModel; skipped?: FeatureError[] }
  /** `fallback`: teen mode's part built up to just before the first broken feature, shown
   * only when there is no earlier good model on screen (for example right after opening). */
  | { ok: false; errors: FeatureError[]; fallback?: BuiltModel };

// The screen's mesh (MESH_OPTIONS in topo.ts) is fine enough to look smooth and be well under
// a 3D printer's precision, coarse enough to stay quick on a tablet.

/** Turn whatever the kernel threw into readable text for the error log. */
export function describeKernelError(e: unknown): string {
  try {
    if (typeof WebAssembly !== 'undefined' && e instanceof WebAssembly.Exception) {
      const oc = getOC() as unknown as {
        getExceptionMessage?: (ex: unknown) => [string, string];
      };
      const msg = oc.getExceptionMessage?.(e);
      if (msg) return msg.filter(Boolean).join(': ');
    }
  } catch {
    // Fall through to the plain description.
  }
  if (e instanceof Error) return e.message;
  return String(e);
}

/** How much memory the kernel is using, in bytes. It grows but never shrinks. */
export function heapBytes(): number {
  try {
    const oc = getOC() as unknown as { wasmMemory?: WebAssembly.Memory };
    return oc.wasmMemory?.buffer.byteLength ?? 0;
  } catch {
    return 0;
  }
}

function kernelError(f: Feature, e: unknown): FeatureError {
  return {
    featureId: f.id,
    code: 'kernel-failed',
    message: MESSAGES['kernel-failed'],
    detail: describeKernelError(e),
  };
}

function makeCone(f: Extract<Feature, { kind: 'cone' }>): Shape3D {
  // Spin the side profile (a trapezoid, or a triangle for a pointed cone)
  // around the up axis. This trimmed kernel build has no ready-made cone.
  const r1 = f.bottomDiameter / 2;
  const r2 = f.topDiameter / 2;
  let pen = draw([0, 0]);
  if (r1 > 0) pen = pen.lineTo([r1, 0]);
  pen = pen.lineTo([r2, f.height]);
  if (r2 > 0) pen = pen.lineTo([0, f.height]);
  return pen.close().sketchOnPlane('XZ').revolve([0, 0, 1]) as Shape3D;
}

/** The letters, standing up from z = 0, centered on x = 0 and (capital height) on y = 0. */
function makeLetters(f: Extract<Feature, { kind: 'text' }>): Shape3D {
  // replicad frees the pieces it makes for the letters by itself once the browser's
  // garbage collector runs (it needs a moment between builds; the worker has one).
  return wordOutlines(f.text, f.size).sketchOnPlane('XY').extrude(f.thickness) as Shape3D;
}

/** A drawn outline pulled up. The outline is relative to the shape's position. */
function makeOutline(f: Extract<Feature, { kind: 'outline' }>): Shape3D {
  const shape = counterClockwise(f.shape);
  if (shape.type === 'circle') {
    return drawCircle(shape.radius).sketchOnPlane('XY').extrude(f.height) as Shape3D;
  }
  const last = shape.segs.length - 1;
  let pen = draw(shape.start);
  shape.segs.forEach((seg, i) => {
    // The last side ends where the path started; close() joins them up.
    if (i === last) {
      pen = seg.t === 'curve' ? pen.threePointsArcTo(seg.to, seg.via) : pen;
      return;
    }
    pen = seg.t === 'curve' ? pen.threePointsArcTo(seg.to, seg.via) : pen.lineTo(seg.to);
  });
  return pen.close().sketchOnPlane('XY').extrude(f.height) as Shape3D;
}

/** One feature as a kernel shape, already moved into place. */
function makeShape(f: Feature): Shape3D {
  const { x, y, z } = f.position;
  switch (f.kind) {
    case 'box':
      // makeBaseBox is centered on x/y with its bottom at z = 0, like our positions.
      return makeBaseBox(f.size.x, f.size.y, f.size.z).translate(x, y, z);
    case 'cylinder':
      return makeCylinder(f.diameter / 2, f.height, [x, y, z]);
    case 'sphere':
      return makeSphere(f.diameter / 2).translate(x, y, z + f.diameter / 2);
    case 'cone':
      return makeCone(f).translate(x, y, z);
    case 'text':
      return makeLetters(f).translate(x, y, z);
    case 'outline':
      return makeOutline(f).translate(x, y, z);
  }
}

/**
 * A turned shape (Polish 1b): built where it stands as before, then turned about its own
 * middle and moved up or down, exactly as `shapeFrame` in geometry.ts says (the 3D view's
 * stand-ins, the colors and the checks use the same frame).
 */
function turnShape(shape: Shape3D, f: Feature, rot: Rot): Shape3D {
  const p = f.position;
  const half = featureHeight(f) / 2;
  const pivot: [number, number, number] = [p.x, p.y, p.z + half];
  let s = shape;
  // rotate() and translate() free the shape they are given.
  if (rot.x !== 0) s = s.rotate(rot.x, pivot, [1, 0, 0]);
  if (rot.y !== 0) s = s.rotate(rot.y, pivot, [0, 1, 0]);
  if (rot.z !== 0) s = s.rotate(rot.z, pivot, [0, 0, 1]);
  // Turning about the middle put the middle at R·c + (pivot − R·c); shapeFrame wants t + R·c.
  const fr = shapeFrame(f);
  const m = fr.m;
  const now = {
    x: pivot[0] - m[2] * half,
    y: pivot[1] - m[5] * half,
    z: pivot[2] - m[8] * half,
  };
  const dx = fr.t.x - now.x;
  const dy = fr.t.y - now.y;
  const dz = fr.t.z - now.z;
  return dx === 0 && dy === 0 && dz === 0 ? s : s.translate(dx, dy, dz);
}

/** Build one feature. A shape with no volume counts as a failure. */
function buildFeature(f: Feature): Shape3D | FeatureError {
  let shape: Shape3D | undefined;
  try {
    shape = makeShape(f);
    const rot = rotOf(f);
    if (rot) {
      const s = shape;
      shape = undefined; // turnShape frees it
      shape = turnShape(s, f, rot);
    }
    if (!(measureVolume(shape) > 0)) throw new Error('shape has no volume');
    return shape;
  } catch (e) {
    shape?.delete();
    return kernelError(f, e);
  }
}

/** Join (or cut) shapes one at a time, so a failure can be pinned on one feature. */
function combine(
  start: Shape3D,
  items: { feature: Feature; shape: Shape3D }[],
  op: 'fuse' | 'cut',
): Shape3D | FeatureError {
  let acc = start;
  for (const { feature, shape } of items) {
    try {
      const next = op === 'fuse' ? acc.fuse(shape) : acc.cut(shape);
      acc.delete();
      acc = next;
    } catch (e) {
      acc.delete();
      return kernelError(feature, e);
    }
  }
  return acc;
}

export function isEmpty(shape: Shape3D): boolean {
  return shape.faces.length === 0;
}

function toModel(shape: Shape3D | null, started: number): BuiltModel {
  if (!shape || isEmpty(shape)) {
    return {
      mesh: {
        vertices: new Float32Array(),
        normals: new Float32Array(),
        triangles: new Uint32Array(),
        edges: new Float32Array(),
      },
      volume: 0,
      bounds: null,
      buildMs: performance.now() - started,
    };
  }
  const m = shape.mesh(MESH_OPTIONS);
  const e = shape.meshEdges(MESH_OPTIONS);
  const box = shape.boundingBox;
  const [min, max] = box.bounds;
  box.delete();
  return {
    mesh: {
      vertices: Float32Array.from(m.vertices),
      normals: Float32Array.from(m.normals),
      triangles: Uint32Array.from(m.triangles),
      edges: Float32Array.from(e.lines),
      faces: Uint32Array.from(m.faceGroups.flatMap((g) => [g.start, g.count])),
    },
    volume: measureVolume(shape),
    bounds: { min, max },
    buildMs: performance.now() - started,
  };
}

export function isError(v: unknown): v is FeatureError {
  return typeof v === 'object' && v !== null && 'code' in v && 'featureId' in v;
}

export type ShapeResult =
  /** null = nothing to show. `turn`: teen mode's "Turn part" was applied (as built → turned). */
  | { ok: true; shape: Shape3D | null; turn?: Frame }
  | { ok: false; errors: FeatureError[]; partial?: Shape3D | null };

function boxOf(shape: Shape3D): { min: number[]; max: number[] } {
  const box = shape.boundingBox;
  try {
    const [min, max] = box.bounds;
    return { min, max };
  } finally {
    box.delete();
  }
}

/**
 * Teen mode's "Turn part": the finished part turned about the middle of its box, then
 * moved up or down so its lowest point stays where it was. Frees `shape`.
 */
export function turnPart(shape: Shape3D, rot: Rot): { shape: Shape3D; frame: Frame } {
  const before = boxOf(shape);
  const c: [number, number, number] = [
    (before.min[0]! + before.max[0]!) / 2,
    (before.min[1]! + before.max[1]!) / 2,
    (before.min[2]! + before.max[2]!) / 2,
  ];
  let s = shape;
  if (rot.x !== 0) s = s.rotate(rot.x, c, [1, 0, 0]);
  if (rot.y !== 0) s = s.rotate(rot.y, c, [0, 1, 0]);
  if (rot.z !== 0) s = s.rotate(rot.z, c, [0, 0, 1]);
  const after = boxOf(s);
  const dz = before.min[2]! - after.min[2]!;
  if (dz !== 0) s = s.translate(0, 0, dz);
  const m = rotMatrix(rot);
  const rc = mulVec(m, { x: c[0], y: c[1], z: c[2] });
  return { shape: s, frame: { m, t: { x: c[0] - rc.x, y: c[1] - rc.y, z: c[2] - rc.z + dz } } };
}

const unexpected = (e: unknown): FeatureError => ({
  featureId: '',
  code: 'kernel-failed',
  message: MESSAGES['kernel-failed'],
  detail: describeKernelError(e),
});

/**
 * The kernel shape for a tree. Never throws. The caller owns the shape and must `.delete()` it.
 *
 * Combining: all kid solids are joined (in any order), then teen features are applied in
 * their list order (above the rollback bar), then every kid hole cuts everything. A tree
 * with only kid shapes builds exactly as before teen mode existed.
 *
 * `keepPartial`: when a teen feature fails, also return the part built up to just before it.
 */
export function buildShape(tree: FeatureTree, opts: { keepPartial?: boolean } = {}): ShapeResult {
  const invalid = validateTreeFull(tree);
  if (invalid.length > 0) return { ok: false, errors: invalid };
  const teen = teenItems(tree).length > 0 ? validateTeenFull(tree) : { errors: [], prepared: [] };

  const solids: { feature: Feature; shape: Shape3D }[] = [];
  const holes: { feature: Feature; shape: Shape3D }[] = [];
  const errors: FeatureError[] = [];
  const freeAll = () => [...solids, ...holes].forEach((s) => s.shape.delete());

  try {
    for (const feature of tree.features) {
      const shape = buildFeature(feature);
      if (isError(shape)) errors.push(shape);
      else (feature.mode === 'hole' ? holes : solids).push({ feature, shape });
    }
    if (errors.length > 0) {
      freeAll();
      return { ok: false, errors };
    }

    // `combine` frees each step's in-between result; the pieces are freed here.
    const [first, ...rest] = solids;
    let joined: Shape3D | null = null;
    if (first) {
      const j = combine(first.shape.clone(), rest, 'fuse');
      if (isError(j)) {
        freeAll();
        return { ok: false, errors: [j] };
      }
      joined = j;
    }

    const keyOf = (id: string) => {
      const items = teenItems(tree);
      return JSON.stringify([
        tree.features.filter((f) => f.mode !== 'hole'),
        items.slice(0, items.findIndex((x) => x.id === id) + 1),
      ]);
    };
    // Teen features, in order. A feature that failed its checks stops the build there.
    let features = teen.prepared;
    if (teen.errors.length > 0) {
      if (!opts.keepPartial) {
        joined?.delete();
        freeAll();
        return { ok: false, errors: teen.errors };
      }
      const bad = new Set(teen.errors.map((e) => e.featureId));
      const order = teenItems(tree).map((x) => x.id);
      const firstBad = Math.min(...[...bad].map((id) => order.indexOf(id)).filter((i) => i >= 0));
      features = features.filter((p) => order.indexOf(p.feature.id) < firstBad);
      const partial = applyTeen(joined, features, describeKernelError, keyOf);
      freeAll();
      if (!partial.ok) partial.partial?.delete();
      return { ok: false, errors: teen.errors, partial: partial.ok ? partial.shape : null };
    }
    const built = applyTeen(joined, features, describeKernelError, keyOf);
    if (!built.ok) {
      freeAll();
      if (opts.keepPartial) return { ok: false, errors: [built.error], partial: built.partial };
      built.partial?.delete();
      return { ok: false, errors: [built.error] };
    }
    if (!built.shape) {
      freeAll();
      return { ok: true, shape: null };
    }
    const result = combine(built.shape, holes, 'cut');
    freeAll();
    if (isError(result)) return { ok: false, errors: [result] };
    const turn = rotOf({ rot: tree.turn });
    if (turn && !isEmpty(result)) {
      const t = turnPart(result, turn);
      return { ok: true, shape: t.shape, turn: t.frame };
    }
    return { ok: true, shape: result };
  } catch (e) {
    // Something unexpected: still never crash, and keep the details for the log.
    freeAll();
    return { ok: false, errors: [unexpected(e)] };
  }
}

export interface SkipOptions {
  /**
   * Kid mode: a teen step that can't be built must not stop the child's own shapes from
   * showing and printing. The part is then built as if the rollback bar stood just before that
   * step (kid holes still cut last), and `skipped` says what went wrong.
   */
  skipBroken?: boolean;
}

/** `buildShape`, leaving out teen steps that can't be built when `skipBroken` is set. */
export function buildWhatWorks(
  tree: FeatureTree,
  opts: SkipOptions & { keepPartial?: boolean } = {},
): ShapeResult & { skipped?: FeatureError[] } {
  if (!opts.skipBroken) return buildShape(tree, opts);
  const skipped: FeatureError[] = [];
  let t = tree;
  for (;;) {
    const r = buildShape(t);
    if (r.ok) return skipped.length > 0 ? { ...r, skipped } : r;
    const order = teenItems(t).map((x) => x.id);
    const at = r.errors.map((e) => order.indexOf(e.featureId)).filter((i) => i >= 0);
    const first = Math.min(...at);
    // Not a teen step's fault (or the bar can't go any higher): an ordinary failure.
    if (!(first < rollbackOf(t))) return r;
    skipped.unshift(...r.errors.filter((e) => order.includes(e.featureId)));
    t = rolledBackTo(t, first);
  }
}

/** Feature tree in, model or a list of problems out. Never throws. */
export function buildTree(tree: FeatureTree, opts: SkipOptions = {}): BuildResult {
  const started = performance.now();
  const built = buildWhatWorks(tree, { ...opts, keepPartial: true });
  if (!built.ok) {
    const partial = built.partial;
    if (!partial) return { ok: false, errors: built.errors };
    try {
      return { ok: false, errors: built.errors, fallback: toModel(partial, started) };
    } catch {
      return { ok: false, errors: built.errors };
    } finally {
      partial.delete();
    }
  }
  try {
    const model = toModel(built.shape, started);
    return built.skipped ? { ok: true, model, skipped: built.skipped } : { ok: true, model };
  } catch (e) {
    return { ok: false, errors: [unexpected(e)] };
  } finally {
    built.shape?.delete();
  }
}

/** `model`: the same part, ready to show. */
export type TopoResult =
  | { ok: true; part: { topo: PartTopo; model: BuiltModel } | null }
  | { ok: false; errors: FeatureError[] };

/**
 * The faces and edges a teen can pick for a fillet, chamfer or shell: the part as the feature
 * at the rollback bar gets it (so before kid holes, which cut last, and not turned).
 * Null = there is no part yet. Never throws.
 */
export function partTopo(tree: FeatureTree): TopoResult {
  const started = performance.now();
  const before: FeatureTree = { ...tree, features: tree.features.filter((f) => f.mode !== 'hole') };
  delete before.turn;
  const built = buildShape(before);
  if (!built.ok) return { ok: false, errors: built.errors };
  if (!built.shape) return { ok: true, part: null };
  try {
    if (isEmpty(built.shape)) return { ok: true, part: null };
    const t = readTopo(built.shape);
    t.free();
    const model = toModel(built.shape, started);
    return { ok: true, part: { topo: { ...t.topo, mesh: model.mesh }, model } };
  } catch (e) {
    return { ok: false, errors: [unexpected(e)] };
  } finally {
    built.shape.delete();
  }
}

/** Only whether it builds (fix-it hints try things out this way). Never throws. */
export function tryBuild(tree: FeatureTree): Tried {
  const r = buildShape(tree);
  if (!r.ok) return { ok: false, errors: r.errors };
  const empty = !r.shape || isEmpty(r.shape);
  r.shape?.delete();
  return { ok: true, empty };
}
