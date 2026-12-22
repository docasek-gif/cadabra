// Milestone 11: light sketch constraints (parallel, perpendicular, equal length, angles), and
// the small solver behind them.
//
// When it is used: only for sketches that have one of the new constraints (`needsSolver`), when
// a constraint is being added, and as a last try where the older per-axis rules
// (`sketchSolve.ts`) would refuse a length. Sketches with only sizes and flat/upright lines keep
// using the older rules, so they behave exactly as before.
//
// How it works: every size and constraint is one equation ("this length minus 40 = 0"). The
// solver starts from the drawing as it is and takes the smallest steps that make every
// equation hold (Newton steps of least length, with damping). Big changes are made in several
// small stages, so the shape follows along instead of jumping to a mirrored answer. There is
// no randomness: the same edit always gives the same result.
//
// On top of the equations there are wishes, tried from strict to loose: lines whose length is
// sized keep the direction they were drawn at, the line picked first stays and the second one
// turns, a turned line keeps its length. A result is only used when every equation holds and
// the shape didn't collapse, flip over or cross itself; otherwise nothing changes.
import { dist2, pointMap, type PointMap } from './sketchGeom';
import {
  ORIGIN_ID,
  type P2,
  type SketchItem,
  type SkConstraint,
  type SkDim,
  type SkLine,
} from './teenTypes';

/** The constraint kinds the older per-axis rules can't express. */
export type RuleKind = 'par' | 'perp' | 'eq' | 'ang';
const RULE_KINDS: readonly string[] = ['par', 'perp', 'eq', 'ang'];
export const isRuleKind = (t: string): t is RuleKind => RULE_KINDS.includes(t);

/** Shortest line a solved sketch may have (same as MIN_SKETCH_LEN in sketchSolve.ts). */
const MIN_LEN = 0.01;
const MAX_COORD = 5000;
/** How exactly a solved equation must hold (mm; angles are scaled to mm at the line's end). */
const SOLVED = 1e-9;
/** What still counts as holding after the numbers are rounded for the file. */
const HOLDS = 1e-6;
/** A stored constraint farther off than this was broken by an app that doesn't know it. */
const STALE = 1e-3;

const wrap = (a: number) => {
  let x = a % (2 * Math.PI);
  if (x > Math.PI) x -= 2 * Math.PI;
  if (x <= -Math.PI) x += 2 * Math.PI;
  return x;
};
const RAD = Math.PI / 180;

export function lineMap(sk: SketchItem): Map<string, SkLine> {
  const m = new Map<string, SkLine>();
  for (const e of sk.entities) if (e.t === 'line') m.set(e.id, e);
  return m;
}

/** Is this a constraint the solver knows, pointing at real lines? */
export function usableCon(c: SkConstraint, lines: Map<string, SkLine>): boolean {
  if (!c.e || !lines.has(c.e)) return false;
  if (c.t === 'h' || c.t === 'v') return true;
  if (c.t === 'ang') {
    if (!(typeof c.v === 'number' && c.v > 0 && c.v < 180)) return false;
    return c.f === undefined || (c.f !== c.e && lines.has(c.f));
  }
  return isRuleKind(c.t) && !!c.f && c.f !== c.e && lines.has(c.f);
}

export function needsSolver(sk: SketchItem): boolean {
  if (!sk.cons.some((c) => isRuleKind(c.t))) return false;
  const lines = lineMap(sk);
  return sk.cons.some((c) => isRuleKind(c.t) && usableCon(c, lines));
}

// --- Equations --------------------------------------------------------------------------

/** One equation. Point numbers are indexes; -1 is the origin (which never moves). */
type Eq =
  | { t: 'axis'; k: 0 | 1; a: number; b: number; s: number; v: number }
  | { t: 'len'; a: number; b: number; v: number }
  | { t: 'eq'; a: number; b: number; c: number; d: number }
  /** Direction of c→d minus direction of a→b (or of a→b alone when c < -1) = to. */
  | { t: 'turn'; a: number; b: number; c: number; d: number; to: number; l: number }
  | { t: 'pos'; k: 0 | 1; a: number; v: number };

interface Row {
  /** The size's or constraint's id; '' for a wish. */
  id: string;
  q: Eq;
}

const NONE = -2;

class Sys {
  readonly ids: string[];
  readonly index: Map<string, number>;
  readonly x: Float64Array;
  readonly lines: Map<string, SkLine>;
  constructor(readonly sk: SketchItem) {
    this.ids = sk.points.map((p) => p.id);
    this.index = new Map(this.ids.map((id, i) => [id, i]));
    this.index.set(ORIGIN_ID, -1);
    this.x = new Float64Array(this.ids.length * 2);
    sk.points.forEach((p, i) => {
      this.x[2 * i] = p.x;
      this.x[2 * i + 1] = p.y;
    });
    this.lines = lineMap(sk);
  }
  ends(line: string): [number, number] | null {
    const l = this.lines.get(line);
    if (!l) return null;
    const a = this.index.get(l.a);
    const b = this.index.get(l.b);
    return a === undefined || b === undefined || a === b ? null : [a, b];
  }
}

