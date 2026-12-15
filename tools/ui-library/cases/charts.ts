import { decl } from './charts.decl';
export { order } from './charts.decl';
import type { LibraryCase, StateExpectation } from '../types';
import { specimen } from '../scaffold';
import { t } from '../../../src/i18n';
import type { LineChartSpec, LineSeries } from '../../../src/ui/components/line-chart';
import type { PieChartSpec } from '../../../src/ui/components/pie-chart';

const NOTE = 'Real chart factories and chart.css with fixed fixture numbers; the admin screen cases show them with the admin aggregates.';
const LONG = 'Lokales Zwei-Spieler-Turnier mit einem sehr langen Namen';
const DAYS = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 9, 9) + i * 86_400_000).toISOString().slice(0, 10));
const wave = (i: number, base: number, swing: number) => base + ((i * 7) % 11) * swing + (i % 4 === 0 ? swing * 3 : 0);
const cellWidth = (state: string) => state === 'phone' ? 320 : 560;

/** A labelled white cell per state, as the other atoms; the chart host sits at the state's width. */
function cell(root: HTMLElement, state: string, hostId: string, kind: 'line' | 'pie'): HTMLElement {
  const box = document.createElement('div');
  box.dataset.state = state;
  Object.assign(box.style, { width: `${cellWidth(state)}px`, maxWidth: '100%', padding: '12px', boxSizing: 'border-box' });
  const label = document.createElement('p');
  label.textContent = state;
  Object.assign(label.style, { margin: '0 0 6px', font: '600 12px Fredoka, system-ui, sans-serif', color: '#1d2340' });
  const host = document.createElement('div');
  host.className = 'chart'; host.id = hostId; host.dataset.chartKind = kind;
  box.append(label, host);
  root.append(box);
  return host;
}
async function sheet(card: HTMLElement, title: string): Promise<HTMLElement> {
  const { loadLang } = await import('../../../src/i18n');
  await loadLang('en');
  const root = specimen(card, title);
  Object.assign(root.style, { display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'flex-start', background: '#fff' });
  return root;
}
/** Draws one cell in English, then returns to the frame locale. */
async function inEnglish(draw: () => void): Promise<void> {
  const { getLang, setLang } = await import('../../../src/i18n');
  const before = getLang();
  setLang('en'); draw(); setLang(before);
}
/** Each expectation matches the state's cell (`:has` the element it reads), so the isolated frame keeps the whole cell visible. */
const at = (state: string, extra: Omit<StateExpectation, 'state' | 'selector'> & { selector?: string } = {}): StateExpectation =>
  ({ ...extra, state, selector: `[data-state="${state}"]${extra.selector ? `:has(${extra.selector})` : ''}` });

