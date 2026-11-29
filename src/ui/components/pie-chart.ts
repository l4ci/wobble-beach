import { esc } from '../dom';
import { getLang, t } from '../../i18n';
import { chartNumber, chartState, hostWidth, paintAtWidth } from './line-chart';

/**
 * Donut chart with a direct label (name, value, percent) beside every slice, drawn as inline SVG (no chart library).
 * Long names wrap to the room beside the ring, so a phone cuts none. The SVG is hidden from screen readers, which
 * read a table with every value, the zero ones included.
 */
export interface PieSlice { id: string; label: string; value: number; color: string }
export interface PieChartSpec {
  id: string;
  /** Accessible name and the caption of the value table. */
  title: string;
  /** null: the server did not deliver this data. A value that is not a finite non-negative number also shows Unavailable. */
  slices: readonly PieSlice[] | null;
}

/** Width estimate of one label character (bold 11.5px) for wrapping without measuring. */
export const PIE_LABEL_CHAR = 6.6;
const LINE = 13;

const wholePercent = (share: number) => share.toLocaleString(getLang(), { style: 'percent', maximumFractionDigits: 0 });
/** A share as a whole percent, each rounded on its own (shares need not sum to 100); a non-zero share below 0.5% reads <1%, never 0%. */
export const piePercent = (share: number): string => share > 0 && share < 0.005 ? `<${wholePercent(0.01)}` : wholePercent(share);
const valid = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** Words to lines of at most `max` characters; breaks after a hyphen first, then hard with a hyphen. */
export function wrapLabel(text: string, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  const parts = text.split(/\s+/).filter(Boolean).flatMap(word => word.split(/(?<=-)/).map((part, k) => ({ part, space: k === 0 })));
  for (const item of parts) {
    let part = item.part, space = item.space;
    while (part.length > max) {
      const room = line ? max - line.length - (space ? 1 : 0) - 1 : max - 1;
      if (room < 2) { lines.push(line); line = ''; space = false; continue; }
      lines.push(`${line}${line && space ? ' ' : ''}${part.slice(0, room)}-`);
      line = ''; part = part.slice(room); space = false;
    }
    const joined = line ? `${line}${space ? ' ' : ''}${part}` : part;
    if (joined.length <= max) line = joined;
    else { lines.push(line); line = part; }
  }
  if (line) lines.push(line);
  return lines;
}

interface Label { slice: PieSlice; mid: number; right: boolean; y: number; lines: string[] }

