// Teen mode's part of the feature tree: sketches, the features made from them (extrude, cut,
// revolve), the features that change the part's own edges and faces (fillet, chamfer, shell),
// holes, 3D text, and the features that copy others (patterns, mirror; Milestone 9), kept in
// order in `tree.teen`. Plain JSON, all lengths in mm, Z up, like the rest of the tree. Kid shapes stay in `tree.features`, untouched.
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

/**
 * A rule for one line or two. M8: 'h' / 'v' = a line is kept flat / upright. M11: 'par', 'perp'
 * and 'eq' = line `f` is parallel to, square to, or as long as line `e`; 'ang' = the angle `v`
 * (degrees, between 0 and 180) of line `e` from flat, or between `e` and `f`; `r`: the last
 * line is read from its end to its start for that angle. Unknown kinds are kept but ignored.
 */
export interface SkConstraint {
  id: string;
  t: string;
  e?: string;
  f?: string;
  v?: number;
  r?: boolean;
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

interface FeatureBase extends ItemBase {
  /** Switched off: skipped when the part is built. */
  suppressed?: boolean;
}

interface FeatureItemBase extends FeatureBase {
  /** The sketch it is made from (must come before it in the list). */
  sketch: string;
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

// --- Features on the part's own edges and faces (Milestone 9) -----------------------------
//
// What was picked is remembered by geometry, never by the kernel's own edge and face numbers
// (those change with every rebuild). partRefs.ts finds the picked things again.

/**
 * Which drawn thing made a surface of the part: item `i`, and the piece of it `p` ('end' or
 * 'start' cap, or the id of the sketch line, circle or arc its side came from). `o`: the
 * surface faces the same way as that piece's own direction, or the opposite way.
 */
export interface SurfaceSource {
  i: string;
  p: string;
  o: 1 | -1;
}

/** One of the two surfaces that meet in a picked edge: which way it faces there (out of the
 * material), and what made it when that is known. */
export interface EdgeSide {
  n: V3;
  s?: SurfaceSource[];
}

/** A picked edge: where it was (start, middle, end) and which two surfaces met in it. */
export interface EdgeRef {
  k: 'line' | 'circle' | 'curve';
  a: V3;
  m: V3;
  b: V3;
  /** A circle's (or arc's) axis direction. */
  x?: V3;
  f: [EdgeSide, EdgeSide];
  /** It was the only edge between those two surfaces. */
  one?: true;
}

/** A picked flat face: a point well inside it, which way it faces, and what made it. */
export interface FaceRef {
  p: V3;
  n: V3;
  s?: SurfaceSource[];
  /** It was the only face on its plane facing that way. */
  one?: true;
}

/** Round edges off. */
export interface FilletItem extends FeatureBase {
  kind: 'fillet';
  edges: EdgeRef[];
  r: number;
}

/** Cut edges at a slant (the same distance on both sides). */
export interface ChamferItem extends FeatureBase {
  kind: 'chamfer';
  edges: EdgeRef[];
  d: number;
}

/** Hollow the part out, leaving walls `t` thick; the picked faces are open. */
export interface ShellItem extends FeatureBase {
  kind: 'shell';
  faces: FaceRef[];
  t: number;
}

// --- Holes and copies (Milestone 9b) ------------------------------------------------------

/** One hole of a Hole step: where its middle is on the face, measured from the part's origin
 * dropped onto it (the same across and up as a sketch on that face). The id never changes. */
export interface HoleSpot {
  id: string;
  x: number;
  y: number;
}

/** A wider top for a screw head: a round pocket (`h` deep), or a 90° slope. `d` = its width. */
export type HoleTop = { t: 'bore'; d: number; h: number } | { t: 'sink'; d: number };

/** Round holes, straight into a flat face. */
export interface HoleItem extends FeatureBase {
  kind: 'hole';
  /** Missing until a face is tapped. */
  face?: FaceRef;
  at: HoleSpot[];
  /** How wide (the diameter). */
  d: number;
  depth: number;
  /** All the way through everything under the face. */
  through: boolean;
  top?: HoleTop;
}

// --- 3D text (Milestone 9c) -----------------------------------------------------------------

export type QuarterTurn = 0 | 90 | 180 | 270;

/** A word in 3D letters, standing out of a flat face (or a plane), or cut into it. */
export interface TextItem extends FeatureBase {
  kind: 'text';
  text: string;
  /** How tall the capital letters are. */
  size: number;
  /** How far the letters stand out, or how deep they are cut. */
  depth: number;
  cut?: boolean;
  /** Missing until a face is tapped or a plane is picked. */
  on?: { base: BasePlane } | { face: FaceRef };
  /** The middle of the word, measured on the face like a hole's middle. */
  x: number;
  y: number;
  /** Turned on the face, counter-clockwise. */
  turn?: QuarterTurn;
}

interface CopyBase extends FeatureBase {
  /** The features it copies (each comes before it in the list). */
  of: string[];
}

export type Toward = 'right' | 'left' | 'back' | 'front' | 'up' | 'down';

/** `n` counts the one that is there already; `gap` is from each one to the next. */
export interface RowStep {
  to: Toward;
  n: number;
  gap: number;
}

/** Copies in a line, or in a grid when there is a second direction. */
export interface PatternItem extends CopyBase {
  kind: 'pattern';
  a: RowStep;
  b?: RowStep;
}

/** A line to turn around: through `o` along `x`. `s`: what made the round side it was picked
 * from; the axis then follows that side. */
export interface AxisRef {
  o: V3;
  x: V3;
  s?: SurfaceSource[];
}

/** Copies around an axis. `n` counts the one that is there already. 360° = all the way round,
 * evenly spaced; less = from the first to the last. */
export interface CircularItem extends CopyBase {
  kind: 'circular';
  axis: AxisRef;
  n: number;
  angle: number;
}

/** A mirrored copy on the other side of a plane or flat face. */
export interface MirrorItem extends CopyBase {
  kind: 'mirror';
  plane: { base: BasePlane } | { face: FaceRef };
  /** Mirror the whole part as it is at this step (then `of` isn't used). */
  whole?: boolean;
}

/** Features made from a sketch. */
export type SketchFeature = ExtrudeItem | CutItem | RevolveItem;
/** Features that change the part as it is at that step (no sketch of their own). */
export type EditFeature = FilletItem | ChamferItem | ShellItem;
/** Features that repeat earlier features. */
export type CopyFeature = PatternItem | CircularItem | MirrorItem;
export type TeenFeature = SketchFeature | EditFeature | HoleItem | TextItem | CopyFeature;
export type TeenItem = SketchItem | TeenFeature;
export type TeenKind = TeenItem['kind'];
export const TEEN_KINDS: readonly TeenKind[] = [
  'sketch',
  'extrude',
  'cut',
  'revolve',
  'fillet',
  'chamfer',
  'shell',
  'hole',
  'text',
  'pattern',
  'circular',
  'mirror',
];
export const AXIS_X = 'X';
export const AXIS_Y = 'Y';

/** Limits that keep a sketch quick to check and small to save. */
export const MAX_SKETCH_POINTS = 300;
export const MAX_SKETCH_ENTITIES = 300;
export const MAX_SKETCH_DIMS = 300;
export const MAX_TEEN_ITEMS = 120;
/** Picked edges (or faces) in one feature. */
export const MAX_PICKS = 100;
/** Copies one pattern or mirror may make, and holes in one Hole step (keeps rebuilds quick). */
export const MAX_COPIES = 100;
