import { icon } from './icon';
import { registry as achievements } from '../../render/icons/achievement-registry';
import { registry as cosmetics } from '../../render/icons/cosmetic-registry';
import { registry as marks } from '../../render/icons/mark-registry';
import { registry as quests, type QuestIconName } from '../../render/icons/quest-registry';
import type { AchievementIconId } from '../../data/achievements';
import type { COSMETIC_ICON_IDS } from '../../config/icon-ids';
import { $, esc } from '../dom';
import { t } from '../../i18n';
import { uiSound } from '../../audio/ui-sounds';
import { rewardSound, type RewardSound } from '../../audio/reward-sounds';

const drawings = { ...achievements, ...cosmetics, ...marks, ...quests };
/** The icon of a thing the player can get (#1715): an achievement, a quest, or the category of a bought item or set. */
export type GainIconId = AchievementIconId | `quest:${QuestIconName}` | typeof COSMETIC_ICON_IDS[number];
/** The marks of a toast that reports no gain. A plain string toast shows `mark:info`. */
export type NoticeIconId = 'mark:info' | 'mark:warning';
export type ToastIconId = GainIconId | NoticeIconId;

/** `show` is evaluated when a slot opens, and again when the UI context changes (Purist). */
/** `note` is an optional third line, so a long `sub` never pushes it out of the fixed toast width (#1406 reward line). */
/**
 * `action`: what the toast offers besides its text, on a button of its own (#2646): open the place it is about (the invites, #1703),
 * claim a finished quest's gold (#2162) or try a failed load again. Only that button runs it, once, and closes the toast.
 * The × and the reading timer close the toast and run nothing. A toast without an action is one button: a tap closes it.
 */
export interface ToastAction { label: string; run: () => void }
/** Stable semantic event kind, independent of icon or translated copy; numeric gains supply their existing title formatter. */
interface ToastMerge { kind: string; amount?: number; title?: (amount: number) => string }
/** `long`: a lone title that needs more than two lines shows whole (#2733). */
interface ToastCopy { title: string; sub: string; note?: string; long?: boolean; show?: () => boolean; action?: ToastAction; merge?: ToastMerge }
/**
 * A toast about a thing the player just got (gold, an unlock, an item): always the icon of that thing, never a notice mark (#1715).
 * `sound`: the reward sound it plays when it appears (#2300); a gain without one is silent.
 */
export interface GainToast extends ToastCopy { gain: GainIconId; sound?: RewardSound }
/** A toast that reports no gain: an error, a warning or a plain notice. */
export interface NoticeToast extends ToastCopy { notice: NoticeIconId }
export type ToastMsg = string | GainToast | NoticeToast;
export const toastIcon = (msg: ToastMsg): ToastIconId => typeof msg === 'string' ? 'mark:info' : 'gain' in msg ? msg.gain : msg.notice;
export const TOAST_LIMIT = 3;
export const TOAST_DURATION_MS = 4000;
export const TOAST_PENDING_LIMIT = 6;
const eligible = (msg: ToastMsg): boolean => typeof msg === 'string' || !msg.show || msg.show();
/** Next eligible message, discarding entries suppressed while they waited. */
export function takeNext(queue: ToastMsg[]): ToastMsg | undefined {
  for (let m = queue.shift(); m !== undefined; m = queue.shift()) if (eligible(m)) return m;
  return undefined;
}

/** Untagged notices merge only when their original copy and icon agree. Reward callers declare their event kind. */
const toastKind = (msg: ToastMsg): string => typeof msg === 'string' ? JSON.stringify(['text', msg])
  : msg.merge ? JSON.stringify(['event', msg.merge.kind]) : JSON.stringify(['notice', toastIcon(msg), msg.title]);
