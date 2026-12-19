import { describe, expect, it } from 'vitest';
import { printFileName, THREE_MF_MODEL_PATH, write3mf, writeStl } from '../../src/print/formats';
import {
  faceOutwards,
  placeOnBed,
  prepareForPrint,
  signedVolume,
  weld,
  type TriMesh,
} from '../../src/print/mesh';
import { PRINTER_PRESETS, presetById } from '../../src/print/presets';
import {
  bounds,
  edgeCheck,
  parse3mf,
  parseStl,
  readStoredZip,
  volume,
} from '../helpers/printFiles';

const BED = { x: 256, y: 256, z: 256 };

/** A box with every face given its own 4 points, like the kernel's mesh. */
function unsharedBox(x0: number, y0: number, z0: number, w: number, d: number, h: number): TriMesh {
  const c = (i: number) => [x0 + (i & 1 ? w : 0), y0 + (i & 2 ? d : 0), z0 + (i & 4 ? h : 0)];
  // faces as corner index quads, counter-clockwise seen from outside
  const quads = [
    [0, 2, 3, 1], // bottom (z0)
    [4, 5, 7, 6], // top
    [0, 1, 5, 4], // front (y0)
    [2, 6, 7, 3], // back
    [0, 4, 6, 2], // left
    [1, 3, 7, 5], // right
  ];
  const vertices: number[] = [];
  const triangles: number[] = [];
  for (const q of quads) {
    const base = vertices.length / 3;
    for (const i of q) vertices.push(...c(i));
    triangles.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { vertices: Float32Array.from(vertices), triangles: Uint32Array.from(triangles) };
}

describe('placeOnBed', () => {
  it('drops a lifted model onto the bed and centers it', () => {
    const lifted = unsharedBox(10, -40, 50, 20, 30, 10); // floating 50 mm up
    const { mesh, size } = placeOnBed(lifted, BED);
    const b = bounds({ vertices: [...mesh.vertices], triangles: [] });
    expect(b.min[2]).toBe(0);
    expect(b.max[2]).toBeCloseTo(10);
    expect(b.center[0]).toBeCloseTo(128);
    expect(b.center[1]).toBeCloseTo(128);
    expect(size).toEqual({ x: 20, y: 30, z: 10 });
  });

  it('lifts a model that was sunk below the floor', () => {
    const sunk = unsharedBox(0, 0, -20, 10, 10, 15);
    const b = bounds({ vertices: [...placeOnBed(sunk, BED).mesh.vertices], triangles: [] });
    expect(b.min[2]).toBe(0);
    expect(b.max[2]).toBeCloseTo(15);
  });

  it('uses the printer in use for the center', () => {
    const m = placeOnBed(unsharedBox(0, 0, 0, 10, 10, 10), { x: 180, y: 180, z: 180 });
    const b = bounds({ vertices: [...m.mesh.vertices], triangles: [] });
    expect(b.center[0]).toBeCloseTo(90);
  });

  it('copes with nothing', () => {
    const empty = { vertices: new Float32Array(), triangles: new Uint32Array() };
    expect(placeOnBed(empty, BED).size).toEqual({ x: 0, y: 0, z: 0 });
  });
});

describe('weld and orientation', () => {
  it('joins the 24 points of a box into 8 and keeps all 12 triangles', () => {
    const w = weld(unsharedBox(0, 0, 0, 1, 1, 1));
    expect(w.vertices.length / 3).toBe(8);
    expect(w.triangles.length / 3).toBe(12);
    expect(edgeCheck({ vertices: [...w.vertices], triangles: [...w.triangles] })).toMatchObject({
      open: 0,
      overused: 0,
    });
  });

  it('drops triangles that collapsed', () => {
    const m: TriMesh = {
      vertices: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0]),
      triangles: Uint32Array.from([0, 1, 2, 0, 3, 1]),
    };
    expect(weld(m).triangles.length / 3).toBe(1);
  });

  it('flips an inside-out mesh', () => {
    const good = unsharedBox(0, 0, 0, 2, 3, 4);
    expect(signedVolume(good)).toBeCloseTo(24);
    // Build an inside-out copy by swapping two corners of every triangle.
    const flipped = Uint32Array.from(good.triangles);
    for (let i = 0; i < flipped.length; i += 3)
      [flipped[i + 1], flipped[i + 2]] = [flipped[i + 2]!, flipped[i + 1]!];
    const bad = { vertices: good.vertices, triangles: flipped };
    expect(signedVolume(bad)).toBeCloseTo(-24);
    expect(signedVolume(faceOutwards(bad))).toBeCloseTo(24);
  });
});

