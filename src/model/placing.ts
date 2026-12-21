// Milestone 9b: what a tap on the part does for a hole (put one there, or pick one that is
// there), a circular pattern (turn around this round side) and a mirror (mirror across this
// flat face). Pure: a feature in, the changed feature out.
import { TOWARD } from './copies';
import { faceHolds, findFace, makeFaceRef, type PartTopo } from './partRefs';
import { holePlane, sourcesOf, type SourceSurface } from './partSources';
import { dist2, dot, scale3, sub3, toPlane, toWorld, unit3 } from './sketchGeom';
import { sketchesBox } from './sketchShow';
import { copiedIds, findSketch, teenItems, usesSketch } from './teenTree';
import { textPlane, wordCorners, wordFrame } from './teenText';
import type { FeatureTree } from './featureTree';
import {
  MAX_COPIES,
  type AxisRef,
  type FaceRef,
  type HoleItem,
  type MirrorItem,
  type P2,
  type SketchPlane,
  type TextItem,
  type Toward,
  type V3,
} from './teenTypes';

export const CURVED_HOLE_NOTE = 'That face is curved. A hole needs a flat face. Tap a flat one.';
export const CURVED_TEXT_NOTE = 'That face is curved. Text needs a flat face. Tap a flat one.';
export const CURVED_MIRROR_NOTE = 'That face is curved. Tap a flat face to mirror across.';
export const NOT_ROUND_NOTE =
  "That isn't a plain round side. Tap the side of a round hole or post, or type the middle.";
export const OTHER_FACE_NOTE =
  'These holes go into another face. Press OK, then use a new Hole for this one.';
const MANY_HOLES_NOTE = `That's the most one step can hold (${MAX_COPIES}). Use another Hole for the rest.`;

const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits + 0;

export interface FaceNow {
  face: number;
  plane: SketchPlane;
}

/** The face its holes go into, as the part is now. Null: none tapped yet, or it is gone. */
export function holeFace(
  f: Pick<HoleItem, 'face'>,
  topo: PartTopo,
  src: SourceSurface[],
): FaceNow | null {
  const found = f.face ? findFace(f.face, topo, src) : null;
  const face = found?.ok ? found.at[0]! : -1;
  const surf = topo.faces[face]?.surf;
  const plane = surf?.t === 'plane' ? holePlane(surf) : null;
  return plane && { face, plane };
}

export type HoleTap = { ok: true; draft: HoleItem; spot: string } | { ok: false; note: string };

/** Half the width at the face. */
export const holeRadius = (f: HoleItem): number => Math.max(f.d, f.top?.d ?? 0) / 2;

/**
 * Tap face `face` at point `p` (mm). On a hole: pick it. Elsewhere on the same face: one more
 * hole. On another flat face: a single hole moves there. `step`: places snap to this (mm).
 */
export function tapHole(
  f: HoleItem,
  face: number,
  p: V3,
  topo: PartTopo,
  src: SourceSurface[],
  step: number,
): HoleTap {
  const surf = topo.faces[face]?.surf;
  const ref = makeFaceRef(topo, face, src);
  const plane = surf?.t === 'plane' ? holePlane(surf) : null;
  if (!ref || !plane) return { ok: false, note: CURVED_HOLE_NOTE };
  const at = toPlane(plane, p);
  const now = holeFace(f, topo, src);
  const same = now?.face === face;
  const hit = same
    ? f.at
        .map((s) => ({ id: s.id, d: dist2([s.x, s.y], at) }))
        .filter((s) => s.d <= holeRadius(f))
        .sort((a, b) => a.d - b.d)[0]
    : undefined;
  if (hit) return { ok: true, draft: f, spot: hit.id };
  // Its face was gone: this is the new one. The holes keep their distances.
  if (f.face && !now && f.at.length > 0)
    return { ok: true, draft: { ...f, face: ref }, spot: f.at[0]!.id };
  if (!same && f.at.length > 1) return { ok: false, note: OTHER_FACE_NOTE };
  if (f.at.length >= MAX_COPIES) return { ok: false, note: MANY_HOLES_NOTE };

  const snapped = at.map((v) => Math.round(v / step) * step + 0) as P2;
  // A face smaller than the grid: exactly where it was tapped.
  const onFace = surf?.t === 'plane' && faceHolds(topo, face, toWorld(plane, snapped), surf.n);
  const [x, y] = onFace ? snapped : at;
  const id = `${Math.max(0, ...f.at.map((s) => Number(s.id) || 0)) + 1}`;
  const spot = { id, x: round(x, 4), y: round(y, 4) };
  return {
    ok: true,
    draft: { ...f, face: ref, at: same ? [...f.at, spot] : [spot] },
    spot: id,
  };
}

