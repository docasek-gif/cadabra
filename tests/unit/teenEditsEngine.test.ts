// @vitest-environment node
// Milestone 9a with the real CAD kernel: fillet, chamfer and shell. Exact volumes, closed
// STL/3MF meshes, picked edges found again after earlier edits (or an honest refusal), sizes
// that don't fit, order with other features, a random test and memory.
import { beforeAll, describe, expect, test } from 'vitest';
import { buildTree, heapBytes, partTopo } from '../../src/engine/core';
import { exportTree } from '../../src/engine/printCore';
import { box, cylinder, emptyTree, type FeatureTree } from '../../src/model/featureTree';
import { setDim } from '../../src/model/sketchEdit';
import { BASE_PLANES } from '../../src/model/sketchGeom';
import {
  deleteItems,
  findItem,
  findSketch,
  insertItem,
  replaceItem,
  setRollback,
  setSuppressed,
} from '../../src/model/teenTree';
import {
  CURVED_SHELL_NOTE,
  foundPicks,
  pickCount,
  togglePick,
  type Tapped,
} from '../../src/model/partPicks';
import { wholeEdge, type PartEdge } from '../../src/model/partRefs';
import { sourceSurfaces } from '../../src/model/partSources';
import type { EditFeature, FilletItem, SketchPlane, TeenItem } from '../../src/model/teenTypes';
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
  pickEdges,
  round,
  shell,
  topoOf,
  upright,
} from '../helpers/edits';
import { edgeCheck, parse3mf, parseStl, readStoredZip, volume } from '../helpers/printFiles';
import {
  blockWithHole,
  circleSketch,
  cut,
  extrude,
  ok,
  rectSketch,
  revolve,
  teenTree,
} from '../helpers/teen';

beforeAll(startEngineForTests, 60_000);

const PI = Math.PI;
const BED = { x: 256, y: 256, z: 256 };
const plane = (z: number): SketchPlane => ({ o: [0, 0, z], n: [0, 0, 1], x: [1, 0, 0] });

const block = (w = 40, h = 30, d = 10) => teenTree(rectSketch('s1', w, h), extrude('x1', 's1', d));
const tube = (r = 10, h = 20) => teenTree(circleSketch('s1', 0, 0, r), extrude('x1', 's1', h));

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

/** The files a slicer gets: closed, and holding the part's volume. `slivers`: the share of
 * triangle sides that may touch another pair once points are joined (tiny roundings meeting in
 * a corner do that; the surface is still closed). */
function expectPrintable(t: FeatureTree, slivers = 0) {
  const v = vol(t);
  const stl = exportTree(t, BED, 'stl', 'part');
  const mf = exportTree(t, BED, '3mf', 'part');
  if (!stl.ok || !mf.ok) throw new Error('export failed');
  const a = parseStl(stl.bytes).mesh;
  const b = parse3mf(
    new TextDecoder().decode(readStoredZip(mf.bytes).get('3D/3dmodel.model')!),
  ).mesh;
  for (const [m, grid] of [
    [a, 1e-4],
    [b, 1e-5],
  ] as const) {
    const c = edgeCheck(m, grid);
    expect(c.open).toBe(0);
    expect(c.overused).toBeLessThanOrEqual(slivers * c.edges);
    expect(Math.abs(volume(m) - v) / v).toBeLessThan(0.01);
  }
}

/** Retype a side of the first sketch's rectangle (0 = across, 1 = up). */
function resize(t: FeatureTree, side: 0 | 1, mm: number, sketch = 's1'): FeatureTree {
  const sk = findSketch(t, sketch)!;
  return replaceItem(t, ok(setDim(sk, { t: 'len', e: sk.entities[side]!.id }, mm)));
}
const change = (t: FeatureTree, id: string, patch: object): FeatureTree =>
  replaceItem(t, { ...findItem(t, id)!, ...patch } as TeenItem);

/** What a fillet of radius r takes off per mm of a square edge. */
const FIL = 1 - PI / 4;

