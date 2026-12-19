// A tiny zip writer: every file is "stored" (not compressed), so it needs no library.
// A 3MF file is just a zip with a few small text files and one mesh, so this is enough.
// Format: PKWARE APPNOTE 6.3 (local headers, central directory, end record). No zip64:
// files and archive must stay under 4 GB, which a printable model always does.

let table: Uint32Array | null = null;

function crcTable(): Uint32Array {
  if (table) return table;
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  table = t;
  return t;
}

/** CRC-32 (the zip/PNG one) of some bytes. */
export function crc32(bytes: Uint8Array): number {
  const t = crcTable();
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  /** Path inside the zip, with forward slashes, e.g. "3D/3dmodel.model". */
  name: string;
  data: Uint8Array;
}

const utf8 = new TextEncoder();

/** The date zip stores for each file. Fixed, so the same model gives the same bytes. */
const DOS_TIME = 0; // 00:00:00
const DOS_DATE = (2026 - 1980) * 512 + 1 * 32 + 1; // 2026-01-01

/** Pack files into a zip (no compression). */
export function makeZip(entries: ZipEntry[]): Uint8Array {
  const names = entries.map((e) => utf8.encode(e.name));
  let size = 22;
  entries.forEach(
    (e, i) => (size += 30 + names[i]!.length + e.data.length + 46 + names[i]!.length),
  );
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  let p = 0;
  const u16 = (n: number) => {
    v.setUint16(p, n, true);
    p += 2;
  };
  const u32 = (n: number) => {
    v.setUint32(p, n >>> 0, true);
    p += 4;
  };
  const put = (b: Uint8Array) => {
    out.set(b, p);
    p += b.length;
  };

  const offsets: number[] = [];
  const crcs: number[] = [];
  entries.forEach((e, i) => {
    offsets.push(p);
    const crc = crc32(e.data);
    crcs.push(crc);
    u32(0x04034b50); // local file header
    u16(20); // version needed
    u16(0x0800); // flags: names are UTF-8
    u16(0); // method 0 = stored
    u16(DOS_TIME);
    u16(DOS_DATE);
    u32(crc);
    u32(e.data.length); // compressed size
    u32(e.data.length); // uncompressed size
    u16(names[i]!.length);
    u16(0); // extra field length
    put(names[i]!);
    put(e.data);
  });

  const dirStart = p;
  entries.forEach((e, i) => {
    u32(0x02014b50); // central directory header
    u16(20); // made by
    u16(20); // version needed
    u16(0x0800);
    u16(0);
    u16(DOS_TIME);
    u16(DOS_DATE);
    u32(crcs[i]!);
    u32(e.data.length);
    u32(e.data.length);
    u16(names[i]!.length);
    u16(0); // extra
    u16(0); // comment
    u16(0); // disk number
    u16(0); // internal attributes
    u32(0); // external attributes
    u32(offsets[i]!);
    put(names[i]!);
  });
  const dirSize = p - dirStart;

  u32(0x06054b50); // end of central directory
  u16(0);
  u16(0);
  u16(entries.length);
  u16(entries.length);
  u32(dirSize);
  u32(dirStart);
  u16(0); // comment length
  return out;
}
