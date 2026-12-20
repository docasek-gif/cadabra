// @vitest-environment node
// Turned shapes with the real kernel (Polish 1b): the engine puts every turned shape
// exactly where geometry.ts says (same volume, lowest point at its "Up" height), holes still
// cut, the print check sees the turned shapes, and the STL / 3MF files are closed, flat on
// the plate (lowest point z = 0), centered, and hold the same volume as the unturned shape.
import { beforeAll, describe, expect, it } from 'vitest';
import { buildTree, type BuiltModel } from '../../src/engine/core';
import { analyzeTree, exportTree } from '../../src/engine/printCore';
import {
  box,
  cone,
  cylinder,
  outline,
  sphere,
  text,
  type Feature,
  type FeatureTree,
} from '../../src/model/featureTree';
import { featureBounds, featureCenter } from '../../src/model/geometry';
import { layDown, stepRot, turnTree, withRot, type Rot } from '../../src/model/rotation';
import { pencilCup } from '../../src/model/samples';
import { presetById } from '../../src/print/presets';
import { checkPrintable } from '../../src/print/rules';
import { THREE_MF_MODEL_PATH } from '../../src/print/formats';
import { startEngineForTests } from '../helpers/engineSetup';
import {
  bounds,
  edgeCheck,
  parse3mf,
  parseStl,
  readStoredZip,
  volume,
} from '../helpers/printFiles';
import { blockWithHole } from '../helpers/teen';

beforeAll(startEngineForTests, 60_000);

const BED = { x: 256, y: 256, z: 256 };
const P1S = presetById('bambu-p1s');

function built(t: FeatureTree): BuiltModel {
  const r = buildTree(t);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.model;
}

const one = (f: Feature): FeatureTree => ({ version: 1, features: [f] });

function meshBox(m: BuiltModel) {
  const v = m.mesh.vertices;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.length; i += 3)
    for (let j = 0; j < 3; j++) {
      min[j] = Math.min(min[j]!, v[i + j]!);
      max[j] = Math.max(max[j]!, v[i + j]!);
    }
  return { min, max };
}

const KINDS: Feature[] = [
  box({ size: { x: 40, y: 20, z: 10 }, position: { x: 5, y: -7, z: 0 } }),
  cylinder({ diameter: 30, height: 50, position: { x: -12, y: 3, z: 6.35 } }),
  cone({ bottomDiameter: 30, topDiameter: 10, height: 25 }),
  cone({ bottomDiameter: 20, topDiameter: 0, height: 40 }),
  sphere({ diameter: 25.4, position: { x: 0, y: 30, z: 0 } }),
  text({ text: 'Hi', size: 25.4, thickness: 6.35 }),
  outline({ shape: { type: 'circle', radius: 12 }, height: 8 }),
  outline({
    height: 12.7,
    shape: {
      type: 'path',
      start: [-20, -10],
      segs: [
        { t: 'line', to: [20, -10] },
        { t: 'curve', to: [20, 10], via: [30, 0] },
        { t: 'line', to: [-20, 10] },
        { t: 'line', to: [-20, -10] },
      ],
    },
  }),
];

const TURNS: Rot[] = [
  { x: 45, y: 0, z: 0 },
  { x: 90, y: 0, z: 0 },
  { x: 0, y: -30, z: 0 },
  { x: 0, y: 0, z: 45 },
  { x: 30, y: 45, z: 60 },
  { x: 180, y: 0, z: 0 },
  { x: -105, y: 165, z: -15 },
];

