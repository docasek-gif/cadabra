// Printing, kernel side: measure a build for the printability check, and make the
// STL / 3MF file bytes. Like core.ts this has no screen and no worker in it, so the
// Node tests run the real kernel. Never throws: problems come back as errors.
import { measureVolume } from 'replicad';
import type { Feature, FeatureTree } from '../model/featureTree';
import { hasTeenWork } from '../model/lockedBlock';
import { featureBounds, solidAt, type Box3, type Frame } from '../model/geometry';
import { mulVec, transpose } from '../model/rotation';
import { inWord, placedWords } from '../model/teenText';
import { MESSAGES, type FeatureError } from '../model/validate';
import { write3mf, writeStl } from '../print/formats';
import { placeOnBed, prepareForPrint, faceOutwards, type TriMesh } from '../print/mesh';
import type { PieceFact, PrintAnalysis, ThinSpot } from '../print/rules';
import { MIN_WALL_MM, WALL_SLACK_MM } from '../print/rules';
import type { BedVolume } from '../print/mesh';
import { LETTER_STROKE_RATIO } from '../model/text';
import { buildWhatWorks, describeKernelError, isEmpty, type SkipOptions } from './core';
import { shapeOnBed, writeStep } from './stepExport';

/** Coarser than the screen, much finer than a printer: only used for measuring. */
const CHECK_MESH = { tolerance: 0.1, angularTolerance: 0.3 };
/** Finer than the screen: this is what gets printed. Still well under 1 MB for a pencil cup. */
const EXPORT_MESH = { tolerance: 0.02, angularTolerance: 0.1 };

export type AnalyzeResult =
  { ok: true; analysis: PrintAnalysis; preview: TriMesh } | { ok: false; errors: FeatureError[] };

export type ExportFormat = 'stl' | '3mf' | 'step';

export type ExportResult =
  /** `triangleCount` is 0 for STEP: that file has exact surfaces, no triangles. */
  | { ok: true; format: ExportFormat; bytes: Uint8Array; triangleCount: number }
  | { ok: false; empty: boolean; errors: FeatureError[] };

const failure = (e: unknown): FeatureError => ({
  featureId: '',
  code: 'kernel-failed',
  message: MESSAGES['kernel-failed'],
  detail: describeKernelError(e),
});

function toTriMesh(m: { vertices: ArrayLike<number>; triangles: ArrayLike<number> }): TriMesh {
  return { vertices: Float32Array.from(m.vertices), triangles: Uint32Array.from(m.triangles) };
}

function overlapVolume(a: Box3, b: Box3): number {
  const d = (lo: number, hi: number, lo2: number, hi2: number) =>
    Math.max(0, Math.min(hi, hi2) - Math.max(lo, lo2));
  return (
    d(a.min.x, a.max.x, b.min.x, b.max.x) *
    d(a.min.y, a.max.y, b.min.y, b.max.y) *
    d(a.min.z, a.max.z, b.min.z, b.max.z)
  );
}

/** A shape's box after teen mode's "Turn part" (the box around its turned corners). */
function turnedBox(b: Box3, turn: Frame | undefined): Box3 {
  if (!turn) return b;
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  for (const x of [b.min.x, b.max.x])
    for (const y of [b.min.y, b.max.y])
      for (const z of [b.min.z, b.max.z]) {
        const p = mulVec(turn.m, { x, y, z });
        xs.push(p.x + turn.t.x);
        ys.push(p.y + turn.t.y);
        zs.push(p.z + turn.t.z);
      }
  return {
    min: { x: Math.min(...xs), y: Math.min(...ys), z: Math.min(...zs) },
    max: { x: Math.max(...xs), y: Math.max(...ys), z: Math.max(...zs) },
  };
}

/** The solid shape of the build that a separate piece is mostly made of. */
function featureForBox(tree: FeatureTree, box: Box3, turn?: Frame): string {
  let best = '';
  // With teen steps in the build, a piece that touches no kid shape is the teen's own.
  let bestOverlap = hasTeenWork(tree) ? 0 : -1;
  for (const f of tree.features) {
    if (f.mode !== 'solid') continue;
    const o = overlapVolume(turnedBox(featureBounds(f), turn), box);
    if (o > bestOverlap) {
      bestOverlap = o;
      best = f.id;
    }
  }
  return best;
}

function biggestSolid(tree: FeatureTree): string {
  let best = '';
  let size = -1;
  for (const f of tree.features as Feature[]) {
    if (f.mode !== 'solid') continue;
    const b = featureBounds(f);
    const s = Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
    if (s > size) {
      size = s;
      best = f.id;
    }
  }
  return best;
}

const MAX_WALL_SAMPLES = 300;
const PARALLEL = -0.97; // two faces count as a wall when their normals are within ~14° of opposite

