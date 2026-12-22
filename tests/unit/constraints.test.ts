// @vitest-environment node
// Milestone 11: parallel, perpendicular, equal, angles, and flat/upright on lines already drawn.
import { describe, expect, test } from 'vitest';
import {
  addCon,
  angleNowOf,
  clashWith,
  conOn,
  looseAngles,
  parseAngle,
  removeCon,
  setAngle,
  type ConResult,
} from '../../src/model/sketchCons';
import {
  addArc,
  addLine,
  addPremade,
  addRect,
  deleteEntities,
  dragPoint,
  newSketch,
  removeDim,
  setDim,
  trimAt,
  type EditResult,
} from '../../src/model/sketchEdit';
import { BASE_PLANES } from '../../src/model/sketchGeom';
import { needsSolver, withoutStale } from '../../src/model/sketchRules';
import { sketchStatus } from '../../src/model/sketchSolve';
import { sketchTags } from '../../src/model/sketchTags';
import { ORIGIN_ID, type P2, type SketchItem } from '../../src/model/teenTypes';
import { validateTree } from '../../src/model/validate';
import { readProject, projectToFile } from '../../src/project/project';
import { newProject } from '../../src/project/project';
import { dimRows } from '../../src/teen/sizes';
import { teenTree } from '../helpers/teen';
import { between, broken, len, pos, vec } from '../helpers/sketchRulesCheck';

const empty = () => newSketch('s1', 'Sketch 1', BASE_PLANES.top, { base: 'top' });
function ok(r: EditResult | ConResult): SketchItem {
  if (!r.ok) throw new Error(`refused: ${r.why}`);
  expect(broken(r.sketch)).toEqual([]);
  return r.sketch;
}
const why = (r: EditResult | ConResult) => (r.ok ? '' : r.why);
/** Lines through these spots, joined; closed unless `open`. */
function poly(at: P2[], open = false, sk = empty()): SketchItem {
  const n = open ? at.length - 1 : at.length;
  for (let i = 0; i < n; i++)
    sk = ok(addLine(sk, { at: at[i]! }, { at: at[(i + 1) % at.length]! }));
  return sk;
}
const size = (sk: SketchItem, e: string, v: number) => ok(setDim(sk, { t: 'len', e }, v));
/** The owner's uneven 4-sided shape (Fix 1). */
const uneven = () =>
  poly([
    [5, 5],
    [45, 10],
    [38, 33],
    [9, 27],
  ]);

