// Changing a teen sketch: drawing lines, rectangles, circles and arcs, setting sizes,
// dragging points, deleting and trimming. Every function is pure: sketch in, new sketch out
// (or a plain reason why not), so each one can be one undo step.
import {
  cornerCount,
  radiusForSide,
  regularCorners,
  sideForRadius,
  type PremadeKind,
} from './premade';
import { MM_PER_INCH } from './units';
import {
  arcFromThree,
  arcGeom,
  dist2,
  distToSegment,
  pointMap,
  TAU,
  type PointMap,
} from './sketchGeom';
import { bendToFit, canBend, whyFixed } from './sketchBend';
import { decidedIn, refusal } from './sketchCons';
import { dragByRules, needsSolver } from './sketchRules';
import {
  buildGroups,
  finish,
  solveByRules,
  solveSketch,
  SOLVE_MESSAGES,
  sketchStatus,
  MAX_SKETCH_COORD,
} from './sketchSolve';
import {
  MAX_SKETCH_DIMS,
  MAX_SKETCH_ENTITIES,
  MAX_SKETCH_POINTS,
  ORIGIN_ID,
  type P2,
  type PlaneRef,
  type SketchItem,
  type SketchPlane,
  type SkDim,
  type SkEntity,
} from './teenTypes';

/** A point to draw from: an existing point (by id), or a new spot. */
export type PRef = { id: string } | { at: P2 };

export type EditResult = { ok: true; sketch: SketchItem; id?: string } | { ok: false; why: string };

const FULL = 'This sketch is full. Start a new sketch for more.';

export function newSketch(id: string, name: string, plane: SketchPlane, on: PlaneRef): SketchItem {
  return { id, kind: 'sketch', name, plane, on, points: [], entities: [], cons: [], dims: [] };
}

/** The next short id inside a sketch ("p4", "e7", "d2", "c1"). */
function nextId(sk: SketchItem, prefix: string): string {
  let max = 0;
  const all = [...sk.points, ...sk.entities, ...sk.dims, ...sk.cons];
  for (const x of all) {
    if (x.id.startsWith(prefix)) {
      const n = Number(x.id.slice(prefix.length));
      if (Number.isInteger(n) && n > max) max = n;
    }
  }
  return `${prefix}${max + 1}`;
}

const SAME = 1e-7;

/** An existing point at exactly this spot (so ends that meet are joined), if any. */
function pointAt(sk: SketchItem, at: P2): string | null {
  if (Math.hypot(at[0], at[1]) <= SAME) return ORIGIN_ID;
  return sk.points.find((p) => Math.hypot(p.x - at[0], p.y - at[1]) <= SAME)?.id ?? null;
}

function ensurePoint(sk: SketchItem, ref: PRef): [SketchItem, string] | null {
  if ('id' in ref) {
    if (ref.id === ORIGIN_ID || sk.points.some((p) => p.id === ref.id)) return [sk, ref.id];
    return null;
  }
  const [x, y] = ref.at;
  if (!(Math.abs(x) <= MAX_SKETCH_COORD && Math.abs(y) <= MAX_SKETCH_COORD)) return null;
  const found = pointAt(sk, ref.at);
  if (found) return [sk, found];
  if (sk.points.length >= MAX_SKETCH_POINTS) return null;
  const id = nextId(sk, 'p');
  return [{ ...sk, points: [...sk.points, { id, x, y }] }, id];
}

function posOf(sk: SketchItem, id: string): P2 {
  return pointMap(sk).get(id) ?? [0, 0];
}

function hasEntityRoom(sk: SketchItem, n: number) {
  return sk.entities.length + n <= MAX_SKETCH_ENTITIES;
}

/** A straight line. `hv` makes it exactly horizontal or vertical (snapped while drawing). */
export function addLine(sk: SketchItem, a: PRef, b: PRef, hv?: 'h' | 'v'): EditResult {
  if (!hasEntityRoom(sk, 1)) return { ok: false, why: FULL };
  const pa = ensurePoint(sk, a);
  if (!pa) return { ok: false, why: FULL };
  const pb = ensurePoint(pa[0], b);
  if (!pb) return { ok: false, why: FULL };
  let s = pb[0];
  const ia = pa[1];
  const ib = pb[1];
  if (ia === ib || dist2(posOf(s, ia), posOf(s, ib)) < 0.01) return { ok: false, why: '' };
  const dup = s.entities.some(
    (e) => e.t === 'line' && ((e.a === ia && e.b === ib) || (e.a === ib && e.b === ia)),
  );
  if (dup) return { ok: false, why: 'There is already a line there.' };
  const id = nextId(s, 'e');
  s = { ...s, entities: [...s.entities, { id, t: 'line', a: ia, b: ib }] };
  const A = posOf(s, ia);
  const B = posOf(s, ib);
  const kind = hv ?? (A[1] === B[1] ? 'h' : A[0] === B[0] ? 'v' : undefined);
  if (kind) s = { ...s, cons: [...s.cons, { id: nextId(s, 'c'), t: kind, e: id }] };
  return settle(s, id);
}

