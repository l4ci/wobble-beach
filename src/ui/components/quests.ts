import type { QuestInstance, QuestState } from '../../config/quests';
import type { SessionQuery, SessionView } from '../context';
import type { QuestUi } from '../contracts/quests';
import { onLangChange, t } from '../../i18n';
import { questGoalKey } from '../text-keys';
import { esc } from '../dom';
import { calendarAt, questCountdown } from '../../profile/quest-calendar';
import { questEnded, questEndsAt } from '../../profile/quest-catalogue';
import { mountRichHelpTip } from './help-tip';
import { QUEST_CHECK, QUEST_COIN, questIcon, questSavingMark, type QuestSavingMark } from './quest-icons';
import { questHelpHtml, questParamName } from './quest-help';
import { tabRow } from './tab-row';
import { GOLD_COIN } from './gold-chip';
import type { EconomyPorts } from '../contracts/economy';

export interface QuestPorts {
  session: Pick<SessionView, 'profile' | 'profiles'>;
  query: Pick<SessionQuery, 'features' | 'profileAt'>;
  quests?: QuestUi;
  /** The server's economy (#1346): offline, a claim button is disabled and says why. */
  economy?: Pick<EconomyPorts, 'mode'>;
  /** Clock for the reset countdown; the catalog pins it, the game uses the real one. */
  now?: () => number;
}
interface PanelOptions { profileId(): string | null; period?: 'daily' | 'weekly'; pause?: boolean }
type Period = 'daily' | 'weekly';
let panelSequence = 0;

