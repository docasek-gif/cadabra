// @vitest-environment node
// Engine tests: these run the real OpenCascade kernel (WASM) inside Node.
import { beforeAll, describe, expect, it } from 'vitest';
import opencascade from 'replicad-opencascadejs';
import { setOC } from 'replicad';
import { buildTree, heapBytes, type BuildResult, type BuiltModel } from '../../src/engine/core';
import { applyResult, initialState } from '../../src/engine/lastGood';
import {
  box,
  cone,
  cylinder,
  sphere,
  type Feature,
  type FeatureTree,
} from '../../src/model/featureTree';
import { pencilCup, pencilCupVolume } from '../../src/model/samples';

const tree = (...features: Feature[]): FeatureTree => ({ version: 1, features });
const { PI } = Math;

function mustBuild(t: FeatureTree): BuiltModel {
  const r = buildTree(t);
  if (!r.ok) throw new Error(`expected a model, got ${JSON.stringify(r.errors)}`);
  return r.model;
}

function expectVolume(actual: number, expected: number, relTol = 1e-6) {
  expect(Math.abs(actual - expected) / expected).toBeLessThan(relTol);
}

function expectBounds(m: BuiltModel, min: number[], max: number[]) {
  expect(m.bounds).not.toBeNull();
  m.bounds!.min.forEach((v, i) => expect(v).toBeCloseTo(min[i]!, 2));
  m.bounds!.max.forEach((v, i) => expect(v).toBeCloseTo(max[i]!, 2));
}

beforeAll(async () => {
  setOC(await opencascade());
}, 60_000);

describe('primitives: volume and bounding box', () => {
  it('box', () => {
    const m = mustBuild(
      tree(box({ size: { x: 10, y: 20, z: 30 }, position: { x: 5, y: 0, z: 2 } })),
    );
    expectVolume(m.volume, 6000);
    expectBounds(m, [0, -10, 2], [10, 10, 32]);
  });

  it('cylinder', () => {
    const m = mustBuild(tree(cylinder({ diameter: 20, height: 50 })));
    expectVolume(m.volume, PI * 100 * 50);
    expectBounds(m, [-10, -10, 0], [10, 10, 50]);
  });

  it('sphere sits on the floor', () => {
    const m = mustBuild(tree(sphere({ diameter: 30 })));
    expectVolume(m.volume, (4 / 3) * PI * 15 ** 3);
    expectBounds(m, [-15, -15, 0], [15, 15, 30]);
  });

  it('cone, pointed and cut-off, and even with equal ends', () => {
    const frustum = (r1: number, r2: number, h: number) =>
      (PI * h * (r1 * r1 + r1 * r2 + r2 * r2)) / 3;
    const pointed = mustBuild(tree(cone({ bottomDiameter: 20, topDiameter: 0, height: 30 })));
    expectVolume(pointed.volume, frustum(10, 0, 30));
    expectBounds(pointed, [-10, -10, 0], [10, 10, 30]);

    const upsideDown = mustBuild(tree(cone({ bottomDiameter: 0, topDiameter: 20, height: 30 })));
    expectVolume(upsideDown.volume, frustum(0, 10, 30));

    const cutOff = mustBuild(tree(cone({ bottomDiameter: 40, topDiameter: 10, height: 25 })));
    expectVolume(cutOff.volume, frustum(20, 5, 25));

    const straight = mustBuild(tree(cone({ bottomDiameter: 20, topDiameter: 20, height: 10 })));
    expectVolume(straight.volume, PI * 100 * 10);
  });

  it('returns a mesh the screen can draw', () => {
    const m = mustBuild(tree(box()));
    expect(m.mesh.vertices).toBeInstanceOf(Float32Array);
    expect(m.mesh.normals.length).toBe(m.mesh.vertices.length);
    expect(m.mesh.triangles).toBeInstanceOf(Uint32Array);
    expect(m.mesh.triangles.length).toBe(12 * 3); // a box is 6 faces x 2 triangles
    expect(m.mesh.edges.length).toBeGreaterThan(0);
    // JSON-safe data only, nothing tied to the kernel
    expect(Math.max(...m.mesh.triangles)).toBeLessThan(m.mesh.vertices.length / 3);
  });
});

