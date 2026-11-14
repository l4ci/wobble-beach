import type { QuestInstance, QuestState } from '../../config/quests';
import type { SessionQuery, SessionView } from '../context';
import type { QuestUi } from '../contracts/quests';
import { questDefinition } from '../../profile/quest-catalogue';
import { botDifficultyName } from '../../profile/bot-label';
import { colorLabel, type ColorName } from '../../data/colors';
import { onLangChange, t, textKey } from '../../i18n';
import { esc } from '../dom';
import { itemLabel } from '../item-label';
import { tabRow } from './tab-row';

export interface QuestPorts {
  session: Pick<SessionView, 'profile' | 'profiles'>;
  query: Pick<SessionQuery, 'features' | 'profileAt'>;
  quests?: QuestUi;
}
interface PanelOptions { profileId(): string | null; period?: 'daily' | 'weekly'; pause?: boolean }
type Period = 'daily' | 'weekly';
let panelSequence = 0;

function goal(q: QuestInstance): string {
  const p = q.params;
  const name = p.color ? colorLabel(p.color as ColorName) : p.item ? itemLabel(p.item) : p.ball ? itemLabel(p.ball) : p.botLevel !== undefined ? botDifficultyName(p.botLevel) : '';
  return t(textKey(`quests.goal.${q.typeId}`), { name });
}
function restriction(q: QuestInstance): string {
  if (q.typeId === 'D04' || q.typeId === 'W03' || q.typeId === 'W04') return t('quests.bot');
  if (q.typeId === 'D08') return t('quests.turbo');
  if (q.typeId === 'D12') return t('quests.bo3');
  const kind = questDefinition(q.typeId)?.restriction ?? 'standard';
  const modifier = q.params.rule === 'gravity' ? q.params.value === 1.4 ? 'jupiter' : 'moon' : q.params.rule === 'ball' ? q.params.value === .7 ? 'small' : 'huge' : q.params.rule === 'speed' ? 'speed' : 'touches';
  return kind === 'custom' ? t('quests.custom', { modifier: t(`quests.modifier.${modifier}`) }) : t(`quests.${kind}`);
}
function row(q: QuestInstance, pending: readonly string[]): string {
  const phase = q.receipt ? pending.includes(q.receipt) ? 'complete-pending' : 'credited' : q.progress > 0 ? 'in-progress' : 'open';
  const label = goal(q);
  return `<li data-quest-row="${esc(q.id)}" data-quest-status="${phase}" class="quest-row"><div class="quest-goal"><strong>${esc(label)}</strong><b class="quest-gold">${esc(t('quests.gold', { n: q.gold }))}</b></div><p class="quest-restriction">${esc(restriction(q))}</p><div class="quest-progress-label"><span>${q.progress} / ${q.target}</span>${phase === 'credited' ? `<span class="quest-credit">✓ ${esc(t('quests.credited', { n: q.gold }))}</span>` : phase === 'complete-pending' ? `<span class="quest-pending">${esc(t('quests.pending'))}</span>` : ''}</div><div class="quest-progress" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="${q.target}" aria-valuenow="${q.progress}"><span style="width:${100 * q.progress / q.target}%"></span></div>${q.goalUpdated ? `<p class="quest-updated">${esc(t('quests.updated'))}</p>` : ''}</li>`;
}
function contents(ctx: QuestPorts, id: string | null, period: Period, pause: boolean, scope: string): string {
  if (!id) return `<p data-quest-state="no-profile">${esc(t('quests.noProfile'))}</p>`;
  const view = ctx.quests?.view(id);
  if (!view || view.status === 'loading') return `<p role="status" data-quest-state="loading">${esc(t('quests.loading'))}</p>`;
  if (view.status === 'unsupported') return `<p data-quest-state="unsupported">${esc(t('quests.unsupported'))}</p>`;
  const state = view.state;
  const error = view.status === 'error' ? `<div class="quest-error" role="status"><p>${esc(t('quests.error'))}</p><button type="button" class="btn" data-quest-retry="save">${esc(t('quests.retry'))}</button></div>` : '';
  if (!state) {
    const status = view.status === 'saving' ? 'saving' : 'loading';
    return error || `<p role="status" data-quest-state="${status}">${esc(t(`quests.${status}`))}</p>`;
  }
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `${error}<div data-quest-tabs aria-label="${esc(t('quests.title'))}"></div><div id="${scope}-list" role="tabpanel" aria-labelledby="${scope}-tab-${period}"><ul class="quest-list" data-quest-period="${period}">${state[period].quests.map(q => row(q, view.pendingReceiptIds)).join('')}</ul></div><footer class="quest-footer"><p>${esc(t(period === 'daily' ? 'quests.dailyReset' : 'quests.weeklyReset'))}</p>${state.zone !== zone ? `<p class="quest-zone">${esc(t('quests.zone', { zone: state.zone }))}</p>` : ''}${pause ? `<p class="quest-durable">${esc(t('quests.durable'))}</p>` : ''}${state.archived.length ? `<p class="quest-previous">${esc(t('quests.previous'))}</p>` : ''}</footer>`;
}
// tabRow mounts its own buttons after the template, so compare the source markup rather than innerHTML.
const markup = new WeakMap<HTMLElement, string>();
/** Keep identical nodes for WebKit's pending clicks, and restore live focus after changed data. */
function paint(root: HTMLElement, html: string, period: Period, onTab: (period: Period) => void): void {
  const changed = markup.get(root) !== html;
  const active = document.activeElement as HTMLElement | null;
  const selector = active && root.contains(active) ? active.id ? `#${active.id}` : active.dataset.questRetry ? '[data-quest-retry]' : null : null;
  if (changed) {
    root.innerHTML = html;
    markup.set(root, html);
  }
  const tabs = root.querySelector<HTMLElement>('[data-quest-tabs]');
  if (tabs) {
    tabRow(tabs, [
      { id: 'daily', label: t('quests.daily'), controls: `${root.id}-list`, elId: `${root.id}-tab-daily` },
      { id: 'weekly', label: t('quests.weekly'), controls: `${root.id}-list`, elId: `${root.id}-tab-weekly` },
    ], period, id => onTab(id as Period));
  }
  if (changed && selector) (root.querySelector<HTMLElement>(selector) ?? root.querySelector<HTMLElement>('#quest-close'))?.focus();
}
function bind(root: HTMLElement, ctx: QuestPorts, selected: () => string | null): void {
  root.addEventListener('click', event => {
    const control = (event.target as Element | null)?.closest<HTMLElement>('[data-quest-retry]');
    if (!control || !root.contains(control)) return;
    const id = selected();
    if (id) void ctx.quests?.retry(id).catch(() => {
      // The service publishes persistence failures as status 'error'; retry owns no second UI message.
    });
  });
}
/** Canonical inline card; catalog and main menu consume exactly this factory. Reads never activate quests. */
export function mountQuestPanel(root: HTMLElement, ctx: QuestPorts, options: PanelOptions): { render(): void } {
  root.classList.add('quest-panel');
  const list = mountList(root, ctx, options, true);
  ctx.quests?.subscribe(list.render);
  onLangChange(list.render);
  list.render();
  return list;
}

