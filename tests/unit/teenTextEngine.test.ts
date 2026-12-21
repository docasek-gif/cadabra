// @vitest-environment node
// Milestone 9c with the real CAD kernel: 3D text on every kind of face, raised and cut, closed
// print files, words that never read backwards, copies, plain refusals and the print check.
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { buildTree, heapBytes } from '../../src/engine/core';
import { analyzeTree, exportTree } from '../../src/engine/printCore';
import { emptyTree, text, type FeatureTree } from '../../src/model/featureTree';
import { BASE_PLANES, cross } from '../../src/model/sketchGeom';
import { findItem, replaceItem, setSuppressed } from '../../src/model/teenTree';
import type { TeenItem, V3 } from '../../src/model/teenTypes';
import { checkPrintable } from '../../src/print/rules';
import { presetById } from '../../src/print/presets';
import { block, circular, hole, mirror, pattern, row } from '../helpers/copies';
import { and, facing, facingUp, fillet, mid, upright } from '../helpers/edits';
import { startEngineForTests } from '../helpers/engineSetup';
import { edgeCheck, parse3mf, parseStl, readStoredZip, volume } from '../helpers/printFiles';
import { extrude, rectSketch, teenTree } from '../helpers/teen';
import { word } from '../helpers/text';

// Letters have many small sides: a word takes the kernel a second or two.
vi.setConfig({ testTimeout: 60_000 });
beforeAll(startEngineForTests, 60_000);

const BED = { x: 256, y: 256, z: 256 };
const P1S = presetById('bambu-p1s');
const breathe = () => new Promise((r) => setTimeout(r, 0));

function build(t: FeatureTree) {
  const r = buildTree(t);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.model;
}
function failure(t: FeatureTree) {
  const r = buildTree(t);
  if (r.ok) throw new Error(`built, volume ${r.model.volume}`);
  return r.errors[0]!;
}
const change = (t: FeatureTree, id: string, patch: object): FeatureTree =>
  replaceItem(t, { ...findItem(t, id)!, ...patch } as TeenItem);
/** The same word as kid mode's letters: a second opinion on its volume. */
const letters = (s: string, size = 10, thickness = 2) =>
  build({ version: 1, features: [text({ text: s, size, thickness })] }).volume;

function meshes(t: FeatureTree) {
  const stl = exportTree(t, BED, 'stl', 'part');
  const mf = exportTree(t, BED, '3mf', 'part');
  if (!stl.ok || !mf.ok) throw new Error('export failed');
  const xml = new TextDecoder().decode(readStoredZip(mf.bytes).get('3D/3dmodel.model')!);
  return [
    [parseStl(stl.bytes).mesh, 1e-4],
    [parse3mf(xml).mesh, 1e-5],
  ] as const;
}
function expectPrintable(t: FeatureTree, name = '') {
  const v = build(t).volume;
  for (const [m, grid] of meshes(t)) {
    expect(edgeCheck(m, grid), name).toMatchObject({ open: 0, overused: 0 });
    expect(Math.abs(volume(m) - v) / v, name).toBeLessThan(0.01);
  }
}

/**
 * Where the weight of the letters beyond a plane lies, as a reader in front of it sees it:
 * right and up of the middle of their box. An L has it at the lower left.
 */
