// @vitest-environment node
// Milestone 10: a build with both kid shapes and teen steps, with the real kernel: what the
// kid screen shows, what belongs to the locked block, and a teen step that can't be built.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EngineClient, type WorkerLike } from '../../src/engine/client';
import { buildTree } from '../../src/engine/core';
import { analyzeTree, exportTree } from '../../src/engine/printCore';
import type { FromWorker, ToWorker } from '../../src/engine/protocol';
import { box, sphere, type FeatureTree } from '../../src/model/featureTree';
import { hasTeenWork, sameTeenWork, TEEN_BLOCK } from '../../src/model/lockedBlock';
import { checkPrintable } from '../../src/print/rules';
import { presetById } from '../../src/print/presets';
import { lockedFaces } from '../../src/view/lockedFaces';
import { addShape, copyShape } from '../../src/workspace/actions';
import { featureBounds } from '../../src/model/geometry';
import { startEngineForTests } from '../helpers/engineSetup';
import { brokenBuild, IN, mixedBuild, teenBlock } from '../helpers/modes';

const BED = { x: 256, y: 256, z: 256 };
const built = (t: FeatureTree, skipBroken = false) => {
  const r = buildTree(t, { skipBroken });
  if (!r.ok) throw new Error(r.errors.map((e) => e.message).join());
  return r;
};

beforeAll(startEngineForTests, 60_000);
afterEach(() => new Promise((r) => setTimeout(r)));

describe('teen work in kid mode', () => {
  it('is there when there are teen steps, and only then', () => {
    expect(hasTeenWork({ version: 1, features: [box()] })).toBe(false);
    expect(hasTeenWork(teenBlock())).toBe(true);
  });

  it('is the same whatever happens to the kid shapes, and not after any teen change', () => {
    const t = mixedBuild();
    expect(sameTeenWork(t, { ...t, features: [] })).toBe(true);
    expect(sameTeenWork(t, { ...t, rollback: 2 })).toBe(false);
    expect(sameTeenWork(t, { ...t, turn: { x: 90, y: 0, z: 0 } })).toBe(false);
    expect(sameTeenWork(t, { ...t, teen: t.teen!.slice(0, 2) })).toBe(false);
  });
});

describe('which faces are the locked block', () => {
  const area = (t: FeatureTree, locked: 0 | 1) => {
    const { mesh } = built(t).model;
    const f = lockedFaces(mesh, t);
    let sum = 0;
    f.triangles.forEach((mine, i) => {
      if (mine !== locked) return;
      const [a, b, c] = [0, 1, 2].map((k) => {
        const p = mesh.triangles[i * 3 + k]! * 3;
        return [mesh.vertices[p]!, mesh.vertices[p + 1]!, mesh.vertices[p + 2]!];
      }) as [number[], number[], number[]];
      const u = b.map((x, k) => x - a[k]!);
      const v = c.map((x, k) => x - a[k]!);
      sum +=
        Math.hypot(
          u[1]! * v[2]! - u[2]! * v[1]!,
          u[2]! * v[0]! - u[0]! * v[2]!,
          u[0]! * v[1]! - u[1]! * v[0]!,
        ) / 2;
    });
    return sum;
  };

  it('all of a teen part without kid solids', () => {
    const t = teenBlock();
    expect(area(t, 0)).toBe(0);
    const b = lockedFaces(built(t).model.mesh, t).bounds!;
    expect(b.max[0] - b.min[0]).toBeCloseTo(3 * IN, 1);
  });

  it('a kid shape next to it keeps all of its own faces', () => {
    const tower = box({ size: { x: IN, y: IN, z: 2 * IN }, position: { x: -3 * IN, y: 0, z: 0 } });
    const t = { ...teenBlock(), features: [tower] };
    expect(area(t, 0)).toBeCloseTo(10 * IN * IN, 0); // 2 ends + 4 sides of 2 square inches
  });

  it('a shape half inside: the block ends where the shape begins', () => {
    const t = { ...mixedBuild(), features: mixedBuild().features.slice(0, 1) };
    // The tower's own faces: 10 square inches less what is buried in the block (front, back and
    // left: half, half and one; the bottom is one flat face with the block's).
    const own = area(t, 0) / (IN * IN);
    expect(own).toBeGreaterThan(6.9);
    expect(own).toBeLessThan(8.1);
  });

  it("a teen's cut in a kid's box is still the kid's box", () => {
    const base = box({
      size: { x: 3 * IN, y: 2 * IN, z: IN },
      position: { x: 1.5 * IN, y: IN, z: 0 },
    });
    const teen = teenBlock();
    const t: FeatureTree = { version: 1, features: [base], teen: teen.teen!.slice(2) };
    const f = lockedFaces(built(t).model.mesh, t);
    expect(f.bounds).toBeNull();
    expect(f.triangles.some((x) => x === 1)).toBe(false);
  });
});

