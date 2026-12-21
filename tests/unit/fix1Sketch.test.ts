// @vitest-environment node
// Fix pass 1 (b): the owner drew an uneven 4-sided shape with the Line tool, sized three of its
// sides, and then the fourth side could not be sized (its "length ?" box went away while the
// line stayed orange). Every line must be sizeable, and typing one size must never quietly
// break the sizes typed before.
import { describe, expect, test } from 'vitest';
import {
  addLine,
  addPremade,
  addRect,
  measure,
  newSketch,
  setDim,
  type EditResult,
} from '../../src/model/sketchEdit';
import { canBend, circlesMeet, sizesHold } from '../../src/model/sketchBend';
import { BASE_PLANES, pointMap } from '../../src/model/sketchGeom';
import { sketchStatus, solveSketch } from '../../src/model/sketchSolve';
import { sketchTags } from '../../src/model/sketchTags';
import { sketchRegions } from '../../src/model/sketchProfile';
import { ORIGIN_ID, type SketchItem } from '../../src/model/teenTypes';
import { dimRows, BEND_NOTE } from '../../src/teen/sizes';

const empty = () => newSketch('s1', 'Sketch 1', BASE_PLANES.top, { base: 'top' });
function ok(r: EditResult): SketchItem {
  if (!r.ok) throw new Error(`refused: ${r.why}`);
  return r.sketch;
}
const len = (sk: SketchItem, e: string) => measure(sk, { t: 'len', e })!;

/** The owner's shape: four slanted sides drawn one after another, closed on the first point. */
function unevenQuad(): { sk: SketchItem; sides: string[] } {
  let sk = empty();
  const corners: [number, number][] = [
    [5, 5],
    [45, 9],
    [38, 33],
    [9, 27],
  ];
  const sides: string[] = [];
  let last: string | null = null;
  for (let i = 0; i < 4; i++) {
    const r = addLine(
      sk,
      last ? { id: last } : { at: corners[0]! },
      i === 3 ? { id: sk.points[0]!.id } : { at: corners[i + 1]! },
    );
    sk = ok(r);
    const line = sk.entities.find((e) => e.id === (r.ok ? r.id : ''));
    if (!line || line.t !== 'line') throw new Error('no line');
    sides.push(line.id);
    last = line.b;
  }
  return { sk, sides };
}

describe('Fix 1: every side of an uneven 4-sided shape can be sized', () => {
  test('the shape is four joined slanted lines, nothing sized yet', () => {
    const { sk, sides } = unevenQuad();
    expect(sk.entities).toHaveLength(4);
    expect(sk.points).toHaveLength(4);
    expect(sk.cons).toHaveLength(0); // no flat or upright side
    expect(new Set(sides).size).toBe(4);
  });

  test('after three sides are sized, the fourth can still be sized and all four hold', () => {
    const { sk: drawn, sides } = unevenQuad();
    let sk = drawn;
    sk = ok(setDim(sk, { t: 'len', e: sides[0]! }, 40));
    sk = ok(setDim(sk, { t: 'len', e: sides[1]! }, 25));
    sk = ok(setDim(sk, { t: 'len', e: sides[2]! }, 30));
    // The bug: this was refused ("already set by the other sizes").
    sk = ok(setDim(sk, { t: 'len', e: sides[3]! }, 25));
    expect(len(sk, sides[0]!)).toBeCloseTo(40, 6);
    expect(len(sk, sides[1]!)).toBeCloseTo(25, 6);
    expect(len(sk, sides[2]!)).toBeCloseTo(30, 6);
    expect(len(sk, sides[3]!)).toBeCloseTo(25, 6);
    expect(sk.dims.filter((d) => d.t === 'len')).toHaveLength(4);
  });

  test('changing one side afterwards keeps the other three sizes', () => {
    const { sk: drawn, sides } = unevenQuad();
    let sk = drawn;
    for (const [i, v] of [40, 25, 30, 25].entries())
      sk = ok(setDim(sk, { t: 'len', e: sides[i]! }, v));
    sk = ok(setDim(sk, { t: 'len', e: sides[0]! }, 44));
    expect(len(sk, sides[0]!)).toBeCloseTo(44, 6);
    expect(len(sk, sides[1]!)).toBeCloseTo(25, 6);
    expect(len(sk, sides[2]!)).toBeCloseTo(30, 6);
    expect(len(sk, sides[3]!)).toBeCloseTo(25, 6);
  });

  test('the origin never moves', () => {
    const { sk: drawn, sides } = unevenQuad();
    let sk = drawn;
    for (const [i, v] of [40, 25, 30, 25].entries())
      sk = ok(setDim(sk, { t: 'len', e: sides[i]! }, v));
    expect(sk.points.some((p) => p.id === ORIGIN_ID)).toBe(false);
  });
});

