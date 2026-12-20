// @vitest-environment node
// Teen sketches: drawing, sizes (dimensions), what is still missing, dragging, trimming.
import { describe, expect, test } from 'vitest';
import {
  addArc,
  addCircle,
  addLine,
  addRect,
  deleteEntities,
  dragPoint,
  measure,
  newSketch,
  setDim,
  trimAt,
  type EditResult,
} from '../../src/model/sketchEdit';
import {
  arcFromThree,
  arcGeom,
  BASE_PLANES,
  planeOnFace,
  pointMap,
  toPlane,
  toWorld,
} from '../../src/model/sketchGeom';
import { sketchStatus, solveSketch } from '../../src/model/sketchSolve';
import { ORIGIN_ID, type SketchItem } from '../../src/model/teenTypes';

const empty = () => newSketch('s1', 'Sketch 1', BASE_PLANES.top, { base: 'top' });
function ok(r: EditResult): SketchItem {
  if (!r.ok) throw new Error(`refused: ${r.why}`);
  return r.sketch;
}
const pt = (sk: SketchItem, id: string) => {
  const p = sk.points.find((q) => q.id === id)!;
  return [p.x, p.y] as [number, number];
};

describe('drawing', () => {
  test('a rectangle is four joined lines, two flat and two upright', () => {
    const sk = ok(addRect(empty(), { id: ORIGIN_ID }, { at: [30, 20] }));
    expect(sk.entities).toHaveLength(4);
    expect(sk.points).toHaveLength(3); // the first corner is the origin itself
    expect(sk.cons.map((c) => c.t).sort()).toEqual(['h', 'h', 'v', 'v']);
  });

  test('a line that ends on an existing point joins it (no new point)', () => {
    let sk = ok(addLine(empty(), { at: [0, 0] }, { at: [10, 0] }));
    sk = ok(addLine(sk, { at: [10, 0] }, { at: [10, 10] }));
    expect(sk.points.map((p) => p.id)).toEqual(['p1', 'p2']); // (0, 0) is the origin
    expect(sk.entities[1]).toMatchObject({ a: 'p1' });
    expect(sk.cons.map((c) => c.t)).toEqual(['h', 'v']);
  });

  test('a zero-length line or a flat arc is refused', () => {
    expect(addLine(empty(), { at: [5, 5] }, { at: [5, 5] }).ok).toBe(false);
    expect(addArc(empty(), { at: [0, 0] }, { at: [10, 0] }, [5, 0]).ok).toBe(false);
  });

  test('arc maths: three points give radius and direction, and back', () => {
    const g = arcFromThree([10, 0], [0, 10], [-10, 0])!;
    expect(g.r).toBeCloseTo(10);
    expect(g.ccw).toBe(true);
    expect(g.big).toBe(false);
    const geo = arcGeom([10, 0], [-10, 0], 10, true, false)!;
    expect(geo.c[0]).toBeCloseTo(0);
    expect(geo.c[1]).toBeCloseTo(0);
    expect(geo.sweep).toBeCloseTo(Math.PI);
    const big = arcFromThree([10, 0], [0, -10], [0, 10])!;
    expect(big.big).toBe(true);
  });
});

