import { afterEach, describe, expect, it } from 'vitest';
import type { AdminStats, AdminVisitDay } from '@wobble/shared';
import { readFileSync } from 'node:fs';
import { adminCharts, adminFigures } from '../../../src/ui/screens/admin';
import { CHART_STYLES, lineChartHtml } from '../../../src/ui/components/line-chart';
import { pieChartHtml } from '../../../src/ui/components/pie-chart';
import { setLang, t } from '../../../src/i18n';

afterEach(() => setLang('de'));
const day = (i: number) => `2026-10-${String(i + 1).padStart(2, '0')}`;
const visitDay = (i: number): AdminVisitDay => ({ day: day(i), visits: 10 + i, directVisits: i, matches: { solo: i, '2p': 1, bots: 0, tournament: 2, online: 3 }, registrations: i % 3 });
const period = (days: 7 | 30) => ({ days, from: '2026-10-01T00:00:00.000Z', to: '2026-10-31T00:00:00.000Z', visits: 100, directVisits: 25, referrers: [], matches: { solo: 6, '2p': 0, bots: 0, tournament: 2, online: 2 }, registrations: 1 });
function stats(over: Partial<AdminStats> = {}, daily: unknown = { window: 'utc-days', since: day(0), days: Array.from({ length: 30 }, (_, i) => visitDay(i)) }): AdminStats {
  return {
    asOf: '2026-10-30T12:00:00.000Z',
    accounts: { total: 4, new7Days: 0, new30Days: 2, unknownCreatedAt: 1 }, devices: { guests: 3, new7Days: 1, new30Days: 2 },
    storage: { databaseBytes: null, documents: 0, tombstones: 0, documentBytes: 0, accountDocuments: 0, accountDocumentBytes: 0 },
    tracking: { coverage: 'recorded', live: { windowSeconds: 60, visitors: 1, matches: { total: 0, solo: 0, '2p': 0, bots: 0, tournament: 0, online: 0 } }, periods: [period(7), period(30)], ...(daily === null ? {} : { daily }) } as AdminStats['tracking'],
    growth: { window: 'utc-days', days: Array.from({ length: 30 }, (_, i) => ({ day: day(i), accounts: i % 2, devices: 3, guestDevices: 2 })) },
    ...over,
  };
}
/** The chart host with this id: its inner markup up to the next host. */
function chart(html: string, id: string): string {
  const start = html.indexOf(`id="${id}"`);
  expect(start, `chart ${id}`).toBeGreaterThan(-1);
  const end = html.indexOf('class="chart"', start + 1);
  return html.slice(start, end === -1 ? undefined : end);
}
const rows = (html: string) => (html.slice(html.indexOf('<tbody>'), html.indexOf('</tbody>')).match(/<tr>/g) ?? []).length;
const lines = (html: string) => (html.match(/<path class="chart-line"/g) ?? []).length;

