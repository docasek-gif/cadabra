// @vitest-environment node
// Teen features with the real CAD kernel: extrude, cut, revolve, sketches on faces, ordered
// rebuilds, broken features, mixed kid + teen trees, a fuzz test and memory.
import { beforeAll, describe, expect, test } from 'vitest';
import { buildTree, heapBytes } from '../../src/engine/core';
import { analyzeTree, exportTree } from '../../src/engine/printCore';
import { box, cylinder, emptyTree, type FeatureTree } from '../../src/model/featureTree';
import { flatFaceAt } from '../../src/model/meshFaces';
import { addLine, addArc, newSketch, setDim } from '../../src/model/sketchEdit';
import { BASE_PLANES, planeOnFace } from '../../src/model/sketchGeom';
import { pencilCup, pencilCupVolume } from '../../src/model/samples';
import { insertItem, replaceItem, setRollback, setSuppressed } from '../../src/model/teenTree';
import { AXIS_Y, ORIGIN_ID, type SketchItem, type SketchPlane } from '../../src/model/teenTypes';
import { startEngineForTests } from '../helpers/engineSetup';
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

const BED = { x: 256, y: 256, z: 256 };
const PI = Math.PI;
const TOP10: SketchPlane = { o: [0, 0, 10], n: [0, 0, 1], x: [1, 0, 0] };

function volumeOf(t: FeatureTree): number {
  const r = buildTree(t);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.model.volume;
}
function boundsOf(t: FeatureTree) {
  const r = buildTree(t);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.model.bounds!;
}

describe('extrude', () => {
  test('a 40 × 30 rectangle pulled up 10 mm is 12 000 mm³', () => {
    const t = teenTree(rectSketch('s1', 40, 30), extrude('x1', 's1', 10));
    expect(volumeOf(t)).toBeCloseTo(12_000, 3);
    expect(boundsOf(t)).toEqual({ min: [0, 0, 0], max: [40, 30, 10] });
  });

  test('both sides and flipped', () => {
    const both = teenTree(rectSketch('s1', 40, 30), extrude('x1', 's1', 10, { both: true }));
    const b = boundsOf(both);
    expect(b.min[2]).toBeCloseTo(-5);
    expect(b.max[2]).toBeCloseTo(5);
    const flip = teenTree(rectSketch('s1', 40, 30), extrude('x1', 's1', 10, { flip: true }));
    expect(boundsOf(flip).min[2]).toBeCloseTo(-10);
  });

  test('on the front and right planes', () => {
    const front = teenTree(
      rectSketch('s1', 20, 10, BASE_PLANES.front, { base: 'front' }),
      extrude('x1', 's1', 5),
    );
    // Front plane: sketch x = world X, sketch y = world Z, normal toward the viewer (−Y).
    expect(boundsOf(front)).toEqual({ min: [0, -5, 0], max: [20, 0, 10] });
    const right = teenTree(
      rectSketch('s1', 20, 10, BASE_PLANES.right, { base: 'right' }),
      extrude('x1', 's1', 5),
    );
    expect(boundsOf(right)).toEqual({ min: [0, 0, 0], max: [5, 20, 10] });
  });

  test('a shape inside a shape is a hole (nested loops)', () => {
    let sk = rectSketch('s1', 40, 30);
    const c = circleSketch('tmp', 20, 15, 5);
    sk = {
      ...sk,
      points: [...sk.points, { ...c.points[0]!, id: 'p9' }],
      entities: [
        ...sk.entities,
        {
          ...(c.entities[0] as { id: string; t: 'circle'; c: string; r: number }),
          id: 'e9',
          c: 'p9',
        },
      ],
    };
    const t = teenTree(sk, extrude('x1', 's1', 10));
    expect(volumeOf(t)).toBeCloseTo(12_000 - PI * 25 * 10, 2);
  });
});

