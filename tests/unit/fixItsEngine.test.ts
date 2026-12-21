// @vitest-environment node
// Milestone 9c with the real CAD kernel: fix-it hints for every way a step can fail. Every
// change a hint offers is made here, and must really build.
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { buildTree, partTopo, tryBuild } from '../../src/engine/core';
import { box, emptyTree, type FeatureTree } from '../../src/model/featureTree';
import { findFixes, openers, type Ask, type Hints } from '../../src/model/fixIts';
import {
  findItem,
  insertItem,
  moveBefore,
  replaceItem,
  rolledBackTo,
  setSuppressed,
  teenItems,
} from '../../src/model/teenTree';
import { AXIS_Y, type TeenItem } from '../../src/model/teenTypes';
import { block, circular, hole, mirror, pattern, row } from '../helpers/copies';
import {
  and,
  atZ,
  chamfer,
  facing,
  facingUp,
  fillet,
  midAt,
  shell,
  upright,
} from '../helpers/edits';
import { startEngineForTests } from '../helpers/engineSetup';
import { circleSketch, cut, extrude, rectSketch, revolve, teenTree } from '../helpers/teen';
import { word } from '../helpers/text';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(startEngineForTests, 60_000);

let tries = 0;
const ask: Ask = {
  try: async (t) => {
    tries++;
    return Promise.resolve(tryBuild(t));
  },
  topo: async (t) => {
    const r = partTopo(t);
    return Promise.resolve(r.ok && r.part ? r.part.topo : null);
  },
};
const change = (t: FeatureTree, id: string, patch: object): FeatureTree =>
  replaceItem(t, { ...findItem(t, id)!, ...patch } as TeenItem);

/** The hints for a part that can't be built; every change in them is checked. */
async function hints(t: FeatureTree, unit: 'mm' | 'in' = 'mm', max = 4): Promise<Hints> {
  const r = buildTree(t);
  if (r.ok) throw new Error('it builds');
  const before = JSON.stringify(t);
  tries = 0;
  const h = await findFixes(t, r.errors[0]!, unit, ask, { max });
  expect(tries).toBeLessThanOrEqual(31);
  expect(JSON.stringify(t)).toBe(before);
  const at = teenItems(t).findIndex((x) => x.id === h.error.featureId);
  for (const f of h.fixes) {
    if (f.do !== 'change') throw new Error('not a change');
    const fixed = f.edit(t);
    expect(fixed, f.label).not.toBe(t);
    const now = tryBuild(rolledBackTo(fixed, at + 1));
    expect(now.ok, `${f.label}: ${JSON.stringify(now)}`).toBe(true);
  }
  // Whatever is wrong, there is a way out.
  expect(h.fixes.at(-1)!.key).toMatch(/off|back/);
  return h;
}
const labels = async (t: FeatureTree, unit: 'mm' | 'in' = 'mm') =>
  (await hints(t, unit)).fixes.map((f) => f.label);

const plate = () => block(40, 30, 10);

describe('sketch features', () => {
  test('an open sketch: edit it, or switch the step off', async () => {
    const sk = rectSketch('s1', 40, 30);
    const open = { ...sk, entities: sk.entities.slice(0, 3) };
    const t = teenTree(open, extrude('x1', 's1', 10));
    expect(await labels(t)).toEqual(['Switch off Extrude 1']);
    const e = buildTree(t);
    expect(!e.ok && openers(t, e.errors[0]!)).toMatchObject([
      { label: 'Edit Sketch 1', do: 'sketch', id: 's1' },
    ]);
  });
  test('its sketch is missing: use another', async () => {
    const t = change(plate(), 'x1', { sketch: 'gone' });
    expect(await labels(t)).toEqual(['Use Sketch 1', 'Switch off Extrude 1']);
  });
  test('sizes out of range', async () => {
    expect(await labels(change(plate(), 'x1', { depth: 0.01 }))).toContain('Make the depth 1 mm');
    expect(await labels(change(plate(), 'x1', { depth: 0.01 }), 'in')).toContain(
      'Make the depth 0.05 in',
    );
    expect(await labels(change(plate(), 'x1', { depth: 99_999 }))).toContain(
      'Make the depth 2000 mm',
    );
  });
  test('a cut that misses, and one with nothing to cut', async () => {
    const above = teenTree(
      ...teenItems(plate()),
      rectSketch('s2', 10, 10),
      cut('c1', 's2', { through: false, depth: 4 }),
    );
    expect(await labels(above)).toEqual([
      'Cut the other way',
      'Cut through all',
      'Switch off Cut 1',
    ]);
    const first = teenTree(rectSketch('s1', 40, 30), cut('c1', 's1', { through: false, depth: 4 }));
    expect(await labels(first)).toEqual(['Make it an Extrude instead', 'Switch off Cut 1']);
    const off = setSuppressed(above, 'x1', true);
    expect((await labels(change(off, 'c1', { flip: true })))[0]).toBe('Switch Extrude 1 back on');
  });
  test('a revolve around the wrong line', async () => {
    const t = teenTree(circleSketch('s1', 0, 20, 5), revolve('r1', 's1', AXIS_Y));
    expect(await labels(t)).toEqual([
      "Spin around the sketch's across axis",
      'Switch off Revolve 1',
    ]);
  });
});