/** A rectangle from one corner to the opposite one: four lines, two flat and two upright. */
export function addRect(sk: SketchItem, a: PRef, c: PRef): EditResult {
  if (!hasEntityRoom(sk, 4)) return { ok: false, why: FULL };
  const A = 'id' in a ? pointMap(sk).get(a.id) : a.at;
  const C = 'id' in c ? pointMap(sk).get(c.id) : c.at;
  if (!A || !C) return { ok: false, why: '' };
  if (Math.abs(C[0] - A[0]) < 0.05 || Math.abs(C[1] - A[1]) < 0.05) {
    return { ok: false, why: 'Drag a little farther to make a rectangle.' };
  }
  // Corners in drawing order, so the first corner stays put when sizes are typed.
  const pa = ensurePoint(sk, a);
  if (!pa) return { ok: false, why: FULL };
  const p1 = ensurePoint(pa[0], { at: [C[0], A[1]] });
  if (!p1) return { ok: false, why: FULL };
  const pc = ensurePoint(p1[0], c);
  if (!pc) return { ok: false, why: FULL };
  const p3 = ensurePoint(pc[0], { at: [A[0], C[1]] });
  if (!p3) return { ok: false, why: FULL };
  let s = p3[0];
  const corners = [pa[1], p1[1], pc[1], p3[1]];
  const first = nextId(s, 'e');
  for (let i = 0; i < 4; i++) {
    const id = nextId(s, 'e');
    s = {
      ...s,
      entities: [...s.entities, { id, t: 'line', a: corners[i]!, b: corners[(i + 1) % 4]! }],
    };
    s = { ...s, cons: [...s.cons, { id: nextId(s, 'c'), t: i % 2 === 0 ? 'h' : 'v', e: id }] };
  }
  return settle(s, first);
}

export function addCircle(sk: SketchItem, c: PRef, r: number): EditResult {
  if (!hasEntityRoom(sk, 1)) return { ok: false, why: FULL };
  if (!(r >= 0.05 && r <= MAX_SKETCH_COORD)) return { ok: false, why: '' };
  const pc = ensurePoint(sk, c);
  if (!pc) return { ok: false, why: FULL };
  const s = pc[0];
  const id = nextId(s, 'e');
  return settle({ ...s, entities: [...s.entities, { id, t: 'circle', c: pc[1], r }] }, id);
}

/** An arc from a to b passing through `via`. */
export function addArc(sk: SketchItem, a: PRef, b: PRef, via: P2): EditResult {
  if (!hasEntityRoom(sk, 1)) return { ok: false, why: FULL };
  const pa = ensurePoint(sk, a);
  if (!pa) return { ok: false, why: FULL };
  const pb = ensurePoint(pa[0], b);
  if (!pb) return { ok: false, why: FULL };
  const s = pb[0];
  if (pa[1] === pb[1]) return { ok: false, why: '' };
  const g = arcFromThree(posOf(s, pa[1]), via, posOf(s, pb[1]));
  if (!g)
    return { ok: false, why: 'Those three points are in a line. Pull the middle out to bend it.' };
  const id = nextId(s, 'e');
  return settle(
    { ...s, entities: [...s.entities, { id, t: 'arc', a: pa[1], b: pb[1], ...g }] },
    id,
  );
}

/** New geometry goes through the size rules too (a new line can join sized points). */
function settle(s: SketchItem, id: string): EditResult {
  const r = solveSketch(s);
  return r.ok ? { ok: true, sketch: r.sketch, id } : { ok: false, why: SOLVE_MESSAGES[r.reason] };
}

// --- Sizes -------------------------------------------------------------------------------

/** What a size is about (used to find an existing size to replace). */
function sameTarget(a: SkDim, b: SkDim): boolean {
  if (a.t !== b.t) return false;
  if (a.t === 'len' || a.t === 'r') return a.e === (b as typeof a).e;
  const o = b as typeof a;
  return (a.a === o.a && a.b === o.b) || (a.a === o.b && a.b === o.a);
}

