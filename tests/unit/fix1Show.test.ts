// @vitest-environment node
// Fix pass 1 (a): a finished teen sketch stays drawn on the view until a feature uses it.
import { describe, expect, test } from 'vitest';
import { shownSketches, sketchesBox } from '../../src/model/sketchShow';
import { newSketch } from '../../src/model/sketchEdit';
import { BASE_PLANES } from '../../src/model/sketchGeom';
import { setRollback, setSuppressed } from '../../src/model/teenTree';
import { blockWithHole, circleSketch, extrude, rectSketch, teenTree } from '../helpers/teen';

const ids = (t: Parameters<typeof shownSketches>[0], failed?: Set<string>) =>
  shownSketches(t, failed).map((s) => s.id);

describe('Fix 1: which finished sketches are drawn', () => {
  test('a sketch nothing is made from yet is drawn', () => {
    expect(ids(teenTree(rectSketch('s1', 40, 30)))).toEqual(['s1']);
  });

  test('once a feature uses it, the part shows it instead (hidden, like real CAD)', () => {
    const t = blockWithHole();
    expect(ids(t)).toEqual([]);
  });

  test('a later sketch with nothing made from it yet is drawn; the used one is not', () => {
    const t = teenTree(
      rectSketch('s1', 40, 30),
      extrude('x1', 's1', 10),
      circleSketch('s2', 20, 15, 5),
    );
    expect(ids(t)).toEqual(['s2']);
  });

  test('switching the feature off shows its sketch again', () => {
    const t = setSuppressed(blockWithHole(), 'c1', true);
    expect(ids(t)).toEqual(['s2']);
  });

  test('rolled back: a sketch whose feature is below the bar is drawn; one below the bar is not', () => {
    const t = blockWithHole();
    expect(ids(setRollback(t, 3))).toEqual(['s2']); // Cut 1 is not built
    expect(ids(setRollback(t, 2))).toEqual([]); // Sketch 2 is not built either
    expect(ids(setRollback(t, 1))).toEqual(['s1']); // only Sketch 1 is built
  });

  test("a sketch whose feature can't be built stays drawn", () => {
    expect(ids(blockWithHole(), new Set(['c1']))).toEqual(['s2']);
  });

  test('an empty sketch draws nothing', () => {
    const t = teenTree(newSketch('s9', 'Sketch 1', BASE_PLANES.front, { base: 'front' }));
    expect(ids(t)).toEqual([]);
  });

  test('the box around a sketch, in the world (Front plane: up is Z)', () => {
    const sk = rectSketch('s1', 40, 30, BASE_PLANES.front, { base: 'front' });
    const b = sketchesBox([sk])!;
    expect(b.min).toEqual([0, 0, 0]);
    expect(b.max[0]).toBeCloseTo(40);
    expect(b.max[2]).toBeCloseTo(30);
    expect(sketchesBox([])).toBeNull();
  });
});
