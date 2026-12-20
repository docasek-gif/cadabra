// Teen mode's part of the feature tree: sketches and the features made from them
// (extrude, cut, revolve), kept in order in `tree.teen`. Plain JSON, all lengths in mm,
// Z up, like the rest of the tree. Kid shapes stay in `tree.features`, untouched.
//
// Sketch data is made so that a constraint solver (Milestone 11) can be added without
// breaking files: points have ids and entities refer to them (shared point = joined
// ends), constraints are a list of small records (`cons`; M8 only writes horizontal and
// vertical), and dimensions are their own list (`dims`). The point positions are always
// stored already solved, so a reader that doesn't understand a constraint still gets the
// right drawing.

export type V3 = [number, number, number];
export type P2 = [number, number];

/** A flat plane in the world: origin, normal (unit), and the sketch's x direction (unit). */
export interface SketchPlane {
  o: V3;
  n: V3;
  x: V3;
}

export type BasePlane = 'top' | 'front' | 'right';
export type FaceSide = 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right' | 'slanted';

/**
 * What the sketch was placed on, for showing only ("Sketching on the Top plane").
 * The geometry is always `plane`: a face's plane is captured when it is picked, so a later
 * edit that changes or removes that face can never leave the sketch without a plane.
 */
export type PlaneRef = { base: BasePlane } | { face: FaceSide };

/** The sketch origin: a fixed point every sketch has, at (0, 0). Entities may use it. */
export const ORIGIN_ID = 'O';

export interface SkPoint {
  id: string;
  x: number;
  y: number;
}

export type SkLine = { id: string; t: 'line'; a: string; b: string };
/** An arc from point a to point b with radius r, turning counter-clockwise or not, and
 * `big` when it sweeps more than half a turn. */
export type SkArc = {
  id: string;
  t: 'arc';
  a: string;
  b: string;
  r: number;
  ccw: boolean;
  big: boolean;
};
export type SkCircle = { id: string; t: 'circle'; c: string; r: number };
export type SkEntity = SkLine | SkArc | SkCircle;

/** M8 writes horizontal ('h') and vertical ('v') lines. Unknown kinds are kept but ignored. */
export interface SkConstraint {
  id: string;
  t: string;
  e?: string;
}

/** A size the teen typed. 'len' = a line's length, 'r' = radius (a circle shows its diameter),
 * 'dx' / 'dy' = the across / up-down distance between two points (or a point and the origin). */
export type SkDim =
  | { id: string; t: 'len'; e: string; v: number }
  | { id: string; t: 'r'; e: string; v: number }
  | { id: string; t: 'dx'; a: string; b: string; v: number }
  | { id: string; t: 'dy'; a: string; b: string; v: number };

interface ItemBase {
  id: string;
  /** "Sketch 1", "Extrude 2"... given when it is made; the teen can rename it. */
  name: string;
}

export interface SketchItem extends ItemBase {
  kind: 'sketch';
  plane: SketchPlane;
  on: PlaneRef;
  points: SkPoint[];
  entities: SkEntity[];
  cons: SkConstraint[];
  dims: SkDim[];
}

interface FeatureItemBase extends ItemBase {
  /** The sketch it is made from (must come before it in the list). */
  sketch: string;
  /** Switched off: skipped when the part is built. */
  suppressed?: boolean;
}

/** Pull a sketch into 3D (adds material). */
export interface ExtrudeItem extends FeatureItemBase {
  kind: 'extrude';
  depth: number;
  /** Half on each side of the sketch. */
  both?: boolean;
  /** The other way (against the sketch plane's normal). */
  flip?: boolean;
}

/** Remove material with a sketch: to a depth, or through everything. */
export interface CutItem extends FeatureItemBase {
  kind: 'cut';
  depth: number;
  /** Through all, both ways. */
  through: boolean;
  /** Cut away from the part instead of into it (out of the sketch plane's normal side). */
  flip?: boolean;
}

/** Spin a sketch around a line. `axis` = a line's id in the sketch, or 'X' / 'Y' (the sketch's own axes). */
export interface RevolveItem extends FeatureItemBase {
  kind: 'revolve';
  axis: string;
  /** Degrees, 1–360. */
  angle: number;
}

export type TeenFeature = ExtrudeItem | CutItem | RevolveItem;
export type TeenItem = SketchItem | TeenFeature;
export type TeenKind = TeenItem['kind'];
export const TEEN_KINDS: readonly TeenKind[] = ['sketch', 'extrude', 'cut', 'revolve'];
export const AXIS_X = 'X';
export const AXIS_Y = 'Y';

/** Limits that keep a sketch quick to check and small to save. */
export const MAX_SKETCH_POINTS = 300;
export const MAX_SKETCH_ENTITIES = 300;
export const MAX_SKETCH_DIMS = 300;
export const MAX_TEEN_ITEMS = 120;