export type NewDim =
  | { t: 'len'; e: string }
  | { t: 'r'; e: string }
  | { t: 'dx'; a: string; b: string }
  | { t: 'dy'; a: string; b: string };

/**
 * Set a size (mm). Replaces the same size if it exists. Refused (with a plain reason) when the
 * other sizes already fix it, or when the sketch can't be made to fit it.
 */
export function setDim(sk: SketchItem, target: NewDim, mm: number): EditResult {
  if (!(Number.isFinite(mm) && mm > 0)) return { ok: false, why: 'Type a size bigger than 0.' };
  if (mm > MAX_SKETCH_COORD) return { ok: false, why: 'That size is too big.' };
  if ((target.t === 'dx' || target.t === 'dy') && target.a === target.b)
    return { ok: false, why: '' };
  const probe = { ...target, id: '', v: mm } as SkDim;
  const existing = sk.dims.find((d) => sameTarget(d, probe));
  let dims: SkDim[];
  let id: string;
  if (existing) {
    id = existing.id;
    dims = sk.dims.map((d) => (d.id === id ? { ...d, v: mm } : d));
  } else {
    if (sk.dims.length >= MAX_SKETCH_DIMS) return { ok: false, why: FULL };
    if (!targetExists(sk, target)) return { ok: false, why: '' };
    // Already fixed by the other sizes? Then this one would only fight them.
    id = nextId(sk, 'd');
    dims = [...sk.dims, { ...probe, id }];
    if (needsSolver(sk)) return setDimByRules(sk, target, { ...sk, dims }, id);
    const g = buildGroups({ ...sk, dims });
    const st = g.status.get(id);
    if (st !== 'ok' && target.t === 'len') {
      // Fix 1: the other sizes decide this line only through the angles the lines were drawn
      // at. A shape can bend at a corner, so the length is taken if one corner can bend to fit
      // it while every other size still holds; otherwise the plain reason is given.
      let out: SketchItem | null = null;
      if (st === 'conflict') out = bendToFit({ ...sk, dims }) ?? bendAnywhere({ ...sk, dims });
      else if (canBend(sk, target.e)) {
        // The typed length is the one it has now: keep it as the line's own size.
        const s = solveSketch({ ...sk, dims });
        if (s.ok) out = s.sketch;
      }
      if (out) return { ok: true, sketch: out, id };
      return { ok: false, why: whyFixed(sk, target.e) };
    }
    if (st !== 'ok' && target.t !== 'r') {
      return {
        ok: false,
        why: 'That size is already set by the other sizes. Change one of those instead.',
      };
    }
  }
  if (needsSolver(sk)) return setDimByRules(sk, target, { ...sk, dims }, id);
  const r = solveSketch({ ...sk, dims });
  if (r.ok) return { ok: true, sketch: r.sketch, id };
  const was = sk.dims.find((d) => d.id === id);
  const sameAsWas = (d: SkDim) =>
    !!was && d.t === 'len' && Math.abs(d.v - was.v) <= 1e-9 * Math.max(1, was.v);
  const equalSides = (all: boolean) => {
    // Sides that are all the same length (a ready-made polygon, a rhombus) stay the same
    // length when one of them is changed. This only runs where the change used to be refused.
    if (!(r.reason === 'conflict' && was && was.t === 'len' && target.t === 'len')) return null;
    if (sk.dims.filter(sameAsWas).length <= 1) return null;
    if (all && !wholeShapeSame(sk, target.e, sameAsWas)) return null;
    const next = sk.dims.map((d) => (sameAsWas(d) ? { ...d, v: mm } : d)) as SkDim[];
    const r2 = solveSketch({ ...sk, dims: next });
    return r2.ok ? r2.sketch : null;
  };
  // A shape whose every side has the same length (ready-made polygon) stays regular.
  const regular = equalSides(true);
  if (regular) return { ok: true, sketch: regular, id };
  // Fix 1: otherwise only the size that was typed changes, and the shape bends at one corner.
  if (r.reason === 'conflict' && target.t === 'len') {
    const bent = bendToFit({ ...sk, dims });
    if (bent) return { ok: true, sketch: bent, id };
  }
  // As before Fix 1, as a last resort.
  const sides = equalSides(false);
  if (sides) return { ok: true, sketch: sides, id };
  // Milestone 11: more than one corner may have to bend.
  const free = r.reason === 'conflict' ? bendAnywhere({ ...sk, dims }) : null;
  if (free) return { ok: true, sketch: free, id };
  return { ok: false, why: SOLVE_MESSAGES[r.reason] };
}

