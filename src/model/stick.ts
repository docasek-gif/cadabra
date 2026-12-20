// "Stick to a face" (Polish 1d): the selected shape goes onto the face of another shape that
// the child tapped, turned so its bottom lies against that face (on a tube, cone or ball: the
// curved side at the tapped spot). Plain maths, no Three.js and no kernel. It only writes the
// shape's ordinary `position` and `rot` (15° steps, Polish 1b), so nothing new is stored.
//
// How a stick is worked out:
//  1. Which face was tapped: the point and normal come from the shown model's mesh; the solid
//     shape there is found like the colors do (`solidAt`), and the face is read exactly from
//     that shape's own size (top/side/bottom, the round side of a tube or cone, a ball), with
//     the spot snapped to the grid (¼ in or 1 mm; round sides: every 15° around).
//  2. The turn: the 15° turn whose "up" is closest to the face's normal (a hole: pointing into
//     the face). Among equally good turns, letters read upright, then the one closest to how
//     the shape is turned now.
//  3. Contact: a solid must touch or overlap the face, never leave a gap (it would print as a
//     separate piece). On a flat face that matches exactly it sits flush; otherwise it sinks in
//     just enough that every piece (every letter of a word) reaches the face, plus 0.5 mm.
//     A hole starts 0.5 mm outside the face and goes in by its height (a ball hole: a dent).
import type { Feature, FeatureTree, Vec3 } from './featureTree';
import {
  containsTest,
  featureHeight,
  positionForFrame,
  shapeFrame,
  solidAt,
  stepMm,
} from './geometry';
import { pointInOutline, outlineBox } from './outline';
import {
  cosSinDeg,
  mulVec,
  rotMatrix,
  rotOf,
  transpose,
  withRot,
  type Mat3,
  type Rot,
} from './rotation';
import { letterBoxes, textInkBox } from './text';
import type { Unit } from '../state/settings';

/** How far a solid sinks into a face beyond touching it (and a hole starts outside it). */
export const STICK_MARGIN_MM = 0.5;
/** How close (mm) a tapped point must be to a shape's surface to count as on it. */
const ON_SURFACE_MM = 0.3;

export type StickProblem = 'only-one' | 'self' | 'no-target' | 'no-fit';

/** Kind notes shown under the view. */
export const STICK_NOTES: Record<StickProblem, string> = {
  'only-one': 'Add another shape first. Then you can stick this one to it.',
  self: "That's the shape you're moving. Tap a different shape.",
  'no-target': 'Tap a solid shape to stick it to.',
  'no-fit': "It doesn't fit there. Try a flatter spot, or make it smaller.",
};

/** A point of the shown model that the child tapped, with the way the surface faces there. */
export interface StickHit {
  point: Vec3;
  normal: Vec3;
}

export type StickResult =
  { ok: true; tree: FeatureTree; targetId: string } | { ok: false; problem: StickProblem };

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const add = (a: Vec3, b: Vec3, s = 1): Vec3 => ({
  x: a.x + b.x * s,
  y: a.y + b.y * s,
  z: a.z + b.z * s,
});
const unit3 = (v: Vec3): Vec3 => {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};

/** Is there another solid shape to stick this one to? */
export function canStick(tree: FeatureTree, id: string): boolean {
  return tree.features.some((f) => f.id !== id && f.mode === 'solid');
}

/** Is the point on the surface of this shape (not deep inside, not outside)? */
function onSurface(f: Feature, p: Vec3): boolean {
  return containsTest(f, 0.1)(p) && !containsTest(f, -0.1)(p);
}

/**
 * Which of the tapped points (nearest first, every surface the line from the eye passes) to
 * stick to: the first that is not on the moving shape itself and lies on a solid shape.
 * 'self' if the only shape there is the moving one; null if nothing was tapped at all.
 */
