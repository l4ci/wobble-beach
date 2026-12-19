import type { ReplayDoc, ReplayVerdict } from '../../storage/replay-codec';
import type { UiContext } from '../context';
import type { HomeReturn, ScreenRouter } from '../router';
import { $, closestTarget, esc } from '../dom';
import { applyI18n } from '../i18n-dom';
import { getLang, t, type TextKey } from '../../i18n';
import { confirmButtons, setupConfirm, resetConfirmIdle } from '../components/confirm';
import { toast } from '../components/toast';
import { dismissStack } from '../dismiss-stack';
import { emptyState } from '../components/empty-state';
import { icon } from '../components/icon';
import { flagIcon } from '../components/participant-mark';
import { modeIcon, type ModeIconId } from '../components/mode-icons';
import { registry as achievements } from '../../render/icons/achievement-registry';
import { drawReplayWobble } from '../../render/skins/item-image';
import { formatTicks } from '../../config/display-format';
import { MAX_ENTRIES } from '../../storage/replay-store';
import { ACCOUNT_REPLAY_MAX } from '@wobble/shared/protocol';
import type { CountryCode } from '../../data/countries';
import { closeButton } from '../components/close-button';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { REPLAYS_DEF } from './defs';

const HTML = `<div id="m-replays" class="cv" hidden>
  <p id="replays-notice" role="status" hidden data-i18n="screens.replays.refused"></p>
  <p id="replays-offline" role="status" hidden data-i18n="screens.replays.offline"></p>
  <div id="rp-share" class="rp-share" role="group" aria-labelledby="rp-share-title" hidden>
    <h3 id="rp-share-title" class="rp-share-title" data-i18n="screens.replays.shareTitle"></h3>
    <p id="rp-share-match" class="rp-share-match"></p>
    <p id="rp-share-text" class="rp-share-text" data-i18n="screens.replays.shareExplain"></p>
    <div id="rp-share-made" class="rp-share-made" hidden>
      <span id="rp-share-link" class="rp-share-link"></span>
      <p id="rp-share-status" class="rp-share-status" role="status"></p>
    </div>
    <div class="rp-share-row">
      <button id="rp-share-cancel" type="button" class="btn" data-i18n="screens.common.cancel"></button>
      <button id="rp-share-go" type="button" class="btn primary" data-i18n="screens.replays.shareGo"></button>
      <button id="rp-share-copy" type="button" class="btn primary" data-i18n="screens.replays.copy" hidden></button>
      <button id="rp-share-done" type="button" class="btn" data-i18n="screens.replays.shareDone" hidden></button>
    </div>
  </div>
  <div id="replays-list" aria-live="polite"></div>
  <p id="replays-keeps" class="rp-keeps"></p>
  ${closeButton('m-replays-back', 'screens.common.close')}
</div>`;
export { REPLAYS_DEF } from './defs';
export interface ReplaysHandle extends ScreenHandle { open(): void }

const newestFirst = (docs: readonly ReplayDoc[]): ReplayDoc[] => [...docs].sort((a, b) => b.createdAt - a.createdAt);
const delId = (i: number): string => `rp-del-${i}`;

/** The list in display order (#2612): playable replays newest first, then the ones that cannot play any more, newest first. */
export function replayOrder(docs: readonly ReplayDoc[], verdict: (doc: ReplayDoc) => ReplayVerdict = () => 'ok'): ReplayDoc[] {
  const sorted = newestFirst(docs);
  return [...sorted.filter(doc => verdict(doc) === 'ok'), ...sorted.filter(doc => verdict(doc) !== 'ok')];
}

/** The winning side by sets, then by points; null when the stored result is level. */
export function replayWinner(doc: ReplayDoc): 0 | 1 | null {
  for (const [a, b] of [doc.sets, doc.score] as const) if (a !== b) return a > b ? 0 : 1;
  return null;
}
/**
 * Win or loss from the player's side (#2641): the stored own side, or the left side in a bot match, where the player always is. A
 * replay with neither (two players, bots only, recorded before #2641) has no result: the row marks the winning name instead.
 */