/** adminFigures with every chart host painted as the mounted screen paints it, here at the default width. */
function figures(...args: Parameters<typeof adminFigures>): string {
  const specs = adminCharts(args[0], args[1] ?? 'home', args[2], args[3]);
  return adminFigures(...args).replace(/<div class="chart" id="([^"]+)" data-chart-kind="(?:line|pie)"><\/div>/g, (host, id: string) => {
    const c = specs.find(x => x.spec.id === id)!;
    return host.replace('></div>', `>${c.kind === 'line' ? lineChartHtml(c.spec, 560) : pieChartHtml(c.spec, 560)}</div>`);
  });
}
describe('admin charts', () => {
  it('Statistics draws three line charts and two pies for the chosen period', () => {
    for (const days of [7, 30] as const) {
      const html = figures(stats(), 'statistics', days);
      expect(lines(chart(html, 'admin-chart-visits'))).toBe(2);
      expect(rows(chart(html, 'admin-chart-visits'))).toBe(days);
      expect(lines(chart(html, 'admin-chart-matches'))).toBe(1);
      expect(rows(chart(html, 'admin-chart-registrations'))).toBe(days);
      expect(chart(html, 'admin-chart-match-types')).toMatch(/class="chart-slice"/);
      expect(chart(html, 'admin-chart-visit-types')).toContain(t('admin.chart.referred'));
    }
  });

  it('adds a selected mode as its own line and offers every mode as a legend button', () => {
    const html = chart(figures(stats(), 'statistics', 7, { modes: new Set(['solo', 'online']) }), 'admin-chart-matches');
    expect(lines(html)).toBe(3);
    expect(html.match(/data-chart-toggle=/g)).toHaveLength(5);
    expect(html).toMatch(/data-chart-toggle="solo" aria-pressed="true"/);
    expect(html).toMatch(/data-chart-toggle="bots" aria-pressed="false"/);
  });

  it('shows the days before recording started as no data, not as zero', () => {
    const html = chart(figures(stats({}, { window: 'utc-days', since: day(27), days: Array.from({ length: 30 }, (_, i) => visitDay(i)) }), 'statistics', 7), 'admin-chart-visits');
    const body = html.slice(html.indexOf('<tbody>'), html.indexOf('</tbody>'));
    expect(body.match(new RegExp(`<td>${t('admin.chart.noData')}</td>`, 'g'))).toHaveLength(4 * 2);
  });

  it('shows Unavailable for the per-day charts of a server without daily data, and keeps the period pies', () => {
    const html = figures(stats({}, null), 'statistics', 7);
    for (const id of ['admin-chart-visits', 'admin-chart-matches', 'admin-chart-registrations']) expect(chart(html, id)).toContain('data-chart-unavailable');
    expect(chart(html, 'admin-chart-match-types')).toMatch(/class="chart-slice"/);
    expect(figures(stats({}, { window: 'utc-days', since: null, days: 'broken' }), 'statistics', 7)).toContain('data-chart-unavailable');
  });

  it('Accounts draws new accounts and new guest devices per day, Unavailable without growth data', () => {
    const html = chart(figures(stats(), 'accounts'), 'admin-chart-growth');
    expect(lines(html)).toBe(2);
    expect(html).toContain(t('admin.chart.newGuests'));
    expect(chart(figures(stats({ growth: undefined }), 'accounts'), 'admin-chart-growth')).toContain('data-chart-unavailable');
  });

  it('System draws rooms per day oldest first as a chart, the table only after the switch', () => {
    const rooms: AdminStats['rooms'] = { current: 1, scope: 'instance', since: null, coverage: 'incomplete', days: [
      { day: '2026-10-03', code: 4, quick: 1, coverage: 'complete' }, { day: '2026-10-02', code: null, quick: null, coverage: 'uninstrumented' }, { day: '2026-10-01', code: 2, quick: 0, coverage: 'incomplete' },
    ] };
    const html = figures(stats({ rooms }), 'system');
    const roomChart = chart(html, 'admin-chart-rooms');
    expect(lines(roomChart)).toBe(2);
    const body = roomChart.slice(roomChart.indexOf('<tbody>'));
    expect(body.indexOf('1. Okt.')).toBeLessThan(body.indexOf('3. Okt.'));
    // One state cue only (#1660): the label names the view the switch opens, with no aria-pressed beside it.
    expect(html).toMatch(new RegExp(`<button id="admin-rooms-switch" class="btn" type="button">${t('admin.chart.showTable')}</button>`));
    expect(html).not.toContain(`<caption style="text-align:left">${t('admin.rooms.caption')}`);
    const table = figures(stats({ rooms }), 'system', 7, { roomsTable: true });
    expect(table).toContain(t('admin.rooms.caption'));
    expect(table).not.toContain('id="admin-chart-rooms"');
    expect(chart(figures(stats({ rooms: { ...rooms, coverage: 'unavailable' } }), 'system'), 'admin-chart-rooms')).toContain('data-chart-unavailable');
  });

  it('1660 leaves every chart host empty for the mount to paint once at the measured width', () => {
    const html = adminFigures(stats(), 'statistics', 7);
    expect(html.match(/<div class="chart" id="[^"]+" data-chart-kind="(line|pie)"><\/div>/g)).toHaveLength(5);
    expect(html).not.toContain('<svg');
  });

  it('1660 shows Unavailable for a pie whose period values are not finite non-negative numbers', () => {
    type Period = Extract<NonNullable<AdminStats['tracking']>, { coverage: 'recorded' }>['periods'][number];
    const pie = (mutate: (p: Period) => void, id: string) => {
      const s = stats();
      mutate((s.tracking as { periods: Period[] }).periods[0]);
      return chart(figures(s, 'statistics', 7), id);
    };
    expect(pie(() => {}, 'admin-chart-visit-types')).toMatch(/class="chart-slice"/);
    // More direct visits than visits leaves a negative referred share: malformed, not zero.
    for (const broken of [(p: Period) => { p.directVisits = 120; }, (p: Period) => { p.visits = NaN; }, (p: Period) => { p.directVisits = 'x' as unknown as number; }])
      expect(pie(broken, 'admin-chart-visit-types')).toContain('data-chart-unavailable');
    expect(pie(p => { p.matches.bots = -1; }, 'admin-chart-match-types')).toContain('data-chart-unavailable');
    expect(pie(p => { p.matches.bots = Infinity; }, 'admin-chart-match-types')).toContain('data-chart-unavailable');
  });

  it('1660 uses the design token for every chart colour that has one', () => {
    const tokens = new Map([...readFileSync(new URL('../../../src/styles/base.css', import.meta.url), 'utf8').matchAll(/(--[a-z0-9-]+):(#[0-9a-f]{3,8})\b/gi)].map(m => [m[2].toLowerCase(), m[1]]));
    const long = (hex: string) => hex.length === 4 ? `#${[...hex.slice(1)].map(c => c + c).join('')}` : hex;
    const literal = (hex: string) => tokens.get(hex.toLowerCase()) ?? tokens.get(long(hex.toLowerCase()));
    const charts = adminCharts(stats(), 'statistics', 7, { modes: new Set(['solo', 'online']) });
    const markup = charts.map(c => c.kind === 'line' ? lineChartHtml(c.spec, 560) : pieChartHtml(c.spec, 560)).join('')
      + readFileSync(new URL('../../../src/styles/components/chart.css', import.meta.url), 'utf8')
      + readFileSync(new URL('../../../src/ui/components/line-chart.ts', import.meta.url), 'utf8');
    const offenders = [...new Set([...Object.values(CHART_STYLES).map(s => s.color), ...markup.match(/#[0-9a-f]{3,8}\b/gi) ?? []])].filter(c => literal(c)).map(c => `${c} → ${literal(c)}`);
    expect(offenders).toEqual([]);
  });
});

describe('2159 chart value labels', () => {
  const spec = {
    id: 'samples', title: 'Player win rate (%)', days: ['2026-11-06', '2026-11-07'], emptyText: 'too few',
    series: [{ id: 'classic', label: 'Classic', style: CHART_STYLES.blue, values: [null, 75], valueLabels: ['3 matches · too few', '12 matches · 75 %'] }],
  };
  it('uses custom sample labels in its accessible value table and escapes them', () => {
    const html = lineChartHtml(spec, 560);
    expect(html).toContain('<td>3 matches · too few</td>');
    expect(html).toContain('<td>12 matches · 75 %</td>');
    expect(lineChartHtml({ ...spec, series: [{ ...spec.series[0], valueLabels: ['<sample>', '&count'] }] }, 560)).toContain('&lt;sample&gt;');
  });
  it('keeps the legend and labeled table for a custom all-sparse empty state', () => {
    const html = lineChartHtml({ ...spec, series: [{ ...spec.series[0], values: [null, null], valueLabels: ['3 matches · too few', '9 matches · too few'] }] }, 560);
    expect(html).toContain('too few');
    expect(html).toContain('chart-legend');
    expect(html).toContain('<td>3 matches · too few</td>');
    expect(html).not.toContain('<svg viewBox="0 0 560 200"');
    expect(html).not.toContain('class="chart-line"');
  });
});