/** Pure presentation of one same-kind group. Originals remain intact for individual visibility, actions and close handles. */
export function mergeToastMessages(messages: readonly ToastMsg[]): ToastMsg | undefined {
  const first = messages[0];
  if (messages.length < 2) return first;
  if (typeof first === 'string') return `${first} ×${messages.length}`;
  const copies = messages.filter((msg): msg is GainToast | NoticeToast => typeof msg !== 'string');
  const sum = first.merge?.title && copies.every(msg => msg.merge?.amount !== undefined)
    ? copies.reduce((total, msg) => total + msg.merge!.amount!, 0) : undefined;
  const join = (values: (string | undefined)[]) => [...new Set(values.filter(Boolean))].join(' · ');
  // One button for the group: it runs the action of each member that still counts, in the order they came.
  const offers = copies.filter(msg => msg.action);
  return {
    ...first,
    title: sum !== undefined ? first.merge!.title!(sum) : `${first.title} ×${messages.length}`,
    sub: join(copies.map(msg => sum === undefined && msg.title !== first.title ? join([msg.title, msg.sub]) : msg.sub)),
    note: join(copies.map(msg => msg.note)) || undefined,
    merge: sum === undefined ? first.merge : { ...first.merge!, amount: sum },
    show: () => messages.some(eligible),
    action: offers.length ? { label: offers[0]!.action!.label, run: () => { for (const msg of offers) if (eligible(msg)) msg.action!.run(); } } : undefined,
  };
}

/** Browser-independent slot ownership; show also updates an existing id without replacing its focused button. Expiry and `dismiss` only hide: no path here runs a toast's action. */
export function createToastQueue(show: (id: number, msg: ToastMsg) => void, hide: (id: number) => void) {
  interface Member { msg: ToastMsg }
  interface Entry { kind: string; members: Member[]; restarted: boolean; timer?: ReturnType<typeof setTimeout> }
  const pending: Entry[] = [], active = new Map<number, Entry>();
  let serial = 0, paused = false, limit = TOAST_LIMIT;
  function arm(id: number): void {
    active.get(id)!.timer = setTimeout(() => dismiss(id), TOAST_DURATION_MS);
  }
  function remove(id: number): void {
    const entry = active.get(id); if (!entry) return;
    clearTimeout(entry.timer); active.delete(id); hide(id);
  }
  function paint(id: number, entry: Entry): void { show(id, mergeToastMessages(entry.members.map(member => member.msg))!); }
  function fill(): void {
    while (!paused && active.size < limit) {
      const entry = pending.shift(); if (!entry) break;
      entry.members = entry.members.filter(member => eligible(member.msg));
      if (!entry.members.length) continue;
      const id = ++serial; active.set(id, entry); paint(id, entry); arm(id);
    }
  }
  function dismiss(id: number): void { remove(id); fill(); }
  function refresh(): void {
    for (const [id, entry] of active) {
      const live = entry.members.filter(member => eligible(member.msg));
      if (!live.length) remove(id);
      else if (live.length !== entry.members.length) { entry.members = live; paint(id, entry); }
    }
    fill();
  }
  return {
    /** Each close handle still owns only its original event, even after it merges. */
    push(msg: ToastMsg): () => void {
      const member = { msg }, kind = toastKind(msg);
      const visible = [...active].find(([, entry]) => entry.kind === kind);
      const entry = visible?.[1] ?? pending.find(entry => entry.kind === kind);
      if (entry) {
        entry.members.push(member);
        if (visible && eligible(msg)) {
          const [id] = visible;
          entry.members = entry.members.filter(member => eligible(member.msg));
          paint(id, entry);
          if (!entry.restarted) {
            entry.restarted = true;
            if (!paused) { clearTimeout(entry.timer); arm(id); }
          }
        }
      } else pending.push({ kind, members: [member], restarted: false });
      refresh();
      // Preserve visible messages; a burst retains only the newest waiting groups.
      pending.splice(0, Math.max(0, pending.length - TOAST_PENDING_LIMIT));
      return () => {
        const waiting = pending.find(entry => entry.members.includes(member));
        if (waiting) {
          waiting.members.splice(waiting.members.indexOf(member), 1);
          if (!waiting.members.length) pending.splice(pending.indexOf(waiting), 1);
          return;
        }
        for (const [id, entry] of active) if (entry.members.includes(member)) {
          entry.members.splice(entry.members.indexOf(member), 1);
          if (!entry.members.length) remove(id); else paint(id, entry);
          refresh(); return;
        }
      };
    },
    dismiss, refresh,
    /** Fewer slots leave the visible toasts; the queue fills only up to the new limit. */
    setLimit(value: number): void { limit = value; fill(); },
    setPaused(value: boolean): void {
      if (value !== paused) {
        paused = value;
        for (const [id, entry] of active) {
          if (paused) clearTimeout(entry.timer); else arm(id);
        }
      }
      refresh();
    },
  };
}