/**
 * Approximate wall thickness: from points spread over the surface, shoot a ray straight
 * into the material. If the first thing it hits is a face that looks back at it
 * (a wall, not a pointed tip or a slope), the distance is the wall's thickness.
 * Pointed cones and spheres hit slanted faces, so they never trigger it.
 */
export function findThinWalls(
  tree: FeatureTree,
  rawMesh: TriMesh,
  limit = MIN_WALL_MM - WALL_SLACK_MM,
  /** Teen mode's "Turn part", when the mesh was turned: points are turned back to find shapes. */
  turn?: Frame,
): ThinSpot[] {
  const back = turn ? transpose(turn.m) : null;
  const mesh = faceOutwards(rawMesh);
  const v = mesh.vertices;
  const t = mesh.triangles;
  const n = t.length / 3;
  const nx = new Float32Array(n);
  const ny = new Float32Array(n);
  const nz = new Float32Array(n);
  const area = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = t[i * 3]! * 3,
      b = t[i * 3 + 1]! * 3,
      c = t[i * 3 + 2]! * 3;
    const ux = v[b]! - v[a]!,
      uy = v[b + 1]! - v[a + 1]!,
      uz = v[b + 2]! - v[a + 2]!;
    const wx = v[c]! - v[a]!,
      wy = v[c + 1]! - v[a + 1]!,
      wz = v[c + 2]! - v[a + 2]!;
    const x = uy * wz - uz * wy,
      y = uz * wx - ux * wz,
      z = ux * wy - uy * wx;
    const len = Math.hypot(x, y, z);
    area[i] = len / 2;
    nx[i] = len ? x / len : 0;
    ny[i] = len ? y / len : 0;
    nz[i] = len ? z / len : 0;
  }

  const words = placedWords(tree);
  const step = Math.max(1, Math.floor(n / MAX_WALL_SAMPLES));
  const found = new Map<string, number>();
  const counts = new Map<string, number>();
  for (let i = 0; i < n; i += step) {
    if (area[i]! < 0.02) continue;
    const a = t[i * 3]! * 3,
      b = t[i * 3 + 1]! * 3,
      c = t[i * 3 + 2]! * 3;
    const ox = (v[a]! + v[b]! + v[c]!) / 3,
      oy = (v[a + 1]! + v[b + 1]! + v[c + 1]!) / 3,
      oz = (v[a + 2]! + v[b + 2]! + v[c + 2]!) / 3;
    const dx = -nx[i]!,
      dy = -ny[i]!,
      dz = -nz[i]!;
    let bestT = Infinity;
    let bestJ = -1;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      // Moeller-Trumbore ray / triangle.
      const p = t[j * 3]! * 3,
        q = t[j * 3 + 1]! * 3,
        r = t[j * 3 + 2]! * 3;
      const e1x = v[q]! - v[p]!,
        e1y = v[q + 1]! - v[p + 1]!,
        e1z = v[q + 2]! - v[p + 2]!;
      const e2x = v[r]! - v[p]!,
        e2y = v[r + 1]! - v[p + 1]!,
        e2z = v[r + 2]! - v[p + 2]!;
      const hx = dy * e2z - dz * e2y,
        hy = dz * e2x - dx * e2z,
        hz = dx * e2y - dy * e2x;
      const det = e1x * hx + e1y * hy + e1z * hz;
      if (Math.abs(det) < 1e-9) continue;
      const inv = 1 / det;
      const sx = ox - v[p]!,
        sy = oy - v[p + 1]!,
        sz = oz - v[p + 2]!;
      const u = (sx * hx + sy * hy + sz * hz) * inv;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y,
        qy = sz * e1x - sx * e1z,
        qz = sx * e1y - sy * e1x;
      const w = (dx * qx + dy * qy + dz * qz) * inv;
      if (w < 0 || u + w > 1) continue;
      const dist = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (dist > 1e-3 && dist < bestT) {
        bestT = dist;
        bestJ = j;
      }
    }
    if (bestJ < 0 || bestT >= limit) continue;
    if (nx[i]! * nx[bestJ]! + ny[i]! * ny[bestJ]! + nz[i]! * nz[bestJ]! > PARALLEL) continue;
    const at =
      back && turn
        ? mulVec(back, { x: ox - turn.t.x, y: oy - turn.t.y, z: oz - turn.t.z })
        : { x: ox, y: oy, z: oz };
    // The rounded corners of teen letters fool the ray method too (they are measured below).
    if (words.some((w) => inWord(w, [at.x, at.y, at.z]))) continue;
    const owner = solidAt(tree, at, 0.3)?.id ?? '';
    counts.set(owner, (counts.get(owner) ?? 0) + 1);
    found.set(owner, Math.min(found.get(owner) ?? Infinity, bestT));
  }
  // One stray sample is noise from the approximate mesh; two or more is a real thin spot.
  const textIds = new Set(tree.features.filter((f) => f.kind === 'text').map((f) => f.id));
  const spots = [...found]
    // The rounded corners of letters fool the ray method; letters are measured below.
    .filter(([id]) => (counts.get(id) ?? 0) >= 2 && !textIds.has(id))
    .map(([featureId, thickness]) => ({
      featureId,
      thickness,
    }));
  // Letters: a stroke is a fixed share of the letter height, and they stand up `thickness`.
  for (const f of tree.features) {
    if (f.kind !== 'text' || f.mode !== 'solid') continue;
    const thickness = Math.min(LETTER_STROKE_RATIO * f.size, f.thickness);
    if (thickness < limit) spots.push({ featureId: f.id, thickness });
  }
  for (const f of new Set(words.map((w) => w.item))) {
    const stroke = LETTER_STROKE_RATIO * f.size;
    const thickness = f.cut ? stroke : Math.min(stroke, f.depth);
    if (thickness < limit) spots.push({ featureId: f.id, thickness });
  }
  return spots;
}

