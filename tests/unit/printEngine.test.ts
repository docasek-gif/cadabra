// @vitest-environment node
// Printing with the real kernel (WASM) in Node: the check, and the STL / 3MF bytes.
import { beforeAll, describe, expect, it } from 'vitest';
import opencascade from 'replicad-opencascadejs';
import { setOC } from 'replicad';
import { buildTree } from '../../src/engine/core';
import { analyzeTree, exportTree, type ExportFormat } from '../../src/engine/printCore';
import {
  box,
  cone,
  cylinder,
  sphere,
  type Feature,
  type FeatureTree,
} from '../../src/model/featureTree';
import { pencilCup, pencilCupVolume } from '../../src/model/samples';
import { presetById } from '../../src/print/presets';
import { checkPrintable } from '../../src/print/rules';
import { THREE_MF_MODEL_PATH } from '../../src/print/formats';
import {
  bounds,
  edgeCheck,
  parse3mf,
  parseStl,
  readStoredZip,
  volume,
} from '../helpers/printFiles';

const tree = (...features: Feature[]): FeatureTree => ({ version: 1, features });
const P1S = presetById('bambu-p1s');
const BED = P1S.volume;

beforeAll(async () => {
  setOC(await opencascade());
}, 60_000);

function check(t: FeatureTree, printer = P1S) {
  const r = analyzeTree(t, printer.volume);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return { ...r, issues: checkPrintable(r.analysis, printer) };
}

function file(t: FeatureTree, format: ExportFormat, title = 'Test') {
  const r = exportTree(t, BED, format, title);
  if (!r.ok) throw new Error(`export failed: ${JSON.stringify(r)}`);
  return r;
}