describe('fillet and chamfer', () => {
  test('one edge: exact volume', () => {
    const t = fillet(block(), midAt(40, 15, 10), 4);
    expect(vol(t)).toBeCloseTo(12_000 - FIL * 16 * 30, 2);
    expect(vol(chamfer(block(), midAt(40, 15, 10), 4))).toBeCloseTo(12_000 - 8 * 30, 2);
    expectPrintable(t);
  });

  test('all four upright edges, and around the top', () => {
    const t = fillet(block(), upright, 5);
    expect(vol(t)).toBeCloseTo(12_000 - 4 * FIL * 25 * 10, 2);
    expectPrintable(t);
    expectPrintable(fillet(block(), atZ(10), 3));
    expectPrintable(chamfer(block(), atZ(10), 3));
    expectPrintable(fillet(block(), () => true, 2));
    expectPrintable(chamfer(block(), () => true, 2));
  });

  test("a tube's round edge", () => {
    const t = chamfer(tube(), and(round, atZ(20)), 2);
    // Pappus: a 2 × 2 triangle whose middle is 10 − 2/3 from the axis.
    expect(vol(t)).toBeCloseTo(PI * 2000 - 2 * 2 * PI * (10 - 2 / 3), 2);
    expectPrintable(t);
    expectPrintable(fillet(tube(), and(round, atZ(20)), 2));
    expectPrintable(fillet(tube(), round, 9.9));
    expectPrintable(fillet(tube(), and(round, atZ(20)), 10)); // the whole end becomes a dome
  });

  test("a tube's seam is not offered as an edge, and each rim counts as one", () => {
    const topo = topoOf(tube());
    const at = topo.edges.flatMap((e, i) => (e.smooth ? [] : [i]));
    expect(at.every((i) => topo.edges[i]!.k === 'circle')).toBe(true);
    const rims = new Set(at.map((i) => wholeEdge(topo, i).sort().join()));
    expect(rims.size).toBe(2);
  });

  test('after a cut: the rim of the hole, and the sides around it', () => {
    const t = fillet(blockWithHole(), and(round, atZ(10)), 2);
    expect(vol(t)).toBeLessThan(12_000 - PI * 250);
    expectPrintable(t);
    expectPrintable(
      fillet(
        t,
        and((e) => e.k === 'line', atZ(10)),
        1.5,
        'f2',
        'Fillet 2',
      ),
    );
  });

  test('edges that run smoothly into each other are not offered', () => {
    const t = fillet(block(), upright, 5);
    // The upright seams between a rounded corner and a flat side are smooth: nothing to round.
    expect(
      topoOf(t)
        .edges.filter((e) => upright(e))
        .every((e) => e.smooth),
    ).toBe(true);
    // Rounding one top edge goes all the way round (the kernel follows smooth joins).
    const top = fillet(t, midAt(20, 0, 10), 2, 'f2', 'Fillet 2');
    expectPrintable(top);
    expect(build(top).volume).toBeLessThan(vol(t) - FIL * 4 * 100);
  });

  test('two separate pieces', () => {
    const t = teenTree(
      rectSketch('s1', 40, 30),
      extrude('x1', 's1', 10),
      circleSketch('s2', 100, 0, 10),
      extrude('x2', 's2', 20),
    );
    expectPrintable(fillet(t, (e) => atZ(10)(e) || atZ(20)(e), 2));
  });

  test("sizes that don't fit are refused in plain words and the part before is kept", () => {
    for (const r of [10, 11, 15, 16, 50, 1999]) {
      for (const make of [fillet, chamfer]) {
        const e = failure(make(block(), midAt(40, 15, 10), r));
        expect(e.code).toBe('teen-wont-fit');
        expect(e.message).toMatch(
          /^(Fillet|Chamfer) 1: the (radius|size) is too big for these edges/,
        );
        expect(e.fallback).toBeCloseTo(12_000, 3);
      }
    }
    // A chamfer wider than the tube: the kernel gives a tangle here, not an error.
    expect(failure(chamfer(tube(), and(round, atZ(20)), 11)).code).toBe('teen-wont-fit');
    expect(failure(fillet(tube(), round, 10)).code).toBe('teen-wont-fit');
    expect(failure(fillet(blockWithHole(), and(round, atZ(10)), 11)).code).toBe('teen-wont-fit');
  });

  test('bad numbers and nothing picked are stopped before the kernel', () => {
    const t = fillet(block(), upright, 5);
    expect(failure(change(t, 'f1', { r: Number.NaN })).code).toBe('teen-number');
    expect(failure(change(t, 'f1', { r: null })).code).toBe('teen-number');
    expect(failure(change(t, 'f1', { r: 0.01 })).code).toBe('teen-size');
    expect(failure(change(t, 'f1', { r: 5000 })).message).toBe(
      'Fillet 1: the radius must be between 0.1 mm and 2000 mm.',
    );
    expect(failure(change(t, 'f1', { edges: [] })).message).toBe(
      'Fillet 1: pick at least one edge to round.',
    );
    expect(failure(change(t, 'f1', { edges: [{ k: 'line' }, 7] })).code).toBe('teen-picks');
  });

  test('nothing before it', () => {
    const f = findItem(fillet(block(), upright, 5), 'f1')!;
    expect(failure(insertItem(emptyTree(), f))).toMatchObject({
      featureId: 'f1',
      code: 'teen-no-part',
    });
  });
});