const at = (x: Float64Array, i: number, k: 0 | 1) => (i < 0 ? 0 : x[2 * i + k]!);
const dirOf = (x: Float64Array, a: number, b: number) =>
  Math.atan2(at(x, b, 1) - at(x, a, 1), at(x, b, 0) - at(x, a, 0));
const lenOf = (x: Float64Array, a: number, b: number) =>
  Math.hypot(at(x, b, 0) - at(x, a, 0), at(x, b, 1) - at(x, a, 1));

function resid(q: Eq, x: Float64Array): number {
  switch (q.t) {
    case 'axis':
      return q.s * (at(x, q.b, q.k) - at(x, q.a, q.k)) - q.v;
    case 'len':
      return lenOf(x, q.a, q.b) - q.v;
    case 'eq':
      return lenOf(x, q.c, q.d) - lenOf(x, q.a, q.b);
    case 'turn': {
      const one = dirOf(x, q.a, q.b);
      const now = q.c === NONE ? one : dirOf(x, q.c, q.d) - one;
      return wrap(now - q.to) * q.l;
    }
    case 'pos':
      return at(x, q.a, q.k) - q.v;
  }
}

/** The equation's gradient as [variable, value] pairs (a variable may come more than once). */
function grad(q: Eq, x: Float64Array): [number, number][] {
  const out: [number, number][] = [];
  const add = (i: number, k: 0 | 1, v: number) => {
    if (i >= 0 && v !== 0) out.push([2 * i + k, v]);
  };
  const len = (a: number, b: number, s: number) => {
    const l = lenOf(x, a, b) || 1e-12;
    for (const k of [0, 1] as const) {
      const u = (s * (at(x, b, k) - at(x, a, k))) / l;
      add(b, k, u);
      add(a, k, -u);
    }
  };
  const dir = (a: number, b: number, s: number) => {
    const dx = at(x, b, 0) - at(x, a, 0);
    const dy = at(x, b, 1) - at(x, a, 1);
    const l2 = dx * dx + dy * dy || 1e-24;
    add(b, 0, (-s * dy) / l2);
    add(b, 1, (s * dx) / l2);
    add(a, 0, (s * dy) / l2);
    add(a, 1, (-s * dx) / l2);
  };
  if (q.t === 'axis') {
    add(q.b, q.k, q.s);
    add(q.a, q.k, -q.s);
  } else if (q.t === 'len') len(q.a, q.b, 1);
  else if (q.t === 'eq') {
    len(q.c, q.d, 1);
    len(q.a, q.b, -1);
  } else if (q.t === 'turn') {
    if (q.c === NONE) dir(q.a, q.b, q.l);
    else {
      dir(q.c, q.d, q.l);
      dir(q.a, q.b, -q.l);
    }
  } else add(q.a, q.k, 1);
  return out;
}

const pointsOf = (q: Eq): number[] =>
  q.t === 'pos'
    ? [q.a]
    : q.t === 'eq' || (q.t === 'turn' && q.c !== NONE)
      ? [q.a, q.b, q.c, q.d]
      : [q.a, q.b];

/** The nearest of the directions `to` or the opposite one (a line has no front end). */
const nearest = (now: number, to: number) =>
  Math.abs(wrap(now - to)) <= Math.PI / 2 + 1e-12 ? to : wrap(to + Math.PI);

/** The equation of one constraint, aimed at the answer nearest to how the lines are now. */
function conRow(s: Sys, c: SkConstraint): Row | null {
  if (!usableCon(c, s.lines)) return null;
  const e = s.ends(c.e!);
  const f = c.f !== undefined ? s.ends(c.f) : null;
  if (!e || (c.f !== undefined && !f)) return null;
  const x = s.x;
  const [a, b] = e;
  const le = lenOf(x, a, b);
  if (c.t === 'h' || c.t === 'v') {
    const now = dirOf(x, a, b);
    const to = nearest(now, c.t === 'h' ? 0 : Math.PI / 2);
    // Far off: turn the line. Close: the plain "same height" rule (exact, same as the older one).
    if (Math.abs(wrap(now - to)) > 1e-3)
      return { id: c.id, q: { t: 'turn', a, b, c: NONE, d: NONE, to, l: le } };
    return { id: c.id, q: { t: 'axis', k: c.t === 'h' ? 1 : 0, a, b, s: 1, v: 0 } };
  }
  if (c.t === 'ang' && !f) {
    const now = wrap(dirOf(x, a, b) + (c.r ? Math.PI : 0));
    const to = wrap((now < 0 ? -1 : 1) * c.v! * RAD - (c.r ? Math.PI : 0));
    return { id: c.id, q: { t: 'turn', a, b, c: NONE, d: NONE, to, l: le } };
  }
  const [p, q] = f!;
  if (c.t === 'eq') return { id: c.id, q: { t: 'eq', a, b, c: p, d: q } };
  const now = wrap(dirOf(x, p, q) - dirOf(x, a, b));
  const l = Math.min(le, lenOf(x, p, q));
  let to: number;
  if (c.t === 'par') to = nearest(now, 0);
  else if (c.t === 'perp') to = now < 0 ? -Math.PI / 2 : Math.PI / 2;
  else {
    const turned = wrap(now + (c.r ? Math.PI : 0));
    to = wrap((turned < 0 ? -1 : 1) * c.v! * RAD - (c.r ? Math.PI : 0));
  }
  return { id: c.id, q: { t: 'turn', a, b, c: p, d: q, to, l } };
}

