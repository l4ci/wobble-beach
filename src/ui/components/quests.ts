import type { QuestInstance, QuestPeriod } from '../../config/quests';
import type { SessionQuery, SessionView } from '../context';
import type { ResultFigure } from '../../render/skins/item-image';
import type { QuestUi } from '../contracts/quests';
import { t } from '../../i18n';
import { questGoalKey } from '../text-keys';
import { esc } from '../dom';
import { beachPicture, paintBeachPictures } from './beach-picture';
import { emptyFigure } from './empty-state';
import { calendarAt, questCountdown } from '../../profile/quest-calendar';
import { periodBonus, questClaimable, questEnded, questEndsAt } from '../../profile/quest-catalogue';
import { QUEST_CHECK, questIcon, questSavingMark, type QuestSavingMark } from './quest-icons';
import { questHelpHtml, questModifierText, questParamName, questWear } from './quest-help';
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
/** `wear` opens the wardrobe at the item of a wear quest (#3313); without it, and in a paused match, no row is a link. */
interface ListOptions { profileId(): string | null; period?: 'daily' | 'weekly'; pause?: boolean; wear?(q: QuestInstance, wear: { search: string; pick: string }): void }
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
/** The mark that says a card has help, in the look of the "?" buttons. The whole card is the button (#3179), so it is decoration. */
const HELP_MARK = '<span class="helpbtn quest-info" aria-hidden="true">?</span>';
function goal(q: QuestInstance): string {
  return t(questGoalKey(q.typeId), { name: questParamName(q), modifier: questModifierText(q.typeId) });
}
/** The clock a row needs for event quests (#1586): the time now and the next reset of its period. */
export interface QuestRowClock { now: number; reset: number }
/** A finished quest without a receipt waits for its claim (#1408); a receipt still saving is `complete-pending`. An event quest not paid when its event ends is `ended`. */
function questPhase(q: QuestInstance, pending: readonly string[], at = Date.now()) {
  if (!q.receipt && questEnded(q, at)) return 'ended';
  return q.receipt ? pending.includes(q.receipt) ? 'complete-pending' : 'credited' : questClaimable(q, at) ? 'claimable' : q.progress > 0 ? 'in-progress' : 'open';
}
/** The claim button of a finished quest (#1408) and of a bonus (#3256, #3320): the achievement claim look (coin and amount); `aria` says what is claimed. */
function claimButton(reward: { id: string; gold: number }, aria: string, offline = false): string {
  return `<button type="button" class="ach-claim quest-claim" data-quest-claim="${esc(reward.id)}"${offline ? ` disabled title="${esc(t('screens.shop.needsConnection'))}"` : ''} aria-label="${esc(aria + (offline ? `. ${t('screens.shop.needsConnection')}` : ''))}"><span class="quest-claim-word" aria-hidden="true">${esc(t('screens.common.noticeClaim'))}</span>${GOLD_COIN}<span aria-hidden="true">${reward.gold}</span></button>`;
}
/** The deadline line of an event quest that stops paying before its period resets; empty for every other row. */
function eventEnds(q: QuestInstance, phase: string, clock?: QuestRowClock): string {
  const end = questEndsAt(q);
  return end !== null && ['open', 'in-progress', 'claimable'].includes(phase) && clock && end < clock.reset ? `<p class="quest-event-ends" data-quest-ends="${end}"></p>` : '';
}
const endedText = (): string => esc(t('quests.ended'));
/**
 * One quest card (#3179, #3255): icon, name over a large bar and its count, the gold and the help mark on the right. A button
 * under the content opens the help inside the card; the claim button lies above it. Icon, coin and check are decoration; status and amount are
 * text for screen readers. A finished, saving or ended card is lower and quiet, without a bar. With `linked` an unfinished
 * wear quest (#3313) is a link to the wardrobe: the card opens it, and the help mark is the help button.
 */