/** A chain of lines through these corners (closed back on the first). */
function chain(corners: [number, number][], close = true): { sk: SketchItem; sides: string[] } {
  let sk = empty();
  const sides: string[] = [];
  let first: string | null = null;
  let last: string | null = null;
  const n = close ? corners.length : corners.length - 1;
  for (let i = 0; i < n; i++) {
    const end = close && i === corners.length - 1 ? { id: first! } : { at: corners[i + 1]! };
    const r = addLine(sk, last ? { id: last } : { at: corners[0]! }, end);
    sk = ok(r);
    const line = sk.entities.find((e) => e.id === (r.ok ? r.id : ''));
    if (!line || line.t !== 'line') throw new Error('no line');
    first ??= line.a;
    sides.push(line.id);
    last = line.b;
  }
  return { sk, sides };
}

function sizeAll(sk: SketchItem, sides: string[], values: number[]): SketchItem {
  values.forEach((v, i) => (sk = ok(setDim(sk, { t: 'len', e: sides[i]! }, v))));
  return sk;
}

describe('Fix 1: the fourth side shows a way to size it', () => {
  test('after three sides, the fourth is "decided by the others" but can be typed (dashed tag)', () => {
    const { sk: drawn, sides } = unevenQuad();
    const sk = sizeAll(drawn, sides, [40, 25, 30]);
    const st = sketchStatus(sk);
    expect(st.lengthFixed.has(sides[3]!)).toBe(true);
    const tags = sketchTags(sk, st);
    expect([...tags.bendable]).toEqual([sides[3]]);
    // Its row can be typed, with a plain note saying the shape will bend.
    const [row] = dimRows(sk, { kind: 'entity', id: sides[3]! });
    expect(row!.state).toBe('free');
    expect(row!.why).toBe(BEND_NOTE);
    // The shape has its sizes but not its place: one "position ?" tag at its first point.
    expect(tags.placeAt).toEqual([sk.points[0]!.id]);
  });

  test('typing the length it already has keeps it as its own size', () => {
    const { sk: drawn, sides } = unevenQuad();
    let sk = sizeAll(drawn, sides, [40, 25, 30]);
    const now = len(sk, sides[3]!);
    sk = ok(setDim(sk, { t: 'len', e: sides[3]! }, now));
    expect(sk.dims.filter((d) => d.t === 'len')).toHaveLength(4);
    expect(len(sk, sides[3]!)).toBeCloseTo(now, 9);
  });

  test('a length the other three can never reach is refused in plain words, nothing changes', () => {
    const { sk: drawn, sides } = unevenQuad();
    const sk = sizeAll(drawn, sides, [40, 25, 30]);
    const r = setDim(sk, { t: 'len', e: sides[3]! }, 200); // longer than the other three together
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.why).toMatch(/already set by the other sizes/);
  });
});

