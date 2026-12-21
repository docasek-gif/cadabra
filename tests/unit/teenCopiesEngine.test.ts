// @vitest-environment node
// Milestone 9b with the real CAD kernel: holes, patterns, circular patterns and mirrors. Exact
// volumes, printable files, copies that follow earlier edits, plain refusals, picks on copies.
import { getOC } from 'replicad';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { buildTree, heapBytes } from '../../src/engine/core';
import { exportTree } from '../../src/engine/printCore';
import type { FeatureTree } from '../../src/model/featureTree';
import { cylinder } from '../../src/model/featureTree';
import { setDim } from '../../src/model/sketchEdit';
import { BASE_PLANES } from '../../src/model/sketchGeom';
import {
  deleteItems,
  findItem,
  findSketch,
  insertItem,
  replaceItem,
  setSuppressed,
} from '../../src/model/teenTree';
import type { SketchPlane, TeenItem } from '../../src/model/teenTypes';
import { startEngineForTests } from '../helpers/engineSetup';
import {
  and,
  atZ,
  chamfer,
  facing,
  facingUp,
  fillet,
  mid,
  midAt,
  pickFaces,
  round,
  shell,
  topoOf,
} from '../helpers/edits';
import { block, circular, hole, mirror, pattern, row } from '../helpers/copies';
import { edgeCheck, parse3mf, parseStl, readStoredZip, volume } from '../helpers/printFiles';
import { circleSketch, cut, extrude, ok, rectSketch, revolve, teenTree } from '../helpers/teen';

beforeAll(startEngineForTests, 60_000);

const PI = Math.PI;
const BED = { x: 256, y: 256, z: 256 };
const FIL = 1 - PI / 4;
const plane = (z: number): SketchPlane => ({ o: [0, 0, z], n: [0, 0, 1], x: [1, 0, 0] });

function build(t: FeatureTree) {
  const r = buildTree(t);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.model;
}
const vol = (t: FeatureTree) => build(t).volume;
function failure(t: FeatureTree) {
  const r = buildTree(t);
  if (r.ok) throw new Error(`built, volume ${r.model.volume}`);
  return { ...r.errors[0]!, fallback: r.fallback?.volume };
}
function expectPrintable(t: FeatureTree) {
  const v = vol(t);
  const stl = exportTree(t, BED, 'stl', 'part');
  const mf = exportTree(t, BED, '3mf', 'part');
  if (!stl.ok || !mf.ok) throw new Error('export failed');
  const xml = new TextDecoder().decode(readStoredZip(mf.bytes).get('3D/3dmodel.model')!);
  for (const [m, grid] of [
    [parseStl(stl.bytes).mesh, 1e-4],
    [parse3mf(xml).mesh, 1e-5],
  ] as const) {
    expect(edgeCheck(m, grid)).toMatchObject({ open: 0, overused: 0 });
    expect(Math.abs(volume(m) - v) / v).toBeLessThan(0.01);
  }
}
const resize = (t: FeatureTree, side: 0 | 1, mm: number, sketch = 's1'): FeatureTree => {
  const sk = findSketch(t, sketch)!;
  return replaceItem(t, ok(setDim(sk, { t: 'len', e: sk.entities[side]!.id }, mm)));
};
const change = (t: FeatureTree, id: string, patch: object): FeatureTree =>
  replaceItem(t, { ...findItem(t, id)!, ...patch } as TeenItem);
/** Middles of the round upright sides of this radius, sorted. */
const tubes = (t: FeatureTree, r: number) =>
  topoOf(t)
    .faces.flatMap((f) =>
      f.surf.t === 'tube' && Math.abs(f.surf.r - r) < 1e-6
        ? [f.surf.c.map((c) => Math.round(c * 1000) / 1000 + 0).slice(0, 2)]
        : [],
    )
    .map((c) => c.join())
    .sort();

const C4 = PI * 4; // a 4 mm wide hole, per mm