describe('cut', () => {
  test('through all: a block with a round hole', () => {
    expect(volumeOf(blockWithHole())).toBeCloseTo(12_000 - PI * 25 * 10, 2);
  });

  test('to a depth, down into the part', () => {
    const t = teenTree(
      rectSketch('s1', 40, 30),
      extrude('x1', 's1', 10),
      circleSketch('s2', 20, 15, 5, TOP10, { face: 'top' }),
      cut('c1', 's2', { through: false, depth: 4 }),
    );
    expect(volumeOf(t)).toBeCloseTo(12_000 - PI * 25 * 4, 2);
  });

  test('a cut that misses the part is reported with its id; the part before it is kept as a fallback', () => {
    const t = teenTree(
      rectSketch('s1', 40, 30),
      extrude('x1', 's1', 10),
      circleSketch('s2', 100, 100, 5, TOP10, { face: 'top' }),
      cut('c1', 's2'),
    );
    const r = buildTree(t);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatchObject({ featureId: 'c1', code: 'teen-cut-missed' });
    expect(r.errors[0]!.message).toMatch(/^Cut 1: /);
    expect(r.fallback?.volume).toBeCloseTo(12_000, 3);
  });

  test('a cut with nothing before it', () => {
    const t = teenTree(circleSketch('s2', 0, 0, 5), cut('c1', 's2'));
    const r = buildTree(t);
    expect(!r.ok && r.errors[0]).toMatchObject({ featureId: 'c1', code: 'teen-nothing-to-cut' });
  });
});

describe('revolve', () => {
  // A 5 × 20 rectangle from x = 5 to 10 on the front plane, spun around the sketch's
  // vertical axis (world Z): a tube with walls 5 mm thick.
  function ring(angle: number): FeatureTree {
    let sk = newSketch('s1', 'Sketch 1', BASE_PLANES.front, { base: 'front' });
    sk = ok(addLine(sk, { at: [5, 0] }, { at: [10, 0] }));
    sk = ok(addLine(sk, { at: [10, 0] }, { at: [10, 20] }));
    sk = ok(addLine(sk, { at: [10, 20] }, { at: [5, 20] }));
    sk = ok(addLine(sk, { at: [5, 20] }, { at: [5, 0] }));
    return teenTree(sk, revolve('r1', 's1', AXIS_Y, angle));
  }
  test('a full turn: π (R² − r²) h', () => {
    expect(volumeOf(ring(360))).toBeCloseTo(PI * (100 - 25) * 20, 2);
  });
  test('a quarter turn', () => {
    expect(volumeOf(ring(90))).toBeCloseTo((PI * (100 - 25) * 20) / 4, 2);
  });
  test('around a line of the sketch: a half-disc profile makes a ball', () => {
    let sk = newSketch('s1', 'Sketch 1', BASE_PLANES.front, { base: 'front' });
    sk = ok(addLine(sk, { at: [0, -10] }, { at: [0, 10] }));
    sk = ok(addArc(sk, { at: [0, 10] }, { at: [0, -10] }, [10, 0]));
    const t = teenTree(sk, revolve('r1', 's1', sk.entities[0]!.id));
    expect(volumeOf(t)).toBeCloseTo((4 / 3) * PI * 1000, 1);
  });
  test('a shape that crosses its axis is refused before the kernel', () => {
    const t = teenTree(rectSketch('s1', 20, 10, BASE_PLANES.front), revolve('r1', 's1', 'X'));
    // The rectangle touches the X axis (fine), so move it across.
    const sk = t.teen![0] as SketchItem;
    const moved = { ...sk, points: sk.points.map((p) => ({ ...p, y: p.y - 5 })) };
    const t2 = replaceItem(t, moved);
    const r = buildTree(t2);
    // Point p1/p2/p3 moved; the origin corner stays, so the shape now crosses the X axis.
    expect(!r.ok && r.errors[0]).toMatchObject({ featureId: 'r1', code: 'teen-axis' });
  });
});

