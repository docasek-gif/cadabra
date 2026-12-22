// Fix pass 1: letting a shape bend at one corner so a new or changed length can fit.
//
// Why: sizes are applied per axis (`sketchSolve.ts`), and a slanted line whose length is typed
// keeps the angle it was drawn at. So once three sides of an uneven 4-sided shape have a
// length, the drawn angles already decide the fourth side, and a fourth length used to be
// refused ("already set by the other sizes"). A real shape with four lengths can still bend
// at its corners, so that refusal was only the angle assumption talking.
//
// What this does (not a general solver; that is sketchRules.ts, Milestone 11): when the sizes
// clash, look for one corner where two slanted lines that both have a typed length meet. Leave
// those two lengths out for a moment, place everything else by the usual rules, then put the
// corner where the two lengths meet again (where two circles cross, on the same side as before,
// so the shape doesn't flip over). Every typed size is checked again afterwards; if anything
// would not hold, the corner is not used. Of the corners that work, the one that moves the
// drawing least wins.
import { dist2, pointMap } from './sketchGeom';
import { decidedIn, whyLength } from './sketchCons';
import { needsSolver } from './sketchRules';
import { buildGroups, solveSketch } from './sketchSolve';
import { ORIGIN_ID, type P2, type SketchItem, type SkDim, type SkLine } from './teenTypes';

/** Corners tried at most (each costs two quick solves): keeps a huge sketch fast. */
const MAX_TRIES = 200;

type LenDim = Extract<SkDim, { t: 'len' }>;

function hasHV(sk: SketchItem, lineId: string): boolean {
  return sk.cons.some((c) => c.e === lineId && (c.t === 'h' || c.t === 'v'));
}

/** Slanted lines with a typed length, by the points at their ends. */
function hingeLines(sk: SketchItem): Map<string, { line: SkLine; dim: LenDim }[]> {
  const byPoint = new Map<string, { line: SkLine; dim: LenDim }[]>();
  for (const d of sk.dims) {
    if (d.t !== 'len') continue;
    const e = sk.entities.find((x) => x.id === d.e);
    if (!e || e.t !== 'line' || hasHV(sk, e.id)) continue;
    for (const p of [e.a, e.b]) {
      const list = byPoint.get(p) ?? [];
      list.push({ line: e, dim: d });
      byPoint.set(p, list);
    }
  }
  return byPoint;
}

/** Where a circle round `a` (radius ra) meets one round `b` (radius rb), on `near`'s side of a→b. */
export function circlesMeet(a: P2, ra: number, b: P2, rb: number, near: P2): P2 | null {
  const d = dist2(a, b);
  if (d < 1e-9) return null;
  const tol = 1e-9 * Math.max(1, ra + rb);
  if (d > ra + rb + tol || d < Math.abs(ra - rb) - tol) return null;
  const along = (ra * ra - rb * rb + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, ra * ra - along * along));
  const ux = (b[0] - a[0]) / d;
  const uy = (b[1] - a[1]) / d;
  const m: P2 = [a[0] + along * ux, a[1] + along * uy];
  const left: P2 = [m[0] - h * uy, m[1] + h * ux];
  const right: P2 = [m[0] + h * uy, m[1] - h * ux];
  const side = (b[0] - a[0]) * (near[1] - a[1]) - (b[1] - a[1]) * (near[0] - a[0]);
  if (Math.abs(side) <= 1e-9 * d * d) return dist2(left, near) <= dist2(right, near) ? left : right;
  return side > 0 ? left : right;
}

