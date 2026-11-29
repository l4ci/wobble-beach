import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountPieChart, PIE_LABEL_CHAR, pieChartHtml, piePercent, type PieChartSpec, type PieSlice } from '../../../src/ui/components/pie-chart';
import { getLang, setLang, t } from '../../../src/i18n';

afterEach(() => { vi.unstubAllGlobals(); setLang('de'); });
const slice = (id: string, value: number, label = `Label ${id}`): PieSlice => ({ id, label, value, color: '#2775d6' });
const spec = (slices: PieSlice[] | null): PieChartSpec => ({ id: 'p1', title: 'Match types', slices });
const wedges = (html: string) => html.match(/<path class="chart-slice"/g) ?? [];
const percent = (v: number) => v.toLocaleString(getLang(), { style: 'percent', maximumFractionDigits: 0 });

describe('pieChartHtml', () => {
  it('shows Unavailable and draws nothing when the server sent no values', () => {
    const html = pieChartHtml(spec(null), 400);
    expect(html).toContain('data-chart-unavailable');
    expect(html).toContain(t('admin.unavailable'));
    expect(html).not.toContain('<svg');
  });

  it('shows the empty text when every value is zero', () => {
    const html = pieChartHtml(spec([slice('a', 0), slice('b', 0)]), 400);
    expect(html).toContain('data-chart-empty');
    expect(html).toContain(t('admin.chart.empty'));
    expect(wedges(html)).toEqual([]);
  });

  it('labels every non-zero slice directly with its value and percent', () => {
    const html = pieChartHtml(spec([slice('a', 3), slice('b', 1), slice('c', 0)]), 400);
    expect(wedges(html)).toHaveLength(2);
    expect(html).toContain(`3 · ${percent(0.75)}`);
    expect(html).toContain(`1 · ${percent(0.25)}`);
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it('draws one slice as a full ring', () => {
    const html = pieChartHtml(spec([slice('a', 7), slice('b', 0)]), 400);
    expect(wedges(html)).toHaveLength(1);
    // An arc whose ends meet is dropped by SVG renderers: a full ring is two half arcs on each edge.
    const d = /<path class="chart-slice"[^>]*d="([^"]*)"/.exec(html)![1];
    expect(d.match(/A/g)).toHaveLength(4);
    expect(html).toContain(`7 · ${percent(1)}`);
  });

  it('wraps long labels to the room beside the ring at phone width', () => {
    const long = 'Lokales Zwei-Spieler-Turnier mit sehr langem Namen';
    for (const width of [300, 560]) {
      const html = pieChartHtml(spec([slice('a', 2, long), slice('b', 1, long)]), width);
      const room = Number(/data-label-room="(\d+)"/.exec(html)?.[1]);
      const lines = [...html.matchAll(/<text class="chart-label"[^>]*>([^<]*)<\/text>/g)].map(m => m[1]);
      expect(lines.length).toBeGreaterThan(2);
      for (const line of lines) expect(line.length * PIE_LABEL_CHAR).toBeLessThanOrEqual(room);
      expect(lines.join(' ').replace(/- /g, '')).toContain('Turnier');
    }
  });

  it('gives a screen reader a table with value and share per slice, the zero ones included', () => {
    const html = pieChartHtml(spec([slice('a', 3), slice('b', 1), slice('c', 0)]), 400);
    const table = html.slice(html.indexOf('<table'), html.indexOf('</table>'));
    expect(html).toContain('<div class="sr-only"><table>');
    expect(table).toContain('<caption>Match types</caption>');
    expect(table.match(/<tr>/g)).toHaveLength(4);
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  it('1660 shows Unavailable, not a zero slice, when a value is not a finite non-negative number', () => {
    for (const bad of [NaN, Infinity, -1, '3' as unknown as number, undefined as unknown as number]) {
      const html = pieChartHtml(spec([slice('a', 3), slice('b', bad)]), 400);
      expect(html, String(bad)).toContain('data-chart-unavailable');
      expect(html, String(bad)).not.toContain('<svg');
    }
  });

  it('1660 rounds each share on its own and shows a non-zero share below one percent as <1%', () => {
    expect(piePercent(0)).toBe(percent(0));
    expect(piePercent(1 / 201)).toBe(`<${percent(0.01)}`);
    expect(piePercent(0.005)).toBe(percent(0.01));
    expect(piePercent(0.015)).toBe(percent(0.02));
    expect(piePercent(0.996)).toBe(percent(1));
    // Shares are not forced to sum to 100: three equal thirds read 33% each.
    expect(piePercent(1 / 3)).toBe(percent(0.33));
    const html = pieChartHtml(spec([slice('a', 1), slice('b', 400)]), 400);
    expect(html).toContain(`1 · &lt;${percent(0.01)}`);
    const table = html.slice(html.indexOf('<table'));
    expect(table).toContain(`<td>&lt;${percent(0.01)}</td>`);
    expect(table).not.toContain(`<td>${percent(0)}</td>`);
  });
});

describe('mountPieChart', () => {
  it('1660 paints a hidden host only once it has a width, and not again when it is hidden', () => {
    let notify: (() => void) | undefined;
    vi.stubGlobal('ResizeObserver', class { constructor(cb: (entries: { target: unknown }[]) => void) { notify = () => cb([{ target: host }]); } observe() {} unobserve() {} });
    let paints = 0, html = '';
    const host = { clientWidth: 0, isConnected: true, get innerHTML() { return html; }, set innerHTML(v: string) { paints++; html = v; } } as unknown as HTMLElement & { clientWidth: number };
    mountPieChart(host, spec([slice('a', 3), slice('b', 1)]));
    expect(paints).toBe(0);
    (host as { clientWidth: number }).clientWidth = 333; notify!();
    expect(paints).toBe(1);
    expect(html).toContain('viewBox="0 0 333 ');
    (host as { clientWidth: number }).clientWidth = 0; notify!();
    (host as { clientWidth: number }).clientWidth = 333; notify!();
    expect(paints).toBe(1);
  });
});