describe('hole', () => {
  test('through, to a depth, and several in one step', () => {
    expect(vol(hole(block(), [[10, 10]]))).toBeCloseTo(12_000 - C4 * 10, 3);
    expect(vol(hole(block(), [[10, 10]], { through: false }))).toBeCloseTo(12_000 - C4 * 5, 3);
    const t = hole(block(), [
      [10, 10],
      [30, 10],
      [20, 20],
    ]);
    expect(vol(t)).toBeCloseTo(12_000 - 3 * C4 * 10, 3);
    expectPrintable(t);
  });

  test('screw heads: counterbore and countersink', () => {
    const bore = hole(block(), [[20, 15]], { top: { t: 'bore', d: 8, h: 3 } });
    expect(vol(bore)).toBeCloseTo(12_000 - PI * 16 * 3 - C4 * 7, 3);
    expectPrintable(bore);
    const sink = hole(block(), [[20, 15]], { top: { t: 'sink', d: 8 } });
    // A cone from 8 to 4 mm wide, 2 mm deep.
    expect(vol(sink)).toBeCloseTo(12_000 - (PI * 2 * (16 + 8 + 4)) / 3 - C4 * 8, 3);
    expectPrintable(sink);
    const blind = { through: false, depth: 6 };
    expect(vol(change(bore, 'h1', blind))).toBeCloseTo(12_000 - PI * 48 - C4 * 3, 3);
    expect(vol(change(sink, 'h1', blind))).toBeCloseTo(12_000 - (PI * 56) / 3 - C4 * 4, 3);
  });

  test('on every side: straight into the part, measured from the origin', () => {
    for (const [n, x, y, deep] of [
      [[0, 0, 1], 12, 9, 10],
      [[0, 0, -1], 12, -9, 10],
      [[0, -1, 0], 12, 5, 30],
      [[0, 1, 0], -12, 5, 30],
      [[1, 0, 0], 12, 5, 40],
      [[-1, 0, 0], -12, 5, 40],
    ] as const) {
      const t = hole(block(), [[x, y]], {}, facing([...n]));
      expect(vol(t), n.join()).toBeCloseTo(12_000 - C4 * deep, 3);
    }
  });

  test('goes in from its own face only, also through all', () => {
    // A post stands beside the hole's face, higher up; a roof hangs over it.
    const t = insertItem(
      insertItem(block(), rectSketch('s2', 40, 30, plane(20), { face: 'top' }, 'Sketch 2')),
      extrude('x2', 's2', 5, { name: 'Extrude 2' }),
    );
    const joined = insertItem(
      insertItem(t, rectSketch('s3', 5, 30, plane(0), { base: 'top' }, 'Sketch 3')),
      extrude('x3', 's3', 25, { name: 'Extrude 3' }),
    );
    const before = vol(joined);
    expect(vol(hole(joined, [[20, 15]], {}, facingUp(10)))).toBeCloseTo(before - C4 * 10, 2);
    expect(vol(hole(joined, [[20, 15]], {}, facingUp(25)))).toBeCloseTo(before - C4 * 15, 2);
  });

  test('stays on its face when the block changes, at the same distances', () => {
    const t = hole(block(), [[10, 10]], { through: false });
    const u = change(resize(t, 0, 80), 'x1', { depth: 30 });
    expect(vol(u)).toBeCloseTo(80 * 30 * 30 - C4 * 5, 2);
    expect(tubes(u, 2)).toEqual(['10,10']);
    const floor = topoOf(u).faces.find((f) => facingUp(25)(f));
    expect(floor).toBeDefined();
  });

  test('its face is gone: a plain refusal, the part before is kept', () => {
    const post = insertItem(
      insertItem(block(), rectSketch('s2', 10, 10, plane(10), { face: 'top' }, 'Sketch 2')),
      extrude('x2', 's2', 10, { name: 'Extrude 2' }),
    );
    const t = hole(post, [[5, 5]], {}, facingUp(20));
    const e = failure(setSuppressed(t, 'x2', true));
    expect(e).toMatchObject({ code: 'teen-lost', featureId: 'h1' });
    expect(e.message).toBe(
      "Hole 1: the face it goes into isn't there any more, because an earlier step changed. Pick it again.",
    );
    expect(e.fallback).toBeCloseTo(12_000, 3);
  });

  test('a hole that misses the part, or sits in another hole', () => {
    expect(failure(hole(block(), [[60, 10]])).message).toBe(
      'Hole 1: the hole misses the part, or sits where something is cut away already. Move it, or check the distances.',
    );
    const two = failure(
      hole(block(), [
        [10, 10],
        [60, 10],
      ]),
    );
    expect(two.code).toBe('teen-cut-missed');
    expect(two.message).toContain('1 of its 2 holes misses the part');
    const twice = hole(hole(block(), [[10, 10]]), [[10, 10]], { id: 'h2', name: 'Hole 2', d: 3 });
    expect(failure(twice).code).toBe('teen-cut-missed');
    // Over the edge is fine: half a hole.
    expect(vol(hole(block(), [[0, 15]]))).toBeCloseTo(12_000 - C4 * 5, 3);
  });

  test('sizes that make no sense are stopped before the kernel', () => {
    const t = hole(block(), [[10, 10]], { through: false });
    const why = (patch: object) => failure(change(t, 'h1', patch)).message;
    expect(why({ face: undefined })).toBe('Hole 1: tap a flat face where the hole goes.');
    expect(why({ at: [] })).toBe('Hole 1: tap a flat face where the hole goes.');
    expect(why({ face: { p: 7 } })).toContain("can't be read");
    expect(why({ d: Number.NaN })).toBe('Hole 1: the width is not a number.');
    expect(why({ d: 0 })).toContain('between 0.1 mm and 2000 mm');
    expect(why({ depth: -3 })).toContain('the depth must be');
    expect(why({ at: [{ id: '1', x: null, y: 3 }] })).toContain('not a usable number');
    expect(why({ top: { t: 'bore', d: 4, h: 2 } })).toContain("more than the hole's width");
    expect(why({ top: { t: 'bore', d: 8, h: 5 } })).toContain('deeper than the screw head');
    expect(why({ top: { t: 'sink', d: 14 } })).toContain('deeper than the screw head');
    expect(why({ top: { t: 'star', d: 8 } })).toContain("can't be read");
  });

  test('its rim can be chamfered, and follows when the hole moves or grows', () => {
    const t = chamfer(
      hole(block(), [
        [10, 10],
        [30, 20],
      ]),
      and(round, atZ(10), (e) => mid(e)[0] < 20),
      1,
    );
    const rim = (r: number) => 2 * 0.5 * PI * (r + 1 / 3);
    expect(vol(t)).toBeCloseTo(12_000 - 2 * C4 * 10 - rim(2), 3);
    const moved = change(t, 'h1', {
      d: 6,
      at: [
        { id: '1', x: 15, y: 12 },
        { id: '2', x: 30, y: 20 },
      ],
    });
    expect(vol(moved)).toBeCloseTo(12_000 - 2 * PI * 90 - rim(3), 3);
    // Without the first hole its rim is gone; the other hole's rim must not be used.
    const other = change(t, 'h1', { at: [{ id: '2', x: 30, y: 20 }] });
    expect(failure(other).code).toBe('teen-lost');
  });
});