describe("a teen step that can't be built", () => {
  it('stops the build in teen mode, and is left out in kid mode', () => {
    expect(buildTree(brokenBuild()).ok).toBe(false);
    const r = built(brokenBuild(), true);
    expect(r.skipped?.map((e) => e.featureId)).toEqual(['c1']);
    // Everything else is there: the block, the tower, the kid's hole.
    const whole = built({ ...mixedBuild(), rollback: 2 }).model.volume;
    expect(r.model.volume).toBeCloseTo(whole, 3);
  });

  it('changes nothing about a build that works', () => {
    const plain = built(mixedBuild());
    const kid = built(mixedBuild(), true);
    expect(kid.skipped).toBeUndefined();
    expect(kid.model.volume).toBe(plain.model.volume);
    expect(kid.model.mesh.vertices).toEqual(plain.model.mesh.vertices);
  });

  it("a kid's own broken shape is still an error", () => {
    const t = { ...mixedBuild(), features: [sphere({ diameter: -5 })] };
    expect(buildTree(t, { skipBroken: true }).ok).toBe(false);
  });

  it('is said before printing, and the rest still prints', () => {
    const r = analyzeTree(brokenBuild(), BED, { skipBroken: true });
    if (!r.ok) throw new Error('no check');
    const issues = checkPrintable(r.analysis, presetById('bambu-p1s'));
    expect(issues[0]).toMatchObject({ kind: 'missing', featureId: TEEN_BLOCK });
    for (const f of ['stl', '3mf', 'step'] as const)
      expect(exportTree(brokenBuild(), BED, f, 'x', { skipBroken: true }).ok).toBe(true);
    expect(exportTree(brokenBuild(), BED, 'stl', 'x').ok).toBe(false);
  });

  it("a teen's own loose piece isn't blamed on a kid shape", () => {
    const far = box({ id: 'far', position: { x: -4 * IN, y: 0, z: 0 } });
    const r = analyzeTree({ ...teenBlock(), features: [far] }, BED);
    if (!r.ok) throw new Error('no check');
    expect(r.analysis.pieces.map((p) => p.featureId).sort()).toEqual(['', 'far']);
  });
});

describe('new shapes', () => {
  const block = {
    min: { x: 0, y: 0, z: 0 },
    max: { x: 3 * IN, y: 2 * IN, z: IN },
  };
  const clear = (t: FeatureTree, id: string) => {
    const b = featureBounds(t.features.find((f) => f.id === id)!);
    return (
      b.max.x <= block.min.x + 0.01 ||
      b.min.x >= block.max.x - 0.01 ||
      b.max.y <= block.min.y + 0.01 ||
      b.min.y >= block.max.y - 0.01
    );
  };
  it('land beside the locked block, copies too; without one nothing changes', () => {
    let t = teenBlock();
    for (let i = 0; i < 6; i++) {
      const r = addShape(t, 'box', 'in', block);
      expect(clear(r.tree, r.id)).toBe(true);
      const c = copyShape(r.tree, r.id, 'in', block)!;
      expect(clear(c.tree, c.id)).toBe(true);
      t = c.tree;
    }
    const kid: FeatureTree = { version: 1, features: [] };
    const p = addShape(kid, 'box', 'in', null).tree.features[0]!.position;
    expect(p).toEqual({ x: 0, y: 0, z: 0 });
  });
});

describe('the kid screen asks the engine to leave broken teen steps out', () => {
  it('in every job; the teen screen never does', () => {
    const run = (skipBroken?: boolean) => {
      const sent: ToWorker[] = [];
      const w: WorkerLike = {
        onmessage: null,
        onerror: null,
        onmessageerror: null,
        postMessage: (m: ToWorker) => void sent.push(m),
        terminate() {},
      };
      const client = new EngineClient({ createWorker: () => w, skipBroken });
      const reply = (data: FromWorker) => w.onmessage?.({ data } as MessageEvent<FromWorker>);
      reply({ type: 'ready', initMs: 1, heapBytes: 1 });
      client.build(mixedBuild());
      client.dispose();
      return sent.filter((m) => 'tree' in m);
    };
    expect(run(true)).toMatchObject([{ skipBroken: true }]);
    expect(run()[0]).not.toHaveProperty('skipBroken');
  });
});
