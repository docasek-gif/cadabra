import { describe, expect, it } from 'vitest';
import {
  box,
  emptyTree,
  type FeatureTree,
  type OutlineFeature,
  type Pt,
} from '../../src/model/featureTree';
import { checkOutline } from '../../src/model/outline';
import {
  addCircle,
  closeDraft,
  defaultVia,
  eraseNode,
  moveNode,
  moveVia,
  startOver,
  tapDraw,
} from '../../src/workspace/drawActions';

const CLOSE = 8;
function draw(pts: Pt[], tool: 'line' | 'curve' = 'line', start: FeatureTree = emptyTree()) {
  let t = start;
  let last = tapDraw(t, pts[0]!, tool, 'in', CLOSE);
  t = last.tree;
  for (const p of pts.slice(1)) {
    last = tapDraw(t, p, tool, 'in', CLOSE);
    t = last.tree;
  }
  return { tree: t, last };
}

describe('tapDraw', () => {
  it('the first tap is a dot, snapped to quarter inches', () => {
    const { tree } = draw([[10, 10]]);
    expect(tree.draft).toEqual({ start: [12.7, 12.7], segs: [] });
  });
  it('mm mode snaps to whole mm', () => {
    const r = tapDraw(emptyTree(), [10.4, 10.6], 'line', 'mm', CLOSE);
    expect(r.tree.draft!.start).toEqual([10, 11]);
  });
  it('tapping the first dot closes the shape into a normal feature', () => {
    const { tree, last } = draw([
      [-30, -30],
      [30, -30],
      [0, 30],
      [-30, -30],
    ]);
    expect(last.created).toBeDefined();
    expect(last.note?.good).toBe(true);
    expect(tree.draft).toBeUndefined();
    expect(tree.features).toHaveLength(1);
    const f = tree.features[0] as OutlineFeature;
    expect(f.kind).toBe('outline');
    expect(f.mode).toBe('solid');
    expect(checkOutline(f.shape)).toBeNull();
    expect(f.height).toBeCloseTo(12.7);
    expect(f.position.z).toBe(0);
  });
  it('the shape is centered on its position, which is where it was drawn', () => {
    const { tree } = draw([
      [100, 50],
      [140, 50],
      [140, 90],
      [100, 90],
      [100, 50],
    ]);
    const f = tree.features[0] as OutlineFeature;
    expect(f.position.x).toBeGreaterThan(110);
    expect(f.position.x).toBeLessThan(130);
    if (f.shape.type !== 'path') throw new Error('path expected');
    const xs = [f.shape.start[0], ...f.shape.segs.map((s) => s.to[0])];
    expect(Math.abs(Math.max(...xs) + Math.min(...xs))).toBeLessThan(1); // position is a whole mm
  });
  it('a clockwise drawing is turned counter-clockwise', () => {
    const { tree } = draw([
      [-30, -30],
      [-30, 30],
      [30, 30],
      [30, -30],
      [-30, -30],
    ]);
    const f = tree.features[0] as OutlineFeature;
    expect(checkOutline(f.shape)).toBeNull();
  });
  it('tapping the same dot twice is ignored with a note', () => {
    const a = tapDraw(emptyTree(), [0, 0], 'line', 'in', CLOSE);
    const b = tapDraw(a.tree, [25.4, 0], 'line', 'in', CLOSE);
    const c = tapDraw(b.tree, [25.4, 0], 'line', 'in', CLOSE);
    expect(c.tree).toBe(b.tree);
    expect(c.note?.text).toMatch(/already a dot/);
    // also an older dot
    const d = tapDraw(b.tree, [25.4, 25.4], 'line', 'in', CLOSE).tree;
    const e = tapDraw(d, [25.4, 0], 'line', 'in', CLOSE);
    expect(e.tree).toBe(d);
  });
  it('tapping the start with only one side drawn does nothing harmful', () => {
    const a = tapDraw(emptyTree(), [0, 0], 'line', 'in', CLOSE);
    const b = tapDraw(a.tree, [0, 0], 'line', 'in', CLOSE);
    expect(b.tree).toBe(a.tree);
    const c = tapDraw(a.tree, [25.4, 0], 'line', 'in', CLOSE).tree;
    const d = tapDraw(c, [0, 0], 'line', 'in', CLOSE); // two sides on the same line: no area
    expect(d.tree).toBe(c);
    expect(d.note).toBeDefined();
    expect(d.tree.features).toHaveLength(0);
  });
  it('refuses a side that crosses an earlier one, and keeps the drawing', () => {
    const { tree } = draw([
      [-38.1, -38.1],
      [38.1, 38.1],
      [38.1, -38.1],
    ]);
    const r = tapDraw(tree, [-38.1, 38.1], 'line', 'in', CLOSE);
    expect(r.tree).toBe(tree);
    expect(r.note?.text).toMatch(/cross/);
  });
  it('a tiny shape is refused with a friendly note, nothing changes', () => {
    const { last, tree } = draw(
      [
        [0, 0],
        [1, 0],
        [0, 1],
        [0, 0],
      ],
      'line',
    );
    // all snap to the same dot or collapse: no shape appears
    expect(tree.features).toHaveLength(0);
    expect(last.created).toBeUndefined();
  });
  it('closing with the curve tool makes the last side a curve', () => {
    const t = draw([
      [-30, -30],
      [30, -30],
      [30, 30],
    ]).tree;
    const r = tapDraw(t, [-30, -30], 'curve', 'in', CLOSE);
    expect(r.created).toBeDefined();
  });
  it('curves get a middle dot that is off the straight line', () => {
    const via = defaultVia([0, 0], [6.35, 0], 'in');
    expect(Math.abs(via[1])).toBeGreaterThan(0.5);
  });
  it('limits the number of sides', () => {
    let t = tapDraw(emptyTree(), [-100, -100], 'line', 'in', 1).tree;
    let refused = 0;
    // a zig-zag that never closes
    for (let i = 0; i < 80; i++) {
      const p: Pt = [
        -100 + (i % 2 ? 6.35 : 12.7) * 0 + i * 2.5,
        i % 2 ? -100 + 6.35 * (i % 5) : 100 - 6.35 * (i % 4),
      ];
      const r = tapDraw(t, p, 'line', 'in', 1);
      if (r.tree === t) refused++;
      t = r.tree;
    }
    expect(t.draft!.segs.length).toBeLessThanOrEqual(60);
    expect(refused).toBeGreaterThan(0);
  });
});