/** Does every typed size and every flat/upright line hold in the stored points? */
export function sizesHold(sk: SketchItem): boolean {
  const pts = pointMap(sk);
  const near = (v: number, want: number) => Math.abs(v - want) <= 1e-6 * Math.max(1, want);
  for (const d of sk.dims) {
    if (d.t === 'dx' || d.t === 'dy') {
      const a = pts.get(d.a);
      const b = pts.get(d.b);
      if (!a || !b) continue;
      const k = d.t === 'dx' ? 0 : 1;
      if (!near(Math.abs(b[k] - a[k]), d.v)) return false;
      continue;
    }
    const e = sk.entities.find((x) => x.id === d.e);
    if (!e) continue;
    if (d.t === 'len') {
      if (e.t !== 'line') continue;
      const a = pts.get(e.a);
      const b = pts.get(e.b);
      if (!a || !b || !near(dist2(a, b), d.v)) return false;
    } else if (e.t !== 'line' && !near(e.r, d.v)) return false;
  }
  for (const c of sk.cons) {
    if (c.t !== 'h' && c.t !== 'v') continue;
    const e = sk.entities.find((x) => x.id === c.e);
    if (!e || e.t !== 'line') continue;
    const a = pts.get(e.a);
    const b = pts.get(e.b);
    if (!a || !b) continue;
    const k = c.t === 'h' ? 1 : 0;
    if (Math.abs(a[k] - b[k]) > 1e-6) return false;
  }
  return true;
}

/**
 * The sketch's sizes clash only because of the angles the lines were drawn at: bend it at one
 * corner so that every typed size holds. Null when no single corner can do it.
 */
export function bendToFit(sk: SketchItem, only?: Set<string>): SketchItem | null {
  const before = pointMap(sk);
  let best: { sketch: SketchItem; cost: number } | null = null;
  let tries = 0;
  for (const [p, list] of hingeLines(sk)) {
    if (p === ORIGIN_ID || list.length < 2 || (only && !only.has(p))) continue;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (++tries > MAX_TRIES) return best?.sketch ?? null;
        const one = list[i]!;
        const two = list[j]!;
        const q1 = one.line.a === p ? one.line.b : one.line.a;
        const q2 = two.line.a === p ? two.line.b : two.line.a;
        if (q1 === q2) continue;
        // Everything else placed by the usual rules, without these two lengths.
        const rest = solveSketch({
          ...sk,
          dims: sk.dims.filter((d) => d !== one.dim && d !== two.dim),
        });
        if (!rest.ok) continue;
        const g = buildGroups(rest.sketch);
        // The corner must be free to move on its own, and the two far ends must stay put
        // relative to each other.
        if (g.x.same(p, ORIGIN_ID) || g.y.same(p, ORIGIN_ID)) continue;
        if (g.x.same(p, q1) || g.x.same(p, q2) || g.y.same(p, q1) || g.y.same(p, q2)) continue;
        if (!g.x.same(q1, q2) || !g.y.same(q1, q2)) continue;
        const pts = pointMap(rest.sketch);
        const P = pts.get(p);
        const A = pts.get(q1);
        const B = pts.get(q2);
        if (!P || !A || !B) continue;
        const to = circlesMeet(A, one.dim.v, B, two.dim.v, P);
        if (!to) continue;
        const dx = to[0] - P[0];
        const dy = to[1] - P[1];
        const [rx] = g.x.find(p);
        const [ry] = g.y.find(p);
        const points = rest.sketch.points.map((q) => ({
          id: q.id,
          x: g.x.find(q.id)[0] === rx ? q.x + dx : q.x,
          y: g.y.find(q.id)[0] === ry ? q.y + dy : q.y,
        }));
        const full = solveSketch({ ...rest.sketch, points, dims: sk.dims });
        if (!full.ok || !sizesHold(full.sketch)) continue;
        let cost = 0;
        for (const q of full.sketch.points) {
          const was = before.get(q.id);
          if (was) cost += Math.hypot(q.x - was[0], q.y - was[1]);
        }
        if (!best || cost < best.cost - 1e-9) best = { sketch: full.sketch, cost };
      }
    }
  }
  return best?.sketch ?? null;
}