describe('pattern', () => {
  test('a line and a grid of holes', () => {
    const one = hole(block(), [[5, 5]]);
    const line = pattern(one, ['h1'], row('right', 4, 10));
    expect(vol(line)).toBeCloseTo(12_000 - 4 * C4 * 10, 2);
    expect(tubes(line, 2)).toEqual(['15,5', '25,5', '35,5', '5,5']);
    expectPrintable(line);
    const grid = pattern(one, ['h1'], row('right', 4, 10), row('back', 3, 10));
    expect(vol(grid)).toBeCloseTo(12_000 - 12 * C4 * 10, 2);
    expectPrintable(grid);
  });

  test('every direction, with an extrude: a staircase', () => {
    const post = insertItem(
      insertItem(block(100, 100, 5), rectSketch('s2', 4, 4, { ...plane(5), o: [50, 50, 5] })),
      extrude('x2', 's2', 6, { name: 'Extrude 2' }),
    );
    for (const to of ['right', 'left', 'back', 'front'] as const)
      expect(vol(pattern(post, ['x2'], row(to, 3, 10))), to).toBeCloseTo(50_000 + 3 * 96, 2);
    expect(vol(pattern(post, ['x2'], row('up', 3, 6)))).toBeCloseTo(50_000 + 3 * 96, 2);
    const stairs = pattern(post, ['x2'], row('right', 3, 4), row('up', 1 + 1, 6));
    expectPrintable(stairs);
  });

  test('several steps at once keep their order: posts with a hole in each', () => {
    const t = hole(
      insertItem(
        insertItem(
          block(100, 40, 5),
          rectSketch('s2', 10, 10, plane(5), { face: 'top' }, 'Sketch 2'),
        ),
        extrude('x2', 's2', 6, { name: 'Extrude 2' }),
      ),
      [[5, 5]],
      { through: false, depth: 6 },
      facingUp(11),
    );
    // The space is less than a post is wide: a post must not fill the hole next to it.
    const p = pattern(t, ['x2', 'h1'], row('right', 4, 8));
    expect(vol(p)).toBeCloseTo(20_000 + 34 * 60 - 4 * C4 * 6, 2);
    expectPrintable(p);
  });

  test('cuts and revolves too; a through cut still goes through where the copy is', () => {
    const t = insertItem(
      insertItem(block(300, 20, 4), circleSketch('s2', 5, 10, 2, plane(4), { face: 'top' })),
      cut('c1', 's2'),
    );
    expect(vol(pattern(t, ['c1'], row('right', 10, 32)))).toBeCloseTo(24_000 - 10 * C4 * 4, 2);
    const knob = teenTree(
      rectSketch('s1', 5, 8, BASE_PLANES.front, { base: 'front' }),
      revolve('r1', 's1', 'Y'),
    );
    expect(vol(pattern(knob, ['r1'], row('right', 3, 7)))).toBeLessThan(3 * PI * 200);
    expectPrintable(pattern(knob, ['r1'], row('right', 3, 7)));
  });

  test('follows its source: moved, bigger, on a thicker block', () => {
    const t = pattern(hole(block(60, 30), [[5, 5]]), ['h1'], row('right', 3, 15));
    const u = change(change(t, 'h1', { d: 6, at: [{ id: '1', x: 8, y: 20 }] }), 'x1', {
      depth: 20,
    });
    expect(vol(u)).toBeCloseTo(60 * 30 * 20 - 3 * PI * 9 * 20, 2);
    expect(tubes(u, 3)).toEqual(['23,20', '38,20', '8,20']);
  });

  test('a copy that misses the part is refused in plain words', () => {
    const t = pattern(hole(block(), [[5, 5]]), ['h1'], row('right', 5, 10));
    const e = failure(t);
    expect(e).toMatchObject({ code: 'teen-cut-missed', featureId: 'p1' });
    expect(e.message).toBe(
      'Pattern 1: a copy misses the part, or lands where something is cut away already. Try fewer copies, or a different space or direction.',
    );
    expect(e.fallback).toBeCloseTo(12_000 - C4 * 10, 2);
    expect(failure(change(t, 'p1', { a: row('right', 8, 10) })).message).toContain(
      '4 copies miss the part',
    );
  });

  test('a pattern of a pattern is a grid', () => {
    const line = pattern(hole(block(), [[5, 5]]), ['h1'], row('right', 4, 10));
    const more = { id: 'p2', name: 'Pattern 2' };
    const grid = pattern(line, ['p1'], row('back', 3, 10), undefined, more);
    expect(vol(grid)).toBeCloseTo(12_000 - 12 * C4 * 10, 2);
    // Naming the hole as well changes nothing.
    const both = pattern(line, ['h1', 'p1'], row('back', 3, 10), undefined, more);
    expect(vol(both)).toBeCloseTo(vol(grid), 4);
  });

  test('numbers and sources that make no sense are stopped before the kernel', () => {
    const t = pattern(hole(block(), [[5, 5]]), ['h1'], row('right', 3, 10));
    const why = (patch: object) => failure(change(t, 'p1', patch)).message;
    expect(why({ of: [] })).toBe('Pattern 1: pick what to repeat.');
    expect(why({ of: ['zz'] })).toContain('missing or comes after it');
    expect(why({ of: ['p1'] })).toContain('missing or comes after it');
    expect(why({ a: row('right', 1, 10) })).toContain('whole number, 2 or more');
    expect(why({ a: row('right', 2.5, 10) })).toContain('whole number');
    expect(why({ a: row('right', 3, 0) })).toContain('the space must be');
    expect(why({ a: { to: 'sideways', n: 3, gap: 10 } })).toContain("can't be read");
    expect(why({ a: row('right', 1e9, 10) })).toContain('100 at most');
    expect(why({ a: row('right', 11, 10), b: row('back', 11, 10) })).toBe(
      'Pattern 1: that makes 120 copies. One step can make 100 at most. Use a smaller count.',
    );
    expect(failure(setSuppressed(t, 'h1', true)).message).toBe(
      'Pattern 1: it copies Hole 1, which is switched off. Switch that on, or pick something else.',
    );
    const soft = fillet(block(), midAt(40, 15, 10), 2);
    expect(failure(pattern(soft, ['f1'], row('left', 2, 10))).message).toBe(
      "Pattern 1: Fillet 1 can't be copied. Pick something else.",
    );
  });

  test('a file with patterns that copy each other is refused, not a hang', () => {
    const t = pattern(block(), ['p2'], row('right', 2, 5));
    const loop = pattern(t, ['p1'], row('back', 2, 5), undefined, { id: 'p2', name: 'Pattern 2' });
    expect(failure(loop).code).toBe('teen-no-source');
  });

  test('100 holes at once stay quick enough to work with', () => {
    const t = pattern(
      hole(block(120, 120), [[8, 8]]),
      ['h1'],
      row('right', 10, 11),
      row('back', 10, 11),
    );
    const started = performance.now();
    expect(vol(t)).toBeCloseTo(144_000 - 100 * C4 * 10, 1);
    expect(performance.now() - started).toBeLessThan(15_000);
  }, 30_000);
});