describe('STL', () => {
  it('writes a binary file that reads back to the same box', () => {
    const { mesh } = prepareForPrint(unsharedBox(0, 0, 30, 20, 20, 10), BED);
    const bytes = writeStl(mesh);
    expect(new TextDecoder().decode(bytes.subarray(0, 5))).not.toBe('solid');
    const { triangleCount, mesh: back } = parseStl(bytes);
    expect(triangleCount).toBe(12);
    expect(bytes.length).toBe(84 + 12 * 50);
    const b = bounds(back);
    expect(b.min[2]).toBe(0);
    expect(b.max[2]).toBeCloseTo(10);
    expect(b.center[0]).toBeCloseTo(128);
    expect(volume(back)).toBeCloseTo(4000, 1);
  });

  it('writes unit normals that point away from the middle', () => {
    const { mesh } = prepareForPrint(unsharedBox(0, 0, 0, 10, 10, 10), BED);
    const bytes = writeStl(mesh);
    const dv = new DataView(bytes.buffer);
    for (let i = 0; i < 12; i++) {
      const o = 84 + i * 50;
      const n = [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)];
      expect(Math.hypot(...n)).toBeCloseTo(1, 5);
      const c = [0, 1, 2].map(
        (j) =>
          (dv.getFloat32(o + 12 + j * 4, true) +
            dv.getFloat32(o + 24 + j * 4, true) +
            dv.getFloat32(o + 36 + j * 4, true)) /
          3,
      );
      const out = [c[0]! - 128, c[1]! - 128, c[2]! - 5];
      expect(n[0]! * out[0]! + n[1]! * out[1]! + n[2]! * out[2]!).toBeGreaterThan(0);
    }
  });
});

describe('3MF', () => {
  it('is a zip with the parts a slicer looks for, in millimeters', () => {
    const { mesh } = prepareForPrint(unsharedBox(0, 0, 5, 20, 20, 10), BED);
    const files = readStoredZip(write3mf(mesh, 'My <cup> & "more"'));
    expect([...files.keys()].sort()).toEqual(
      ['3D/3dmodel.model', '[Content_Types].xml', '_rels/.rels'].sort(),
    );
    const types = new TextDecoder().decode(files.get('[Content_Types].xml'));
    expect(types).toContain('Extension="model"');
    expect(types).toContain('Extension="rels"');
    const rels = new TextDecoder().decode(files.get('_rels/.rels'));
    expect(rels).toContain(`/${THREE_MF_MODEL_PATH}`);
    const xml = new TextDecoder().decode(files.get(THREE_MF_MODEL_PATH));
    expect(xml).toContain('My &#60;cup&#62; &#38; &#34;more&#34;'); // escaped title
    const parsed = parse3mf(xml);
    expect(parsed.unit).toBe('millimeter');
    expect(parsed.items).toBe(1);
    expect(parsed.mesh.triangles.length / 3).toBe(12);
    expect(parsed.mesh.vertices.length / 3).toBe(8);
    const b = bounds(parsed.mesh);
    expect(b.min[2]).toBe(0);
    expect(b.center[1]).toBeCloseTo(128);
    expect(volume(parsed.mesh)).toBeCloseTo(4000, 1);
    expect(edgeCheck(parsed.mesh)).toMatchObject({ open: 0, overused: 0 });
  });
});

describe('file names and presets', () => {
  it('names the file after the build, safely', () => {
    expect(printFileName('Pencil cup', 'stl')).toBe('Pencil cup.stl');
    expect(printFileName('a/b\\c:d?*"<>|', '3mf')).toBe('abcd.3mf');
    expect(printFileName('   ', 'stl')).toBe('build.stl');
    expect(printFileName('Café ½ 🙂', '3mf')).toBe('Café ½.3mf');
  });

  it('starts with the Bambu P1S and falls back to it', () => {
    expect(PRINTER_PRESETS[0]!.id).toBe('bambu-p1s');
    expect(presetById('bambu-p1s').volume).toEqual({ x: 256, y: 256, z: 256 });
    expect(presetById('nope').id).toBe('bambu-p1s');
    expect(presetById(undefined).id).toBe('bambu-p1s');
    expect(presetById(42).id).toBe('bambu-p1s');
  });

  it('has unique ids and sane volumes', () => {
    expect(new Set(PRINTER_PRESETS.map((p) => p.id)).size).toBe(PRINTER_PRESETS.length);
    for (const p of PRINTER_PRESETS) {
      expect(p.name).toBeTruthy();
      for (const n of [p.volume.x, p.volume.y, p.volume.z]) expect(n).toBeGreaterThan(50);
    }
  });
});