export function questLineRow(q: QuestInstance, pending: readonly string[], savingMark: QuestSavingMark = 'clock', offline = false, clock?: QuestRowClock, linked = false): string {
  const phase = questPhase(q, pending, clock?.now);
  const label = goal(q);
  const gold = t('quests.gold', { n: q.gold });
  const quiet = phase === 'credited' || phase === 'complete-pending' || phase === 'ended';
  const mark = phase === 'credited' ? QUEST_CHECK : phase === 'complete-pending' ? questSavingMark(savingMark) : questIcon(q.typeId);
  const bar = quiet ? '' : `<span class="quest-progress" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="${q.target}" aria-valuenow="${q.progress}"><span style="width:${100 * q.progress / q.target}%"></span></span>`;
  const status = phase === 'credited' ? `<span class="sr-only quest-status">${esc(t('quests.credited', { n: q.gold }))}</span>`
    : phase === 'complete-pending' ? `<span class="quest-note quest-status">${esc(t('quests.pending'))}</span>`
    : phase === 'claimable' && offline ? `<span class="quest-note" aria-hidden="true">${esc(t('screens.shop.needsConnection'))}</span>` : '';
  const end = phase === 'claimable' ? claimButton(q, t('quests.claimAria', { n: q.gold, name: label }), offline) : `<b class="quest-gold">${phase === 'ended' ? endedText() : `${GOLD_COIN}<span class="quest-amount" aria-hidden="true">+${q.gold}</span><span class="sr-only">${esc(gold)}</span>`}</b>`;
  const more = `quest-more-${esc(q.id)}`;
  const link = linked && (phase === 'open' || phase === 'in-progress') && !!questWear(q);
  const help = `data-quest-toggle="${esc(q.id)}" aria-expanded="false" aria-controls="${more}" aria-label="${esc(t('quests.help.label', { name: label }))}"`;
  const hit = link ? `data-quest-wear="${esc(q.id)}" aria-label="${esc(`${label} · ${t('screens.title.wardrobe')}`)}"` : help;
  const wardrobe = link ? `<span class="quest-wear" aria-hidden="true"><span class="quest-wear-word">${esc(t('screens.title.wardrobe'))} </span>›</span>` : '';
  return `<li data-quest-row="${esc(q.id)}" data-quest-status="${phase}" class="quest-row quest-line${q.target > 99 ? ' wide-count' : ''}"><div class="quest-main"><button type="button" class="quest-hit" ${hit}></button><span class="quest-dot">${mark}</span><div class="quest-body"><strong class="quest-name" title="${esc(label)}">${esc(label)}</strong>${bar}<span class="quest-count">${q.progress} / ${q.target}${wardrobe}</span>${status}${eventEnds(q, phase, clock)}</div>${end}${link ? `<button type="button" class="helpbtn quest-info" ${help}>?</button>` : HELP_MARK}</div><div class="quest-more" id="${more}" hidden>${questHelpHtml(q)}</div>${q.goalUpdated ? `<p class="quest-updated">${esc(t('quests.updated'))}</p>` : ''}</li>`;
}
/** How many quests of the period are done. With it the bonus for all of them (#3256, #3320), in the phases of a quest row. */
function summary(list: QuestPeriod, pending: readonly string[], offline: boolean): string {
  const total = list.quests.length, done = list.quests.filter(q => q.receipt || q.progress >= q.target).length;
  if (!total) return '';
  const label = t(list.kind === 'daily' ? 'quests.doneToday' : 'quests.doneWeek', { done, total });
  const bonus = periodBonus(list);
  let status = '', line = '', button = '';
  if (bonus) {
    const phase = bonus.receipt ? pending.includes(bonus.receipt) ? 'complete-pending' : 'credited' : bonus.claimable ? 'claimable' : 'open';
    const [mark, text] = phase === 'credited' ? [QUEST_CHECK, t('quests.credited', { n: bonus.gold })]
      : phase === 'complete-pending' ? [questSavingMark(), t('quests.pending')] : [GOLD_COIN, t('quests.bonus', { n: bonus.gold })];
    const claim = phase === 'claimable';
    const note = claim && offline ? `<span class="quest-note" aria-hidden="true">${esc(t('screens.shop.needsConnection'))}</span>` : '';
    status = ` data-bonus-status="${phase}"`;
    line = `<span class="quest-bonus">${mark}<span>${esc(text)}</span></span>${note}`;
    if (claim) button = claimButton(bonus, t(list.kind === 'daily' ? 'quests.bonusClaimAria' : 'quests.bonusClaimWeekAria', { n: bonus.gold }), offline);
  }
  return `<div class="quest-sum"${status}>${beachPicture({ frame: 'tile', sky: 'online', figures: 1, className: 'quest-sum-pic' })}<div class="quest-sum-text"><strong>${esc(label)}</strong>${line}<span class="quest-sum-bar" aria-hidden="true"><span style="width:${100 * done / total}%"></span></span></div>${button}</div>`;
}
function contents(ctx: QuestPorts, id: string | null, period: Period, pause: boolean, linked: boolean): string {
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
  return `${error}<ul class="quest-list quest-lines" data-pad-rows data-quest-period="${period}">${state[period].quests.map(q => questLineRow(q, view.pendingReceiptIds, 'clock', offline, clock, linked)).join('')}</ul>${summary(state[period], view.pendingReceiptIds, offline)}<footer class="quest-footer"><p class="quest-reset" data-quest-reset="${period}" data-quest-next="${clock.reset}"></p>${state.zone !== zone ? `<p class="quest-zone">${esc(t('quests.zone', { zone: state.zone }))}</p>` : ''}${pause ? `<p class="quest-durable">${esc(t('quests.durable'))}</p>` : ''}${state.archived.length ? `<p class="quest-previous">${esc(t('quests.previous'))}</p>` : ''}</footer>`;
}
// An open help changes the DOM only, so compare the source markup rather than innerHTML.
const markup = new WeakMap<HTMLElement, string>();
/** The one row whose help is open, per list. */
const opened = new WeakMap<HTMLElement, string>();
/** Shows the help of the open row and closes every other one. */
function showHelp(root: HTMLElement): void {
  for (const button of root.querySelectorAll<HTMLElement>('[data-quest-toggle]')) {
    const open = button.dataset.questToggle === opened.get(root);
    button.setAttribute('aria-expanded', String(open));
    const panel = button.closest('[data-quest-row]')?.querySelector<HTMLElement>('.quest-more');
    if (panel) panel.hidden = !open;
  }
}
const pictures = new WeakMap<HTMLElement, ResizeObserver | null>();
/** Keep identical nodes for WebKit's pending clicks, and restore live focus after changed data. */
function paint(root: HTMLElement, html: string, figure: ResultFigure): void {
  // A new outfit changes the picture, not the markup.
  const key = html + JSON.stringify(figure);
  if (markup.get(root) === key) return;
  const active = document.activeElement as HTMLElement | null;
  // A pressed claim button leaves with its row: focus moves to the next claim button, else the close button.
  const selector = active && root.contains(active) ? active.id ? `#${active.id}` : active.dataset.questRetry ? '[data-quest-retry]' : active.dataset.questClaim ? '[data-quest-claim]' : active.dataset.questWear ? `[data-quest-wear="${active.dataset.questWear}"]` : active.dataset.questToggle ? `[data-quest-toggle="${active.dataset.questToggle}"]` : null : null;
  root.innerHTML = html;
  markup.set(root, key);
  pictures.get(root)?.disconnect();
  pictures.set(root, html.includes('quest-sum-pic') ? paintBeachPictures(root, [figure]) : null);
  showHelp(root);
  // The close button belongs to the quest card around the list (the screen), not to the list root.
  if (selector) (root.querySelector<HTMLElement>(selector) ?? root.closest('.cv')?.querySelector<HTMLElement>('#quest-close'))?.focus();
}
function bind(root: HTMLElement, ctx: QuestPorts, selected: () => string | null, wear: (row: string) => void): void {
  root.addEventListener('click', event => {
    const control = (event.target as Element | null)?.closest<HTMLElement>('[data-quest-retry],[data-quest-claim],[data-quest-toggle],[data-quest-wear]');
    if (!control || !root.contains(control)) return;
    if (control.dataset.questWear) { wear(control.dataset.questWear); return; }
    const row = control.dataset.questToggle;
    if (row) {
      if (opened.get(root) === row) opened.delete(root); else opened.set(root, row);
      showHelp(root);
      return;
    }
    const id = selected();
    if (!id) return;
    const instanceId = control.dataset.questClaim;
    if (instanceId) {
      // One claim per button at a time; a late press after the reset pays nothing and only repaints.
      // Marked, not disabled: a disabled button drops keyboard focus before the repaint can hand it on.
      if (control.dataset.claiming) return;
      control.dataset.claiming = '1';
      // A claim that ends without a booking leaves the row as it was: its button works again.
      void ctx.quests?.claim(id, instanceId).catch(() => { /* A failed save shows as status 'error' with its retry. */ }).finally(() => { delete control.dataset.claiming; });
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
    const id = options.profileId();
    paint(root, contents(ctx, id, period, options.pause ?? false, !options.pause && !!options.wear && ctx.query.features.inventory), emptyFigure(ctx.session.profiles.find(p => p.id === id), ctx.query.features.skins));
    tickCountdown(root, ctx);
    tickEnds(root, ctx);
  }
  // Quest cards are persistent or removed with their parent; stop once the root left the document.
  const timer = setInterval(() => { if (root.isConnected === false) clearInterval(timer); else if (!root.hidden) { tickCountdown(root, ctx); tickEnds(root, ctx); } }, 10000);
  bind(root, ctx, options.profileId, row => {
    const id = options.profileId(), state = id ? ctx.quests?.view(id).state : undefined;
    const quest = state?.[period].quests.find(q => q.id === row), wear = quest && questWear(quest);
    if (wear) options.wear?.(quest, wear);
  });
  /** A new opening of the owner starts with every help closed. */
  function closeHelp(): void { opened.delete(root); showHelp(root); }
  return { render, closeHelp, setPeriod(value: Period): void { period = value; } };
}
