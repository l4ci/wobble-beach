/** WCAG 2.x contrast ratio between two CSS colours given as `rgb()`/`rgba()` strings, with alpha blended over `under`. */
export type Rgb = readonly [number, number, number];

export function parseColor(css: string, under: Rgb = [255, 255, 255]): Rgb {
  const m = css.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error(`not an rgb colour: ${css}`);
  const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  return [r, g, b].map((v, i) => Math.round(v * a + under[i] * (1 - a))) as unknown as Rgb;
}

const lin = (v: number): number => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export const luminance = ([r, g, b]: Rgb): number => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);

export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