describe('shell', () => {
  test('an open box: exact volume', () => {
    const t = shell(block(), facingUp(), 2);
    expect(vol(t)).toBeCloseTo(12_000 - 36 * 26 * 8, 2);
    expectPrintable(t);
    expect(build(t).bounds).toEqual(build(block()).bounds);
  });

  test('two open faces, and a tube', () => {
    const t = shell(block(), (f) => facingUp()(f) || facing([0, 0, -1])(f), 2);
    expect(vol(t)).toBeCloseTo(12_000 - 36 * 26 * 10, 2);
    expectPrintable(t);
    const cup = shell(tube(), facingUp(), 1);
    expect(vol(cup)).toBeCloseTo(PI * 2000 - PI * 81 * 19, 2);
    expectPrintable(cup);
  });

  test('a box with rounded upright edges, and one rounded all round the bottom', () => {
    expectPrintable(shell(fillet(block(), upright, 5), facingUp(), 2));
    expectPrintable(
      shell(fillet(fillet(block(), upright, 5), atZ(0), 3, 'f2', 'Fillet 2'), facingUp(), 1.5),
    );
  });

  test('a part with a hole through it keeps a wall around the hole', () => {
    const t = shell(blockWithHole(), facingUp(), 1);
    expect(vol(t)).toBeCloseTo(12_000 - PI * 250 - (38 * 28 - PI * 36) * 9, 1);
    expectPrintable(t);
  });

  test('fillet after a shell: the rim, inside and out', () => {
    const t = shell(block(), facingUp(), 3);
    expectPrintable(fillet(t, atZ(10), 1));
    expectPrintable(fillet(t, atZ(3), 2));
  });

  test('only the piece with an open face is hollowed', () => {
    const two = teenTree(
      rectSketch('s1', 40, 30),
      extrude('x1', 's1', 10),
      circleSketch('s2', 100, 0, 10),
      extrude('x2', 's2', 20),
    );
    const t = shell(two, facingUp(10), 2);
    expect(vol(t)).toBeCloseTo(12_000 - 36 * 26 * 8 + PI * 2000, 1);
    expectPrintable(t);
  });

  test("walls that don't fit are refused, also when the kernel calls the result valid", () => {
    for (const t of [10, 11, 14, 15, 16, 25, 500])
      expect(failure(shell(block(), facingUp(), t)).code, `block ${t}`).toBe('teen-wont-fit');
    // Thicker than the tube's radius: the kernel makes an inside-out hollow and says it's fine.
    for (const t of [10, 10.5, 11, 15, 19, 19.9, 20, 21])
      expect(failure(shell(tube(), facingUp(), t)).code, `tube ${t}`).toBe('teen-wont-fit');
    for (const t of [5, 6, 9, 10, 12])
      expect(failure(shell(blockWithHole(), facingUp(), t)).code, `hole ${t}`).toBe(
        'teen-wont-fit',
      );
    const e = failure(shell(block(), facingUp(), 12));
    expect(e.message).toBe("Shell 1: walls this thick don't fit in the part. Try thinner walls.");
    expect(e.fallback).toBeCloseTo(12_000, 3);
  });

  test('opening a face with rounded edges is refused with a way out', () => {
    // The kernel can't open a face that runs smoothly into a rounded edge.
    const e = failure(shell(fillet(block(), atZ(10), 2), facingUp(), 1));
    expect(e.code).toBe('teen-wont-fit');
    expect(e.message).toContain('put the Shell before the Fillet');
  });
});

