import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminBotDay, AdminStats } from '@wobble/shared';
import { isAdminBots, isAdminStats } from '@wobble/shared/protocol';
import { adminBots, adminBotsChart, adminBotsFigures } from '../../../src/ui/screens/admin-bots';
import { adminCharts, adminFigures, mountAdmin } from '../../../src/ui/screens/admin';
import { lineChartHtml } from '../../../src/ui/components/line-chart';
import { LANGS, loadLang, setLang, t } from '../../../src/i18n';
import type { UiContext } from '../../../src/ui/context';
import { stubDocument } from './fake-dom';

afterEach(() => { vi.unstubAllGlobals(); setLang('de'); });

// asOf 2026-11-07 is a Saturday: the 7-day window is 11-01..11-07, the 30-day window 10-09 (Friday)..11-07.
const AS_OF = '2026-11-07T10:00:00.000Z';
const row = (day: string, personality: AdminBotDay['personality'], level: number, matches: number, playerWins: number): AdminBotDay => ({ day, personality, level, matches, playerWins });
const bots = (days: AdminBotDay[], minMatches = 10) => ({ window: 'utc-days' as const, minMatches, days });
const base: AdminStats = {
  asOf: AS_OF, accounts: { total: 1, new7Days: 0, new30Days: 0, unknownCreatedAt: 0 }, devices: { guests: 0, new7Days: 0, new30Days: 0 },
  storage: { databaseBytes: null, documents: 0, tombstones: 0, documentBytes: 0, accountDocuments: 0, accountDocumentBytes: 0 },
};
const DATA = [
  row('2026-11-07', 'classic', 0, 8, 6), row('2026-11-06', 'classic', 0, 4, 3), // 12 matches, 9 wins in 7 days: 75 %
  row('2026-11-02', 'smasher', 2, 10, 2), // 20 %
  row('2026-10-20', 'classic', 0, 20, 5), // only in the 30-day window
  row('2026-10-08', 'classic', 0, 50, 50), // outside both windows
  row('2026-11-05', 'wall', 1, 3, 1), // 33 %, small sample
];

it('2159 reports 7/30-day counts and weighted player win rates', () => {
  const seven = adminBots(bots(DATA), AS_OF, 7)?.table[0].cells[0] ?? null;
  const thirty = adminBots(bots(DATA), AS_OF, 30)?.table[0].cells[0] ?? null;
  console.info('AC-1 fixture classic/easy:', JSON.stringify({ seven, thirty, section: adminBotsFigures({ ...base, bots: bots(DATA) }, 7).includes('id="admin-bots"') }));
  expect(seven).toEqual({ matches: 12, playerWins: 9, rate: 75, small: false });
  expect(thirty).toEqual({ matches: 32, playerWins: 14, rate: 44, small: false });
});

describe('2159 bot matches: wire guard', () => {
  it('accepts a well-formed section and an empty one', () => {
    expect(isAdminBots(bots(DATA))).toBe(true);
    expect(isAdminBots(bots([]))).toBe(true);
  });
  it('rejects a malformed section', () => {
    for (const bad of [null, {}, { ...bots(DATA), window: 'rolling' }, { ...bots(DATA), minMatches: -1 }, { ...bots(DATA), minMatches: 1.5 }, { ...bots(DATA), days: 'x' },
      bots([row('11-07', 'classic', 0, 1, 0)]), bots([row('2026-11-07', 'classic', 3, 1, 0)]), bots([row('2026-11-07', 'classic', 0, 1, 2)]),
      bots([row('2026-11-07', 'classic', 0, -1, 0)]), bots([{ ...row('2026-11-07', 'classic', 0, 1, 0), personality: '' as never }])]) expect(isAdminBots(bad), JSON.stringify(bad)).toBe(false);
  });
  it('keeps stats without bots valid for older servers', () => {
    expect(isAdminStats(base)).toBe(true);
    expect(isAdminStats({ ...base, bots: { broken: true } })).toBe(true);
  });
});

