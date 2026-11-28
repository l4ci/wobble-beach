import { afterEach, describe, expect, it } from 'vitest';
import { CHART_STYLES, lineChartHtml, type ChartStyle, type LineChartSpec, type LineSeries } from '../../../src/ui/components/line-chart';
import { setLang, t } from '../../../src/i18n';

afterEach(() => setLang('de'));
const days = ['2026-11-01', '2026-11-02', '2026-11-03'];
const series = (id: string, values: (number | null)[], style: ChartStyle = CHART_STYLES.blue, extra: Partial<LineSeries> = {}): LineSeries => ({ id, label: `Label ${id}`, style, values, ...extra });
const spec = (s: LineSeries[] | null, d: string[] = days, extra: Partial<LineChartSpec> = {}): LineChartSpec => ({ id: 'c1', title: 'Visits per day', days: d, series: s, ...extra });
const paths = (html: string) => [...html.matchAll(/<path class="chart-line"[^>]*d="([^"]*)"/g)].map(m => m[1]);

describe('lineChartHtml', () => {
  it('shows Unavailable and draws nothing when the server sent no series', () => {
    const html = lineChartHtml(spec(null), 400);
    expect(html).toContain('data-chart-unavailable');
    expect(html).toContain(t('admin.unavailable'));
    expect(html).not.toContain('<svg');
  });

  it('shows the empty text, not an axis, for a period without days or without any recorded value', () => {
    for (const html of [lineChartHtml(spec([series('a', [])], []), 400), lineChartHtml(spec([series('a', [null, null, null])]), 400)]) {
      expect(html).toContain('data-chart-empty');
      expect(html).toContain(t('admin.chart.empty'));
      expect(paths(html)).toEqual([]);
    }
  });

  it('draws one line per shown series, told apart by dash and marker as well as colour', () => {
    const html = lineChartHtml(spec([series('a', [1, 2, 3]), series('b', [3, 2, 1], CHART_STYLES.orange)]), 400);
    expect(paths(html)).toHaveLength(2);
    expect(html).toContain(`stroke-dasharray="${CHART_STYLES.orange.dash}"`);
    expect(CHART_STYLES.orange.dash).not.toBe(CHART_STYLES.blue.dash);
    expect(html).toMatch(/<rect class="chart-marker"/);
    expect(html).toMatch(/<circle class="chart-marker"/);
  });

  it('breaks the line at a day without data instead of drawing it as zero', () => {
    const html = lineChartHtml(spec([series('a', [1, null, 3])]), 400);
    expect(paths(html)[0].match(/M/g)).toHaveLength(2);
    expect(html).toContain(`<td>${t('admin.chart.noData')}</td>`);
  });

  it('draws one data point and an all-zero series without NaN', () => {
    for (const html of [lineChartHtml(spec([series('a', [5])], ['2026-11-03']), 400), lineChartHtml(spec([series('a', [0, 0, 0])]), 400)]) {
      expect(html).not.toMatch(/NaN|Infinity/);
      expect(html).toMatch(/class="chart-marker"/);
    }
  });

  it('gives a screen reader a table: one row per day, one column per shown series', () => {
    const html = lineChartHtml(spec([series('a', [1, 2, 3]), series('b', [4, 5, 6])]), 400);
    const table = html.slice(html.indexOf('<table'), html.indexOf('</table>'));
    expect(html).toContain('<div class="sr-only"><table>');
    expect(table).toContain('<caption>Visits per day</caption>');
    expect(table.match(/<tr>/g)).toHaveLength(days.length + 1);
    expect(table.match(/<th scope="col">/g)).toHaveLength(3);
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  it('keeps a hidden series out of the plot and the table but offers it as a pressed=false legend button', () => {
    const html = lineChartHtml(spec([series('a', [1, 2, 3]), series('b', [4, 5, 6], CHART_STYLES.green, { toggle: true, hidden: true })]), 400);
    expect(paths(html)).toHaveLength(1);
    expect(html).toMatch(/<button[^>]*data-chart-toggle="b"[^>]*aria-pressed="false"/);
    expect(html).not.toContain('<th scope="col">Label b</th>');
  });

  it('escapes labels', () => {
    const html = lineChartHtml(spec([series('a', [1, 2, 3], CHART_STYLES.blue, { label: '<b>x</b>' })]), 400);
    expect(html).not.toContain('<b>x</b>');
  });
});
