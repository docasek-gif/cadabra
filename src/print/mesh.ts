// Getting a model ready for a printer: drop it flat on the bed, center it, join the
// points that sit in the same place, and make every triangle face outwards.
// Pure maths on number arrays (no kernel, no screen), so it is easy to test.

export interface TriMesh {
  vertices: Float32Array; // x, y, z for each point (mm)
  triangles: Uint32Array; // three point numbers per triangle
}

export interface BedVolume {
  x: number;
  y: number;
  z: number;
}

export interface Placed {
  mesh: TriMesh;
  /** Size of the model (mm). */
  size: { x: number; y: number; z: number };
}

/**
 * Move the model so its lowest point is on the bed (z = 0) and its middle is the
 * middle of the plate (x = bed.x / 2, y = bed.y / 2). Whatever the kid lifted or sank.
 */
export function placeOnBed(mesh: TriMesh, bed: BedVolume): Placed {
  const v = mesh.vertices;
  const n = v.length / 3;
  if (n === 0) return { mesh, size: { x: 0, y: 0, z: 0 } };
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = v[i * 3]!,
      y = v[i * 3 + 1]!,
      z = v[i * 3 + 2]!;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const dx = bed.x / 2 - (minX + maxX) / 2;
  const dy = bed.y / 2 - (minY + maxY) / 2;
  const dz = -minZ;
  const out = new Float32Array(v.length);
  for (let i = 0; i < n; i++) {
    out[i * 3] = v[i * 3]! + dx;
    out[i * 3 + 1] = v[i * 3 + 1]! + dy;
    out[i * 3 + 2] = Math.max(0, v[i * 3 + 2]! + dz); // never a hair below the bed
  }
  return {
    mesh: { vertices: out, triangles: mesh.triangles },
    size: { x: maxX - minX, y: maxY - minY, z: maxZ - minZ },
  };
}

/**
 * Join points that sit in the same place (the kernel gives every face its own copy
 * along shared edges, but a slicer wants one point per corner), and drop triangles
 * that collapsed to a line or a point.
 */
export function weld(mesh: TriMesh, grid = 1e-4): TriMesh {
  const v = mesh.vertices;
  const map = new Map<string, number>();
  const remap = new Uint32Array(v.length / 3);
  const kept: number[] = [];
  for (let i = 0; i < remap.length; i++) {
    const key = `${Math.round(v[i * 3]! / grid)},${Math.round(v[i * 3 + 1]! / grid)},${Math.round(v[i * 3 + 2]! / grid)}`;
    let id = map.get(key);
    if (id === undefined) {
      id = kept.length / 3;
      map.set(key, id);
      kept.push(v[i * 3]!, v[i * 3 + 1]!, v[i * 3 + 2]!);
    }
    remap[i] = id;
  }
  const tris: number[] = [];
  const t = mesh.triangles;
  for (let i = 0; i < t.length; i += 3) {
    const a = remap[t[i]!]!,
      b = remap[t[i + 1]!]!,
      c = remap[t[i + 2]!]!;
    if (a !== b && b !== c && a !== c) tris.push(a, b, c);
  }
  return { vertices: Float32Array.from(kept), triangles: Uint32Array.from(dropFolds(tris)) };
}

/**
 * Two triangles on the same three points, facing opposite ways, are a fold with nothing in
 * it. Tiny roundings that meet in a corner leave a few once points are joined, and then the
 * sides of the fold belong to four triangles. Taking the pair out leaves the surface closed.
 */
function dropFolds(tris: number[]): number[] {
  const seen = new Map<string, number[]>();
  const gone = new Set<number>();
  for (let i = 0; i < tris.length; i += 3) {
    const [a, b, c] = [tris[i]!, tris[i + 1]!, tris[i + 2]!];
    const low = Math.min(a, b, c);
    // Starting at the lowest number: the same three points one way round, or the other.
    const [p, q] = low === a ? [b, c] : low === b ? [c, a] : [a, b];
    const twins = seen.get(`${low},${q},${p}`);
    const twin = twins?.pop();
    if (twin !== undefined) {
      gone.add(twin).add(i);
      continue;
    }
    const key = `${low},${p},${q}`;
    const same = seen.get(key);
    if (same) same.push(i);
    else seen.set(key, [i]);
  }
  return gone.size === 0 ? tris : tris.filter((_, k) => !gone.has(k - (k % 3)));
}

/** Volume enclosed by the triangles (mm³). Positive when they face outwards. */
export function signedVolume(mesh: TriMesh): number {
  const v = mesh.vertices;
  const t = mesh.triangles;
  let sum = 0;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i]! * 3,
      b = t[i + 1]! * 3,
      c = t[i + 2]! * 3;
    sum +=
      v[a]! * (v[b + 1]! * v[c + 2]! - v[b + 2]! * v[c + 1]!) -
      v[a + 1]! * (v[b]! * v[c + 2]! - v[b + 2]! * v[c]!) +
      v[a + 2]! * (v[b]! * v[c + 1]! - v[b + 1]! * v[c]!);
  }
  return sum / 6;
}

/** Flip every triangle if the mesh is inside out. */
export function faceOutwards(mesh: TriMesh): TriMesh {
  if (signedVolume(mesh) >= 0) return mesh;
  const t = Uint32Array.from(mesh.triangles);
  for (let i = 0; i < t.length; i += 3) {
    const x = t[i + 1]!;
    t[i + 1] = t[i + 2]!;
    t[i + 2] = x;
  }
  return { vertices: mesh.vertices, triangles: t };
}

/** Everything the exporters need: placed on the bed, welded, facing outwards. */
export function prepareForPrint(mesh: TriMesh, bed: BedVolume): Placed {
  const placed = placeOnBed(mesh, bed);
  return { mesh: faceOutwards(weld(placed.mesh)), size: placed.size };
}
