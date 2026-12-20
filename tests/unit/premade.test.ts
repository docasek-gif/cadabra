import { describe, expect, it } from 'vitest';
import { emptyTree, type OutlineFeature, type Pt } from '../../src/model/featureTree';
import { bounds2, checkOutline, flatten, polygonArea } from '../../src/model/outline';
import {
  MAX_ACROSS_MM,
  PREMADE_KINDS,
  cornerCount,
  cornersToOutline,
  defaultSize,
  minAcross,
  premadeCorners,
  radiusForSide,
  sideForRadius,
  type PremadeKind,
} from '../../src/model/premade';
import { MM_PER_INCH } from '../../src/model/units';
import { commit, redo, startHistory, undo } from '../../src/project/history';
import { validateTree } from '../../src/model/validate';
import {
  NOTES,
  addCircle,
  placePremade,
  premadeHandle,
  premadeSizeAt,
  resizePremade,
  tapDraw,
} from '../../src/workspace/drawActions';

const polys: [PremadeKind, number][] = [
  ['triangle', 3],
  ['pentagon', 5],
  ['hexagon', 6],
  ['octagon', 8],
];

describe('premade shapes: geometry', () => {
  it('there are exactly six, in picker order', () => {
    expect(PREMADE_KINDS).toEqual([
      'triangle',
      'square',
      'rectangle',
      'pentagon',
      'hexagon',
      'octagon',
    ]);
  });

  it.each(polys)('%s is a regular polygon with %i equal sides and a flat bottom', (kind, n) => {
    const pts = premadeCorners(kind, { across: 50 });
    expect(pts).toHaveLength(n);
    expect(cornerCount(kind)).toBe(n);
    // flat bottom: the first two corners (bottom-left, bottom-right) are the lowest and level
    const low = Math.min(...pts.map((p) => p[1]));
    expect(pts[0]![1]).toBeCloseTo(low, 3);
    expect(pts[1]![1]).toBeCloseTo(low, 3);
    expect(pts[1]![0]).toBeGreaterThan(pts[0]![0]);
    // only the bottom edge is on the lowest line
    expect(pts.filter((p) => Math.abs(p[1] - low) < 1e-3)).toHaveLength(2);
    // equal sides
    const sides = pts.map((p, i) =>
      Math.hypot(p[0] - pts[(i + 1) % n]![0], p[1] - pts[(i + 1) % n]![1]),
    );
    for (const s of sides) expect(s).toBeCloseTo(sides[0]!, 3);
    // as wide as asked
    const b = bounds2(pts);
    expect(b.maxX - b.minX).toBeCloseTo(50, 3);
    // area of a regular polygon: n/2 · r² · sin(2π/n)
    const r = Math.hypot(...pts[0]!);
    expect(polygonArea(pts)).toBeCloseTo((n / 2) * r * r * Math.sin((2 * Math.PI) / n), 1);
    // counter-clockwise
    expect(polygonArea(pts)).toBeGreaterThan(0);
  });

  it('a hexagon sits on a flat side and a triangle has its point up', () => {
    const hex = premadeCorners('hexagon', { across: 40 });
    expect(hex[0]![1]).toBeCloseTo(hex[1]![1], 4);
    const tri = premadeCorners('triangle', { across: 30 });
    // equilateral: all sides 30
    expect(Math.hypot(tri[1]![0] - tri[0]![0], tri[1]![1] - tri[0]![1])).toBeCloseTo(30, 3);
    expect(Math.hypot(tri[2]![0] - tri[1]![0], tri[2]![1] - tri[1]![1])).toBeCloseTo(30, 3);
    expect(tri[2]![1]).toBeGreaterThan(tri[0]![1]); // apex above the base
    expect(tri[2]![0]).toBeCloseTo(0, 3);
  });

  it('square and rectangle are axis-aligned with the asked sizes', () => {
    const sq = premadeCorners('square', { across: 20 });
    expect(sq).toEqual([
      [-10, -10],
      [10, -10],
      [10, 10],
      [-10, 10],
    ]);
    const re = premadeCorners('rectangle', { across: 40, high: 10 });
    expect(re).toEqual([
      [-20, -5],
      [20, -5],
      [20, 5],
      [-20, 5],
    ]);
    // a rectangle with no height given is a square, not an error
    expect(premadeCorners('rectangle', { across: 8 })[2]).toEqual([4, 4]);
  });

  it('side and corner distance convert back and forth', () => {
    for (const [, n] of polys) expect(sideForRadius(n, radiusForSide(n, 12))).toBeCloseTo(12, 9);
  });

  it('cornersToOutline makes a closed path of lines only', () => {
    const o = cornersToOutline(premadeCorners('pentagon', { across: 30 }));
    expect(o.type).toBe('path');
    if (o.type !== 'path') return;
    expect(o.segs).toHaveLength(5);
    expect(o.segs.every((s) => s.t === 'line')).toBe(true);
    expect(o.segs.at(-1)!.to).toEqual(o.start);
  });
});