function dimRow(s: Sys, d: SkDim): Row | null {
  if (d.t === 'r') return null;
  if (d.t === 'len') {
    const e = s.ends(d.e);
    return e && { id: d.id, q: { t: 'len', a: e[0], b: e[1], v: d.v } };
  }
  const a = s.index.get(d.a);
  const b = s.index.get(d.b);
  if (a === undefined || b === undefined || a === b) return null;
  const k = d.t === 'dx' ? 0 : 1;
  const sign = at(s.x, b, k) - at(s.x, a, k) < 0 ? -1 : 1;
  return { id: d.id, q: { t: 'axis', k, a, b, s: sign, v: d.v } };
}

/** Every size and constraint as an equation. */
function hardRows(s: Sys): Row[] {
  const out: Row[] = [];
  for (const c of s.sk.cons) {
    const r = conRow(s, c);
    if (r) out.push(r);
  }
  for (const d of s.sk.dims) {
    const r = dimRow(s, d);
    if (r) out.push(r);
  }
  return out;
}

/** Slanted lines whose length is a typed size (their own, or an equal line's). */
function sizedSlanted(sk: SketchItem): Set<string> {
  const sized = new Set<string>();
  for (const d of sk.dims) if (d.t === 'len') sized.add(d.e);
  const eq = sk.cons.filter((c) => c.t === 'eq' && c.e && c.f);
  for (let again = true; again;) {
    again = false;
    for (const c of eq) {
      const [a, b] = [sized.has(c.e!), sized.has(c.f!)];
      if (a !== b) {
        sized.add(a ? c.f! : c.e!);
        again = true;
      }
    }
  }
  for (const c of sk.cons) if ((c.t === 'h' || c.t === 'v') && c.e) sized.delete(c.e);
  return sized;
}

function keepDir(s: Sys, line: string): Row | null {
  const e = s.ends(line);
  if (!e) return null;
  const [a, b] = e;
  const q: Eq = {
    t: 'turn',
    a,
    b,
    c: NONE,
    d: NONE,
    to: dirOf(s.x, a, b),
    l: lenOf(s.x, a, b),
  };
  return { id: '', q };
}

// --- The solver -------------------------------------------------------------------------

/** Rows joined by the points they share, each with its own small list of variables. */
function split(rows: Row[], n: number): Row[][] {
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  for (const r of rows) {
    const ps = pointsOf(r.q).filter((p) => p >= 0);
    for (const p of ps) parent[find(p)] = find(ps[0]!);
  }
  const groups = new Map<number, Row[]>();
  for (const r of rows) {
    const p = pointsOf(r.q).find((i) => i >= 0);
    if (p === undefined) continue;
    const g = find(p);
    const list = groups.get(g);
    if (list) list.push(r);
    else groups.set(g, [r]);
  }
  return [...groups.values()];
}

/** Solve (A + damping) y = r for a symmetric A, in place. False when it can't be done. */
function cholesky(A: Float64Array, m: number, y: Float64Array): boolean {
  for (let j = 0; j < m; j++) {
    const Rj = j * m;
    let d = A[Rj + j]!;
    for (let k = 0; k < j; k++) d -= A[Rj + k]! * A[Rj + k]!;
    if (!(d > 0)) return false;
    d = Math.sqrt(d);
    A[Rj + j] = d;
    for (let i = j + 1; i < m; i++) {
      const Ri = i * m;
      let v = A[Ri + j]!;
      for (let k = 0; k < j; k++) v -= A[Ri + k]! * A[Rj + k]!;
      A[Ri + j] = v / d;
    }
  }
  for (let i = 0; i < m; i++) {
    let v = y[i]!;
    for (let k = 0; k < i; k++) v -= A[i * m + k]! * y[k]!;
    y[i] = v / A[i * m + i]!;
  }
  for (let i = m - 1; i >= 0; i--) {
    let v = y[i]!;
    for (let k = i + 1; k < m; k++) v -= A[k * m + i]! * y[k]!;
    y[i] = v / A[i * m + i]!;
  }
  return true;
}

