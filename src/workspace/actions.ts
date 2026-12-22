// What the workspace buttons do to the feature tree. Every function takes a tree and
// returns a new one (nothing is changed in place), so each can be tested on its own
// and passed to ProjectEditor.change().
import {
  box,
  cone,
  cylinder,
  newId,
  sphere,
  text,
  type Feature,
  type FeatureTree,
  type SolidOrHole,
  type Vec3,
} from '../model/featureTree';
import { featureBounds, findFreeSpot, snapLength, type Box3 } from '../model/geometry';
import { MM_PER_INCH } from '../model/units';
import { MAX_SHAPE_NAME } from '../model/repair';
import { layDown, rotOf, stepRot, straighten, upAfter, type RotAxis } from '../model/rotation';
import type { Unit } from '../state/settings';

/** Kinds the tray's plain "tap to add" buttons make (drawn shapes come from drawing mode). */
export type TrayKind = 'box' | 'cylinder' | 'sphere' | 'cone' | 'text';

export interface TrayItem {
  kind: TrayKind;
  label: string;
  color: string; // a palette id
}

/** The shapes in the tray, in the order shown. */
export const TRAY: readonly TrayItem[] = [
  { kind: 'box', label: 'Box', color: 'orange' },
  { kind: 'cylinder', label: 'Tube', color: 'green' },
  { kind: 'sphere', label: 'Ball', color: 'blue' },
  { kind: 'cone', label: 'Cone', color: 'yellow' },
  { kind: 'text', label: 'Letters', color: 'pink' },
];

/** A name not used yet: "Tube", then "Tube 2", "Tube 3"... */
export function uniqueName(tree: FeatureTree, base: string): string {
  const stem = base.replace(/ \d+$/, '').slice(0, MAX_SHAPE_NAME - 4);
  const taken = new Set(tree.features.map((f) => f.name));
  if (!taken.has(stem)) return stem;
  for (let n = 2; ; n++) {
    const name = `${stem} ${n}`;
    if (!taken.has(name)) return name;
  }
}

const IN = MM_PER_INCH;

function freshShape(kind: TrayKind, name: string, color: string, position: Vec3): Feature {
  switch (kind) {
    case 'text':
      return text({ name, color, position });
    case 'box':
      return box({ name, color, position });
    case 'cylinder':
      return cylinder({ name, color, position });
    case 'sphere':
      return sphere({ name, color, position });
    case 'cone':
      return cone({ name, color, position });
  }
}

/** Put a new 1 in shape on a free spot of the floor (`avoid`: the locked block's box). */
export function addShape(
  tree: FeatureTree,
  kind: TrayKind,
  unit: Unit,
  avoid?: Box3 | null,
): { tree: FeatureTree; id: string } {
  const item = TRAY.find((t) => t.kind === kind)!;
  const probe = freshShape(kind, item.label, item.color, { x: 0, y: 0, z: 0 });
  const position = findFreeSpot(tree, kind === 'text' ? widest(probe) : IN, unit, avoid);
  const f = freshShape(kind, uniqueName(tree, item.label), item.color, position);
  return { tree: { ...tree, features: [...tree.features, f] }, id: f.id };
}

export function replaceFeature(tree: FeatureTree, f: Feature): FeatureTree {
  return { ...tree, features: tree.features.map((x) => (x.id === f.id ? f : x)) };
}

export function setMode(tree: FeatureTree, id: string, mode: SolidOrHole): FeatureTree {
  const f = tree.features.find((x) => x.id === id);
  return f && f.mode !== mode ? replaceFeature(tree, { ...f, mode }) : tree;
}

export function setColor(tree: FeatureTree, id: string, color: string): FeatureTree {
  const f = tree.features.find((x) => x.id === id);
  return f ? replaceFeature(tree, { ...f, color }) : tree;
}

/** A copy next to the original: same size, color and height, on a free spot. */
export function copyShape(
  tree: FeatureTree,
  id: string,
  unit: Unit,
  avoid?: Box3 | null,
): { tree: FeatureTree; id: string } | null {
  const f = tree.features.find((x) => x.id === id);
  if (!f) return null;
  const spot = findFreeSpot(tree, widest(f), unit, avoid);
  const copy: Feature = {
    ...structuredClone(f),
    id: newId(),
    name: uniqueName(tree, f.name ?? 'Shape'),
    position: { x: spot.x, y: spot.y, z: f.position.z },
  };
  return { tree: { ...tree, features: [...tree.features, copy] }, id: copy.id };
}

export function removeShape(tree: FeatureTree, id: string): FeatureTree {
  return { ...tree, features: tree.features.filter((f) => f.id !== id) };
}

/** Move a shape sideways to (x, y), snapped to the grid and kept within reach. */
export function moveShape(
  tree: FeatureTree,
  id: string,
  x: number,
  y: number,
  unit: Unit,
): FeatureTree {
  const f = tree.features.find((s) => s.id === id);
  if (!f) return tree;
  const lim = 2000;
  const cl = (v: number) => Math.max(-lim, Math.min(lim, snapLength(v, unit)));
  return replaceFeature(tree, { ...f, position: { ...f.position, x: cl(x), y: cl(y) } });
}

function widest(f: Feature): number {
  const b = featureBounds(f);
  return Math.max(b.max.x - b.min.x, b.max.y - b.min.y);
}

// --- Turning (Polish 1b) -------------------------------------------------------------
// Each is one change (one undo step). The shape keeps its place on the floor: geometry.ts
// keeps its lowest point at its "Up" height.

/** One tap of − or + on a Turn row (15°). */
export function turnShape(tree: FeatureTree, id: string, axis: RotAxis, dir: 1 | -1): FeatureTree {
  const f = tree.features.find((x) => x.id === id);
  return f ? replaceFeature(tree, stepRot(f, axis, dir)) : tree;
}

/** "Lay it down": the next quarter turn forward. */
export function layShapeDown(tree: FeatureTree, id: string): FeatureTree {
  const f = tree.features.find((x) => x.id === id);
  return f ? replaceFeature(tree, layDown(f)) : tree;
}

/** Back to not turned. */
export function straightenShape(tree: FeatureTree, id: string): FeatureTree {
  const f = tree.features.find((x) => x.id === id);
  return f && f.rot ? replaceFeature(tree, straighten(f)) : tree;
}

/** What "Lay it down" will do next, in words: lay the shape down, or stand it up. */
export function layDownLabel(f: Feature): 'Lay it down' | 'Stand it up' {
  const next = rotOf(layDown(f)) ?? { x: 0, y: 0, z: 0 };
  const up = upAfter(next);
  // Letters lie flat when they are made, so for them "down" is facing up.
  const lying = f.kind === 'text' ? Math.abs(up.z) > 0.5 : Math.abs(up.z) < 0.5;
  return lying ? 'Lay it down' : 'Stand it up';
}

/** The shape's display name (old files may have none). */
export function shapeName(f: Feature): string {
  if (f.kind === 'text') return f.text; // letters are named by their word
  if (f.name) return f.name;
  if (f.kind === 'outline') return 'Drawing';
  return TRAY.find((t) => t.kind === f.kind)?.label ?? 'Shape';
}

/** Change the word of a letters shape (already cleaned). Same shape, new word. */
export function setText(tree: FeatureTree, id: string, word: string): FeatureTree {
  const f = tree.features.find((x) => x.id === id);
  return f && f.kind === 'text' && f.text !== word
    ? replaceFeature(tree, { ...f, text: word })
    : tree;
}