describe('premade shapes: placing in kid Draw', () => {
  it.each(PREMADE_KINDS.flatMap((k) => (['in', 'mm'] as const).map((u) => [k, u] as const)))(
    '%s at its default size (%s) becomes an ordinary closed, valid outline',
    (kind, unit) => {
      const r = placePremade(emptyTree(), kind, defaultSize(kind, unit), [0, 0], unit);
      expect(r.created).toBeDefined();
      expect(r.note).toEqual({ text: NOTES.shapePlaced, good: true });
      expect(r.tree.features).toHaveLength(1);
      const f = r.tree.features[0] as OutlineFeature;
      expect(f.kind).toBe('outline');
      expect(f.mode).toBe('solid');
      expect(f.height).toBeCloseTo(MM_PER_INCH / 2);
      expect(f.position.z).toBe(0);
      expect(f.shape.type).toBe('path');
      if (f.shape.type === 'path') expect(f.shape.segs.every((s) => s.t === 'line')).toBe(true);
      expect(checkOutline(f.shape)).toBeNull();
      expect(validateTree(r.tree)).toEqual([]);
      expect(r.tree.draft).toBeUndefined();
    },
  );

  it('every size the drag allows is accepted, in both units', () => {
    for (const unit of ['in', 'mm'] as const) {
      const lo = minAcross(unit);
      const step = unit === 'in' ? MM_PER_INCH / 4 : 1;
      for (const kind of PREMADE_KINDS) {
        for (let across = lo; across <= MAX_ACROSS_MM + 1e-9; across += step * 3) {
          const size = { across, high: kind === 'rectangle' ? lo : undefined };
          const r = placePremade(emptyTree(), kind, size, [0, 0], unit);
          expect(r.created, `${kind} ${across}`).toBeDefined();
        }
        for (const high of [lo, MAX_ACROSS_MM]) {
          const r = placePremade(emptyTree(), kind, { across: MAX_ACROSS_MM, high }, [0, 0], unit);
          expect(r.created, `${kind} max × ${high}`).toBeDefined();
        }
      }
    }
  });

  it('sizes below the minimum are refused with the friendly "too small" note', () => {
    for (const kind of PREMADE_KINDS) {
      const r = placePremade(emptyTree(), kind, { across: 3, high: 3 }, [0, 0], 'in');
      expect(r.created).toBeUndefined();
      expect(r.note?.text).toBe(NOTES.circleTiny);
      expect(r.tree.features).toHaveLength(0);
    }
    const tall = placePremade(emptyTree(), 'rectangle', { across: 50, high: 2 }, [0, 0], 'in');
    expect(tall.created).toBeUndefined();
    const big = placePremade(emptyTree(), 'hexagon', { across: MAX_ACROSS_MM + 5 }, [0, 0], 'in');
    expect(big.note?.text).toBe(NOTES.shapeBig);
  });

  it('is refused kindly while a path is in progress, and nothing is lost', () => {
    let t = emptyTree();
    t = tapDraw(t, [0, 0], 'line', 'in', 8).tree;
    t = tapDraw(t, [25.4, 0], 'line', 'in', 8).tree;
    const r = placePremade(t, 'hexagon', defaultSize('hexagon', 'in'), [0, 0], 'in');
    expect(r.tree).toBe(t); // the very same tree: untouched
    expect(r.created).toBeUndefined();
    expect(r.note).toEqual({ text: NOTES.shapeFirst });
    expect(r.tree.draft?.segs).toHaveLength(1);
    // the same rule as a circle
    expect(addCircle(t, [0, 0], [10, 0], 'in').note?.text).toBe(NOTES.circleFirst);
  });

  it('a lone first dot is simply replaced, like for a circle', () => {
    const t = tapDraw(emptyTree(), [0, 0], 'line', 'in', 8).tree;
    const r = placePremade(t, 'square', defaultSize('square', 'in'), [0, 0], 'in');
    expect(r.created).toBeDefined();
    expect(r.tree.draft).toBeUndefined();
  });

  it('can be placed away from the middle', () => {
    const r = placePremade(emptyTree(), 'square', { across: 25.4 }, [38.1, -25.4], 'in');
    const f = r.tree.features[0] as OutlineFeature;
    expect(f.position.x).toBe(38);
    expect(f.position.y).toBe(-25);
  });
});

