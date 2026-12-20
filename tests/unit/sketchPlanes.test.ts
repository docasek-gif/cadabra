// Polish 1c: sketch planes. The words offered when a sketch is started, the tree's plane tag,
// the axes of every plane (nothing mirrored, "up" is up), and finding a face sketch's face.
import { describe, expect, test } from 'vitest';
import { facesOnPlane } from '../../src/model/meshFaces';
import {
  BASE_PLANES,
  cross,
  dot,
  planeOnFace,
  planeY,
  toPlane,
  toWorld,
} from '../../src/model/sketchGeom';
import { CURVED_FACE_NOTE, PLANE_CHOICES, planeTag } from '../../src/model/sketchPlanes';
import type { SketchPlane, V3 } from '../../src/model/teenTypes';

const close3 = (a: V3, b: V3) => a.forEach((c, i) => expect(c).toBeCloseTo(b[i]!, 9));

describe('plane choices and words', () => {
  test('Top, Front and Right, in that order, each with a plain hint', () => {
    expect(PLANE_CHOICES.map((c) => c.plane)).toEqual(['top', 'front', 'right']);
    expect(PLANE_CHOICES.map((c) => c.title)).toEqual(['Top', 'Front', 'Right']);
    for (const c of PLANE_CHOICES) expect(c.hint.length).toBeGreaterThan(5);
  });

  test('the tree tag names the plane or the face', () => {
    expect(planeTag({ base: 'top' })).toBe('Top');
    expect(planeTag({ base: 'front' })).toBe('Front');
    expect(planeTag({ base: 'right' })).toBe('Right');
    expect(planeTag({ face: 'top' })).toBe('top face');
    expect(planeTag({ face: 'left' })).toBe('left face');
    expect(planeTag({ face: 'slanted' })).toBe('slanted face');
  });

  test('a curved face says so and says what to do instead', () => {
    expect(CURVED_FACE_NOTE).toMatch(/curved/);
    expect(CURVED_FACE_NOTE).toMatch(/Tap a flat face/);
    expect(CURVED_FACE_NOTE).toMatch(/Top, Front or Right/);
  });
});

/** A plane seen from in front (from its normal) is not mirrored when x × up = normal. */
function expectNotMirrored(pl: SketchPlane) {
  close3(cross(pl.x, planeY(pl)), pl.n);
  expect(dot(pl.x, pl.n)).toBeCloseTo(0, 12);
}

describe('axes of the base planes', () => {
  test('Top: x = +X, up = +Y, seen from above', () => {
    const pl = BASE_PLANES.top;
    expectNotMirrored(pl);
    close3(toWorld(pl, [10, 0]), [10, 0, 0]);
    close3(toWorld(pl, [0, 10]), [0, 10, 0]);
  });

  test('Front: x = +X, up = +Z, seen from the front (−Y)', () => {
    const pl = BASE_PLANES.front;
    expectNotMirrored(pl);
    close3(pl.n, [0, -1, 0]);
    close3(toWorld(pl, [10, 0]), [10, 0, 0]);
    close3(toWorld(pl, [0, 10]), [0, 0, 10]);
  });

  test('Right: x = +Y, up = +Z, seen from the right (+X), not mirrored', () => {
    const pl = BASE_PLANES.right;
    expectNotMirrored(pl);
    close3(pl.n, [1, 0, 0]);
    close3(toWorld(pl, [10, 0]), [0, 10, 0]);
    close3(toWorld(pl, [0, 10]), [0, 0, 10]);
  });

  test('toPlane undoes toWorld on every plane', () => {
    for (const pl of Object.values(BASE_PLANES)) {
      const p = toPlane(pl, toWorld(pl, [12.5, -3]));
      expect(p[0]).toBeCloseTo(12.5, 9);
      expect(p[1]).toBeCloseTo(-3, 9);
    }
  });
});

describe('axes of face planes', () => {
  const faces: [string, V3, V3][] = [
    ['top', [5, 5, 10], [0, 0, 1]],
    ['bottom', [5, 5, 0], [0, 0, -1]],
    ['front', [5, -7, 3], [0, -1, 0]],
    ['back', [5, 30, 3], [0, 1, 0]],
    ['right', [40, 5, 3], [1, 0, 0]],
    ['left', [-2, 5, 3], [-1, 0, 0]],
  ];
  test.each(faces)(
    '%s face: not mirrored, on the face, origin under the world origin',
    (_, p, n) => {
      const pl = planeOnFace(p, n)!;
      expect(pl).not.toBeNull();
      expectNotMirrored(pl);
      close3(pl.n, n);
      // The plane passes through the tapped point.
      expect(dot(n, p) - dot(n, pl.o)).toBeCloseTo(0, 9);
    },
  );

  test('upright faces: up in the sketch is up in the world', () => {
    for (const [, p, n] of faces.filter(([, , n]) => n[2] === 0)) {
      close3(planeY(planeOnFace(p, n)!), [0, 0, 1]);
    }
  });

  test('a front face has the same axes as the Front plane', () => {
    const pl = planeOnFace([5, -7, 3], [0, -1, 0])!;
    close3(pl.x, BASE_PLANES.front.x);
    close3(planeY(pl), planeY(BASE_PLANES.front));
  });

  test('a right face has the same axes as the Right plane', () => {
    const pl = planeOnFace([40, 5, 3], [1, 0, 0])!;
    close3(pl.x, BASE_PLANES.right.x);
    close3(planeY(pl), planeY(BASE_PLANES.right));
  });
});

describe('facesOnPlane', () => {
  // A unit square on top (z = 2, facing up) and a square on the front (y = 0, facing −Y),
  // each its own kernel face of two triangles.
  const vertices = new Float32Array([
    // top
    0, 0, 2, 1, 0, 2, 1, 1, 2, 0, 1, 2,
    // front
    0, 0, 0, 1, 0, 0, 1, 0, 2, 0, 0, 2,
  ]);
  const normals = new Float32Array([
    0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0,
  ]);
  const triangles = new Uint32Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  const mesh = { vertices, normals, triangles, faces: new Uint32Array([0, 6, 6, 6]) };

  test('finds the face on the plane, facing the same way', () => {
    expect(facesOnPlane(mesh, { o: [0, 0, 2], n: [0, 0, 1] })).toEqual([0, 1, 2, 0, 2, 3]);
    expect(facesOnPlane(mesh, { o: [0, 0, 0], n: [0, -1, 0] })).toEqual([4, 5, 6, 4, 6, 7]);
    // Any point of the plane will do as its origin.
    expect(facesOnPlane(mesh, { o: [-50, 20, 2], n: [0, 0, 1] })).toHaveLength(6);
  });

  test('nothing for a plane that no face lies on, or a face pointing the other way', () => {
    expect(facesOnPlane(mesh, { o: [0, 0, 3], n: [0, 0, 1] })).toEqual([]);
    expect(facesOnPlane(mesh, { o: [0, 0, 2], n: [0, 0, -1] })).toEqual([]);
    expect(facesOnPlane({ ...mesh, faces: undefined }, { o: [0, 0, 2], n: [0, 0, 1] })).toEqual([]);
    expect(facesOnPlane(mesh, { o: [0, 0, 2], n: [0, 0, 0] })).toEqual([]);
  });

  test('too many triangles: nothing (kept cheap to draw)', () => {
    expect(facesOnPlane(mesh, { o: [0, 0, 2], n: [0, 0, 1] }, 1)).toEqual([]);
  });
});
