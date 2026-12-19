import { describe, it, expect } from 'vitest';
import { buildZip, crc32 } from './zipStore';

const enc = (s: string) => new TextEncoder().encode(s);

describe('zipStore', () => {
  it('crc32 matches the standard check value', () => {
    expect(crc32(enc('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('writes a readable archive: headers, names, data and the end record', () => {
    const zip = buildZip([
      { name: 'a.jpg', data: enc('AAAA'), date: new Date(2026, 11, 18, 10, 0, 0) },
      { name: 'ä/b.jpg', data: enc('BB'), date: new Date(2026, 11, 18, 10, 0, 0) },
    ]);
    const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    // End of central directory is the last 22 bytes and counts both files.
    const eocd = zip.length - 22;
    expect(v.getUint32(eocd, true)).toBe(0x06054b50);
    expect(v.getUint16(eocd + 10, true)).toBe(2);
    const cdOffset = v.getUint32(eocd + 16, true);
    expect(v.getUint32(cdOffset, true)).toBe(0x02014b50);
    // First entry: stored size and CRC agree with the data.
    expect(v.getUint32(cdOffset + 16, true)).toBe(crc32(enc('AAAA')));
    expect(v.getUint32(cdOffset + 20, true)).toBe(4);
    expect(v.getUint32(cdOffset + 42, true)).toBe(0);
    // Second entry starts after the first local record (30 + 5 + 4).
    const second = cdOffset + 46 + 5;
    expect(v.getUint32(second + 42, true)).toBe(39);
    expect(new TextDecoder().decode(zip.slice(30, 35))).toBe('a.jpg');
  });

  it('an empty archive is just the end record', () => {
    expect(buildZip([])).toHaveLength(22);
  });
});