/** Milestone 11: let the shape bend at any of its corners. */
function bendAnywhere(sk: SketchItem): SketchItem | null {
  const r = solveByRules(sk);
  return r.ok ? r.sketch : null;
}

/** Milestone 11: a size in a sketch with constraints (`next` has the size in it already). */
function setDimByRules(sk: SketchItem, target: NewDim, next: SketchItem, id: string): EditResult {
  const was = sk.dims.find((d) => d.id === id);
  const dim = next.dims.find((d) => d.id === id)!;
  if (!was && target.t !== 'r' && decidedIn(sk).already(dim)) {
    // The rules decide it already. (Still tried: a drawing can be in a special position.)
    const now = measure(sk, target) ?? 0;
    const r = Math.abs(now - dim.v) > 1e-6 ? solveSketch(next) : null;
    if (r?.ok) return { ok: true, sketch: r.sketch, id };
    return {
      ok: false,
      why:
        target.t === 'len'
          ? whyFixed(sk, target.e)
          : 'That size is already set by the other sizes and constraints. Change one of those instead.',
    };
  }
  if (was && target.t === 'len') {
    // A ready-made polygon stays regular when one side is changed (as without constraints).
    const same = (d: SkDim) => d.t === 'len' && Math.abs(d.v - was.v) <= 1e-9 * Math.max(1, was.v);
    if (sk.dims.filter(same).length > 1 && wholeShapeSame(sk, target.e, same)) {
      const only = solveByRules(next, true);
      if (only.ok) return { ok: true, sketch: only.sketch, id };
      const all = solveSketch({
        ...sk,
        dims: sk.dims.map((d) => (same(d) ? { ...d, v: dim.v } : d)),
      });
      if (all.ok) return { ok: true, sketch: all.sketch, id };
    }
  }
  const r = solveSketch(next);
  return r.ok
    ? { ok: true, sketch: r.sketch, id }
    : { ok: false, why: refusal(next, id, r.reason) };
}

/** Is every line of the shape this line belongs to sized, all with a size that `same` accepts? */
function wholeShapeSame(sk: SketchItem, lineId: string, same: (d: SkDim) => boolean): boolean {
  const lines = sk.entities.filter((e): e is Extract<SkEntity, { t: 'line' }> => e.t === 'line');
  const seen = new Set<string>([lineId]);
  const todo = [lineId];
  while (todo.length > 0) {
    const cur = lines.find((l) => l.id === todo.pop());
    if (!cur) continue;
    for (const l of lines) {
      if (seen.has(l.id)) continue;
      const touches = [l.a, l.b].some((p) => p !== ORIGIN_ID && (p === cur.a || p === cur.b));
      if (touches) {
        seen.add(l.id);
        todo.push(l.id);
      }
    }
  }
  return [...seen].every((id) => sk.dims.some((d) => d.t === 'len' && d.e === id && same(d)));
}

function targetExists(sk: SketchItem, t: NewDim): boolean {
  if (t.t === 'len') return sk.entities.some((e) => e.id === t.e && e.t === 'line');
  if (t.t === 'r') return sk.entities.some((e) => e.id === t.e && e.t !== 'line');
  const ok = (id: string) => id === ORIGIN_ID || sk.points.some((p) => p.id === id);
  return ok(t.a) && ok(t.b);
}

export function removeDim(sk: SketchItem, id: string): SketchItem {
  return { ...sk, dims: sk.dims.filter((d) => d.id !== id) };
}

/** The current value of a size target (mm), measured from the drawing. */
export function measure(sk: SketchItem, t: NewDim): number | null {
  const pts = pointMap(sk);
  if (t.t === 'dx' || t.t === 'dy') {
    const a = pts.get(t.a);
    const b = pts.get(t.b);
    if (!a || !b) return null;
    return Math.abs(t.t === 'dx' ? b[0] - a[0] : b[1] - a[1]);
  }
  const e = sk.entities.find((x) => x.id === t.e);
  if (!e) return null;
  if (e.t === 'line') {
    const a = pts.get(e.a);
    const b = pts.get(e.b);
    return a && b ? dist2(a, b) : null;
  }
  return e.r;
}

// --- Moving and deleting -------------------------------------------------------------------

/**
 * Drag a point toward `to`. Only what the sizes leave free moves: if the point's x is pinned
 * to the origin it stays; otherwise its whole group (everything tied to it by sizes and
 * straight lines) slides along. Null when nothing can move or the result doesn't fit.
 */
