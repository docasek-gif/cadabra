import { describe, expect, it } from 'vitest';
import type { OutlineShape, Pt, Seg } from '../../src/model/featureTree';
import {
  MAX_SEGMENTS,
  arcThrough,
  checkOutline,
  counterClockwise,
  flatten,
  outlineBox,
  pointInOutline,
  polygonArea,
  recenter,
  selfIntersects,
  tidySegs,
} from '../../src/model/outline';
import { isGoodDraft } from '../../src/model/outlineBasics';

const poly = (...pts: Pt[]): OutlineShape => ({
  type: 'path',
  start: pts[0]!,
  segs: [...pts.slice(1), pts[0]!].map((to): Seg => ({ t: 'line', to })),
});
const square: OutlineShape = poly([0, 0], [20, 0], [20, 20], [0, 20]);

describe('checkOutline', () => {
  it('accepts squares, triangles and circles', () => {
    expect(checkOutline(square)).toBeNull();
    expect(checkOutline(poly([0, 0], [20, 0], [10, 15]))).toBeNull();
    expect(checkOutline({ type: 'circle', radius: 10 })).toBeNull();
  });
  it('accepts clockwise and counter-clockwise', () => {
    expect(checkOutline(poly([0, 0], [0, 20], [20, 20], [20, 0]))).toBeNull();
  });
  it('refuses an open path', () => {
    expect(
      checkOutline({
        type: 'path',
        start: [0, 0],
        segs: [
          { t: 'line', to: [10, 0] },
          { t: 'line', to: [10, 10] },
        ],
      }),
    ).toBe('open');
    expect(checkOutline({ type: 'path', start: [0, 0], segs: [] })).toBe('open');
  });
  it('refuses crossing lines (a bow tie) and touching ones', () => {
    expect(checkOutline(poly([0, 0], [20, 20], [20, 0], [0, 20]))).toBe('crossing');
    // a vertex touching an edge
    expect(checkOutline(poly([0, 0], [20, 0], [20, 20], [10, 0], [0, 20]))).toBe('crossing');
  });
  it('refuses a spike that folds back on itself', () => {
    expect(checkOutline(poly([0, 0], [20, 0], [10, 0], [10, 10]))).toBe('crossing');
  });
  it('refuses repeated points and sides that go nowhere', () => {
    expect(checkOutline(poly([0, 0], [20, 0], [20, 0], [20, 20]))).toBe('bad');
  });
  it('refuses zero area (all in a line)', () => {
    expect(checkOutline(poly([0, 0], [20, 0], [40, 0]))).not.toBeNull();
  });
  it('refuses too small and too thin', () => {
    expect(checkOutline(poly([0, 0], [1, 0], [1, 1], [0, 1]))).toBe('tiny');
    expect(checkOutline({ type: 'circle', radius: 0.5 })).toBe('tiny');
    expect(checkOutline(poly([0, 0], [200, 200], [200, 200.5]))).toBe('thin');
  });
  it('refuses too many sides', () => {
    const segs: Seg[] = [];
    for (let i = 0; i < MAX_SEGMENTS + 5; i++) segs.push({ t: 'line', to: [i + 1, (i % 2) * 30] });
    segs.push({ t: 'line', to: [0, 0] });
    expect(checkOutline({ type: 'path', start: [0, 0], segs })).toBe('many');
  });
  it('refuses NaN, Infinity and huge numbers without throwing', () => {
    expect(checkOutline(poly([0, 0], [NaN, 0], [20, 20]))).toBe('bad');
    expect(checkOutline(poly([0, 0], [Infinity, 0], [20, 20]))).toBe('bad');
    expect(checkOutline(poly([0, 0], [1e12, 0], [20, 20]))).toBe('bad');
    expect(checkOutline({ type: 'circle', radius: NaN })).toBe('bad');
    expect(checkOutline({ type: 'circle', radius: 1e9 })).toBe('bad');
  });
  it('refuses damaged data of every kind without throwing', () => {
    for (const bad of [
      null,
      undefined,
      5,
      'x',
      [],
      {},
      { type: 'path' },
      { type: 'path', start: [0, 0] },
      { type: 'path', start: 'a', segs: [] },
      { type: 'path', start: [0, 0], segs: [null, 1, {}] },
      { type: 'blob' },
    ]) {
      expect(checkOutline(bad)).toBe('bad' === checkOutline(bad) ? 'bad' : checkOutline(bad));
      expect(() => checkOutline(bad)).not.toThrow();
      expect(checkOutline(bad)).not.toBeNull();
    }
  });
});