describe('solids and holes', () => {
  it('two overlapping solids join (overlap counted once)', () => {
    const a = box({ size: { x: 20, y: 10, z: 10 } }); // x from -10 to 10
    const b = box({ size: { x: 20, y: 10, z: 10 }, position: { x: 10, y: 0, z: 0 } }); // 0 to 20
    expectVolume(mustBuild(tree(a, b)).volume, 30 * 10 * 10);
  });

  it('a hole cuts a solid', () => {
    const block = box({ size: { x: 40, y: 40, z: 20 } });
    const hole = cylinder({
      mode: 'hole',
      diameter: 10,
      height: 40,
      position: { x: 0, y: 0, z: -10 },
    });
    expectVolume(mustBuild(tree(block, hole)).volume, 40 * 40 * 20 - PI * 25 * 20);
  });

  it('a hole cuts every solid, even ones added after it', () => {
    const hole = box({ mode: 'hole', size: { x: 100, y: 5, z: 100 } });
    const a = box({ size: { x: 10, y: 10, z: 10 }, position: { x: -20, y: 0, z: 0 } });
    const b = box({ size: { x: 10, y: 10, z: 10 }, position: { x: 20, y: 0, z: 0 } });
    expectVolume(mustBuild(tree(hole, a, b)).volume, 2 * 10 * 5 * 10);
  });

  it('pencil cup matches the math', () => {
    const m = mustBuild(pencilCup());
    expectVolume(m.volume, pencilCupVolume());
    expectBounds(m, [-38.1, -38.1, 0], [38.1, 38.1, 101.6]); // the hole's overhang adds nothing
  });

  it('an empty project and a hole-only project give an empty model, not an error', () => {
    for (const t of [tree(), tree(sphere({ mode: 'hole' }))]) {
      const m = mustBuild(t);
      expect(m.volume).toBe(0);
      expect(m.bounds).toBeNull();
      expect(m.mesh.triangles.length).toBe(0);
    }
  });

  it('a hole that swallows the whole solid gives an empty model', () => {
    const small = box({ size: { x: 10, y: 10, z: 10 } });
    const big = box({
      mode: 'hole',
      size: { x: 50, y: 50, z: 50 },
      position: { x: 0, y: 0, z: -5 },
    });
    const m = mustBuild(tree(small, big));
    expect(m.volume).toBe(0);
    expect(m.bounds).toBeNull();
  });
});

describe('failures are safe', () => {
  it('a zero-size feature fails with an error naming it, and nothing throws', () => {
    const good = box();
    const broken = box({ size: { x: 10, y: 0, z: 10 } });
    let r: BuildResult | undefined;
    expect(() => (r = buildTree(tree(good, broken)))).not.toThrow();
    expect(r?.ok).toBe(false);
    if (r && !r.ok) {
      expect(r.errors).toHaveLength(1);
      expect(r.errors[0]).toMatchObject({ featureId: broken.id, code: 'too-small' });
      expect(r.errors[0]?.message).toMatch(/too small/);
    }
  });

  it('a damaged tree fails safely', () => {
    const r = buildTree({ version: 1, features: [null] } as unknown as FeatureTree);
    expect(r.ok).toBe(false);
    expect(buildTree(undefined as unknown as FeatureTree).ok).toBe(false);
  });

  it('the kernel still works after a failure', () => {
    buildTree(tree(cylinder({ diameter: 0 })));
    expectVolume(mustBuild(tree(box())).volume, 25.4 ** 3);
  });
});