/** Newton steps of least length (damped) until every residual equals `left`. */
function relax(rows: Row[], x: Float64Array, left: Float64Array, tries: number): number {
  const m = rows.length;
  const r = new Float64Array(m);
  const A = new Float64Array(m * m);
  const y = new Float64Array(m);
  const measure = (into: Float64Array, px: Float64Array) => {
    let c = 0;
    for (let i = 0; i < m; i++) {
      const v = resid(rows[i]!.q, px) - left[i]!;
      into[i] = v;
      c += v * v;
    }
    return c;
  };
  let cost = measure(r, x);
  let lambda = 1e-12;
  const next = new Float64Array(x.length);
  const rn = new Float64Array(m);
  for (let it = 0; it < tries && cost > SOLVED * SOLVED * 0.01; it++) {
    const g = rows.map((row) => grad(row.q, x));
    // J·Jᵀ, through the variables each row uses.
    const byVar = new Map<number, [number, number][]>();
    g.forEach((list, i) => {
      for (const [v, c] of list) {
        const l = byVar.get(v);
        if (l) l.push([i, c]);
        else byVar.set(v, [[i, c]]);
      }
    });
    const base = new Float64Array(m * m);
    for (const l of byVar.values())
      for (const [i, a] of l) for (const [j, b] of l) if (j <= i) base[i * m + j]! += a * b;
    let moved = false;
    for (let guard = 0; guard < 12; guard++) {
      A.set(base);
      for (let i = 0; i < m; i++) A[i * m + i]! += lambda * (1 + base[i * m + i]!);
      y.set(r);
      if (cholesky(A, m, y)) {
        next.set(x);
        g.forEach((list, i) => {
          for (const [v, c] of list) next[v]! -= c * y[i]!;
        });
        const cn = measure(rn, next);
        if (cn < cost) {
          const slow = cn > cost * 0.9999;
          x.set(next);
          r.set(rn);
          cost = cn;
          lambda = Math.max(lambda / 10, 1e-12);
          moved = !slow;
          break;
        }
      }
      lambda = Math.max(lambda * 10, 1e-9);
      if (lambda > 1e6) break;
    }
    if (!moved) break;
  }
  let worst = 0;
  for (let i = 0; i < m; i++) worst = Math.max(worst, Math.abs(r[i]!));
  return worst;
}

/** Make every row hold, changing `x`. Groups that already hold are left exactly as they are. */
function solveRows(rows: Row[], x: Float64Array): boolean {
  for (const part of split(rows, x.length / 2)) {
    const start = part.map((r) => resid(r.q, x));
    if (start.every((v) => Math.abs(v) <= SOLVED)) continue;
    // Big changes in small stages, so the shape follows instead of jumping.
    let far = 0;
    part.forEach((r, i) => {
      const q = r.q;
      const size =
        q.t === 'turn' ? q.l * 0.3 : q.t === 'pos' ? Infinity : 0.4 * Math.max(1, sizeOf(q, x));
      far = Math.max(far, Math.abs(start[i]!) / size);
    });
    const stages = Math.min(12, Math.max(1, Math.ceil(far)));
    const left = new Float64Array(part.length);
    let worst = Infinity;
    for (let k = 1; k <= stages; k++) {
      for (let i = 0; i < part.length; i++) left[i] = start[i]! * (1 - k / stages);
      worst = relax(part, x, left, k < stages ? 6 : 60);
    }
    if (!(worst <= 1e-8)) return false;
  }
  return true;
}

const sizeOf = (q: Eq, x: Float64Array) =>
  q.t === 'eq' ? Math.min(lenOf(x, q.a, q.b), lenOf(x, q.c, q.d)) : lenOf(x, q.a, pointsOf(q)[1]!);

/**
 * Slide every part that isn't tied to the origin back, so its earliest point is where it was
 * (the older rules do the same: a shape grows away from its first corner).
 */
function anchor(rows: Row[], x: Float64Array, x0: Float64Array) {
  const n = x.length / 2;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const pairs = (q: Eq): [number, number][] =>
    q.t === 'pos'
      ? []
      : q.t === 'eq' || (q.t === 'turn' && q.c !== NONE)
        ? [
            [q.a, q.b],
            [q.c, q.d],
          ]
        : [[q.a, q.b]];
  for (const r of rows)
    for (const [a, b] of pairs(r.q)) if (a >= 0 && b >= 0) parent[find(a)] = find(b);
  const tied = [new Set<number>(), new Set<number>()];
  for (const r of rows)
    for (const [a, b] of pairs(r.q)) {
      const p = a < 0 ? b : b < 0 ? a : -1;
      if (p < 0) continue;
      for (const k of [0, 1] as const) if (r.q.t !== 'axis' || r.q.k === k) tied[k]!.add(find(p));
    }
  const first = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const g = find(i);
    if (!first.has(g)) first.set(g, i);
  }
  const by = new Map([...first].map(([g, i]) => [g, [x[2 * i]!, x[2 * i + 1]!, i] as const]));
  for (let i = 0; i < n; i++) {
    const g = find(i);
    const f = by.get(g)!;
    for (const k of [0, 1] as const)
      if (!tied[k]!.has(g)) x[2 * i + k]! += x0[2 * f[2] + k]! - f[k];
  }
}

// --- Is the result still the same kind of shape? --------------------------------------------

const cross2 = (o: P2, a: P2, b: P2) =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const crosses = (a: P2, b: P2, c: P2, d: P2) =>
  cross2(a, b, c) * cross2(a, b, d) < 0 && cross2(c, d, a) * cross2(c, d, b) < 0;

/** Lines and arcs joined at their ends, as groups (the origin joins only what else is joined). */
function joinedShapes(sk: SketchItem) {
  const edges = sk.entities.filter((e) => e.t !== 'circle');
  const parent = new Map<string, string>();
  const find = (i: string): string => {
    const p = parent.get(i) ?? i;
    if (p === i) return i;
    const r = find(p);
    parent.set(i, r);
    return r;
  };
  for (const e of edges)
    if (e.a !== ORIGIN_ID && e.b !== ORIGIN_ID) parent.set(find(e.a), find(e.b));
  const groups = new Map<string, typeof edges>();
  for (const e of edges) {
    const g = find(e.a === ORIGIN_ID ? e.b : e.a);
    groups.set(g, [...(groups.get(g) ?? []), e]);
  }
  return [...groups.values()];
}

