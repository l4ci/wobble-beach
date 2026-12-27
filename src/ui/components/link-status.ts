import { t } from '../../i18n';

/** Link quality in three steps; the mark shows it as filled bars (3, 2, 1), so colour is never the only cue. */
export type LinkQuality = 'good' | 'fair' | 'poor';
/** What the mark reads from the online runner's `NetStats`; `active` is false outside a running online match. */
export interface LinkView { active: boolean; rttMs: number | null; jitterMs: number | null; waiting: boolean; waitMs: number; waitPhases: number }
/** A wait for the opponent's inputs shorter than this passes as stutter without a notice (#909: 1 % loss stalls up to ~120 ms). */
export const LINK_WAIT_NOTICE_MS = 200;

/** Steps: good up to 100 ms round trip and 20 ms jitter, fair up to 200 ms and 50 ms, poor above; null before the first pong. */
export function linkQuality(rttMs: number | null, jitterMs: number | null): LinkQuality | null {
  if (rttMs === null) return null;
  const jitter = jitterMs ?? 0;
  if (rttMs <= 100 && jitter <= 20) return 'good';
  if (rttMs <= 200 && jitter <= 50) return 'fair';
  return 'poor';
}

/**
 * Reads the length of the current wait from the cumulative `waitMs`, without a clock: the total at the last read outside a wait
 * is the base. A wait already under way at the first read, or a new wait that began between two reads, counts from that read.
 */
export function createLinkTracker(): (view: LinkView) => { quality: LinkQuality | null; stalled: boolean } {
  let seen = false, base = 0, lastWaiting = false, lastPhases = 0, lastWaitMs = 0;
  return view => {
    if (!view.active) { seen = false; return { quality: null, stalled: false }; }
    if (!seen || !view.waiting) base = view.waitMs;
    else if (lastWaiting && view.waitPhases !== lastPhases) base = lastWaitMs;
    seen = true; lastWaiting = view.waiting; lastPhases = view.waitPhases; lastWaitMs = view.waitMs;
    return { quality: linkQuality(view.rttMs, view.jitterMs), stalled: view.waiting && view.waitMs - base >= LINK_WAIT_NOTICE_MS };
  };
}

/** The bars of the mark; the performance overlay draws the same ones (#2967). */
export const linkBars = (): string => [1, 2, 3].map(n => `<rect class="lb lb${n}" x="${n * 6 - 3}" y="${18 - n * 5}" width="4" height="${n * 5 + 1}" rx="1"/>`).join('');
const FILLED: Record<LinkQuality, number> = { good: 3, fair: 2, poor: 1 };
/** How many bars a step fills. */
export const filledBars = (quality: LinkQuality): number => FILLED[quality];

/** The score block on screen in CSS pixels; the notice docks centred under it. */
export interface LinkScoreBox { left: number; right: number; bottom: number }

/**
 * The connection mark and the "waiting for opponent" notice of an online match (#1875). The mark sits in the top-left
 * corner, under the offline icon when that shows; the notice docks centred under the score block, where narrow screens
 * still have room. Reads only; writes the DOM only when the step, the notice, the language or the dock changes.
 */
export function mountLinkStatus(root: HTMLElement, read: () => LinkView, scoreBox?: () => LinkScoreBox | null): { el: HTMLElement; render(): void } {
  root.insertAdjacentHTML('beforeend', `<div id="link-status" hidden>
    <span id="link-mark" role="img"><svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true" focusable="false">${linkBars()}</svg></span>
    <span id="link-wait" role="status"></span>
  </div>`);
  const el = root.lastElementChild as HTMLElement;
  const mark = el.querySelector<HTMLElement>('#link-mark')!, wait = el.querySelector<HTMLElement>('#link-wait')!;
  const track = createLinkTracker();
  let dock = '';
  function render(): void {
    const { quality, stalled } = track(read());
    const visible = quality !== null || stalled;
    if (el.hidden === visible) el.hidden = !visible;
    if (mark.hidden !== (quality === null)) mark.hidden = quality === null;
    if (quality !== null) {
      if (mark.dataset.q !== quality) mark.dataset.q = quality;
      const filled = String(FILLED[quality]);
      if (mark.dataset.bars !== filled) mark.dataset.bars = filled;
      const label = t(`online.link.${quality}`);
      if (mark.getAttribute('aria-label') !== label) mark.setAttribute('aria-label', label);
    }
    // The live region stays mounted; only its text changes, so the notice is announced once per wait.
    const text = stalled ? t('online.link.waiting') : '';
    if (wait.textContent !== text) wait.textContent = text;
    const score = stalled ? scoreBox?.() ?? null : null;
    const next = score ? `${Math.round((score.left + score.right) / 2)}px ${Math.round(score.bottom + 8)}px` : '';
    if (next !== dock) {
      dock = next;
      const [x = '', y = ''] = next.split(' ');
      if (x) { wait.style.setProperty('--lw-x', x); wait.style.setProperty('--lw-top', y); }
      else { wait.style.removeProperty('--lw-x'); wait.style.removeProperty('--lw-top'); }
    }
  }
  render();
  return { el, render };
}
