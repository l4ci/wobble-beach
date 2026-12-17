import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '@wobble/shared/languages';
import { REFERRAL_CODE_LENGTH, ROOM_CODE_LENGTH } from '@wobble/shared/protocol';
import { encodeQr, qrByteCapacity, QR_MAX_BYTES, type QrMatrix } from '../../../src/ui/components/qr-encode';
import { QR_FIXTURES } from './qr-fixtures';

const rowsOf = (m: QrMatrix): string[] => m.rows.map(r => r.map(d => (d ? '1' : '0')).join(''));

/** Format strings of level M for masks 0 to 7, bit 14 first (ISO/IEC 18004 table C.1). */
const FORMAT_M = ['101010000010010', '101000100100101', '101111001111100', '101101101001011', '100010111111001', '100000011001110', '100111110010111', '100101010100000'];

/** The mask a symbol says it uses, read from its first copy of the format information. */
function maskOf(rows: readonly string[]): number {
  let bits = '';
  for (let i = 14; i >= 0; i--) {
    const [x, y] = i <= 5 ? [8, i] : i === 6 ? [8, 7] : i === 7 ? [8, 8] : i === 8 ? [7, 8] : [14 - i, 8];
    bits += rows[y][x];
  }
  return FORMAT_M.indexOf(bits);
}

describe('QR encoder against libqrencode matrices (level M, byte mode)', () => {
  // The mask is a free choice among eight valid ones (libqrencode weighs its penalty rules a little differently), so each symbol is
  // built with the mask the reference chose: every other module, the format and version information must match exactly.
  for (const f of QR_FIXTURES) {
    it(`${f.name}: version ${f.version}, ${new TextEncoder().encode(f.text).length} bytes`, () => {
      const mask = maskOf(f.rows);
      expect(mask).toBeGreaterThanOrEqual(0);
      const m = encodeQr(f.text, mask);
      expect(m.size).toBe(f.version * 4 + 17);
      expect(rowsOf(m)).toEqual(f.rows);
      // The free choice lands on a valid symbol: the same text, one of the eight masks, its format bits readable.
      const auto = rowsOf(encodeQr(f.text));
      expect(Array.from({ length: 8 }, (_, k) => rowsOf(encodeQr(f.text, k)))).toContainEqual(auto);
      expect(maskOf(auto)).toBeGreaterThanOrEqual(0);
    });
  }
  it('covers every version from 1 to 10, all eight masks and a text with non-ASCII bytes', () => {
    expect([...new Set(QR_FIXTURES.map(f => f.version))].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect([...new Set(QR_FIXTURES.map(f => maskOf(f.rows)))].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(QR_FIXTURES.some(f => new TextEncoder().encode(f.text).length > f.text.length)).toBe(true);
  });
});

describe('QR capacity', () => {
  it('matches the byte-mode table of level M', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(qrByteCapacity)).toEqual([14, 26, 42, 62, 84, 106, 122, 152, 180, 213]);
  });
  it('takes the longest text and refuses one byte more', () => {
    expect(encodeQr('x'.repeat(QR_MAX_BYTES)).size).toBe(57);
    expect(() => encodeQr('x'.repeat(QR_MAX_BYTES + 1))).toThrow(RangeError);
  });
  it('holds the longest room link and referral link of every language path with room to spare', () => {
    const origin = 'https://wobble-beach.gg', code = 'A'.repeat(ROOM_CODE_LENGTH);
    const room = LANGUAGES.map(l => `${origin}${l.path}?room=${code}`);
    const referral = `${origin}/?ref=${'A'.repeat(REFERRAL_CODE_LENGTH)}`;
    const longest = Math.max(...[...room, referral].map(s => new TextEncoder().encode(s).length));
    expect(LANGUAGES.length).toBe(8);
    expect(longest).toBe(37);
    expect(longest).toBeLessThanOrEqual(qrByteCapacity(3));
    // A development origin with a port and a mount path still fits.
    expect(encodeQr(`http://192.168.178.100:5173/app/de/?room=${code}`).size).toBeLessThanOrEqual(41);
  });
});