export function chooseStickHit(
  tree: FeatureTree,
  movingId: string,
  hits: StickHit[],
): { hit: StickHit; target: Feature } | 'self' | 'no-target' | null {
  if (hits.length === 0) return null;
  const moving = tree.features.find((f) => f.id === movingId);
  const others: FeatureTree = { ...tree, features: tree.features.filter((f) => f.id !== movingId) };
  let sawSelf = false;
  for (const hit of hits) {
    if (moving && onSurface(moving, hit.point)) {
      sawSelf = true;
      continue;
    }
    const target = solidAt(others, hit.point, 0.1, unit3(hit.normal));
    if (target) return { hit, target };
  }
  return sawSelf ? 'self' : 'no-target';
}

// --- 1. The tapped face, exactly ------------------------------------------------------

interface Surface {
  /** The contact point and the outward normal, in the target's own frame. */
  c: Vec3;
  n: Vec3;
  /** A flat face (an exact match means sitting flush). */
  flat: boolean;
  /** A ball: the contact point follows the chosen turn. */
  ball?: { center: Vec3; r: number };
}

const snapTo = (v: number, g: number) => {
  const s = Math.round(v / g) * g;
  return s === 0 ? 0 : s;
};
/** The value snapped to the grid if that stays on the face, else the value kept on the face. */
const onGrid = (v: number, lo: number, hi: number, g: number) => {
  const s = snapTo(v, g);
  if (s >= lo - 1e-9 && s <= hi + 1e-9) return s;
  return Math.min(hi, Math.max(lo, v));
};
const snap15 = (rad: number) => Math.round((rad * 180) / Math.PI / 15) * 15;

/** A point on a disc (top or bottom of a tube/cone), snapped when it stays on the disc. */
function discPoint(x: number, y: number, r: number, z: number, g: number): Vec3 {
  const sx = snapTo(x, g);
  const sy = snapTo(y, g);
  if (Math.hypot(sx, sy) <= r + 1e-9) return { x: sx, y: sy, z };
  const d = Math.hypot(x, y);
  const k = d > r ? r / d : 1;
  return { x: x * k, y: y * k, z };
}

function boxFaces(
  p: Vec3,
  b: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number },
  g: number,
): { c: Vec3; n: Vec3 }[] {
  const T = ON_SURFACE_MM;
  const inX = p.x >= b.x0 - T && p.x <= b.x1 + T;
  const inY = p.y >= b.y0 - T && p.y <= b.y1 + T;
  const inZ = p.z >= b.z0 - T && p.z <= b.z1 + T;
  const gy = () => onGrid(p.y, b.y0, b.y1, g);
  const gx = () => onGrid(p.x, b.x0, b.x1, g);
  const gz = () => onGrid(p.z, b.z0, b.z1, g);
  const out: { c: Vec3; n: Vec3 }[] = [];
  if (inY && inZ && Math.abs(p.x - b.x1) < T)
    out.push({ c: { x: b.x1, y: gy(), z: gz() }, n: { x: 1, y: 0, z: 0 } });
  if (inY && inZ && Math.abs(p.x - b.x0) < T)
    out.push({ c: { x: b.x0, y: gy(), z: gz() }, n: { x: -1, y: 0, z: 0 } });
  if (inX && inZ && Math.abs(p.y - b.y1) < T)
    out.push({ c: { x: gx(), y: b.y1, z: gz() }, n: { x: 0, y: 1, z: 0 } });
  if (inX && inZ && Math.abs(p.y - b.y0) < T)
    out.push({ c: { x: gx(), y: b.y0, z: gz() }, n: { x: 0, y: -1, z: 0 } });
  if (inX && inY && Math.abs(p.z - b.z1) < T)
    out.push({ c: { x: gx(), y: gy(), z: b.z1 }, n: { x: 0, y: 0, z: 1 } });
  if (inX && inY && Math.abs(p.z - b.z0) < T)
    out.push({ c: { x: gx(), y: gy(), z: b.z0 }, n: { x: 0, y: 0, z: -1 } });
  return out;
}