describe('order, editing and rollback', () => {
  test('editing the first sketch rebuilds everything after it', () => {
    const t = blockWithHole();
    const s1 = t.teen![0] as SketchItem;
    const wider = ok(setDim(s1, { t: 'len', e: s1.entities[0]!.id }, 60));
    expect(volumeOf(replaceItem(t, wider))).toBeCloseTo(60 * 30 * 10 - PI * 25 * 10, 2);
  });

  test('the rollback bar builds only the features above it', () => {
    const t = blockWithHole();
    expect(volumeOf(setRollback(t, 2))).toBeCloseTo(12_000, 3);
    expect(volumeOf(setRollback(t, 0))).toBe(0);
    // A feature inserted at the bar goes in there, before the later ones.
    const at2 = setRollback(t, 2);
    const ins = insertItem(at2, extrude('x2', 's1', 5, { name: 'Extrude 2', flip: true }));
    expect(ins.teen!.map((x) => x.id)).toEqual(['s1', 'x1', 'x2', 's2', 'c1']);
    expect(volumeOf(ins)).toBeCloseTo(18_000, 3);
    expect(volumeOf(setRollback(ins, 5))).toBeCloseTo(18_000 - PI * 25 * 15, 2);
  });

  test('a switched-off feature is skipped', () => {
    expect(volumeOf(setSuppressed(blockWithHole(), 'c1', true))).toBeCloseTo(12_000, 3);
  });

  test('a later broken feature names itself; the ones before still build into the fallback', () => {
    const t = blockWithHole();
    const s2 = t.teen![2] as SketchItem;
    // Break Sketch 2: remove a point so the circle's sketch is gone... use an open line instead.
    const open = ok(
      addLine(newSketch('s2', 'Sketch 2', TOP10, { face: 'top' }), { at: [1, 1] }, { at: [9, 9] }),
    );
    expect(s2.id).toBe('s2');
    const r = buildTree(replaceItem(t, open));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors[0]).toMatchObject({ featureId: 'c1', code: 'teen-profile' });
    expect(r.errors[0]!.message).toBe(
      "Cut 1: Sketch 2 has loose ends, so its shape isn't closed. Join the ends of the lines.",
    );
    expect(r.fallback?.volume).toBeCloseTo(12_000, 3);
  });

  test('bad numbers are stopped before the kernel', () => {
    const t = teenTree(rectSketch('s1', 40, 30), extrude('x1', 's1', Number.NaN));
    expect(buildTree(t)).toMatchObject({
      ok: false,
      errors: [{ featureId: 'x1', code: 'teen-number' }],
    });
    const t2 = teenTree(rectSketch('s1', 40, 30), extrude('x1', 's1', 0.01));
    expect(buildTree(t2)).toMatchObject({
      ok: false,
      errors: [{ featureId: 'x1', code: 'teen-size' }],
    });
    const t3 = teenTree(extrude('x1', 'nope', 5));
    expect(buildTree(t3)).toMatchObject({
      ok: false,
      errors: [{ featureId: 'x1', code: 'teen-no-sketch' }],
    });
  });
});

describe('sketch on a face', () => {
  test('the top face found in the mesh gives the plane a cut sketch uses', () => {
    const t = teenTree(rectSketch('s1', 40, 30), extrude('x1', 's1', 10));
    const r = buildTree(t);
    if (!r.ok) throw new Error('build failed');
    const m = r.model.mesh;
    // Find a triangle whose face points straight up.
    let found: ReturnType<typeof flatFaceAt> = null;
    for (let tri = 0; tri < m.triangles.length / 3 && !found; tri++) {
      const f = flatFaceAt(m, tri);
      if (f && f.normal[2] > 0.99) found = f;
    }
    expect(found).not.toBeNull();
    const plane = planeOnFace(found!.point, found!.normal)!;
    expect(plane).toEqual(TOP10);
    const withCut = insertItem(
      insertItem(t, circleSketch('s2', 20, 15, 5, plane, { face: 'top' })),
      cut('c1', 's2', { through: false, depth: 3 }),
    );
    expect(volumeOf(withCut)).toBeCloseTo(12_000 - PI * 25 * 3, 2);
  });
});