describe('circular pattern', () => {
  const disc = (r = 20, h = 5) => teenTree(circleSketch('s1', 0, 0, r), extrude('x1', 's1', h));

  test('all the way round, and part of the way', () => {
    const t = circular(hole(disc(), [[14, 0]]), ['h1'], 6, [0, 0, 0]);
    expect(vol(t)).toBeCloseTo(PI * 2000 - 6 * C4 * 5, 2);
    expect(tubes(t, 2)).toContain('-14,0');
    expectPrintable(t);
    const quarter = change(t, 'o1', { n: 3, angle: 90 });
    expect(tubes(quarter, 2)).toEqual(['0,14', '14,0', '9.899,9.899']);
  });

  test('turns the shape as well, about any axis', () => {
    // A 20 × 2 fin from the middle outwards, six times: a wheel with spokes.
    const hub = insertItem(
      insertItem(disc(5, 4), rectSketch('s2', 20, 2, { ...plane(0), o: [0, -1, 0] })),
      extrude('x2', 's2', 4, { name: 'Extrude 2' }),
    );
    const t = circular(hub, ['x2'], 6, [0, 0, 0]);
    expect(build(t).bounds!.max[1]).toBeCloseTo(20 * Math.sin(PI / 3) + 0.5, 2);
    expectPrintable(t);
    const side = hole(block(40, 40, 40), [[10, 20]], { through: false }, facing([1, 0, 0]));
    const about = circular(side, ['h1'], 4, [0, 20, 20], {
      axis: { o: [0, 20, 20], x: [1, 0, 0] },
    });
    expect(vol(about)).toBeCloseTo(64_000 - 4 * C4 * 5, 2);
  });

  test('around a picked round side: the axis follows when that side moves', () => {
    const base = insertItem(
      insertItem(block(80, 80), circleSketch('s2', 40, 40, 5, plane(10), { face: 'top' })),
      cut('c1', 's2'),
    );
    const t = circular(hole(base, [[60, 40]]), ['h1'], 4, [40, 40, 0], {
      axis: { o: [40, 40, 0], x: [0, 0, 1], s: [{ i: 'c1', p: 'e1', o: -1 }] },
    });
    expect(tubes(t, 2)).toEqual(['20,40', '40,20', '40,60', '60,40']);
    const sk = findSketch(t, 's2')!;
    const u = replaceItem(t, ok(setDim(sk, { t: 'dx', a: 'O', b: 'p1' }, 45)));
    expect(tubes(u, 2)).toEqual(['30,40', '45,25', '45,55', '60,40']);
    const gone = failure(deleteItems(t, ['c1']));
    expect(gone.code).toBe('teen-lost');
    expect(gone.message).toContain("the round side it turns around isn't there any more");
  });

  test('refusals', () => {
    const t = circular(hole(disc(), [[14, 0]]), ['h1'], 6, [0, 0, 0]);
    const why = (patch: object) => failure(change(t, 'o1', patch)).message;
    expect(why({ n: 1 })).toContain('2 or more');
    expect(why({ n: 500 })).toContain('100 at most');
    expect(why({ angle: 0 })).toContain('from 1° to 360°');
    expect(why({ angle: 400 })).toContain('from 1° to 360°');
    expect(why({ axis: { o: [0, 0, 0], x: [0, 0, 0] } })).toContain("can't be used");
    expect(why({ axis: { o: [100, 0, 0], x: [0, 0, 1] } })).toContain('5 copies miss the part');
    // Turned about its own middle, a round hole lands on itself every time.
    expect(why({ axis: { o: [14, 0, 0], x: [0, 0, 1] } })).toContain('nothing changes');
  });
});