/** The round side of a tube or cone at the tapped spot, 15° steps around. */
function roundSide(p: Vec3, rb: number, rt: number, h: number, g: number): { c: Vec3; n: Vec3 } {
  const deg = snap15(Math.atan2(p.y, p.x));
  const [cos, sin] = cosSinDeg(deg);
  const z = onGrid(p.z, 0, h, g);
  const r = rb + ((rt - rb) * z) / h;
  return { c: { x: r * cos, y: r * sin, z }, n: unit3({ x: h * cos, y: h * sin, z: rb - rt }) };
}

/** The face of the target under a point of its own frame (null: not on a face it knows). */
function surfaceAt(f: Feature, p: Vec3, meshNormal: Vec3, g: number): Surface | null {
  const T = ON_SURFACE_MM;
  let faces: { c: Vec3; n: Vec3; flat: boolean }[] = [];
  const flatFaces = (list: { c: Vec3; n: Vec3 }[]) => list.map((x) => ({ ...x, flat: true }));
  switch (f.kind) {
    case 'box': {
      const { x, y, z } = f.size;
      faces = flatFaces(
        boxFaces(p, { x0: -x / 2, x1: x / 2, y0: -y / 2, y1: y / 2, z0: 0, z1: z }, g),
      );
      break;
    }
    case 'text': {
      const ink = textInkBox(f.text, f.size);
      const b = {
        x0: -ink.halfWidth,
        x1: ink.halfWidth,
        y0: ink.minY,
        y1: ink.maxY,
        z0: 0,
        z1: f.thickness,
      };
      // Only the top and bottom are real faces of the letters (their sides follow the glyphs).
      faces = flatFaces(boxFaces(p, b, g).filter((x) => x.n.z !== 0));
      break;
    }
    case 'cylinder':
    case 'cone': {
      const h = f.height;
      const rb = f.kind === 'cone' ? f.bottomDiameter / 2 : f.diameter / 2;
      const rt = f.kind === 'cone' ? f.topDiameter / 2 : f.diameter / 2;
      const rho = Math.hypot(p.x, p.y);
      if (rt > 0 && Math.abs(p.z - h) < T && rho <= rt + T) {
        faces.push({ c: discPoint(p.x, p.y, rt, h, g), n: { x: 0, y: 0, z: 1 }, flat: true });
      }
      if (Math.abs(p.z) < T && rho <= rb + T) {
        faces.push({ c: discPoint(p.x, p.y, rb, 0, g), n: { x: 0, y: 0, z: -1 }, flat: true });
      }
      const rz = rb + ((rt - rb) * Math.min(h, Math.max(0, p.z))) / h;
      if (p.z >= -T && p.z <= h + T && Math.abs(rho - rz) < T * 1.5 && rho > 1e-6) {
        faces.push({ ...roundSide(p, rb, rt, h, g), flat: false });
      }
      break;
    }
    case 'sphere': {
      const r = f.diameter / 2;
      const center = { x: 0, y: 0, z: r };
      const d = { x: p.x, y: p.y, z: p.z - r };
      const len = Math.hypot(d.x, d.y, d.z);
      if (Math.abs(len - r) >= T || len < 1e-9) return null;
      const n = unit3(d);
      return { c: add(center, n, r), n, flat: false, ball: { center, r } };
    }
    case 'outline': {
      const inside = pointInOutline(f.shape, p.x, p.y, T);
      const at = (z: number) => {
        const sx = snapTo(p.x, g);
        const sy = snapTo(p.y, g);
        return pointInOutline(f.shape, sx, sy, 0) ? { x: sx, y: sy, z } : { x: p.x, y: p.y, z };
      };
      if (inside && Math.abs(p.z - f.height) < T)
        faces.push({ c: at(f.height), n: { x: 0, y: 0, z: 1 }, flat: true });
      if (inside && Math.abs(p.z) < T)
        faces.push({ c: at(0), n: { x: 0, y: 0, z: -1 }, flat: true });
      break;
    }
  }
  // Near an edge a point lies on two faces: the mesh's normal says which one was tapped.
  let best: Surface | null = null;
  let bestDot = 0.3;
  for (const face of faces) {
    const d = dot(face.n, meshNormal);
    if (d > bestDot) {
      bestDot = d;
      best = face;
    }
  }
  return best;
}

