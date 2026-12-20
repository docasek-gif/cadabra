// @vitest-environment node
// Ready-made flat shapes with the real kernel: pulled up (kid) and extruded, cut and
// revolved (teen) they build closed meshes with the volume the shape's area says.
import { beforeAll, describe, expect, test } from 'vitest';
import { buildTree } from '../../src/engine/core';
import { exportTree } from '../../src/engine/printCore';
import { emptyTree, type FeatureTree, type OutlineFeature } from '../../src/model/featureTree';
import { flatten, polygonArea } from '../../src/model/outline';
import {
  MAX_ACROSS_MM,
  PREMADE_KINDS,
  defaultSize,
  minAcross,
  type PremadeKind,
} from '../../src/model/premade';
import { MM_PER_INCH } from '../../src/model/units';
import {
  addPremade,
  newSketch,
  setDim,
  shapeCorners,
  type EditResult,
  type ShapeSpec,
} from '../../src/model/sketchEdit';
import { BASE_PLANES } from '../../src/model/sketchGeom';
import { placePremade } from '../../src/workspace/drawActions';
import { startEngineForTests } from '../helpers/engineSetup';
import {
  bounds,
  edgeCheck,
  parse3mf,
  parseStl,
  readStoredZip,
  volume,
} from '../helpers/printFiles';
import { THREE_MF_MODEL_PATH } from '../../src/print/formats';
import { circleSketch, cut, extrude, ok, rectSketch, revolve, teenTree } from '../helpers/teen';
import type { SketchItem } from '../../src/model/teenTypes';

beforeAll(startEngineForTests, 60_000);

const BED = { x: 256, y: 256, z: 256 };

function built(t: FeatureTree) {
  const r = buildTree(t);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.model;
}

/** STL and 3MF must be closed (every edge shared by exactly two triangles) with the right volume. */
function expectClosedFiles(t: FeatureTree, wantVolume: number) {
  const stl = exportTree(t, BED, 'stl', 'Shape');
  const mf = exportTree(t, BED, '3mf', 'Shape');
  if (!stl.ok || !mf.ok) throw new Error('export failed');
  const s = parseStl(stl.bytes).mesh;
  const e = edgeCheck(s, 1e-4);
  expect(e.open).toBe(0);
  expect(e.overused).toBe(0);
  expect(Math.abs(volume(s) - wantVolume) / wantVolume).toBeLessThan(2e-3);
  expect(bounds(s).min[2]).toBeCloseTo(0, 3); // lowest point sits on the plate
  const z = readStoredZip(mf.bytes);
  const xml = new TextDecoder().decode(z.get(THREE_MF_MODEL_PATH)!);
  const m3 = parse3mf(xml);
  expect(m3.unit).toBe('millimeter');
  const e3 = edgeCheck(m3.mesh, 1e-4);
  expect(e3.open).toBe(0);
  expect(e3.overused).toBe(0);
  expect(Math.abs(volume(m3.mesh) - wantVolume) / wantVolume).toBeLessThan(2e-3);
}

describe('kid: a premade shape pulled up', () => {
  const sizes = (kind: PremadeKind, unit: 'in' | 'mm') => {
    const lo = minAcross(unit);
    const list = [
      defaultSize(kind, unit),
      { across: lo, high: kind === 'rectangle' ? lo : undefined },
      { across: 4.5 * MM_PER_INCH, high: kind === 'rectangle' ? 1.25 * MM_PER_INCH : undefined },
      { across: MAX_ACROSS_MM, high: kind === 'rectangle' ? MAX_ACROSS_MM : undefined },
    ];
    return list;
  };

  test.each(PREMADE_KINDS)('%s builds a closed solid of the right volume at every size', (kind) => {
    for (const unit of ['in', 'mm'] as const) {
      for (const size of sizes(kind, unit)) {
        const r = placePremade(emptyTree(), kind, size, [0, 0], unit);
        expect(r.created, `${kind} ${JSON.stringify(size)} ${unit}`).toBeDefined();
        const f = r.tree.features[0] as OutlineFeature;
        const area = polygonArea(flatten(f.shape));
        const want = area * f.height;
        const m = built(r.tree);
        expect(Math.abs(m.volume - want) / want, `${kind} ${JSON.stringify(size)}`).toBeLessThan(
          1e-6,
        );
        expect(m.bounds!.min[2]!).toBeCloseTo(0, 6);
        expect(m.bounds!.max[2]!).toBeCloseTo(f.height, 6);
        // closed meshes, both file types, bed placement
        if (size === sizes(kind, unit)[0] || size.across === MAX_ACROSS_MM)
          expectClosedFiles(r.tree, want);
      }
    }
  });

  test('regular polygon area is what the formula says (hexagon 2 in across)', () => {
    const r = placePremade(emptyTree(), 'hexagon', defaultSize('hexagon', 'in'), [0, 0], 'in');
    const R = MM_PER_INCH; // corner distance: 1 in
    expect(built(r.tree).volume).toBeCloseTo(
      ((3 * Math.sqrt(3)) / 2) * R * R * (MM_PER_INCH / 2),
      -1,
    );
  });
});