describe('printability check, with the real kernel', () => {
  it('passes the pencil cup cleanly (no false alarms)', () => {
    const { analysis, issues } = check(pencilCup());
    expect(issues).toEqual([]);
    expect(analysis.thin).toEqual([]);
    expect(analysis.pieces).toHaveLength(1);
    expect(analysis.size.x).toBeCloseTo(76.2, 1);
    expect(analysis.size.z).toBeCloseTo(101.6, 1);
  });

  it('passes ordinary shapes: box, tube, ball, pointed cone, flat-top cone, stacked shapes', () => {
    const shapes: FeatureTree[] = [
      tree(box({ size: { x: 25.4, y: 25.4, z: 25.4 } })),
      tree(cylinder({ diameter: 25.4, height: 50 })),
      tree(sphere({ diameter: 40 })),
      tree(cone({ bottomDiameter: 40, topDiameter: 0, height: 50 })),
      tree(cone({ bottomDiameter: 40, topDiameter: 15, height: 30 })),
      tree(
        box({ size: { x: 40, y: 40, z: 10 } }),
        cylinder({ diameter: 20, height: 30, position: { x: 0, y: 0, z: 10 } }),
        sphere({ diameter: 20, position: { x: 0, y: 0, z: 35 } }),
      ),
    ];
    for (const t of shapes) {
      expect(check(t).issues).toEqual([]);
    }
  });

  it('flags a thin wall and points at the shape', () => {
    const cup = tree(
      cylinder({ id: 'outer', diameter: 40, height: 40 }),
      cylinder({
        id: 'inner',
        mode: 'hole',
        diameter: 39,
        height: 40,
        position: { x: 0, y: 0, z: 3 },
      }),
    ); // 0.5 mm wall
    const { issues, analysis } = check(cup);
    expect(issues.map((i) => i.kind)).toEqual(['thin']);
    expect(issues[0]!.featureId).toBe('outer');
    expect(analysis.thin[0]!.thickness).toBeCloseTo(0.5, 1);
  });

  it('accepts a 1 mm wall', () => {
    const cup = tree(
      cylinder({ diameter: 40, height: 40 }),
      cylinder({ mode: 'hole', diameter: 38, height: 40, position: { x: 0, y: 0, z: 3 } }),
    );
    expect(check(cup).issues).toEqual([]);
  });

  it('flags a floating ball', () => {
    const t = tree(
      box({ id: 'base', size: { x: 30, y: 30, z: 10 } }),
      sphere({ id: 'ball', diameter: 10, position: { x: 0, y: 0, z: 40 } }),
    );
    const { issues, analysis } = check(t);
    expect(analysis.pieces).toHaveLength(2);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: 'floating', featureId: 'ball' });
  });

  it('does not call a lifted model floating, it drops flat', () => {
    const t = tree(box({ position: { x: 0, y: 0, z: 30 } }));
    expect(check(t).issues).toEqual([]);
  });

  it('flags two separate pieces that both sit on the floor', () => {
    const t = tree(
      box({ id: 'a', size: { x: 20, y: 20, z: 20 } }),
      box({ id: 'b', size: { x: 20, y: 20, z: 20 }, position: { x: 50, y: 0, z: 0 } }),
    );
    expect(check(t).issues.map((i) => i.kind)).toEqual(['pieces']);
  });

  it('joins touching shapes into one piece', () => {
    const t = tree(
      box({ size: { x: 20, y: 20, z: 20 } }),
      box({ size: { x: 20, y: 20, z: 20 }, position: { x: 15, y: 0, z: 0 } }),
    );
    expect(check(t).analysis.pieces).toHaveLength(1);
  });

  it('flags a model that is too big, and the bigger printer takes what the small one cannot', () => {
    const t = tree(box({ id: 'big', size: { x: 300, y: 50, z: 50 } }));
    expect(check(t).issues).toEqual([
      expect.objectContaining({ kind: 'too-big', featureId: 'big' }),
    ]);
    const t2 = tree(box({ size: { x: 200, y: 50, z: 50 } }));
    expect(check(t2).issues).toEqual([]);
    expect(check(t2, presetById('bambu-a1-mini')).issues.map((i) => i.kind)).toEqual(['too-big']);
  });

  it('says an empty build is empty, also when everything is cut away', () => {
    expect(check(tree()).analysis.empty).toBe(true);
    const gone = tree(
      box({ size: { x: 10, y: 10, z: 10 } }),
      box({ mode: 'hole', size: { x: 20, y: 20, z: 20 }, position: { x: 0, y: 0, z: -5 } }),
    );
    const r = check(gone);
    expect(r.analysis.empty).toBe(true);
    expect(r.issues.map((i) => i.kind)).toEqual(['empty']);
  });

  it('returns errors, not exceptions, for a broken tree', () => {
    const r = analyzeTree(tree(box({ size: { x: -1, y: 1, z: 1 } })), BED);
    expect(r.ok).toBe(false);
  });

  it('gives a preview that sits on the plate', () => {
    const { preview } = check(pencilCup());
    const v = Array.from(preview.vertices);
    const b = bounds({ vertices: v, triangles: [] });
    expect(b.min[2]).toBeCloseTo(0, 5);
    expect(b.center[0]).toBeCloseTo(128, 3);
    expect(b.center[1]).toBeCloseTo(128, 3);
  });
});