describe('circle', () => {
  it('makes a circle outline at the middle dot', () => {
    const r = addCircle(emptyTree(), [12.7, 6.35], [38.1, 6.35], 'in');
    const f = r.tree.features[0] as OutlineFeature;
    expect(f.shape).toEqual({ type: 'circle', radius: 25.4 });
    expect(f.position).toEqual({ x: 12.7, y: 6.35, z: 0 });
  });
  it('too tiny a circle is refused', () => {
    const r = addCircle(emptyTree(), [0, 0], [1, 0], 'in');
    expect(r.tree.features).toHaveLength(0);
    expect(r.note?.text).toMatch(/too small/);
  });
  it('a circle while a path is half drawn is refused, nothing is lost', () => {
    const { tree } = draw([
      [0, 0],
      [25.4, 0],
    ]);
    const r = addCircle(tree, [0, 0], [25.4, 0], 'in');
    expect(r.tree).toBe(tree);
    expect(r.note?.text).toMatch(/Start over/);
  });
  it('a lone first dot is replaced by the circle', () => {
    const { tree } = draw([[0, 0]]);
    const r = addCircle(tree, [0, 0], [25.4, 0], 'in');
    expect(r.tree.features).toHaveLength(1);
    expect(r.tree.draft).toBeUndefined();
  });
});