describe('Fix 1: bending the shape at one corner', () => {
  test('a shape with a flat bottom: the flat side stays flat', () => {
    const { sk: drawn, sides } = chain([
      [0, 0],
      [40, 0],
      [34, 22],
      [6, 30],
    ]);
    expect(drawn.cons.map((c) => c.t)).toEqual(['h']);
    let sk = sizeAll(drawn, sides, [40, 24, 29]);
    sk = ok(setDim(sk, { t: 'len', e: sides[3]! }, 26));
    [40, 24, 29, 26].forEach((v, i) => expect(len(sk, sides[i]!)).toBeCloseTo(v, 6));
    const p = pointMap(sk);
    const bottom = sk.entities[0]!;
    if (bottom.t === 'line') expect(p.get(bottom.a)![1]).toBeCloseTo(p.get(bottom.b)![1], 9);
    expect(sizesHold(sk)).toBe(true);
  });

  test('an upright closing side: the shape bends at a corner that is not on that side', () => {
    const { sk: drawn, sides } = chain([
      [0, 0],
      [40, 0],
      [33, 24],
      [0, 30],
    ]);
    expect(drawn.cons.map((c) => c.t).sort()).toEqual(['h', 'v']);
    let sk = sizeAll(drawn, sides, [40, 25, 34]);
    expect(sketchStatus(sk).lengthFixed.has(sides[3]!)).toBe(true);
    sk = ok(setDim(sk, { t: 'len', e: sides[3]! }, 27));
    [40, 25, 34, 27].forEach((v, i) => expect(len(sk, sides[i]!)).toBeCloseTo(v, 6));
    expect(sizesHold(sk)).toBe(true);
  });

  test('a triangle: two sides set, the third can be set too', () => {
    const { sk: drawn, sides } = chain([
      [3, 2],
      [33, 6],
      [15, 26],
    ]);
    let sk = sizeAll(drawn, sides, [30, 26]);
    sk = ok(setDim(sk, { t: 'len', e: sides[2]! }, 22));
    [30, 26, 22].forEach((v, i) => expect(len(sk, sides[i]!)).toBeCloseTo(v, 6));
  });

  test('two sides with the same typed length: changing one leaves the other alone', () => {
    const { sk: drawn, sides } = unevenQuad();
    let sk = sizeAll(drawn, sides, [30, 30, 32, 26]);
    sk = ok(setDim(sk, { t: 'len', e: sides[0]! }, 35));
    [35, 30, 32, 26].forEach((v, i) => expect(len(sk, sides[i]!)).toBeCloseTo(v, 6));
  });

  test('a ready-made polygon still changes all its sides together (as before)', () => {
    let sk = ok(addPremade(empty(), { kind: 'pentagon', side: 10 }, [0, 0]));
    sk = ok(setDim(sk, { t: 'len', e: sk.entities[1]!.id }, 14));
    for (const e of sk.entities) expect(len(sk, e.id)).toBeCloseTo(14, 6);
  });

  test('the bent shape is still one closed shape, stored solved, and the origin stays put', () => {
    const { sk: drawn, sides } = chain([
      [0, 0],
      [40, 5],
      [36, 30],
      [7, 25],
    ]);
    let sk = sizeAll(drawn, sides, [40, 26, 30, 24]);
    sk = ok(setDim(sk, { t: 'len', e: sides[1]! }, 22));
    const r = sketchRegions(sk);
    expect(r.ok).toBe(true);
    const again = solveSketch(sk);
    expect(again.ok && again.sketch).toEqual(sk);
    // The first corner is the origin: it never moves, so that corner never bends away.
    expect(sk.entities[0]!.t === 'line' && sk.entities[0]!.a).toBe(ORIGIN_ID);
    [40, 22, 30, 24].forEach((v, i) => expect(len(sk, sides[i]!)).toBeCloseTo(v, 6));
  });

  test('sizes set from the origin (across / up) still hold after bending', () => {
    const { sk: drawn, sides } = unevenQuad();
    let sk = sizeAll(drawn, sides, [40, 25, 30]);
    const first = sk.points[0]!.id;
    sk = ok(setDim(sk, { t: 'dx', a: ORIGIN_ID, b: first }, 10));
    sk = ok(setDim(sk, { t: 'dy', a: ORIGIN_ID, b: first }, 8));
    expect(sketchStatus(sk).missing).toBe(0);
    sk = ok(setDim(sk, { t: 'len', e: sides[3]! }, 27));
    expect(sk.points[0]).toMatchObject({ x: 10, y: 8 });
    [40, 25, 30, 27].forEach((v, i) => expect(len(sk, sides[i]!)).toBeCloseTo(v, 6));
    expect(sketchStatus(sk).missing).toBe(0);
  });
});