describe('the engine puts a turned shape where the model says', () => {
  for (const base of KINDS) {
    it(`${base.kind}: same volume, lowest point at "Up", inside its bounds`, () => {
      const plain = built(one(base)).volume;
      for (const r of TURNS) {
        const f = withRot(base, r);
        const m = built(one(f));
        expect(Math.abs(m.volume - plain) / plain).toBeLessThan(1e-6);
        const mb = meshBox(m);
        const b = featureBounds(f);
        // The mesh lies on the true surface, at most ~0.05 mm inside a curve.
        expect(mb.min[2]!).toBeGreaterThanOrEqual(b.min.z - 1e-3);
        expect(mb.min[0]!).toBeGreaterThanOrEqual(b.min.x - 1e-3);
        expect(mb.min[1]!).toBeGreaterThanOrEqual(b.min.y - 1e-3);
        expect(mb.max[0]!).toBeLessThanOrEqual(b.max.x + 1e-3);
        expect(mb.max[1]!).toBeLessThanOrEqual(b.max.y + 1e-3);
        expect(mb.max[2]!).toBeLessThanOrEqual(b.max.z + 1e-3);
        if (base.kind !== 'text') {
          // Exact placement: the lowest point touches its "Up" height, and the box is tight.
          expect(mb.min[2]! - b.min.z).toBeLessThan(0.07);
          expect(mb.min[0]! - b.min.x).toBeLessThan(0.07);
          expect(b.max.x - mb.max[0]!).toBeLessThan(0.07);
          expect(b.max.z - mb.max[2]!).toBeLessThan(0.07);
        } else {
          // Letters use the box around their ink: they never sink below their "Up" height,
          // and tipped forward or back (the usual way to stand a word up) they touch it.
          if (r.y === 0) expect(mb.min[2]! - b.min.z).toBeLessThan(0.07);
        }
      }
    }, 60_000);
  }
});

/** STL and 3MF: closed, flat on the plate, centered, with this volume. */
function expectPrintFiles(t: FeatureTree, wantVolume: number) {
  for (const format of ['stl', '3mf'] as const) {
    const r = exportTree(t, BED, format, 'Turned');
    if (!r.ok) throw new Error(`export failed: ${JSON.stringify(r)}`);
    const mesh =
      format === 'stl'
        ? parseStl(r.bytes).mesh
        : parse3mf(new TextDecoder().decode(readStoredZip(r.bytes).get(THREE_MF_MODEL_PATH)!)).mesh;
    const e = edgeCheck(mesh, 1e-4);
    expect(e.open, `${format}: open edges`).toBe(0);
    expect(e.overused, `${format}: edges used 3+ times`).toBe(0);
    const b = bounds(mesh);
    expect(b.min[2]).toBeCloseTo(0, 4); // the lowest point sits on the plate
    expect(b.center[0]).toBeCloseTo(BED.x / 2, 3);
    expect(b.center[1]).toBeCloseTo(BED.y / 2, 3);
    expect(Math.abs(volume(mesh) - wantVolume) / wantVolume).toBeLessThan(3e-3);
  }
}