function weight(
  t: FeatureTree,
  n: V3,
  d: number,
  up: V3,
  only: (p: V3) => boolean = () => true,
): { right: number; up: number } {
  const m = build(t).mesh;
  const right = cross(up, n); // looking along −n with `up` up
  const at = (i: number): V3 => [
    m.vertices[i * 3]!,
    m.vertices[i * 3 + 1]!,
    m.vertices[i * 3 + 2]!,
  ];
  const along = (p: V3, v: V3) => p[0] * v[0] + p[1] * v[1] + p[2] * v[2];
  let area = 0;
  const sum = [0, 0];
  const lo = [Infinity, Infinity];
  const hi = [-Infinity, -Infinity];
  for (let k = 0; k < m.triangles.length; k += 3) {
    const p = [0, 1, 2].map((j) => at(m.triangles[k + j]!));
    if (!p.every((q) => Math.abs(along(q, n) - d) < 1e-3 && only(q))) continue;
    const [a, b, c] = p.map((q) => [along(q, right), along(q, up)]) as [number, number][];
    const s =
      Math.abs((b![0]! - a![0]!) * (c![1]! - a![1]!) - (c![0]! - a![0]!) * (b![1]! - a![1]!)) / 2;
    area += s;
    [0, 1].forEach((i) => {
      sum[i]! += (s * (a![i]! + b![i]! + c![i]!)) / 3;
      lo[i] = Math.min(lo[i]!, a![i]!, b![i]!, c![i]!);
      hi[i] = Math.max(hi[i]!, a![i]!, b![i]!, c![i]!);
    });
  }
  expect(area).toBeGreaterThan(1);
  return {
    right: sum[0]! / area - (lo[0]! + hi[0]!) / 2,
    up: sum[1]! / area - (lo[1]! + hi[1]!) / 2,
  };
}
const expectReads = (w: { right: number; up: number }, name = '') => {
  expect(w.right, name).toBeLessThan(-0.5);
  expect(w.up, name).toBeLessThan(-0.5);
};

const big = () => block(60, 60, 60);

describe('raised and cut', () => {
  test('raised letters add, cut letters take away, both print', () => {
    for (const s of ['Hi', 'Cadabra', 'Bag 08']) {
      const t = word(block(80, 30, 10), s, [40, 15]);
      expect(build(t).volume, s).toBeCloseTo(24_000 + letters(s), 1);
      expectPrintable(t, s);
      const c = change(t, 't1', { cut: true });
      expect(build(c).volume, s).toBeCloseTo(24_000 - letters(s), 1);
      expect(build(c).bounds!.max[2]).toBeCloseTo(10, 5);
      expectPrintable(c, s);
    }
  });

  test('on a plane: starts a part, or joins the part there', () => {
    const t = word(emptyTree(), 'Hello', [0, 0], {}, 'top');
    expect(build(t).volume).toBeCloseTo(letters('Hello'), 1);
    expectPrintable(t);
    expect(build(word(emptyTree(), 'L', [0, 0], {}, 'front')).bounds!.min[1]).toBeCloseTo(-2, 5);
    expect(build(word(emptyTree(), 'L', [0, 0], {}, 'right')).bounds!.max[0]).toBeCloseTo(2, 5);
    expect(failure(word(emptyTree(), 'L', [0, 0], { cut: true }, 'top'))).toMatchObject({
      code: 'teen-no-part',
    });
  });
});

