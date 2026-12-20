// @vitest-environment node
// Ready-made shapes in the teen sketch: plain lines with joined ends, a flat bottom, the
// sizes they carry, what stays "missing", editing them, and undo.
import { describe, expect, test } from 'vitest';
import {
  MIN_SHAPE_SIDE,
  addPremade,
  deleteEntities,
  dragPoint,
  newSketch,
  setDim,
  shapeCorners,
  type EditResult,
  type ShapeSpec,
} from '../../src/model/sketchEdit';
import { BASE_PLANES, pointMap } from '../../src/model/sketchGeom';
import { sketchRegions } from '../../src/model/sketchProfile';
import { sketchStatus, solveSketch } from '../../src/model/sketchSolve';
import { cornerCount } from '../../src/model/premade';
import { emptyTree } from '../../src/model/featureTree';
import { insertItem, replaceItem, findSketch } from '../../src/model/teenTree';
import { ORIGIN_ID, type SketchItem } from '../../src/model/teenTypes';
import { commit, redo, startHistory, undo } from '../../src/project/history';

const empty = () => newSketch('s1', 'Sketch 1', BASE_PLANES.top, { base: 'top' });
function ok(r: EditResult): SketchItem {
  if (!r.ok) throw new Error(`refused: ${r.why}`);
  return r.sketch;
}

const POLYS = ['triangle', 'pentagon', 'hexagon', 'octagon'] as const;
const SPECS: ShapeSpec[] = [
  ...POLYS.map((kind) => ({ kind, side: 12.7 }) as ShapeSpec),
  { kind: 'square', side: 20 },
  { kind: 'rectangle', w: 40, h: 15 },
];

describe.each(SPECS)('teen premade shape %o', (spec) => {
  const sk = ok(addPremade(empty(), spec, [30, 20]));
  const pts = pointMap(sk);
  const n = sk.entities.length;

  test('is a closed loop of plain lines whose ends are joined', () => {
    expect(n).toBe(cornerCount(spec.kind) ?? 4);
    expect(sk.points).toHaveLength(n);
    expect(sk.entities.every((e) => e.t === 'line')).toBe(true);
    const uses = new Map<string, number>();
    for (const e of sk.entities) {
      if (e.t !== 'line') continue;
      uses.set(e.a, (uses.get(e.a) ?? 0) + 1);
      uses.set(e.b, (uses.get(e.b) ?? 0) + 1);
    }
    expect([...uses.values()].every((c) => c === 2)).toBe(true);
    const r = sketchRegions(sk);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.regions).toHaveLength(1);
  });

  test('has a flat bottom edge and the right middle', () => {
    const [a, b] = [pts.get(sk.points[0]!.id)!, pts.get(sk.points[1]!.id)!];
    expect(a[1]).toBeCloseTo(b[1], 9);
    expect(b[0]).toBeGreaterThan(a[0]);
    const ys = sk.points.map((p) => p.y);
    expect(ys.filter((y) => Math.abs(y - Math.min(...ys)) < 1e-6)).toHaveLength(2);
    const want = shapeCorners(spec, [30, 20]);
    sk.points.forEach((p, i) => {
      expect(p.x).toBeCloseTo(want[i]![0], 6);
      expect(p.y).toBeCloseTo(want[i]![1], 6);
    });
  });

  test('every side has the size it was given, and only its place is missing', () => {
    const st = sketchStatus(sk);
    expect(st.lengthFixed.size).toBe(n);
    expect(st.missing).toBe(2); // how far it is from the origin: across and up
    expect(st.hint).toBe('set how far it is from the origin');
    // the sizes are all numbers in mm
    expect(sk.dims.every((d) => d.t === 'len' && d.v > 0)).toBe(true);
  });

  test('solving again changes nothing (the stored points already fit the sizes)', () => {
    const r = solveSketch(sk);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r.sketch.points.forEach((p, i) => {
      expect(p.x).toBeCloseTo(sk.points[i]!.x, 6);
      expect(p.y).toBeCloseTo(sk.points[i]!.y, 6);
    });
  });

  test('can be moved by dragging a corner (the whole shape slides) and keeps its size', () => {
    const moved = dragPoint(sk, sk.points[2]!.id, [pts.get(sk.points[2]!.id)![0] + 5, 50]);
    expect(moved).not.toBeNull();
    const m = pointMap(moved!);
    const a = m.get(sk.points[0]!.id)!;
    const b = m.get(sk.points[1]!.id)!;
    expect(a[0]).not.toBeCloseTo(pts.get(sk.points[0]!.id)![0], 3);
    const side = spec.kind === 'rectangle' ? spec.w : (spec as { side: number }).side;
    expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(side, 6);
  });

  test('can be deleted again', () => {
    const gone = deleteEntities(
      sk,
      sk.entities.map((e) => e.id),
    );
    expect(gone.entities).toHaveLength(0);
    expect(gone.points).toHaveLength(0);
    expect(gone.dims).toHaveLength(0);
  });
});

