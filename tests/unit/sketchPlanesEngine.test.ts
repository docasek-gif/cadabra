// @vitest-environment node
// Polish 1c with the real CAD kernel: a face sketch's face is found again in the built part,
// and turning the part for printing ("Turn part", Polish 1b) never moves where a face sketch
// lands: the sketch is built in the part's own frame and the whole part is turned afterwards.
import { beforeAll, describe, expect, test } from 'vitest';
import { buildTree } from '../../src/engine/core';
import type { FeatureTree } from '../../src/model/featureTree';
import { facesOnPlane, flatFaceAt } from '../../src/model/meshFaces';
import { withoutTurn } from '../../src/model/rotation';
import { planeOnFace } from '../../src/model/sketchGeom';
import type { SketchPlane } from '../../src/model/teenTypes';
import { startEngineForTests } from '../helpers/engineSetup';
import { circleSketch, cut, extrude, rectSketch, teenTree } from '../helpers/teen';

beforeAll(startEngineForTests, 60_000);

const TOP10: SketchPlane = { o: [0, 0, 10], n: [0, 0, 1], x: [1, 0, 0] };
const PI = Math.PI;

function built(t: FeatureTree) {
  const r = buildTree(t);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.model;
}

/** A 40 × 30 × 10 block with a Ø10, 5 mm deep pocket from the top face at (10, 15). */
function blockWithPocket(): FeatureTree {
  return teenTree(
    rectSketch('s1', 40, 30),
    extrude('x1', 's1', 10),
    circleSketch('s2', 10, 15, 5, TOP10, { face: 'top' }),
    cut('c1', 's2', { through: false, depth: 5 }),
  );
}

type Mesh = ReturnType<typeof built>['mesh'];

/** Is a point inside the closed mesh? (Counts crossings of a slanted ray.) */
function inside(m: Mesh, p: [number, number, number]): boolean {
  const d = [0.5773, 0.3118, 0.7547];
  const v = m.vertices;
  const t = m.triangles;
  let hits = 0;
  for (let i = 0; i < t.length; i += 3) {
    const a = [v[t[i]! * 3]!, v[t[i]! * 3 + 1]!, v[t[i]! * 3 + 2]!];
    const b = [v[t[i + 1]! * 3]!, v[t[i + 1]! * 3 + 1]!, v[t[i + 1]! * 3 + 2]!];
    const c = [v[t[i + 2]! * 3]!, v[t[i + 2]! * 3 + 1]!, v[t[i + 2]! * 3 + 2]!];
    const e1 = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
    const e2 = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const pv = [
      d[1]! * e2[2]! - d[2]! * e2[1]!,
      d[2]! * e2[0]! - d[0]! * e2[2]!,
      d[0]! * e2[1]! - d[1]! * e2[0]!,
    ];
    const det = e1[0]! * pv[0]! + e1[1]! * pv[1]! + e1[2]! * pv[2]!;
    if (Math.abs(det) < 1e-12) continue;
    const tv = [p[0] - a[0]!, p[1] - a[1]!, p[2] - a[2]!];
    const u = (tv[0]! * pv[0]! + tv[1]! * pv[1]! + tv[2]! * pv[2]!) / det;
    if (u < 0 || u > 1) continue;
    const q = [
      tv[1]! * e1[2]! - tv[2]! * e1[1]!,
      tv[2]! * e1[0]! - tv[0]! * e1[2]!,
      tv[0]! * e1[1]! - tv[1]! * e1[0]!,
    ];
    const w = (d[0]! * q[0]! + d[1]! * q[1]! + d[2]! * q[2]!) / det;
    if (w < 0 || u + w > 1) continue;
    const s = (e2[0]! * q[0]! + e2[1]! * q[1]! + e2[2]! * q[2]!) / det;
    if (s > 1e-9) hits++;
  }
  return hits % 2 === 1;
}

