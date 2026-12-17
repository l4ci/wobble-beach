import { describe, expect, it } from 'vitest';
import { setLang } from '../../../src/i18n';
import { encodeQr } from '../../../src/ui/components/qr-encode';
import { QR_QUIET_ZONE, qrSvg } from '../../../src/ui/components/qr-svg';
import { roomLink } from '../../../src/ui/screens/online-status';
import { QR_FIXTURES } from './qr-fixtures';

/** The dark modules an SVG path draws, read back as rows of the symbol without the quiet zone. */
function modulesOf(svg: string): { size: number; rows: string[] } {
  const n = Number(/viewBox="0 0 (\d+) \1"/.exec(svg)![1]), size = n - 2 * QR_QUIET_ZONE;
  const rows = Array.from({ length: size }, () => new Array<string>(size).fill('0'));
  for (const [, x, y, w] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)) {
    for (let i = 0; i < Number(w); i++) rows[Number(y) - QR_QUIET_ZONE][Number(x) - QR_QUIET_ZONE + i] = '1';
  }
  return { size, rows: rows.map(r => r.join('')) };
}

describe('qrSvg', () => {
  it('draws the encoded modules in one path, black on white, with the quiet zone', () => {
    const link = 'https://wobble-beach.gg/en/?room=ABCD', svg = qrSvg(link, 'QR');
    const m = encodeQr(link);
    expect(svg.match(/<path /g)).toHaveLength(1);
    expect(svg).toContain('fill="#000"');
    expect(svg).toContain('<rect width="37" height="37" fill="#fff"/>');
    expect(svg).toContain('viewBox="0 0 37 37"');
    expect(svg).toContain('shape-rendering="crispEdges"');
    expect(svg).toContain('style="--qr-n:37"');
    expect(modulesOf(svg)).toEqual({ size: m.size, rows: m.rows.map(r => r.map(d => (d ? '1' : '0')).join('')) });
    // Every dark module lies inside the symbol: the four modules around it stay light.
    for (const [, x, y, w] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)) {
      expect(Number(x)).toBeGreaterThanOrEqual(QR_QUIET_ZONE); expect(Number(x) + Number(w)).toBeLessThanOrEqual(37 - QR_QUIET_ZONE);
      expect(Number(y)).toBeGreaterThanOrEqual(QR_QUIET_ZONE); expect(Number(y)).toBeLessThan(37 - QR_QUIET_ZONE);
    }
  });

  it('gives the symbol a text alternative and escapes it', () => {
    const svg = qrSvg('https://wobble-beach.gg/', 'Code "A" <b> & more');
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label="Code &quot;A&quot; &lt;b&gt; &amp; more"');
  });

  it('encodes exactly the room link (AC-2): the drawn modules equal the libqrencode matrix of that string', () => {
    setLang('en');
    const link = roomLink({ origin: 'https://wobble-beach.gg', pathname: '/' }, 'abcd')!;
    expect(link).toBe('https://wobble-beach.gg/en/?room=ABCD');
    const fixture = QR_FIXTURES.find(f => f.text === link)!;
    expect(fixture).toBeDefined();
    // libqrencode may pick another of the eight valid masks than ours; the same symbol under one of them is the proof of the content.
    expect(modulesOf(qrSvg(link, 'QR')).size).toBe(fixture.rows.length);
    const asRows = (k?: number): string[] => encodeQr(link, k).rows.map(r => r.map(d => (d ? '1' : '0')).join(''));
    expect(Array.from({ length: 8 }, (_, k) => asRows(k))).toContainEqual(fixture.rows);
    // And never a different link: the referral link of the same host has another matrix.
    expect(modulesOf(qrSvg('https://wobble-beach.gg/?ref=ABCDEFGH', 'QR')).rows).not.toEqual(fixture.rows);
  });

  it('refuses a link the encoder cannot take instead of drawing a wrong code', () => {
    expect(() => qrSvg('x'.repeat(300), 'QR')).toThrow(RangeError);
  });
});