export function replayResult(doc: ReplayDoc): 'win' | 'loss' | null {
  const own = doc.ownSide ?? (doc.rules.mode === 'bot' ? 0 : null), winner = own === null ? null : replayWinner(doc);
  return winner === null ? null : winner === own ? 'win' : 'loss';
}
/** The headline score: sets, or the points when the match was one set (the sets then read 1 : 0 and say nothing). */
export const replayScore = (doc: ReplayDoc): readonly [number, number] => (doc.rules.setsMode === 1 ? doc.score : doc.sets);

/** Heading of a day group: Today and Yesterday in words, then weekday and date for the rest of the week, then the full date. */
function dayLabel(at: number, now: number): string {
  const lang = getLang(), day = (ms: number): number => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const diff = Math.round((day(now) - day(at)) / 86_400_000);
  if (diff === 0 || diff === 1) { const word = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-diff, 'day'); return word.charAt(0).toLocaleUpperCase(lang) + word.slice(1); }
  // The week shows the weekday; anything older shows the full date, so a heading never changes its form while it ages.
  return new Date(at).toLocaleDateString(lang, diff < 7 ? { weekday: 'short', day: 'numeric', month: 'short' } : { dateStyle: 'medium' });
}
const dayKey = (at: number): string => { const d = new Date(at); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };

