// @vitest-environment node
// Milestone 11 with the real CAD kernel: a constraint on a sketch rebuilds the part, and edges
// and faces picked for later features are still the right ones.
import { beforeAll, expect, test } from 'vitest';
import { buildTree } from '../../src/engine/core';
import type { FeatureTree } from '../../src/model/featureTree';
import { addCon, setAngle, type ConResult } from '../../src/model/sketchCons';
import { addLine, newSketch, setDim } from '../../src/model/sketchEdit';
import { BASE_PLANES } from '../../src/model/sketchGeom';
import { foundPicks } from '../../src/model/partPicks';
import { sourceSurfaces } from '../../src/model/partSources';
import { findItem, findSketch, replaceItem, setRollback } from '../../src/model/teenTree';
import type { EditFeature, SketchItem } from '../../src/model/teenTypes';
import { chamfer, facingUp, shell, topoOf, upright } from '../helpers/edits';
import { startEngineForTests } from '../helpers/engineSetup';
import { broken, len } from '../helpers/sketchRulesCheck';
import { extrude, ok, teenTree } from '../helpers/teen';

beforeAll(startEngineForTests, 60_000);

const con = (r: ConResult): SketchItem => {
  if (!r.ok) throw new Error(r.why);
  return r.sketch;
};
const vol = (t: FeatureTree) => {
  const r = buildTree(t);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.model.volume;
};

/** The owner's uneven 4-sided shape, 40 mm along its first side. */
function uneven(): SketchItem {
  const c = [
    [5, 5],
    [45, 10],
    [38, 33],
    [9, 27],
  ].map((at) => ({ at: at as [number, number] }));
  let sk = newSketch('s1', 'Sketch 1', BASE_PLANES.top, { base: 'top' });
  c.forEach((p, i) => (sk = ok(addLine(sk, p, c[(i + 1) % 4]!))));
  return ok(setDim(sk, { t: 'len', e: 'e1' }, 40));
}
/** Area inside the sketch's one closed shape. */
function area(sk: SketchItem) {
  const p = ['p1', 'p2', 'p3', 'p4'].map((id) => sk.points.find((q) => q.id === id)!);
  return Math.abs(
    p.reduce((s, a, i) => s + a.x * p[(i + 1) % 4]!.y - p[(i + 1) % 4]!.x * a.y, 0) / 2,
  );
}

test('making the sketch a rectangle rebuilds the part; chamfered edges and the open face follow', () => {
  let t = teenTree(uneven(), extrude('x1', 's1', 10));
  expect(vol(t)).toBeCloseTo(area(findSketch(t, 's1')!) * 10, 3);
  t = chamfer(t, upright, 2);
  t = shell(t, facingUp(10), 1);
  const before = vol(t);

  let sk = con(addCon(findSketch(t, 's1')!, 'h', 'e1'));
  sk = con(addCon(sk, 'perp', 'e1', 'e2'));
  sk = con(addCon(sk, 'par', 'e1', 'e3'));
  sk = con(setAngle(sk, 90, 'e3', 'e4'));
  sk = ok(setDim(sk, { t: 'len', e: 'e2' }, 20));
  expect(broken(sk)).toEqual([]);
  expect([len(sk, 'e1'), len(sk, 'e2'), len(sk, 'e3'), len(sk, 'e4')].map((v) => +v.toFixed(6))) //
    .toEqual([40, 20, 40, 20]);
  t = replaceItem(t, sk);

  // Exactly what the same part drawn as a 40 × 20 rectangle gives: four corners cut 2 mm.
  const chamfered = setRollback(t, 3);
  expect(vol(chamfered)).toBeCloseTo((40 * 20 - 4 * 2) * 10, 3);
  // Still the same picks: all four upright edges, and the top face.
  const found = (id: string, built: number) => {
    const at = setRollback(t, built);
    return foundPicks(findItem(t, id) as EditFeature, topoOf(at), sourceSurfaces(at));
  };
  expect(found('ch1', 2).map((f) => f.ok)).toEqual([true, true, true, true]);
  expect(found('sh1', 3).map((f) => f.ok)).toEqual([true]);
  const after = vol(t);
  expect(after).not.toBeCloseTo(before, 0);
  // Open at the top with 1 mm walls: hollow, but not empty.
  expect(after).toBeGreaterThan(40 * 20 * 0.9);
  expect(after).toBeLessThan((40 * 20 - 8) * 10 * 0.4);
});