/** Twice the signed area of a closed loop (straight between its corners); null if not one loop. */
function loopArea(edges: { a: string; b: string }[], pts: PointMap): number | null {
  if (edges.length < 2) return null;
  const by = new Map<string, number[]>();
  edges.forEach((e, i) => {
    for (const p of [e.a, e.b]) by.set(p, [...(by.get(p) ?? []), i]);
  });
  for (const l of by.values()) if (l.length !== 2) return null;
  let sum = 0;
  let cur = 0;
  let p = edges[0]!.a;
  for (let i = 0; i < edges.length; i++) {
    const e = edges[cur]!;
    const q = e.a === p ? e.b : e.a;
    const P = pts.get(p)!;
    const Q = pts.get(q)!;
    sum += P[0] * Q[1] - P[1] * Q[0];
    const [one, two] = by.get(q)!;
    cur = one === cur ? two! : one!;
    p = q;
  }
  return p === edges[0]!.a ? sum : null;
}

/** Did a shape flip over, fold shut or start to cross itself? */
function spoiled(sk: SketchItem, was: PointMap, now: PointMap): boolean {
  for (const shape of joinedShapes(sk)) {
    if (!shape.some((e) => [e.a, e.b].some((p) => dist2(was.get(p)!, now.get(p)!) > 1e-9)))
      continue;
    const a0 = loopArea(shape, was);
    const a1 = loopArea(shape, now);
    if (a0 !== null && a1 !== null && Math.abs(a0) > 1e-6 && a0 * a1 <= 0) return true;
    const segs = shape.filter((e) => e.t === 'line');
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i]!;
      const [A, B, a, b] = [now.get(s.a)!, now.get(s.b)!, was.get(s.a)!, was.get(s.b)!];
      for (let j = i + 1; j < segs.length; j++) {
        const t = segs[j]!;
        const share = [t.a, t.b].find((p) => p === s.a || p === s.b);
        if (share !== undefined) {
          const folded = (m: PointMap) => {
            const o = m.get(share)!;
            const p = m.get(s.a === share ? s.b : s.a)!;
            const q = m.get(t.a === share ? t.b : t.a)!;
            const dot = (p[0] - o[0]) * (q[0] - o[0]) + (p[1] - o[1]) * (q[1] - o[1]);
            return dot > 0 && Math.abs(cross2(o, p, q)) < 0.005 * dot;
          };
          if (folded(now) && !folded(was)) return true;
          continue;
        }
        const [C, D] = [now.get(t.a)!, now.get(t.b)!];
        if (crosses(A, B, C, D) && !crosses(a, b, was.get(t.a)!, was.get(t.b)!)) return true;
      }
    }
  }
  return false;
}

// --- Placing the points -----------------------------------------------------------------------

export type RuleFailure = 'conflict' | 'short' | 'far' | 'spoiled';
export type Placed = { ok: true; points: PointMap } | { ok: false; reason: RuleFailure };

/** Round off floating-point dust (1e-9 mm), like the older rules do. */
const tidyNumber = (v: number) => {
  const r = Math.round(v * 1e9) / 1e9;
  return Object.is(r, -0) ? 0 : r;
};

function toMap(s: Sys, x: Float64Array): PointMap {
  const m: PointMap = new Map([[ORIGIN_ID, [0, 0]]]);
  s.ids.forEach((id, i) => m.set(id, [tidyNumber(x[2 * i]!), tidyNumber(x[2 * i + 1]!)]));
  return m;
}

/** Check a solved drawing: finite, near enough, nothing shrunk to nothing, every rule holds. */
function verdict(s: Sys, x: Float64Array, now: PointMap): RuleFailure | null {
  for (const v of x) {
    if (!Number.isFinite(v)) return 'conflict';
    if (Math.abs(v) > MAX_COORD) return 'far';
  }
  for (const e of s.sk.entities) {
    if (e.t === 'circle') continue;
    if (dist2(now.get(e.a)!, now.get(e.b)!) < MIN_LEN) return 'short';
  }
  return ruleErrors({ ...s.sk, points: placedPoints(s.sk, now) }).some((r) => r.off > HOLDS)
    ? 'conflict'
    : null;
}

const placedPoints = (sk: SketchItem, m: PointMap) =>
  sk.points.map((p) => ({ id: p.id, x: m.get(p.id)![0], y: m.get(p.id)![1] }));

/** Lines that turn together: joined by parallel, perpendicular and angle constraints. */
function turnsWith(sk: SketchItem, start: Iterable<string>, without: Set<string>): Set<string> {
  const out = new Set(start);
  for (let again = true; again;) {
    again = false;
    for (const c of sk.cons) {
      if (!c.e || !c.f || without.has(c.id) || (c.t !== 'par' && c.t !== 'perp' && c.t !== 'ang'))
        continue;
      if (out.has(c.e) !== out.has(c.f)) {
        out.add(c.e);
        out.add(c.f);
        again = true;
      }
    }
  }
  return out;
}

interface Wish {
  dirs: Iterable<string>;
  lens?: Iterable<string>;
  /** Turn as one piece: these lines keep their angle to the first of them. */
  together?: string[];
}