describe('print files of turned shapes', () => {
  it('a tipped box', () => {
    const f = box({ size: { x: 30, y: 20, z: 10 }, rot: { x: 45, y: 0, z: 0 } });
    expectPrintFiles(one(f), 30 * 20 * 10);
    const r = exportTree(one(f), BED, 'stl', 'b');
    if (!r.ok) throw new Error('export');
    // Standing on an edge: the model is 45° tall-ways, not 10 mm.
    const h = (20 + 10) * Math.SQRT1_2;
    expect(bounds(parseStl(r.bytes).mesh).max[2]).toBeCloseTo(h, 3);
  });

  it('a box laid down', () => {
    const f = layDown(box({ size: { x: 30, y: 20, z: 10 } }));
    expectPrintFiles(one(f), 30 * 20 * 10);
    const r = exportTree(one(f), BED, '3mf', 'b');
    if (!r.ok) throw new Error('export');
    const m = parse3mf(new TextDecoder().decode(readStoredZip(r.bytes).get(THREE_MF_MODEL_PATH)!));
    const b = bounds(m.mesh);
    expect(b.max[0]! - b.min[0]!).toBeCloseTo(30, 4);
    expect(b.max[1]! - b.min[1]!).toBeCloseTo(10, 4);
    expect(b.max[2]! - b.min[2]!).toBeCloseTo(20, 4);
  });

  it('a spun-and-tipped tube with a hole through it: the hole still cuts', () => {
    const rot = { x: 30, y: 0, z: 45 };
    const solid = cylinder({ diameter: 40, height: 40, rot });
    const hole0 = cylinder({ diameter: 20, height: 50, mode: 'hole', rot });
    // Put the hole on the tube's axis: same middle.
    const cs = featureCenter(solid);
    const ch = featureCenter(hole0);
    const hole = { ...hole0, position: { ...hole0.position, z: hole0.position.z + cs.z - ch.z } };
    expect(featureCenter(hole).x).toBeCloseTo(cs.x, 9);
    expect(featureCenter(hole).z).toBeCloseTo(cs.z, 9);
    const t: FeatureTree = { version: 1, features: [solid, hole] };
    const want = Math.PI * (20 * 20 - 10 * 10) * 40;
    expect(Math.abs(built(t).volume - want) / want).toBeLessThan(1e-6);
    expectPrintFiles(t, want);
  });

  it('turned letters (a word stood up)', () => {
    const flat = text({ text: 'Cadabra', size: 25.4, thickness: 6.35 });
    const plain = built(one(flat)).volume;
    const f = layDown(flat);
    expect(f.rot).toEqual({ x: 90, y: 0, z: 0 });
    expectPrintFiles(one(f), plain);
    const spun = withRot(flat, { x: 90, y: 0, z: 30 });
    expectPrintFiles(one(spun), plain);
  }, 60_000);

  it('a turned drawn outline', () => {
    const f = outline({
      height: 12.7,
      rot: { x: 0, y: 45, z: 15 },
      shape: {
        type: 'path',
        start: [-20, -10],
        segs: [
          { t: 'line', to: [20, -10] },
          { t: 'curve', to: [20, 10], via: [30, 0] },
          { t: 'line', to: [-20, 10] },
          { t: 'line', to: [-20, -10] },
        ],
      },
    });
    const plain = built(one({ ...f, rot: undefined } as Feature)).volume;
    expectPrintFiles(one(f), plain);
  });

  it('a turned cone and ball', () => {
    const c = cone({ bottomDiameter: 30, topDiameter: 0, height: 30, rot: { x: 180, y: 0, z: 0 } });
    expectPrintFiles(one(c), (Math.PI * 15 * 15 * 30) / 3);
    const s = sphere({ diameter: 30, rot: { x: 45, y: 45, z: 0 } });
    expectPrintFiles(one(s), (4 / 3) * Math.PI * 15 ** 3);
  });
});

describe('the print check sees turned shapes', () => {
  it('a tube laid down next to a box, both on the floor: one model, nothing floating', () => {
    const t: FeatureTree = {
      version: 1,
      features: [
        box({ id: 'b', size: { x: 40, y: 40, z: 10 } }),
        layDown(cylinder({ id: 'c', diameter: 20, height: 60, position: { x: 0, y: 0, z: 0 } })),
      ],
    };
    const r = analyzeTree(t, P1S.volume);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.analysis.size.y).toBeCloseTo(60, 1);
    expect(r.analysis.size.z).toBeCloseTo(20, 1);
    const issues = checkPrintable(r.analysis, P1S).map((i) => i.kind);
    expect(issues).not.toContain('floating');
    expect(issues).toEqual([]);
  });

  it('a turned shape lifted off the floor beside another is reported as floating', () => {
    const t: FeatureTree = {
      version: 1,
      features: [
        box({ id: 'b', size: { x: 20, y: 20, z: 20 } }),
        withRot(box({ id: 'f', size: { x: 20, y: 20, z: 20 }, position: { x: 60, y: 0, z: 10 } }), {
          x: 45,
          y: 0,
          z: 0,
        }),
      ],
    };
    const r = analyzeTree(t, P1S.volume);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    const floating = checkPrintable(r.analysis, P1S).find((i) => i.kind === 'floating');
    expect(floating?.featureId).toBe('f');
    // Back down on the floor ("Up" 0): it stands on its edge, no longer floating.
    const down = {
      ...t,
      features: [t.features[0]!, { ...t.features[1]!, position: { x: 60, y: 0, z: 0 } }],
    };
    const r2 = analyzeTree(down, P1S.volume);
    if (!r2.ok) throw new Error(JSON.stringify(r2.errors));
    expect(checkPrintable(r2.analysis, P1S).map((i) => i.kind)).not.toContain('floating');
  });

  it('thin walls: a tipped thin plate is found and named; a tipped thick tube is not', () => {
    const plate = withRot(box({ id: 'p', size: { x: 40, y: 0.6, z: 30 } }), { x: 30, y: 0, z: 20 });
    const base = box({ id: 'b', size: { x: 60, y: 60, z: 5 } });
    const r = analyzeTree({ version: 1, features: [base, plate] }, P1S.volume);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.analysis.thin.map((s) => s.featureId)).toContain('p');
    const tube = withRot(cylinder({ id: 't', diameter: 40, height: 40 }), { x: 30, y: 0, z: 45 });
    const r2 = analyzeTree(one(tube), P1S.volume);
    if (!r2.ok) throw new Error(JSON.stringify(r2.errors));
    expect(checkPrintable(r2.analysis, P1S)).toEqual([]);
  }, 60_000);
});