describe('Fix 1: lines that truly cannot be sized say why', () => {
  test("a rectangle's top follows its bottom: refused, with a plain reason", () => {
    let sk = ok(addRect(empty(), { id: ORIGIN_ID }, { at: [30, 20] }));
    sk = ok(setDim(sk, { t: 'len', e: sk.entities[0]!.id }, 50));
    const top = sk.entities[2]!.id;
    expect(canBend(sk, top)).toBe(false);
    const r = setDim(sk, { t: 'len', e: top }, 10);
    expect(r.ok ? '' : r.why).toMatch(/kept flat/);
    const [row] = dimRows(sk, { kind: 'entity', id: top });
    expect(row!.state).toBe('fixed');
    expect(row!.why).toMatch(/kept flat.*already set by the other sizes/);
    expect(sketchTags(sk, sketchStatus(sk)).bendable.size).toBe(0);
  });

  test('a ready-made shape that only misses its place gets one "position ?" tag', () => {
    const sk = ok(addPremade(empty(), { kind: 'hexagon', side: 10 }, [30, 20]));
    const tags = sketchTags(sk, sketchStatus(sk));
    expect(tags.placeAt).toEqual([sk.points[0]!.id]);
    expect(tags.bendable.size).toBe(0);
  });

  test('no extra tags on a fully sized rectangle from the origin', () => {
    let sk = ok(addRect(empty(), { id: ORIGIN_ID }, { at: [30, 20] }));
    sk = ok(setDim(sk, { t: 'len', e: sk.entities[0]!.id }, 40));
    sk = ok(setDim(sk, { t: 'len', e: sk.entities[1]!.id }, 30));
    const tags = sketchTags(sk, sketchStatus(sk));
    expect(tags.placeAt).toEqual([]);
    expect(tags.bendable.size).toBe(0);
  });
});

describe('Fix 1: helpers', () => {
  test('two circles meet on the side asked for', () => {
    const up = circlesMeet([0, 0], 5, [8, 0], 5, [4, 1])!;
    expect(up[0]).toBeCloseTo(4);
    expect(up[1]).toBeCloseTo(3);
    const down = circlesMeet([0, 0], 5, [8, 0], 5, [4, -1])!;
    expect(down[1]).toBeCloseTo(-3);
    expect(circlesMeet([0, 0], 1, [8, 0], 1, [4, 1])).toBeNull();
  });

  test('working out the tags stays quick on a big sketch (40 shapes)', () => {
    let sk = empty();
    const all: string[][] = [];
    for (let k = 0; k < 40; k++) {
      const ox = (k % 8) * 60;
      const oy = Math.floor(k / 8) * 60;
      const corners: [number, number][] = [
        [ox + 5, oy + 5],
        [ox + 45, oy + 9],
        [ox + 38, oy + 33],
        [ox + 9, oy + 27],
      ];
      const ids: string[] = [];
      let first: string | null = null;
      let last: string | null = null;
      for (let i = 0; i < 4; i++) {
        const end = i === 3 ? { id: first! } : { at: corners[i + 1]! };
        const r = addLine(sk, last ? { id: last } : { at: corners[0]! }, end);
        sk = ok(r);
        const line = sk.entities.find((e) => e.id === (r.ok ? r.id : ''))!;
        if (line.t !== 'line') throw new Error('no line');
        first ??= line.a;
        last = line.b;
        ids.push(line.id);
      }
      all.push(ids);
    }
    for (const ids of all) sk = sizeAll(sk, ids, [40, 25, 30]);
    sketchTags(sk, sketchStatus(sk)); // warm up
    const t0 = performance.now();
    const tags = sketchTags(sk, sketchStatus(sk));
    const ms = performance.now() - t0;
    expect(tags.bendable.size).toBeGreaterThan(0);
    expect(ms).toBeLessThan(200); // about 12 ms on this PC
  });
});