/** What to try, from "change as little of the look as possible" to "whatever fits". */
function wishes(s: Sys, hard: Row[]): Wish[] {
  const sized = sizedSlanted(s.sk);
  const off = new Set(hard.filter((r) => Math.abs(resid(r.q, s.x)) > HOLDS).map((r) => r.id));
  const turning = s.sk.cons.filter((c) => off.has(c.id) && c.t !== 'eq');
  const lens = new Set<string>();
  for (const c of s.sk.cons) if (off.has(c.id) && c.t === 'eq') lens.add(c.e!);
  if (turning.length === 0 && lens.size === 0) return [{ dirs: sized }, { dirs: [] }];
  const first = turning.filter((c) => c.f).map((c) => c.e!);
  const second = turning.map((c) => c.f ?? c.e!);
  const turned = turnsWith(s.sk, second, off);
  const both = turnsWith(s.sk, [...second, ...first], new Set());
  const stay = turnsWith(s.sk, first, off);
  const dirs = new Set([...sized, ...stay].filter((l) => !turned.has(l)));
  for (const l of [...turned]) if (!sized.has(l)) lens.add(l);
  const out: Wish[] = [{ dirs, lens }, { dirs }];
  for (const l of second) {
    // The whole shape turns with the line (a sized shape keeps its look).
    const shape = joinedShapes(s.sk).find((g) => g.some((e) => e.id === l));
    const rest = (shape ?? []).filter((e) => e.t === 'line' && e.id !== l).map((e) => e.id);
    if (rest.length === 0) continue;
    const together = [l, ...rest];
    out.push({ dirs: [], together, lens: together }, { dirs: [], together });
  }
  out.push({ dirs: [...sized].filter((l) => !both.has(l)) }, { dirs: [] });
  return out;
}

function wishRows(s: Sys, w: Wish): Row[] {
  const rows: Row[] = [];
  for (const l of w.dirs) {
    const r = keepDir(s, l);
    if (r) rows.push(r);
  }
  for (const l of w.lens ?? []) {
    const e = s.ends(l);
    if (e) rows.push({ id: '', q: { t: 'len', a: e[0], b: e[1], v: lenOf(s.x, e[0], e[1]) } });
  }
  const [lead, ...rest] = w.together ?? [];
  const L = lead ? s.ends(lead) : null;
  if (L)
    for (const l of rest) {
      const e = s.ends(l);
      if (!e) continue;
      const to = wrap(dirOf(s.x, e[0], e[1]) - dirOf(s.x, L[0], L[1]));
      const size = Math.min(lenOf(s.x, L[0], L[1]), lenOf(s.x, e[0], e[1]));
      rows.push({ id: '', q: { t: 'turn', a: L[0], b: L[1], c: e[0], d: e[1], to, l: size } });
    }
  return rows;
}

/** One try: the hard rows plus some wishes. The rows are aimed again near the answer (so a
 * line that had to turn far ends exactly flat), then checked. */
function attempt(s: Sys, hard: Row[], soft: Row[], slide: boolean): Float64Array | null {
  const x = Float64Array.from(s.x);
  const rows = [...hard, ...soft];
  if (!solveRows(rows, x)) return null;
  const near = new Sys({ ...s.sk, points: placedPoints(s.sk, toMap(s, x)) });
  const ids = new Set(hard.map((r) => r.id));
  const again = hardRows(near).filter((r) => ids.has(r.id));
  if (!solveRows(again, x)) return null;
  if (slide) anchor([...again, ...soft], x, s.x);
  return x;
}

/**
 * Move the points so that every size and constraint holds, changing the look as little as
 * possible. `strict`: only if every sized line can keep the direction it was drawn at.
 */
export function placeByRules(sk: SketchItem, strict = false): Placed {
  const s = new Sys(sk);
  const hard = hardRows(s);
  const was = pointMap(sk);
  if (hard.every((r) => Math.abs(resid(r.q, s.x)) <= 1e-8)) return { ok: true, points: was };
  let why: RuleFailure = 'conflict';
  for (const w of strict ? wishes(s, hard).slice(0, 1) : wishes(s, hard)) {
    const x = attempt(s, hard, wishRows(s, w), true);
    if (!x) continue;
    const now = toMap(s, x);
    const bad = verdict(s, x, now) ?? (spoiled(sk, was, now) ? 'spoiled' : null);
    if (!bad) return { ok: true, points: now };
    if (why === 'conflict') why = bad;
  }
  return { ok: false, reason: why };
}

/** Drag a point: it goes to `to` if the rules let it, else only across or only up/down. */
export function dragByRules(sk: SketchItem, id: string, to: P2): PointMap | null {
  const s = new Sys(sk);
  const i = s.index.get(id);
  if (i === undefined || i < 0) return null;
  const hard = hardRows(s);
  const keep = wishRows(s, { dirs: sizedSlanted(sk) });
  const pin = (k: 0 | 1): Row => ({ id: '', q: { t: 'pos', k, a: i, v: to[k] } });
  const run = (pins: Row[]): { map: PointMap; d: number } | null => {
    const x = Float64Array.from(s.x);
    if (!solveRows([...hard, ...keep, ...pins], x)) return null;
    const map = toMap(s, x);
    if (verdict(s, x, map)) return null;
    return { map, d: dist2(map.get(id)!, to) };
  };
  const both = run([pin(0), pin(1)]);
  if (both) return both.map;
  const here = dist2(was(s, i), to);
  const best = [run([pin(0)]), run([pin(1)])]
    .filter((r) => r !== null && r.d < here - 1e-9)
    .sort((a, b) => a!.d - b!.d)[0];
  return best?.map ?? null;
}
const was = (s: Sys, i: number): P2 => [s.x[2 * i]!, s.x[2 * i + 1]!];