describe('reads the right way', () => {
  const SIDES: [string, V3, V3, [number, number]][] = [
    ['top', [0, 0, 1], [0, 1, 0], [30, 30]],
    ['bottom', [0, 0, -1], [0, -1, 0], [30, -30]],
    ['front', [0, -1, 0], [0, 0, 1], [30, 30]],
    ['back', [0, 1, 0], [0, 0, 1], [-30, 30]],
    ['right', [1, 0, 0], [0, 0, 1], [30, 30]],
    ['left', [-1, 0, 0], [0, 0, 1], [-30, 30]],
  ];
  for (const [name, n, up, at] of SIDES)
    test(`on the ${name} face, raised and cut`, () => {
      const d = n.some((v) => v > 0) ? 60 : 0;
      const t = word(big(), 'L', at, {}, facing(n));
      expectReads(weight(t, n, d + 2, up), 'raised');
      expectReads(weight(change(t, 't1', { cut: true }), n, d - 2, up), 'cut');
    });

  test('on the Front and Right planes', () => {
    expectReads(weight(word(emptyTree(), 'L', [0, 0], {}, 'front'), [0, -1, 0], 2, [0, 0, 1]));
    expectReads(weight(word(emptyTree(), 'L', [0, 0], {}, 'right'), [1, 0, 0], 2, [0, 0, 1]));
  });

  test('turned by quarter turns', () => {
    const t = word(big(), 'L', [30, 30]);
    const n: V3 = [0, 0, 1];
    expectReads(weight(change(t, 't1', { turn: 90 }), n, 62, [-1, 0, 0]));
    expectReads(weight(change(t, 't1', { turn: 180 }), n, 62, [0, -1, 0]));
    expectReads(weight(change(t, 't1', { turn: 270 }), n, 62, [1, 0, 0]));
  });

  test('mirrored words land on the other side and still read the right way', () => {
    // A bar from x = −60 to 60, y 0–30, z 0–10.
    const bar = teenTree(
      rectSketch('s1', 30, 10, BASE_PLANES.right, { base: 'right' }),
      extrude('x1', 's1', 120, { both: true }),
    );
    const one = word(bar, 'L', [30, 15]);
    const two = mirror(one, ['t1'], 'right');
    expect(build(two).volume).toBeCloseTo(36_000 + 2 * letters('L'), 1);
    expectPrintable(two);
    expectReads(weight(two, [0, 0, 1], 12, [0, 1, 0], (p) => p[0] < 0));
    // Turned a quarter: the copy is turned the same way, not head down.
    const turned = change(two, 't1', { turn: 90 });
    expectReads(weight(turned, [0, 0, 1], 12, [-1, 0, 0], (p) => p[0] < 0));
    // From the front face to the back face (the block is 60 deep, mirrored in its middle).
    const deep = teenTree(
      rectSketch('s1', 60, 60, BASE_PLANES.front, { base: 'front' }),
      extrude('x1', 's1', 60, { both: true }),
    );
    const f = mirror(word(deep, 'L', [30, 30], {}, facing([0, -1, 0])), ['t1'], 'front');
    expect(build(f).volume).toBeCloseTo(216_000 + 2 * letters('L'), 1);
    expectReads(weight(f, [0, 1, 0], 32, [0, 0, 1]));
    // A pattern of a mirrored word reads right too.
    const many = pattern(two, ['m1'], row('front', 2, 14));
    expectReads(weight(many, [0, 0, 1], 12, [0, 1, 0], (p) => p[0] < 0 && p[1] < 8));
  });

  test('a mirrored whole part with text on it is refused, in words', () => {
    const t = mirror(word(big(), 'Hi', [30, 30]), [], 'right', { whole: true });
    const e = failure(t);
    expect(e.code).toBe('teen-backwards');
    expect(e.message).toContain('Text 1 would read backwards');
    expect(buildTree(setSuppressed(t, 't1', true)).ok).toBe(true);
  });
});

describe('copies', () => {
  test('a pattern and a circular pattern of words', () => {
    const bar = block(100, 40, 6);
    const t = pattern(word(bar, 'Hi', [12, 10]), ['t1'], row('right', 4, 22), row('back', 2, 18));
    expect(build(t).volume).toBeCloseTo(24_000 + 8 * letters('Hi'), 1);
    expectPrintable(t);
    const c = circular(word(big(), 'A', [30, 48], { cut: true }), ['t1'], 6, [30, 30, 0]);
    expect(build(c).volume).toBeCloseTo(216_000 - 6 * letters('A'), 1);
    expectPrintable(c);
  });

  test('a face that moves takes its word along; later picks on the letters hold', () => {
    const t = word(block(60, 40, 10), 'Hi', [30, 20]);
    const h = hole(t, [[30, 5]], {}, facingUp(10));
    const higher = change(h, 'x1', { depth: 25 });
    expect(build(higher).bounds!.max[2]).toBeCloseTo(27, 5);
    // A fillet on the block's own corners, after the text.
    const corner = and(upright, (e) => Math.abs(mid(e)[0] - 30) > 29);
    expect(build(fillet(higher, corner, 3)).volume).toBeLessThan(build(higher).volume);
  });
});