const SVG = (paths: string): string => `<svg class="rp-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
const SHARE_ICON = SVG('<path d="M12 15V4M8 8l4-4 4 4M5 13v6h14v-6"/>');
const TRASH_ICON = SVG('<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>');
/** The match in plain words, "vs Ocean" or "Marlin vs Skipper": the row's name and the share panel's subject. */
function matchName(doc: ReplayDoc): string {
  const vs = t('screens.replays.vs');
  return doc.rules.mode === 'bot' ? `${vs} ${doc.names[1]}` : `${doc.names[0]} ${vs} ${doc.names[1]}`;
}
const MODE_ICON: Record<ReplayDoc['rules']['mode'], ModeIconId> = { bot: 'bot', '2p': '2p', bots: 'bots', tournament: 'tournament', online: 'online' };
const MODE_KEY: Record<ReplayDoc['rules']['mode'], TextKey> = {
  bot: 'menu.mode.bot', '2p': 'menu.mode.2p', bots: 'menu.mode.bots', tournament: 'menu.main.quickTour', online: 'menu.main.online',
};
const DIFF_KEYS: readonly TextKey[] = ['menu.diff.0', 'menu.diff.1', 'menu.diff.2'];

/** "Vs Bot · Medium", "Tournament · Final · Match 1": the mode with what the replay stores about it (bot level, bracket round). */
function modeLabel(doc: ReplayDoc): string {
  const parts: string[] = [t(MODE_KEY[doc.rules.mode])];
  const level = doc.rules.level;
  if (doc.rules.mode === 'bot' && level !== undefined && DIFF_KEYS[level]) parts.push(t(DIFF_KEYS[level]!));
  if (doc.tournament) parts.push(t('screens.replays.round', { round: doc.tournament.round, n: doc.tournament.matchIndex + 1 }));
  return parts.join(' · ');
}
/** One side's name with its flag (replays from before #1095 have none) and, for the winner of an unrated side, the trophy mark. */
function sideName(doc: ReplayDoc, side: 0 | 1, mark: boolean): string {
  const country = doc.countries?.[side];
  return `<span class="rp-name">${mark ? `<span class="rp-won" aria-hidden="true">${icon('achievement:trophy', achievements)}</span>` : ''}${esc(doc.names[side])}${country ? ` ${flagIcon(country as CountryCode)}` : ''}</span>`;
}

/**
 * One match as one row (#2612): a result stripe, both looks as they were worn, the opponent, mode and time, the score. The row is
 * one button that plays; Share and Delete sit at its end. A replay with a known own side shows win or loss; every other has a
 * neutral stripe and a trophy on the winning name.
 */
function replayRow(doc: ReplayDoc, i: number, unplayable: boolean, canOpen: boolean, canShare: boolean): string {
  const result = replayResult(doc), winner = replayWinner(doc), score = replayScore(doc);
  // A replay under a day heading shows its time; one under "Old versions" has no day above it, so it shows its date too.
  const time = new Date(doc.createdAt).toLocaleString(getLang(), unplayable ? { dateStyle: 'medium', timeStyle: 'short' } : { timeStyle: 'short' });
  const title = doc.rules.mode === 'bot'
    ? `<span class="rp-vs">${esc(t('screens.replays.vs'))}</span> ${sideName(doc, 1, false)}`
    : `${sideName(doc, 0, winner === 0)} <span class="rp-vs">${esc(t('screens.replays.vs'))}</span> ${sideName(doc, 1, winner === 1)}`;
  // The row's name is the action and the match: "Play: vs Ocean". The score and the time stay out of the name.
  const plain = matchName(doc);
  const main = `<span class="rp-looks" aria-hidden="true"><canvas class="rp-look"></canvas><canvas class="rp-look"></canvas></span>`
    + `<span class="rp-mid"><b class="rp-title">${title}</b>`
    + `<small class="rp-sub"><time datetime="${new Date(doc.createdAt).toISOString()}">${esc(time)}</time> · ${esc(formatTicks(doc.length))} · <span class="rp-mode">${modeIcon(MODE_ICON[doc.rules.mode])}${esc(modeLabel(doc))}</span></small>`
    + `${unplayable ? `<small class="rp-sub rp-old">${esc(t('screens.replays.unplayable'))}</small>` : ''}</span>`
    + `<span class="rp-end"><span class="rp-score">${score[0]}<i>:</i>${score[1]}</span>${result ? `<span class="rp-res">${esc(t(result === 'win' ? 'screens.replays.win' : 'screens.replays.loss'))}</span>` : ''}</span>`;
  const id = delId(i);
  return `<article class="rp-row ${result === 'win' ? 'rp-w' : result === 'loss' ? 'rp-l' : 'rp-n'}"${unplayable ? ' data-unplayable' : ''}>
      <span class="rp-bar" aria-hidden="true"></span>
      ${canOpen ? `<button type="button" class="rp-main" aria-label="${esc(`${t('screens.replayViewer.play')}: ${plain}`)}" data-replay-open="${esc(doc.id)}"${unplayable ? ' disabled' : ''}>${main}</button>` : `<div class="rp-main">${main}</div>`}
      <div class="rp-act">
        ${canShare ? `<button type="button" class="btn rp-ib" aria-label="${esc(t('screens.replays.share'))}" data-replay-share="${esc(doc.id)}"${unplayable ? ' disabled' : ''}>${SHARE_ICON}</button>` : ''}
        ${confirmButtons(id, 'screens.replays.delete', 'rp-ib replay-delete', TRASH_ICON)}
      </div>
    </article>`;
}

/**
 * The list (#2612): one row per match, grouped by day; replays that cannot play any more come last under their own heading.
 * Copying before sorting keeps the store's order untouched. The delete ids number the rows in display order (`replayOrder`).
 */
export function replayList(docs: readonly ReplayDoc[], verdict: (doc: ReplayDoc) => ReplayVerdict = () => 'ok', canOpen = false, canShare = false, now = Date.now()): string {
  if (!docs.length) return emptyState({ icon: 'achievement:film', text: t('screens.replays.empty'), textClass: 'rp-empty' });
  const ordered = replayOrder(docs, verdict);
  const groups: { key: string; heading: string; rows: string[] }[] = [];
  ordered.forEach((doc, i) => {
    const old = verdict(doc) !== 'ok';
    const key = old ? 'old' : dayKey(doc.createdAt);
    let group = groups.at(-1);
    if (!group || group.key !== key) {
      group = { key, heading: old ? t('screens.replays.groupOld') : dayLabel(doc.createdAt, now), rows: [] };
      groups.push(group);
    }
    group.rows.push(replayRow(doc, i, old, canOpen, canShare));
  });
  return groups.map(g => `<section class="rp-group"><h3 class="rp-day">${esc(g.heading)}</h3>${g.rows.join('')}</section>`).join('');
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface ReplaysPorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  replays: UiContext['replays'];
}

export function mountReplays(root: HTMLElement, ctx: ReplaysPorts): ReplaysHandle {
  const el = insertCard(root, REPLAYS_DEF.id, HTML);
  let shown: string[] = [];
  let drawn = '';
  /**
   * Sharing (#2644). `asked` is the replay the share panel is open for. Publishing waits for the player's yes in that panel.
   * `links` keeps the link of each replay published while this screen lives: every later copy, and a second Share on the same
   * row, reuses it and publishes nothing. `sharing` holds the ids with a publish request under way.
   */
  let asked: string | null = null;
  let copyStatus: TextKey | null = null;
  const links = new Map<string, string>();
  const sharing = new Set<string>();
  /** Writes the share panel from its state. The panel takes the place of the list while it is open. */
  function showShare(): void {
    const doc = asked === null ? undefined : ctx.replays.list().find(d => d.id === asked);
    // A replay that left the list (deleted on another device) has nothing to publish; a link already made stays to copy.
    if (asked !== null && !doc && !links.has(asked)) { asked = null; copyStatus = null; offStack(); }
    const open = asked !== null, link = asked === null ? undefined : links.get(asked), busy = asked !== null && sharing.has(asked);
    $('rp-share').hidden = !open;
    $('replays-list').hidden = open; $('replays-keeps').hidden = open;
    $('rp-share-match').textContent = doc ? matchName(doc) : '';
    $('rp-share-made').hidden = !link;
    $('rp-share-link').textContent = link ?? '';
    $('rp-share-status').textContent = copyStatus ? t(copyStatus) : '';
    $('rp-share-status').hidden = !copyStatus;
    const cancel = $<HTMLButtonElement>('rp-share-cancel'), go = $<HTMLButtonElement>('rp-share-go');
    cancel.hidden = !!link; go.hidden = !!link;
    cancel.disabled = busy; go.disabled = busy;
    $('rp-share-copy').hidden = !link; $('rp-share-done').hidden = !link;
  }
  // Back (Escape, gamepad B) closes the open panel before the screen (#2221): the panel is a layer on the dismiss stack.
  let leaveStack: (() => void) | null = null;
  const offStack = (): void => { leaveStack?.(); leaveStack = null; };
  function askShare(id: string): void {
    asked = id; copyStatus = null;
    offStack();
    // A panel left behind by a closed screen uses up no Back.
    leaveStack = dismissStack.push({ close: () => { const seen = asked !== null && !el.hidden; closeShare(); return seen; } });
    showShare();
    $(links.has(id) ? 'rp-share-copy' : 'rp-share-cancel').focus();
  }
  function closeShare(): void {
    const id = asked;
    asked = null; copyStatus = null;
    offStack();
    showShare();
    [...$('replays-list').querySelectorAll<HTMLElement>('[data-replay-share]')].find(button => button.dataset.replayShare === id)?.focus();
  }
  /** Copies the link of the open panel. A refused clipboard says so and leaves the link on screen: the share exists. */
  async function copyLink(): Promise<void> {
    const id = asked, link = id === null ? undefined : links.get(id);
    if (!link) return;
    let copied = true;
    try { await navigator.clipboard.writeText(link); } catch { copied = false; }
    if (asked !== id) return;
    copyStatus = copied ? 'screens.replays.shared' : 'screens.replays.copyFailed';
    showShare();
  }
  /** The player's yes: publishes once, shows the link, then tries the clipboard. */
  async function publish(): Promise<void> {
    const id = asked;
    if (id === null || sharing.has(id) || links.has(id) || !ctx.replays.share) return;
    sharing.add(id);
    showShare();
    try {
      links.set(id, await ctx.replays.share(id));
    } catch (error) {
      const status = error && typeof error === 'object' && 'status' in error ? error.status : null;
      toast(t(status === 413 ? 'screens.replays.tooLarge' : status === 429 ? 'screens.replays.tryLater' : 'screens.replays.shareFailed'));
      sharing.delete(id);
      if (asked === id) closeShare();
      return;
    }
    sharing.delete(id);
    // The panel was closed meanwhile: the link stays in `links`, the next Share on this row shows it.
    if (asked !== id) return;
    showShare();
    $('rp-share-copy').focus();
    await copyLink();
  }
  // Re-simulation is costly: a verdict stays valid while id and final checksum are unchanged.
  const verdicts = new Map<string, ReplayVerdict>();
  const verdictOf = (d: ReplayDoc): ReplayVerdict => {
    const key = `${d.id}:${d.finalChecksum}`;
    let v = verdicts.get(key);
    if (!v) { v = ctx.replays.verify(d); verdicts.set(key, v); }
    return v;
  };
  /** Each row's two looks, in list order; a look draws once its parts are loaded (`data-ready` then). */
  function drawLooks(docs: readonly ReplayDoc[]): void {
    const canvases = [...$('replays-list').querySelectorAll<HTMLCanvasElement>('canvas.rp-look')];
    docs.forEach((doc, i) => ([0, 1] as const).forEach(side => {
      const canvas = canvases[i * 2 + side];
      if (canvas) drawReplayWobble(canvas, doc.skins[side], doc.colors[side][0]).then(() => { canvas.dataset.ready = ''; }, () => {});
    }));
  }
  function render(): void {
    applyI18n(el);
    shown.forEach((_, i) => resetConfirmIdle(delId(i)));
    if (!el.hidden) setCardTitle(t('screens.title.replays'));
    $('replays-notice').hidden = !ctx.replays.refused;
    $('replays-offline').hidden = !(ctx.replays.signedIn?.() && ctx.replays.source?.() === 'local');
    const docs = replayOrder(ctx.replays.list(), verdictOf);
    // The device keeps few, the account more: say which number applies (#2612); a full list says the oldest goes first.
    const account = !!ctx.replays.signedIn?.() && ctx.replays.source?.() === 'account', keep = account ? ACCOUNT_REPLAY_MAX : MAX_ENTRIES;
    const keeps = $('replays-keeps');
    keeps.textContent = t(account ? 'screens.replays.keepsAccount' : 'screens.replays.keepsLocal', { n: keep });
    keeps.classList.toggle('full', docs.length >= keep);
    // Identical markup keeps its nodes, their wiring and the drawn looks: a background read re-renders the screen.
    const html = replayList(docs, verdictOf, !!ctx.replays.open, !!ctx.replays.share);
    shown = docs.map(d => d.id);
    showShare();
    if (html === drawn) return;
    drawn = html;
    $('replays-list').innerHTML = html;
    drawLooks(docs);
    shown.forEach((id, i) => setupConfirm(delId(i), 'screens.replays.deleteGo', () => {
      const finish = (removed: boolean): void => { if (!removed) toast(t('screens.replays.deleteFailed')); render(); };
      const result = ctx.replays.remove(id);
      if (typeof result === 'boolean') finish(result);
      else void result.then(finish, () => finish(false));
    }));
  }
  function open(): void {
    ctx.router.show(REPLAYS_DEF.id);
    asked = null; copyStatus = null;
    offStack();
    render();
    setCardTitle(t('screens.title.replays'));
    void ctx.replays.refresh?.().then(() => render());
  }
  $('replays-list').addEventListener('click', e => {
    const shareId = closestTarget(e, '[data-replay-share]')?.dataset.replayShare;
    if (shareId !== undefined) {
      const doc = ctx.replays.list().find(doc => doc.id === shareId);
      if (doc && verdictOf(doc) === 'ok' && ctx.replays.share) askShare(shareId);
      return;
    }
    const id = closestTarget(e, '[data-replay-open]')?.dataset.replayOpen;
    const doc = ctx.replays.list().find(doc => doc.id === id);
    if (doc && verdictOf(doc) === 'ok') ctx.replays.open?.(doc);
  });
  $('rp-share-cancel').addEventListener('click', closeShare);
  $('rp-share-done').addEventListener('click', closeShare);
  $('rp-share-go').addEventListener('click', () => { void publish(); });
  $('rp-share-copy').addEventListener('click', () => { void copyLink(); });
  $('m-replays-back').addEventListener('click', () => ctx.home.to('m-step1'));
  render();
  return { el, def: REPLAYS_DEF, render, open };
}