function lineSpec(state: string, styles: typeof import('../../../src/ui/components/line-chart').CHART_STYLES): LineChartSpec {
  const series = (id: string, label: string, style: LineSeries['style'], values: (number | null)[], extra: Partial<LineSeries> = {}): LineSeries => ({ id, label, style, values, ...extra });
  const visits = DAYS.map((_, i) => wave(i, 8, 2) + i), direct = DAYS.map((_, i) => wave(i, 2, 1));
  const base = { id: `chart-${state}`, title: t('admin.chart.visits'), days: DAYS };
  switch (state) {
    case 'one-series': return { ...base, title: t('admin.chart.registrations'), series: [series('reg', t('admin.tracking.registrations'), styles.blue, DAYS.map((_, i) => i % 5 === 0 ? 2 : i % 3 === 0 ? 1 : 0))] };
    case 'toggles': return { ...base, title: t('admin.chart.matches'), series: [
      series('total', t('admin.chart.allMatches'), styles.ink, DAYS.map((_, i) => wave(i, 3, 1))),
      series('solo', t('admin.tracking.solo'), styles.green, DAYS.map((_, i) => wave(i, 1, 1) - 1), { toggle: true }),
      series('2p', t('admin.tracking.2p'), styles.purple, DAYS.map((_, i) => i % 3), { toggle: true }),
      series('bots', t('admin.tracking.bots'), styles.amber, DAYS.map(() => 0), { toggle: true, hidden: true }),
      series('tournament', t('admin.tracking.tournament'), styles.pink, DAYS.map((_, i) => i % 4), { toggle: true, hidden: true }),
      series('online', t('admin.tracking.online'), styles.sky, DAYS.map(() => 1), { toggle: true, hidden: true })] };
    case 'gaps': return { ...base, series: [series('visits', t('admin.tracking.visits'), styles.blue, visits.map((v, i) => i < 9 || (i > 17 && i < 21) ? null : v)), series('direct', t('admin.tracking.direct'), styles.orange, direct.map((v, i) => i < 9 || (i > 17 && i < 21) || i === 24 ? null : v))] };
    case 'one-point': return { ...base, days: DAYS.slice(-1), series: [series('visits', t('admin.tracking.visits'), styles.blue, [12]), series('direct', t('admin.tracking.direct'), styles.orange, [3])] };
    case 'all-zero': return { ...base, days: DAYS.slice(-7), series: [series('visits', t('admin.tracking.visits'), styles.blue, Array(7).fill(0)), series('direct', t('admin.tracking.direct'), styles.orange, Array(7).fill(0))] };
    case 'formatted-values': return { ...base, title: t('admin.bots.chart'), days: DAYS.slice(-2), series: [series('classic', t('admin.bots.name.classic'), styles.blue, [20, 33], { marked: [false, true], valueLabels: [t('admin.bots.cell', { n: 10, value: '20 %' }), t('admin.bots.cell', { n: 3, value: t('admin.bots.small', { value: '33 %' }) })] })] };
    case 'formatted-empty': return { ...base, title: t('admin.bots.chart'), days: DAYS.slice(-1), emptyText: t('admin.bots.none'), series: [series('classic', t('admin.bots.name.classic'), styles.blue, [null], { valueLabels: [t('admin.bots.cell', { n: 0, value: t('admin.chart.noData') })] })] };
    case 'empty': return { ...base, days: DAYS.slice(-7), series: [series('visits', t('admin.tracking.visits'), styles.blue, Array(7).fill(null))] };
    case 'unavailable': return { ...base, series: null };
    case 'long-labels': return { ...base, title: LONG, series: [series('a', LONG, styles.blue, visits.map(v => v * 120)), series('b', `${LONG} (2)`, styles.orange, direct.map(v => v * 90))] };
    default: return { ...base, days: state === 'phone' ? DAYS.slice(-7) : DAYS, series: [series('visits', t('admin.tracking.visits'), styles.blue, state === 'phone' ? visits.slice(-7) : visits), series('direct', t('admin.tracking.direct'), styles.orange, state === 'phone' ? direct.slice(-7) : direct)] };
  }
}

const lineChartCase: LibraryCase = {
  ...decl('line-chart'), group: 'Controls', presentation: 'atom', owners: ['m-admin'], cellHeight: 300,
  title: 'Line chart · per-day series, gaps, empty, Unavailable, phone, readout',
  description: `Per-day counts as inline SVG. Series differ by colour, dash and marker; a day without data breaks the line; legend buttons add or remove a series; a pointer or tap shows the day and its values; a hidden table carries the numbers for screen readers. ${NOTE}`,
  sources: [{ file: 'src/ui/components/line-chart.ts', symbol: 'mountLineChart / lineChartHtml', selector: '.chart[data-chart-kind="line"]' }],
  capabilities: 'Pointer and tap readout through the production handler; legend toggles are native buttons with aria-pressed.',
  obligations: ['Number formats and dates follow the frame locale; the tooltip position at the right edge is checked by tests/ui-library/charts.spec.ts.'],
  expectations: [
    at('one-series', { selector: 'path.chart-line' }),
    at('several-series', { selector: 'svg' }),
    at('several-series', { selector: '.sr-only table caption', text: () => t('admin.chart.visits') }),
    at('toggles', { selector: '[data-chart-toggle="solo"][aria-pressed="true"]' }),
    at('toggles', { selector: '[data-chart-toggle="bots"][aria-pressed="false"]' }),
    at('gaps', { selector: '.sr-only table', text: () => t('admin.chart.noData') }),
    at('one-point', { selector: '.chart-marker' }),
    at('all-zero', { selector: 'path.chart-line' }),
    at('empty', { selector: '[data-chart-empty]', text: () => t('admin.chart.empty') }),
    at('unavailable', { selector: '[data-chart-unavailable]', text: () => t('admin.unavailable') }),
    at('long-labels', { selector: '.chart-legend', text: LONG }),
    at('phone', { selector: 'svg' }),
    at('readout', { selector: '.chart-tip:not([hidden])', text: () => t('admin.tracking.visits') }),
    at('formatted-values', { selector: '.sr-only table', text: () => t('admin.bots.cell', { n: 10, value: '20 %' }) }),
    at('formatted-values', { selector: 'circle.chart-mark' }),
    { state: 'formatted-values', selector: '[data-state="formatted-values"] .chart-tip:not([hidden])', text: () => t('admin.bots.cell', { n: 3, value: t('admin.bots.small', { value: '33 %' }) }) },
    at('formatted-empty', { selector: '.chart-state', text: () => t('admin.bots.none') }),
    at('formatted-empty', { selector: '.chart-legend', text: () => t('admin.bots.name.classic') }),
    at('formatted-empty', { selector: '.sr-only table', text: () => t('admin.bots.cell', { n: 0, value: t('admin.chart.noData') }), absent: '[data-state="formatted-empty"] path.chart-line' }),
    at('locale-en', { selector: '.chart-legend', text: 'Direct visits' }),
  ],
  async mount({ card, emit }) {
    const [{ CHART_STYLES, mountLineChart }] = await Promise.all([import('../../../src/ui/components/line-chart')]);
    const root = await sheet(card, 'mountLineChart()');
    for (const state of decl('line-chart').states) {
      const draw = () => {
        const host = cell(root, state, `chart-${state}`, 'line');
        const spec = lineSpec(state === 'readout' || state === 'locale-en' ? 'several-series' : state, CHART_STYLES);
        mountLineChart(host, { ...spec, id: host.id }, id => emit({ name: 'chart.toggle', value: id }));
      };
      if (state === 'locale-en') await inEnglish(draw); else draw();
    }
    // The readout state shows the tooltip of one day, as a pointer over the middle of the plot does.
    for (const [state, position] of [['readout', 0.6], ['formatted-values', 0.99]] as const) {
      const svg = root.querySelector<SVGSVGElement>(`[data-state="${state}"] svg`);
      if (svg) {
        const box = svg.getBoundingClientRect();
        svg.dispatchEvent(new PointerEvent('pointermove', { clientX: box.left + box.width * position, clientY: box.top + box.height / 2, pointerType: 'mouse', bubbles: true }));
      }
    }
  },
};

