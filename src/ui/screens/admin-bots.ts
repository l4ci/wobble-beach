import type { AdminStats } from '@wobble/shared';
import { isAdminBots } from '@wobble/shared/protocol';
import { BOT_PERSONALITIES, type BotPersonalityId } from '../../config/bot-personality';
import { t } from '../../i18n';
import { dayKey } from '../../profile/quest-calendar';
import { esc } from '../dom';
import { CHART_STYLES, chartNumber, type LineChartSpec } from '../components/line-chart';

export type BotLevelFilter = 'all' | 0 | 1 | 2;
export interface BotCell { matches: number; playerWins: number; rate: number | null }
export interface AdminBotsModel {
  minMatches: number;
  total: number;
  table: { personality: BotPersonalityId; cells: BotCell[] }[];
  buckets: string[];
  series: { personality: BotPersonalityId; values: (number | null)[]; cells: BotCell[] }[];
}
const PERSONALITIES = Object.keys(BOT_PERSONALITIES) as BotPersonalityId[];
const DAY = 86_400_000;
const emptyCell = (): BotCell => ({ matches: 0, playerWins: 0, rate: null });

/** Counts are combined before rounding percentages; only the chart is narrowed by level. Every cell with a match has a rate. */
export function adminBots(bots: unknown, asOf: string, period: 7 | 30, level: BotLevelFilter = 'all'): AdminBotsModel | null {
  const asOfTime = Date.parse(asOf);
  if (!isAdminBots(bots) || !Number.isFinite(asOfTime)) return null;
  const end = Math.floor(asOfTime / DAY) * DAY, start = end - (period - 1) * DAY;
  // The monthly view starts each UTC week on Monday, clipped to the selected window.
  const bucketFor = (time: number): string => dayKey((period === 7 ? time
    : Math.max(start, time - ((new Date(time).getUTCDay() + 6) % 7) * DAY)) / DAY);
  const buckets = [...new Set(Array.from({ length: period }, (_, i) => bucketFor(start + i * DAY)))];
  const table = PERSONALITIES.map(personality => ({ personality, cells: Array.from({ length: 3 }, emptyCell) }));
  const series = PERSONALITIES.map(personality => ({ personality, cells: buckets.map(emptyCell), values: [] as (number | null)[] }));
  let total = 0;
  for (const row of bots.days) {
    const time = Date.parse(row.day);
    if (time < start || time > end) continue;
    const index = PERSONALITIES.indexOf(row.personality as BotPersonalityId);
    total += row.matches;
    const cell = table[index].cells[row.level];
    cell.matches += row.matches; cell.playerWins += row.playerWins;
    if (level !== 'all' && row.level !== level) continue;
    const point = series[index].cells[buckets.indexOf(bucketFor(time))];
    point.matches += row.matches; point.playerWins += row.playerWins;
  }
  const finish = (cell: BotCell): number | null => cell.rate = cell.matches > 0 ? Math.round(cell.playerWins / cell.matches * 100) : null;
  for (const row of table) row.cells.forEach(finish);
  for (const line of series) line.values = line.cells.map(finish);
  return { minMatches: bots.minMatches, total, table, buckets, series };
}

const STYLES = Object.values(CHART_STYLES);
export function adminBotsChart(stats: AdminStats, period: 7 | 30, level?: BotLevelFilter): LineChartSpec | null {
  const model = adminBots(stats.bots, stats.asOf, period, level);
  if (!model?.total) return null;
  return { id: 'admin-bots-chart', title: t('admin.bots.chart'), days: model.buckets, emptyText: t('admin.bots.none'),
    series: model.series.map((s, i) => ({ id: s.personality, label: t(`admin.bots.name.${s.personality}`), style: STYLES[i], values: s.values,
      valueLabels: s.cells.map(cell => cellText(cell, model.minMatches)), marked: s.cells.map(cell => isSmall(cell, model.minMatches)) })) };
}
/** One mark level: a rate from fewer matches than the server minimum is a small sample. */
const isSmall = (cell: BotCell, minMatches: number): boolean => cell.rate !== null && cell.matches < minMatches;
/** The same words in the table, the pointer readout and the chart's value table, so the mark never rests on colour alone. */
const cellText = (cell: BotCell, minMatches: number): string => {
  const rate = `${cell.rate} %`;
  return t('admin.bots.cell', { n: chartNumber(cell.matches),
    value: cell.rate === null ? t('admin.chart.noData') : isSmall(cell, minMatches) ? t('admin.bots.small', { value: rate }) : rate });
};

export function adminBotsFigures(stats: AdminStats, period: 7 | 30, level: BotLevelFilter = 'all'): string {
  const model = adminBots(stats.bots, stats.asOf, period, level);
  const section = (body: string) => `<section id="admin-bots" class="sect"><h3>${esc(t('admin.bots.title'))}</h3><p>${esc(t('admin.bots.source'))}</p>${body}</section>`;
  if (!model) return section(`<p>${esc(t('admin.unavailable'))}</p>`);
  const notes = `<p>${esc(t('admin.bots.minimum', { n: model.minMatches }))}</p><p>${esc(t('admin.bots.utc'))}</p>`;
  if (!model.total) return section(`${notes}<p>${esc(t('admin.bots.none'))}</p>`);
  const table = `<table class="admin-bots-table"><caption>${esc(t('admin.bots.caption', { days: period }))}</caption><thead><tr><th scope="col">${esc(t('admin.bots.personality'))}</th>${([0, 1, 2] as const).map(n => `<th scope="col">${esc(t(`menu.diff.${n}`))}</th>`).join('')}</tr></thead><tbody>${model.table.map(row => `<tr><th scope="row">${esc(t(`admin.bots.name.${row.personality}`))}</th>${row.cells.map((cell, i) => `<td${isSmall(cell, model.minMatches) ? ' class="admin-bots-small"' : ''} data-bots-cell="${row.personality}-${i}">${esc(cellText(cell, model.minMatches))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const filters = `<div class="admin-periods" role="group" aria-label="${esc(t('admin.bots.level'))}">${(['all', 0, 1, 2] as const).map(n => `<button id="admin-bots-level-${n}" type="button" class="chip" aria-pressed="${level === n}">${esc(n === 'all' ? t('admin.bots.all') : t(`menu.diff.${n}`))}</button>`).join('')}</div>`;
  return section(`${notes}${table}<figure class="admin-chart"><figcaption>${esc(t('admin.bots.chart'))}</figcaption><p>${esc(t(period === 7 ? 'admin.bots.daily' : 'admin.bots.weekly'))}</p>${filters}<div class="chart" id="admin-bots-chart"></div></figure>`);
}