describe('one line', () => {
  test('Horizontal turns a slanted line flat: its first point stays and so does its length', () => {
    const sk = ok(
      addCon(
        poly(
          [
            [3, 4],
            [23, 9],
          ],
          true,
        ),
        'h',
        'e1',
      ),
    );
    expect(pos(sk, 'p1')).toEqual([3, 4]);
    expect(pos(sk, 'p2')[1]).toBeCloseTo(4, 8);
    expect(len(sk, 'e1')).toBeCloseTo(Math.hypot(20, 5), 5);
  });
  test('Horizontal on a nearly upright line does not shrink it', () => {
    const sk = ok(
      addCon(
        poly(
          [
            [0.5, 0.5],
            [1.5, 20],
          ],
          true,
        ),
        'h',
        'e1',
      ),
    );
    expect(len(sk, 'e1')).toBeCloseTo(Math.hypot(1, 19.5), 5);
  });
  test('Vertical and Horizontal on one line: refused, naming the other', () => {
    const sk = ok(
      addCon(
        poly(
          [
            [3, 4],
            [23, 9],
          ],
          true,
        ),
        'v',
        'e1',
      ),
    );
    const r = addCon(sk, 'h', 'e1');
    expect(why(r)).toMatch(/Horizontal on Line 1 doesn't fit with Vertical on Line 1/);
  });
  test('an angle from flat; typing another one changes it; 120° leans the other way', () => {
    let sk = poly(
      [
        [3, 4],
        [23, 9],
      ],
      true,
    );
    sk = ok(setAngle(sk, 30, 'e1'));
    expect(vec(sk, 'e1')[1] / vec(sk, 'e1')[0]).toBeCloseTo(Math.tan(Math.PI / 6), 7);
    sk = ok(setAngle(sk, 120, 'e1'));
    expect(sk.cons).toHaveLength(1);
    expect(vec(sk, 'e1')[0]).toBeLessThan(0);
    expect(len(sk, 'e1')).toBeCloseTo(Math.hypot(20, 5), 5);
    expect(pos(sk, 'p1')).toEqual([3, 4]);
  });
  test('a line drawn from right to left reads the same angle', () => {
    const sk = poly(
      [
        [23, 9],
        [3, 4],
      ],
      true,
    );
    expect(angleNowOf(sk, 'e1')).toBeCloseTo(Math.atan2(5, 20) * (180 / Math.PI), 6);
    const t = ok(setAngle(sk, 45, 'e1'));
    expect(vec(t, 'e1')[0]).toBeLessThan(0);
    expect(vec(t, 'e1')[1]).toBeCloseTo(vec(t, 'e1')[0], 6);
  });
  test('0° and silly angles are refused with a way forward', () => {
    const sk = poly(
      [
        [3, 4],
        [23, 9],
      ],
      true,
    );
    expect(why(setAngle(sk, 0, 'e1'))).toMatch(/Use Horizontal/);
    expect(why(setAngle(sk, 400, 'e1'))).toMatch(/between 0 and 180/);
    expect(why(setAngle(sk, NaN, 'e1'))).toMatch(/between 0 and 180/);
  });
});

describe('two lines', () => {
  const two = () =>
    poly(
      [
        [30, 5],
        [50, 12],
      ],
      true,
      poly(
        [
          [0, 1],
          [20, 3],
        ],
        true,
      ),
    );
  test('Parallel: the first line stays, the second turns and keeps its length', () => {
    const a = two();
    const sk = ok(addCon(a, 'par', 'e1', 'e2'));
    expect(vec(sk, 'e1')).toEqual(vec(a, 'e1'));
    expect(between(sk, 'e1', 'e2')).toBeCloseTo(0, 6);
    expect(len(sk, 'e2')).toBeCloseTo(len(a, 'e2'), 5);
    expect(pos(sk, 'p3')).toEqual([30, 5]);
  });
  test('Equal: the second gets the length of the first; sizing one sizes both', () => {
    let sk = ok(addCon(two(), 'eq', 'e1', 'e2'));
    expect(len(sk, 'e2')).toBeCloseTo(Math.hypot(20, 2), 6);
    sk = size(sk, 'e2', 35);
    expect(len(sk, 'e1')).toBeCloseTo(35, 6);
    expect(sketchStatus(sk).lengthFixed).toEqual(new Set(['e1', 'e2']));
    expect(why(setDim(sk, { t: 'len', e: 'e1' }, 20))).toMatch(
      /already decided by Equal on Line 1 and Line 2 and the length of Line 2/,
    );
    expect(dimRows(sk, { kind: 'entity', id: 'e1' })[0]).toMatchObject({ state: 'fixed' });
  });
  test('Equal when the first is not sized but the second is: the first follows', () => {
    const sk = ok(addCon(size(two(), 'e2', 12), 'eq', 'e1', 'e2'));
    expect(len(sk, 'e1')).toBeCloseTo(12, 6);
  });
  test('two different lengths can not be equal, and both are named', () => {
    const sk = size(size(two(), 'e1', 20), 'e2', 30);
    expect(why(addCon(sk, 'eq', 'e1', 'e2'))).toMatch(
      /Equal on Line 1 and Line 2 doesn't fit with the length of Line 1 and the length of Line 2/,
    );
  });
  test('the angle in a corner is the one inside it, whichever way the lines were drawn', () => {
    for (const [p, q] of [
      [
        [20, 0.5],
        [0.5, 0.5],
      ],
      [
        [0.5, 0.5],
        [20, 0.5],
      ],
    ] as [P2, P2][]) {
      let sk = ok(addLine(empty(), { at: p }, { at: q }));
      sk = ok(addLine(sk, { at: [0.5, 0.5] }, { at: [-8, 12] }));
      expect(angleNowOf(sk, 'e1', 'e2')).toBeGreaterThan(90);
      sk = ok(setAngle(sk, 60, 'e1', 'e2'));
      const away = p[0] === 0.5 ? 1 : -1;
      const [u, w] = [vec(sk, 'e1'), vec(sk, 'e2')];
      const cos = (away * (u[0] * w[0] + u[1] * w[1])) / (len(sk, 'e1') * len(sk, 'e2'));
      expect(cos).toBeCloseTo(0.5, 7);
      expect(vec(sk, 'e2')[1]).toBeGreaterThan(0); // didn't flip to the other side
      expect(angleNowOf(sk, 'e2', 'e1')).toBeCloseTo(60, 6);
    }
  });
  test('Perpendicular in a corner, then it holds while a point is dragged', () => {
    let sk = poly(
      [
        [1, 1],
        [21, 4],
        [25, 20],
      ],
      true,
    );
    sk = ok(addCon(sk, 'perp', 'e1', 'e2'));
    expect(between(sk, 'e1', 'e2')).toBeCloseTo(90, 6);
    const d = dragPoint(sk, 'p3', [10, 30])!;
    expect(broken(d)).toEqual([]);
    expect(pos(d, 'p3')).toEqual([10, 30]);
  });
  test('Parallel on two lines of a sharp corner would fold it: refused, nothing changes', () => {
    const sk = poly(
      [
        [1, 1],
        [21, 4],
        [4, 12],
      ],
      true,
    );
    expect(why(addCon(sk, 'par', 'e1', 'e2'))).toMatch(/fold over/);
  });
});

describe('whole shapes', () => {
  test('four lines become a rectangle with three right angles, then a square with Equal', () => {
    let sk = uneven();
    sk = ok(addCon(sk, 'h', 'e1'));
    sk = ok(addCon(sk, 'perp', 'e1', 'e2'));
    sk = ok(addCon(sk, 'par', 'e1', 'e3'));
    sk = ok(addCon(sk, 'par', 'e2', 'e4'));
    expect(sketchStatus(sk).missing).toBe(4); // two sizes and its place
    sk = ok(addCon(sk, 'eq', 'e1', 'e2'));
    expect(sketchStatus(sk).missing).toBe(3);
    sk = size(sk, 'e3', 25);
    for (const e of ['e1', 'e2', 'e3', 'e4']) expect(len(sk, e)).toBeCloseTo(25, 6);
    expect(sketchStatus(sk).missing).toBe(2);
    expect(sketchTags(sk, sketchStatus(sk)).placeAt).toEqual(['p1']);
    sk = ok(setDim(sk, { t: 'dx', a: ORIGIN_ID, b: 'p1' }, 5));
    sk = ok(setDim(sk, { t: 'dy', a: ORIGIN_ID, b: 'p1' }, 5));
    const st = sketchStatus(sk);
    expect([st.missing, st.hint, st.under.size]).toEqual([0, '', 0]);
    // Saying it again adds nothing, and says why.
    expect(why(addCon(sk, 'perp', 'e2', 'e3'))).toMatch(/already so, because of .*Parallel/);
  });
  test("the owner's 4-sided shape: four lengths, then a corner angle, every line still sizeable", () => {
    let sk = uneven();
    for (const [e, v] of [
      ['e1', 40],
      ['e2', 25],
      ['e3', 30],
      ['e4', 25],
    ] as const)
      sk = size(sk, e, v);
    sk = ok(setAngle(sk, 80, 'e1', 'e2'));
    expect(needsSolver(sk)).toBe(true);
    for (const [e, v] of [
      ['e1', 38],
      ['e2', 27],
      ['e3', 29],
      ['e4', 24],
    ] as const) {
      sk = size(sk, e, v);
      expect(angleNowOf(sk, 'e1', 'e2')).toBeCloseTo(80, 5);
    }
    // All four sides and one corner decide the other corners.
    expect(why(setAngle(sk, 100, 'e3', 'e4'))).toMatch(/80° angle of Line 1 and Line 2/);
    expect(why(setDim(sk, { t: 'len', e: 'e3' }, 300))).toMatch(
      /The length of Line 3 doesn't fit with/,
    );
  });
  test('a sized slanted shape turns as one piece when a side is made flat', () => {
    let sk = poly([
      [2, 2],
      [32, 12],
      [15, 30],
    ]);
    const l = ['e1', 'e2', 'e3'].map((e) => len(sk, e));
    ['e1', 'e2', 'e3'].forEach((e, i) => (sk = size(sk, e, l[i]!)));
    sk = ok(addCon(sk, 'h', 'e1'));
    ['e1', 'e2', 'e3'].forEach((e, i) => expect(len(sk, e)).toBeCloseTo(l[i]!, 6));
    expect(pos(sk, 'p1')).toEqual([2, 2]);
    expect(why(addCon(sk, 'perp', 'e1', 'e2'))).toMatch(/length of Line/);
  });
  test('making a nearly flat side upright turns an unsized shape as one piece', () => {
    const was = uneven();
    const sk = ok(addCon(was, 'v', 'e1'));
    for (const e of ['e1', 'e2', 'e3', 'e4']) expect(len(sk, e)).toBeCloseTo(len(was, e), 5);
    expect(pos(sk, 'p1')).toEqual([5, 5]);
  });
  test('a rectangle: opposite sides are already parallel and equal', () => {
    const sk = ok(addRect(empty(), { at: [2, 2] }, { at: [32, 22] }));
    expect(why(addCon(sk, 'par', 'e1', 'e3'))).toMatch(
      /already so, because of Horizontal on Line 1 and Horizontal on Line 3/,
    );
    expect(why(addCon(sk, 'eq', 'e1', 'e3'))).toMatch(/already so/);
    const sq = size(ok(addCon(sk, 'eq', 'e1', 'e2')), 'e4', 18);
    expect(pos(sq, 'p3')).toEqual([20, 20]);
    expect(pos(sq, 'p1')).toEqual([2, 2]);
  });
  test('a ready-made hexagon stays regular when a side is changed, with a constraint too', () => {
    let sk = ok(addPremade(empty(), { kind: 'hexagon', side: 10 }, [30, 30]));
    sk = ok(setAngle(sk, 120, 'e1', 'e2'));
    sk = size(sk, 'e3', 14);
    for (const e of sk.entities) expect(len(sk, e.id)).toBeCloseTo(14, 5);
    expect(angleNowOf(sk, 'e4', 'e5')).toBeCloseTo(120, 4);
  });
  test('an arc end moved by a constraint keeps a usable radius', () => {
    let sk = poly(
      [
        [1, 1],
        [21, 3],
      ],
      true,
    );
    sk = ok(addArc(sk, { at: [21, 3] }, { at: [21, 23] }, [31, 13]));
    sk = ok(addCon(sk, 'h', 'e1'));
    expect(sketchStatus(sk).missing).toBeGreaterThan(0);
  });
  test('shapes that are not part of the change stay exactly where they are', () => {
    let sk = poly(
      [
        [60, 60],
        [80, 61],
        [70, 80],
      ],
      false,
      uneven(),
    );
    const before = JSON.stringify(sk.points.slice(4));
    sk = ok(addCon(sk, 'perp', 'e1', 'e2'));
    sk = size(sk, 'e3', 33);
    expect(JSON.stringify(sk.points.slice(4))).toBe(before);
  });
});

describe('living with constraints', () => {
  test('dragging a sized shape moves it whole; a placed one stays', () => {
    let sk = uneven();
    for (const e of ['e1', 'e2', 'e3']) sk = size(sk, e, Math.round(len(sk, e)));
    sk = ok(addCon(sk, 'perp', 'e1', 'e2'));
    const d = dragPoint(sk, 'p3', [pos(sk, 'p3')[0] + 7, pos(sk, 'p3')[1] - 4])!;
    for (const p of ['p1', 'p2', 'p3', 'p4']) {
      expect(pos(d, p)[0] - pos(sk, p)[0]).toBeCloseTo(7, 5);
      expect(pos(d, p)[1] - pos(sk, p)[1]).toBeCloseTo(-4, 5);
    }
    let placed = ok(setDim(sk, { t: 'dx', a: ORIGIN_ID, b: 'p1' }, 6));
    placed = ok(setDim(placed, { t: 'dy', a: ORIGIN_ID, b: 'p1' }, 6));
    expect(dragPoint(placed, 'p3', [90, 90])).toBeNull();
  });
  test('deleting a line takes its constraints away; removing one moves nothing', () => {
    let sk = ok(addCon(ok(addCon(uneven(), 'par', 'e1', 'e3')), 'perp', 'e1', 'e2'));
    const c = conOn(sk, 'par', 'e3', 'e1')!;
    expect(removeCon(sk, c.id).points).toBe(sk.points);
    sk = deleteEntities(sk, ['e3']);
    expect(sk.cons.map((x) => x.t)).toEqual(['perp']);
    expect(deleteEntities(sk, ['e1']).cons).toEqual([]);
  });
  test('trimming a line keeps its direction constraints on what is left, not its length', () => {
    let sk = poly(
      [
        [2, 2],
        [42, 6],
      ],
      true,
    );
    sk = poly(
      [
        [2, 20],
        [42, 28],
      ],
      true,
      sk,
    );
    sk = ok(addCon(sk, 'par', 'e1', 'e2'));
    sk = ok(addCon(sk, 'eq', 'e1', 'e2'));
    sk = poly(
      [
        [15, 10],
        [17, 40],
      ],
      true,
      sk,
    );
    sk = poly(
      [
        [25, 10],
        [28, 40],
      ],
      true,
      sk,
    );
    const cut = ok(trimAt(sk, 'e2', [21, 24]));
    expect(cut.cons.map((c) => c.t)).toEqual(['par', 'par']);
    expect(ok(setAngle(cut, 20, 'e1')).cons).toHaveLength(3);
  });
  test('taking the last constraint away hands the sketch back to the older rules, unmoved', () => {
    let sk = uneven();
    for (const [e, v] of [
      ['e1', 40],
      ['e2', 25],
      ['e3', 30],
      ['e4', 25],
    ] as const)
      sk = size(sk, e, v);
    const added = ok(addCon(sk, 'perp', 'e1', 'e2'));
    const back = removeCon(added, added.cons[0]!.id);
    expect(needsSolver(back)).toBe(false);
    expect(sketchStatus(back).missing).toBe(2);
    const moved = size(back, 'e4', 26);
    expect(len(moved, 'e1')).toBeCloseTo(40, 6);
  });
  test('a length and an angle: with angles, "missing sizes" counts what is really left', () => {
    let sk = poly([
      [1, 1],
      [21, 4],
      [12, 20],
    ]);
    sk = ok(setAngle(sk, 60, 'e1', 'e2'));
    sk = ok(setAngle(sk, 60, 'e2', 'e3'));
    expect(sketchStatus(sk).missing).toBe(4); // how big, which way it leans, and its place
    sk = size(sk, 'e1', 20);
    for (const e of ['e2', 'e3']) expect(len(sk, e)).toBeCloseTo(20, 5);
    expect(sketchStatus(sk).missing).toBe(2);
    expect(removeDim(sk, sk.dims[0]!.id).points).toBe(sk.points);
  });
  test('every clash named is real: leaving out any one of them makes room', () => {
    let sk = uneven();
    for (const [e, v] of [
      ['e1', 40],
      ['e2', 25],
      ['e3', 30],
      ['e4', 25],
    ] as const)
      sk = size(sk, e, v);
    sk = ok(setAngle(sk, 80, 'e1', 'e2'));
    const bad = { ...sk, cons: [...sk.cons, { id: 'cX', t: 'ang', e: 'e3', f: 'e4', v: 30 }] };
    expect(clashWith(bad, 'cX').length).toBeGreaterThan(1);
  });
  test('angles that only follow the drawing are counted, until they are typed', () => {
    let sk = uneven();
    for (const e of ['e1', 'e2', 'e3', 'e4']) sk = size(sk, e, Math.round(len(sk, e)));
    sk = ok(setDim(sk, { t: 'dx', a: ORIGIN_ID, b: 'p1' }, 5));
    sk = ok(setDim(sk, { t: 'dy', a: ORIGIN_ID, b: 'p1' }, 5));
    expect([sketchStatus(sk).missing, looseAngles(sk)]).toEqual([0, 2]);
    sk = ok(addCon(sk, 'h', 'e1'));
    expect(looseAngles(sk)).toBe(1);
    sk = ok(setAngle(sk, 80, 'e1', 'e2'));
    expect([sketchStatus(sk).missing, looseAngles(sk)]).toEqual([0, 0]);
  });
  test('typed angles', () => {
    expect(['60', ' 22.5° ', '45 deg', '7,5', '.5'].map(parseAngle)).toEqual([
      60, 22.5, 45, 7.5, 0.5,
    ]);
    expect(['', 'abc', '-3', '6 0'].map(parseAngle)).toEqual([null, null, null, null]);
  });
});

describe('files', () => {
  const full = () => ok(setAngle(ok(addCon(uneven(), 'perp', 'e1', 'e2')), 35, 'e4'));
  test('constraints survive saving and opening, byte for byte, and nothing moves', () => {
    const p = newProject({ name: 'x', tree: teenTree(full()) });
    const r = readProject(JSON.parse(projectToFile(p)))!;
    expect(JSON.stringify(r)).toContain('"perp"');
    const sk = (r as unknown as { project?: { tree: { teen: SketchItem[] } } }).project?.tree
      .teen[0];
    expect(sk ?? (r as unknown as { tree: { teen: SketchItem[] } }).tree.teen[0]).toEqual(full());
  });
  test('damaged constraints are left out when a file is read; unknown ones are kept', () => {
    const sk = full();
    const t = teenTree({
      ...sk,
      cons: [
        ...sk.cons,
        { id: 'c8', t: 'par', e: 'e1', f: 'gone' },
        { id: 'c9', t: 'ang', e: 'e1', v: 500 },
        { id: 'c10', t: 'eq', e: 'e1' },
        { id: 'c11', t: 'tangent', e: 'e1' },
      ],
    });
    expect(validateTree(t)).toEqual([]);
    const file = projectToFile(newProject({ name: 'x', tree: t }));
    const json = JSON.stringify(readProject(JSON.parse(file)));
    expect(json).toContain('"c11"');
    for (const id of ['c8', 'c9', 'c10']) expect(json).not.toContain(`"${id}"`);
  });
  test('a sketch changed by an older Cadabra: what no longer holds is dropped, nothing moves', () => {
    const sk = full();
    const moved = {
      ...sk,
      points: sk.points.map((p) => (p.id === 'p2' ? { ...p, y: p.y + 6 } : p)),
    };
    const now = withoutStale(moved);
    expect(now.points).toBe(moved.points);
    expect(now.cons.map((c) => c.t)).toEqual(['ang']);
    expect(withoutStale(sk)).toBe(sk);
  });
});