describe('a face sketch finds its face in the built part', () => {
  test('the top face, the pocket floor, and nothing where there is no face', () => {
    const m = built(blockWithPocket()).mesh;
    expect(facesOnPlane(m, TOP10).length).toBeGreaterThan(0);
    expect(facesOnPlane(m, { o: [0, 0, 5], n: [0, 0, 1] }).length).toBeGreaterThan(0);
    expect(facesOnPlane(m, { o: [0, 0, 7], n: [0, 0, 1] })).toEqual([]);
    // The bottom faces down, so a plane at z = 0 facing up finds nothing.
    expect(facesOnPlane(m, { o: [0, 0, 0], n: [0, 0, 1] })).toEqual([]);
    expect(facesOnPlane(m, { o: [0, 0, 0], n: [0, 0, -1] }).length).toBeGreaterThan(0);
  });

  test('the curved side of the pocket is not a flat face', () => {
    const m = built(blockWithPocket()).mesh;
    let curved = 0;
    const f = m.faces!;
    for (let i = 0; i < f.length; i += 2) if (!flatFaceAt(m, f[i]! / 3)) curved++;
    expect(curved).toBeGreaterThan(0);
  });

  test('the point check works on the plain part', () => {
    const m = built(blockWithPocket()).mesh;
    expect(inside(m, [10, 15, 8])).toBe(false); // in the pocket
    expect(inside(m, [10, 15, 3])).toBe(true); // under it
    expect(inside(m, [30, 15, 8])).toBe(true);
    expect(inside(m, [50, 15, 5])).toBe(false);
  });
});

describe('Turn part does not move face sketches', () => {
  const plain = blockWithPocket();
  const turned: FeatureTree = { ...plain, turn: { x: 90, y: 0, z: 0 } };

  test('the turned part is the plain part turned: same volume, the pocket turned with it', () => {
    const a = built(plain);
    const b = built(turned);
    expect(b.volume).toBeCloseTo(a.volume, 3);
    expect(a.volume).toBeCloseTo(40 * 30 * 10 - PI * 25 * 5, 0);
    const size = (x: typeof a) => x.bounds!.max.map((v, i) => v - x.bounds!.min[i]!);
    expect(size(a).map((v) => Math.round(v * 1000) / 1000)).toEqual([40, 30, 10]);
    expect(size(b).map((v) => Math.round(v * 1000) / 1000)).toEqual([40, 10, 30]);
    expect(b.bounds!.min[2]).toBeCloseTo(0, 6);
    // Tipped forward about the box's middle (20, 15, 5) and set back on the floor: the pocket
    // (10, 15, 8) is now at (10, 12, 15) and opens to the front; the material under it at
    // (10, 15, 3) is now at (10, 17, 15).
    expect(inside(b.mesh, [10, 12, 15])).toBe(false);
    expect(inside(b.mesh, [10, 17, 15])).toBe(true);
    expect(inside(b.mesh, [30, 12, 15])).toBe(true);
  });

  test('the sketch is drawn and built in the part’s own frame', () => {
    // The Features tab shows the part without the turn, so a tapped face gives the same plane
    // before and after turning, and that face is found in what is shown.
    const shown = built(withoutTurn(turned));
    const a = built(plain);
    expect(shown.volume).toBeCloseTo(a.volume, 6);
    expect(shown.bounds).toEqual(a.bounds);
    expect(facesOnPlane(shown.mesh, TOP10).length).toBeGreaterThan(0);
    expect(planeOnFace([20, 15, 10], [0, 0, 1])).toEqual(TOP10);
    // The stored plane is untouched by turning.
    expect(turned.teen![2]).toEqual(plain.teen![2]);
  });

  test('a face sketch added after turning lands where it would without the turn', () => {
    const more = (t: FeatureTree): FeatureTree =>
      teenTree(
        ...t.teen!,
        circleSketch('s3', 30, 15, 4, TOP10, { face: 'top' }, 'Sketch 3'),
        cut('c2', 's3', { name: 'Cut 2' }),
      );
    const a = built(more(plain));
    const b = built({ ...more(plain), turn: turned.turn });
    expect(b.volume).toBeCloseTo(a.volume, 3);
    expect(a.volume).toBeCloseTo(40 * 30 * 10 - PI * 25 * 5 - PI * 16 * 10, 0);
    expect(inside(a.mesh, [30, 15, 5])).toBe(false);
    expect(inside(a.mesh, [30, 22, 5])).toBe(true);
    // Turned: (30, 15, 5) → (30, 15, 15) and (30, 22, 5) → (30, 15, 22).
    expect(inside(b.mesh, [30, 15, 15])).toBe(false);
    expect(inside(b.mesh, [30, 15, 22])).toBe(true);
  });
});
