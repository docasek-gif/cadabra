// Builders for fillets, chamfers and shells in tests: pick edges and faces the way the screen
// does (from the part as it is just before the new feature), by saying what they look like.
import { partTopo } from '../../src/engine/core';
import type { FeatureTree } from '../../src/model/featureTree';
import {
  makeEdgeRef,
  makeFaceRef,
  type PartEdge,
  type PartFace,
  type PartTopo,
} from '../../src/model/partRefs';
import { sourceSurfaces } from '../../src/model/partSources';
import { insertItem } from '../../src/model/teenTree';
import type { EdgeRef, FaceRef, V3 } from '../../src/model/teenTypes';

export function topoOf(t: FeatureTree): PartTopo {
  const r = partTopo(t);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  if (!r.part) throw new Error('no part');
  return r.part.topo;
}

export const mid = (e: PartEdge): V3 => e.pts[(e.pts.length - 1) / 2]!;
const close = (a: number, b: number) => Math.abs(a - b) < 1e-3;

export type EdgeTest = (e: PartEdge) => boolean;
/** Every point at this height. */
export const atZ =
  (z: number): EdgeTest =>
  (e) =>
    e.pts.every((p) => close(p[2], z));
export const upright: EdgeTest = (e) =>
  e.k === 'line' && close(e.pts[0]![0], mid(e)[0]) && close(e.pts[0]![1], mid(e)[1]);
export const round: EdgeTest = (e) => e.k === 'circle';
export const midAt =
  (x: number, y: number, z: number): EdgeTest =>
  (e) =>
    close(mid(e)[0], x) && close(mid(e)[1], y) && close(mid(e)[2], z);
export const and =
  (...tests: EdgeTest[]): EdgeTest =>
  (e) =>
    tests.every((t) => t(e));

export function pickEdges(t: FeatureTree, test: EdgeTest): EdgeRef[] {
  const topo = topoOf(t);
  const src = sourceSurfaces(t);
  const out = topo.edges.flatMap((e, i) =>
    !e.smooth && test(e) ? [makeEdgeRef(topo, i, src)] : [],
  );
  if (out.length === 0) throw new Error('no edge like that');
  return out;
}

export function pickFaces(t: FeatureTree, test: (f: PartFace, i: number) => boolean): FaceRef[] {
  const topo = topoOf(t);
  const src = sourceSurfaces(t);
  const out = topo.faces.flatMap((f, i) => {
    const r = test(f, i) ? makeFaceRef(topo, i, src) : null;
    return r ? [r] : [];
  });
  if (out.length === 0) throw new Error('no face like that');
  return out;
}

/** Flat faces looking this way (and at this distance, when given). */
export const facing =
  (n: V3, d?: number) =>
  (f: PartFace): boolean =>
    f.surf.t === 'plane' &&
    f.surf.n.every((c, i) => close(c, n[i]!)) &&
    (d === undefined || close(f.surf.d, d));
export const facingUp = (z?: number) => facing([0, 0, 1], z);

export const fillet = (
  t: FeatureTree,
  test: EdgeTest,
  r: number,
  id = 'f1',
  name = 'Fillet 1',
): FeatureTree => insertItem(t, { id, kind: 'fillet', name, edges: pickEdges(t, test), r });
export const chamfer = (
  t: FeatureTree,
  test: EdgeTest,
  d: number,
  id = 'ch1',
  name = 'Chamfer 1',
): FeatureTree => insertItem(t, { id, kind: 'chamfer', name, edges: pickEdges(t, test), d });
export const shell = (
  tree: FeatureTree,
  test: (f: PartFace, i: number) => boolean,
  t: number,
  id = 'sh1',
  name = 'Shell 1',
): FeatureTree => insertItem(tree, { id, kind: 'shell', name, faces: pickFaces(tree, test), t });