/** Tap face `face` at point `p`: the word goes there (its middle, snapped to `step`). */
export function tapText(
  f: TextItem,
  face: number,
  p: V3,
  topo: PartTopo,
  src: SourceSurface[],
  step: number,
): { ok: true; draft: TextItem } | { ok: false; note: string } {
  const surf = topo.faces[face]?.surf;
  const ref = makeFaceRef(topo, face, src);
  const plane = surf?.t === 'plane' ? holePlane(surf) : null;
  if (!ref || !plane) return { ok: false, note: CURVED_TEXT_NOTE };
  return { ok: true, draft: { ...f, on: { face: ref }, ...textAt(toPlane(plane, p), step) } };
}

/** A place on a plane, snapped, for the middle of a word. */
export const textAt = (p: P2, step: number): { x: number; y: number } => ({
  x: round(Math.round(p[0] / step) * step, 4),
  y: round(Math.round(p[1] / step) * step, 4),
});

/** The axis of a round side, as something to turn around. Null when the face isn't round. */
export function axisOfFace(topo: PartTopo, face: number, src: SourceSurface[]): AxisRef | null {
  const surf = topo.faces[face]?.surf;
  if (surf?.t !== 'tube') return null;
  const dir = unit3(surf.x)!;
  // Always turning the same way, whichever way the kernel's axis happens to point.
  const main = [2, 0, 1].find((i) => Math.abs(dir[i]!) > 1e-6)!;
  const x = scale3(dir, dir[main]! < 0 ? -1 : 1);
  const o = sub3(surf.c, scale3(x, dot(surf.c, x))); // its point nearest the origin
  const s = sourcesOf(surf, src);
  return {
    o: o.map((v) => round(v, 4)) as V3,
    x: x.map((v) => round(v, 9)) as V3,
    ...(s.length > 0 ? { s } : {}),
  };
}

export function mirrorAcross(
  f: MirrorItem,
  face: number,
  topo: PartTopo,
  src: SourceSurface[],
): { ok: true; draft: MirrorItem } | { ok: false; note: string } {
  const ref: FaceRef | null = makeFaceRef(topo, face, src);
  if (!ref) return { ok: false, note: CURVED_MIRROR_NOTE };
  return { ok: true, draft: { ...f, plane: { face: ref } } };
}

/** A first guess for the space between copies: one and a half times as wide as what is copied. */
export function startGap(tree: FeatureTree, of: string[], to: Toward, step: number): number {
  const along = TOWARD[to];
  let wide = 0;
  for (const id of copiedIds(teenItems(tree), of)) {
    const x = teenItems(tree).find((y) => y.id === id);
    if (x?.kind === 'text') {
      const pl = textPlane(x, []);
      const at = pl ? wordCorners(x, wordFrame(x, pl)).map((p) => dot(p, along)) : [];
      if (pl) wide = Math.max(wide, Math.max(...at) - Math.min(...at));
    }
    if (x?.kind === 'hole') wide = Math.max(wide, 2 * holeRadius(x));
    const sk = x && usesSketch(x) ? findSketch(tree, x.sketch) : null;
    const box = sk && sketchesBox([sk]);
    if (box) wide = Math.max(wide, Math.abs(dot(sub3(box.max, box.min), along)));
  }
  return round(Math.max(step, Math.ceil((wide * 1.5) / step) * step), 4);
}
