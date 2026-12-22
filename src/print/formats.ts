// File writers for slicers. Both take a mesh that is already placed on the bed.
import type { TriMesh } from './mesh';
import { makeZip } from './zip';

const utf8 = new TextEncoder();

/** Binary STL: 80-byte header, triangle count, then 50 bytes per triangle. */
export function writeStl(mesh: TriMesh): Uint8Array {
  const v = mesh.vertices;
  const t = mesh.triangles;
  const count = t.length / 3;
  const out = new Uint8Array(84 + count * 50);
  const dv = new DataView(out.buffer);
  // The header must not start with "solid", or some programs think it is a text STL.
  out.set(utf8.encode('Cadabra binary STL, millimeters'), 0);
  dv.setUint32(80, count, true);
  let p = 84;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i]! * 3,
      b = t[i + 1]! * 3,
      c = t[i + 2]! * 3;
    const ux = v[b]! - v[a]!,
      uy = v[b + 1]! - v[a + 1]!,
      uz = v[b + 2]! - v[a + 2]!;
    const wx = v[c]! - v[a]!,
      wy = v[c + 1]! - v[a + 1]!,
      wz = v[c + 2]! - v[a + 2]!;
    let nx = uy * wz - uz * wy,
      ny = uz * wx - ux * wz,
      nz = ux * wy - uy * wx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    for (const n of [nx, ny, nz]) {
      dv.setFloat32(p, n, true);
      p += 4;
    }
    for (const k of [a, b, c]) {
      for (let j = 0; j < 3; j++) {
        dv.setFloat32(p, v[k + j]!, true);
        p += 4;
      }
    }
    p += 2; // attribute bytes, unused
  }
  return out;
}

const escapeXml = (s: string) =>
  s
    .replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)
    .replace(
      // Control characters are not allowed in XML at all.
      // eslint-disable-next-line no-control-regex
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,
      '',
    );

const num = (n: number) => {
  const s = n.toFixed(4);
  return s.includes('.') ? s.replace(/\.?0+$/, '') || '0' : s;
};

export const THREE_MF_MODEL_PATH = '3D/3dmodel.model';

/** A 3MF file: a zip with the mesh as XML, in millimeters. */
export function write3mf(mesh: TriMesh, title: string): Uint8Array {
  const v = mesh.vertices;
  const t = mesh.triangles;
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>\n',
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n',
    `<metadata name="Title">${escapeXml(title)}</metadata>\n`,
    '<metadata name="Application">Cadabra</metadata>\n',
    '<resources>\n<object id="1" type="model">\n<mesh>\n<vertices>\n',
  ];
  for (let i = 0; i < v.length; i += 3) {
    parts.push(`<vertex x="${num(v[i]!)}" y="${num(v[i + 1]!)}" z="${num(v[i + 2]!)}"/>\n`);
  }
  parts.push('</vertices>\n<triangles>\n');
  for (let i = 0; i < t.length; i += 3) {
    parts.push(`<triangle v1="${t[i]}" v2="${t[i + 1]}" v3="${t[i + 2]}"/>\n`);
  }
  parts.push(
    '</triangles>\n</mesh>\n</object>\n</resources>\n<build>\n<item objectid="1"/>\n</build>\n</model>\n',
  );

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n' +
    '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n' +
    '</Types>\n';
  const rels =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n' +
    `<Relationship Target="/${THREE_MF_MODEL_PATH}" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n` +
    '</Relationships>\n';

  return makeZip([
    { name: '[Content_Types].xml', data: utf8.encode(contentTypes) },
    { name: '_rels/.rels', data: utf8.encode(rels) },
    { name: THREE_MF_MODEL_PATH, data: utf8.encode(parts.join('')) },
  ]);
}

/** A file name from the build's name: letters, numbers, spaces, _ and - only. */
export function printFileName(buildName: string, ext: 'stl' | '3mf' | 'step'): string {
  const base = buildName.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'build';
  return `${base}.${ext}`;
}