/** How far each size and constraint is from holding (mm). */
export function ruleErrors(sk: SketchItem): { id: string; off: number }[] {
  const s = new Sys(sk);
  return hardRows(s).map((r) => ({ id: r.id, off: Math.abs(resid(r.q, s.x)) }));
}

/**
 * Leave out new-style constraints that the stored drawing doesn't follow. That only happens
 * when an older Cadabra (which keeps them but doesn't know them) changed the sketch: what was
 * drawn there wins, and nothing moves by itself.
 */
export function withoutStale(sk: SketchItem): SketchItem {
  if (!sk.cons.some((c) => isRuleKind(c.t))) return sk;
  const off = new Set(
    ruleErrors(sk)
      .filter((r) => r.off > STALE)
      .map((r) => r.id),
  );
  const lines = lineMap(sk);
  const cons = sk.cons.filter((c) => !isRuleKind(c.t) || (usableCon(c, lines) && !off.has(c.id)));
  return cons.length === sk.cons.length ? sk : { ...sk, cons };
}

/** Could these sizes and constraints (by id) hold together, starting from this drawing? */
export function canHold(sk: SketchItem, ids: Set<string>): boolean {
  const s = new Sys(sk);
  const x = attempt(
    s,
    hardRows(s).filter((r) => ids.has(r.id)),
    [],
    false,
  );
  if (!x) return false;
  const now = toMap(s, x);
  return sk.entities.every(
    (e) => e.t === 'circle' || dist2(now.get(e.a)!, now.get(e.b)!) >= MIN_LEN,
  );
}

// --- What is decided, and by what ----------------------------------------------------------------

const TINY = 1e-7;

/** The rows of one group, reduced so that questions like "is this decided?" are quick. */
class Span {
  private readonly rows: { pivot: number; v: Float64Array; by: Float64Array }[] = [];
  constructor(
    readonly vars: Map<number, number>,
    readonly source: Row[],
    x: Float64Array,
  ) {
    source.forEach((r, i) => {
      const by = new Float64Array(source.length);
      by[i] = 1;
      const v = this.dense(grad(r.q, x), by);
      if (v) this.insert(v, by);
    });
  }
  get rank() {
    return this.rows.length;
  }
  /** As a unit vector over this group's variables; null if it uses a variable outside it. */
  dense(g: [number, number][], by?: Float64Array): Float64Array | null {
    const v = new Float64Array(this.vars.size);
    for (const [i, c] of g) {
      const k = this.vars.get(i);
      if (k === undefined) return null;
      v[k]! += c;
    }
    const n = Math.hypot(...v);
    if (n < 1e-12) return v;
    for (let i = 0; i < v.length; i++) v[i]! /= n;
    if (by) for (let i = 0; i < by.length; i++) by[i]! /= n;
    return v;
  }
  private reduce(v: Float64Array, by?: Float64Array) {
    for (const r of this.rows) {
      const c = v[r.pivot]!;
      if (c === 0) continue;
      for (let i = 0; i < v.length; i++) v[i]! -= c * r.v[i]!;
      if (by) for (let i = 0; i < by.length; i++) by[i]! -= c * r.by[i]!;
      v[r.pivot] = 0;
    }
  }
  private insert(v: Float64Array, by: Float64Array) {
    this.reduce(v, by);
    let pivot = 0;
    for (let i = 1; i < v.length; i++) if (Math.abs(v[i]!) > Math.abs(v[pivot]!)) pivot = i;
    const p = v[pivot] ?? 0;
    if (Math.abs(p) < TINY) return;
    for (let i = 0; i < v.length; i++) v[i]! /= p;
    for (let i = 0; i < by.length; i++) by[i]! /= p;
    for (const r of this.rows) {
      const c = r.v[pivot]!;
      if (c === 0) continue;
      for (let i = 0; i < v.length; i++) r.v[i]! -= c * v[i]!;
      for (let i = 0; i < by.length; i++) r.by[i]! -= c * by[i]!;
      r.v[pivot] = 0;
    }
    this.rows.push({ pivot, v, by });
  }
  has(g: [number, number][]): boolean {
    if (g.length === 0) return true;
    const v = this.dense(g);
    if (!v) return false;
    this.reduce(v);
    return v.every((c) => Math.abs(c) < TINY * 10);
  }
  /** The sizes and constraints that together decide this one. */
  because(g: [number, number][]): string[] {
    const v = this.dense(g);
    if (!v) return [];
    const by = new Float64Array(this.source.length);
    this.reduce(v, by);
    return this.source.filter((r, i) => r.id && Math.abs(by[i]!) > 1e-6).map((r) => r.id);
  }
}