/** Quest content inside the same screen card as Stats; shared atoms inherit the card's typography. */
export function mountQuestList(root: HTMLElement, ctx: QuestPorts, options: PanelOptions) {
  return mountList(root, ctx, options, false);
}

function mountList(root: HTMLElement, ctx: QuestPorts, options: PanelOptions, heading: boolean) {
  let period = options.period ?? 'daily';
  const scope = root.id || `quest-panel-${++panelSequence}`; root.id = scope;
  function render(): void {
    root.hidden = !ctx.query.features.quests;
    if (root.hidden) return;
    const profile = ctx.session.profiles.find(p => p.id === options.profileId());
    const title = heading ? `<h2>${esc(t('quests.title'))}${profile ? ` <span>· ${esc(profile.name)}</span>` : ''}</h2>` : '';
    paint(root, `${title}${contents(ctx, options.profileId(), period, options.pause ?? false, scope)}`, period, value => { period = value; render(); });
  }
  bind(root, ctx, options.profileId);
  return { render, setPeriod(value: Period): void { period = value; } };
}

/** Accessible compact entry summary; receipts still pending a save are excluded from its completed count. */
export function questSummary(state: QuestState | null, pending: readonly string[]): string {
  const count = (kind: Period): number => state?.[kind].quests.filter(q => q.receipt && !pending.includes(q.receipt)).length ?? 0;
  return t('quests.summary', { daily: count('daily'), weekly: count('weekly') });
}

/** Current daily and weekly goals still below target; null means the board is not available. */
export function questOpenCount(state: QuestState | null): number | null {
  if (!state) return null;
  return [...state.daily.quests, ...state.weekly.quests].filter(quest => quest.progress < quest.target).length;
}
