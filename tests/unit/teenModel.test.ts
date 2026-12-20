// Teen tree editing (rollback, insert, delete with dependents, names), sketch profiles,
// reading teen projects back (also damaged ones and what an older app does), and units.
import { describe, expect, test } from 'vitest';
import { box, emptyTree, type FeatureTree } from '../../src/model/featureTree';
import { formatPlain, parseLength } from '../../src/model/units';
import { addCircle, addLine, addRect, newSketch } from '../../src/model/sketchEdit';
import { BASE_PLANES } from '../../src/model/sketchGeom';
import { regionsBesideAxis, axisLine, sketchRegions } from '../../src/model/sketchProfile';
import {
  activeItems,
  defaultSketchFor,
  deleteItems,
  deleteWithDependents,
  dependentsOf,
  hasContent,
  insertItem,
  nextName,
  renameItem,
  rollbackOf,
  setRollback,
  setSuppressed,
} from '../../src/model/teenTree';
import { validateTree } from '../../src/model/validate';
import { addShape } from '../../src/workspace/actions';
import { newProject, projectFromFile, projectToFile, readProject } from '../../src/project/project';
import { ORIGIN_ID, type SketchItem } from '../../src/model/teenTypes';
import { blockWithHole, cut, extrude, ok, rectSketch } from '../helpers/teen';

describe('teen tree', () => {
  test('the rollback bar: missing = everything; inserting goes in at the bar', () => {
    const t = blockWithHole();
    expect(rollbackOf(t)).toBe(4);
    expect(t.rollback).toBeUndefined();
    const r = setRollback(t, 2);
    expect(r.rollback).toBe(2);
    expect(activeItems(r).map((x) => x.id)).toEqual(['s1', 'x1']);
    const ins = insertItem(r, extrude('x2', 's1', 3));
    expect(ins.teen!.map((x) => x.id)).toEqual(['s1', 'x1', 'x2', 's2', 'c1']);
    expect(ins.rollback).toBe(3);
    expect(setRollback(ins, 99).rollback).toBeUndefined();
    expect(setRollback(ins, -5).rollback).toBe(0);
  });

  test('deleting a sketch takes the features that use it; the bar stays under the same items', () => {
    const t = setRollback(blockWithHole(), 3); // s1 x1 s2 | c1
    expect(dependentsOf(t, 's2').map((f) => f.id)).toEqual(['c1']);
    const d = deleteWithDependents(t, 's2');
    expect(d.teen!.map((x) => x.id)).toEqual(['s1', 'x1']);
    expect(d.rollback).toBeUndefined();
    const d2 = deleteItems(setRollback(blockWithHole(), 3), ['s1']);
    expect(d2.teen!.map((x) => x.id)).toEqual(['x1', 's2', 'c1']);
    expect(d2.rollback).toBe(2);
    // Deleting everything leaves a plain tree.
    expect(deleteItems(blockWithHole(), ['s1', 'x1', 's2', 'c1'])).toEqual(emptyTree());
  });

  test('names, renaming, switching off, the default sketch, content', () => {
    const t = blockWithHole();
    expect(nextName(t, 'sketch')).toBe('Sketch 3');
    expect(nextName(t, 'revolve')).toBe('Revolve 1');
    expect(renameItem(t, 'x1', '  Base\nplate ').teen![1]!.name).toBe('Base plate');
    expect(renameItem(t, 'x1', '   ')).toBe(t);
    expect(setSuppressed(t, 'c1', true).teen![3]).toMatchObject({ suppressed: true });
    expect(setSuppressed(t, 's1', true)).toBe(t); // sketches can't be switched off
    expect(defaultSketchFor(setRollback(t, 3))!.id).toBe('s2');
    expect(hasContent(emptyTree())).toBe(false);
    expect(hasContent({ ...emptyTree(), teen: [rectSketch('s1', 5, 5)] })).toBe(false);
    expect(hasContent(t)).toBe(true);
  });

  test('kid actions keep the teen list (a kid shape added to a teen part)', () => {
    const t = blockWithHole();
    const k = addShape(t, 'box', 'in').tree;
    expect(k.teen).toEqual(t.teen);
  });
});