/** Everything the rules decide in a drawing. `keep`: sized slanted lines keep their direction. */
export class Decided {
  private readonly s: Sys;
  private readonly spans: Span[] = [];
  private readonly at = new Map<number, Span>();
  constructor(sk: SketchItem, keep: boolean) {
    const s = (this.s = new Sys(sk));
    const rows = hardRows(s);
    if (keep) rows.push(...wishRows(s, { dirs: sizedSlanted(sk) }));
    for (const part of split(rows, s.ids.length)) {
      const vars = new Map<number, number>();
      for (const r of part)
        for (const p of pointsOf(r.q)) {
          if (p < 0 || vars.has(2 * p)) continue;
          vars.set(2 * p, vars.size);
          vars.set(2 * p + 1, vars.size);
        }
      const span = new Span(vars, part, s.x);
      this.spans.push(span);
      for (const v of vars.keys()) this.at.set(v, span);
    }
  }
  /** How many numbers are still free among these points. */
  free(points: Iterable<string>): number {
    let n = 0;
    const seen = new Set<Span>();
    for (const id of points) {
      const i = this.s.index.get(id);
      if (i === undefined || i < 0) continue;
      const span = this.at.get(2 * i);
      if (!span) n += 2;
      else if (!seen.has(span)) {
        seen.add(span);
        n += span.vars.size - span.rank;
      }
    }
    return n;
  }
  private span(g: [number, number][]) {
    return g.length ? this.at.get(g[0]![0]) : undefined;
  }
  private knows(g: [number, number][]) {
    return g.length === 0 || (this.span(g)?.has(g) ?? false);
  }
  coord(id: string, k: 0 | 1): boolean {
    return this.gap(ORIGIN_ID, id, k);
  }
  gap(a: string, b: string, k: 0 | 1): boolean {
    const i = this.s.index.get(a);
    const j = this.s.index.get(b);
    if (i === undefined || j === undefined) return false;
    if (i === j) return true;
    return this.knows(grad({ t: 'axis', k, a: i, b: j, s: 1, v: 0 }, this.s.x));
  }
  private lenGrad(line: string) {
    const e = this.s.ends(line);
    return e ? grad({ t: 'len', a: e[0], b: e[1], v: 0 }, this.s.x) : [];
  }
  length(line: string): boolean {
    return this.knows(this.lenGrad(line));
  }
  whyLength(line: string): string[] {
    const g = this.lenGrad(line);
    return this.span(g)?.because(g) ?? [];
  }
  /** Is the direction of a line (or the angle between two) decided? */
  private turnGrad(e: string, f?: string) {
    const A = this.s.ends(e);
    const B = f ? this.s.ends(f) : null;
    if (!A || (f && !B)) return [];
    const [a, b] = A;
    const [c, d] = B ?? [NONE, NONE];
    return grad({ t: 'turn', a, b, c, d, to: 0, l: 1 }, this.s.x);
  }
  angle(e: string, f?: string): boolean {
    return this.knows(this.turnGrad(e, f));
  }
  whyAngle(e: string, f?: string): string[] {
    const g = this.turnGrad(e, f);
    return this.span(g)?.because(g) ?? [];
  }
  /** Does this size or constraint say nothing new? If so, which ones say it already. */
  already(rule: SkConstraint | SkDim): string[] | null {
    const r =
      'v' in rule && rule.t !== 'ang'
        ? dimRow(this.s, rule as SkDim)
        : conRow(this.s, rule as SkConstraint);
    if (!r) return null;
    const g = grad(r.q, this.s.x);
    return this.knows(g) ? (this.span(g)?.because(g) ?? []) : null;
  }
}

/** Every size and constraint tied (through shared points) to the one with this id. */
export function tiedTo(sk: SketchItem, id: string): string[] {
  const s = new Sys(sk);
  const part = split(hardRows(s), s.ids.length).find((p) => p.some((r) => r.id === id));
  return (part ?? []).map((r) => r.id).filter((x) => x !== id);
}

// --- Angles as the teen sees them -------------------------------------------------------------

/**
 * The angle at a line (from flat), or between two lines, in degrees (0–180). Two lines that
 * meet in a corner: the angle inside that corner. Otherwise the smaller angle between them.
 * `r`: whether the second line is read backwards for that (stored with the constraint, so the
 * same corner is meant for good).
 */
export function angleNow(
  sk: SketchItem,
  e: string,
  f?: string,
): { deg: number; r: boolean } | null {
  const con = angleCon(sk, e, f);
  const s = new Sys(sk);
  const A = s.ends(e);
  const B = f ? s.ends(f) : null;
  if (!A || (f && !B)) return null;
  const one = dirOf(s.x, A[0], A[1]);
  const now = B ? dirOf(s.x, B[0], B[1]) - one : one;
  let r: boolean;
  if (con) r = con.r === true;
  else if (B && [A[0], A[1]].some((p) => B.includes(p))) r = A[1] === B[0] || A[0] === B[1];
  else r = Math.abs(wrap(now)) > Math.PI / 2 + 1e-9;
  return { deg: Math.abs(wrap(now + (r ? Math.PI : 0))) / RAD, r };
}

export function angleCon(sk: SketchItem, e: string, f?: string): SkConstraint | undefined {
  return sk.cons.find(
    (c) => c.t === 'ang' && ((c.e === e && c.f === f) || (!!f && c.e === f && c.f === e)),
  );
}