describe('premade shapes: dragging to size', () => {
  it('snaps to quarter inches (in) or whole mm (mm)', () => {
    expect(premadeSizeAt('hexagon', [0, 0], [30, 0], 'in').across).toBeCloseTo(57.15, 3); // 2.375 in
    expect(premadeSizeAt('hexagon', [0, 0], [30.2, 4], 'in').across).toBeCloseTo(63.5, 3);
    expect(premadeSizeAt('hexagon', [0, 0], [30.4, 0], 'mm').across).toBe(61);
    // whatever it is, it is a whole number of quarter inches
    for (const x of [7, 11.9, 23.3, 41.1, 77]) {
      const a = premadeSizeAt('octagon', [0, 0], [x, 0], 'in').across / (MM_PER_INCH / 4);
      expect(a).toBeCloseTo(Math.round(a), 9);
    }
  });

  it('a square follows the larger distance, a rectangle both distances', () => {
    expect(premadeSizeAt('square', [0, 0], [10, 20], 'mm')).toEqual({ across: 40 });
    expect(premadeSizeAt('rectangle', [0, 0], [30, 10], 'mm')).toEqual({ across: 60, high: 20 });
  });

  it('is kept between the smallest and the biggest allowed', () => {
    expect(premadeSizeAt('triangle', [0, 0], [0, 0], 'in').across).toBeCloseTo(MM_PER_INCH / 4);
    expect(premadeSizeAt('triangle', [0, 0], [500, 0], 'in').across).toBeCloseTo(MAX_ACROSS_MM);
    expect(premadeSizeAt('rectangle', [0, 0], [0, 0], 'mm')).toEqual({ across: 5, high: 5 });
  });

  it('resizing keeps the same shape (same id), changes the size and stays valid', () => {
    const placed = placePremade(
      emptyTree(),
      'pentagon',
      defaultSize('pentagon', 'in'),
      [0, 0],
      'in',
    );
    const id = placed.created!;
    for (const across of [20, 63.5, 120, MAX_ACROSS_MM]) {
      const r = resizePremade(placed.tree, id, 'pentagon', { across }, [0, 0], 'in');
      expect(r.tree.features).toHaveLength(1);
      const f = r.tree.features[0] as OutlineFeature;
      expect(f.id).toBe(id);
      const b = bounds2(flatten(f.shape));
      expect(b.maxX - b.minX).toBeCloseTo(across, 2);
      expect(checkOutline(f.shape)).toBeNull();
      expect(validateTree(r.tree)).toEqual([]);
    }
    const tiny = resizePremade(placed.tree, id, 'pentagon', { across: 2 }, [0, 0], 'in');
    expect(tiny.tree).toBe(placed.tree);
    expect(tiny.note?.text).toBe(NOTES.circleTiny);
    // an unknown shape id changes nothing
    expect(resizePremade(placed.tree, 'nope', 'pentagon', { across: 50 }, [0, 0], 'in').tree).toBe(
      placed.tree,
    );
  });

  it('the size dot sits on the right edge (corner for square and rectangle)', () => {
    const sq = placePremade(emptyTree(), 'square', { across: 40 }, [0, 0], 'mm');
    const fs = sq.tree.features[0] as OutlineFeature;
    expect(premadeHandle(fs, 'square')).toEqual([20, 20]);
    const hex = placePremade(emptyTree(), 'hexagon', { across: 40 }, [0, 0], 'mm');
    const fh = hex.tree.features[0] as OutlineFeature;
    const h = premadeHandle(fh, 'hexagon');
    expect(h[0]).toBeCloseTo(20, 0);
    expect(h[1]).toBeCloseTo(0, 0);
  });
});

describe('premade shapes: undo', () => {
  it('placing is one undo step, and a whole resize drag is one more', () => {
    let h = startHistory(emptyTree());
    const placed = placePremade(h.present, 'hexagon', defaultSize('hexagon', 'in'), [0, 0], 'in');
    h = commit(h, placed.tree);
    const id = placed.created!;
    const start = h.present;
    // one drag = many moves with one key
    for (const across of [60, 70, 80, 90, 100]) {
      const r = resizePremade(h.present, id, 'hexagon', { across }, [0, 0] as Pt, 'in');
      h = commit(h, r.tree, 'draw-drag-1');
    }
    expect(h.past).toHaveLength(2);
    h = undo(h);
    expect(h.present).toEqual(start); // back to the placed size in one step
    h = undo(h);
    expect(h.present.features).toHaveLength(0); // and one more removes the shape
    h = redo(h);
    expect(h.present.features).toHaveLength(1);
  });
});
