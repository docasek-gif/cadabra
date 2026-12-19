import { describe, expect, it } from 'vitest';
import { presetById } from '../../src/print/presets';
import {
  checkPrintable,
  EMPTY_ANALYSIS,
  ISSUE_MESSAGES,
  MIN_WALL_MM,
  type PrintAnalysis,
} from '../../src/print/rules';

const P1S = presetById('bambu-p1s');
const good: PrintAnalysis = {
  empty: false,
  size: { x: 76, y: 76, z: 100 },
  pieces: [{ minZ: 0, maxZ: 100, featureId: 'a' }],
  thin: [],
  biggestFeatureId: 'a',
};
const kinds = (a: PrintAnalysis, p = P1S) => checkPrintable(a, p).map((i) => i.kind);

describe('printability rules', () => {
  it('passes a normal build with no issues', () => {
    expect(checkPrintable(good, P1S)).toEqual([]);
  });

  it('says an empty build has nothing to print', () => {
    const [issue] = checkPrintable(EMPTY_ANALYSIS, P1S);
    expect(issue).toMatchObject({ kind: 'empty', message: ISSUE_MESSAGES.empty });
  });

  it('flags a model bigger than the bed in any direction, and points at the biggest shape', () => {
    for (const size of [
      { x: 300, y: 10, z: 10 },
      { x: 10, y: 257, z: 10 },
      { x: 10, y: 10, z: 260 },
    ]) {
      const issues = checkPrintable({ ...good, size }, P1S);
      expect(issues).toHaveLength(1);
      expect(issues[0]).toMatchObject({ kind: 'too-big', featureId: 'a' });
    }
  });

  it('accepts exactly the build volume and the smaller printer rejects what the P1S takes', () => {
    expect(kinds({ ...good, size: { x: 256, y: 256, z: 256 } })).toEqual([]);
    const mini = presetById('bambu-a1-mini');
    expect(kinds({ ...good, size: { x: 200, y: 10, z: 10 } }, mini)).toEqual(['too-big']);
    expect(kinds({ ...good, size: { x: 200, y: 10, z: 10 } }, P1S)).toEqual([]);
  });

  it('flags a piece that would not touch the plate, and names it', () => {
    const issues = checkPrintable(
      {
        ...good,
        pieces: [
          { minZ: 0, maxZ: 10, featureId: 'base' },
          { minZ: 30, maxZ: 40, featureId: 'ball' },
        ],
      },
      P1S,
    );
    expect(issues).toEqual([
      { kind: 'floating', featureId: 'ball', message: ISSUE_MESSAGES.floating },
    ]);
  });

  it('knows that lifting the whole model is fine (it drops flat)', () => {
    expect(kinds({ ...good, pieces: [{ minZ: 40, maxZ: 90, featureId: 'a' }] })).toEqual([]);
    // Two pieces that both end up on the plate after dropping: pieces, not floating.
    expect(
      kinds({
        ...good,
        pieces: [
          { minZ: 40, maxZ: 90, featureId: 'a' },
          { minZ: 40, maxZ: 50, featureId: 'b' },
        ],
      }),
    ).toEqual(['pieces']);
  });

  it('reports floating instead of a second "pieces" message', () => {
    expect(
      kinds({
        ...good,
        pieces: [
          { minZ: 0, maxZ: 10, featureId: 'a' },
          { minZ: 20, maxZ: 30, featureId: 'b' },
          { minZ: 0, maxZ: 5, featureId: 'c' },
        ],
      }),
    ).toEqual(['floating']);
  });

  it('flags thin walls below 1 mm but not walls of exactly 1 mm', () => {
    expect(MIN_WALL_MM).toBe(1);
    expect(kinds({ ...good, thin: [{ featureId: 'a', thickness: 0.6 }] })).toEqual(['thin']);
    expect(kinds({ ...good, thin: [{ featureId: 'a', thickness: 0.97 }] })).toEqual([]);
    expect(kinds({ ...good, thin: [{ featureId: 'a', thickness: 1 }] })).toEqual([]);
  });

  it('can report several problems at once, with child-safe words', () => {
    const issues = checkPrintable(
      {
        ...good,
        size: { x: 300, y: 10, z: 10 },
        thin: [{ featureId: 'a', thickness: 0.3 }],
        pieces: [
          { minZ: 0, maxZ: 1, featureId: 'a' },
          { minZ: 9, maxZ: 10, featureId: 'b' },
        ],
      },
      P1S,
    );
    expect(issues.map((i) => i.kind)).toEqual(['too-big', 'floating', 'thin']);
    for (const i of issues) expect(i.message).not.toMatch(/mm|manifold|mesh|polygon/i);
  });
});
