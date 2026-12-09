import type { AdminStats } from '@wobble/shared';
import { isAdminBots } from '@wobble/shared/protocol';
import { BOT_PERSONALITIES, type BotPersonalityId } from '../../config/bot-personality';
import { getLang, t } from '../../i18n';
import { esc } from '../dom';
import { CHART_STYLES, type LineChartSpec } from '../components/line-chart';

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
const dayString = (time: number) => new Date(time).toISOString().slice(0, 10);
const emptyCell = (): BotCell => ({ matches: 0, playerWins: 0, rate: null });

/** Counts are combined before rounding percentages; only the chart is narrowed by level. */
export function adminBots(bots: unknown, asOf: string, period: 7 | 30, level: BotLevelFilter = 'all'): AdminBotsModel | null {
  if (!isAdminBots(bots) || !Number.isFinite(Date.parse(asOf))) return null;
  const end = Date.parse(`${dayString(Date.parse(asOf))}T00:00:00Z`), start = end - (period - 1) * DAY;
  const bucketFor = (day: string): string => {
    const time = Date.parse(`${day}T00:00:00Z`);
    if (period === 7) return day;
    const monday = time - ((new Date(time).getUTCDay() + 6) % 7) * DAY;
    return dayString(Math.max(start, monday));
  };
  const buckets = [...new Set(Array.from({ length: period }, (_, i) => bucketFor(dayString(start + i * DAY))))];
  const table = PERSONALITIES.map(personality => ({ personality, cells: Array.from({ length: 3 }, emptyCell) }));
  const series = PERSONALITIES.map(personality => ({ personality, cells: buckets.map(emptyCell), values: [] as (number | null)[] }));
  let total = 0;
  for (const row of bots.days) {
    if (row.day < dayString(start) || row.day > dayString(end)) continue;
    const index = PERSONALITIES.indexOf(row.personality as BotPersonalityId);
    // The guard rejects unknown personalities. Retain the check if the wire adds one before this client.
    if (index < 0) continue;
    total += row.matches;
    const cell = table[index].cells[row.level];
    cell.matches += row.matches; cell.playerWins += row.playerWins;
    if (level !== 'all' && row.level !== level) continue;
    const point = series[index].cells[buckets.indexOf(bucketFor(row.day))];
    point.matches += row.matches; point.playerWins += row.playerWins;
  }
  const finish = (cell: BotCell): void => { cell.rate = cell.matches > 0 && cell.matches >= bots.minMatches ? Math.round(cell.playerWins / cell.matches * 100) : null; };
  for (const row of table) row.cells.forEach(finish);
  for (const line of series) { line.cells.forEach(finish); line.values = line.cells.map(c => c.rate); }
  return { minMatches: bots.minMatches, total, table, buckets, series };
}

const STYLES = [CHART_STYLES.blue, CHART_STYLES.green, CHART_STYLES.orange, CHART_STYLES.purple, CHART_STYLES.amber, CHART_STYLES.pink];
export function adminBotsChart(stats: AdminStats, period: 7 | 30, level: BotLevelFilter = 'all'): LineChartSpec | null {
  const model = adminBots(stats.bots, stats.asOf, period, level);
  if (!model || !model.total) return null;
  return { id: 'admin-bots-chart', title: t('admin.bots.chart'), days: model.buckets,
    series: model.series.map((s, i) => ({ id: s.personality, label: t(`admin.bots.name.${s.personality}`), style: STYLES[i], values: s.values })) };
}
const cellText = (cell: BotCell): string => t('admin.bots.cell', { n: cell.matches.toLocaleString(getLang()), value: cell.rate === null ? t('admin.bots.tooFew') : `${cell.rate} %` });

export function adminBotsFigures(stats: AdminStats, period: 7 | 30, level: BotLevelFilter = 'all'): string {
  const model = adminBots(stats.bots, stats.asOf, period, level);
  const heading = `<h3>${esc(t('admin.bots.title'))}</h3><p>${esc(t('admin.bots.source'))}</p>`;
  const section = (body: string) => `<section id="admin-bots" class="sect">${heading}${body}</section>`;
  if (!model) return section(`<p>${esc(t('admin.unavailable'))}</p>`);
  const notes = `<p>${esc(t('admin.bots.minimum', { n: model.minMatches }))}</p><p>${esc(t('admin.bots.utc'))}</p>`;
  if (!model.total) return section(`${notes}<p>${esc(t('admin.bots.none'))}</p>`);
  const table = `<table class="admin-bots-table"><caption>${esc(t('admin.bots.caption', { days: period }))}</caption><thead><tr><th scope="col">${esc(t('admin.bots.personality'))}</th>${([0, 1, 2] as const).map(n => `<th scope="col">${esc(t(`menu.diff.${n}`))}</th>`).join('')}</tr></thead><tbody>${model.table.map(row => `<tr><th scope="row">${esc(t(`admin.bots.name.${row.personality}`))}</th>${row.cells.map((cell, i) => `<td data-bots-cell="${row.personality}-${i}">${esc(cellText(cell))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const filters = `<div class="admin-periods" role="group" aria-label="${esc(t('admin.bots.level'))}">${(['all', 0, 1, 2] as const).map(n => `<button id="admin-bots-level-${n}" type="button" class="chip" aria-pressed="${level === n}">${esc(n === 'all' ? t('admin.bots.all') : t(`menu.diff.${n}`))}</button>`).join('')}</div>`;
  // The generic chart table contains percentages; this companion also preserves sparse sample counts and is outside the redraw host.
  const values = `<div class="sr-only" id="admin-bots-values"><table><caption>${esc(t('admin.bots.chart'))} · ${esc(level === 'all' ? t('admin.bots.all') : t(`menu.diff.${level}`))}</caption><thead><tr><th scope="col">${esc(t('admin.rooms.day'))}</th>${model.series.map(s => `<th scope="col">${esc(t(`admin.bots.name.${s.personality}`))}</th>`).join('')}</tr></thead><tbody>${model.buckets.map((day, i) => `<tr><th scope="row">${esc(day)}</th>${model.series.map(s => `<td>${esc(cellText(s.cells[i]))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const sparse = model.series.every(s => s.values.every(v => v === null));
  return section(`${notes}${table}<figure class="admin-chart" data-chart-card="admin-bots-chart"><figcaption>${esc(t('admin.bots.chart'))}</figcaption><p>${esc(t(period === 7 ? 'admin.bots.daily' : 'admin.bots.weekly'))}</p>${filters}${sparse ? `<p data-bots-sparse>${esc(t('admin.bots.tooFew'))}</p>` : ''}<div class="chart" id="admin-bots-chart" data-chart-kind="line" aria-describedby="admin-bots-values"></div>${values}</figure>`);
}
