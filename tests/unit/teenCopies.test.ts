// Milestone 9b without the kernel: holes, patterns and mirrors in the feature list (names,
// deleting what they copy), read back from files, damaged data, and where copies go.
import { describe, expect, test } from 'vitest';
import {
  after,
  circularMoves,
  mirrorMove,
  movePoint,
  moveSurface,
  rowMoves,
  STAY,
  sameMove,
  turnMove,
} from '../../src/model/copies';
import type { FeatureTree } from '../../src/model/featureTree';
import { sourceSurfaces } from '../../src/model/partSources';
import { repairTree } from '../../src/model/repair';
import {
  copyableBefore,
  deleteItems,
  deleteWithDependents,
  dependentsOf,
  insertItem,
  nextName,
} from '../../src/model/teenTree';
import type { FaceRef, TeenItem, V3 } from '../../src/model/teenTypes';
import { prepareFeature } from '../../src/model/teenValidate';
import { validateTree } from '../../src/model/validate';
import { newProject, readProject } from '../../src/project/project';
import { extrude, rectSketch, teenTree } from '../helpers/teen';

const top: FaceRef = { p: [20, 15, 10], n: [0, 0, 1], s: [{ i: 'x1', p: 'end', o: 1 }], one: true };
const items: TeenItem[] = [
  {
    id: 'h1',
    kind: 'hole',
    name: 'Hole 1',
    face: top,
    at: [{ id: '1', x: 5, y: 5 }],
    d: 4,
    depth: 5,
    through: true,
    top: { t: 'bore', d: 8, h: 3 },
  },
  {
    id: 'p1',
    kind: 'pattern',
    name: 'Pattern 1',
    of: ['h1'],
    a: { to: 'right', n: 3, gap: 10 },
    b: { to: 'back', n: 2, gap: 10 },
  },
  {
    id: 'o1',
    kind: 'circular',
    name: 'Circular pattern 1',
    of: ['x1', 'h1'],
    axis: { o: [0, 0, 0], x: [0, 0, 1] },
    n: 4,
    angle: 360,
  },
  { id: 'm1', kind: 'mirror', name: 'Mirror 1', of: ['p1'], plane: { base: 'right' } },
  { id: 'm2', kind: 'mirror', name: 'Mirror 2', of: [], plane: { face: top }, whole: true },
];
const base = () => teenTree(rectSketch('s1', 40, 30), extrude('x1', 's1', 10));
const full = () => items.reduce((t, x) => insertItem(t, x), base());
const ids = (t: FeatureTree) => (t.teen ?? []).map((x) => x.id);

describe('in the list', () => {
  test('names, and what can be copied', () => {
    expect(nextName(full(), 'hole')).toBe('Hole 2');
    expect(nextName(base(), 'circular')).toBe('Circular pattern 1');
    // A mirror of the whole part is not a shape of its own.
    expect(copyableBefore(full(), 99).map((x) => x.id)).toEqual(['x1', 'h1', 'p1', 'o1', 'm1']);
    expect(copyableBefore(full(), 2).map((x) => x.id)).toEqual(['x1']);
  });

  test('deleting: what has nothing left to copy goes too, the others copy the rest', () => {
    expect(dependentsOf(full(), 'h1').map((x) => x.id)).toEqual(['p1', 'm1']);
    const t = deleteWithDependents(full(), 'h1');
    expect(ids(t)).toEqual(['s1', 'x1', 'o1', 'm2']);
    expect(t.teen!.find((x) => x.id === 'o1')).toMatchObject({ of: ['x1'] });
    expect(dependentsOf(full(), 's1').map((x) => x.id)).toEqual(['x1']);
    expect(dependentsOf(full(), 'm1')).toEqual([]);
    const same = full();
    expect(deleteItems(same, ['m1']).teen![2]).toBe(same.teen![2]);
  });
});