describe('export, with the real kernel', () => {
  const lifted = (): FeatureTree =>
    // Sunk 10 mm below the floor and off to the side: must still end up flat and centered.
    tree(cylinder({ diameter: 40, height: 30, position: { x: 77, y: -33, z: -10 } }));

  it('STL of the pencil cup: right size, flat, centered, watertight, right volume', () => {
    const r = file(pencilCup(), 'stl');
    const { triangleCount, mesh } = parseStl(r.bytes);
    expect(triangleCount).toBe(r.triangleCount);
    expect(triangleCount).toBeGreaterThan(100);
    const b = bounds(mesh);
    expect(b.min[2]).toBe(0);
    expect(b.max[2]).toBeCloseTo(101.6, 2);
    expect(b.center[0]).toBeCloseTo(128, 2);
    expect(b.center[1]).toBeCloseTo(128, 2);
    expect(b.max[0] - b.min[0]).toBeCloseTo(76.2, 1);
    expect(edgeCheck(mesh)).toMatchObject({ open: 0, overused: 0 });
    expect(Math.abs(volume(mesh) - pencilCupVolume()) / pencilCupVolume()).toBeLessThan(0.002);
  });

  it('3MF of the pencil cup: a zip with the model in mm, same shape as the STL', () => {
    const r = file(pencilCup(), '3mf', 'Pencil cup');
    const files = readStoredZip(r.bytes);
    expect(files.has(THREE_MF_MODEL_PATH)).toBe(true);
    expect(files.has('[Content_Types].xml')).toBe(true);
    const parsed = parse3mf(new TextDecoder().decode(files.get(THREE_MF_MODEL_PATH)));
    expect(parsed.unit).toBe('millimeter');
    expect(parsed.mesh.triangles.length / 3).toBe(r.triangleCount);
    const b = bounds(parsed.mesh);
    expect(b.min[2]).toBe(0);
    expect(b.center[0]).toBeCloseTo(128, 2);
    expect(edgeCheck(parsed.mesh)).toMatchObject({ open: 0, overused: 0 });
    expect(volume(parsed.mesh)).toBeGreaterThan(0);
  });

  it('drops a sunk, off-center model flat onto the middle of the bed', () => {
    for (const format of ['stl', '3mf'] as const) {
      const r = file(lifted(), format);
      const mesh =
        format === 'stl'
          ? parseStl(r.bytes).mesh
          : parse3mf(new TextDecoder().decode(readStoredZip(r.bytes).get(THREE_MF_MODEL_PATH)))
              .mesh;
      const b = bounds(mesh);
      expect(b.min[2]).toBe(0);
      expect(b.max[2]).toBeCloseTo(30, 3);
      expect(b.center[0]).toBeCloseTo(128, 3);
      expect(b.center[1]).toBeCloseTo(128, 3);
    }
  });

  it('every kind of shape comes out watertight with the right volume', () => {
    const cases: [FeatureTree, number][] = [
      [tree(box({ size: { x: 10, y: 20, z: 30 } })), 6000],
      [tree(sphere({ diameter: 30 })), (4 / 3) * Math.PI * 15 ** 3],
      [
        tree(cone({ bottomDiameter: 30, topDiameter: 0, height: 40 })),
        (Math.PI * 15 ** 2 * 40) / 3,
      ],
      [tree(cylinder({ diameter: 30, height: 40 })), Math.PI * 15 ** 2 * 40],
    ];
    for (const [t, vol] of cases) {
      const { mesh } = parseStl(file(t, 'stl').bytes);
      expect(edgeCheck(mesh)).toMatchObject({ open: 0, overused: 0 });
      expect(Math.abs(volume(mesh) - vol) / vol).toBeLessThan(0.01);
    }
  });

  it('matches what the screen builds (same model, just placed)', () => {
    const screen = buildTree(pencilCup());
    expect(screen.ok).toBe(true);
    const { mesh } = parseStl(file(pencilCup(), 'stl').bytes);
    if (screen.ok)
      expect(Math.abs(volume(mesh) - screen.model.volume) / screen.model.volume).toBeLessThan(
        0.002,
      );
  });

  it('refuses an empty build kindly, and a broken one with a message', () => {
    expect(exportTree(tree(), BED, 'stl', 'x')).toMatchObject({ ok: false, empty: true });
    const bad = exportTree(tree(box({ size: { x: 0, y: 1, z: 1 } })), BED, 'stl', 'x');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors[0]!.message).toBeTruthy();
  });

  it('exporting does not leak kernel memory', () => {
    // Not a precise measure; just make sure repeated exports do not run away.
    for (let i = 0; i < 3; i++) file(pencilCup(), 'stl');
    const before = process.memoryUsage().rss;
    for (let i = 0; i < 30; i++) {
      file(pencilCup(), i % 2 ? 'stl' : '3mf');
      analyzeTree(pencilCup(), BED);
    }
    expect(process.memoryUsage().rss - before).toBeLessThan(300 * 1024 * 1024);
  });
});
