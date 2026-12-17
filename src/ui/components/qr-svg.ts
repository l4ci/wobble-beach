import { esc } from '../dom';
import { encodeQr } from './qr-encode';

/** Light modules around the symbol that a scanner needs (ISO/IEC 18004: four). */
export const QR_QUIET_ZONE = 4;

/**
 * The QR code of `link` as one inline SVG (#2586): dark `#000` modules on a `#fff` field, with the quiet zone, in every theme.
 * One `<path>` holds the dark modules as horizontal runs. `label` is the text alternative for assistive technology.
 * `--qr-n` is the module count with the quiet zone; the stylesheet sizes the symbol as a whole number of CSS pixels per module.
 * Throws a `RangeError` when the link is longer than the encoder takes.
 */
export function qrSvg(link: string, label: string): string {
  const { size, rows } = encodeQr(link), n = size + 2 * QR_QUIET_ZONE;
  let d = '';
  rows.forEach((row, y) => {
    for (let x = 0; x < size;) {
      if (!row[x]) { x++; continue; }
      let end = x;
      while (end < size && row[end]) end++;
      d += `M${x + QR_QUIET_ZONE} ${y + QR_QUIET_ZONE}h${end - x}v1h-${end - x}z`;
      x = end;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" role="img" aria-label="${esc(label)}" shape-rendering="crispEdges" style="--qr-n:${n}">`
    + `<rect width="${n}" height="${n}" fill="#fff"/><path fill="#000" d="${d}"/></svg>`;
}