describe('profiles', () => {
  const sk = () => newSketch('s', 'Sketch 1', BASE_PLANES.top, { base: 'top' });

  test('loose ends, branches, crossings and nothing at all', () => {
    expect(sketchRegions(sk())).toMatchObject({ ok: false, problem: 'empty' });
    const line = ok(addLine(sk(), { at: [0, 0] }, { at: [10, 0] }));
    expect(sketchRegions(line)).toMatchObject({ ok: false, problem: 'open' });
    let tri = ok(addLine(sk(), { at: [0, 0] }, { at: [10, 0] }));
    tri = ok(addLine(tri, { at: [10, 0] }, { at: [0, 10] }));
    tri = ok(addLine(tri, { at: [0, 10] }, { at: [0, 0] }));
    expect(sketchRegions(tri)).toMatchObject({ ok: true });
    const branch = ok(addLine(tri, { at: [0, 0] }, { at: [-5, -5] }));
    expect(sketchRegions(branch)).toMatchObject({ ok: false, problem: 'branch' });
    // Two rectangles that overlap cross each other.
    let two = ok(addRect(sk(), { at: [0, 0] }, { at: [10, 10] }));
    two = ok(addRect(two, { at: [5, 5] }, { at: [15, 15] }));
    expect(sketchRegions(two)).toMatchObject({ ok: false, problem: 'crossing' });
    // A bow tie crosses itself.
    let bow = ok(addLine(sk(), { at: [0, 0] }, { at: [10, 10] }));
    bow = ok(addLine(bow, { at: [10, 10] }, { at: [10, 0] }));
    bow = ok(addLine(bow, { at: [10, 0] }, { at: [0, 10] }));
    bow = ok(addLine(bow, { at: [0, 10] }, { at: [0, 0] }));
    expect(sketchRegions(bow)).toMatchObject({ ok: false, problem: 'crossing' });
  });

  test('nesting: a hole in a plate, an island in the hole', () => {
    let s = ok(addRect(sk(), { at: [0, 0] }, { at: [40, 40] }));
    s = ok(addCircle(s, { at: [20, 20] }, 10));
    s = ok(addCircle(s, { at: [20, 20] }, 4));
    const r = sketchRegions(s);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.regions).toHaveLength(2);
    expect(r.regions.map((x) => x.holes.length).sort()).toEqual([0, 1]);
  });

  test('revolve axis: a loose axis line is left out of the shape; one side only', () => {
    let s = ok(addRect(sk(), { at: [5, 0] }, { at: [10, 10] }));
    s = ok(addLine(s, { id: ORIGIN_ID }, { at: [0, 20] }));
    const axisId = s.entities.at(-1)!.id;
    expect(sketchRegions(s)).toMatchObject({ ok: false, problem: 'open' });
    const r = sketchRegions(s, axisId);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(regionsBesideAxis(r.regions, axisLine(s, axisId)!)).toBe(true);
    expect(regionsBesideAxis(r.regions, { p: [7, 0], d: [0, 1] })).toBe(false);
  });
});

