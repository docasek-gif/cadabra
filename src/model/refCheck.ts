// Milestone 9: is a remembered edge or face, as read from a file, usable at all? (partRefs.ts
// makes them and finds them again.)
import { len3 } from './sketchGeom';
import type { EdgeRef, EdgeSide, FaceRef, SurfaceSource, V3 } from './teenTypes';

const isV3 = (v: unknown): v is V3 =>
  Array.isArray(v) && v.length === 3 && v.every((c) => Number.isFinite(c) && Math.abs(c) < 1e5);
const isDir = (v: unknown): v is V3 => isV3(v) && Math.abs(len3(v) - 1) < 1e-3;
const sourcesOk = (s: unknown): boolean =>
  s === undefined ||
  (Array.isArray(s) &&
    s.length <= 8 &&
    s.every(
      (x: Partial<SurfaceSource> | null) =>
        !!x && typeof x.i === 'string' && typeof x.p === 'string' && (x.o === 1 || x.o === -1),
    ));
const sideOk = (s: unknown): boolean => {
  const side = s as Partial<EdgeSide> | null;
  return !!side && isDir(side.n) && sourcesOk(side.s);
};

export function edgeRefOk(ref: unknown): ref is EdgeRef {
  const r = ref as Partial<EdgeRef> | null;
  if (!r || typeof r !== 'object') return false;
  if (r.k !== 'line' && r.k !== 'circle' && r.k !== 'curve') return false;
  if (!isV3(r.a) || !isV3(r.m) || !isV3(r.b)) return false;
  if (r.k === 'circle' && !isDir(r.x)) return false;
  return Array.isArray(r.f) && r.f.length === 2 && r.f.every(sideOk);
}

export function faceRefOk(ref: unknown): ref is FaceRef {
  const r = ref as Partial<FaceRef> | null;
  return !!r && typeof r === 'object' && isV3(r.p) && isDir(r.n) && sourcesOk(r.s);
}