describe('plain refusals', () => {
  test('off the part, partly off, too deep', () => {
    const t = word(block(60, 40, 10), 'Hello', [30, 20]);
    expect(failure(change(t, 't1', { x: 200 })).code).toBe('teen-loose');
    expect(failure(change(t, 't1', { x: 55 }))).toMatchObject({
      code: 'teen-loose',
      message: expect.stringContaining('hang next to the part') as string,
    });
    const c = change(t, 't1', { cut: true });
    expect(failure(change(c, 't1', { x: 200 })).message).toContain('misses the part');
    expect(failure(change(c, 't1', { x: 55 })).message).toContain('some of its letters miss');
    // The middles of e and o would drop out.
    expect(failure(change(c, 't1', { depth: 12 })).message).toContain('fall out');
    // Letters without a middle may go all the way through.
    expect(buildTree(change(c, 't1', { depth: 12, text: 'Hi' })).ok).toBe(true);
    // Half a letter over the edge is fine.
    expect(buildTree(change(t, 't1', { x: 57, text: 'H' })).ok).toBe(true);
  });

  test('the face is gone', () => {
    const t = word(block(60, 40, 10), 'Hi', [30, 20]);
    expect(
      failure(change(t, 't1', { on: { face: { p: [1, 1, 99], n: [0, 0, 1] } } })),
    ).toMatchObject({
      code: 'teen-lost',
      message: expect.stringContaining('the face the text is on') as string,
    });
  });
});

describe('print check', () => {
  const issues = (t: FeatureTree) => {
    const r = analyzeTree(t, BED);
    if (!r.ok) throw new Error('check failed');
    return checkPrintable(r.analysis, P1S).map((i) => [i.kind, i.featureId]);
  };
  test('big enough letters are fine; thin strokes are not', () => {
    for (const s of ['Cadabra', 'Hello', 'B8&%@'])
      for (const cut of [false, true]) {
        const t = word(block(90, 40, 6), s, [45, 20], { cut });
        expect(issues(t), s).toEqual([]);
        expect(issues(change(t, 't1', { size: 4 })), s).toEqual([['thin', 't1']]);
        expect(issues({ ...change(t, 't1', { size: 4 }), turn: { x: 90, y: 0, z: 0 } }), s).toEqual(
          [['thin', 't1']],
        );
        expect(issues({ ...t, turn: { x: 90, y: 0, z: 0 } }), s).toEqual([]);
      }
    expect(issues(word(block(90, 40, 6), 'Hi', [45, 20], { depth: 0.4 }))).toEqual([
      ['thin', 't1'],
    ]);
  });
  test('a thin floor under cut letters still counts', () => {
    const t = word(block(90, 40, 3), 'MMMM', [45, 20], { cut: true, depth: 2.6, size: 20 });
    expect(issues(t).map((i) => i[0])).toEqual(['thin']);
  });
  test('a word on its own is one word, not loose pieces', () => {
    expect(issues(word(emptyTree(), 'Hello', [0, 0], {}, 'top'))).toEqual([]);
    expect(issues(setSuppressed(word(block(), 'Hi', [20, 15], { size: 4 }), 't1', true))).toEqual(
      [],
    );
  });
});

test('memory stays flat over many rebuilds', async () => {
  const t = word(block(80, 30, 10), 'Hello', [40, 15]);
  const cycle = async (n: number) => {
    for (let i = 0; i < n; i++) {
      build(change(t, 't1', { x: 40 + (i % 5) }));
      await breathe();
    }
  };
  await cycle(15);
  const before = heapBytes();
  await cycle(30);
  expect(heapBytes() - before).toBeLessThan(8 * 1024 * 1024);
}, 60_000);
