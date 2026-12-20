// What the drawing screen does to the feature tree. Like actions.ts, every function takes a
// tree and returns a new one, so each step is one undo step and is saved like any change.
//
// A drawing in progress lives in `tree.draft` (an open path). Closing it turns it into an
// outline shape in the same step, so undoing that step brings the open drawing back.
import {
  outline,
  type Draft,
  type FeatureTree,
  type OutlineShape,
  type Pt,
  type Seg,
} from '../model/featureTree';
import { snapLength } from '../model/geometry';
import {
  MAX_SEGMENTS,
  MIN_OUTLINE_MM,
  OUTLINE_MESSAGES,
  SAME_POINT_MM,
  boxCenter,
  bounds2,
  checkOutline,
  counterClockwise,
  dist,
  draftNodes,
  flatten,
  flattenOpen,
  lastPoint,
  recenter,
  selfIntersects,
  tidySegs,
} from '../model/outline';
import { MM_PER_INCH } from '../model/units';
import type { Unit } from '../state/settings';
import { removeShape, uniqueName } from './actions';

export type DrawTool = 'line' | 'curve' | 'circle' | 'erase';

export const DEFAULT_PULL_MM = MM_PER_INCH / 2; // ½ in
export const DRAW_COLOR = 'blue';

/** A friendly note shown on the drawing (not an error). */
export interface DrawResult {
  tree: FeatureTree;
  /** Something to tell the child, if anything. `good` = a happy note, otherwise a hint. */
  note?: { text: string; good?: boolean };
  /** The shape that was just made (the drawing closed or a circle was placed). */
  created?: string;
}

export const NOTES = {
  closed: 'Shape closed! Now pull it up.',
  samePoint: 'There is already a dot there. Tap somewhere new.',
  tooMany: OUTLINE_MESSAGES.many,
  circleFirst: 'A circle is its own shape. Tap Start over to draw one.',
  circleTiny: OUTLINE_MESSAGES.tiny,
  offCanvas: 'Draw inside the box.',
  crossing: 'That line would cross another one. Try a different spot.',
} as const;

const snapPt = (p: Pt, unit: Unit): Pt => [snapLength(p[0], unit), snapLength(p[1], unit)];

function withDraft(tree: FeatureTree, draft: Draft | null): FeatureTree {
  const { draft: _old, ...rest } = tree;
  void _old;
  return draft ? { ...rest, draft } : rest;
}

/** Where a new curve's middle dot starts: a gentle bulge to the left of the way you're going. */
export function defaultVia(a: Pt, b: Pt, unit: Unit, side: 1 | -1 = 1): Pt {
  const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const len = dist(a, b);
  if (len === 0) return mid;
  const nx = (-(b[1] - a[1]) / len) * side;
  const ny = ((b[0] - a[0]) / len) * side;
  const bulge = len * 0.3;
  const raw: Pt = [mid[0] + nx * bulge, mid[1] + ny * bulge];
  const snapped = snapPt(raw, unit);
  // Snapping must not flatten the curve into a line; if it would, keep the exact spot.
  const off =
    Math.abs((b[0] - a[0]) * (a[1] - snapped[1]) - (a[0] - snapped[0]) * (b[1] - a[1])) / len;
  return off >= 0.5 ? snapped : raw;
}

/** Does this open drawing cross (or touch) itself? */
export function draftCrosses(d: Draft): boolean {
  const pts = flattenOpen(d);
  const n = pts.length;
  if (n < 3) return false;
  return selfIntersects(pts, false);
}

/**
 * The child tapped the drawing area with the Line or Curve tool.
 * First tap = the first dot. Later taps add a side. A tap near the first dot closes the shape.
 */
export function tapDraw(
  tree: FeatureTree,
  rawPt: Pt,
  tool: 'line' | 'curve',
  unit: Unit,
  closeRadius: number,
): DrawResult {
  const pt = snapPt(rawPt, unit);
  const d = tree.draft;
  if (!d) return { tree: withDraft(tree, { start: pt, segs: [] }) };

  const last = lastPoint(d);
  const nodes = draftNodes(d);
  const nearStart = dist(rawPt, d.start) <= closeRadius || dist(pt, d.start) <= SAME_POINT_MM;

  if (nearStart && d.segs.length >= 1) {
    if (tool === 'line') return closeDraft(tree, [...d.segs, { t: 'line', to: d.start }]);
    // A curve bends to the left of the way you are going; if that makes a mess, try the other way.
    let refused: DrawResult | null = null;
    for (const side of [1, -1] as const) {
      const seg: Seg = { t: 'curve', to: d.start, via: defaultVia(last, d.start, unit, side) };
      const r = closeDraft(tree, [...d.segs, seg]);
      if (r.created) return r;
      refused ??= r;
    }
    return refused!;
  }
  if (dist(pt, last) <= SAME_POINT_MM || nodes.some((n) => dist(n, pt) <= SAME_POINT_MM)) {
    return { tree, note: { text: NOTES.samePoint } };
  }
  if (d.segs.length >= MAX_SEGMENTS - 1) return { tree, note: { text: NOTES.tooMany } };

  const tries: Seg[] =
    tool === 'curve'
      ? [1, -1].map((side) => ({
          t: 'curve' as const,
          to: pt,
          via: defaultVia(last, pt, unit, side as 1 | -1),
        }))
      : [{ t: 'line', to: pt }];
  for (const seg of tries) {
    const next: Draft = { start: d.start, segs: [...d.segs, seg] };
    if (!draftCrosses(next)) return { tree: withDraft(tree, next) };
  }
  return { tree, note: { text: NOTES.crossing } };
}