/** The inner markup of a pie chart host at `width` CSS pixels. */
export function pieChartHtml(spec: PieChartSpec, width: number): string {
  // A malformed value is no data, not a zero slice (#1660).
  if (!spec.slices || !spec.slices.every(s => valid(s.value))) return chartState('unavailable');
  const total = spec.slices.reduce((sum, s) => sum + s.value, 0);
  if (!total) return chartState('empty') + table(spec, total);
  const narrow = width < 420, base = narrow ? 190 : 210, cx = width / 2, cy = base / 2;
  const r = Math.max(40, Math.min(64, (width - (narrow ? 200 : 236)) / 2)), ri = r * 0.55, f = (v: number) => v.toFixed(1);
  const room = Math.floor(width / 2 - r - 23), max = Math.max(3, Math.floor(room / PIE_LABEL_CHAR));
  const point = (a: number, rr: number) => [cx + rr * Math.cos(a), cy + rr * Math.sin(a)];
  let a0 = -Math.PI / 2, wedges = '';
  const labels: Label[] = [];
  for (const slice of spec.slices) {
    const v = slice.value;
    if (!v) continue;
    const a1 = a0 + v / total * 2 * Math.PI, mid = (a0 + a1) / 2, big = a1 - a0 > Math.PI ? 1 : 0;
    const [x1, y1] = point(a0, r), [x2, y2] = point(a1 - 1e-4, r), [x3, y3] = point(a1 - 1e-4, ri), [x4, y4] = point(a0, ri);
    // An arc whose ends meet is dropped by SVG renderers: the only slice is a ring of two half arcs per edge.
    if (v === total) wedges += `<path class="chart-slice" fill="${slice.color}" fill-rule="evenodd" stroke-width="2" d="M${f(cx)} ${f(cy - r)}A${f(r)} ${f(r)} 0 1 1 ${f(cx)} ${f(cy + r)}A${f(r)} ${f(r)} 0 1 1 ${f(cx)} ${f(cy - r)}ZM${f(cx)} ${f(cy - ri)}A${f(ri)} ${f(ri)} 0 1 0 ${f(cx)} ${f(cy + ri)}A${f(ri)} ${f(ri)} 0 1 0 ${f(cx)} ${f(cy - ri)}Z"/>`;
    else wedges += `<path class="chart-slice" fill="${slice.color}" stroke-width="2" d="M${f(x1)} ${f(y1)}A${f(r)} ${f(r)} 0 ${big} 1 ${f(x2)} ${f(y2)}L${f(x3)} ${f(y3)}A${f(ri)} ${f(ri)} 0 ${big} 0 ${f(x4)} ${f(y4)}Z"/>`;
    labels.push({ slice, mid, right: Math.cos(mid) >= 0, y: cy + (r + 14) * Math.sin(mid), lines: wrapLabel(slice.label, max) });
    a0 = a1;
  }
  let text = '', bottom = base;
  for (const side of [true, false]) {
    const list = labels.filter(l => l.right === side).sort((a, b) => a.y - b.y);
    const height = (l: Label) => (l.lines.length + 1) * LINE;
    // Stack the blocks of one side top-down without overlap; the sheet grows instead of cutting the last one.
    let next = 14;
    for (const l of list) { l.y = Math.max(l.y - height(l) / 2 + LINE, next); next = l.y + height(l) + 4; }
    for (const l of list) {
      const [sx, sy] = point(l.mid, r + 2), ex = cx + (side ? 1 : -1) * (r + 10), tx = ex + (side ? 9 : -9), anchor = side ? 'start' : 'end';
      text += `<polyline class="chart-leader" fill="none" stroke-width="1.2" points="${f(sx)},${f(sy)} ${f(ex)},${f(l.y - 4)} ${f(ex + (side ? 5 : -5))},${f(l.y - 4)}"/>`;
      text += l.lines.map((line, k) => `<text class="chart-label" x="${f(tx)}" y="${f(l.y + k * LINE)}" text-anchor="${anchor}">${esc(line)}</text>`).join('');
      text += `<text class="chart-value" x="${f(tx)}" y="${f(l.y + l.lines.length * LINE)}" text-anchor="${anchor}">${esc(`${chartNumber(l.slice.value)} · ${piePercent(l.slice.value / total)}`)}</text>`;
      bottom = Math.max(bottom, l.y + l.lines.length * LINE + 8);
    }
  }
  const height = Math.ceil(bottom);
  const center = `<text class="chart-total" x="${f(cx)}" y="${f(cy + 5)}" text-anchor="middle">${esc(chartNumber(total))}</text>`;
  const legend = `<ul class="chart-legend">${spec.slices.map(s => `<li><svg class="chart-swatch chart-swatch-slice" viewBox="0 0 14 12" aria-hidden="true"><rect x="1" y="1" width="12" height="10" rx="3" fill="${s.color}" stroke-width="1.5"/></svg><span>${esc(s.label)}</span></li>`).join('')}</ul>`;
  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true" focusable="false" data-label-room="${room}">${wedges}${center}${text}</svg>${legend}${table(spec, total)}`;
}

function table(spec: PieChartSpec, total: number): string {
  const rows = (spec.slices ?? []).map(s => `<tr><th scope="row">${esc(s.label)}</th><td>${esc(chartNumber(s.value))}</td><td>${esc(total ? piePercent(s.value / total) : t('admin.chart.noData'))}</td></tr>`).join('');
  return `<div class="sr-only"><table><caption>${esc(spec.title)}</caption><thead><tr><th scope="col">${esc(t('admin.chart.type'))}</th><th scope="col">${esc(t('admin.chart.count'))}</th><th scope="col">${esc(t('admin.chart.share'))}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/** Draws the chart at the host's width and redraws it when the width changes. */
export function mountPieChart(host: HTMLElement, spec: PieChartSpec): void {
  const draw = (): void => { host.innerHTML = pieChartHtml(spec, hostWidth(host)); };
  paintAtWidth(host, draw);
}
