import { esc } from '../dom';
import { getLang, t } from '../../i18n';

/**
 * Line chart for per-day counts, drawn as inline SVG (no chart library). Series differ by colour, dash and marker;
 * a day without data (null) breaks the line instead of drawing a zero. The SVG is hidden from screen readers, which
 * read the same numbers from a table. `lineChartHtml` is pure (unit tests); `mountLineChart` paints it at
 * the host's width and adds the pointer readout and the legend toggles.
 */
export type ChartMarker = 'circle' | 'square' | 'triangle' | 'diamond' | 'cross';
export interface ChartStyle { color: string; dash: string; marker: ChartMarker; width?: number }

/** The series looks of the admin prototype: every entry differs from every other in dash or marker, not only in colour.
 * A colour with a design token uses the token (#1660); SVG presentation attributes resolve `var()`. */
export const CHART_STYLES = {
  blue: { color: 'var(--o-fill)', dash: '', marker: 'circle' },
  orange: { color: '#d9480f', dash: '7 4', marker: 'square' },
  ink: { color: 'var(--ink)', dash: '', marker: 'diamond', width: 2.6 },
  green: { color: '#2f9e6b', dash: '2 3', marker: 'triangle' },
  purple: { color: '#8a4fd0', dash: '9 3 2 3', marker: 'cross' },
  amber: { color: '#c98500', dash: '12 4', marker: 'circle' },
  pink: { color: '#d6336c', dash: '4 4', marker: 'square' },
  sky: { color: 'var(--o-fill)', dash: '', marker: 'triangle' },
} as const satisfies Record<string, ChartStyle>;

export interface LineSeries {
  id: string;
  label: string;
  style: ChartStyle;
  /** One value per day of the spec; null: no data for that day. */
  values: readonly (number | null)[];
  /** Optional sample counts or units, used by the table and pointer readout. */
  valueLabels?: readonly string[];
  /** Points drawn with a ring (a small sample, say); `valueLabels` must name the reason, so the mark is not shape alone. */
  marked?: readonly boolean[];
  /** The legend offers a button that shows or hides this series. */
  toggle?: boolean;
  hidden?: boolean;
}
export interface LineChartSpec {
  id: string;
  /** Accessible name and the caption of the value table. */
  title: string;
  /** UTC days `YYYY-MM-DD`, oldest first. */
  days: readonly string[];
  /** null: the server did not deliver this data. */
  series: readonly LineSeries[] | null;
  /** A fixed top of the scale with a line at every unit; without it the scale follows the values. */
  top?: number;
  /** Custom empty state retains the legend and accessible value table. */
  emptyText?: string;
}

export const CHART_DEFAULT_WIDTH = 560;
const H = 200, CHAR = 6.6;