// --- 2. The 15° turns ----------------------------------------------------------------

interface Turn {
  rot: Rot;
  m: Mat3;
}

let GRID: Turn[] | null = null;

/** Every different turn made of 15° steps (each once, with its tidiest angles). */
export function gridTurns(): Turn[] {
  if (GRID) return GRID;
  const seen = new Map<string, Turn>();
  const cost = (r: Rot) => Math.abs(r.x) + Math.abs(r.y) + Math.abs(r.z);
  for (let x = -165; x <= 180; x += 15) {
    for (let y = -165; y <= 180; y += 15) {
      for (let z = -165; z <= 180; z += 15) {
        const rot = { x, y, z };
        const m = rotMatrix(rot);
        const key = m.map((v) => Math.round(v * 1e6)).join(',');
        const old = seen.get(key);
        if (!old || cost(rot) < cost(old.rot)) seen.set(key, { rot, m });
      }
    }
  }
  GRID = [...seen.values()];
  return GRID;
}

const upOf = (m: Mat3): Vec3 => ({ x: m[2], y: m[5], z: m[8] });
const backOf = (m: Mat3): Vec3 => ({ x: m[1], y: m[4], z: m[7] });

/** The turns whose up is closest to `want` (exact ties; or within 2° when none is exact). */
function closestTurns(want: Vec3): { turn: Turn; err: number }[] {
  const all = gridTurns().map((turn) => ({ turn, d: dot(upOf(turn.m), want) }));
  const bestD = Math.max(...all.map((a) => a.d));
  const bestErr = Math.acos(Math.min(1, bestD));
  const limit = bestErr < 1e-6 ? bestD - 1e-9 : Math.cos(bestErr + (2 * Math.PI) / 180);
  return all
    .filter((a) => a.d >= limit)
    .map((a) => ({ turn: a.turn, err: Math.acos(Math.min(1, a.d)) }));
}

// --- 3. Contact -------------------------------------------------------------------

/**
 * Points of the shape's bottom (its own frame, z = 0), in pieces that must each reach the
 * face. `all`: every point of the piece must reach it (the letters of a word, which are
 * separate pieces with dots and bits of their own); otherwise one point is enough (a shape
 * in one piece only has to touch somewhere).
 */
function footprint(f: Feature): { pts: [number, number][]; all: boolean }[] {
  const grid = (x0: number, x1: number, y0: number, y1: number, n: number) => {
    const pts: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        pts.push([x0 + ((x1 - x0) * (i + 0.5)) / n, y0 + ((y1 - y0) * (j + 0.5)) / n]);
      }
    }
    return pts;
  };
  const disc = (r: number): [number, number][] => {
    const pts: [number, number][] = [[0, 0]];
    for (const k of [0.45, 0.9]) {
      for (let a = 0; a < 360; a += 45) {
        const [c, s] = cosSinDeg(a);
        pts.push([r * k * c, r * k * s]);
      }
    }
    return pts;
  };
  switch (f.kind) {
    case 'box':
      return [
        {
          pts: [[0, 0], ...grid(-f.size.x / 2, f.size.x / 2, -f.size.y / 2, f.size.y / 2, 7)],
          all: false,
        },
      ];
    case 'cylinder':
      return [{ pts: disc(f.diameter / 2), all: false }];
    case 'cone':
      return [{ pts: disc(f.bottomDiameter / 2), all: false }];
    case 'sphere':
      return [{ pts: [[0, 0]], all: false }];
    case 'text':
      // Each letter: 3 × 3 points well inside its box (its ink, not its side gaps).
      return letterBoxes(f.text, f.size).map((b) => {
        const w = b.x1 - b.x0;
        const h = b.y1 - b.y0;
        const pts: [number, number][] = [];
        for (const fx of [0.3, 0.5, 0.7]) {
          for (const fy of [0.25, 0.5, 0.75]) pts.push([b.x0 + w * fx, b.y0 + h * fy]);
        }
        return { pts, all: true };
      });
    case 'outline': {
      const b = outlineBox(f.shape);
      const pts = grid(b.minX, b.maxX, b.minY, b.maxY, 9).filter(([x, y]) =>
        pointInOutline(f.shape, x, y, 0),
      );
      if (pointInOutline(f.shape, 0, 0, 0)) pts.push([0, 0]);
      return [{ pts: pts.length > 0 ? pts : [[0, 0]], all: false }];
    }
  }
}