/** Measure a build for the printability check. Never throws. */
export function analyzeTree(
  tree: FeatureTree,
  bed: BedVolume,
  opts: SkipOptions = {},
): AnalyzeResult {
  const built = buildWhatWorks(tree, opts);
  if (!built.ok) return built;
  const shape = built.shape;
  const emptyResult: AnalyzeResult = {
    ok: true,
    analysis: {
      empty: true,
      size: { x: 0, y: 0, z: 0 },
      pieces: [],
      thin: [],
      biggestFeatureId: '',
    },
    preview: { vertices: new Float32Array(), triangles: new Uint32Array() },
  };
  if (!shape) return emptyResult;
  try {
    if (isEmpty(shape)) return emptyResult;
    const raw = toTriMesh(shape.mesh(CHECK_MESH));
    const placed = placeOnBed(raw, bed);

    const pieces: PieceFact[] = [];
    const words = placedWords(tree).filter((w) => !w.item.cut);
    const back = built.turn && { m: transpose(built.turn.m), t: built.turn.t };
    const solids = shape.solids;
    for (const s of solids) {
      const box = s.boundingBox;
      const [min, max] = box.bounds;
      box.delete();
      const featureId = featureForBox(
        tree,
        {
          min: { x: min[0], y: min[1], z: min[2] },
          max: { x: max[0], y: max[1], z: max[2] },
        },
        built.turn,
      );
      const letters = tree.features.some((f) => f.id === featureId && f.kind === 'text');
      // A letter of teen text that stands on its own.
      const mid = { x: (min[0] + max[0]) / 2, y: (min[1] + max[1]) / 2, z: (min[2] + max[2]) / 2 };
      const c = back
        ? mulVec(back.m, { x: mid.x - back.t.x, y: mid.y - back.t.y, z: mid.z - back.t.z })
        : mid;
      const word = featureId ? undefined : words.find((w) => inWord(w, [c.x, c.y, c.z]));
      pieces.push({
        minZ: min[2],
        maxZ: max[2],
        featureId: word?.item.id ?? featureId,
        ...(letters || word ? { letters: true } : {}),
      });
      s.delete();
    }
    if (pieces.length === 0 && measureVolume(shape) > 0) {
      pieces.push({ minZ: 0, maxZ: 0, featureId: '' });
    }

    return {
      ok: true,
      analysis: {
        empty: false,
        size: placed.size,
        pieces,
        thin: findThinWalls(tree, raw, undefined, built.turn),
        biggestFeatureId: biggestSolid(tree),
        ...(built.skipped ? { missing: true } : {}),
      },
      preview: placed.mesh,
    };
  } catch (e) {
    return { ok: false, errors: [failure(e)] };
  } finally {
    shape.delete();
  }
}

/** Make the bytes of an STL, 3MF or STEP file for a build. Never throws. */
export function exportTree(
  tree: FeatureTree,
  bed: BedVolume,
  format: ExportFormat,
  title: string,
  opts: SkipOptions = {},
): ExportResult {
  const built = buildWhatWorks(tree, opts);
  if (!built.ok) return { ok: false, empty: false, errors: built.errors };
  let shape = built.shape;
  if (!shape) return { ok: false, empty: true, errors: [] };
  try {
    if (isEmpty(shape)) return { ok: false, empty: true, errors: [] };
    if (format === 'step') {
      shape = shapeOnBed(shape, bed);
      return { ok: true, format, bytes: writeStep(shape, title), triangleCount: 0 };
    }
    const { mesh } = prepareForPrint(toTriMesh(shape.mesh(EXPORT_MESH)), bed);
    if (mesh.triangles.length === 0) return { ok: false, empty: true, errors: [] };
    const bytes = format === 'stl' ? writeStl(mesh) : write3mf(mesh, title);
    return { ok: true, format, bytes, triangleCount: mesh.triangles.length / 3 };
  } catch (e) {
    return { ok: false, empty: false, errors: [failure(e)] };
  } finally {
    shape.delete();
  }
}