const now = (ctx: QuestPorts): number => ctx.now?.() ?? Date.now();
/** The countdown text is not part of the painted markup, so a minute tick never rebuilds the list. */
function tickCountdown(root: HTMLElement, ctx: QuestPorts): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-quest-reset]')) {
    const period = el.dataset.questReset === 'weekly' ? 'weekly' : 'daily';
    const { text, urgent } = questCountdown(Number(el.dataset.questNext) - now(ctx), period, {
      day: t('quests.unit.day'), hour: t('quests.unit.hour'), minute: t('quests.unit.minute'),
    });
    const message = t(period === 'daily' ? 'quests.dailyReset' : 'quests.weeklyReset', { time: text });
    if (el.textContent !== message) el.textContent = message;
    el.classList.toggle('quest-reset-urgent', urgent);
  }
}
/** Same for an event quest's deadline: `data-quest-ends` is the event's end; a minute tick fills the text. */
function tickEnds(root: HTMLElement, ctx: QuestPorts): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-quest-ends]')) {
    const { text, urgent } = questCountdown(Number(el.dataset.questEnds) - now(ctx), 'daily', {
      day: t('quests.unit.day'), hour: t('quests.unit.hour'), minute: t('quests.unit.minute'),
    });
    const message = t('quests.eventEnds', { time: text });
    if (el.textContent !== message) el.textContent = message;
    el.classList.toggle('quest-reset-urgent', urgent);
  }
}
function goal(q: QuestInstance): string {
  return t(questGoalKey(q.typeId), { name: questParamName(q) });
}
/** The clock a row needs for event quests (#1586): the time now and the next reset of its period. */
export interface QuestRowClock { now: number; reset: number }
/** A finished quest without a receipt waits for its claim (#1408); a receipt still saving is `complete-pending`. An event quest not paid when its event ends is `ended`. */
function questPhase(q: QuestInstance, pending: readonly string[], at = Date.now()) {
  if (!q.receipt && questEnded(q, at)) return 'ended';
  return q.receipt ? pending.includes(q.receipt) ? 'complete-pending' : 'credited' : q.progress >= q.target ? 'claimable' : q.progress > 0 ? 'in-progress' : 'open';
}
/** The claim button of a finished quest (#1408): the achievement claim look (coin and amount); the aria-label names goal and gold. */
function claimButton(q: QuestInstance, label: string, offline = false): string {
  return `<button type="button" class="ach-claim quest-claim" data-quest-claim="${esc(q.id)}"${offline ? ` disabled title="${esc(t('screens.shop.needsConnection'))}"` : ''} aria-label="${esc(t('quests.claimAria', { n: q.gold, name: label }) + (offline ? `. ${t('screens.shop.needsConnection')}` : ''))}">${GOLD_COIN}<span aria-hidden="true">${q.gold}</span></button>`;
}
/** The deadline line of an event quest that stops paying before its period resets; empty for every other row. */
function eventEnds(q: QuestInstance, phase: string, clock?: QuestRowClock): string {
  const end = questEndsAt(q);
  return end !== null && ['open', 'in-progress', 'claimable'].includes(phase) && clock && end < clock.reset ? `<p class="quest-event-ends" data-quest-ends="${end}"></p>` : '';
}
const endedText = (): string => esc(t('quests.ended'));
function row(q: QuestInstance, pending: readonly string[], offline = false, clock?: QuestRowClock): string {
  const phase = questPhase(q, pending, clock?.now);
  const label = goal(q);
  return `<li data-quest-row="${esc(q.id)}" data-quest-status="${phase}" class="quest-row"><div class="quest-goal"><strong>${esc(label)}</strong>${phase === 'claimable' ? claimButton(q, label, offline) : `<b class="quest-gold">${phase === 'ended' ? endedText() : esc(t('quests.gold', { n: q.gold }))}</b>`}<span class="quest-help" data-quest-help data-label="${esc(t('quests.help.label', { name: label }))}"><template>${questHelpHtml(q)}</template></span></div><div class="quest-progress-label"><span>${q.progress} / ${q.target}</span>${phase === 'credited' ? `<span class="quest-credit">✓ ${esc(t('quests.credited', { n: q.gold }))}</span>` : phase === 'complete-pending' ? `<span class="quest-pending">${esc(t('quests.pending'))}</span>` : ''}</div><div class="quest-progress" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="${q.target}" aria-valuenow="${q.progress}"><span style="width:${100 * q.progress / q.target}%"></span></div>${q.goalUpdated ? `<p class="quest-updated">${esc(t('quests.updated'))}</p>` : ''}${eventEnds(q, phase, clock)}</li>`;
}
/** One line: icon, name, progress as numbers and a thin bar, gold, then the help button. Icon, coin and check are decoration; status and amount are text for screen readers. */
export function questLineRow(q: QuestInstance, pending: readonly string[], savingMark: QuestSavingMark = 'clock', offline = false, clock?: QuestRowClock): string {
  const phase = questPhase(q, pending, clock?.now);
  const label = goal(q);
  const status = phase === 'credited' ? t('quests.credited', { n: q.gold }) : phase === 'complete-pending' ? t('quests.pending') : '';
  const gold = t('quests.gold', { n: q.gold });
  return `<li data-quest-row="${esc(q.id)}" data-quest-status="${phase}" class="quest-row quest-line"><div class="quest-main">${questIcon(q.typeId)}<strong class="quest-name" data-fit data-fit-min="12" title="${esc(label)}">${esc(label)}</strong><span class="quest-prog">${phase === 'credited' ? QUEST_CHECK : phase === 'complete-pending' ? questSavingMark(savingMark) : ''}<span class="quest-count">${q.progress} / ${q.target}</span><span class="quest-progress" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="${q.target}" aria-valuenow="${q.progress}"><span style="width:${100 * q.progress / q.target}%"></span></span>${status ? `<span class="sr-only quest-status">${esc(status)}</span>` : ''}</span>${phase === 'claimable' ? claimButton(q, label, offline) : `<b class="quest-gold">${phase === 'ended' ? endedText() : `${QUEST_COIN}<span aria-hidden="true">+${q.gold}</span><span class="sr-only">${esc(gold)}</span>`}</b>`}<span class="quest-help" data-quest-help data-label="${esc(t('quests.help.label', { name: label }))}"><template>${questHelpHtml(q)}</template></span></div>${q.goalUpdated ? `<p class="quest-updated">${esc(t('quests.updated'))}</p>` : ''}${eventEnds(q, phase, clock)}</li>`;
}
function contents(ctx: QuestPorts, id: string | null, period: Period, pause: boolean, scope: string, line: boolean): string {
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
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone, offline = ctx.economy?.mode?.(id) === 'offline';
  const clock: QuestRowClock = { now: now(ctx), reset: calendarAt(now(ctx), state.zone)[period === 'daily' ? 'nextDaily' : 'nextWeekly'] };
  return `${error}<div data-quest-tabs data-fit="--ctl-font" aria-label="${esc(t('quests.title'))}"></div><div id="${scope}-list" role="tabpanel" aria-labelledby="${scope}-tab-${period}"><ul class="quest-list${line ? ' quest-lines' : ''}" data-quest-period="${period}">${state[period].quests.map(q => (line ? questLineRow(q, view.pendingReceiptIds, 'clock', offline, clock) : row(q, view.pendingReceiptIds, offline, clock))).join('')}</ul></div><footer class="quest-footer"><p class="quest-reset" data-quest-reset="${period}" data-quest-next="${clock.reset}"></p>${state.zone !== zone ? `<p class="quest-zone">${esc(t('quests.zone', { zone: state.zone }))}</p>` : ''}${pause ? `<p class="quest-durable">${esc(t('quests.durable'))}</p>` : ''}${state.archived.length ? `<p class="quest-previous">${esc(t('quests.previous'))}</p>` : ''}</footer>`;
}
// tabRow mounts its own buttons after the template, so compare the source markup rather than innerHTML.
const markup = new WeakMap<HTMLElement, string>();
/** Keep identical nodes for WebKit's pending clicks, and restore live focus after changed data. */
function paint(root: HTMLElement, html: string, period: Period, onTab: (period: Period) => void): void {
  const changed = markup.get(root) !== html;
  const active = document.activeElement as HTMLElement | null;
  // A pressed claim button leaves with its row: focus moves to the next claim button, else the close button.
  const selector = active && root.contains(active) ? active.id ? `#${active.id}` : active.dataset.questRetry ? '[data-quest-retry]' : active.dataset.questClaim ? '[data-quest-claim]' : null : null;
  if (changed) {
    root.innerHTML = html;
    markup.set(root, html);
  }
  if (changed) {
    // The help text sits in a template so the row markup stays one comparable string; the tip is the shared help tip.
    for (const host of root.querySelectorAll<HTMLElement>('[data-quest-help]')) {
      const html = host.querySelector('template')?.innerHTML ?? '';
      host.replaceChildren();
      mountRichHelpTip(host, { label: host.dataset.label ?? '', html });
    }
  }
  const tabs = root.querySelector<HTMLElement>('[data-quest-tabs]');
  if (tabs) {
    tabRow(tabs, [
      { id: 'daily', label: t('quests.daily'), controls: `${root.id}-list`, elId: `${root.id}-tab-daily` },
      { id: 'weekly', label: t('quests.weekly'), controls: `${root.id}-list`, elId: `${root.id}-tab-weekly` },
    ], period, id => onTab(id as Period));
  }
  // The close button belongs to the quest card around the list (the screen), not to the list root.
  if (changed && selector) (root.querySelector<HTMLElement>(selector) ?? root.closest('.cv')?.querySelector<HTMLElement>('#quest-close'))?.focus();
}
function bind(root: HTMLElement, ctx: QuestPorts, selected: () => string | null): void {
  root.addEventListener('click', event => {
    const control = (event.target as Element | null)?.closest<HTMLElement>('[data-quest-retry],[data-quest-claim]');
    if (!control || !root.contains(control)) return;
    const id = selected();
    if (!id) return;
    const instanceId = control.dataset.questClaim;
    if (instanceId) {
      // One press per button: the row repaints once the claim is queued; a late press after the reset pays nothing and only repaints.
      // Marked, not disabled: a disabled button drops keyboard focus before the repaint can hand it on.
      if (control.dataset.claiming) return;
      control.dataset.claiming = '1';
      void ctx.quests?.claim(id, instanceId).catch(() => { /* A failed save shows as status 'error' with its retry. */ });
      return;
    }
    void ctx.quests?.retry(id).catch(() => {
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
    paint(root, `${title}${contents(ctx, options.profileId(), period, options.pause ?? false, scope, !heading)}`, period, value => { period = value; render(); });
    tickCountdown(root, ctx);
    tickEnds(root, ctx);
  }
  // Quest cards are persistent or removed with their parent; stop once the root left the document.
  const timer = setInterval(() => { if (root.isConnected === false) clearInterval(timer); else if (!root.hidden) { tickCountdown(root, ctx); tickEnds(root, ctx); } }, 10000);
  bind(root, ctx, options.profileId);
  return { render, setPeriod(value: Period): void { period = value; } };
}

/** Accessible compact entry summary; receipts still pending a save are excluded from its completed count. */
export function questSummary(state: QuestState | null, pending: readonly string[]): string {
  const count = (kind: Period): number => state?.[kind].quests.filter(q => q.receipt && !pending.includes(q.receipt)).length ?? 0;
  return t('quests.summary', { daily: count('daily'), weekly: count('weekly'), weeklyTotal: state?.weekly.quests.length ?? 0 });
}

/** Current daily and weekly goals still below target; null means the board is not available. An event quest past its event is no longer open (#1586). */
export function questOpenCount(state: QuestState | null, at = Date.now()): number | null {
  if (!state) return null;
  return [...state.daily.quests, ...state.weekly.quests].filter(quest => quest.progress < quest.target && !questEnded(quest, at)).length;
}

/** Current daily and weekly quests that are finished and wait for their claim (#1408); null means the board is not available. */
export function questClaimCount(state: QuestState | null, at = Date.now()): number | null {
  if (!state) return null;
  return [...state.daily.quests, ...state.weekly.quests].filter(quest => quest.progress >= quest.target && !quest.receipt && !questEnded(quest, at)).length;
}

/** Only persisted receipts count as credited; reaching the target alone can still be saving. An ended event quest never gets paid, so it does not block "all credited". */
export function questsAllCredited(state: QuestState | null, pending: readonly string[], at = Date.now()): boolean {
  return state !== null && [...state.daily.quests, ...state.weekly.quests].every(q => ['credited', 'ended'].includes(questPhase(q, pending, at)));
}