/** Is a point inside the build's material (solids minus holes), leaving one shape out? */
function materialTest(tree: FeatureTree, skipId: string): (p: Vec3) => boolean {
  const solids = tree.features
    .filter((f) => f.mode === 'solid' && f.id !== skipId)
    .map((f) => containsTest(f, -0.01));
  const holes = tree.features
    .filter((f) => f.mode === 'hole' && f.id !== skipId)
    .map((f) => containsTest(f, 0.01));
  return (p) => solids.some((t) => t(p)) && !holes.some((t) => t(p));
}

/**
 * How far from `p` along `dir` until `test(point)` is `want` (0 if it already is), up to
 * `max`; Infinity if it never gets there.
 */
function distanceUntil(
  p: Vec3,
  dir: Vec3,
  max: number,
  test: (q: Vec3) => boolean,
  want: boolean,
): number {
  if (test(p) === want) return 0;
  const STEP = 0.25;
  let prev = 0;
  for (let d = STEP; d <= max + 1e-9; d += STEP) {
    if (test(add(p, dir, d)) === want) {
      let lo = prev;
      let hi = d;
      for (let i = 0; i < 6; i++) {
        const mid = (lo + hi) / 2;
        if (test(add(p, dir, mid)) === want) hi = mid;
        else lo = mid;
      }
      return hi;
    }
    prev = d;
  }
  return Infinity;
}

interface Placement {
  turn: Turn;
  err: number;
  /** Where the shape's own frame goes (its unturned bottom middle), in the world. */
  origin: Vec3;
  /** How far it was sunk in (a hole: lifted out). */
  depth: number;
}

function place(
  moving: Feature,
  turn: Turn,
  err: number,
  contact: Vec3,
  exactFlat: boolean,
  inside: (p: Vec3) => boolean,
): Placement | null {
  const up = upOf(turn.m);
  const down = { x: -up.x, y: -up.y, z: -up.z };
  const h = featureHeight(moving);
  const world = (x: number, y: number) => add(contact, mulVec(turn.m, { x, y, z: 0 }));
  const pieces = footprint(moving);

  if (moving.mode === 'hole') {
    // A ball hole makes a dent: its middle on the face.
    if (moving.kind === 'sphere') {
      const r = moving.diameter / 2;
      return { turn, err, origin: add(contact, up, -r), depth: r };
    }
    // Lift it until its bottom is outside the material, then 0.5 mm more...
    let lift = 0;
    for (const piece of pieces) {
      for (const [x, y] of piece.pts) {
        const d = distanceUntil(world(x, y), down, h / 2, inside, false);
        if (d === Infinity) return null;
        lift = Math.max(lift, d);
      }
    }
    lift += STICK_MARGIN_MM;
    // ...and it must still cut at least 1 mm into the face (every letter of a word).
    for (const piece of pieces) {
      const reach = piece.pts.map(([x, y]) =>
        distanceUntil(add(world(x, y), down, lift), up, h, inside, true),
      );
      const need = piece.all ? Math.max(...reach) : Math.min(...reach);
      if (!(need <= h - 1)) return null;
    }
    return { turn, err, origin: add(contact, down, lift), depth: lift };
  }

  if (exactFlat && moving.kind !== 'sphere') {
    // Flush on a flat face: every piece must have the face under it.
    for (const piece of pieces) {
      const touches = piece.pts.map(([x, y]) => inside(add(world(x, y), down, 0.02)));
      if (piece.all ? !touches.every(Boolean) : !touches.some(Boolean)) return null;
    }
    return { turn, err, origin: contact, depth: 0 };
  }

  // Sink in until every piece reaches the face, plus a little.
  const allowed = Math.max(1, (moving.kind === 'text' ? 0.6 : 0.4) * h);
  let need = 0;
  for (const piece of pieces) {
    const gaps = piece.pts.map(([x, y]) =>
      distanceUntil(world(x, y), down, allowed - STICK_MARGIN_MM, inside, true),
    );
    const g = piece.all ? Math.max(...gaps) : Math.min(...gaps);
    if (g === Infinity) return null;
    need = Math.max(need, g);
  }
  const depth = need + STICK_MARGIN_MM;
  return { turn, err, origin: add(contact, down, depth), depth };
}