export function dragPoint(sk: SketchItem, id: string, to: P2): SketchItem | null {
  if (id === ORIGIN_ID) return null;
  if (needsSolver(sk)) {
    const next = dragByRules(sk, id, to);
    const r = next && finish(sk, next);
    return r?.ok ? r.sketch : null;
  }
  const g = buildGroups(sk);
  const st = sketchStatus(sk);
  const cur = posOf(sk, id);
  const dx = st.xFixed(id) ? 0 : to[0] - cur[0];
  const dy = st.yFixed(id) ? 0 : to[1] - cur[1];
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return null;
  const [rx] = g.x.find(id);
  const [ry] = g.y.find(id);
  const points = sk.points.map((p) => ({
    id: p.id,
    x: g.x.find(p.id)[0] === rx ? p.x + dx : p.x,
    y: g.y.find(p.id)[0] === ry ? p.y + dy : p.y,
  }));
  const r = solveSketch({ ...sk, points });
  return r.ok ? r.sketch : null;
}

/** Move a circle's radius (dragging its edge). Refused when its size is set. */
export function dragRadius(sk: SketchItem, id: string, r: number): SketchItem | null {
  if (sk.dims.some((d) => d.t === 'r' && d.e === id)) return null;
  if (!(r >= 0.05 && r <= MAX_SKETCH_COORD)) return null;
  const entities = sk.entities.map((e) => (e.id === id && e.t === 'circle' ? { ...e, r } : e));
  return { ...sk, entities };
}

/** Remove entities, then anything that only belonged to them (points, sizes, constraints). */
export function deleteEntities(sk: SketchItem, ids: string[]): SketchItem {
  const gone = new Set(ids);
  const entities = sk.entities.filter((e) => !gone.has(e.id));
  return tidy({ ...sk, entities });
}

/** Drop points no entity uses, and sizes / constraints that point at missing things. */
function tidy(sk: SketchItem): SketchItem {
  const used = new Set<string>();
  for (const e of sk.entities) {
    if (e.t === 'circle') used.add(e.c);
    else {
      used.add(e.a);
      used.add(e.b);
    }
  }
  const points = sk.points.filter((p) => used.has(p.id));
  const ent = new Set(sk.entities.map((e) => e.id));
  const pt = new Set([ORIGIN_ID, ...points.map((p) => p.id)]);
  const dims = sk.dims.filter((d) =>
    d.t === 'dx' || d.t === 'dy' ? pt.has(d.a) && pt.has(d.b) : ent.has(d.e),
  );
  const cons = sk.cons.filter((c) => (!c.e || ent.has(c.e)) && (!c.f || ent.has(c.f)));
  return { ...sk, points, dims, cons };
}

// --- Trim ------------------------------------------------------------------------------------

type Prim =
  { k: 'seg'; p: P2; q: P2 } | { k: 'circ'; c: P2; r: number; a0?: number; sweep?: number };

function primOf(e: SkEntity, pts: PointMap): Prim | null {
  if (e.t === 'line') {
    const p = pts.get(e.a);
    const q = pts.get(e.b);
    return p && q ? { k: 'seg', p, q } : null;
  }
  if (e.t === 'circle') {
    const c = pts.get(e.c);
    return c ? { k: 'circ', c, r: e.r } : null;
  }
  const a = pts.get(e.a);
  const b = pts.get(e.b);
  const g = a && b ? arcGeom(a, b, e.r, e.ccw, e.big) : null;
  return g ? { k: 'circ', c: g.c, r: g.r, a0: g.a0, sweep: g.sweep } : null;
}

const mod = (x: number) => ((x % TAU) + TAU) % TAU;

/** Where a point sits along a primitive: 0..1 for segments and arcs, 0..TAU for circles. Null if off it. */
function paramOn(pr: Prim, p: P2, tol = 1e-6): number | null {
  if (pr.k === 'seg') {
    const dx = pr.q[0] - pr.p[0];
    const dy = pr.q[1] - pr.p[1];
    const l2 = dx * dx + dy * dy;
    const t = ((p[0] - pr.p[0]) * dx + (p[1] - pr.p[1]) * dy) / l2;
    return t >= -tol && t <= 1 + tol ? Math.min(1, Math.max(0, t)) : null;
  }
  const ang = Math.atan2(p[1] - pr.c[1], p[0] - pr.c[0]);
  if (pr.sweep === undefined || pr.a0 === undefined) return mod(ang);
  const along = pr.sweep > 0 ? mod(ang - pr.a0) : mod(pr.a0 - ang);
  const t = along / Math.abs(pr.sweep);
  if (t <= 1 + tol) return Math.min(1, t);
  // Just before the start counts as the start.
  if (TAU - along <= tol * Math.abs(pr.sweep)) return 0;
  return null;
}