describe('editing a drawing in progress', () => {
  const four = () =>
    draw([
      [-38.1, -38.1],
      [38.1, -38.1],
      [38.1, 38.1],
      [-38.1, 38.1],
    ]).tree;
  it('erase the last dot, the first dot and a middle dot', () => {
    expect(eraseNode(four(), 3).draft!.segs).toHaveLength(2);
    const first = eraseNode(four(), 0).draft!;
    expect(first.start[0]).toBeCloseTo(38.1, 6);
    expect(first.start[1]).toBeCloseTo(-38.1, 6);
    expect(first.segs).toHaveLength(2);
    const mid = eraseNode(four(), 1).draft!;
    expect(mid.segs).toHaveLength(2);
    expect(mid.segs[0]!.t).toBe('line');
    expect(mid.segs[0]!.to[0]).toBeCloseTo(38.1, 6);
    expect(mid.segs[0]!.to[1]).toBeCloseTo(38.1, 6);
  });
  it('erasing the only dot removes the drawing; bad indexes do nothing', () => {
    const one = draw([[0, 0]]).tree;
    expect(eraseNode(one, 0).draft).toBeUndefined();
    expect(eraseNode(four(), 9)).toEqual(four());
    expect(eraseNode(emptyTree(), 0)).toEqual(emptyTree());
  });
  it('move a dot: snapped, never onto another dot, never into a crossing', () => {
    const t = four();
    const moved = moveNode(t, 3, [-20, 40], 'in');
    expect(moved.draft!.segs[2]!.to[0]).toBeCloseTo(-19.05, 6);
    expect(moved.draft!.segs[2]!.to[1]).toBeCloseTo(38.1, 6);
    expect(moveNode(t, 3, [38.1, 38.1], 'in')).toBe(t); // onto another dot
    expect(moveNode(t, 3, [38.1, -38.1], 'in')).toBe(t);
    // dragging the last dot to a spot that makes the side cross another one
    expect(moveNode(t, 3, [0, -60], 'in')).toBe(t);
    expect(moveNode(t, 0, [-60, -38.1], 'in').draft!.start[0]).toBeCloseTo(-57.15, 6);
  });
  it('move the middle dot of a curve, but never flatten it', () => {
    const t = draw(
      [
        [-38.1, -38.1],
        [38.1, -38.1],
      ],
      'curve',
    ).tree;
    const seg = t.draft!.segs[0]!;
    expect(seg.t).toBe('curve');
    const m = moveVia(t, 0, [0, -50], 'in');
    const via = (m.draft!.segs[0] as { via: Pt }).via;
    expect(via[0]).toBeCloseTo(0, 6);
    expect(via[1]).toBeCloseTo(-50.8, 6);
    expect(moveVia(t, 0, [0, -38.1], 'in')).toBe(t); // on the straight line
    expect(moveVia(t, 5, [0, 0], 'in')).toBe(t);
  });
  it('start over forgets the drawing and the shape made from it', () => {
    const closed = draw([
      [-30, -30],
      [30, -30],
      [0, 30],
      [-30, -30],
    ]);
    const id = closed.last.created!;
    const t = startOver(closed.tree, id);
    expect(t.features).toHaveLength(0);
    expect(startOver(four(), null).draft).toBeUndefined();
    const withBox: FeatureTree = { ...four(), features: [box({ id: 'b' })] };
    expect(startOver(withBox, null).features).toHaveLength(1);
  });
  it('closeDraft refuses open or crossing paths and leaves the tree alone', () => {
    const t = draw([
      [-38.1, -38.1],
      [38.1, 38.1],
      [38.1, -38.1],
    ]).tree;
    const r = closeDraft(t, [
      ...t.draft!.segs,
      { t: 'line', to: [-38.1, 38.1] },
      { t: 'line', to: [-38.1, -38.1] },
    ]);
    expect(r.tree).toBe(t);
    expect(r.note?.text).toMatch(/cross/);
    expect(closeDraft(emptyTree(), []).tree.features).toHaveLength(0);
  });
});
