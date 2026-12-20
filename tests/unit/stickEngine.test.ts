// @vitest-environment node
// "Stick to a face" (Polish 1d) with the real kernel: a stuck shape always joins the shape it
// was stuck to (one piece, no "floating" or "separate pieces" warning), the print files are
// closed and flat on the plate, and a hole stuck to a tube's side cuts into its wall.
import { beforeAll, describe, expect, it } from 'vitest';
import { buildTree } from '../../src/engine/core';
import { analyzeTree, exportTree } from '../../src/engine/printCore';
import {
  box,
  cone,
  cylinder,
  sphere,
  text,
  type Feature,
  type FeatureTree,
  type Vec3,
} from '../../src/model/featureTree';
import { shapeFrame } from '../../src/model/geometry';
import { mulVec, withRot } from '../../src/model/rotation';
import { pencilCup } from '../../src/model/samples';
import { stickShape, type StickHit } from '../../src/model/stick';
import { presetById } from '../../src/print/presets';
import { checkPrintable } from '../../src/print/rules';
import { THREE_MF_MODEL_PATH } from '../../src/print/formats';
import { startEngineForTests } from '../helpers/engineSetup';
import { bounds, edgeCheck, parse3mf, parseStl, readStoredZip } from '../helpers/printFiles';

beforeAll(startEngineForTests, 60_000);

const IN = 25.4;
const BED = { x: 256, y: 256, z: 256 };
const P1S = presetById('bambu-p1s');
const tree = (...features: Feature[]): FeatureTree => ({ version: 1, features });

function hitOn(f: Feature, local: Vec3, normal: Vec3): StickHit {
  const fr = shapeFrame(f);
  const p = mulVec(fr.m, local);
  const n = mulVec(fr.m, normal);
  const l = Math.hypot(n.x, n.y, n.z);
  return {
    point: { x: p.x + fr.t.x, y: p.y + fr.t.y, z: p.z + fr.t.z },
    normal: { x: n.x / l, y: n.y / l, z: n.z / l },
  };
}

/** A tap on a tube's (or cone's) round side, `deg` around, at height z. */
function sideHit(f: Feature & { kind: 'cylinder' | 'cone' }, deg: number, z: number): StickHit {
  const a = (deg * Math.PI) / 180;
  const rb = f.kind === 'cone' ? f.bottomDiameter / 2 : f.diameter / 2;
  const rt = f.kind === 'cone' ? f.topDiameter / 2 : f.diameter / 2;
  const r = rb + ((rt - rb) * z) / f.height;
  return hitOn(
    f,
    { x: r * Math.cos(a), y: r * Math.sin(a), z },
    { x: f.height * Math.cos(a), y: f.height * Math.sin(a), z: rb - rt },
  );
}

function stuck(t: FeatureTree, moving: string, target: string, hit: StickHit): FeatureTree {
  const r = stickShape(
    t,
    moving,
    hit,
    t.features.find((f) => f.id === target)!,
    'in',
  );
  if (!r.ok) throw new Error(`stick failed: ${r.problem}`);
  return r.tree;
}

/** Builds, is one piece, and the print check has nothing to say about pieces. */
function expectOnePiece(t: FeatureTree, label: string) {
  const b = buildTree(t);
  expect(b.ok, label).toBe(true);
  const a = analyzeTree(t, P1S.volume);
  if (!a.ok) throw new Error(`${label}: check failed`);
  const kinds = checkPrintable(a.analysis, P1S).map((i) => i.kind);
  expect(kinds, label).not.toContain('floating');
  expect(kinds, label).not.toContain('pieces');
  // Letters may be their own pieces only when they touch the plate; here everything is joined.
  expect(a.analysis.pieces.length, label).toBe(1);
}