function intersect(a: Prim, b: Prim): P2[] {
  if (a.k === 'seg' && b.k === 'seg') {
    const [x1, y1] = a.p;
    const [x2, y2] = a.q;
    const [x3, y3] = b.p;
    const [x4, y4] = b.q;
    const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
    if (Math.abs(den) < 1e-12) return [];
    const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
    return [[x1 + t * (x2 - x1), y1 + t * (y2 - y1)]];
  }
  if (a.k === 'seg' && b.k === 'circ') return lineCircle(a.p, a.q, b.c, b.r);
  if (a.k === 'circ' && b.k === 'seg') return lineCircle(b.p, b.q, a.c, a.r);
  const A = a as Extract<Prim, { k: 'circ' }>;
  const B = b as Extract<Prim, { k: 'circ' }>;
  const d = dist2(A.c, B.c);
  if (d < 1e-12 || d > A.r + B.r + 1e-9 || d < Math.abs(A.r - B.r) - 1e-9) return [];
  const l = (A.r * A.r - B.r * B.r + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, A.r * A.r - l * l));
  const ux = (B.c[0] - A.c[0]) / d;
  const uy = (B.c[1] - A.c[1]) / d;
  const mx = A.c[0] + l * ux;
  const my = A.c[1] + l * uy;
  return h < 1e-9
    ? [[mx, my]]
    : [
        [mx - h * uy, my + h * ux],
        [mx + h * uy, my - h * ux],
      ];
}

function lineCircle(p: P2, q: P2, c: P2, r: number): P2[] {
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const fx = p[0] - c[0];
  const fy = p[1] - c[1];
  const A = dx * dx + dy * dy;
  const B = 2 * (fx * dx + fy * dy);
  const C = fx * fx + fy * fy - r * r;
  const disc = B * B - 4 * A * C;
  if (A < 1e-12 || disc < -1e-9) return [];
  const s = Math.sqrt(Math.max(0, disc));
  const ts = s < 1e-12 ? [-B / (2 * A)] : [(-B - s) / (2 * A), (-B + s) / (2 * A)];
  return ts.map((t) => [p[0] + t * dx, p[1] + t * dy] as P2);
}

/**
 * Trim: cut off the piece of an entity between the crossings nearest to `at` (where the teen
 * clicked). An entity that crosses nothing is removed whole. New ends land exactly on the
 * crossings (and join an existing point there, if any).
 */
