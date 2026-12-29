import type { QuestInstance } from '../../config/quests';
import type { SessionQuery, SessionView } from '../context';
import type { QuestUi } from '../contracts/quests';
import { t } from '../../i18n';
import { questGoalKey } from '../text-keys';
import { esc } from '../dom';
import { calendarAt, questCountdown } from '../../profile/quest-calendar';
import { questClaimable, questEnded, questEndsAt } from '../../profile/quest-catalogue';
import { mountRichHelpTip } from './help-tip';
import { QUEST_CHECK, QUEST_COIN, questIcon, questSavingMark, type QuestSavingMark } from './quest-icons';
import { questHelpHtml, questParamName } from './quest-help';
import { GOLD_COIN } from './gold-chip';
import type { EconomyPorts } from '../contracts/economy';

export interface QuestPorts {
  session: Pick<SessionView, 'profile' | 'profiles'>;
  query: Pick<SessionQuery, 'features' | 'profileAt'>;
  quests?: QuestUi;
  /** The server's economy (#1346): offline, a claim button is disabled and says why. */
  cloud?: { economy?: Pick<EconomyPorts, 'mode'> } | null;
  /** Clock for the reset countdown; the catalog pins it, the game uses the real one. */
  now?: () => number;
}
interface ListOptions { profileId(): string | null; period?: 'daily' | 'weekly'; pause?: boolean }
type Period = 'daily' | 'weekly';

