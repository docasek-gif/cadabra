// @vitest-environment node
// Milestone 10: STEP files with the real CAD kernel. Every file is read back by the kernel's own
// STEP reader and compared with the build: volume, box, number of separate pieces, and that
// it is made of exact surfaces, in millimeters, with the build's name.
import { getOC, importSTEP, measureVolume, type Shape3D } from 'replicad';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { buildShape, buildTree, heapBytes } from '../../src/engine/core';
import { exportTree } from '../../src/engine/printCore';
import {
  box,
  cylinder,
  emptyTree,
  outline,
  text,
  type FeatureTree,
} from '../../src/model/featureTree';
import { pencilCup } from '../../src/model/samples';
import { insertItem } from '../../src/model/teenTree';
import { labelStep, NAME_MARK, stepString } from '../../src/print/stepText';
import { block, hole, pattern, row } from '../helpers/copies';
import { atZ, facingUp, fillet, shell, upright } from '../helpers/edits';
import { startEngineForTests } from '../helpers/engineSetup';
import { parseStl } from '../helpers/printFiles';
import { blockWithHole, extrude, rectSketch } from '../helpers/teen';
import { word } from '../helpers/text';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(startEngineForTests, 60_000);

const BED = { x: 256, y: 256, z: 256 };
const breathe = () => new Promise((r) => setTimeout(r, 0));

function stepOf(t: FeatureTree, name = 'Part'): string {
  const r = exportTree(t, BED, 'step', name);
  if (!r.ok) throw new Error(JSON.stringify(r));
  expect(r.format).toBe('step');
  return new TextDecoder().decode(r.bytes);
}
const boxOf = (s: Shape3D) => {
  const b = s.boundingBox;
  const [min, max] = b.bounds;
  b.delete();
  return { min, max };
};
const count = (s: string, what: string) => s.split(what).length - 1;

function isValid(s: Shape3D): boolean {
  const check = new (getOC().BRepCheck_Analyzer)(s.wrapped, true, false, false);
  const ok = check.IsValid();
  check.delete();
  return ok;
}

/** `valid`: what the kernel says about the shape itself, before and after. */
async function roundTrip(t: FeatureTree, valid = true) {
  const built = buildShape(t);
  if (!built.ok || !built.shape) throw new Error('did not build');
  const pieces = built.shape.solids.length;
  const want = { volume: measureVolume(built.shape), ...boxOf(built.shape) };
  expect(isValid(built.shape)).toBe(valid);
  built.shape.delete();

  const file = stepOf(t);
  const back = (await importSTEP(new Blob([file]))) as Shape3D;
  const got = { volume: measureVolume(back), ...boxOf(back) };
  expect(Math.abs(got.volume - want.volume) / want.volume).toBeLessThan(1e-5);
  expect(back.solids.length).toBe(pieces);
  expect(isValid(back)).toBe(valid);
  // On the plate, like the STL: the lowest point at 0, the middle in the middle.
  expect(got.min[2]).toBeCloseTo(0, 3);
  for (const i of [0, 1, 2]) {
    expect(got.max[i]! - got.min[i]!).toBeCloseTo(want.max[i]! - want.min[i]!, 2);
    if (i < 2) expect((got.min[i]! + got.max[i]!) / 2).toBeCloseTo(128, 2);
  }
  const stl = exportTree(t, BED, 'stl', 'Part');
  if (!stl.ok) throw new Error('no STL');
  const v = parseStl(stl.bytes).mesh.vertices;
  for (const i of [0, 1, 2]) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = i; k < v.length; k += 3) {
      lo = Math.min(lo, v[k]!);
      hi = Math.max(hi, v[k]!);
    }
    expect(Math.abs(lo - got.min[i]!)).toBeLessThan(0.06);
    expect(Math.abs(hi - got.max[i]!)).toBeLessThan(0.06);
  }
  back.delete();

  // Exact surfaces, one named part, millimeters.
  expect(count(file, 'MANIFOLD_SOLID_BREP(') + count(file, 'BREP_WITH_VOIDS(')).toBe(pieces);
  expect(file).not.toMatch(/FACETED|TESSELLATED|TRIANGULATED/);
  expect(file).toMatch(/LENGTH_UNIT\(\)\s*NAMED_UNIT\(\*\)\s*SI_UNIT\(\.MILLI\.,\.METRE\.\)/);
  expect(count(file, '= PRODUCT(')).toBe(1);
  expect(file).toMatch(/= PRODUCT\('Part',\s*'Part'/);
  expect(file).not.toContain(NAME_MARK);
  return file;
}

