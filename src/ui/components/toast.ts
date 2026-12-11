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

const drawings = { ...achievements, ...cosmetics, ...marks, ...quests };
/** The icon of a thing the player can get (#1715): an achievement, a quest, or the category of a bought item or set. */
export type GainIconId = AchievementIconId | `quest:${QuestIconName}` | typeof COSMETIC_ICON_IDS[number];
/** The marks of a toast that reports no gain. A plain string toast shows `mark:info`. */
export type NoticeIconId = 'mark:info' | 'mark:warning';
export type ToastIconId = GainIconId | NoticeIconId;

/** `show` is evaluated when a slot opens, and again when the UI context changes (Purist). */
/** `note` is an optional third line, so a long `sub` never pushes it out of the fixed toast width (#1406 reward line). */
/** `open`: a tap also does what the toast offers: opens the place it is about (the invite tab, #1703) or claims a finished quest's gold (#2162); it closes the toast either way. */
interface ToastCopy { title: string; sub: string; note?: string; show?: () => boolean; open?: () => void }
/** A toast about a thing the player just got (gold, an unlock, an item): always the icon of that thing, never a notice mark (#1715). */
export interface GainToast extends ToastCopy { gain: GainIconId }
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

/** Browser-independent slot ownership; timers belong to ui/, never the simulation. */
export function createToastQueue(show: (id: number, msg: ToastMsg) => void, hide: (id: number) => void) {
  const pending: ToastMsg[] = [];
  const active = new Map<number, { msg: ToastMsg; timer?: ReturnType<typeof setTimeout> }>();
  let serial = 0, paused = false, limit = TOAST_LIMIT;
  function arm(id: number): void {
    const entry = active.get(id)!;
    entry.timer = setTimeout(() => dismiss(id), TOAST_DURATION_MS);
  }
  function remove(id: number): void {
    const entry = active.get(id); if (!entry) return;
    clearTimeout(entry.timer); active.delete(id); hide(id);
  }
  function fill(): void {
    while (!paused && active.size < limit) {
      const msg = takeNext(pending); if (msg === undefined) break;
      const id = ++serial; active.set(id, { msg }); show(id, msg); arm(id);
    }
  }
  function dismiss(id: number): void { remove(id); fill(); }
  function refresh(): void {
    for (const [id, entry] of active) if (!eligible(entry.msg)) remove(id);
    fill();
  }
  return {
    /** Queues `msg`; the returned close hides it when shown, or drops it while it waits. */
    push(msg: ToastMsg): () => void {
      pending.push(msg); refresh();
      // Preserve visible messages; a burst retains only the newest waiting notices.
      pending.splice(0, Math.max(0, pending.length - TOAST_PENDING_LIMIT));
      return () => {
        const waiting = pending.indexOf(msg);
        if (waiting >= 0) { pending.splice(waiting, 1); return; }
        for (const [id, entry] of active) if (entry.msg === msg) { dismiss(id); return; }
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
let queue: ToastPresenter | undefined;
function mountQueue(): ToastPresenter {
  const root = $('toast'), nodes = new Map<number, HTMLButtonElement>();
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
  const controller = createToastQueue((id, msg) => {
    if (toastIcon(msg) === 'mark:warning') uiSound('error');   // an error or a refusal the player reads now (#2299)
    const structured = typeof msg !== 'string', title = structured ? msg.title : msg, sub = structured ? msg.sub : '', note = structured ? msg.note ?? '' : '';
    const button = document.createElement('button'); button.type = 'button';
    button.className = `toast-item${structured ? ' achtoast' : ''}`; button.dataset.title = title;
    button.title = [title, sub, note].filter(Boolean).join(' · ');
    button.setAttribute('aria-label', `${button.title}. ${t('screens.common.close')}`);
    button.innerHTML = `<span class="ic" aria-hidden="true">${icon(toastIcon(msg), drawings)}</span><span class="toast-copy"><span class="tt">${esc(title)}</span>${sub ? `<span class="ts">${esc(sub)}</span>` : ''}${note ? `<span class="ts tn">${esc(note)}</span>` : ''}</span><span class="toast-close" aria-hidden="true">×</span>`;
    // Native activation belongs to this button, not the menu primary action or the next round.
    button.addEventListener('keydown', event => {
      if (['Enter', 'NumpadEnter', 'Space'].includes(event.code)) event.stopPropagation();
    });
    button.addEventListener('focus', event => {
      const previous = event.relatedTarget;
      if (previous instanceof HTMLElement && previous !== document.body && !root.contains(previous)) returnFocus = previous;
    });
    button.addEventListener('click', () => { controller.dismiss(id); if (structured) msg.open?.(); });
    nodes.set(id, button); root.append(button); update();
  }, id => {
    const button = nodes.get(id), focused = document.activeElement === button;
    button?.remove(); nodes.delete(id); update();
    // Wait for the queue to fill the released slot. Timer, tap and suppression share this path.
    if (focused) queueMicrotask(() => {
      if (document.activeElement !== document.body) return;
      const target = nodes.values().next().value ?? returnFocus;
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
  for (const id of [...contextIds, 'online-pause', 'toast']) {
    const el = document.getElementById(id);
    if (el) observer.observe(el, {
      attributes: true, attributeFilter: id === 'toast' ? ['class'] : ['class', 'hidden', 'open'],
      childList: id === 'online-pause', subtree: id === 'online-pause', characterData: id === 'online-pause',
    });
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
