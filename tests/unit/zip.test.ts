import { describe, expect, it } from 'vitest';
import { crc32, makeZip } from '../../src/print/zip';
import { readStoredZip } from '../helpers/printFiles';

const text = (s: string) => new TextEncoder().encode(s);

describe('crc32', () => {
  it('matches known values', () => {
    expect(crc32(new Uint8Array())).toBe(0);
    expect(crc32(text('123456789'))).toBe(0xcbf43926); // the standard check value
    expect(crc32(text('a'))).toBe(0xe8b7be43);
    expect(crc32(text('The quick brown fox jumps over the lazy dog'))).toBe(0x414fa339);
  });
});

describe('makeZip', () => {
  it('has the zip signatures in the right places', () => {
    const z = makeZip([{ name: 'a.txt', data: text('hello') }]);
    const dv = new DataView(z.buffer);
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    expect(dv.getUint32(z.length - 22, true)).toBe(0x06054b50);
    expect(dv.getUint16(z.length - 22 + 10, true)).toBe(1); // one entry
    // The local header stores the right CRC and size.
    expect(dv.getUint32(14, true)).toBe(crc32(text('hello')));
    expect(dv.getUint32(18, true)).toBe(5);
  });

  it('round-trips several files, including an empty one and non-ASCII names', () => {
    const files = [
      { name: '[Content_Types].xml', data: text('<x/>') },
      { name: 'dir/empty.bin', data: new Uint8Array() },
      { name: 'dir/ünï.txt', data: text('ünïcode ✓') },
      { name: 'big.bin', data: Uint8Array.from({ length: 70_000 }, (_, i) => i % 251) },
    ];
    const back = readStoredZip(makeZip(files));
    expect([...back.keys()]).toEqual(files.map((f) => f.name));
    for (const f of files) expect(Array.from(back.get(f.name)!)).toEqual(Array.from(f.data));
  });

  it('is deterministic (same files, same bytes)', () => {
    const f = [{ name: 'a', data: text('x') }];
    expect(makeZip(f)).toEqual(makeZip(f));
  });
});