describe('reading files', () => {
  test('a project with all of them comes back the same', () => {
    const p = newProject({ name: 'Plate', tree: full() });
    const r = readProject(JSON.parse(JSON.stringify(p)));
    expect(r.ok && r.project.tree).toEqual(full());
  });

  test('unreadable ones are caught by the light check, bad numbers are left to the engine', () => {
    const with_ = (id: string, patch: object) =>
      validateTree({
        ...full(),
        teen: full().teen!.map((x) => (x.id === id ? ({ ...x, ...patch } as TeenItem) : x)),
      })[0]?.code;
    expect(validateTree(full())).toEqual([]);
    for (const [id, patch] of [
      ['h1', { at: 'here' }],
      ['h1', { at: [null] }],
      ['h1', { at: [{ id: '1' }, { id: '1' }] }],
      ['h1', { at: Array.from({ length: 101 }, (_, i) => ({ id: `${i}`, x: 0, y: 0 })) }],
      ['h1', { face: 'top' }],
      ['h1', { top: 'wide' }],
      ['p1', { of: 'h1' }],
      ['p1', { of: [7] }],
      ['p1', { a: null }],
      ['p1', { b: 3 }],
      ['o1', { axis: { o: [0, 0], x: [0, 0, 1] } }],
      ['m1', { plane: { base: 'left' } }],
      ['m1', { plane: null }],
    ] as const)
      expect(with_(id, patch), JSON.stringify(patch).slice(0, 60)).toBe('bad-shape');
    expect(with_('h1', { d: null, at: [{ id: '1', x: null }] })).toBeUndefined();
    expect(with_('p1', { a: { to: 'up' } })).toBeUndefined();
  });

  test('damaged numbers never crash the surface list or the checks', () => {
    const bad = [
      { id: 'h1', patch: { d: null, face: { p: [1], n: 'up' }, top: { t: 'bore' } } },
      { id: 'p1', patch: { a: { to: 'nowhere', n: 1e12, gap: null }, b: {} } },
      { id: 'o1', patch: { n: 1e12, angle: null, axis: { o: [0, 0, 0], x: [0, 0, 0] } } },
      { id: 'm1', patch: { plane: { face: { p: 3 } } } },
    ];
    let t = full();
    for (const { id, patch } of bad)
      t = {
        ...t,
        teen: t.teen!.map((x) => (x.id === id ? ({ ...x, ...patch } as TeenItem) : x)),
      };
    expect(() => sourceSurfaces(t)).not.toThrow();
    for (const { id } of bad) {
      const x = t.teen!.find((y) => y.id === id)!;
      expect(x.kind !== 'sketch' && prepareFeature(t, x).ok).toBe(false);
    }
  });

  test('names and switches are repaired', () => {
    const t = repairTree({
      ...full(),
      teen: full().teen!.map((x) => ({ ...x, name: 5, through: 'yes', whole: 1 })),
    } as unknown as FeatureTree);
    expect(t.teen!.find((x) => x.id === 'o1')!.name).toBe('Circular pattern 1');
    expect(t.teen!.find((x) => x.id === 'h1')).toMatchObject({ through: false });
    expect(t.teen!.find((x) => x.id === 'm2')).not.toHaveProperty('whole');
  });
});

describe('where copies go', () => {
  const near = (p: V3, q: V3) => p.forEach((v, i) => expect(v).toBeCloseTo(q[i]!, 9));

  test('a grid: the first one is there already, and names stay when the count changes', () => {
    const three = rowMoves({ a: { to: 'left', n: 3, gap: 5 }, b: { to: 'up', n: 2, gap: 4 } });
    expect(three.map((m) => m.key)).toEqual(['1,0', '2,0', '0,1', '1,1', '2,1']);
    near(movePoint(three[4]!.move, [1, 2, 3]), [-9, 2, 7]);
    const four = rowMoves({ a: { to: 'left', n: 4, gap: 5 } });
    expect(sameMove(four.find((m) => m.key === '2,0')!.move, three[1]!.move)).toBe(true);
  });

  test('around an axis: a full circle is shared out, part of one goes end to end', () => {
    const full4 = circularMoves([10, 0, 0], [0, 0, 1], { n: 4, angle: 360 });
    expect(full4).toHaveLength(3);
    near(movePoint(full4[0]!.move, [15, 0, 2]), [10, 5, 2]);
    near(movePoint(full4[1]!.move, [15, 0, 2]), [5, 0, 2]);
    const part = circularMoves([10, 0, 0], [0, 0, 1], { n: 3, angle: 180 });
    near(movePoint(part[1]!.move, [15, 0, 2]), [5, 0, 2]);
  });

  test('mirrored, one after the other, and surfaces along with them', () => {
    const m = mirrorMove([1, 0, 0], 10).move;
    near(movePoint(m, [3, 4, 5]), [17, 4, 5]);
    expect(sameMove(after(m, m), STAY)).toBe(true);
    const turn = turnMove([0, 0, 0], [0, 0, 1], 90);
    near(movePoint(after(m, turn), [3, 4, 5]), movePoint(m, movePoint(turn, [3, 4, 5])));
    expect(moveSurface(m, { t: 'plane', n: [1, 0, 0], d: 4 })).toEqual({
      t: 'plane',
      n: [-1, 0, 0],
      d: -16,
    });
  });
});
