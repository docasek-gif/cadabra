// Milestone 9: reads the faces and edges of a kernel shape as plain numbers (partRefs.ts finds
// picked edges and faces in them). The kernel's own edges and faces come along, in the same
// order, for the operation itself; free them with `free()`.
import { getOC, type Edge, type Face, type Shape3D, type Vector } from 'replicad';
import { add3, dot, scale3, sub3, unit3 } from '../model/sketchGeom';
import type { Surface } from '../model/partSources';
import type { PartEdge, PartTopo } from '../model/partRefs';
import type { V3 } from '../model/teenTypes';

/** The same mesh the screen shows (core.ts), so picking and checking see what is drawn. */
export const MESH_OPTIONS = { tolerance: 0.05, angularTolerance: 0.2 };

/** Two faces within about 1° of each other at an edge run smoothly into each other. */
const SMOOTH = Math.cos((1 * Math.PI) / 180);
const LINE_POINTS = 3;
const CURVE_POINTS = 49;

interface Xyz {
  X(): number;
  Y(): number;
  Z(): number;
  delete(): void;
}

function take(v: Vector): V3 {
  const t = v.toTuple() as V3;
  v.delete();
  return t;
}
function takeXyz(p: Xyz): V3 {
  const t: V3 = [p.X(), p.Y(), p.Z()];
  p.delete();
  return t;
}

function readSurface(face: Face): Surface {
  const type = face.geomType;
  if (type !== 'PLANE' && type !== 'CYLINDRE') return { t: 'other' };
  const n = unit3(take(face.normalAt())); // out of the material
  if (!n) return { t: 'other' };
  const oc = getOC();
  const adaptor = new oc.BRepAdaptor_Surface(face.wrapped, true);
  try {
    if (type === 'PLANE') {
      const plane = adaptor.Plane();
      const at = takeXyz(plane.Location() as unknown as Xyz);
      plane.delete();
      return { t: 'plane', n, d: dot(n, at) };
    }
    const cyl = adaptor.Cylinder();
    const axis = cyl.Axis();
    const c = takeXyz(axis.Location() as unknown as Xyz);
    const x = takeXyz(axis.Direction() as unknown as Xyz);
    const r = cyl.Radius();
    axis.delete();
    cyl.delete();
    // normalAt() is taken at the middle of the face; does it face away from the axis there?
    const mid = take(face.pointOnSurface(0.5, 0.5));
    const foot = add3(c, scale3(x, dot(sub3(mid, c), x)));
    return { t: 'tube', c, x, r, o: dot(n, sub3(mid, foot)) > 0 ? 1 : -1 };
  } finally {
    adaptor.delete();
  }
}

function circleAxis(edge: Edge): V3 | undefined {
  // Two directions across the circle's plane are enough: the tangents at 0 and a bit later.
  const a = take(edge.tangentAt(0));
  const b = take(edge.tangentAt(0.2));
  const x = unit3([
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ]);
  return x ?? undefined;
}

export interface KernelTopo {
  topo: PartTopo;
  edges: Edge[];
  faces: Face[];
  free: () => void;
}

export function readTopo(shape: Shape3D): KernelTopo {
  const faces = shape.faces;
  const all: { edge: Edge; f: number[] }[] = [];
  const byHash = new Map<number, number[]>();
  const kept: Edge[] = [];
  const free = () => {
    faces.forEach((f) => f.delete());
    all.forEach((e) => e.edge.delete());
  };
  try {
    faces.forEach((face, fi) => {
      for (const edge of face.edges) {
        const h = edge.hashCode;
        const same = byHash.get(h)?.find((i) => all[i]!.edge.isSame(edge));
        if (same !== undefined) {
          all[same]!.f.push(fi);
          edge.delete();
          continue;
        }
        byHash.set(h, [...(byHash.get(h) ?? []), all.length]);
        all.push({ edge, f: [fi] });
      }
    });
    const edges: PartEdge[] = [];
    for (const { edge, f } of all) {
      // A tube's seam or a cone's tip belongs to one face only: not an edge of the part.
      if (f.length !== 2) continue;
      const type = edge.geomType;
      const k = type === 'LINE' ? 'line' : type === 'CIRCLE' ? 'circle' : 'curve';
      const count = k === 'line' ? LINE_POINTS : CURVE_POINTS;
      const pts: V3[] = [];
      for (let i = 0; i < count; i++) pts.push(take(edge.pointAt(i / (count - 1))));
      const mid = pts[(count - 1) / 2]!;
      const n0 = unit3(take(faces[f[0]!]!.normalAt(mid)));
      const n1 = unit3(take(faces[f[1]!]!.normalAt(mid)));
      if (!n0 || !n1) continue;
      const x = k === 'circle' ? circleAxis(edge) : undefined;
      edges.push({
        k: k === 'circle' && !x ? 'curve' : k,
        pts,
        ...(x ? { x } : {}),
        f: [f[0]!, f[1]!],
        n: [n0, n1],
        smooth: dot(n0, n1) > SMOOTH,
      });
      kept.push(edge);
    }
    const m = shape.mesh(MESH_OPTIONS);
    return {
      topo: {
        faces: faces.map((f) => ({ surf: readSurface(f) })),
        edges,
        mesh: {
          vertices: Float32Array.from(m.vertices),
          normals: Float32Array.from(m.normals),
          triangles: Uint32Array.from(m.triangles),
          faces: Uint32Array.from(m.faceGroups.flatMap((g) => [g.start, g.count])),
        },
      },
      edges: kept,
      faces,
      free,
    };
  } catch (e) {
    free();
    throw e;
  }
}