export const chartNumber = (value: number): string => value.toLocaleString(getLang());
const dayDate = (day: string) => new Date(`${day}T00:00:00Z`);
const shortDay = (day: string) => dayDate(day).toLocaleDateString(getLang(), { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
export const fullDay = (day: string): string => dayDate(day).toLocaleDateString(getLang(), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
/** The text shown instead of a chart: Unavailable (no data delivered) or the empty text (nothing recorded). */
export const chartState = (kind: 'unavailable' | 'empty', text?: string): string =>
  `<p class="chart-state" data-chart-${kind}>${esc(text ?? t(kind === 'unavailable' ? 'admin.unavailable' : 'admin.chart.empty'))}</p>`;

function niceStep(max: number): number {
  const raw = max / 3, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  return Math.max(1, (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p);
}

function marker(m: ChartMarker, x: number, y: number, color: string, r = 3.6): string {
  const a = `class="chart-marker" fill="${color}" stroke="var(--surface-fill)" stroke-width="1"`, f = (v: number) => v.toFixed(1);
  if (m === 'circle') return `<circle ${a} cx="${f(x)}" cy="${f(y)}" r="${r}"/>`;
  if (m === 'square') return `<rect ${a} x="${f(x - r)}" y="${f(y - r)}" width="${2 * r}" height="${2 * r}"/>`;
  if (m === 'triangle') return `<path ${a} d="M${f(x)} ${f(y - r - 1)}L${f(x + r + 1)} ${f(y + r)}L${f(x - r - 1)} ${f(y + r)}Z"/>`;
  if (m === 'diamond') return `<path ${a} d="M${f(x)} ${f(y - r - 1)}L${f(x + r + 1)} ${f(y)}L${f(x)} ${f(y + r + 1)}L${f(x - r - 1)} ${f(y)}Z"/>`;
  return `<path class="chart-marker" fill="none" stroke="${color}" stroke-width="2.4" d="M${f(x - r)} ${f(y - r)}L${f(x + r)} ${f(y + r)}M${f(x + r)} ${f(y - r)}L${f(x - r)} ${f(y + r)}"/>`;
}

/** The legend sample of one series: its dash and its marker. */
export const lineSwatch = (s: ChartStyle): string =>
  `<svg class="chart-swatch" viewBox="0 0 30 12" aria-hidden="true"><line x1="1" x2="29" y1="6" y2="6" stroke="${s.color}" stroke-width="2.4" stroke-dasharray="${s.dash}"/>${marker(s.marker, 15, 6, s.color)}</svg>`;

interface Geometry { width: number; left: number; plotWidth: number; n: number; x(i: number): number }
function geometry(spec: LineChartSpec, width: number, top: number): Geometry {
  const left = Math.ceil(chartNumber(top).length * CHAR) + 10, plotWidth = Math.max(40, width - left - 12), n = spec.days.length;
  return { width, left, plotWidth, n, x: i => left + (n > 1 ? i / (n - 1) * plotWidth : plotWidth / 2) };
}
const shown = (spec: LineChartSpec) => (spec.series ?? []).filter(s => !s.hidden);
function scale(spec: LineChartSpec): { step: number; top: number } {
  if (spec.top) return { step: 1, top: spec.top };
  const max = Math.max(1, ...shown(spec).flatMap(s => s.values.filter((v): v is number => v !== null && Number.isFinite(v))));
  const step = niceStep(max);
  return { step, top: Math.ceil(max / step) * step };
}
const value = (v: number | null | undefined): number | null => v === null || v === undefined || !Number.isFinite(v) ? null : v;

/** One label for both the screen-reader table and pointer readout. */
function valueLabel(series: LineSeries, index: number): string {
  const n = value(series.values[index]);
  return series.valueLabels?.[index] ?? (n === null ? t('admin.chart.noData') : chartNumber(n));
}

function legend(spec: LineChartSpec): string {
  const items = (spec.series ?? []).map(s => s.toggle
    ? `<li><button type="button" class="chart-legend-btn" data-chart-toggle="${esc(s.id)}" aria-pressed="${!s.hidden}">${lineSwatch(s.style)}${esc(s.label)}</button></li>`
    : `<li>${lineSwatch(s.style)}<span>${esc(s.label)}</span></li>`);
  return `<ul class="chart-legend">${items.join('')}</ul>`;
}

function table(spec: LineChartSpec): string {
  const cols = shown(spec);
  const head = `<tr><th scope="col">${esc(t('admin.chart.day'))}</th>${cols.map(s => `<th scope="col">${esc(s.label)}</th>`).join('')}</tr>`;
  const rows = spec.days.map((day, i) => `<tr><th scope="row">${esc(fullDay(day))}</th>${cols.map(s => `<td>${esc(valueLabel(s, i))}</td>`).join('')}</tr>`).join('');
  return `<div class="sr-only"><table><caption>${esc(spec.title)}</caption><thead>${head}</thead><tbody>${rows}</tbody></table></div>`;
}

/** The inner markup of a line chart host at `width` CSS pixels. */
export function lineChartHtml(spec: LineChartSpec, width: number): string {
  if (!spec.series) return chartState('unavailable');
  const recorded = spec.series.some(s => s.values.some(v => value(v) !== null));
  if (!spec.days.length || !recorded) return chartState('empty', spec.emptyText)
    + (spec.emptyText === undefined ? '' : legend(spec) + table(spec));
  const { step, top } = scale(spec), g = geometry(spec, width, top), plotTop = 12, plotHeight = H - plotTop - 26;
  const y = (v: number) => plotTop + plotHeight - v / top * plotHeight, f = (v: number) => v.toFixed(1);
  let out = '';
  for (let v = 0; v <= top + 1e-9; v += step) out += `<line class="chart-grid" x1="${g.left}" x2="${f(g.left + g.plotWidth)}" y1="${f(y(v))}" y2="${f(y(v))}" stroke-width="${v ? 1 : 1.6}"/><text x="${g.left - 6}" y="${f(y(v) + 4)}" text-anchor="end">${esc(chartNumber(v))}</text>`;
  const ticks = g.n <= 7 ? g.n : width < 420 ? 4 : 6;
  for (let j = 0; j < ticks; j++) {
    const i = ticks > 1 ? Math.round(j * (g.n - 1) / (ticks - 1)) : g.n - 1;
    const anchor = ticks === 1 ? 'middle' : j === 0 ? 'start' : j === ticks - 1 ? 'end' : 'middle';
    out += `<text x="${f(g.x(i))}" y="${H - 6}" text-anchor="${anchor}">${esc(shortDay(spec.days[i]))}</text>`;
  }
  const every = g.n > 10 ? 5 : 1;
  for (const s of shown(spec)) {
    let d = '', pen = false, marks = '';
    for (let i = 0; i < g.n; i++) {
      const v = value(s.values[i]);
      if (v === null) { pen = false; continue; }
      d += `${pen ? 'L' : 'M'}${f(g.x(i))} ${f(y(v))}`;
      const alone = value(s.values[i - 1]) === null && value(s.values[i + 1]) === null;
      const ring = s.marked?.[i];
      if (ring || alone || (g.n - 1 - i) % every === 0) marks += marker(s.style.marker, g.x(i), y(v), s.style.color);
      if (ring) marks += `<circle class="chart-mark" cx="${f(g.x(i))}" cy="${f(y(v))}" r="7.5" stroke="${s.style.color}"/>`;
      pen = true;
    }
    out += `<path class="chart-line" fill="none" stroke="${s.style.color}" stroke-width="${s.style.width ?? 2}" stroke-dasharray="${s.style.dash}" stroke-linejoin="round" stroke-linecap="round" d="${d}"/>${marks}`;
  }
  out += `<line class="chart-guide" y1="${plotTop}" y2="${plotTop + plotHeight}" visibility="hidden"/><rect class="chart-hit" x="${g.left}" y="0" width="${f(g.plotWidth)}" height="${H - 26}" fill="transparent"/>`;
  return `<svg viewBox="0 0 ${width} ${H}" width="${width}" height="${H}" aria-hidden="true" focusable="false">${out}</svg>`
    + `<div class="chart-tip" aria-hidden="true" hidden></div>${legend(spec)}${table(spec)}`;
}

interface Mounted { draw(): void; width: number }
const mounted = new WeakMap<HTMLElement, Mounted>();
let resizes: ResizeObserver | undefined;
/** Redraws a chart host when its width changes; a hidden host (width 0) is not redrawn, a host that left the document is dropped. */
export function observeWidth(host: HTMLElement, draw: () => void): void {
  const known = mounted.get(host);
  mounted.set(host, { draw, width: known?.width ?? host.clientWidth });
  if (known || typeof ResizeObserver === 'undefined') return;
  resizes ??= new ResizeObserver(entries => {
    for (const entry of entries) {
      const el = entry.target as HTMLElement, m = mounted.get(el);
      if (!el.isConnected || !m) { resizes?.unobserve(el); continue; }
      const width = el.clientWidth;
      if (width && Math.round(width) !== Math.round(m.width)) { m.width = width; m.draw(); }
    }
  });
  resizes.observe(host);
}
export const hostWidth = (host: HTMLElement): number => Math.max(240, Math.floor(host.clientWidth || CHART_DEFAULT_WIDTH));
/**
 * Paints a chart host once at its measured width and again only when that width changes (#1660). A hidden host waits
 * for its first width instead of painting at a guess; without ResizeObserver (unit tests) it paints at once.
 */
export function paintAtWidth(host: HTMLElement, draw: () => void): void {
  if (host.clientWidth || typeof ResizeObserver === 'undefined') draw();
  observeWidth(host, draw);
}

/** Draws the chart at the host's width and wires the day readout (pointer or tap) and the legend toggles. */
export function mountLineChart(host: HTMLElement, spec: LineChartSpec, onToggle?: (id: string) => void): void {
  const draw = (): void => {
    const width = hostWidth(host);
    host.innerHTML = lineChartHtml(spec, width);
    const svg = host.querySelector<SVGSVGElement>('svg'), tip = host.querySelector<HTMLElement>('.chart-tip'), guide = host.querySelector('.chart-guide');
    host.querySelectorAll<HTMLButtonElement>('[data-chart-toggle]').forEach(b => b.addEventListener('click', () => onToggle?.(b.dataset.chartToggle!)));
    if (!svg || !tip || !guide) return;
    const g = geometry(spec, width, scale(spec).top);
    const hide = (): void => { tip.hidden = true; guide.setAttribute('visibility', 'hidden'); };
    const show = (e: PointerEvent): void => {
      const box = svg.getBoundingClientRect(), x = (e.clientX - box.left) * width / (box.width || width);
      const i = Math.max(0, Math.min(g.n - 1, g.n > 1 ? Math.round((x - g.left) / g.plotWidth * (g.n - 1)) : 0));
      guide.setAttribute('x1', g.x(i).toFixed(1)); guide.setAttribute('x2', g.x(i).toFixed(1)); guide.setAttribute('visibility', 'visible');
      tip.innerHTML = `<b>${esc(fullDay(spec.days[i]))}</b>` + shown(spec).map(s => {
        return `<span><i style="background:${s.style.color}"></i>${esc(s.label)}: ${esc(valueLabel(s, i))}</span>`;
      }).join('');
      tip.hidden = false;
      const px = g.x(i) * box.width / width, room = host.clientWidth - tip.offsetWidth;
      tip.style.left = `${Math.max(0, Math.min(room, px + 10 > room ? px - tip.offsetWidth - 10 : px + 10))}px`;
    };
    svg.addEventListener('pointermove', show);
    svg.addEventListener('pointerdown', show);
    svg.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
  };
  paintAtWidth(host, draw);
}
