// The feature tree: one plain list of shapes that both kid mode and teen mode
// read and write. It is plain data (no classes, no functions) so it can be saved
// as JSON, sent to the engine worker, and loaded back exactly the same.
//
// All lengths are millimeters. `position` is the center of the shape's bottom,
// so a shape at z = 0 sits on the floor. Z points up.

import type { Rot } from './rotationBasics';
import type { TeenItem } from './teenTypes';

export type Vec3 = { x: number; y: number; z: number };

/** A solid adds material. A hole cuts it away. */
export type SolidOrHole = 'solid' | 'hole';

interface FeatureBase {
  id: string;
  name?: string;
  /** A color id from colors.ts. Missing or unknown = the default color. */
  color?: string;
  mode: SolidOrHole;
  position: Vec3;
  /**
   * How the shape is turned, in degrees (rotation.ts). Missing = not turned. When turned,
   * `position.z` is still where its lowest point is (geometry.ts `shapeFrame`).
   */
  rot?: Rot;
}

export interface BoxFeature extends FeatureBase {
  kind: 'box';
  size: Vec3;
}

export interface CylinderFeature extends FeatureBase {
  kind: 'cylinder';
  diameter: number;
  height: number;
}

export interface SphereFeature extends FeatureBase {
  kind: 'sphere';
  diameter: number;
}

export interface ConeFeature extends FeatureBase {
  kind: 'cone';
  bottomDiameter: number;
  topDiameter: number; // 0 = comes to a point
  height: number;
}

/** A point on the floor, in mm. For a drawn shape it is relative to the shape's `position`. */
export type Pt = [number, number];

/** One side of a drawn outline. It runs from the previous point to `to`. */
export type Seg =
  | { t: 'line'; to: Pt }
  /** An arc that passes through `via` on its way to `to` (the dot a child drags to bend it). */
  | { t: 'curve'; to: Pt; via: Pt };

/** A flat outline: a path that comes back to where it started, or a circle around (0, 0). */
export type OutlineShape =
  { type: 'path'; start: Pt; segs: Seg[] } | { type: 'circle'; radius: number };

/** 3D letters. `position` is the middle of the word's width and of the capital letters' height. */
export interface TextFeature extends FeatureBase {
  kind: 'text';
  text: string;
  /** Height of a capital letter (mm). */
  size: number;
  /** How far the letters stand up (mm). */
  thickness: number;
}

/** A drawn flat outline pulled up to `height`. `position` is the middle of its bottom. */
export interface OutlineFeature extends FeatureBase {
  kind: 'outline';
  shape: OutlineShape;
  height: number;
}

export type Feature =
  BoxFeature | CylinderFeature | SphereFeature | ConeFeature | TextFeature | OutlineFeature;
export type FeatureKind = Feature['kind'];
export const FEATURE_KINDS: readonly FeatureKind[] = [
  'box',
  'cylinder',
  'sphere',
  'cone',
  'text',
  'outline',
];

/** A drawing that is not finished yet (an open path). Saved with the build so nothing is lost. */
export interface Draft {
  start: Pt;
  segs: Seg[];
}

export const TREE_VERSION = 1;

export interface FeatureTree {
  version: typeof TREE_VERSION;
  features: Feature[];
  /** The drawing in progress, if any. The engine ignores it. */
  draft?: Draft;
  /**
   * Teen mode's sketches and features, applied in order (teenTypes.ts). Missing = none.
   * Combining: the kid solids are joined first, then these are applied in order, then the
   * kid holes cut everything (so a kid-only tree builds exactly as before).
   */
  teen?: TeenItem[];
  /** The rollback bar: how many of `teen` are built. Missing = all of them. */
  rollback?: number;
  /**
   * Teen mode's "Turn part": how the whole finished part sits on the print bed (degrees,
   * rotation.ts). Used by the print check and the files, and shown in the teen Check tab.
   * Missing = as built.
   */
  turn?: Rot;
}

export function emptyTree(): FeatureTree {
  return { version: TREE_VERSION, features: [] };
}

let counter = 0;
/** A short id that is unique on this device. No network, no crypto needed. */
export function newId(): string {
  counter = (counter + 1) % 1_000_000;
  return `f${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

const ORIGIN: Vec3 = { x: 0, y: 0, z: 0 };

type Options<F extends Feature> = Partial<Omit<F, 'kind'>>;

function base(opts: Partial<FeatureBase>): FeatureBase {
  return {
    id: opts.id ?? newId(),
    ...(opts.name === undefined ? {} : { name: opts.name }),
    ...(opts.color === undefined ? {} : { color: opts.color }),
    mode: opts.mode ?? 'solid',
    position: { ...(opts.position ?? ORIGIN) },
    ...(opts.rot === undefined ? {} : { rot: { ...opts.rot } }),
  };
}

// Defaults are friendly round inch sizes: 1 in = 25.4 mm.
export function box(opts: Options<BoxFeature> = {}): BoxFeature {
  return { ...base(opts), kind: 'box', size: { ...(opts.size ?? { x: 25.4, y: 25.4, z: 25.4 }) } };
}

export function cylinder(opts: Options<CylinderFeature> = {}): CylinderFeature {
  return {
    ...base(opts),
    kind: 'cylinder',
    diameter: opts.diameter ?? 25.4,
    height: opts.height ?? 25.4,
  };
}

export function sphere(opts: Options<SphereFeature> = {}): SphereFeature {
  return { ...base(opts), kind: 'sphere', diameter: opts.diameter ?? 25.4 };
}

export function cone(opts: Options<ConeFeature> = {}): ConeFeature {
  return {
    ...base(opts),
    kind: 'cone',
    bottomDiameter: opts.bottomDiameter ?? 25.4,
    topDiameter: opts.topDiameter ?? 0,
    height: opts.height ?? 25.4,
  };
}

export const DEFAULT_TEXT = 'Hi';

export function text(opts: Options<TextFeature> = {}): TextFeature {
  return {
    ...base(opts),
    kind: 'text',
    text: opts.text ?? DEFAULT_TEXT,
    size: opts.size ?? 25.4,
    thickness: opts.thickness ?? 6.35,
  };
}

export function outline(opts: Options<OutlineFeature> = {}): OutlineFeature {
  return {
    ...base(opts),
    kind: 'outline',
    shape: structuredClone(opts.shape ?? { type: 'circle', radius: 12.7 }),
    height: opts.height ?? 12.7,
  };
}