describe('picks are found again after earlier edits', () => {
  test('the block gets wider, deeper and taller', () => {
    const t = fillet(block(), midAt(40, 15, 10), 4);
    expect(vol(resize(t, 0, 60))).toBeCloseTo(60 * 30 * 10 - FIL * 16 * 30, 2);
    expect(vol(resize(t, 1, 50))).toBeCloseTo(40 * 50 * 10 - FIL * 16 * 50, 2);
    expect(vol(change(t, 'x1', { depth: 25 }))).toBeCloseTo(40 * 30 * 25 - FIL * 16 * 30, 2);
    const all = change(resize(resize(t, 0, 70), 1, 12), 'x1', { depth: 30 });
    expect(vol(all)).toBeCloseTo(70 * 12 * 30 - FIL * 16 * 12, 2);
    // It is the +X edge that was rounded: the far top corner is gone, the near one is there.
    expect(build(all).bounds!.max[0]).toBeCloseTo(70, 3);
  });

  test('the right one of two alike edges, in a step-shaped part', () => {
    // A 20 × 30 step on top of the left half of the block: two edges face right-and-up.
    const steps = insertItem(
      insertItem(block(), rectSketch('s2', 20, 30, plane(10), { face: 'top' }, 'Sketch 2')),
      extrude('x2', 's2', 10, { name: 'Extrude 2' }),
    );
    const low = fillet(steps, midAt(40, 15, 10), 3);
    const high = fillet(steps, midAt(20, 15, 20), 3);
    const base = (w: number, s: number) => w * 30 * 10 + s * 30 * 10;
    for (const t of [low, high]) expect(vol(t)).toBeCloseTo(base(40, 20) - FIL * 9 * 30, 2);
    // The step grows, the block grows: each keeps its own edge.
    const topAfter = (t: FeatureTree) => {
      const topo = topoOf(t);
      // The fillet's tube says where the rounded edge is.
      const round9 = topo.faces.find((f) => f.surf.t === 'tube')!.surf;
      return round9.t === 'tube' ? [round9.c[0], round9.c[2]] : null;
    };
    const grow = (t: FeatureTree) => resize(resize(t, 0, 60), 0, 35, 's2');
    const [lx, lz] = topAfter(grow(low))!;
    expect([lx, lz].map((v) => Math.round(v! * 1000) / 1000)).toEqual([57, 7]);
    const [hx, hz] = topAfter(grow(high))!;
    expect([hx, hz].map((v) => Math.round(v! * 1000) / 1000)).toEqual([32, 17]);
  });

  test('a hole moves and changes size: its rim stays rounded', () => {
    const t = fillet(blockWithHole(), and(round, atZ(10)), 2);
    const s2 = findSketch(t, 's2')!;
    const moved = ok(setDim(s2, { t: 'dx', a: 'O', b: 'p1' }, 12));
    const bigger = ok(setDim(moved, { t: 'r', e: moved.entities[0]!.id }, 7));
    const rim = vol(t) - vol(blockWithHole());
    expect(vol(replaceItem(t, moved))).toBeCloseTo(vol(t), 2);
    const plain = replaceItem(blockWithHole(), bigger);
    expect(vol(replaceItem(t, bigger))).toBeLessThan(vol(plain) + rim); // a longer rim takes more
    expectPrintable(replaceItem(t, bigger));
  });

  test('one of three holes: the same one after all three changed', () => {
    let t = block(60, 30);
    [10, 30, 50].forEach((x, i) => {
      t = insertItem(t, {
        ...circleSketch(`h${i}`, x, 15, 4, plane(10), { face: 'top' }, `Sketch ${i + 2}`),
      });
      t = insertItem(t, cut(`c${i}`, `h${i}`, { name: `Cut ${i + 1}` }));
    });
    let f = fillet(
      t,
      and(round, atZ(10), (e) => Math.abs((mid(e)[0] + e.pts[0]![0]) / 2 - 30) < 1),
      1,
    );
    for (let i = 0; i < 3; i++) {
      const sk = findSketch(f, `h${i}`)!;
      f = replaceItem(f, ok(setDim(sk, { t: 'r', e: sk.entities[0]!.id }, 3 + i)));
    }
    const rims = topoOf(f).faces.filter((x) => x.surf.t === 'other'); // the rounding is a ring
    expect(rims).toHaveLength(1);
    const wall = topoOf(f).edges.filter((e) => e.k === 'circle' && atZ(9)(e));
    expect(wall).toHaveLength(1);
    expect((mid(wall[0]!)[0] + wall[0]!.pts[0]![0]) / 2).toBeCloseTo(30, 3);
  });

  test("the edge's own feature is gone: refused, never put on another edge", () => {
    // A 10 × 10 post on the block; its right-and-up edge is rounded. Without the post the
    // block's own right-and-up edge is the only one of that kind left: it must not be used.
    const post = insertItem(
      insertItem(block(), rectSketch('s2', 10, 10, plane(10), { face: 'top' }, 'Sketch 2')),
      extrude('x2', 's2', 10, { name: 'Extrude 2' }),
    );
    const t = fillet(post, midAt(10, 5, 20), 2);
    for (const gone of [setSuppressed(t, 'x2', true), deleteItems(t, ['x2', 's2'])]) {
      const e = failure(gone);
      expect(e.code).toBe('teen-lost');
      expect(e.message).toBe(
        "Fillet 1: an edge it rounds isn't there any more, because an earlier step changed. Pick it again.",
      );
      expect(e.fallback).toBeCloseTo(12_000, 3);
    }
  });

  test('an earlier step cuts the edge in two: both pieces stay rounded', () => {
    const t = fillet(block(), midAt(20, 0, 10), 2);
    // A slot across the top edge, put in before the fillet.
    const slot = rectSketch(
      's2',
      6,
      10,
      { o: [17, -2, 10], n: [0, 0, 1], x: [1, 0, 0] },
      { face: 'top' },
      'Sketch 2',
    );
    let u = insertItem(setRollback(t, 2), slot);
    u = insertItem(u, cut('c1', 's2', { through: false, depth: 4 }));
    u = setRollback(u, 5);
    expect(vol(u)).toBeCloseTo(12_000 - 6 * 8 * 4 - FIL * 4 * 34, 2);
    expectPrintable(u);
  });

  test('a shell keeps its opening, and a fillet inside it follows, when the box is resized', () => {
    const t = fillet(shell(block(), facingUp(), 2), atZ(2), 1);
    expectPrintable(t);
    const u = change(resize(t, 0, 80), 'x1', { depth: 30 });
    const open = change(resize(shell(block(), facingUp(), 2), 0, 80), 'x1', { depth: 30 });
    expect(vol(open)).toBeCloseTo(80 * 30 * 30 - 76 * 26 * 28, 1);
    expect(vol(u)).toBeGreaterThan(vol(open)); // rounding an inside corner adds material
    expectPrintable(u);
    expectPrintable(change(u, 'sh1', { t: 3 }));
  });

  test('revolved parts and kid shapes: edges follow too', () => {
    const spun = teenTree(
      rectSketch('s1', 10, 20, BASE_PLANES.front, { base: 'front' }),
      revolve('r1', 's1', 'Y'),
    );
    const t = chamfer(spun, and(round, atZ(20)), 2);
    const at = (r: number, h: number) => PI * r * r * h - 2 * 2 * PI * (r - 2 / 3);
    expect(vol(t)).toBeCloseTo(at(10, 20), 2);
    expect(vol(resize(resize(t, 0, 15), 1, 12))).toBeCloseTo(at(15, 12), 2);
    const part = chamfer(
      teenTree(
        rectSketch('s1', 10, 20, BASE_PLANES.front, { base: 'front' }),
        revolve('r1', 's1', 'Y', 90),
      ),
      atZ(20),
      1,
    );
    expectPrintable(part);
    expectPrintable(change(part, 'r1', { angle: 130 }));

    const kid: FeatureTree = {
      ...emptyTree(),
      features: [
        box({
          id: 'k1',
          position: { x: 0, y: 0, z: 0 },
          size: { x: 20, y: 20, z: 20 },
          rot: { x: 0, y: 0, z: 45 },
        }),
        cylinder({
          id: 'k2',
          mode: 'hole',
          position: { x: 0, y: 0, z: -1 },
          diameter: 6,
          height: 40,
        }),
      ],
    };
    const k = fillet(kid, atZ(20), 2);
    expectPrintable(k);
    const taller = {
      ...k,
      features: [{ ...k.features[0]!, size: { x: 30, y: 20, z: 12 } }, k.features[1]!],
    } as FeatureTree;
    expectPrintable(taller);
    expect(build(taller).bounds!.max[2]).toBeCloseTo(12, 3);
  });

  test('two flush pieces that moved apart: it says it is not clear which edge', () => {
    // A second block flush with the right side; the merged upright corner belongs to both.
    const two = insertItem(
      insertItem(block(), rectSketch('s2', 40, 30, plane(10), { face: 'top' }, 'Sketch 2')),
      extrude('x2', 's2', 10, { name: 'Extrude 2' }),
    );
    const t = fillet(two, midAt(40, 0, 10), 2);
    expect(vol(t)).toBeCloseTo(24_000 - FIL * 4 * 20, 2);
    const e = failure(resize(t, 0, 60));
    expect(e.code).toBe('teen-lost');
    expect(e.message).toContain("it isn't clear which edge was picked");
  });
});

