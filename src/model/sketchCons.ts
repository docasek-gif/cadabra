// Milestone 11: adding and removing constraints, and saying in plain words what decides a line
// or what a new size clashes with. The maths is in sketchRules.ts.
import { entityName, pointName } from './sketchNames';
import {
  angleCon,
  angleNow,
  canHold,
  Decided,
  lineMap,
  ruleErrors,
  tiedTo,
  type RuleKind,
} from './sketchRules';
import { solveByRules, SOLVE_MESSAGES, usedPoints, type SolveFailure } from './sketchSolve';
import type { SketchItem, SkConstraint, SkDim } from './teenTypes';

export type ConKind = 'h' | 'v' | RuleKind;
export type ConResult = { ok: true; sketch: SketchItem; id: string } | { ok: false; why: string };

/** Constraints one sketch may hold (like the other limits: quick to check, small to save). */
export const MAX_SKETCH_CONS = 300;

export const CON_LABELS: Record<ConKind, string> = {
  h: 'Horizontal',
  v: 'Vertical',
  par: 'Parallel',
  perp: 'Perpendicular',
  eq: 'Equal',
  ang: 'Angle',
};

/** "60°", "22.5°" (at most two decimals). */
export const degText = (deg: number) => `${Math.round(deg * 100) / 100}°`;

/** What decides something, asked once per drawing and remembered. */
const memo = new WeakMap<SketchItem, Decided>();
export function decidedIn(sk: SketchItem): Decided {
  let d = memo.get(sk);
  if (!d) memo.set(sk, (d = new Decided(sk, false)));
  return d;
}

/** A size or constraint in words: "the length of Line 2", "Parallel on Line 1 and Line 3". */
export function ruleName(sk: SketchItem, id: string): string {
  const d = sk.dims.find((x) => x.id === id);
  if (d) {
    if (d.t === 'len') return `the length of ${entityName(sk, d.e)}`;
    if (d.t === 'r') return `the size of ${entityName(sk, d.e)}`;
    return `the ${d.t === 'dx' ? 'across' : 'up / down'} distance from ${pointName(sk, d.a)} to ${pointName(sk, d.b)}`;
  }
  const c = sk.cons.find((x) => x.id === id);
  if (!c) return 'another size';
  const on = `${entityName(sk, c.e ?? '')}${c.f ? ` and ${entityName(sk, c.f)}` : ''}`;
  if (c.t === 'ang') return `the ${degText(c.v ?? 0)} angle of ${on}`;
  return `${CON_LABELS[c.t as ConKind] ?? 'a constraint'} on ${on}`;
}