describe('mirror', () => {
  test('an extrude and a hole, across each base plane', () => {
    const L = insertItem(
      insertItem(block(), rectSketch('s2', 10, 5, plane(10), { face: 'top' }, 'Sketch 2')),
      extrude('x2', 's2', 8, { name: 'Extrude 2' }),
    );
    const t = hole(L, [[30, 20]], {}, facingUp(10));
    const all = ['x1', 'x2', 'h1'];
    const m = mirror(t, all, 'right');
    expect(vol(m)).toBeCloseTo(2 * vol(t), 2);
    expect(build(m).bounds!.min[0]).toBeCloseTo(-40, 3);
    expect(tubes(m, 2)).toEqual(['-30,20', '30,20']);
    expectPrintable(m);
    expect(build(mirror(t, all, 'front')).bounds!.min[1]).toBeCloseTo(-30, 3);
    expect(build(mirror(t, all, 'top')).bounds!.min[2]).toBeCloseTo(-18, 3);
  });

  test('across a flat face, which it follows', () => {
    const t = hole(block(), [[10, 10]]);
    const face = pickFaces(t, facing([1, 0, 0]))[0]!;
    const m = mirror(t, ['x1', 'h1'], { face });
    expect(vol(m)).toBeCloseTo(24_000 - 2 * C4 * 10, 2);
    expect(tubes(m, 2)).toEqual(['10,10', '70,10']);
    const wide = resize(m, 0, 50);
    expect(tubes(wide, 2)).toEqual(['10,10', '90,10']);
    const post = insertItem(
      insertItem(t, rectSketch('s2', 5, 30, plane(10), { face: 'top' }, 'Sketch 2')),
      extrude('x2', 's2', 10, { name: 'Extrude 2' }),
    );
    const side = pickFaces(post, facing([1, 0, 0], 5))[0]!;
    const onPost = mirror(post, ['h1'], { face: side });
    expect(failure(setSuppressed(onPost, 'x2', true)).message).toBe(
      "Mirror 1: the face it mirrors across isn't there any more, because an earlier step changed. Pick it again.",
    );
  });

  test('the whole part, with its fillets', () => {
    const t = fillet(block(), midAt(40, 15, 10), 4);
    const m = mirror(t, [], 'right', { whole: true });
    expect(vol(m)).toBeCloseTo(24_000 - 2 * FIL * 16 * 30, 2);
    expectPrintable(m);
    const e = failure(mirror(m, [], 'right', { id: 'm2', name: 'Mirror 2', whole: true }));
    expect(e.message).toContain('Mirror 2: the copy lands right on what is there already');
  });

  test('a row with a hole on the mirror line: that one stays, the rest are copied', () => {
    const wide = teenTree(
      rectSketch('s1', 100, 20, { ...plane(0), o: [-50, 0, 0] }),
      extrude('x1', 's1', 5),
    );
    const t = pattern(hole(wide, [[0, 10]]), ['h1'], row('right', 3, 15));
    const m = mirror(t, ['h1', 'p1'], 'right');
    expect(vol(m)).toBeCloseTo(10_000 - 5 * C4 * 5, 2);
    expect(tubes(m, 2)).toEqual(['-15,10', '-30,10', '0,10', '15,10', '30,10']);
  });

  test('a copy that misses, and nothing picked', () => {
    const t = hole(block(), [[10, 10]]);
    expect(failure(mirror(t, ['h1'], 'right')).message).toBe(
      'Mirror 1: the copy misses the part, or lands where something is cut away already. Try another plane.',
    );
    expect(failure(mirror(t, [], 'right')).message).toBe('Mirror 1: pick what to mirror.');
  });
});