/** STL and 3MF are closed and lie flat on the plate (lowest point z = 0). */
function expectGoodFiles(t: FeatureTree, label: string) {
  for (const format of ['stl', '3mf'] as const) {
    const r = exportTree(t, BED, format, 'Stuck');
    if (!r.ok) throw new Error(`${label}: export failed`);
    const mesh =
      format === 'stl'
        ? parseStl(r.bytes).mesh
        : parse3mf(new TextDecoder().decode(readStoredZip(r.bytes).get(THREE_MF_MODEL_PATH)!)).mesh;
    const e = edgeCheck(mesh, 1e-4);
    expect(e.open, `${label} ${format}: open edges`).toBe(0);
    expect(bounds(mesh).min[2], `${label} ${format}: on the plate`).toBeCloseTo(0, 4);
  }
}

const cube = () => box({ id: 'cube', color: 'orange', position: { x: 120, y: 0, z: 0 } });

describe('stuck shapes join what they were stuck to', () => {
  it('a box on the side of a tube, all the way round', () => {
    const tube = cylinder({ id: 'tube', diameter: 1.5 * IN, height: 3 * IN });
    for (const deg of [0, 15, 40, 90, 135, 200, 270, 333]) {
      const t = stuck(tree(tube, cube()), 'cube', 'tube', sideHit(tube, deg, 1.6 * IN));
      expectOnePiece(t, `box at ${deg}°`);
    }
    const t = stuck(tree(tube, cube()), 'cube', 'tube', sideHit(tube, 40, 1.6 * IN));
    expectGoodFiles(t, 'box on a tube');
  }, 120_000);

  it('a box flush on a box (top and side) and on every side of a turned box', () => {
    const base = box({ id: 'base', size: { x: 2 * IN, y: 2 * IN, z: 2 * IN } });
    const top = stuck(
      tree(base, cube()),
      'cube',
      'base',
      hitOn(base, { x: 0, y: 0, z: 2 * IN }, { x: 0, y: 0, z: 1 }),
    );
    expectOnePiece(top, 'box on a box top');
    const side = stuck(
      tree(base, cube()),
      'cube',
      'base',
      hitOn(base, { x: IN, y: 0, z: IN }, { x: 1, y: 0, z: 0 }),
    );
    expectOnePiece(side, 'box on a box side');
    expectGoodFiles(side, 'box on a box side');
    const turned = withRot(base, { x: 30, y: 0, z: 15 });
    for (const [p, n] of [
      [
        { x: IN, y: 0, z: IN },
        { x: 1, y: 0, z: 0 },
      ],
      [
        { x: 0, y: -IN, z: IN },
        { x: 0, y: -1, z: 0 },
      ],
      [
        { x: 0, y: 0, z: 2 * IN },
        { x: 0, y: 0, z: 1 },
      ],
    ] as [Vec3, Vec3][]) {
      const t = stuck(tree(turned, cube()), 'cube', 'base', hitOn(turned, p, n));
      expectOnePiece(t, `box on a turned box ${JSON.stringify(n)}`);
    }
  }, 120_000);

  it('a box on a cone side and on a ball', () => {
    const c = cone({ id: 'c', bottomDiameter: 2 * IN, topDiameter: IN / 2, height: 2 * IN });
    for (const deg of [0, 50, 200]) {
      expectOnePiece(stuck(tree(c, cube()), 'cube', 'c', sideHit(c, deg, 20)), `cone ${deg}°`);
    }
    const ball = sphere({ id: 'ball', diameter: 2 * IN });
    const n = { x: 0.6, y: -0.6, z: 0.53 };
    const l = Math.hypot(n.x, n.y, n.z);
    const u = { x: n.x / l, y: n.y / l, z: n.z / l };
    const t = stuck(
      tree(ball, cube()),
      'cube',
      'ball',
      hitOn(ball, { x: u.x * IN, y: u.y * IN, z: IN + u.z * IN }, u),
    );
    expectOnePiece(t, 'box on a ball');
  }, 120_000);

  it('a letter and a word on the side of a tube', () => {
    const tube = cylinder({ id: 'tube', diameter: IN, height: 2 * IN });
    const letter = text({ id: 'w', text: 'A', position: { x: 120, y: 0, z: 0 } });
    const t1 = stuck(tree(tube, letter), 'w', 'tube', sideHit(tube, -90, IN));
    expectOnePiece(t1, 'A on a 1 in tube');
    expectGoodFiles(t1, 'A on a 1 in tube');

    const big = cylinder({ id: 'tube', diameter: 3 * IN, height: 4 * IN });
    for (const word of ['Hi', 'PENS', 'Mia', 'Go!']) {
      const w = text({ id: 'w', text: word, position: { x: 160, y: 0, z: 0 } });
      const t = stuck(tree(big, w), 'w', 'tube', sideHit(big, -90, 2 * IN));
      expectOnePiece(t, `${word} on a 3 in tube`);
    }
    const hi = text({ id: 'w', text: 'Hi', position: { x: 160, y: 0, z: 0 } });
    const t2 = stuck(tree(big, hi), 'w', 'tube', sideHit(big, -90, 2 * IN));
    expectGoodFiles(t2, 'Hi on a 3 in tube');
  }, 120_000);
});