export function trimAt(sk: SketchItem, id: string, at: P2): EditResult {
  const pts = pointMap(sk);
  const e = sk.entities.find((x) => x.id === id);
  const me = e ? primOf(e, pts) : null;
  if (!e || !me) return { ok: false, why: '' };
  const cuts: number[] = [];
  for (const o of sk.entities) {
    if (o.id === id) continue;
    const other = primOf(o, pts);
    if (!other) continue;
    for (const p of intersect(me, other)) {
      if (!p.every(Number.isFinite)) continue;
      if (paramOn(other, p) === null) continue;
      const t = paramOn(me, p);
      if (t !== null) cuts.push(t);
    }
  }
  // Points of other entities lying on this one also split it (a T-junction).
  for (const p of sk.points) {
    const t = paramOn(me, [p.x, p.y], 1e-9);
    if (t === null) continue;
    const onIt =
      me.k === 'seg'
        ? distToSegment([p.x, p.y], me.p, me.q) < 1e-6
        : Math.abs(dist2([p.x, p.y], me.c) - me.r) < 1e-6;
    if (onIt) cuts.push(t);
  }
  const click = paramOn(me, at, 0.05) ?? (me.k === 'circ' ? 0 : 0.5);
  const full = me.k === 'circ' && me.sweep === undefined;
  const end = full ? TAU : 1;
  const inner = [...new Set(cuts.map((t) => Math.round(t * 1e9) / 1e9))]
    .filter((t) => (full ? true : t > 1e-6 && t < end - 1e-6))
    .sort((a, b) => a - b);
  if (inner.length === 0 || (full && inner.length < 2)) {
    return { ok: true, sketch: deleteEntities(sk, [id]) };
  }

  const at01 = (t: number): P2 => {
    if (me.k === 'seg')
      return [me.p[0] + t * (me.q[0] - me.p[0]), me.p[1] + t * (me.q[1] - me.p[1])];
    const ang = full ? t : me.a0! + me.sweep! * t;
    return [me.c[0] + me.r * Math.cos(ang), me.c[1] + me.r * Math.sin(ang)];
  };

  let s = deleteEntities(sk, [id]);
  // Keep the entity's own points even if nothing else uses them now.
  const keepPoints = sk.points.filter((p) => !s.points.some((q) => q.id === p.id));
  const used = new Set(e.t === 'circle' ? [] : [e.a, e.b]);
  s = { ...s, points: [...s.points, ...keepPoints.filter((p) => used.has(p.id))] };
  const hv = sk.cons.find((c) => c.e === id && (c.t === 'h' || c.t === 'v'))?.t as
    'h' | 'v' | undefined;
  const radiusDim = sk.dims.find((d) => d.t === 'r' && d.e === id) as
    Extract<SkDim, { t: 'r' }> | undefined;

  const piece = (from: PRef, to: PRef, t0: number, t1: number): EditResult => {
    if (e.t === 'line') return addLine(s, from, to, hv);
    const mid = at01(full ? t0 + (t1 - t0) / 2 : (t0 + t1) / 2);
    return addArc(s, from, to, mid);
  };
  const ref = (t: number): PRef => {
    if (!full && t <= 0 && e.t !== 'circle') return { id: e.a };
    if (!full && t >= 1 && e.t !== 'circle') return { id: e.b };
    return { at: at01(t) };
  };

  let lo: number;
  let hi: number;
  const pieces: [number, number][] = [];
  if (full) {
    // Circle: keep everything except the arc between the two cuts around the click.
    const c = mod(click);
    let k = inner.findIndex((t) => t > c);
    if (k < 0) k = 0;
    hi = inner[k]!;
    lo = inner[(k - 1 + inner.length) % inner.length]!;
    const start = hi;
    const stop = lo <= hi ? lo + TAU : lo;
    pieces.push([start, stop]);
  } else {
    lo = 0;
    hi = 1;
    for (const t of inner) {
      if (t < click) lo = t;
      else {
        hi = t;
        break;
      }
    }
    if (lo > 0) pieces.push([0, lo]);
    if (hi < 1) pieces.push([hi, 1]);
  }
  let firstId: string | undefined;
  const made: string[] = [];
  for (const [t0, t1] of pieces) {
    const r = piece(ref(t0), ref(t1), t0, t1);
    if (!r.ok) return r;
    s = r.sketch;
    firstId ??= r.id;
    if (r.id) made.push(r.id);
  }
  if (e.t === 'line') {
    // What is left of the line still points the same way, so its parallel, perpendicular and
    // angle constraints go on (its length, and equal lengths, don't).
    const about = sk.cons.filter(
      (c) => (c.t === 'par' || c.t === 'perp' || c.t === 'ang') && (c.e === id || c.f === id),
    );
    for (const c of about)
      for (const p of made) {
        const next = { ...c, ...(c.e === id ? { e: p } : { f: p }) };
        s = { ...s, cons: [...s.cons, { ...next, id: nextId(s, 'c') }] };
      }
  }
  if (radiusDim && firstId) {
    s = { ...s, dims: [...s.dims, { ...radiusDim, id: nextId(s, 'd'), e: firstId }] };
    const r = solveSketch(s);
    if (r.ok) s = r.sketch;
  }
  return { ok: true, sketch: tidy(s), id: firstId };
}

/** Sizes in the sketch that are about a given entity or point (for the sizes list). */
export function dimsOf(sk: SketchItem, id: string): SkDim[] {
  return sk.dims.filter((d) =>
    d.t === 'dx' || d.t === 'dy' ? d.a === id || d.b === id : d.e === id,
  );
}

// --- Ready-made shapes ------------------------------------------------------------------------

/**
 * A ready-made flat shape for the sketch. Regular polygons and the square are sized by their
 * side; a rectangle by its width and height. All mm.
 */
export type ShapeSpec =
  | { kind: Exclude<PremadeKind, 'square' | 'rectangle'>; side: number }
  | { kind: 'square'; side: number }
  | { kind: 'rectangle'; w: number; h: number };

/** The shortest side a ready-made shape may have in a sketch. */
export const MIN_SHAPE_SIDE = 0.05;