describe('fillet, chamfer, shell', () => {
  test('too big: the biggest nice size that fits, in the unit in use', async () => {
    const t = fillet(plate(), and(atZ(10), midAt(40, 15, 10)), 60);
    const mm = await labels(t);
    expect(mm[0]).toMatch(/^Use a smaller radius: [\d.]+ mm$/);
    const best = Number(/[\d.]+/.exec(mm[0]!)![0]);
    expect(best).toBeGreaterThanOrEqual(6);
    expect((await labels(t, 'in'))[0]).toMatch(/^Use a smaller radius: 0\.\d+ in$/);
    expect((await labels(chamfer(plate(), upright, 25)))[0]).toMatch(/^Use a smaller size: /);
    expect((await labels(shell(plate(), facingUp(), 18)))[0]).toMatch(/^Use thinner walls: /);
  });
  test('a shell after a fillet: put it before', async () => {
    const t = shell(fillet(plate(), atZ(10), 1), facingUp(10), 2);
    expect(await labels(t)).toContain('Move Shell 1 before Fillet 1');
  });
  test('some of the picked edges are gone', async () => {
    let t = fillet(plate(), upright, 2);
    t = insertItem(t, chamfer(plate(), midAt(0, 0, 5), 5).teen!.at(-1)!);
    t = moveBefore(t, 'ch1', 'f1');
    const l = await labels(t);
    expect(l[0]).toBe('Leave out the edge that is gone');
  });
  test('the part is switched off', async () => {
    const t = setSuppressed(fillet(plate(), upright, 2), 'x1', true);
    expect((await labels(t))[0]).toBe('Switch Extrude 1 back on');
  });
});

describe('holes', () => {
  test('off the face', async () => {
    expect((await labels(hole(plate(), [[90, 5]])))[0]).toBe('Move it to the middle of the face');
    expect(
      (await labels(hole(plate(), [[5, 5], [90, 5], [20, 20]])))[0], // prettier-ignore
    ).toBe('Leave out the hole that misses');
  });
  test('its face is gone', async () => {
    const t = hole(plate(), [[20, 15]]);
    const gone = change(t, 'h1', { face: { p: [20, 15, 14], n: [0, 0, 1] } });
    expect((await labels(gone))[0]).toBe('Put it on the closest face that looks the same way');
  });
  test('a screw head that is too small, or deeper than the hole', async () => {
    const t = hole(plate(), [[20, 15]], { top: { t: 'bore', d: 3, h: 2 } });
    expect((await labels(t))[0]).toBe('Make the screw head 8 mm wide');
    const u = hole(plate(), [[20, 15]], {
      through: false,
      depth: 3,
      top: { t: 'bore', d: 8, h: 4 },
    });
    expect((await labels(u))[0]).toBe('Make the hole deeper: 6 mm');
  });
});

