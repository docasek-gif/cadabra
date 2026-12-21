// Builders for holes, patterns and mirrors in tests: faces are picked the way the screen does.
import type { FeatureTree } from '../../src/model/featureTree';
import type { PartFace } from '../../src/model/partRefs';
import { BASE_PLANES } from '../../src/model/sketchGeom';
import { insertItem } from '../../src/model/teenTree';
import type {
  CircularItem,
  HoleItem,
  MirrorItem,
  PatternItem,
  RowStep,
  Toward,
  V3,
} from '../../src/model/teenTypes';
import { facingUp, pickFaces } from './edits';
import { extrude, rectSketch, teenTree } from './teen';

/** A w × h × d mm block with one corner on the origin. */
export const block = (w = 40, h = 30, d = 10): FeatureTree =>
  teenTree(rectSketch('s1', w, h), extrude('x1', 's1', d));

export const hole = (
  t: FeatureTree,
  at: [number, number][],
  more: Partial<HoleItem> = {},
  face: (f: PartFace, i: number) => boolean = facingUp(),
): FeatureTree =>
  insertItem(t, {
    id: 'h1',
    kind: 'hole',
    name: 'Hole 1',
    face: pickFaces(t, face)[0]!,
    at: at.map(([x, y], i) => ({ id: `${i + 1}`, x, y })),
    d: 4,
    depth: 5,
    through: true,
    ...more,
  });

export const row = (to: Toward, n: number, gap: number): RowStep => ({ to, n, gap });

export const pattern = (
  t: FeatureTree,
  of: string[],
  a: RowStep,
  b?: RowStep,
  more: Partial<PatternItem> = {},
): FeatureTree =>
  insertItem(t, {
    id: 'p1',
    kind: 'pattern',
    name: 'Pattern 1',
    of,
    a,
    ...(b ? { b } : {}),
    ...more,
  });

export const circular = (
  t: FeatureTree,
  of: string[],
  n: number,
  o: V3,
  more: Partial<CircularItem> = {},
): FeatureTree =>
  insertItem(t, {
    id: 'o1',
    kind: 'circular',
    name: 'Circular pattern 1',
    of,
    axis: { o, x: [0, 0, 1] },
    n,
    angle: 360,
    ...more,
  });

export const mirror = (
  t: FeatureTree,
  of: string[],
  plane: MirrorItem['plane'] | keyof typeof BASE_PLANES,
  more: Partial<MirrorItem> = {},
): FeatureTree =>
  insertItem(t, {
    id: 'm1',
    kind: 'mirror',
    name: 'Mirror 1',
    of,
    plane: typeof plane === 'string' ? { base: plane } : plane,
    ...more,
  });