/** Why a line's length can't be typed: one plain sentence (the line's length is fixed). */
export function whyFixed(sk: SketchItem, lineId: string): string {
  if (needsSolver(sk)) return whyLength(sk, lineId);
  const hv = sk.cons.find((c) => c.e === lineId && (c.t === 'h' || c.t === 'v'))?.t;
  if (hv === 'h' || hv === 'v')
    return `This line is kept ${hv === 'h' ? 'flat' : 'upright'}, so its length is already set by the other sizes (like the side across from it in a rectangle). Change one of those instead.`;
  return "Both ends of this line are already set by the other sizes, so it can't have a length of its own. Change or remove one of those sizes instead.";
}

/**
 * Could this line (whose length the other sizes decide right now) still get a length of its
 * own by bending the shape? Tried with a length a little longer and a little shorter.
 */
export function canBend(sk: SketchItem, lineId: string): boolean {
  const e = sk.entities.find((x) => x.id === lineId);
  if (!e || e.t !== 'line') return false;
  const pts = pointMap(sk);
  const a = pts.get(e.a);
  const b = pts.get(e.b);
  if (!a || !b) return false;
  const now = dist2(a, b);
  const others = sk.dims.filter((d) => !(d.t === 'len' && d.e === lineId));
  // Milestone 11: with constraints, a line can be sized unless the rules really decide it.
  const free = () =>
    !decidedIn(others.length === sk.dims.length ? sk : { ...sk, dims: others }).length(lineId);
  if (needsSolver(sk)) return free();
  // Only the line's own shape is looked at (quick enough to run after every change). Sizes
  // that tie it to another shape are left out of this test; typing the size still checks
  // everything.
  const one = shapeOnly({ ...sk, dims: others }, shapePoints(sk, lineId));
  for (const f of [1.02, 0.98]) {
    const dims: SkDim[] = [...one.dims, { id: '__try', t: 'len', e: lineId, v: now * f }];
    const direct = solveSketch({ ...one, dims });
    if (direct.ok && sizesHold(direct.sketch)) return true;
    if (bendToFit({ ...one, dims })) return true;
  }
  return free(); // more than one corner has to bend: the Milestone 11 solver can do that
}

/** Only the points, lines, sizes and constraints of one shape. */
function shapeOnly(sk: SketchItem, pts: Set<string>): SketchItem {
  const inside = (p: string) => p === ORIGIN_ID || pts.has(p);
  const entities = sk.entities.filter((e) =>
    e.t === 'circle' ? inside(e.c) : inside(e.a) && inside(e.b),
  );
  const ids = new Set(entities.map((e) => e.id));
  return {
    ...sk,
    points: sk.points.filter((p) => pts.has(p.id)),
    entities,
    cons: sk.cons.filter((c) => !c.e || ids.has(c.e)),
    dims: sk.dims.filter((d) =>
      d.t === 'dx' || d.t === 'dy' ? inside(d.a) && inside(d.b) : ids.has(d.e),
    ),
  };
}

/** The points of the shape an entity belongs to (entities joined at their ends; the origin
 * doesn't join shapes). */
export function shapePoints(sk: SketchItem, entityId: string): Set<string> {
  const ends = (id: string): string[] => {
    const e = sk.entities.find((x) => x.id === id);
    if (!e) return [];
    return e.t === 'circle' ? [e.c] : [e.a, e.b];
  };
  const pts = new Set<string>();
  const seen = new Set<string>([entityId]);
  const todo = [entityId];
  while (todo.length > 0) {
    for (const p of ends(todo.pop()!)) {
      if (pts.has(p)) continue;
      pts.add(p);
      if (p === ORIGIN_ID) continue;
      for (const e of sk.entities) {
        if (seen.has(e.id)) continue;
        if ((e.t === 'circle' ? [e.c] : [e.a, e.b]).includes(p)) {
          seen.add(e.id);
          todo.push(e.id);
        }
      }
    }
  }
  return pts;
}