describe('later steps on holes and copies', () => {
  const rims = () => {
    const t = pattern(hole(block(60, 30), [[10, 15]]), ['h1'], row('right', 3, 20));
    // The rim of the third hole.
    return chamfer(
      t,
      and(round, atZ(10), (e) => mid(e)[0] > 45),
      1,
    );
  };

  test("a chamfer on a copy's rim follows the source, the space and the count", () => {
    const t = rims();
    const rim = (r: number) => PI * (r + 1 / 3);
    const plain = (n: number, r: number) => 18_000 - n * PI * r * r * 10;
    expect(vol(t)).toBeCloseTo(plain(3, 2) - rim(2), 2);
    const u = change(change(t, 'h1', { d: 6 }), 'p1', { a: row('right', 4, 14) });
    expect(vol(u)).toBeCloseTo(plain(4, 3) - rim(3), 2);
    // The chamfered rim is the third one still, now at 10 + 2 × 14.
    const low = topoOf(u).edges.filter((e) => round(e) && atZ(9)(e));
    expect(low.length).toBeGreaterThan(0);
    for (const e of low) {
      const [from, to] = [e.pts[0]!, e.pts.at(-1)!];
      const over = Math.abs(from[0] - to[0]) < 1e-6 && Math.abs(from[1] - to[1]) < 1e-6;
      expect((from[0] + (over ? mid(e) : to)[0]) / 2).toBeCloseTo(38, 3);
    }
    // Two copies fewer: that hole is gone, and no other one is used.
    expect(failure(change(t, 'p1', { a: row('right', 2, 20) })).code).toBe('teen-lost');
  });

  test('fillet on a mirrored corner, shell of a mirrored part, hole in a copy', () => {
    const post = insertItem(
      insertItem(
        block(60, 30),
        rectSketch('s2', 10, 10, { ...plane(10), o: [5, 5, 10] }, { face: 'top' }, 'Sketch 2'),
      ),
      extrude('x2', 's2', 8, { name: 'Extrude 2' }),
    );
    const two = pattern(post, ['x2'], row('right', 2, 30));
    const soft = fillet(two, midAt(45, 10, 18), 2);
    expect(vol(soft)).toBeCloseTo(18_000 + 1600 - FIL * 4 * 10, 2);
    expect(vol(change(soft, 'x2', { depth: 12 }))).toBeCloseTo(18_000 + 2400 - FIL * 40, 2);
    const drilled = hole(two, [[40, 10]], {}, (f, i) => {
      const topo = topoOf(two);
      return facingUp(18)(f) && topo.edges.some((e) => e.f.includes(i) && mid(e)[0] > 40);
    });
    expect(vol(drilled)).toBeCloseTo(19_600 - C4 * 18, 2);
    expect(vol(change(drilled, 'x2', { depth: 12 }))).toBeCloseTo(20_400 - C4 * 22, 2);
    const open = shell(mirror(block(), ['x1'], 'right'), facingUp(), 2);
    expect(vol(open)).toBeCloseTo(24_000 - 76 * 26 * 8, 2);
    expect(vol(resize(open, 0, 50))).toBeCloseTo(30_000 - 96 * 26 * 8, 2);
  });

  test('kid shapes in a mixed part: whole mirror, and kid holes still cut last', () => {
    const t: FeatureTree = {
      ...block(),
      features: [
        cylinder({
          id: 'k',
          mode: 'hole',
          position: { x: -20, y: 15, z: -1 },
          diameter: 4,
          height: 30,
        }),
      ],
    };
    expect(vol(mirror(t, [], 'right', { whole: true }))).toBeCloseTo(24_000 - C4 * 10, 2);
  });
});