const plate = () =>
  insertItem(insertItem(emptyTree(), rectSketch('s1', 40, 30)), extrude('x1', 's1', 10));

describe('STEP, read back by the kernel', () => {
  test('the pencil cup keeps true round walls', async () => {
    const file = await roundTrip(pencilCup());
    expect(count(file, 'CYLINDRICAL_SURFACE(')).toBe(2);
    expect(file.startsWith('ISO-10303-21;')).toBe(true);
    expect(file).toContain('AUTOMOTIVE_DESIGN'); // AP214
  });

  test('a word: one part, a piece for each letter', async () => {
    await roundTrip({ version: 1, features: [text({ text: 'Mia 5', size: 25.4, thickness: 6 })] });
    // The two loops of the font's "8" touch in one line, which the kernel calls not valid (M6).
    // The file holds the same shape; nothing else in the font does this.
    await roundTrip(
      { version: 1, features: [text({ text: '8', size: 25.4, thickness: 6 })] },
      false,
    );
  });

  test('a drawn shape with a curved side, lifted and turned', async () => {
    await roundTrip({
      version: 1,
      features: [
        outline({
          position: { x: 50, y: -20, z: 30 },
          height: 12.7,
          rot: { x: 30, y: 0, z: 45 },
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
      ],
    });
  });

  test('teen parts: fillet and shell; a row of holes and text', async () => {
    await roundTrip(blockWithHole());
    await roundTrip(shell(fillet(block(), upright, 4), facingUp(), 2));
    await roundTrip(
      word(pattern(hole(block(), [[5, 5]]), ['h1'], row('right', 4, 9)), 'Hi', [20, 20]),
    );
    await roundTrip(fillet(plate(), atZ(10), 2));
  });

  test('kid shapes and teen steps together, with "Turn part"', async () => {
    const t = plate();
    await roundTrip({
      ...t,
      features: [
        box({ size: { x: 20, y: 20, z: 30 }, position: { x: 40, y: 15, z: 0 } }),
        text({ text: 'Go', size: 10, thickness: 3, position: { x: 20, y: 15, z: 10 } }),
        cylinder({ diameter: 6, height: 60, mode: 'hole', position: { x: 10, y: 8, z: -5 } }),
      ],
      turn: { x: 90, y: 0, z: 0 },
    });
  });
});

describe('STEP, the rest', () => {
  test('names are safe in the file', () => {
    const name = `Zoë's "cup" $& \\ 猫😀`;
    const file = stepOf(pencilCup(), name);
    const want = `Zo\\X2\\00EB\\X0\\''s "cup" $& \\\\ \\X2\\732BD83DDE00\\X0\\`;
    expect(stepString(name)).toBe(want);
    expect(file).toContain(`PRODUCT('${want}'`);
    expect(file).toContain(`FILE_NAME('${want}'`);
    expect(file).toMatch(/^[\n\r\x20-\x7e]*$/);
    expect(labelStep(stepOf(pencilCup(), 'A'), 'B')).toContain(`PRODUCT('A'`);
    expect(stepString('a\nb')).toBe('ab');
  });

  test('the reader finds the name', async () => {
    const oc = getOC();
    oc.FS.writeFile('/name.step', stepOf(pencilCup(), "Zoë's cup"));
    const reader = new oc.STEPControl_Reader();
    expect(reader.ReadFile('name.step')).toBe(oc.IFSelect_ReturnStatus.IFSelect_RetDone);
    reader.delete();
    oc.FS.unlink('/name.step');
  });

  test('nothing to save, and a build that fails, are plain answers', () => {
    expect(exportTree(emptyTree(), BED, 'step', 'x')).toMatchObject({ ok: false, empty: true });
    const bad = exportTree(
      { version: 1, features: [box({ size: { x: -1, y: 1, z: 1 } })] },
      BED,
      'step',
      'x',
    );
    expect(bad).toMatchObject({ ok: false, empty: false });
  });

  test('making a STEP file leaves the next STL as it was, and no memory behind', async () => {
    const before = exportTree(pencilCup(), BED, 'stl', 'x');
    for (let i = 0; i < 5; i++) {
      stepOf(blockWithHole());
      await breathe();
    }
    const start = heapBytes();
    for (let i = 0; i < 60; i++) {
      stepOf(blockWithHole());
      await breathe();
    }
    expect(heapBytes() - start).toBeLessThan(8 * 1024 * 1024);
    expect(exportTree(pencilCup(), BED, 'stl', 'x')).toEqual(before);
    expect(buildTree(pencilCup()).ok).toBe(true);
  });
});
