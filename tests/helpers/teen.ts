// Small builders for teen parts in tests (the same edits the teen screen makes).
import { emptyTree, type FeatureTree } from '../../src/model/featureTree';
import { addCircle, addRect, newSketch, setDim, type EditResult } from '../../src/model/sketchEdit';
import { BASE_PLANES } from '../../src/model/sketchGeom';
import { insertItem } from '../../src/model/teenTree';
import {
  ORIGIN_ID,
  type CutItem,
  type ExtrudeItem,
  type PlaneRef,
  type RevolveItem,
  type SketchItem,
  type SketchPlane,
} from '../../src/model/teenTypes';

export function ok(r: EditResult): SketchItem {
  if (!r.ok) throw new Error(`refused: ${r.why}`);
  return r.sketch;
}

/** A w × h rectangle with one corner on the origin, fully sized. */
export function rectSketch(
  id: string,
  w: number,
  h: number,
  plane: SketchPlane = BASE_PLANES.top,
  on: PlaneRef = { base: 'top' },
  name = 'Sketch 1',
): SketchItem {
  let sk = ok(addRect(newSketch(id, name, plane, on), { id: ORIGIN_ID }, { at: [w / 2, h / 2] }));
  sk = ok(setDim(sk, { t: 'len', e: sk.entities[0]!.id }, w));
  sk = ok(setDim(sk, { t: 'len', e: sk.entities[1]!.id }, h));
  return sk;
}

/** A circle of radius r at (x, y), fully sized. */
export function circleSketch(
  id: string,
  x: number,
  y: number,
  r: number,
  plane: SketchPlane = BASE_PLANES.top,
  on: PlaneRef = { base: 'top' },
  name = 'Sketch 2',
): SketchItem {
  let sk = ok(addCircle(newSketch(id, name, plane, on), { at: [x, y] }, r));
  sk = ok(setDim(sk, { t: 'r', e: sk.entities[0]!.id }, r));
  if (x !== 0) sk = ok(setDim(sk, { t: 'dx', a: ORIGIN_ID, b: 'p1' }, Math.abs(x)));
  if (y !== 0) sk = ok(setDim(sk, { t: 'dy', a: ORIGIN_ID, b: 'p1' }, Math.abs(y)));
  return sk;
}

export const extrude = (
  id: string,
  sketch: string,
  depth: number,
  more: Partial<ExtrudeItem> = {},
): ExtrudeItem => ({
  id,
  kind: 'extrude',
  name: more.name ?? 'Extrude 1',
  sketch,
  depth,
  ...more,
});

export const cut = (id: string, sketch: string, more: Partial<CutItem> = {}): CutItem => ({
  id,
  kind: 'cut',
  name: more.name ?? 'Cut 1',
  sketch,
  depth: more.depth ?? 5,
  through: more.through ?? true,
  ...more,
});

export const revolve = (id: string, sketch: string, axis: string, angle = 360): RevolveItem => ({
  id,
  kind: 'revolve',
  name: 'Revolve 1',
  sketch,
  axis,
  angle,
});

/** A tree from a list of teen items, in order. */
export function teenTree(
  ...items: (SketchItem | ExtrudeItem | CutItem | RevolveItem)[]
): FeatureTree {
  let t = emptyTree();
  for (const x of items) t = insertItem(t, x);
  return t;
}

/** A 40 × 30 × 10 mm block with a 5 mm-radius hole through it at (20, 15). */
export function blockWithHole(): FeatureTree {
  const top = { o: [0, 0, 10], n: [0, 0, 1], x: [1, 0, 0] } as SketchPlane;
  return teenTree(
    rectSketch('s1', 40, 30),
    extrude('x1', 's1', 10),
    circleSketch('s2', 20, 15, 5, top, { face: 'top' }),
    cut('c1', 's2'),
  );
}