const MODE_COLORS = ['#2f9e6b', '#8a4fd0', '#c98500', '#d6336c', '#2775d6'] as const;
function pieSpec(state: string): PieChartSpec {
  const modes = (['solo', '2p', 'bots', 'tournament', 'online'] as const).map((m, i) => ({ id: m, label: t(`admin.tracking.${m}`), value: [30, 2, 1, 10, 6][i], color: MODE_COLORS[i] }));
  const base = { id: `pie-${state}`, title: t('admin.chart.matchTypes') };
  switch (state) {
    case 'one-slice': return { ...base, slices: modes.map(s => ({ ...s, value: s.id === 'online' ? 14 : 0 })) };
    case 'all-zero': return { ...base, slices: modes.map(s => ({ ...s, value: 0 })) };
    case 'unavailable': return { ...base, slices: null };
    case 'long-labels': return { ...base, slices: modes.map((s, i) => ({ ...s, label: i % 2 ? `${LONG} ${i}` : s.label })) };
    default: return { ...base, slices: modes };
  }
}

const pieChartCase: LibraryCase = {
  ...decl('pie-chart'), group: 'Controls', presentation: 'atom', owners: ['m-admin'], cellHeight: 300,
  title: 'Pie chart · direct labels, one slice, all zero, Unavailable, phone',
  description: `Shares as an inline SVG donut. Every slice has a direct label with name, value and percent; long names wrap beside the ring; a hidden table carries every value, the zero ones included. ${NOTE}`,
  sources: [{ file: 'src/ui/components/pie-chart.ts', symbol: 'mountPieChart / pieChartHtml', selector: '.chart[data-chart-kind="pie"]' }],
  capabilities: 'Static drawing; no interaction beyond the page scroll.',
  obligations: ['Label wrap width is estimated per character, not measured; tests/ui-library/charts.spec.ts checks that no label leaves the sheet in all eight languages.'],
  expectations: [
    at('data', { selector: '.chart-label', text: () => t('admin.tracking.solo') }),
    at('data', { selector: '.sr-only table caption', text: () => t('admin.chart.matchTypes') }),
    at('one-slice', { selector: 'svg', text: '14' }),
    at('all-zero', { selector: '[data-chart-empty]', text: () => t('admin.chart.empty') }),
    at('unavailable', { selector: '[data-chart-unavailable]', text: () => t('admin.unavailable') }),
    at('long-labels', { selector: 'svg', text: 'Lokales' }),
    at('phone', { selector: '.chart-slice' }),
    at('locale-en', { selector: 'svg', text: 'Tournament' }),
  ],
  async mount({ card }) {
    const { mountPieChart } = await import('../../../src/ui/components/pie-chart');
    const root = await sheet(card, 'mountPieChart()');
    for (const state of decl('pie-chart').states) {
      const draw = () => { const host = cell(root, state, `pie-${state}`, 'pie'); mountPieChart(host, { ...pieSpec(state === 'phone' || state === 'locale-en' ? 'data' : state), id: host.id }); };
      if (state === 'locale-en') await inEnglish(draw); else draw();
    }
  },
};

const chartCases: LibraryCase[] = [lineChartCase, pieChartCase];
export const catalogCases = chartCases;