describe('last good model', () => {
  it('a failed rebuild keeps showing the last good model', () => {
    const good = pencilCup();
    let state = applyResult(initialState(), good, buildTree(good));
    const shown = state.model;
    expect(shown).not.toBeNull();
    expect(state.errors).toEqual([]);

    const bad = tree(...good.features, sphere({ diameter: 0 }));
    state = applyResult(state, bad, buildTree(bad));
    expect(state.model).toBe(shown); // same model object, not replaced
    expect(state.goodTree).toBe(good);
    expect(state.errors[0]?.code).toBe('too-small');

    // Fixing the problem builds again and clears the error.
    const fixed = tree(...good.features, sphere({ diameter: 5, position: { x: 100, y: 0, z: 0 } }));
    state = applyResult(state, fixed, buildTree(fixed));
    expect(state.model).not.toBe(shown);
    expect(state.errors).toEqual([]);
    expect(state.goodTree).toBe(fixed);
  });

  it('a failure before anything ever built shows nothing, with the error', () => {
    const bad = tree(box({ size: { x: 0, y: 1, z: 1 } }));
    const state = applyResult(initialState(), bad, buildTree(bad));
    expect(state.model).toBeNull();
    expect(state.errors).toHaveLength(1);
  });
});

describe('stress test', () => {
  // Deterministic "random" numbers so a failure can be reproduced exactly.
  function rng(seed: number) {
    return () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
  }

  it('200 rebuilds of random models: never throws, volumes right, memory steady', () => {
    const rand = rng(42);
    const size = () => 5 + Math.round(rand() * 40);
    let heapAfterWarmup = 0;
    let broken = 0;

    for (let i = 0; i < 200; i++) {
      const features: Feature[] = [];
      let expected = 0;
      const count = 1 + Math.floor(rand() * 5);
      for (let j = 0; j < count; j++) {
        // Shapes sit 100 mm apart, so they never touch and volumes simply add up.
        const position = { x: j * 100, y: 0, z: Math.round(rand() * 20) };
        const pick = Math.floor(rand() * 5);
        if (pick === 0) {
          const s = { x: size(), y: size(), z: size() };
          features.push(box({ size: s, position }));
          expected += s.x * s.y * s.z;
        } else if (pick === 1) {
          const d = size();
          const h = size();
          features.push(cylinder({ diameter: d, height: h, position }));
          expected += PI * (d / 2) ** 2 * h;
        } else if (pick === 2) {
          const d = size();
          features.push(sphere({ diameter: d, position }));
          expected += (4 / 3) * PI * (d / 2) ** 3;
        } else if (pick === 3) {
          const [d1, d2, h] = [size(), Math.round(rand() * 30), size()];
          features.push(cone({ bottomDiameter: d1, topDiameter: d2, height: h, position }));
          expected += (PI * h * ((d1 / 2) ** 2 + (d1 / 2) * (d2 / 2) + (d2 / 2) ** 2)) / 3;
        } else {
          // A block with a round hole straight through it.
          features.push(box({ size: { x: 40, y: 40, z: 30 }, position }));
          const hole = { ...position, z: position.z - 5 };
          features.push(cylinder({ mode: 'hole', diameter: 20, height: 40, position: hole }));
          expected += 40 * 40 * 30 - PI * 100 * 30;
        }
      }
      const breakIt = rand() < 0.2;
      if (breakIt) {
        broken++;
        features.splice(Math.floor(rand() * features.length), 0, sphere({ diameter: 0 }));
      }

      let r: BuildResult | undefined;
      expect(() => (r = buildTree(tree(...features)))).not.toThrow();
      if (breakIt) {
        expect(r?.ok).toBe(false);
      } else {
        expect(r?.ok, `rebuild ${i}`).toBe(true);
        if (r?.ok) expectVolume(r.model.volume, expected, 1e-5);
      }
      if (i === 49) heapAfterWarmup = heapBytes();
    }

    expect(broken).toBeGreaterThan(10);
    expect(heapAfterWarmup).toBeGreaterThan(0); // the memory reading really works
    // WASM memory can only grow, never shrink. After warming up it should
    // stay flat: steady growth would mean the engine forgets to free shapes.
    expect(heapBytes() - heapAfterWarmup).toBeLessThanOrEqual(16 * 1024 * 1024);
  }, 120_000);
});