describe('teen: a premade shape extruded, cut and revolved', () => {
  const specs: ShapeSpec[] = [
    { kind: 'triangle', side: 20 },
    { kind: 'square', side: 18 },
    { kind: 'rectangle', w: 30, h: 12 },
    { kind: 'pentagon', side: 12 },
    { kind: 'hexagon', side: 10 },
    { kind: 'octagon', side: 8 },
  ];
  const areaOf = (spec: ShapeSpec) => {
    const c = shapeCorners(spec, [0, 0]);
    return polygonArea(c);
  };
  const top = BASE_PLANES.top;
  const shapeSketch = (id: string, spec: ShapeSpec, at: [number, number], name = 'Sketch 1') =>
    ok(addPremade(newSketch(id, name, top, { base: 'top' }), spec, at));

  test.each(specs.map((s) => [s.kind, s] as const))('%s extrudes to a closed solid', (_k, spec) => {
    const sk = shapeSketch('s1', spec, [40, 25]);
    const t = teenTree(sk, extrude('x1', 's1', 7));
    const m = built(t);
    const want = areaOf(spec) * 7;
    expect(Math.abs(m.volume - want) / want).toBeLessThan(1e-6);
    expectClosedFiles(t, want);
  });

  test.each(specs.map((s) => [s.kind, s] as const))(
    '%s cuts a hole through a block',
    (_k, spec) => {
      const block = rectSketch('s1', 80, 50);
      const cutter = shapeSketch('s2', spec, [40, 25], 'Sketch 2');
      const t = teenTree(block, extrude('x1', 's1', 10), cutter, cut('c1', 's2'));
      const m = built(t);
      const want = 80 * 50 * 10 - areaOf(spec) * 10;
      expect(Math.abs(m.volume - want) / want).toBeLessThan(1e-6);
      expectClosedFiles(t, want);
    },
  );

  test.each(specs.map((s) => [s.kind, s] as const))(
    '%s revolves around the sketch axis',
    (_k, spec) => {
      // Centered 40 mm from the Y axis so the whole shape is on one side of it.
      const sk = shapeSketch('s1', spec, [40, 0]);
      const t = teenTree(sk, revolve('r1', 's1', 'Y', 360));
      const m = built(t);
      // Pappus: volume = area × the path the area's middle travels (for these shapes the
      // middle is the average of the corners).
      const centroid =
        shapeCorners(spec, [40, 0]).reduce((a, p) => a + p[0], 0) /
        shapeCorners(spec, [40, 0]).length;
      const exact = areaOf(spec) * 2 * Math.PI * centroid;
      expect(Math.abs(m.volume - exact) / exact).toBeLessThan(1e-6);
    },
  );

  test('a sized shape (typed sizes) still extrudes: a hexagon resized to side 25', () => {
    let sk = shapeSketch('s1', { kind: 'hexagon', side: 10 }, [0, 0]);
    sk = ok(setDim(sk, { t: 'len', e: sk.entities[0]!.id }, 25) as EditResult);
    const t = teenTree(sk, extrude('x1', 's1', 5));
    const want = ((3 * Math.sqrt(3)) / 2) * 25 * 25 * 5;
    expect(Math.abs(built(t).volume - want) / want).toBeLessThan(1e-6);
  });

  test('a premade shape and an ordinary circle together: cut a hexagon out of a disc', () => {
    const disc: SketchItem = circleSketch('s1', 0, 0, 30, top, { base: 'top' }, 'Sketch 1');
    const hex = shapeSketch('s2', { kind: 'hexagon', side: 10 }, [0, 0], 'Sketch 2');
    const t = teenTree(disc, extrude('x1', 's1', 6), hex, cut('c1', 's2'));
    const want = (Math.PI * 900 - ((3 * Math.sqrt(3)) / 2) * 100) * 6;
    expect(Math.abs(built(t).volume - want) / want).toBeLessThan(1e-4);
  });
});
