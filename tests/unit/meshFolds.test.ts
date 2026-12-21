// @vitest-environment node
// Milestone 9b: tiny roundings that meet in a corner used to leave folds in the print files (two
// triangles back to back on the same three points, so some sides belonged to four triangles).
import { beforeAll, expect, test } from 'vitest';
import { exportTree } from '../../src/engine/printCore';
import { signedVolume, weld } from '../../src/print/mesh';
import { startEngineForTests } from '../helpers/engineSetup';
import { facing, fillet, mid, shell } from '../helpers/edits';
import { edgeCheck, parse3mf, parseStl, readStoredZip } from '../helpers/printFiles';
import { blockWithHole } from '../helpers/teen';

beforeAll(startEngineForTests, 60_000);

test('a fold is taken out, the rest of the surface stays as it was', () => {
  // A pyramid, with a fold standing on one of its sides (its tip almost at a corner).
  const vertices = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 5, 5, 5]);
  const solid = [0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2];
  const plain = weld({ vertices, triangles: Uint32Array.from(solid) });
  const folded = weld({
    vertices,
    triangles: Uint32Array.from([...solid.slice(0, 6), 1, 4, 2, 4, 1, 2, ...solid.slice(6)]),
  });
  expect(Array.from(plain.triangles)).toEqual(solid);
  expect(Array.from(folded.triangles)).toEqual(solid);
  expect(signedVolume(folded)).toBeCloseTo(1 / 6, 6);
});

test('the same triangle twice the same way round is not a fold', () => {
  const vertices = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const triangles = Uint32Array.from([0, 1, 2, 1, 2, 0]);
  expect(weld({ vertices, triangles }).triangles).toHaveLength(6);
});

test('a hollow part with small roundings in tight corners: every side has two triangles', () => {
  const size = 2.4763171038607057;
  const [wall, far] = [2.4763, 27.5237];
  const picked = [
    [0, 0, 5],
    [20, 0, 10],
    [20, 30, 10],
    [0, 15, 10],
    [20, 30, 0],
    [0, 15, 0],
    [0, 15, wall],
    [0, wall, 5],
    [18.7618, far, wall],
    [18.7618, wall, 7.5237],
  ];
  const t = fillet(
    shell(blockWithHole(), facing([-1, 0, 0]), size),
    (e) => picked.some((p) => p.every((c, i) => Math.abs(c - mid(e)[i]!) < 1e-3)),
    1.1067739958902398,
  );
  const bed = { x: 256, y: 256, z: 256 };
  const stl = exportTree(t, bed, 'stl', 'part');
  const mf = exportTree(t, bed, '3mf', 'part');
  if (!stl.ok || !mf.ok) throw new Error('export failed');
  const xml = new TextDecoder().decode(readStoredZip(mf.bytes).get('3D/3dmodel.model')!);
  expect(edgeCheck(parseStl(stl.bytes).mesh, 1e-4)).toMatchObject({ open: 0, overused: 0 });
  expect(edgeCheck(parse3mf(xml).mesh, 1e-5)).toMatchObject({ open: 0, overused: 0 });
}, 60_000);