describe('a hole stuck to a tube cuts into it', () => {
  it('a solid tube: less material', () => {
    const tube = cylinder({ id: 'tube', diameter: 2 * IN, height: 2 * IN });
    const hole = cylinder({
      id: 'h',
      mode: 'hole',
      diameter: IN / 2,
      height: IN / 2,
      position: { x: 120, y: 0, z: 0 },
    });
    const before = buildTree(tree(tube, hole));
    const t = stuck(tree(tube, hole), 'h', 'tube', sideHit(tube, 30, IN));
    const after = buildTree(t);
    if (!before.ok || !after.ok) throw new Error('build');
    // About a ½ in round hole, nearly ½ in deep.
    const cut = before.model.volume - after.model.volume;
    expect(cut).toBeGreaterThan(Math.PI * (IN / 4) ** 2 * (IN / 2 - 2));
    expectGoodFiles(t, 'hole in a tube');
  }, 60_000);

  it("the pencil cup's wall: a hole right through it", () => {
    const cup = pencilCup();
    const cupTube = cup.features[0]!;
    const hole = cylinder({
      id: 'h',
      mode: 'hole',
      diameter: IN / 2,
      height: IN / 2,
      position: { x: 150, y: 0, z: 0 },
    });
    const t0: FeatureTree = { ...cup, features: [...cup.features, hole] };
    const before = buildTree(t0);
    const t = stuck(
      t0,
      'h',
      cupTube.id,
      sideHit(cupTube as Feature & { kind: 'cylinder' }, -60, 2 * IN),
    );
    const after = buildTree(t);
    if (!before.ok || !after.ok) throw new Error('build');
    // Right through the ¼ in wall: about a ½ in round plug of wall is gone (the wall is
    // curved, so a little less than a flat ¼ in plug).
    const plug = Math.PI * (IN / 4) ** 2 * (IN / 4);
    const cut = before.model.volume - after.model.volume;
    expect(cut).toBeGreaterThan(0.9 * plug);
    expect(cut).toBeLessThan(1.1 * plug);
    const a = analyzeTree(t, P1S.volume);
    if (!a.ok) throw new Error('check');
    expect(checkPrintable(a.analysis, P1S)).toEqual([]);
    expectGoodFiles(t, 'pencil cup with a side hole');
  }, 60_000);
});