describe('sizes of ready-made shapes', () => {
  test('a regular polygon has all its sides equal to the one size', () => {
    for (const kind of POLYS) {
      const sk = ok(addPremade(empty(), { kind, side: 10 }, [0, 0]));
      const pts = pointMap(sk);
      for (const e of sk.entities) {
        if (e.t !== 'line') continue;
        const a = pts.get(e.a)!;
        const b = pts.get(e.b)!;
        expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeCloseTo(10, 6);
      }
    }
  });

  test('changing one side of a polygon changes the whole polygon (sides stay equal)', () => {
    let sk = ok(addPremade(empty(), { kind: 'hexagon', side: 10 }, [0, 0]));
    sk = ok(setDim(sk, { t: 'len', e: sk.entities[2]!.id }, 16));
    const pts = pointMap(sk);
    for (const e of sk.entities) {
      if (e.t !== 'line') continue;
      const a = pts.get(e.a)!;
      const b = pts.get(e.b)!;
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeCloseTo(16, 6);
    }
    expect(sk.dims.every((d) => d.t === 'len' && d.v === 16)).toBe(true);
    expect(sketchStatus(sk).missing).toBe(2);
    const bottom = [pts.get(sk.points[0]!.id)!, pts.get(sk.points[1]!.id)!];
    expect(bottom[0]![1]).toBeCloseTo(bottom[1]![1], 9); // still flat
  });

  test('a rectangle has a width and a height of its own; a square two equal sides', () => {
    let r = ok(addPremade(empty(), { kind: 'rectangle', w: 40, h: 15 }, [0, 0]));
    r = ok(setDim(r, { t: 'len', e: r.entities[0]!.id }, 60));
    const p = pointMap(r);
    expect(p.get(r.points[1]!.id)![0] - p.get(r.points[0]!.id)![0]).toBeCloseTo(60, 9);
    expect(p.get(r.points[2]!.id)![1] - p.get(r.points[1]!.id)![1]).toBeCloseTo(15, 9);
    const q = ok(addPremade(empty(), { kind: 'square', side: 20 }, [0, 0]));
    expect(q.dims.map((d) => (d.t === 'len' ? d.v : 0))).toEqual([20, 20]);
  });

  test('how far it is from the origin can be set like any other missing size', () => {
    let sk = ok(addPremade(empty(), { kind: 'square', side: 20 }, [30, 20]));
    sk = ok(setDim(sk, { t: 'dx', a: ORIGIN_ID, b: sk.points[0]!.id }, 5));
    sk = ok(setDim(sk, { t: 'dy', a: ORIGIN_ID, b: sk.points[0]!.id }, 7));
    expect(sketchStatus(sk).missing).toBe(0);
    expect(sk.points[0]).toMatchObject({ x: 5, y: 7 });
  });

  test('too small a shape is refused with a plain sentence', () => {
    const r = addPremade(empty(), { kind: 'hexagon', side: MIN_SHAPE_SIDE / 2 }, [0, 0]);
    expect(r.ok).toBe(false);
    expect(addPremade(empty(), { kind: 'rectangle', w: 10, h: 0 }, [0, 0]).ok).toBe(false);
    expect(addPremade(empty(), { kind: 'square', side: NaN }, [0, 0]).ok).toBe(false);
  });

  test('far from the origin is refused, not broken', () => {
    const r = addPremade(empty(), { kind: 'hexagon', side: 10 }, [4999, 0]);
    expect(r.ok).toBe(false);
  });

  test('every size the sketch tool can drag is accepted (1/8 in steps up to 20 in, and 1 mm up)', () => {
    for (const kind of [...POLYS, 'square'] as const) {
      for (const side of [0.125 * 25.4, 25.4, 3 * 25.4, 10 * 25.4, 1, 2, 5, 100, 400]) {
        expect(addPremade(empty(), { kind, side }, [0, 0]).ok, `${kind} ${side}`).toBe(true);
      }
    }
    expect(addPremade(empty(), { kind: 'rectangle', w: 0.125 * 25.4, h: 500 }, [0, 0]).ok).toBe(
      true,
    );
  });
});

describe('ready-made shapes and undo', () => {
  test('placing is one undo step; so is each size change', () => {
    let h = startHistory(insertItem(emptyTree(), empty()));
    const sk0 = findSketch(h.present, 's1')!;
    const placed = ok(addPremade(sk0, { kind: 'pentagon', side: 12 }, [0, 0]));
    h = commit(h, replaceItem(h.present, placed));
    const resized = ok(setDim(placed, { t: 'len', e: placed.entities[0]!.id }, 20));
    h = commit(h, replaceItem(h.present, resized));
    expect(findSketch(h.present, 's1')!.entities).toHaveLength(5);
    h = undo(h);
    expect(findSketch(h.present, 's1')!.dims[0]).toMatchObject({ v: 12 });
    h = undo(h);
    expect(findSketch(h.present, 's1')!.entities).toHaveLength(0);
    h = redo(h);
    expect(findSketch(h.present, 's1')!.entities).toHaveLength(5);
  });
});
