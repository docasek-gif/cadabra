// @vitest-environment node
// Letters and drawn shapes in the printability check and the STL / 3MF files (real kernel).
import { beforeAll, describe, expect, it } from 'vitest';
import { analyzeTree, exportTree } from '../../src/engine/printCore';
import {
  box,
  outline,
  text,
  type Feature,
  type FeatureTree,
  type OutlineShape,
  type Pt,
  type Seg,
} from '../../src/model/featureTree';
import { presetById } from '../../src/print/presets';
import { checkPrintable } from '../../src/print/rules';
import {
  bounds,
  edgeCheck,
  parse3mf,
  parseStl,
  readStoredZip,
  volume,
} from '../helpers/printFiles';
import { startEngineForTests } from '../helpers/engineSetup';

const tree = (...features: Feature[]): FeatureTree => ({ version: 1, features });
const P1S = presetById('bambu-p1s');
const poly = (...pts: Pt[]): OutlineShape => ({
  type: 'path',
  start: pts[0]!,
  segs: [...pts.slice(1), pts[0]!].map((to): Seg => ({ t: 'line', to })),
});

beforeAll(startEngineForTests, 60_000);

function check(t: FeatureTree) {
  const r = analyzeTree(t, P1S.volume);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return { ...r, issues: checkPrintable(r.analysis, P1S) };
}

describe('letters in the printability check', () => {
  it('a normal word is ready to print even though its letters are separate pieces', () => {
    const r = check(tree(text({ text: 'Hi!', size: 25.4, thickness: 6.35 })));
    expect(r.analysis.pieces.length).toBeGreaterThan(1);
    expect(r.analysis.pieces.every((p) => p.letters === true)).toBe(true);
    expect(r.issues).toEqual([]);
  });

  it('letters that are too small or too flat have walls that are too thin', () => {
    const r = check(tree(text({ text: 'Hi', size: 3.5, thickness: 4 })));
    expect(r.issues.map((i) => i.kind)).toContain('thin');
  });

  it('letters from a quarter inch up are thick enough, and flat ones are flagged', () => {
    expect(check(tree(text({ text: 'Hi', size: 6.35, thickness: 6.35 }))).issues).toEqual([]);
    const flat = check(tree(text({ text: 'Hi', size: 25.4, thickness: 0.5 })));
    expect(flat.issues.map((i) => i.kind)).toEqual(['thin']);
  });

  it('letters in the air are floating', () => {
    const r = check(tree(box(), text({ text: 'Up', position: { x: 60, y: 0, z: 30 } })));
    expect(r.issues.map((i) => i.kind)).toContain('floating');
  });

  it('a word next to a box is still "separate pieces"', () => {
    const r = check(tree(box(), text({ text: 'Up', position: { x: 60, y: 0, z: 0 } })));
    expect(r.issues.map((i) => i.kind)).toEqual(['pieces']);
  });

  it('a word standing on a box is one piece and ready', () => {
    const r = check(
      tree(
        box({ size: { x: 80, y: 40, z: 6 } }),
        text({ text: 'Go', size: 25.4, thickness: 4, position: { x: 0, y: 0, z: 6 } }),
      ),
    );
    expect(r.issues).toEqual([]);
  });

  it('a word too long for the bed is reported as too big', () => {
    const r = check(tree(text({ text: 'WWWWWWWWWWWW', size: 90, thickness: 5 })));
    expect(r.issues.map((i) => i.kind)).toContain('too-big');
  });

  it('a drawn shape is checked like any other', () => {
    const ok = check(tree(outline({ shape: poly([0, 0], [40, 0], [20, 30]), height: 10 })));
    expect(ok.issues).toEqual([]);
    const thin = check(tree(outline({ shape: poly([0, 0], [40, 0], [20, 30]), height: 0.6 })));
    expect(thin.issues.map((i) => i.kind)).toContain('thin');
  });
});

describe('letters and drawings in STL and 3MF', () => {
  it('both files are clean, closed, flat on the bed and the same model', () => {
    const t = tree(
      text({ text: 'Hello', size: 25.4, thickness: 5, position: { x: 0, y: 0, z: 0 } }),
      outline({ shape: poly([-10, 40], [10, 40], [0, 60]), height: 5, color: 'blue' }),
      outline({
        shape: { type: 'circle', radius: 8 },
        height: 20,
        mode: 'hole',
        position: { x: 0, y: 50, z: -2 },
      }),
    );
    const stl = exportTree(t, P1S.volume, 'stl', 'Letters');
    const mf = exportTree(t, P1S.volume, '3mf', 'Letters');
    if (!stl.ok || !mf.ok) throw new Error('export failed');
    const s = parseStl(stl.bytes);
    expect(s.triangleCount).toBe(stl.triangleCount);
    expect(edgeCheck(s.mesh)).toMatchObject({ open: 0, overused: 0 });
    expect(bounds(s.mesh).min[2]).toBe(0);
    expect(volume(s.mesh)).toBeGreaterThan(1000);
    const files = readStoredZip(mf.bytes);
    const model = parse3mf(new TextDecoder().decode(files.get('3D/3dmodel.model')));
    expect(model.mesh.triangles.length / 3).toBe(s.triangleCount);
  });
});