type ToastPresenter = ReturnType<typeof createToastQueue> & { holdTimers(presentation?: boolean): () => void };
/** `item` is the popup. Without an action it is the close button itself; with one it is a group that holds the action and the close button. */
interface ToastNode { item: HTMLElement; close: HTMLButtonElement; action?: HTMLButtonElement }
let queue: ToastPresenter | undefined;
let watchContext: ((el: HTMLElement) => void) | undefined;
/** A screen that decides how notices show was mounted after the start (#2980): the notices follow it from now on. */
export function watchToastContext(el: HTMLElement): void { watchContext?.(el); }
function mountQueue(): ToastPresenter {
  const root = $('toast'), nodes = new Map<number, ToastNode>(), displayed = new Map<number, ToastMsg>();
  let timerHolds = 0, presentationHolds = 0;
  const contextIds = ['menu', 'tour', 'gameover', 'online-end', 'save-conflict'], resultIds = ['gameover', 'online-end'];
  const shown = (id: string): boolean => {
    const el = document.getElementById(id);
    return !!el && !el.hidden && !el.classList.contains('hidden') && (!(el instanceof HTMLDialogElement) || el.open);
  };
  let returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  // Announce only the added popup, rather than repeating the entire stack on each addition/removal.
  root.setAttribute('aria-atomic', 'false'); root.setAttribute('aria-relevant', 'additions');
  const update = () => {
    const shown = nodes.size > 0, achievement = !!root.querySelector('.achtoast');
    if (root.classList.contains('show') !== shown) root.classList.toggle('show', shown);
    if (root.classList.contains('achtoast') !== achievement) root.classList.toggle('achtoast', achievement);
  };
  const build = (id: number, actionable: boolean): ToastNode => {
    const close = document.createElement('button'); close.type = 'button';
    let item: HTMLElement = close, action: HTMLButtonElement | undefined;
    if (actionable) {
      item = document.createElement('div'); item.setAttribute('role', 'group');
      item.innerHTML = '<span class="ic" aria-hidden="true"></span><span class="toast-copy"></span>';
      const run = document.createElement('button'); run.type = 'button'; run.className = 'toast-action'; action = run;
      close.className = 'toast-close'; close.textContent = '×'; close.setAttribute('aria-label', t('screens.common.close'));
      item.append(run, close);
      // The toast leaves first, so a second press finds no button: the action runs once.
      run.addEventListener('click', () => { const current = displayed.get(id); controller.dismiss(id); if (current && typeof current !== 'string') current.action?.run(); });
    }
    // Native activation belongs to the toast's own button, not the menu primary action or the next round.
    item.addEventListener('keydown', event => {
      if (['Enter', 'NumpadEnter', 'Space'].includes(event.code)) event.stopPropagation();
    });
    item.addEventListener('focusin', event => {
      const previous = event.relatedTarget;
      if (previous instanceof HTMLElement && previous !== document.body && !root.contains(previous)) returnFocus = previous;
    });
    // Close only dismisses (#2646): the × of a toast with an action, and the whole toast when it has none.
    close.addEventListener('click', () => controller.dismiss(id));
    return { item, close, action };
  };
  const controller = createToastQueue((id, msg) => {
    const structured = typeof msg !== 'string', title = structured ? msg.title : msg, sub = structured ? msg.sub : '', note = structured ? msg.note ?? '' : '';
    const offer = structured ? msg.action : undefined;
    const fresh = !nodes.has(id);
    // An error or a refusal the player reads now (#2299). Once per toast: a merged update (#2349) repaints the same id.
    if (fresh && toastIcon(msg) === 'mark:warning') uiSound('error');
    // A reward sound follows the same rule (#2300 AC-5): merged gold adds to the title, not to the noise.
    if (fresh && structured && 'gain' in msg && msg.sound) rewardSound(msg.sound);
    let node = nodes.get(id);
    if (!node) { node = build(id, !!offer); root.append(node.item); }
    else if (!!node.action !== !!offer) {
      // A merge or a refresh changed whether the group offers an action: the other form takes its place and keeps the focus.
      const next = build(id, !!offer), focused = node.item.contains(document.activeElement);
      node.item.replaceWith(next.item); if (focused) next.close.focus();
      node = next;
    }
    nodes.set(id, node); displayed.set(id, msg);
    const { item } = node, label = [title, sub, note].filter(Boolean).join(' · ');
    const ic = `<span class="ic" aria-hidden="true">${icon(toastIcon(msg), drawings)}</span>`;
    const copy = `<span class="toast-copy"><span class="tt">${esc(title)}</span>${sub ? `<span class="ts">${esc(sub)}</span>` : ''}${note ? `<span class="ts tn">${esc(note)}</span>` : ''}</span>`;
    item.className = `toast-item${structured ? ' achtoast' : ''}${offer ? ' toast-offer' : ''}${structured && msg.long ? ' toast-long' : ''}`; item.dataset.title = title;
    item.title = label;
    if (node.action && offer) {
      item.setAttribute('aria-label', label);
      // Only icon and copy are rewritten: both buttons keep their focus and a press in progress through a merged update.
      item.querySelector('.ic')!.outerHTML = ic; item.querySelector('.toast-copy')!.outerHTML = copy;
      if (node.action.textContent !== offer.label) node.action.textContent = offer.label;
    } else {
      item.setAttribute('aria-label', `${label}. ${t('screens.common.close')}`);
      item.innerHTML = `${ic}${copy}<span class="toast-close" aria-hidden="true">×</span>`;
    }
    update();
  }, id => {
    const node = nodes.get(id), focused = !!node && node.item.contains(document.activeElement);
    node?.item.remove(); nodes.delete(id); displayed.delete(id); update();
    // Wait for the queue to fill the released slot. Timer, tap and suppression share this path.
    if (focused) queueMicrotask(() => {
      if (document.activeElement !== document.body) return;
      // The next toast takes the focus on its close button, never on an action: a repeated press must not claim or open.
      const target = nodes.values().next().value?.close ?? returnFocus;
      if (target?.isConnected) target.focus();
    });
  });
  const sync = () => {
    const menu = document.getElementById('menu');
    // Pause, replay, onboarding and online lobby/status share #menu. The bracket and results
    // have their own hosts; the native conflict dialog can cover an otherwise hidden menu.
    const overlay = contextIds.some(shown);
    // #online-pause also carries AFK warnings during play. Only its nonempty pause/reconnect
    // note means the match is held; a live AFK warning must keep the court clear.
    const onlinePause = document.getElementById('online-pause');
    const heldOnline = onlinePause && !onlinePause.hidden && !!document.getElementById('op-note')?.textContent;
    const court = !!menu && !overlay && !heldOnline;
    // A result board leaves room under its score for one toast only, clear of its buttons (#2162).
    controller.setLimit(resultIds.some(shown) ? 1 : TOAST_LIMIT);
    root.hidden = court || presentationHolds > 0;
    controller.setPaused(court || timerHolds > 0);
  };
  const observer = new MutationObserver(sync);
  watchContext = el => {
    const pause = el.id === 'online-pause';
    observer.observe(el, {
      attributes: true, attributeFilter: el === root ? ['class'] : ['class', 'hidden', 'open'],
      childList: pause, subtree: pause, characterData: pause,
    });
  };
  for (const id of [...contextIds, 'online-pause', 'toast']) {
    const el = document.getElementById(id);
    if (el) watchContext(el);
  }
  sync();
  return {
    ...controller,
    holdTimers(presentation = false) {
      if (presentation) presentationHolds++;
      timerHolds++; sync();
      let released = false;
      return () => {
        if (released) return;
        released = true;
        if (presentation) presentationHolds--;
        timerHolds--; sync();
      };
    },
  };
}
/** Hold visible notifications for a caller-owned presentation; release resumes the normal reading timers. */
export function holdToastTimers(): () => void { return (queue ??= mountQueue()).holdTimers(); }
/** Hide notifications and preserve their queue and reading time until this presentation ends. */
export function holdToastPresentation(): () => void { return (queue ??= mountQueue()).holdTimers(true); }
export function toast(msg: ToastMsg): void { (queue ??= mountQueue()).push(msg); }
/** Recheck feature-dependent eligibility without mounting a queue or hiding unrelated notices. */
export function refreshToasts(): void { queue?.refresh(); }
/**
 * A toast about the screen just shown (#2160): it closes after its reading time, or at the first change that hides
 * `screen` (another screen, a match start), so it never waits over a later screen and its title.
 */
export function screenToast(msg: ToastMsg, screen: HTMLElement): void {
  const close = (queue ??= mountQueue()).push(msg);
  const watch = new MutationObserver(() => {
    if (!screen.closest('[hidden], .hidden')) return;
    watch.disconnect(); close();
  });
  for (let node: HTMLElement | null = screen; node; node = node.parentElement) watch.observe(node, { attributes: true, attributeFilter: ['hidden', 'class'] });
}