describe('copies', () => {
  test('a row that runs off the part', async () => {
    const t = pattern(hole(plate(), [[30, 15]]), ['h1'], row('right', 3, 12));
    const l = await labels(t);
    expect(l[0]).toBe('Go toward the left instead');
    const u = pattern(hole(plate(), [[20, 15]]), ['h1'], row('right', 6, 12));
    expect(await labels(u)).toEqual(
      expect.arrayContaining(['Put them closer together: 4 mm', 'Make 2 of them']),
    );
  });
  test('too many', async () => {
    const t = pattern(hole(plate(), [[2, 15]], { d: 0.2 }), ['h1'], row('right', 150, 0.2));
    expect((await labels(t))[0]).toBe('Make 101 of them');
  });
  test('what it copies is switched off', async () => {
    const t = pattern(hole(plate(), [[5, 15]]), ['h1'], row('right', 3, 12));
    expect(await labels(setSuppressed(t, 'h1', true))).toEqual([
      'Switch Hole 1 back on',
      'Copy Extrude 1 instead',
      'Switch off Pattern 1',
    ]);
  });
  test('switching off a hole takes its pattern along', async () => {
    const t = pattern(hole(plate(), [[5, 15]]), ['h1'], row('right', 3, 12));
    const far = change(t, 'h1', { at: [{ id: '1', x: 90, y: 15 }] });
    expect((await labels(far)).at(-1)).toBe('Switch off Hole 1 and Pattern 1');
  });
  test('around a line off the part, or around a round side that is gone', async () => {
    const t = circular(hole(plate(), [[8, 15]]), ['h1'], 4, [90, 90, 0]);
    expect((await labels(t))[0]).toBe('Turn around the middle of the part');
    const lost = circular(hole(plate(), [[12, 15]]), ['h1'], 4, [20, 15, 0], {
      axis: { o: [20, 15, 0], x: [0, 0, 1], s: [{ i: 'nope', p: '1', o: 1 }] },
    });
    expect((await labels(lost))[0]).toBe('Turn around the same line as before');
  });
  test('mirrors', async () => {
    const t = mirror(hole(plate(), [[8, 8]]), ['h1'], 'right');
    expect(await labels(t)).toEqual(['Mirror the whole part', 'Switch off Mirror 1']);
    const w = mirror(word(plate(), 'Hi', [20, 15]), [], 'right', { whole: true });
    expect(await labels(w)).toContain('Move Mirror 1 before Text 1');
  });
});

describe('text', () => {
  test('hanging off the face: the middle, or smaller', async () => {
    const t = word(plate(), 'Hello', [34, 15], { size: 10 });
    const l = await labels(t);
    expect(l[0]).toBe('Move it to the middle of the face');
    expect(l[1]).toMatch(/^Make the letters smaller: [\d.]+ mm$/);
    const long = word(plate(), 'Hello world', [80, 15], { size: 20, cut: true });
    expect((await labels(long))[0]).toMatch(/^Move it to the middle of the face, [\d.]+ mm tall$/);
  });
  test('cut too deep', async () => {
    const t = word(plate(), 'Bob', [20, 15], { cut: true, depth: 12 });
    expect(await labels(t)).toEqual([
      'Cut less deep: 8 mm',
      'Raise the letters instead',
      'Switch off Text 1',
    ]);
  });
  test('cut into nothing', async () => {
    const t = word(emptyTree(), 'Hi', [0, 0], { cut: true }, 'top');
    expect((await labels(t))[0]).toBe('Raise the letters instead');
  });
  test('its face is gone', async () => {
    const t = change(word(plate(), 'Hi', [20, 15], {}, facing([1, 0, 0])), 't1', {
      on: { face: { p: [55, 15, 5], n: [1, 0, 0] } },
      x: 15,
      y: 5,
      size: 5,
    });
    expect((await labels(t))[0]).toBe('Put it on the closest face that looks the same way');
  });
});

describe('the way out', () => {
  test('an earlier step that is broken too is named, not the later one', async () => {
    let t = hole(plate(), [[90, 5]]);
    t = insertItem(t, {
      id: 'p1',
      kind: 'pattern',
      name: 'Pattern 1',
      of: [],
      a: row('right', 2, 5),
    });
    const h = await hints(t);
    expect(h.error.featureId).toBe('h1');
    expect(h.fixes.map((f) => f.label)).toContain('Move it to the middle of the face');
  });
  test('a kid shape: fixed in Kid mode; nothing to point at: undo', () => {
    const kid = box({ size: { x: -1, y: 5, z: 5 } });
    const r = buildTree({ version: 1, features: [kid] });
    expect(!r.ok && openers({ version: 1, features: [kid] }, r.errors[0]!)[0]).toMatchObject({
      do: 'kid',
    });
    expect(
      openers(emptyTree(), { featureId: '', code: 'kernel-failed', message: 'x' })[0],
    ).toMatchObject({ do: 'undo' });
  });
  test('stops when it is no longer wanted, and survives an engine that dies', async () => {
    const t = fillet(plate(), upright, 60);
    const r = buildTree(t);
    if (r.ok) throw new Error();
    let n = 0;
    const counting: Ask = { ...ask, try: (x) => (n++, ask.try(x)) };
    await findFixes(t, r.errors[0]!, 'mm', counting, { stop: () => n > 2 });
    expect(n).toBeLessThanOrEqual(3);
    const dead: Ask = { try: () => Promise.reject(new Error('gone')), topo: ask.topo };
    expect((await findFixes(t, r.errors[0]!, 'mm', dead)).fixes).toEqual([]);
  });
});