describe('sizes', () => {
  const rect = () => ok(addRect(empty(), { id: ORIGIN_ID }, { at: [30, 20] }));

  test('a rectangle from the origin misses its width and height', () => {
    const st = sketchStatus(rect());
    expect(st.missing).toBe(2);
    expect(st.hint).toBe('set the lengths of the lines');
    expect(st.under.size).toBe(4);
  });

  test('typing the width moves the far side, keeps it a rectangle, and fixes the top too', () => {
    let sk = rect();
    const bottom = sk.entities[0]!.id;
    sk = ok(setDim(sk, { t: 'len', e: bottom }, 50));
    expect(pt(sk, 'p1')).toEqual([50, 0]);
    expect(pt(sk, 'p2')).toEqual([50, 20]);
    const st = sketchStatus(sk);
    expect(st.missing).toBe(1);
    expect(st.lengthFixed.has(sk.entities[2]!.id)).toBe(true); // the top
    // Setting the top as well would fight the bottom: refused.
    const top = addDimRefused(sk, sk.entities[2]!.id);
    expect(top).toMatch(/already set/);
    sk = ok(setDim(sk, { t: 'len', e: sk.entities[1]!.id }, 12.5));
    expect(pt(sk, 'p2')).toEqual([50, 12.5]);
    expect(sketchStatus(sk).missing).toBe(0);
    expect(sketchStatus(sk).under.size).toBe(0);
  });

  function addDimRefused(sk: SketchItem, line: string): string {
    const r = setDim(sk, { t: 'len', e: line }, 10);
    return r.ok ? '' : r.why;
  }

  test('changing a size again moves things again (dimension edit)', () => {
    let sk = rect();
    sk = ok(setDim(sk, { t: 'len', e: sk.entities[0]!.id }, 50));
    sk = ok(setDim(sk, { t: 'len', e: sk.entities[0]!.id }, 25.4));
    expect(sk.dims).toHaveLength(1);
    expect(pt(sk, 'p1')[0]).toBeCloseTo(25.4);
  });

  test('a floating circle misses its position (2) and diameter (1)', () => {
    let sk = ok(addCircle(empty(), { at: [40, 10] }, 5));
    expect(sketchStatus(sk).missing).toBe(3);
    expect(sketchStatus(sk).hint).toBe("set the circle's diameter");
    const c = sk.entities[0]!.id;
    sk = ok(setDim(sk, { t: 'r', e: c }, 11.1125)); // 0.875 in diameter
    expect(sketchStatus(sk).hint).toBe('set how far it is from the origin');
    sk = ok(setDim(sk, { t: 'dx', a: ORIGIN_ID, b: 'p1' }, 25));
    sk = ok(setDim(sk, { t: 'dy', a: ORIGIN_ID, b: 'p1' }, 15));
    expect(pt(sk, 'p1')).toEqual([25, 15]);
    expect(sketchStatus(sk).missing).toBe(0);
  });

  test('the spacing between two holes', () => {
    let sk = ok(addCircle(empty(), { at: [10, 10] }, 5));
    sk = ok(addCircle(sk, { at: [30, 12] }, 5));
    sk = ok(setDim(sk, { t: 'dx', a: 'p1', b: 'p2' }, 25));
    expect(pt(sk, 'p2')[0]).toBe(35);
    expect(measure(sk, { t: 'dx', a: 'p1', b: 'p2' })).toBe(25);
  });

  test('a slanted line keeps its angle when its length is typed', () => {
    let sk = ok(addLine(empty(), { id: ORIGIN_ID }, { at: [3, 4] }));
    sk = ok(setDim(sk, { t: 'len', e: sk.entities[0]!.id }, 10));
    const [x, y] = pt(sk, 'p1');
    expect(x).toBeCloseTo(6);
    expect(y).toBeCloseTo(8);
    expect(sketchStatus(sk).missing).toBe(0);
  });

  test('sizes that would break the sketch are refused and nothing changes', () => {
    const sk = rect();
    expect(setDim(sk, { t: 'len', e: sk.entities[0]!.id }, -3).ok).toBe(false);
    expect(setDim(sk, { t: 'len', e: sk.entities[0]!.id }, Number.NaN).ok).toBe(false);
    expect(setDim(sk, { t: 'len', e: sk.entities[0]!.id }, 1e9).ok).toBe(false);
    // An arc with a set radius can't have its ends pulled apart.
    let a = ok(addArc(empty(), { id: ORIGIN_ID }, { at: [10, 0] }, [5, 3]));
    a = ok(setDim(a, { t: 'r', e: a.entities[0]!.id }, 6));
    const r = setDim(a, { t: 'dx', a: ORIGIN_ID, b: 'p1' }, 20);
    expect(r.ok).toBe(false);
  });

  test('solving twice changes nothing (stable)', () => {
    let sk = rect();
    sk = ok(setDim(sk, { t: 'len', e: sk.entities[0]!.id }, 40));
    const again = solveSketch(sk);
    expect(again.ok && again.sketch).toEqual(sk);
  });
});