/** The corners (exact, counter-clockwise, bottom-left first) of a shape whose middle is `center`. */
export function shapeCorners(spec: ShapeSpec, center: P2): P2[] {
  let local: P2[];
  if (spec.kind === 'rectangle' || spec.kind === 'square') {
    const w = spec.kind === 'square' ? spec.side : spec.w;
    const h = spec.kind === 'square' ? spec.side : spec.h;
    local = [
      [-w / 2, -h / 2],
      [w / 2, -h / 2],
      [w / 2, h / 2],
      [-w / 2, h / 2],
    ];
  } else {
    const n = cornerCount(spec.kind)!;
    local = regularCorners(n, radiusForSide(n, spec.side), true);
  }
  return local.map(([x, y]) => [center[0] + x, center[1] + y]);
}

/**
 * Put a ready-made shape in the sketch: plain lines with joined ends, a flat bottom edge, and
 * the sizes that say how big it is (every side of a polygon; width and height of a rectangle;
 * both sides of a square). How far it is from the origin is left as a missing size.
 */
export function addPremade(sk: SketchItem, spec: ShapeSpec, center: P2): EditResult {
  const sides = spec.kind === 'rectangle' ? [spec.w, spec.h] : [(spec as { side: number }).side];
  if (!sides.every((v) => Number.isFinite(v) && v >= MIN_SHAPE_SIDE)) {
    return { ok: false, why: 'That shape is too small.' };
  }
  const corners = shapeCorners(spec, center);
  const n = corners.length;
  if (!hasEntityRoom(sk, n)) return { ok: false, why: FULL };
  let s = sk;
  const ids: string[] = [];
  for (const at of corners) {
    const p = ensurePoint(s, { at });
    if (!p)
      return {
        ok: false,
        why: corners.every(
          (c) => Math.abs(c[0]) <= MAX_SKETCH_COORD && Math.abs(c[1]) <= MAX_SKETCH_COORD,
        )
          ? FULL
          : 'That would put part of the sketch too far away.',
      };
    s = p[0];
    ids.push(p[1]);
  }
  if (new Set(ids).size !== n) return { ok: false, why: '' };
  const edge: string[] = [];
  for (let i = 0; i < n; i++) {
    const id = nextId(s, 'e');
    edge.push(id);
    s = { ...s, entities: [...s.entities, { id, t: 'line', a: ids[i]!, b: ids[(i + 1) % n]! }] };
  }
  const flat = spec.kind === 'rectangle' || spec.kind === 'square';
  for (let i = 0; i < (flat ? 4 : 1); i++) {
    const t = i % 2 === 0 ? 'h' : 'v';
    s = { ...s, cons: [...s.cons, { id: nextId(s, 'c'), t, e: edge[i]! }] };
  }
  const sized = (e: string, v: number) => {
    s = { ...s, dims: [...s.dims, { id: nextId(s, 'd'), t: 'len' as const, e, v }] };
  };
  if (spec.kind === 'rectangle') {
    sized(edge[0]!, spec.w);
    sized(edge[1]!, spec.h);
  } else if (spec.kind === 'square') {
    sized(edge[0]!, spec.side);
    sized(edge[1]!, spec.side);
  } else {
    for (const e of edge) sized(e, spec.side);
  }
  if (s.dims.length > MAX_SKETCH_DIMS) return { ok: false, why: FULL };
  return settle(s, edge[0]!);
}

/**
 * The size of a ready-made shape in the sketch, from where it was pressed (`center`) and where
 * the pointer was let go (`pointer`, or null for a plain tap = the default size). Sizes snap to
 * the sketch grid (1/8 in, or 1 mm).
 */
export function planShape(
  kind: PremadeKind,
  center: P2,
  pointer: P2 | null,
  unit: 'in' | 'mm',
): ShapeSpec {
  const g = unit === 'in' ? MM_PER_INCH / 8 : 1;
  const snap = (v: number) => Math.max(g, Math.round(v / g) * g);
  const inch = unit === 'in';
  if (kind === 'rectangle') {
    if (!pointer) return { kind, w: inch ? 1.5 * MM_PER_INCH : 30, h: inch ? MM_PER_INCH : 20 };
    return {
      kind,
      w: snap(2 * Math.abs(pointer[0] - center[0])),
      h: snap(2 * Math.abs(pointer[1] - center[1])),
    };
  }
  if (kind === 'square') {
    if (!pointer) return { kind, side: inch ? MM_PER_INCH : 20 };
    const half = Math.max(Math.abs(pointer[0] - center[0]), Math.abs(pointer[1] - center[1]));
    return { kind, side: snap(2 * half) };
  }
  const n = cornerCount(kind)!;
  const r = pointer ? dist2(pointer, center) : inch ? MM_PER_INCH / 2 : 12;
  return { kind, side: snap(sideForRadius(n, r)) };
}