describe('kid shapes and teen features together', () => {
  test('kid solids join first, teen features follow in order, kid holes cut everything last', () => {
    const t: FeatureTree = {
      ...teenTree(rectSketch('s1', 40, 30), extrude('x1', 's1', 10)),
      features: [
        box({ id: 'k1', position: { x: 100, y: 0, z: 0 }, size: { x: 10, y: 10, z: 10 } }),
        cylinder({
          id: 'k2',
          mode: 'hole',
          position: { x: 20, y: 15, z: -1 },
          diameter: 10,
          height: 20,
        }),
      ],
    };
    expect(volumeOf(t)).toBeCloseTo(12_000 + 1000 - PI * 25 * 10, 2);
  });

  test('a kid-only tree builds exactly as before', () => {
    expect(volumeOf(pencilCup())).toBeCloseTo(pencilCupVolume(), 0);
  });

  test('print check and export work for a teen part', () => {
    const a = analyzeTree(blockWithHole(), BED);
    expect(a.ok && a.analysis.empty).toBe(false);
    expect(a.ok && a.analysis.pieces).toHaveLength(1);
    const stl = exportTree(blockWithHole(), BED, 'stl', 'part');
    expect(stl.ok && stl.triangleCount).toBeGreaterThan(20);
  });
});

describe('robustness', () => {
  test('fuzz: random sketches and sizes either build or are refused with a feature id', () => {
    let seed = 12345;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    for (let i = 0; i < 60; i++) {
      let sk = newSketch('s1', 'Sketch 1', BASE_PLANES.top, { base: 'top' });
      const n = 3 + Math.floor(rnd() * 4);
      const pts: [number, number][] = [];
      for (let k = 0; k < n; k++) pts.push([rnd() * 60 - 30, rnd() * 60 - 30]);
      for (let k = 0; k < n; k++) {
        const r =
          rnd() < 0.2
            ? addArc(sk, { at: pts[k]! }, { at: pts[(k + 1) % n]! }, [
                rnd() * 60 - 30,
                rnd() * 60 - 30,
              ])
            : addLine(sk, { at: pts[k]! }, { at: pts[(k + 1) % n]! });
        if (r.ok) sk = r.sketch;
      }
      if (rnd() < 0.3 && sk.entities[0]?.t === 'line') {
        const r = setDim(sk, { t: 'len', e: sk.entities[0].id }, rnd() * 50 + 0.5);
        if (r.ok) sk = r.sketch;
      }
      const depths = [rnd() * 30, -1, 0, 1e-9, 5000, Number.NaN];
      const depth = rnd() < 0.8 ? rnd() * 30 + 0.2 : depths[Math.floor(rnd() * depths.length)]!;
      const kind = rnd();
      const tree =
        kind < 0.5
          ? teenTree(sk, extrude('x1', 's1', depth, { both: rnd() < 0.3 }))
          : kind < 0.8
            ? teenTree(sk, revolve('r1', 's1', rnd() < 0.5 ? 'X' : 'Y', rnd() * 400))
            : teenTree(
                rectSketch('s0', 50, 50, BASE_PLANES.top, { base: 'top' }, 'Base'),
                extrude('x0', 's0', 10),
                { ...sk, id: 's1', name: 'Sketch 2' },
                cut('c1', 's1', { through: rnd() < 0.5, depth }),
              );
      const r = buildTree(tree);
      if (r.ok) {
        expect(r.model.volume).toBeGreaterThanOrEqual(0);
      } else {
        for (const e of r.errors) {
          expect(['x1', 'r1', 'c1', 'x0']).toContain(e.featureId);
          expect(e.message.length).toBeGreaterThan(5);
        }
      }
    }
  }, 120_000);

  test('memory stays flat over many rebuilds', async () => {
    const t = blockWithHole();
    const s1 = t.teen![0] as SketchItem;
    const rebuild = (i: number) => {
      const w = 40 + (i % 7);
      const sk = ok(setDim(s1, { t: 'len', e: s1.entities[0]!.id }, w));
      return buildTree(replaceItem(t, sk));
    };
    for (let i = 0; i < 10; i++) {
      rebuild(i);
      await new Promise((r) => setTimeout(r, 0));
    }
    const before = heapBytes();
    for (let i = 0; i < 80; i++) {
      expect(rebuild(i).ok).toBe(true);
      await new Promise((r) => setTimeout(r, 0));
    }
    const grown = (heapBytes() - before) / 1024 / 1024;
    expect(grown).toBeLessThan(4);
  }, 120_000);

  test('an empty teen list and an empty tree are fine', () => {
    expect(volumeOf(emptyTree())).toBe(0);
    expect(volumeOf(teenTree(rectSketch('s1', 10, 10)))).toBe(0); // a sketch alone adds nothing
    expect(ORIGIN_ID).toBe('O');
  });
});