describe('reading teen projects', () => {
  const fileOf = (tree: FeatureTree) => projectToFile(newProject({ name: 'Part', tree }));

  test('a teen part makes a full round trip through a .cadabra file', () => {
    const t = setRollback(blockWithHole(), 3);
    const r = projectFromFile(fileOf(t));
    expect(r.ok && r.project.tree).toEqual(t);
  });

  test('damaged teen items: unreadable = the tree falls back; small damage is repaired', () => {
    const t = blockWithHole();
    const broken = structuredClone(t) as unknown as { teen: Record<string, unknown>[] };
    broken.teen[0]!.points = 'nope';
    const p = newProject({ tree: emptyTree() });
    // Newest tree unreadable, with a good undo step: the good one is used.
    const r = readProject({ ...p, tree: broken, past: [t] });
    expect(r.ok && r.project.tree).toEqual(t);
    // No good step: the project is damaged (never a crash).
    expect(readProject({ ...p, tree: broken, past: [] })).toEqual({ ok: false, reason: 'damaged' });
    // Unknown kind, duplicate ids, teen not a list.
    for (const bad of [
      { ...t, teen: [{ id: 'z', kind: 'fillet', name: 'F' }] },
      { ...t, teen: [...t.teen!, t.teen![0]] },
      { ...t, teen: 'x' },
      { ...t, features: [box({ id: 's1' })] },
    ]) {
      expect(
        validateTree(bad as FeatureTree).some(
          (e) => e.code === 'bad-shape' || e.code === 'bad-tree',
        ),
      ).toBe(true);
    }
    // Repairable: names, switches, sizes pointing at nothing, rollback out of range, unknown constraint kinds kept.
    const fixable = structuredClone(t) as unknown as Record<string, unknown> & {
      teen: Record<string, unknown>[];
    };
    fixable.rollback = 77;
    fixable.teen[0]!.name = 42;
    fixable.teen[0]!.on = { base: 'sideways' };
    (fixable.teen[0]!.dims as unknown[]).push(
      { id: 'dz', t: 'len', e: 'nope', v: 3 },
      { id: 'dq', t: 'r', e: 'e1', v: -1 },
    );
    (fixable.teen[0]!.cons as unknown[]).push({ id: 'c9', t: 'tangent', e: 'e1', f: 'e2' }, 'junk');
    fixable.teen[1]!.flip = 'yes';
    fixable.teen[3]!.through = 1;
    const fr = readProject({ ...p, tree: fixable });
    expect(fr.ok).toBe(true);
    if (!fr.ok) return;
    const ft = fr.project.tree;
    expect(ft.rollback).toBeUndefined();
    const s1 = ft.teen![0] as SketchItem;
    expect(s1.name).toBe('Sketch 1');
    expect(s1.on).toEqual({ base: 'top' });
    expect(s1.dims).toEqual((t.teen![0] as SketchItem).dims);
    expect(s1.cons.map((c) => c.t)).toEqual(['h', 'v', 'h', 'v', 'tangent']);
    expect(ft.teen![1]).not.toHaveProperty('flip');
    expect(ft.teen![3]).toMatchObject({ through: false });
  });

  test('what an older app does with a teen file: it reads it (kid shapes only), keeps the teen data, never crashes', () => {
    // An older app's check only looks at `features`: the same light check, minus the teen list.
    const t: FeatureTree = { ...blockWithHole(), features: [box({ id: 'k1' })] };
    const oldView = { version: 1, features: t.features } as FeatureTree;
    expect(validateTree(oldView)).toEqual([]);
    // The older readProject copied the whole tree object, so the teen list survives a save.
    const r = readProject(JSON.parse(fileOf(t)) as unknown);
    expect(r.ok && r.project.tree.teen).toEqual(t.teen);
  });

  test('a kid project opens exactly as before', () => {
    const kid: FeatureTree = { version: 1, features: [box({ id: 'k1', color: 'blue' })] };
    const r = projectFromFile(fileOf(kid));
    expect(r.ok && r.project.tree).toEqual(kid);
  });
});

describe('typing lengths', () => {
  test('decimal inches, fractions, mm, units in the text', () => {
    expect(parseLength('0.875', 'in')).toBeCloseTo(22.225);
    expect(parseLength('7/8', 'in')).toBeCloseTo(22.225);
    expect(parseLength('1 3/4', 'in')).toBeCloseTo(44.45);
    expect(parseLength('2"', 'mm')).toBeCloseTo(50.8);
    expect(parseLength('22 mm', 'in')).toBe(22);
    expect(parseLength('2,5', 'mm')).toBe(2.5);
    expect(parseLength('.5', 'in')).toBeCloseTo(12.7);
    for (const bad of ['', 'abc', '1/0', '--2', '3 in in', 'NaN'])
      expect(parseLength(bad, 'in')).toBeNull();
    expect(formatPlain(22.225, 'in')).toBe('0.875');
    expect(formatPlain(25.4, 'in')).toBe('1');
    expect(formatPlain(22.225, 'mm')).toBe('22.23');
  });
});

void cut;