function listNames(sk: SketchItem, ids: string[]): string {
  const names = ids.slice(0, 4).map((id) => ruleName(sk, id));
  if (ids.length > 4) names.push(`${ids.length - 4} more`);
  if (names.length === 1) return names[0]!;
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** More than this many tied sizes: don't search for the exact clash (it would take too long). */
const MAX_SEARCH = 40;

/**
 * The sizes and constraints that a new one (`id`, already in the sketch) can't hold together
 * with: leaving any one of them out makes the rest fit. Empty when that can't be said.
 */
export function clashWith(sk: SketchItem, id: string): string[] {
  let left = tiedTo(sk, id);
  if (left.length > MAX_SEARCH) return [];
  // A good first guess: the ones that already decide what this one is about.
  const without = {
    ...sk,
    cons: sk.cons.filter((c) => c.id !== id),
    dims: sk.dims.filter((d) => d.id !== id),
  };
  const rule: SkConstraint | SkDim | undefined =
    sk.cons.find((c) => c.id === id) ?? sk.dims.find((d) => d.id === id);
  const guess = rule && new Decided(without, false).already(rule);
  if (guess && guess.length > 0 && !canHold(sk, new Set([id, ...guess]))) left = guess;
  if (canHold(sk, new Set([id, ...left])) || !canHold(sk, new Set([id]))) return [];
  for (const r of [...left].reverse()) {
    const fewer = left.filter((x) => x !== r);
    if (!canHold(sk, new Set([id, ...fewer]))) left = fewer;
  }
  return left;
}

/** Why a new or changed size or constraint (`id`, already in the sketch) can't be used. */
export function refusal(sk: SketchItem, id: string, reason: SolveFailure): string {
  if (reason === 'conflict' || reason === 'short') {
    const clash = clashWith(sk, id);
    if (clash.length > 0)
      return `${upper(ruleName(sk, id))} doesn't fit with ${listNames(sk, clash)}. Change or remove one of those first.`;
  }
  if (reason === 'short' && sk.cons.some((c) => c.id === id)) return SOLVE_MESSAGES.short;
  return reason === 'conflict' && sk.cons.some((c) => c.id === id)
    ? "That doesn't fit with the sizes and constraints you already set."
    : SOLVE_MESSAGES[reason];
}

/** Why a line's length can't be typed, naming what decides it. */
export function whyLength(sk: SketchItem, line: string): string {
  const by = decidedIn(sk).whyLength(line);
  return by.length === 0
    ? "Both ends of this line are already fixed, so it can't have a length of its own."
    : `This length is already decided by ${listNames(sk, by)}. Change or remove one of those first.`;
}

/** Why an angle can't be typed; null when it can. */
export function whyAngle(sk: SketchItem, e: string, f?: string): string | null {
  const d = decidedIn(sk);
  if (!d.angle(e, f)) return null;
  const by = d.whyAngle(e, f);
  return by.length === 0
    ? 'This angle is already fixed.'
    : `This angle is already decided by ${listNames(sk, by)}. Change or remove one of those first.`;
}

/**
 * How many angles only follow the drawing: every size is set, but the shape could still lean or
 * bend if someone typed an angle. They don't count as missing sizes (sized lines keep the
 * direction they were drawn at).
 */
export function looseAngles(sk: SketchItem): number {
  const used = usedPoints(sk);
  return decidedIn(sk).free(used) - new Decided(sk, true).free(used);
}

/** The angle now, in degrees (see angleNow). */
export const angleNowOf = (sk: SketchItem, e: string, f?: string): number =>
  angleNow(sk, e, f)?.deg ?? 0;

/** The constraint of this kind on these lines (in either order), if there is one. */
export function conOn(sk: SketchItem, t: ConKind, e: string, f?: string): SkConstraint | undefined {
  if (t === 'ang') return angleCon(sk, e, f);
  return sk.cons.find(
    (c) => c.t === t && ((c.e === e && c.f === f) || (!!f && c.e === f && c.f === e)),
  );
}

function nextConId(sk: SketchItem): string {
  let max = 0;
  for (const x of [...sk.points, ...sk.entities, ...sk.dims, ...sk.cons]) {
    const n = /^c(\d+)$/.exec(x.id);
    if (n) max = Math.max(max, Number(n[1]));
  }
  return `c${max + 1}`;
}

const isPair = (t: ConKind) => t === 'par' || t === 'perp' || t === 'eq';

/**
 * Add a constraint to one line (`h`, `v`) or two. The first line stays as it is where that is
 * possible and the second one follows. Refused, with a plain reason, when it says nothing new or
 * when it can't hold together with what is set already.
 */
export function addCon(
  sk: SketchItem,
  t: Exclude<ConKind, 'ang'>,
  e: string,
  f?: string,
): ConResult {
  const lines = lineMap(sk);
  if (!lines.has(e) || (isPair(t) && (!f || f === e || !lines.has(f))))
    return { ok: false, why: isPair(t) ? 'Pick two lines first.' : 'Pick a line first.' };
  const same = conOn(sk, t, e, isPair(t) ? f : undefined);
  if (same) return { ok: true, sketch: sk, id: same.id };
  const con: SkConstraint = { id: nextConId(sk), t, e, ...(isPair(t) ? { f } : {}) };
  return put(sk, con);
}

/** Set the angle of a line from flat, or between two lines (degrees). */
export function setAngle(sk: SketchItem, deg: number, e: string, f?: string): ConResult {
  const lines = lineMap(sk);
  if (!lines.has(e) || (f !== undefined && (f === e || !lines.has(f))))
    return { ok: false, why: 'Pick a line first.' };
  if (!Number.isFinite(deg) || deg < 0 || deg > 180)
    return { ok: false, why: 'Type an angle between 0 and 180 degrees.' };
  if (deg < 0.1 || deg > 179.9)
    return {
      ok: false,
      why: f
        ? 'Lines at that angle point the same way. Use Parallel for that.'
        : 'A line at that angle is flat. Use Horizontal for that.',
    };
  const now = angleNow(sk, e, f);
  if (!now) return { ok: false, why: 'Pick a line first.' };
  const was = angleCon(sk, e, f);
  if (was) return put({ ...sk, cons: sk.cons.filter((c) => c !== was) }, { ...was, v: deg });
  const con: SkConstraint = {
    id: nextConId(sk),
    t: 'ang',
    e,
    ...(f ? { f } : {}),
    v: deg,
    ...(now.r ? { r: true } : {}),
  };
  return put(sk, con);
}

function put(sk: SketchItem, con: SkConstraint): ConResult {
  if (sk.cons.length >= MAX_SKETCH_CONS)
    return { ok: false, why: 'This sketch is full. Start a new sketch for more.' };
  const next = { ...sk, cons: [...sk.cons, con] };
  const holds = (ruleErrors(next).find((r) => r.id === con.id)?.off ?? 1) <= 1e-6;
  if (holds) {
    const by = decidedIn(sk).already(con);
    if (by)
      return {
        ok: false,
        why: `That is already so${by.length > 0 ? `, because of ${listNames(sk, by)}` : ''}. There is nothing to add.`,
      };
  }
  const r = solveByRules(next);
  return r.ok
    ? { ok: true, sketch: r.sketch, id: con.id }
    : { ok: false, why: refusal(next, con.id, r.reason) };
}

/** Take a constraint away. Nothing moves. */
export function removeCon(sk: SketchItem, id: string): SketchItem {
  return { ...sk, cons: sk.cons.filter((c) => c.id !== id) };
}

/** A typed angle ("60", "22.5°", "45 deg"); null when it can't be read. */
export function parseAngle(text: string): number | null {
  const m = /^\s*(\d+(?:[.,]\d+)?|[.,]\d+)\s*(?:°|deg(?:rees?)?)?\s*$/i.exec(text);
  return m ? Number(m[1]!.replace(',', '.')) : null;
}

/** An angle for a text box: "60", "22.5". */
export const formatAngle = (deg: number) => String(Math.round(deg * 100) / 100);