/** Turn the finished sides into a shape (or explain why not). The tree only changes on success. */
export function closeDraft(tree: FeatureTree, segs: Seg[]): DrawResult {
  const d = tree.draft;
  if (!d) return { tree };
  const tidy = tidySegs(d.start, segs);
  const raw: OutlineShape = { type: 'path', start: d.start, segs: tidy };
  const problem = checkOutline(raw);
  if (problem) return { tree, note: { text: OUTLINE_MESSAGES[problem] } };

  const shape = counterClockwise(raw);
  const box = bounds2(flatten(shape));
  const centre = boxCenter(box);
  const unit: Unit = 'mm'; // the position is only rounded to a whole mm
  const position = { x: snapLength(centre[0], unit), y: snapLength(centre[1], unit), z: 0 };
  const local = recenter(shape, [position.x, position.y]);
  const f = outline({
    name: uniqueName(tree, 'Drawing'),
    color: DRAW_COLOR,
    position,
    shape: local,
    height: DEFAULT_PULL_MM,
  });
  return {
    tree: withDraft({ ...tree, features: [...tree.features, f] }, null),
    note: { text: NOTES.closed, good: true },
    created: f.id,
  };
}

/** A circle: its middle and a point on its edge (both snapped to the grid). */
export function addCircle(tree: FeatureTree, center: Pt, edge: Pt, unit: Unit): DrawResult {
  if (tree.draft && tree.draft.segs.length > 0) {
    return { tree, note: { text: NOTES.circleFirst } };
  }
  const c = snapPt(center, unit);
  const r = snapLength(dist(c, snapPt(edge, unit)), unit);
  const shape: OutlineShape = { type: 'circle', radius: r };
  if (r * 2 < MIN_OUTLINE_MM) return { tree, note: { text: NOTES.circleTiny } };
  const problem = checkOutline(shape);
  if (problem) return { tree, note: { text: OUTLINE_MESSAGES[problem] } };
  const f = outline({
    name: uniqueName(tree, 'Drawing'),
    color: DRAW_COLOR,
    position: { x: c[0], y: c[1], z: 0 },
    shape,
    height: DEFAULT_PULL_MM,
  });
  return {
    tree: withDraft({ ...tree, features: [...tree.features, f] }, null),
    note: { text: NOTES.closed, good: true },
    created: f.id,
  };
}

/** Rub out one dot: its two sides become one straight side. */
export function eraseNode(tree: FeatureTree, index: number): FeatureTree {
  const d = tree.draft;
  if (!d || index < 0 || index > d.segs.length) return tree;
  if (d.segs.length === 0) return withDraft(tree, null);
  if (index === d.segs.length) {
    return withDraft(tree, { start: d.start, segs: d.segs.slice(0, -1) });
  }
  if (index === 0) {
    return withDraft(tree, { start: d.segs[0]!.to, segs: d.segs.slice(1) });
  }
  const segs = [...d.segs];
  segs.splice(index - 1, 2, { t: 'line', to: d.segs[index]!.to });
  return withDraft(tree, { start: d.start, segs: tidySegs(d.start, segs) });
}

/** Drag a dot to a new spot (snapped). Ignored if it would land on another dot. */
export function moveNode(tree: FeatureTree, index: number, rawPt: Pt, unit: Unit): FeatureTree {
  const d = tree.draft;
  if (!d || index < 0 || index > d.segs.length) return tree;
  const pt = snapPt(rawPt, unit);
  const nodes = draftNodes(d);
  if (nodes.some((n, i) => i !== index && dist(n, pt) <= SAME_POINT_MM)) return tree;
  const next: Draft = {
    start: index === 0 ? pt : d.start,
    segs: d.segs.map((s, i) => (i === index - 1 ? { ...s, to: pt } : s)),
  };
  if (draftCrosses(next)) return tree;
  return withDraft(tree, next);
}

/** Drag the middle dot of a curved side (snapped). Ignored if the side would go flat. */
export function moveVia(tree: FeatureTree, segIndex: number, rawPt: Pt, unit: Unit): FeatureTree {
  const d = tree.draft;
  const seg = d?.segs[segIndex];
  if (!d || !seg || seg.t !== 'curve') return tree;
  const from = segIndex === 0 ? d.start : d.segs[segIndex - 1]!.to;
  const pt = snapPt(rawPt, unit);
  const len = dist(from, seg.to);
  const off =
    Math.abs(
      (seg.to[0] - from[0]) * (from[1] - pt[1]) - (from[0] - pt[0]) * (seg.to[1] - from[1]),
    ) / (len || 1);
  if (off < 0.5) return tree;
  const next: Draft = {
    start: d.start,
    segs: d.segs.map((s, i) => (i === segIndex ? { ...seg, via: pt } : s)),
  };
  if (draftCrosses(next)) return tree;
  return withDraft(tree, next);
}

/** "Start this step over": forget the drawing in progress and the shape made from it. */
export function startOver(tree: FeatureTree, createdId: string | null): FeatureTree {
  const without = createdId ? removeShape(tree, createdId) : tree;
  return withDraft(without, null);
}
