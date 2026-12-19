// What the workspace buttons do to the feature tree. Every function takes a tree and
// returns a new one (nothing is changed in place), so each can be tested on its own
// and passed to ProjectEditor.change().
import {
  box,
  cone,
  cylinder,
  newId,
  sphere,
  type Feature,
  type FeatureKind,
  type FeatureTree,
  type SolidOrHole,
  type Vec3,
} from '../model/featureTree';
import { findFreeSpot, snapLength } from '../model/geometry';
import { MM_PER_INCH } from '../model/units';
import { MAX_SHAPE_NAME } from '../model/repair';
import type { Unit } from '../state/settings';

export interface TrayItem {
  kind: FeatureKind;
  label: string;
  color: string; // a palette id
}

/** The shapes in the tray, in the order shown. */
export const TRAY: readonly TrayItem[] = [
  { kind: 'box', label: 'Box', color: 'orange' },
  { kind: 'cylinder', label: 'Tube', color: 'green' },
  { kind: 'sphere', label: 'Ball', color: 'blue' },
  { kind: 'cone', label: 'Cone', color: 'yellow' },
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

function freshShape(kind: FeatureKind, name: string, color: string, position: Vec3): Feature {
  switch (kind) {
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

/** Put a new 1 in shape on a free spot of the floor. */
export function addShape(
  tree: FeatureTree,
  kind: FeatureKind,
  unit: Unit,
): { tree: FeatureTree; id: string } {
  const item = TRAY.find((t) => t.kind === kind)!;
  const position = findFreeSpot(tree, IN, unit);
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
): { tree: FeatureTree; id: string } | null {
  const f = tree.features.find((x) => x.id === id);
  if (!f) return null;
  const spot = findFreeSpot(tree, widest(f), unit);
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
  switch (f.kind) {
    case 'box':
      return Math.max(f.size.x, f.size.y);
    case 'cylinder':
    case 'sphere':
      return f.diameter;
    case 'cone':
      return Math.max(f.bottomDiameter, f.topDiameter);
  }
}

/** The shape's display name (old files may have none). */
export function shapeName(f: Feature): string {
  if (f.name) return f.name;
  return TRAY.find((t) => t.kind === f.kind)?.label ?? 'Shape';
}