describe('2159 bot matches: model', () => {
  it('adds the days of the period into personality x level cells, with a rate from one match on', () => {
    const m = adminBots(bots(DATA), AS_OF, 7)!;
    expect(m.minMatches).toBe(10);
    expect(m.total).toBe(25);
    expect(m.table.map(r => r.personality)).toEqual(['classic', 'wall', 'smasher', 'lobber', 'trickster', 'sprinter']);
    const cell = (p: string, level: number) => m.table.find(r => r.personality === p)!.cells[level];
    expect(cell('classic', 0)).toEqual({ matches: 12, playerWins: 9, rate: 75, small: false });
    expect(cell('smasher', 2)).toEqual({ matches: 10, playerWins: 2, rate: 20, small: false });
    expect(cell('wall', 1)).toEqual({ matches: 3, playerWins: 1, rate: 33, small: true });
    expect(cell('lobber', 1)).toEqual({ matches: 0, playerWins: 0, rate: null, small: false });
    const month = adminBots(bots(DATA), AS_OF, 30)!;
    expect(month.total).toBe(45);
    expect(month.table[0].cells[0]).toEqual({ matches: 32, playerWins: 14, rate: 44, small: false });
  });
  it('marks rates from fewer matches than the server minimum as a small sample', () => {
    const marked = (min: number) => adminBotsFigures({ ...base, bots: bots(DATA, min) }, 7).match(/<td[^>]*data-bots-cell="wall-1"[^>]*>/)![0];
    expect(marked(10)).toContain('admin-bots-small');
    expect(marked(3)).not.toContain('admin-bots-small');
  });
  it('buckets the last 7 UTC days, or ISO weeks for 30 days named by their first day in the window', () => {
    expect(adminBots(bots([]), AS_OF, 7)!.buckets).toEqual(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07']);
    expect(adminBots(bots([]), AS_OF, 30)!.buckets).toEqual(['2026-10-09', '2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02']);
  });
  it('gives one series per personality with the player win rate per bucket, a gap only without a match', () => {
    const days = [row('2026-11-07', 'classic', 0, 6, 3), row('2026-11-07', 'classic', 2, 4, 4), row('2026-11-06', 'classic', 0, 9, 9), row('2026-11-01', 'trickster', 1, 10, 1)];
    const all = adminBots(bots(days), AS_OF, 7)!;
    expect(all.series.map(s => s.personality)).toEqual(['classic', 'wall', 'smasher', 'lobber', 'trickster', 'sprinter']);
    expect(all.series[0].values).toEqual([null, null, null, null, null, 100, 70]);
    expect(all.series[4].values).toEqual([10, null, null, null, null, null, null]);
    expect(all.series[1].values.every(v => v === null)).toBe(true);
    // The level filter narrows the chart only; the table keeps every level.
    const easy = adminBots(bots(days), AS_OF, 7, 0)!;
    expect(easy.series[0].values.slice(5)).toEqual([100, 50]);
    expect(easy.series[4].values[0]).toBeNull();
    expect(easy.table[0].cells[2]).toEqual({ matches: 4, playerWins: 4, rate: 100, small: true });
    const weeks = adminBots(bots([row('2026-11-02', 'wall', 1, 6, 6), row('2026-11-07', 'wall', 2, 4, 0), row('2026-10-09', 'wall', 0, 10, 5)]), AS_OF, 30)!;
    expect(weeks.series[1].values).toEqual([50, null, null, null, 60]);
  });
  it('is unavailable when the section is missing or malformed', () => {
    expect(adminBots(undefined, AS_OF, 7)).toBeNull();
    expect(adminBots({ window: 'utc-days', minMatches: 10, days: [{ day: 'x' }] }, AS_OF, 7)).toBeNull();
    expect(adminBots(bots([]), 'not a date', 7)).toBeNull();
  });
});

describe('2159 bot matches: section', () => {
  const section = (stats: AdminStats, period: 7 | 30 = 7, level: 'all' | 0 | 1 | 2 = 'all') => adminBotsFigures(stats, period, level);
  it('shows source, minimum, the personality x level table and the level filter', () => {
    const html = section({ ...base, bots: bots(DATA) });
    expect(html).toContain('id="admin-bots"');
    expect(html).toContain(t('admin.bots.title'));
    expect(html).toContain(t('admin.bots.source'));
    expect(html).toContain(t('admin.bots.minimum', { n: 10 }));
    expect(html).toContain(t('admin.bots.caption', { days: 7 }));
    expect(html).toContain(t('admin.bots.name.smasher'));
    expect(html).toContain(t('menu.diff.2'));
    expect(html).toMatch(/data-bots-cell="classic-0"[^>]*>[^<]*12[^<]*75\s?%/);
    expect(html).toMatch(/data-bots-cell="wall-1"[^>]*>[^<]*3[^<]*33\s?%[^<]*kleine Stichprobe/);
    expect(html).toMatch(/<td class="admin-bots-small" data-bots-cell="wall-1"/);
    expect(html).toMatch(/<td data-bots-cell="smasher-2"/);
    expect(html).toMatch(/data-bots-cell="lobber-1"[^>]*>0 Matches · keine Daten</);
    expect(html).toMatch(/<button id="admin-bots-level-all"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/<button id="admin-bots-level-2"[^>]*aria-pressed="false"/);
    expect(html).toContain('id="admin-bots-chart"');
  });
  it('preserves sample counts and names small samples in the accessible chart values', () => {
    const html = lineChartHtml(adminBotsChart({ ...base, bots: bots(DATA) }, 7)!, 560);
    const values = html.slice(html.indexOf('<tbody>'));
    expect(values).toContain('5. Nov.');
    expect(values).toContain('3 Matches · 33 %, kleine Stichprobe');
    expect(values).toContain('10 Matches · 20 %<');
    expect(values).toContain('0 Matches · keine Daten');
    expect(values).not.toMatch(/>0 %|[^0-9]0 %/);
    const sparse = lineChartHtml(adminBotsChart({ ...base, bots: bots([row('2026-11-07', 'wall', 1, 3, 1)]) }, 7)!, 560);
    expect(sparse).toContain('class="chart-marker"');
    expect(sparse).toContain('class="chart-mark"');
    expect(sparse).toContain('3 Matches · 33 %, kleine Stichprobe');
  });
  it('rings small-sample chart points only', () => {
    const spec = adminBotsChart({ ...base, bots: bots(DATA) }, 7)!;
    expect(spec.series![1].marked).toEqual([false, false, false, false, true, false, false]);
    expect(spec.series![2].marked).toEqual(Array(7).fill(false));
    const rings = (s: typeof spec) => lineChartHtml(s, 560).match(/class="chart-mark"/g)?.length ?? 0;
    expect(rings(spec)).toBe(3); // classic 11-06 and 11-07, wall 11-05; smasher 11-02 has 10 matches
    expect(rings({ ...spec, series: spec.series!.map(s => ({ ...s, marked: undefined })) })).toBe(0);
  });
  it('says no "too few" in any language; the minimum note names the small-sample mark', async () => {
    for (const lang of LANGS) {
      await loadLang(lang);
      setLang(lang);
      const html = section({ ...base, bots: bots(DATA) });
      expect(html, lang).not.toContain('tooFew');
      expect(html, lang).toContain(t('admin.bots.small', { value: '33 %' }));
      expect(t('admin.bots.minimum', { n: 10 }), lang).toContain('10');
    }
    setLang('en');
    expect(t('admin.bots.minimum', { n: 10 })).toMatch(/fewer than 10 matches are marked as a small sample/);
    expect(section({ ...base, bots: bots(DATA) })).not.toMatch(/too few/i);
  });
  it('states signed-in verification, exclusions, minimum and UTC weeks in both primary languages', () => {
    const stats = { ...base, bots: bots(DATA) };
    for (const lang of ['de', 'en'] as const) {
      setLang(lang);
      const html = section(stats, 30);
      for (const key of ['admin.bots.source', 'admin.bots.minimum', 'admin.bots.utc', 'admin.bots.weekly'] as const) {
        expect(html).toContain(t(key, { n: 10 }));
      }
      expect(t('admin.bots.source')).toMatch(lang === 'de' ? /Gäste.*unsignierte/ : /Guests.*unsigned/);
    }
  });
  it('marks the pressed level', () => {
    expect(section({ ...base, bots: bots(DATA) }, 7, 1)).toMatch(/<button id="admin-bots-level-1"[^>]*aria-pressed="true"/);
  });
  it('states none without a table when the period has no bot match', () => {
    const html = section({ ...base, bots: bots([row('2026-10-20', 'classic', 0, 20, 5)]) });
    expect(html).toContain(t('admin.bots.none'));
    expect(html).not.toContain('<table');
    expect(html).not.toContain('admin-bots-chart');
    expect(section({ ...base, bots: bots([row('2026-10-20', 'classic', 0, 20, 5)]) }, 30)).toContain('<table');
  });
  it('states unavailable when the section is missing or malformed', () => {
    for (const stats of [base, { ...base, bots: { window: 'utc-days', minMatches: 10, days: null } as never }]) {
      const html = section(stats);
      expect(html).toContain('id="admin-bots"');
      expect(html).toContain(t('admin.unavailable'));
      expect(html).not.toContain('<table');
    }
  });
  it('appears in the Statistics tab even when tracking is unavailable', () => {
    const html = adminFigures({ ...base, tracking: { coverage: 'unavailable' }, bots: bots(DATA) }, 'statistics', 7);
    expect(html).toContain('id="admin-bots"');
    expect(adminFigures({ ...base, bots: bots(DATA) }, 'accounts', 7)).not.toContain('id="admin-bots"');
  });
  it('charts one series per personality in distinct looks, gaps under the minimum, as win rate', () => {
    const spec = adminBotsChart({ ...base, bots: bots(DATA) }, 7)!;
    expect(spec.id).toBe('admin-bots-chart');
    expect(spec.days).toHaveLength(7);
    expect(spec.series).toHaveLength(6);
    expect(new Set(spec.series!.map(s => `${s.style.color}|${s.style.dash}|${s.style.marker}`)).size).toBe(6);
    expect(spec.series![0].label).toBe(t('admin.bots.name.classic'));
    expect(spec.series![0].values).toEqual([null, null, null, null, null, 75, 75]);
    expect(spec.series![2].values[1]).toBe(20);
    expect(lineChartHtml(spec, 560)).toContain('class="chart-line"');
    expect(adminCharts({ ...base, bots: bots(DATA) }, 'statistics', 7, { botLevel: 1 }).find(c => c.spec.id === 'admin-bots-chart')).toBeTruthy();
    expect(adminBotsChart(base, 7)).toBeNull();
  });
});

describe('2159 bot matches: screen', () => {
  function dom() {
    const nodes = new Map<string, ReturnType<typeof node>>();
    function node() {
      const listeners = new Map<string, () => void>();
      return { id: '', hidden: true, disabled: false, textContent: '', innerHTML: '', style: {}, title: '', dataset: {}, focused: 0,
        classList: { toggle() {} }, setAttribute() {}, removeAttribute() {},
        focus() { this.focused++; }, appendChild(child: unknown) { const element = child as ReturnType<typeof node>; nodes.set(element.id, element); },
        addEventListener: (event: string, handler: () => void) => listeners.set(event, handler), fire: (event: string) => listeners.get(event)?.(),
        querySelectorAll: () => [], querySelector: () => node(), insertAdjacentHTML: insert };
    }
    function get(id: string) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
    function insert(_position: string, html: string) { for (const match of html.matchAll(/id="([^"]+)"/g)) get(match[1]); }
    stubDocument({ createElement: node, addEventListener() {}, getElementById: get, querySelector: () => null });
    return { get, root: node() as unknown as HTMLElement };
  }
  it('keeps the level filter across period switch and refresh, resets it on open', () => {
    const d = dom(), refresh = vi.fn(async () => {});
    const ctx = { admin: { view: { allowed: true, stats: { ...base, bots: bots(DATA) }, status: 'ready', accounts: null, accountsStatus: 'idle' }, refresh, loadAccounts: vi.fn(async () => {}), open: vi.fn() }, router: { show: vi.fn() } } as unknown as UiContext;
    const screen = mountAdmin(d.root, ctx, () => {});
    screen.show();
    d.get('admin-tab-statistics').fire('click');
    const pressed = (level: string) => new RegExp(`<button id="admin-bots-level-${level}"[^>]*aria-pressed="true"`).test(d.get('admin-figures').innerHTML);
    expect(pressed('all')).toBe(true);
    d.get('admin-bots-level-2').fire('click');
    expect(pressed('2')).toBe(true);
    expect(d.get('admin-bots-level-2').focused).toBeGreaterThan(0);
    d.get('admin-period-30').fire('click');
    expect(pressed('2')).toBe(true);
    expect(d.get('admin-figures').innerHTML).toContain(t('admin.bots.caption', { days: 30 }));
    d.get('admin-refresh').fire('click');
    screen.render();
    expect(pressed('2')).toBe(true);
    screen.show();
    d.get('admin-tab-statistics').fire('click');
    expect(pressed('all')).toBe(true);
  });
});