const clean = (v: number) => {
  const r = Math.round(v * 1e9) / 1e9;
  return r === 0 ? 0 : r;
};

/**
 * Stick a shape to the tapped face of another. One change: the caller makes it one undo
 * step. Only the shape's `position` and `rot` change.
 */
export function stickShape(
  tree: FeatureTree,
  movingId: string,
  hit: StickHit,
  target: Feature,
  unit: Unit,
): StickResult {
  const moving = tree.features.find((f) => f.id === movingId);
  if (!moving || !tree.features.some((f) => f.id === target.id)) {
    return { ok: false, problem: 'no-target' };
  }
  if (target.id === movingId) return { ok: false, problem: 'self' };
  if (target.mode !== 'solid') return { ok: false, problem: 'no-target' };

  const g = stepMm(unit);
  const fr = shapeFrame(target);
  const mt = transpose(fr.m);
  const toLocal = (p: Vec3) => mulVec(mt, { x: p.x - fr.t.x, y: p.y - fr.t.y, z: p.z - fr.t.z });
  const toWorld = (p: Vec3) => add(fr.t, mulVec(fr.m, p));
  const meshN = unit3(mulVec(mt, hit.normal));
  const pL = toLocal(hit.point);
  // A spot that isn't on a face the shape knows (a letter's side, a drawn shape's side, the
  // wall of a hole) uses the tapped point and the mesh's own normal.
  const surf: Surface = surfaceAt(target, pL, meshN, g) ?? { c: pL, n: meshN, flat: false };
  const normal = unit3(mulVec(fr.m, surf.n));
  const isHole = moving.mode === 'hole';
  const want = isHole ? { x: -normal.x, y: -normal.y, z: -normal.z } : normal;

  const inside = materialTest(tree, movingId);
  const now = rotOf(moving) ? rotMatrix(rotOf(moving)!) : rotMatrix({ x: 0, y: 0, z: 0 });
  const closeness = (m: Mat3) => m.reduce((s, v, i) => s + v * now[i]!, 0);
  const readable = (m: Mat3) => Math.round(backOf(m).z * 20) / 20;

  const options = closestTurns(want).sort(
    (a, b) =>
      readable(b.turn.m) - readable(a.turn.m) ||
      a.err - b.err ||
      closeness(b.turn.m) - closeness(a.turn.m),
  );
  // Best way to read it first; within that, the snuggest fit.
  let chosen: Placement | null = null;
  let group: number | null = null;
  for (const o of options) {
    const r = readable(o.turn.m);
    if (chosen && group !== null && r < group) break;
    let contact = toWorld(surf.c);
    if (surf.ball) {
      const center = toWorld(surf.ball.center);
      const up = upOf(o.turn.m);
      contact = add(center, up, isHole ? -surf.ball.r : surf.ball.r);
    }
    const exact = surf.flat && o.err < 1e-6;
    const p = place(moving, o.turn, o.err, contact, exact, inside);
    if (!p) continue;
    if (!chosen || p.depth < chosen.depth - 1e-6) {
      chosen = p;
      group = r;
    }
  }
  if (!chosen) return { ok: false, problem: 'no-fit' };

  const turned = withRot(moving, chosen.turn.rot);
  const pos = positionForFrame(turned, chosen.origin);
  const next: Feature = {
    ...turned,
    position: { x: clean(pos.x), y: clean(pos.y), z: clean(pos.z) },
  };
  return {
    ok: true,
    tree: { ...tree, features: tree.features.map((f) => (f.id === movingId ? next : f)) },
    targetId: target.id,
  };
}