describe('teen mode: "Turn part" (how the part sits on the print bed)', () => {
  it('turns the finished part, keeps its volume, and the files lie flat and centered', () => {
    const plainTree = blockWithHole();
    const plain = built(plainTree);
    const t = turnTree(plainTree, (v) => layDown(v));
    expect(t.turn).toEqual({ x: 90, y: 0, z: 0 });
    const m = built(t);
    expect(Math.abs(m.volume - plain.volume) / plain.volume).toBeLessThan(1e-6);
    // 40 × 30 × 10 block, tipped forward: 40 wide, 10 deep, 30 tall; lowest point kept.
    expect(m.bounds!.max[2] - m.bounds!.min[2]).toBeCloseTo(30, 3);
    expect(m.bounds!.max[1] - m.bounds!.min[1]).toBeCloseTo(10, 3);
    expect(m.bounds!.min[2]).toBeCloseTo(plain.bounds!.min[2], 3);
    expectPrintFiles(t, plain.volume);
    const r = analyzeTree(t, P1S.volume);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.analysis.size.z).toBeCloseTo(30, 2);
    expect(checkPrintable(r.analysis, P1S)).toEqual([]);
  });

  it('also turns kid shapes in the part, and the check still names them', () => {
    let t: FeatureTree = {
      version: 1,
      features: [
        box({ id: 'k', size: { x: 30, y: 30, z: 10 } }),
        withRot(cylinder({ id: 'r', diameter: 10, height: 20, position: { x: 40, y: 0, z: 5 } }), {
          x: 0,
          y: 30,
          z: 0,
        }),
      ],
    };
    // Tipped so the lifted tube goes up and the box stays lowest: the tube floats.
    t = turnTree(t, (v) => stepRot(stepRot(v, 'y', -1), 'y', -1));
    const r = analyzeTree(t, P1S.volume);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    const floating = checkPrintable(r.analysis, P1S).find((i) => i.kind === 'floating');
    expect(floating?.featureId).toBe('r');
    expectPrintFiles(t, built({ ...t, turn: undefined }).volume);
  });
});

describe('nothing changes for shapes that are not turned', () => {
  it('a shape turned and turned back builds and prints byte for byte as before', () => {
    const cup = pencilCup();
    const id = cup.features[0]!.id;
    let t: FeatureTree = cup;
    t = { ...t, features: t.features.map((f) => (f.id === id ? stepRot(f, 'x', 1) : f)) };
    expect(t.features[0]!.rot).toEqual({ x: 15, y: 0, z: 0 });
    t = { ...t, features: t.features.map((f) => (f.id === id ? stepRot(f, 'x', -1) : f)) };
    expect('rot' in t.features[0]!).toBe(false);
    expect(JSON.stringify(t)).toBe(JSON.stringify(cup));
    const a = exportTree(cup, BED, 'stl', 'Cup');
    const b = exportTree(t, BED, 'stl', 'Cup');
    if (!a.ok || !b.ok) throw new Error('export');
    expect(b.bytes.length).toBe(a.bytes.length);
    expect(b.bytes.every((x, i) => x === a.bytes[i])).toBe(true);
  });

  it('memory stays flat over many turned builds', async () => {
    const t = one(withRot(cylinder({ diameter: 20, height: 30 }), { x: 30, y: 15, z: 45 }));
    built(t);
    await new Promise((r) => setTimeout(r, 0));
    const { heapBytes } = await import('../../src/engine/core');
    const before = heapBytes();
    for (let i = 0; i < 40; i++) {
      built(t);
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(heapBytes() - before).toBeLessThan(8 * 1024 * 1024);
  }, 60_000);
});