describe('robustness', () => {
  test('random holes, patterns and mirrors: a sound part or a plain refusal', () => {
    let seed = 4;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    let built = 0;
    let refused = 0;
    for (let i = 0; i < 40; i++) {
      const [w, h, d] = [int(20, 80), int(20, 80), int(3, 20)];
      let t = hole(block(w, h, d), [[rnd() * w, rnd() * h]], {
        d: 1 + rnd() * 10,
        through: rnd() < 0.5,
        depth: 0.5 + rnd() * d,
        ...(rnd() < 0.3 ? { top: { t: 'sink' as const, d: 12 } } : {}),
      });
      for (let k = 0; k < 2; k++) {
        const of = k === 0 ? ['h1'] : rnd() < 0.5 ? ['c0'] : ['x1', 'h1'];
        const more = { id: `c${k}`, name: `Copy ${k}` };
        const kind = rnd();
        const dirs = ['right', 'left', 'back', 'front'] as const;
        const any = () => dirs[int(0, 3)]!;
        const next =
          kind < 0.4
            ? pattern(t, of, row(any(), int(2, 5), 1 + rnd() * 20), undefined, more)
            : kind < 0.7
              ? circular(t, of, int(2, 7), [w / 2, h / 2, 0], more)
              : mirror(t, of, rnd() < 0.5 ? 'right' : 'front', more);
        const r = buildTree(next);
        if (!r.ok) {
          refused++;
          expect(r.errors[0]!.code, `${i} ${r.errors[0]!.detail}`).not.toBe('teen-kernel');
          break;
        }
        built++;
        t = next;
        expectPrintable(t);
      }
    }
    expect(built).toBeGreaterThan(20);
    expect(refused).toBeGreaterThan(3);
  }, 240_000);

  const busy = () =>
    mirror(
      pattern(hole(block(60, 30), [[5, 5]]), ['h1'], row('right', 5, 10)),
      ['x1', 'h1', 'p1'],
      'right',
    );

  test('every shape handed to the kernel in a list is let go again', () => {
    // A list's Append returns a handle of its own. Kept, it leaks the shape: a few hundred
    // rebuilds before the heap grows, so the test below alone could miss it.
    const list = getOC().NCollection_List_TopoDS_Shape.prototype;
    const spy = vi.spyOn(list, 'Append');
    try {
      vol(busy());
      const handles = spy.mock.results.map((r) => r.value as { isDeleted(): boolean });
      expect(handles.length).toBeGreaterThan(10);
      expect(handles.filter((h) => !h.isDeleted())).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  });

  test('memory stays flat over many rebuilds', async () => {
    const t = busy();
    const run = async (n: number) => {
      for (let i = 0; i < n; i++) {
        vol(change(t, 'h1', { d: 3 + (i % 5) * 0.3 }));
        await new Promise((r) => setTimeout(r, 0));
      }
    };
    await run(10);
    const before = heapBytes();
    await run(60);
    expect((heapBytes() - before) / 1024 / 1024).toBeLessThan(6);
  }, 120_000);
});