describe('tapping edges and faces on and off', () => {
  const start = (kind: 'fillet' | 'shell'): EditFeature =>
    kind === 'fillet'
      ? { id: 'n', kind, name: 'New', edges: [], r: 1 }
      : { id: 'n', kind, name: 'New', faces: [], t: 1 };
  const tapper = (t: FeatureTree) => {
    const topo = topoOf(t);
    const src = sourceSurfaces(t);
    return {
      topo,
      tap: (f: EditFeature, x: Tapped) => {
        const r = togglePick(f, x, topo, src);
        if (!r.ok) throw new Error(r.note);
        return r.draft;
      },
      now: (f: EditFeature) => foundPicks(f, topo, src),
    };
  };

  test('a face picks its edges, fills up what is missing, and lets go again', () => {
    const k = tapper(block());
    const top = k.topo.faces.findIndex(facingUp(10));
    const one = k.topo.edges.findIndex(midAt(40, 15, 10));
    let f = k.tap(start('fillet'), { edge: one });
    const first = f.kind === 'fillet' ? f.edges[0] : null;
    f = k.tap(f, { face: top });
    expect(pickCount(f)).toBe(4);
    expect(f.kind === 'fillet' && f.edges[0]).toBe(first); // untouched, not made anew
    f = k.tap(f, { edge: one });
    expect(pickCount(f)).toBe(3);
    f = k.tap(k.tap(f, { face: top }), { face: top });
    expect(pickCount(f)).toBe(0);
  });

  test("a tube's rim is one pick, from either half", () => {
    const k = tapper(tube());
    const halves = k.topo.edges.flatMap((e, i) => (e.k === 'circle' && atZ(20)(e) ? [i] : []));
    expect(halves.length).toBeGreaterThan(1);
    const f = k.tap(start('fillet'), { edge: halves[0]! });
    expect(pickCount(f)).toBe(1);
    expect(k.now(f)).toEqual([{ ok: true, at: expect.arrayContaining(halves) }]);
    expect(pickCount(k.tap(f, { edge: halves[1]! }))).toBe(0);
  });

  test('a shell opens flat faces only', () => {
    const k = tapper(tube());
    const side = k.topo.faces.findIndex((f) => f.surf.t === 'tube');
    const src = sourceSurfaces(tube());
    expect(togglePick(start('shell'), { face: side }, k.topo, src)).toEqual({
      ok: false,
      note: CURVED_SHELL_NOTE,
    });
  });

  test('unpicking one edge never moves a later pick to another edge', () => {
    // Fillet 2 rounds the end of the rounded corner that Fillet 1 makes at (40, 30).
    const t1 = fillet(block(), upright, 5);
    const corner = (e: PartEdge) =>
      atZ(10)(e) && e.k === 'circle' && mid(e)[0] > 35 && mid(e)[1] > 25;
    const t2 = insertItem(t1, {
      id: 'f2',
      kind: 'fillet',
      name: 'Fillet 2',
      edges: pickEdges(t1, corner),
      r: 0.5,
    });
    expect(buildTree(t2).ok).toBe(true);
    const f1 = findItem(t2, 'f1') as FilletItem;
    // Leave that very corner out of Fillet 1: its edge is gone, others of the kind are not it.
    const without = change(t2, 'f1', {
      edges: f1.edges.filter((e) => !(e.m[0] === 40 && e.m[1] === 30)),
    });
    expect(failure(without).code).toBe('teen-lost');
    // Leave a different corner out: still found.
    const other = change(t2, 'f1', {
      edges: f1.edges.filter((e) => !(e.m[0] === 0 && e.m[1] === 0)),
    });
    expect(buildTree(other).ok).toBe(true);
    // A different radius: found at its new place.
    expect(buildTree(change(t2, 'f1', { r: 3 })).ok).toBe(true);
  });
});