describe('moving, deleting, trimming', () => {
  test('dragging a corner of a sized rectangle moves only what is free', () => {
    let sk = ok(addRect(empty(), { at: [10, 10] }, { at: [30, 20] }));
    sk = ok(setDim(sk, { t: 'len', e: sk.entities[0]!.id }, 20)); // width fixed
    const moved = dragPoint(sk, 'p3', [50, 40])!;
    // The whole rectangle slides (width kept); the height changes freely.
    expect(pt(moved, 'p3')[0] - pt(moved, 'p1')[0]).toBeCloseTo(20);
    expect(pt(moved, 'p3')[1]).toBeCloseTo(40);
    // The origin never moves; a point pinned to it can't be dragged.
    expect(dragPoint(sk, ORIGIN_ID, [5, 5])).toBeNull();
  });

  test('deleting a line removes its loose points and its sizes', () => {
    let sk = ok(addLine(empty(), { at: [0, 5] }, { at: [10, 5] }));
    sk = ok(setDim(sk, { t: 'len', e: 'e1' }, 12));
    sk = deleteEntities(sk, ['e1']);
    expect(sk).toMatchObject({ points: [], entities: [], dims: [], cons: [] });
  });

  test('trim cuts a crossing line back to the crossing', () => {
    let sk = ok(addLine(empty(), { at: [0, 0] }, { at: [20, 0] }));
    sk = ok(addLine(sk, { at: [10, -5] }, { at: [10, 5] }));
    sk = ok(trimAt(sk, 'e1', [16, 0]));
    const line = sk.entities.find((e) => e.t === 'line' && e.id !== 'e2')!;
    const pts = pointMap(sk);
    const ends = line.t === 'line' ? [pts.get(line.a)!, pts.get(line.b)!] : [];
    expect(ends.sort()).toEqual([
      [0, 0],
      [10, 0],
    ]);
  });

  test('trim of a line that crosses nothing removes it; a circle cut twice becomes an arc', () => {
    let sk = ok(addLine(empty(), { at: [0, 0] }, { at: [20, 0] }));
    expect(ok(trimAt(sk, 'e1', [5, 0])).entities).toHaveLength(0);
    sk = ok(addCircle(empty(), { at: [0, 0] }, 10));
    sk = ok(addLine(sk, { at: [-20, 0] }, { at: [20, 0] }));
    sk = ok(trimAt(sk, 'e1', [0, -10])); // remove the lower half
    const arc = sk.entities.find((e) => e.t === 'arc');
    expect(arc).toBeDefined();
    expect(arc && arc.t === 'arc' && arc.r).toBeCloseTo(10);
  });
});

describe('planes', () => {
  test('to the world and back', () => {
    for (const pl of Object.values(BASE_PLANES)) {
      const w = toWorld(pl, [3, 7]);
      const [u, v] = toPlane(pl, w);
      expect(u).toBeCloseTo(3);
      expect(v).toBeCloseTo(7);
    }
    expect(toWorld(BASE_PLANES.front, [3, 7])).toEqual([3, 0, 7]);
    expect(toWorld(BASE_PLANES.right, [3, 7])).toEqual([0, 3, 7]);
  });

  test('a face plane: origin dropped onto it, up is up', () => {
    const top = planeOnFace([5, 5, 20], [0, 0, 1])!;
    expect(top).toEqual({ o: [0, 0, 20], n: [0, 0, 1], x: [1, 0, 0] });
    const back = planeOnFace([0, 15, 3], [0, 1, 0])!;
    expect(toWorld(back, [0, 1])[2]).toBeCloseTo(1); // sketch "up" = world up
    expect(planeOnFace([0, 0, 0], [0, 0, 0])).toBeNull();
  });
});