describe('many random sticks: whenever a stick is made, it joins (never a gap)', () => {
  it('random targets (turned too), random spots, every kind of shape', () => {
    let seed = 12345;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!;
    const turn = () =>
      rnd() < 0.5
        ? undefined
        : { x: 15 * Math.floor(rnd() * 24 - 11), y: 0, z: 15 * Math.floor(rnd() * 24 - 11) };
    let made = 0;
    let refused = 0;
    for (let i = 0; i < 40; i++) {
      const rot = turn();
      const kind = pick(['box', 'cylinder', 'cone', 'sphere'] as const);
      let target: Feature;
      let local: Vec3;
      let normal: Vec3;
      const a = rnd() * Math.PI * 2;
      if (kind === 'box') {
        const s = { x: 30 + rnd() * 40, y: 30 + rnd() * 40, z: 20 + rnd() * 40 };
        target = box({ id: 't', size: s, ...(rot ? { rot } : {}) });
        const face = Math.floor(rnd() * 5);
        const u = rnd() - 0.5;
        const v = rnd();
        [local, normal] = [
          [
            { x: s.x / 2, y: u * s.y, z: v * s.z },
            { x: 1, y: 0, z: 0 },
          ],
          [
            { x: -s.x / 2, y: u * s.y, z: v * s.z },
            { x: -1, y: 0, z: 0 },
          ],
          [
            { x: u * s.x, y: s.y / 2, z: v * s.z },
            { x: 0, y: 1, z: 0 },
          ],
          [
            { x: u * s.x, y: -s.y / 2, z: v * s.z },
            { x: 0, y: -1, z: 0 },
          ],
          [
            { x: u * s.x, y: (v - 0.5) * s.y, z: s.z },
            { x: 0, y: 0, z: 1 },
          ],
        ][face] as [Vec3, Vec3];
      } else if (kind === 'sphere') {
        const r = 20 + rnd() * 25;
        target = sphere({ id: 't', diameter: 2 * r, ...(rot ? { rot } : {}) });
        const el = (rnd() - 0.3) * 1.2;
        normal = { x: Math.cos(a) * Math.cos(el), y: Math.sin(a) * Math.cos(el), z: Math.sin(el) };
        local = { x: normal.x * r, y: normal.y * r, z: r + normal.z * r };
      } else {
        const h = 30 + rnd() * 50;
        const rb = 15 + rnd() * 25;
        const rt = kind === 'cone' ? rb * rnd() * 0.8 : rb;
        target =
          kind === 'cone'
            ? cone({
                id: 't',
                bottomDiameter: 2 * rb,
                topDiameter: 2 * rt,
                height: h,
                ...(rot ? { rot } : {}),
              })
            : cylinder({ id: 't', diameter: 2 * rb, height: h, ...(rot ? { rot } : {}) });
        const z = (0.2 + rnd() * 0.6) * h;
        const r = rb + ((rt - rb) * z) / h;
        local = { x: r * Math.cos(a), y: r * Math.sin(a), z };
        normal = { x: h * Math.cos(a), y: h * Math.sin(a), z: rb - rt };
      }
      const moving = pick<Feature>([
        box({
          id: 'm',
          size: { x: 10 + rnd() * 20, y: 10 + rnd() * 20, z: 10 + rnd() * 20 },
          position: { x: 200, y: 0, z: 0 },
        }),
        cylinder({
          id: 'm',
          diameter: 10 + rnd() * 20,
          height: 10 + rnd() * 20,
          position: { x: 200, y: 0, z: 0 },
        }),
        cone({
          id: 'm',
          bottomDiameter: 15 + rnd() * 15,
          topDiameter: 0,
          height: 20,
          position: { x: 200, y: 0, z: 0 },
        }),
        sphere({ id: 'm', diameter: 10 + rnd() * 20, position: { x: 200, y: 0, z: 0 } }),
        text({
          id: 'm',
          text: pick(['A', 'Hi', 'Ok', 'Zoe']),
          size: 12.7,
          thickness: 6.35,
          position: { x: 200, y: 0, z: 0 },
        }),
      ]);
      const t = tree(target, moving);
      const r = stickShape(t, 'm', hitOn(target, local, normal), target, 'in');
      if (!r.ok) {
        expect(r.problem).toBe('no-fit');
        refused++;
        continue;
      }
      made++;
      const label = `#${i} ${moving.kind} on ${kind} ${JSON.stringify(rot ?? {})}`;
      const a2 = analyzeTree(r.tree, P1S.volume);
      if (!a2.ok) throw new Error(`${label}: check failed`);
      const kinds = checkPrintable(a2.analysis, P1S).map((x) => x.kind);
      expect(kinds, label).not.toContain('floating');
      expect(kinds, label).not.toContain('pieces');
    }
    // Nearly all of them can be made (a word on a small ball may not fit).
    expect(made).toBeGreaterThan(30);
    expect(made + refused).toBe(40);
  }, 300_000);
});
