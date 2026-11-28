import { afterEach, describe, expect, it } from 'vitest';
import { PIE_LABEL_CHAR, pieChartHtml, type PieChartSpec, type PieSlice } from '../../../src/ui/components/pie-chart';
import { getLang, setLang, t } from '../../../src/i18n';

afterEach(() => setLang('de'));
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
});
