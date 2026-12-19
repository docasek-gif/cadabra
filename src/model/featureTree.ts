// The feature tree: one plain list of shapes that both kid mode and teen mode
// read and write. It is plain data (no classes, no functions) so it can be saved
// as JSON, sent to the engine worker, and loaded back exactly the same.
//
// All lengths are millimeters. `position` is the center of the shape's bottom,
// so a shape at z = 0 sits on the floor. Z points up.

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

export type Feature = BoxFeature | CylinderFeature | SphereFeature | ConeFeature;
export type FeatureKind = Feature['kind'];
export const FEATURE_KINDS: readonly FeatureKind[] = ['box', 'cylinder', 'sphere', 'cone'];

export const TREE_VERSION = 1;

export interface FeatureTree {
  version: typeof TREE_VERSION;
  features: Feature[];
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
