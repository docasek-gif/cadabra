// Milestone 9a without the kernel: fillets, chamfers and shells in the feature list, read back
// from files, damaged data, and whether there is a part to change.
import { describe, expect, test } from 'vitest';
import { emptyTree, type FeatureTree } from '../../src/model/featureTree';
import { edgeRefOk, faceRefOk } from '../../src/model/refCheck';
import { shownSketches } from '../../src/model/sketchShow';
import {
  deleteWithDependents,
  dependentsOf,
  hasSolid,
  insertItem,
  nextName,
  rolledBackTo,
  setSuppressed,
} from '../../src/model/teenTree';
import type { EdgeRef, TeenItem } from '../../src/model/teenTypes';
import { validateTree } from '../../src/model/validate';
import { repairTree } from '../../src/model/repair';
import { newProject, readProject } from '../../src/project/project';
import { extrude, rectSketch, teenTree } from '../helpers/teen';

const edge: EdgeRef = {
  k: 'line',
  a: [40, 0, 10],
  m: [40, 15, 10],
  b: [40, 30, 10],
  f: [{ n: [1, 0, 0], s: [{ i: 'x1', p: 'e2', o: 1 }] }, { n: [0, 0, 1] }],
  one: true,
};
const base = () => teenTree(rectSketch('s1', 40, 30), extrude('x1', 's1', 10));
const items: TeenItem[] = [
  { id: 'f1', kind: 'fillet', name: 'Fillet 1', edges: [edge], r: 2 },
  { id: 'c1', kind: 'chamfer', name: 'Chamfer 1', edges: [edge], d: 2 },
  { id: 'h1', kind: 'shell', name: 'Shell 1', faces: [{ p: [20, 15, 10], n: [0, 0, 1] }], t: 2 },
];
const full = () => items.reduce((t, x) => insertItem(t, x), base());

describe('in the list', () => {
  test('names, and deleting the sketch leaves them (they say so when their edge is gone)', () => {
    expect(nextName(full(), 'fillet')).toBe('Fillet 2');
    expect(nextName(base(), 'shell')).toBe('Shell 1');
    expect(dependentsOf(full(), 's1').map((f) => f.id)).toEqual(['x1']);
    expect(deleteWithDependents(full(), 's1').teen!.map((x) => x.id)).toEqual(['f1', 'c1', 'h1']);
  });

  test('a sketch nothing is made from still shows, with these in the list', () => {
    expect(shownSketches(full(), new Set())).toEqual([]);
    const t = insertItem(full(), rectSketch('s2', 5, 5, undefined, undefined, 'Sketch 2'));
    expect(shownSketches(t, new Set()).map((s) => s.id)).toEqual(['s2']);
  });

  test('is there a part to change?', () => {
    expect(hasSolid(emptyTree())).toBe(false);
    expect(hasSolid(base())).toBe(true);
    expect(hasSolid(rolledBackTo(base(), 1))).toBe(false);
    expect(hasSolid(setSuppressed(base(), 'x1', true))).toBe(false);
  });
});

describe('reading files', () => {
  test('a project with all three comes back the same', () => {
    const p = newProject({ name: 'Box', tree: full() });
    const r = readProject(JSON.parse(JSON.stringify(p)));
    expect(r.ok && r.project.tree).toEqual(full());
  });

  test('the light check wants a list of picks; the rest is for the engine to explain', () => {
    expect(validateTree(full())).toEqual([]);
    const bad = (patch: object): FeatureTree => ({
      ...full(),
      teen: full().teen!.map((x) => (x.id === 'f1' ? ({ ...x, ...patch } as TeenItem) : x)),
    });
    expect(validateTree(bad({ edges: 'all' }))[0]?.code).toBe('bad-shape');
    expect(validateTree(bad({ edges: Array(101).fill(edge) }))[0]?.code).toBe('bad-shape');
    expect(validateTree(bad({ edges: [null, 5] }))).toEqual([]);
  });

  test('names and flags are repaired', () => {
    const t = {
      ...full(),
      teen: full().teen!.map((x) => (x.id === 'h1' ? { ...x, name: 7, suppressed: 'yes' } : x)),
    } as unknown as FeatureTree;
    const h = repairTree(t).teen!.find((x) => x.id === 'h1')!;
    expect(h.name).toMatch(/^Shell/);
    expect('suppressed' in h && typeof h.suppressed !== 'boolean').toBe(false);
  });

  test('damaged picks are told apart from good ones', () => {
    expect(edgeRefOk(edge)).toBe(true);
    for (const bad of [
      null,
      7,
      {},
      { ...edge, k: 'zigzag' },
      { ...edge, m: [1, 2] },
      { ...edge, a: [1, 2, null] },
      { ...edge, k: 'circle' },
      { ...edge, f: [edge.f[0]] },
      { ...edge, f: [{ n: [3, 0, 0] }, edge.f[1]] },
      { ...edge, f: [{ n: [1, 0, 0], s: [{ i: 1 }] }, edge.f[1]] },
      { ...edge, f: [{ n: [1, 0, 0], s: [null] }, edge.f[1]] },
    ])
      expect(edgeRefOk(bad)).toBe(false);
    expect(faceRefOk({ p: [0, 0, 1], n: [0, 0, 1] })).toBe(true);
    expect(faceRefOk({ p: [0, 0, 1], n: [0, 0, 2] })).toBe(false);
    expect(faceRefOk({ p: [0, 0, 1e9], n: [0, 0, 1] })).toBe(false);
  });
});
