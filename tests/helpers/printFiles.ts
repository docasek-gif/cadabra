// Test helpers: read back the STL and 3MF files the app writes, so tests can check
// what a slicer would see. Independent of the writers' code on purpose.

/** Read a zip made of stored (uncompressed) files, using its central directory. */
export function readStoredZip(bytes: Uint8Array): Map<string, Uint8Array> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip: no end record');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map<string, Uint8Array>();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('bad central directory');
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extra = dv.getUint16(p + 30, true);
    const comment = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    if (method !== 0) throw new Error('expected stored entry');
    if (dv.getUint32(local, true) !== 0x04034b50) throw new Error('bad local header');
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    out.set(name, bytes.slice(start, start + size));
    p += 46 + nameLen + extra + comment;
  }
  return out;
}

export interface ParsedMesh {
  vertices: number[]; // x, y, z per point
  triangles: number[]; // 3 point numbers per triangle
}

export function parseStl(bytes: Uint8Array): { triangleCount: number; mesh: ParsedMesh } {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const triangleCount = dv.getUint32(80, true);
  if (bytes.length !== 84 + triangleCount * 50)
    throw new Error('STL size does not match its count');
  const vertices: number[] = [];
  const triangles: number[] = [];
  let p = 84;
  for (let i = 0; i < triangleCount; i++) {
    p += 12; // normal
    for (let k = 0; k < 3; k++) {
      for (let j = 0; j < 3; j++) vertices.push(dv.getFloat32(p + j * 4, true));
      triangles.push(i * 3 + k);
      p += 12;
    }
    p += 2;
  }
  return { triangleCount, mesh: { vertices, triangles } };
}

export function parse3mf(xml: string): { unit: string; mesh: ParsedMesh; items: number } {
  const unit = /<model[^>]*unit="([^"]+)"/.exec(xml)?.[1] ?? '';
  const vertices: number[] = [];
  for (const m of xml.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"\/>/g)) {
    vertices.push(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  const triangles: number[] = [];
  for (const m of xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"\/>/g)) {
    triangles.push(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  const items = [...xml.matchAll(/<item /g)].length;
  return { unit, mesh: { vertices, triangles }, items };
}

export function bounds(m: ParsedMesh) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.vertices.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      min[j] = Math.min(min[j]!, m.vertices[i + j]!);
      max[j] = Math.max(max[j]!, m.vertices[i + j]!);
    }
  }
  return { min, max, center: min.map((v, i) => (v + max[i]!) / 2) };
}

/** Watertight check on shared points: every edge must be used by exactly two triangles. */
export function edgeCheck(m: ParsedMesh, grid = 1e-3) {
  const key = (i: number) =>
    [0, 1, 2].map((j) => Math.round(m.vertices[i * 3 + j]! / grid)).join(',');
  const edges = new Map<string, number>();
  for (let i = 0; i < m.triangles.length; i += 3) {
    const k = [key(m.triangles[i]!), key(m.triangles[i + 1]!), key(m.triangles[i + 2]!)];
    for (let e = 0; e < 3; e++) {
      const a = k[e]!;
      const b = k[(e + 1) % 3]!;
      const id = a < b ? `${a}|${b}` : `${b}|${a}`;
      edges.set(id, (edges.get(id) ?? 0) + 1);
    }
  }
  let open = 0;
  let overused = 0;
  for (const c of edges.values()) {
    if (c === 1) open++;
    if (c > 2) overused++;
  }
  return { edges: edges.size, open, overused };
}

export function volume(m: ParsedMesh): number {
  const v = m.vertices;
  let sum = 0;
  for (let i = 0; i < m.triangles.length; i += 3) {
    const a = m.triangles[i]! * 3,
      b = m.triangles[i + 1]! * 3,
      c = m.triangles[i + 2]! * 3;
    sum +=
      v[a]! * (v[b + 1]! * v[c + 2]! - v[b + 2]! * v[c + 1]!) -
      v[a + 1]! * (v[b]! * v[c + 2]! - v[b + 2]! * v[c]!) +
      v[a + 2]! * (v[b]! * v[c + 1]! - v[b + 1]! * v[c]!);
  }
  return sum / 6;
}