const now = (ctx: QuestPorts): number => ctx.now?.() ?? Date.now();
/** Fills each `selector` match with the countdown to its `dataset[deadline]` time; a minute tick never rebuilds the list. */
function tickTexts(root: HTMLElement, ctx: QuestPorts, selector: string, deadline: 'questNext' | 'questEnds', message: (el: HTMLElement, time: string) => string, period: (el: HTMLElement) => Period): void {
  for (const el of root.querySelectorAll<HTMLElement>(selector)) {
    const left = Number(el.dataset[deadline]) - now(ctx);
    const { text, urgent } = questCountdown(left, period(el), {
      day: t('quests.unit.day'), hour: t('quests.unit.hour'), minute: t('quests.unit.minute'),
    });
    const msg = message(el, text);
    if (el.textContent !== msg) el.textContent = msg;
    el.classList.toggle('quest-reset-urgent', urgent);
  }
}
/** The countdown text is not part of the painted markup, so a minute tick fills it. */
function tickCountdown(root: HTMLElement, ctx: QuestPorts): void {
  const periodOf = (el: HTMLElement): Period => el.dataset.questReset === 'weekly' ? 'weekly' : 'daily';
  tickTexts(root, ctx, '[data-quest-reset]', 'questNext', (el, time) => t(periodOf(el) === 'daily' ? 'quests.dailyReset' : 'quests.weeklyReset', { time }), periodOf);
}
/** Same for an event quest's deadline: `data-quest-ends` is the event's end. */
function tickEnds(root: HTMLElement, ctx: QuestPorts): void {
  tickTexts(root, ctx, '[data-quest-ends]', 'questEnds', (_el, time) => t('quests.eventEnds', { time }), () => 'daily');
}
function goal(q: QuestInstance): string {
  return t(questGoalKey(q.typeId), { name: questParamName(q) });
}
/** The clock a row needs for event quests (#1586): the time now and the next reset of its period. */
export interface QuestRowClock { now: number; reset: number }
/** A finished quest without a receipt waits for its claim (#1408); a receipt still saving is `complete-pending`. An event quest not paid when its event ends is `ended`. */
function questPhase(q: QuestInstance, pending: readonly string[], at = Date.now()) {
  if (!q.receipt && questEnded(q, at)) return 'ended';
  return q.receipt ? pending.includes(q.receipt) ? 'complete-pending' : 'credited' : questClaimable(q, at) ? 'claimable' : q.progress > 0 ? 'in-progress' : 'open';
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
/** One line: icon, name, progress as numbers and a thin bar, gold, with the help button after the name. Icon, coin and check are decoration; status and amount are text for screen readers. */
export function questLineRow(q: QuestInstance, pending: readonly string[], savingMark: QuestSavingMark = 'clock', offline = false, clock?: QuestRowClock): string {
  const phase = questPhase(q, pending, clock?.now);
  const label = goal(q);
  const status = phase === 'credited' ? t('quests.credited', { n: q.gold }) : phase === 'complete-pending' ? t('quests.pending') : '';
  const gold = t('quests.gold', { n: q.gold });
  return `<li data-quest-row="${esc(q.id)}" data-quest-status="${phase}" class="quest-row quest-line"><div class="quest-main">${questIcon(q.typeId)}<span class="quest-title"><strong class="quest-name" data-fit data-fit-min="12" title="${esc(label)}">${esc(label)}</strong><span class="quest-help" data-quest-help data-label="${esc(t('quests.help.label', { name: label }))}"><template>${questHelpHtml(q)}</template></span></span><span class="quest-prog">${phase === 'credited' ? QUEST_CHECK : phase === 'complete-pending' ? questSavingMark(savingMark) : ''}<span class="quest-count">${q.progress} / ${q.target}</span><span class="quest-progress" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="${q.target}" aria-valuenow="${q.progress}"><span style="width:${100 * q.progress / q.target}%"></span></span>${status ? `<span class="sr-only quest-status">${esc(status)}</span>` : ''}</span>${phase === 'claimable' ? claimButton(q, label, offline) : `<b class="quest-gold">${phase === 'ended' ? endedText() : `${QUEST_COIN}<span class="quest-amount" aria-hidden="true">+${q.gold}</span><span class="sr-only">${esc(gold)}</span>`}</b>`}</div>${q.goalUpdated ? `<p class="quest-updated">${esc(t('quests.updated'))}</p>` : ''}${eventEnds(q, phase, clock)}</li>`;
}
function contents(ctx: QuestPorts, id: string | null, period: Period, pause: boolean): string {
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
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone, offline = ctx.cloud?.economy?.mode?.(id) === 'offline';
  const clock: QuestRowClock = { now: now(ctx), reset: calendarAt(now(ctx), state.zone)[period === 'daily' ? 'nextDaily' : 'nextWeekly'] };
  return `${error}<ul class="quest-list quest-lines menu-card" data-quest-period="${period}">${state[period].quests.map(q => questLineRow(q, view.pendingReceiptIds, 'clock', offline, clock)).join('')}</ul><footer class="quest-footer"><p class="quest-reset" data-quest-reset="${period}" data-quest-next="${clock.reset}"></p>${state.zone !== zone ? `<p class="quest-zone">${esc(t('quests.zone', { zone: state.zone }))}</p>` : ''}${pause ? `<p class="quest-durable">${esc(t('quests.durable'))}</p>` : ''}${state.archived.length ? `<p class="quest-previous">${esc(t('quests.previous'))}</p>` : ''}</footer>`;
}
// The help tips mount after the template, so compare the source markup rather than innerHTML.
const markup = new WeakMap<HTMLElement, string>();
/** Keep identical nodes for WebKit's pending clicks, and restore live focus after changed data. */
function paint(root: HTMLElement, html: string): void {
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
/** The quests of one period inside the Goals panel; shared atoms inherit the panel's typography. */
export function mountQuestList(root: HTMLElement, ctx: QuestPorts, options: ListOptions) {
  let period = options.period ?? 'daily';
  function render(): void {
    root.hidden = !ctx.query.features.quests;
    if (root.hidden) return;
    paint(root, contents(ctx, options.profileId(), period, options.pause ?? false));
    tickCountdown(root, ctx);
    tickEnds(root, ctx);
  }
  // Quest cards are persistent or removed with their parent; stop once the root left the document.
  const timer = setInterval(() => { if (root.isConnected === false) clearInterval(timer); else if (!root.hidden) { tickCountdown(root, ctx); tickEnds(root, ctx); } }, 10000);
  bind(root, ctx, options.profileId);
  return { render, setPeriod(value: Period): void { period = value; } };
}