describe('in the feature list', () => {
  test('rollback, switched off, and renamed kinds of failure name the feature', () => {
    const t = fillet(block(), upright, 5);
    expect(vol(setRollback(t, 2))).toBeCloseTo(12_000, 3);
    expect(vol(setSuppressed(t, 'f1', true))).toBeCloseTo(12_000, 3);
    expect(failure(change(t, 'f1', { r: 40, name: 'Soft corners' })).message).toMatch(
      /^Soft corners: /,
    );
  });

  test('the part offered for picking: before kid holes, not turned, empty is fine', () => {
    const t: FeatureTree = {
      ...block(),
      features: [
        cylinder({
          id: 'k',
          mode: 'hole',
          position: { x: 20, y: 15, z: 0 },
          diameter: 5,
          height: 30,
        }),
      ],
      turn: { x: 90, y: 0, z: 0 },
    };
    const topo = topoOf(t);
    expect(topo.edges).toHaveLength(12);
    expect(topo.faces.filter(facingUp(10))).toHaveLength(1);
    expect(partTopo(emptyTree())).toEqual({ ok: true, part: null });
    expect(partTopo(teenTree(extrude('x1', 'nope', 5))).ok).toBe(false);
  });
});

describe('robustness', () => {
  test('random parts, picks and sizes: a sound part or a plain refusal', () => {
    let seed = 99;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    let built = 0;
    let refused = 0;
    for (let i = 0; i < 40; i++) {
      let t =
        rnd() < 0.5
          ? block(10 + rnd() * 50, 10 + rnd() * 50, 3 + rnd() * 30)
          : rnd() < 0.5
            ? tube(3 + rnd() * 20, 3 + rnd() * 30)
            : blockWithHole();
      for (let k = 0; k < 2; k++) {
        const size = 0.2 + rnd() ** 2 * 15;
        const share = rnd();
        const kind = rnd();
        try {
          const name = `${kind < 0.4 ? 'Fillet' : kind < 0.7 ? 'Chamfer' : 'Shell'} ${k + 1}`;
          const next =
            kind < 0.4
              ? fillet(t, () => rnd() < share, size, `f${k}`, name)
              : kind < 0.7
                ? chamfer(t, () => rnd() < share, size, `f${k}`, name)
                : shell(t, (f) => f.surf.t === 'plane' && rnd() < 0.3, size, `f${k}`, name);
          const r = buildTree(next);
          if (!r.ok) {
            refused++;
            expect(r.errors[0]).toMatchObject({ featureId: `f${k}`, code: 'teen-wont-fit' });
            break;
          }
          built++;
          t = next;
          expectPrintable(t, 0.001);
        } catch (e) {
          if (!(e instanceof Error) || !/no (edge|face) like that/.test(e.message)) throw e;
        }
      }
    }
    expect(built).toBeGreaterThan(20);
    expect(refused).toBeGreaterThan(5);
  }, 240_000);

  test('memory stays flat over many rebuilds', async () => {
    const t = fillet(
      shell(fillet(block(), upright, 5), facingUp(), 2),
      atZ(10),
      0.5,
      'f2',
      'Fillet 2',
    );
    const run = async (n: number) => {
      for (let i = 0; i < n; i++) {
        vol(change(t, 'f1', { r: 4 + (i % 5) * 0.3 }));
        topoOf(t);
        await new Promise((r) => setTimeout(r, 0));
      }
    };
    await run(10);
    const before = heapBytes();
    await run(25);
    expect((heapBytes() - before) / 1024 / 1024).toBeLessThan(6);
  }, 120_000);
});