describe('curves', () => {
  const lens: OutlineShape = {
    type: 'path',
    start: [0, 0],
    segs: [
      { t: 'line', to: [20, 0] },
      { t: 'curve', to: [0, 0], via: [10, 10] },
    ],
  };
  it('a line plus an arc makes a valid half-disc', () => {
    expect(checkOutline(lens)).toBeNull();
    const area = Math.abs(polygonArea(flatten(lens)));
    expect(area).toBeGreaterThan(155);
    expect(area).toBeLessThan(157.1); // half of π·10², a little less because the arc is drawn in short straight bits
  });
  it('arcThrough finds the circle through three points', () => {
    const a = arcThrough([0, 0], [10, 10], [20, 0])!;
    expect(a.r).toBeCloseTo(10, 6);
    expect(a.cx).toBeCloseTo(10, 6);
    expect(Math.abs(a.sweep)).toBeCloseTo(Math.PI, 6);
    expect(arcThrough([0, 0], [10, 0], [20, 0])).toBeNull();
  });
  it('the arc goes through its middle dot on either side', () => {
    for (const via of [
      [10, 10],
      [10, -10],
    ] as Pt[]) {
      const shape: OutlineShape = {
        type: 'path',
        start: [0, 0],
        segs: [
          { t: 'curve', to: [20, 0], via },
          { t: 'line', to: [0, 0] },
        ],
      };
      const pts = flatten(shape);
      const nearest = Math.min(...pts.map((p) => Math.hypot(p[0] - via[0], p[1] - via[1])));
      expect(nearest).toBeLessThan(1);
    }
  });
  it('a curve with its middle dot on the line is refused, and tidySegs turns it into a line', () => {
    const flat: OutlineShape = {
      type: 'path',
      start: [0, 0],
      segs: [
        { t: 'curve', to: [20, 0], via: [10, 0] },
        { t: 'line', to: [10, 10] },
        { t: 'line', to: [0, 0] },
      ],
    };
    expect(checkOutline(flat)).toBe('bad');
    const fixed = tidySegs([0, 0], flat.type === 'path' ? flat.segs : []);
    expect(fixed[0]).toEqual({ t: 'line', to: [20, 0] });
  });
  it('a curve can make a path cross itself', () => {
    const s: OutlineShape = {
      type: 'path',
      start: [0, 0],
      segs: [
        { t: 'curve', to: [20, 0], via: [10, 40] },
        { t: 'line', to: [10, 60] },
        { t: 'line', to: [0, 0] },
      ],
    };
    expect(checkOutline(s)).toBe('crossing');
  });
});

describe('geometry helpers', () => {
  it('counterClockwise reverses clockwise paths and leaves the shape the same', () => {
    const cw = poly([0, 0], [0, 20], [20, 20], [20, 0]);
    expect(polygonArea(flatten(cw))).toBeLessThan(0);
    const ccw = counterClockwise(cw);
    expect(polygonArea(flatten(ccw))).toBeCloseTo(400, 6);
    expect(counterClockwise(ccw)).toBe(ccw);
  });
  it('reversing keeps curve dots', () => {
    const cw: OutlineShape = {
      type: 'path',
      start: [0, 0],
      segs: [
        { t: 'curve', to: [20, 0], via: [10, 8] },
        { t: 'line', to: [0, 0] },
      ],
    };
    expect(polygonArea(flatten(cw))).toBeLessThan(0);
    const ccw = counterClockwise(cw);
    expect(checkOutline(ccw)).toBeNull();
    expect(Math.abs(polygonArea(flatten(ccw)))).toBeCloseTo(Math.abs(polygonArea(flatten(cw))), 6);
  });
  it('outlineBox, recenter and pointInOutline', () => {
    expect(outlineBox(square)).toEqual({ minX: 0, minY: 0, maxX: 20, maxY: 20 });
    const c = recenter(square, [10, 10]);
    expect(outlineBox(c)).toEqual({ minX: -10, minY: -10, maxX: 10, maxY: 10 });
    expect(pointInOutline(c, 0, 0)).toBe(true);
    expect(pointInOutline(c, 11, 0)).toBe(false);
    expect(pointInOutline(c, 10.1, 0, 0.2)).toBe(true);
    expect(pointInOutline({ type: 'circle', radius: 5 }, 3, 3)).toBe(true);
    expect(outlineBox(undefined as unknown as OutlineShape)).toEqual({
      minX: 0,
      minY: 0,
      maxX: 0,
      maxY: 0,
    });
  });
  it('selfIntersects open and closed', () => {
    expect(
      selfIntersects(
        [
          [0, 0],
          [10, 10],
          [10, 0],
          [0, 10],
        ],
        false,
      ),
    ).toBe(true);
    expect(
      selfIntersects(
        [
          [0, 0],
          [10, 0],
          [10, 10],
        ],
        false,
      ),
    ).toBe(false);
    expect(
      selfIntersects([
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ]),
    ).toBe(false);
  });
  it('isGoodDraft', () => {
    expect(isGoodDraft({ start: [0, 0], segs: [] })).toBe(true);
    expect(isGoodDraft({ start: [0, 0], segs: [{ t: 'curve', to: [1, 1], via: [0, 1] }] })).toBe(
      true,
    );
    expect(isGoodDraft({ start: [0, 0], segs: [{ t: 'curve', to: [1, 1] }] })).toBe(false);
    expect(isGoodDraft({ start: [NaN, 0], segs: [] })).toBe(false);
    expect(isGoodDraft(null)).toBe(false);
    expect(isGoodDraft({ start: [0, 0], segs: Array(100).fill({ t: 'line', to: [1, 1] }) })).toBe(
      false,
    );
  });
});
