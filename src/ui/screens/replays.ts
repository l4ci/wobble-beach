import type { ReplayDoc, ReplayVerdict } from '../../storage/replay-codec';
import { replayOwnSide } from '../../storage/replay-own-side';
import type { SessionView, UiContext } from '../context';
import type { LiveMatchesView, WatchTab } from '../contracts/live-watch';
import type { HomeReturn, ScreenRouter } from '../router';
import { $, closestTarget, esc } from '../dom';
import { applyI18n } from '../i18n-dom';
import { getLang, t, type TextKey } from '../../i18n';
import { beachPicture, paintBeachPictures } from '../components/beach-picture';
import { lazyRowLooks, nameWithFlag, rowLooks, subParts } from '../components/match-row';
import { createPopupMenu, type PopupMenuEntry } from '../components/popup-menu';
import { emptyState } from '../components/empty-state';
import { confirmButtons, openConfirm, setupConfirm, resetConfirmIdle } from '../components/confirm';
import { tabRow } from '../components/tab-row';
import { toast } from '../components/toast';
import { dismissStack } from '../dismiss-stack';
import { flagIcon } from '../components/participant-mark';
import type { BeachSky } from '../../render/beach';
import { DEFAULT_SKIN_REF } from '../../render/skins/registry';
import type { ResultFigure } from '../../render/skins/item-image';
import { MAX_ENTRIES } from '../../storage/replay-store';
import { ACCOUNT_REPLAY_MAX } from '@wobble/shared/protocol';
import { COLORS, DEFAULT_COLOR } from '../../data/colors';
import type { CountryCode } from '../../data/countries';
import { normSkinRef } from '../../data/items';
import { closeButton } from '../components/close-button';
import { LIVE_PANEL, mountLivePanel, type LivePanelPorts } from './watch-list';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { REPLAYS_DEF } from './defs';

const HTML = `<div id="m-replays" class="cv menu-style" hidden>
  <div id="watch-tabs" hidden></div>
  ${LIVE_PANEL}
  <div id="rp-own">
  <p id="replays-notice" class="rp-note" role="status" hidden data-i18n="screens.replays.refused"></p>
  <p id="replays-offline" class="rp-note" role="status" hidden data-i18n="screens.replays.offline"></p>
  <div id="rp-share" class="rp-share" role="group" aria-labelledby="rp-share-title" hidden>
    <div id="rp-share-card"></div>
    <div class="rp-share-side">
      <h3 id="rp-share-title" class="rp-share-title" data-i18n="screens.replays.shareTitle"></h3>
      <p id="rp-share-text" class="rp-share-text" data-i18n="screens.replays.shareExplain"></p>
      <div id="rp-share-made" hidden>
        <span id="rp-share-link" class="rp-share-link"></span>
        <p id="rp-share-status" class="rp-share-text" role="status"></p>
      </div>
      <div class="rp-share-row">
        <button id="rp-share-cancel" type="button" class="btn" data-i18n="screens.common.cancel"></button>
        <button id="rp-share-go" type="button" class="btn primary" data-i18n="screens.replays.shareGo"></button>
        <button id="rp-share-done" type="button" class="btn" data-i18n="screens.replays.shareDone" hidden></button>
        <button id="rp-share-copy" type="button" class="btn primary" data-i18n="screens.replays.copy" hidden></button>
      </div>
    </div>
  </div>
  <div id="replays-list" aria-live="polite"></div>
  <p id="replays-keeps" class="rp-keeps"></p>
  </div>
  ${closeButton('m-replays-back', 'screens.common.close')}
</div>`;
export { REPLAYS_DEF } from './defs';
/** `renderLive`: the running matches changed; the replays stay as they are. */
export interface ReplaysHandle extends ScreenHandle { /** `on`: the tab for a way in that names it, such as the way out of a live match. */ open(on?: WatchTab): void; /** Another screen than a match or replay opened from here is on show: the next way in starts anew. */ forget(): void; renderLive(): void }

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
 * Win or loss from the player's side (#2641, `replayOwnSide`). A replay without one (two players, bots only, recorded before #2641)
 * has no result: its picture shows the winner without a label.
 */
export function replayResult(doc: ReplayDoc): 'win' | 'loss' | null {
  const own = replayOwnSide(doc), winner = own === null ? null : replayWinner(doc);
  return winner === null ? null : winner === own ? 'win' : 'loss';
}
/** The headline score: sets, or the points when the match was one set (the sets then read 1 : 0 and say nothing). */
export const replayScore = (doc: ReplayDoc): readonly [number, number] => (doc.rules.setsMode === 1 ? doc.score : doc.sets);

/** When it was: today and yesterday in words with the time, before that the date. */
function dayText(at: number, now: number): string {
  const lang = getLang(), date = new Date(at), day = (ms: number): number => new Date(ms).setHours(0, 0, 0, 0);
  const diff = Math.round((day(now) - day(at)) / 86_400_000);
  if (diff !== 0 && diff !== 1) return date.toLocaleDateString(lang, { dateStyle: 'medium' });
  const word = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-diff, 'day');
  return `${word.charAt(0).toLocaleUpperCase(lang)}${word.slice(1)} ${date.toLocaleTimeString(lang, { timeStyle: 'short' })}`;
}

const SVG = (paths: string): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
const PLAY_ICON = SVG('<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke-width="2"/>');
const MORE_ICON = SVG('<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="4.8"/>');
/** The match in plain words, "vs Ocean" or "Marlin vs Skipper": what the buttons of a card are about. */
function matchName(doc: ReplayDoc): string {
  const vs = t('screens.replays.vs');
  return doc.rules.mode === 'bot' ? `${vs} ${doc.names[1]}` : `${doc.names[0]} ${vs} ${doc.names[1]}`;
}
/** Name and sky of each kind of match; the sky is that of its tile in the Play menu. */
const MODES: Record<ReplayDoc['rules']['mode'], readonly [TextKey, BeachSky]> = {
  bot: ['menu.mode.bot', 'solo'], bots: ['menu.mode.bots', 'solo'], '2p': ['menu.mode.2p', 'local'],
  tournament: ['menu.main.quickTour', 'local'], online: ['menu.main.online', 'online'],
};
const DIFF_KEYS: readonly TextKey[] = ['menu.diff.0', 'menu.diff.1', 'menu.diff.2'];

/** "Vs Bot · Medium", "Tournament · Final": the mode with what the replay stores about it (bot level, bracket round). */
function modeLabel(doc: ReplayDoc): string {
  const { mode, level } = doc.rules;
  if (doc.mates) return mode === 'online' ? `${t(MODES[mode][0])} · ${t('menu.mode.2v2')}` : t('menu.mode.2v2');   // two against two (#3000)
  const parts: string[] = [t(MODES[mode][0])];
  if (mode === 'bot' && level !== undefined && DIFF_KEYS[level]) parts.push(t(DIFF_KEYS[level]!));
  if (doc.tournament) parts.push(doc.tournament.round);
  return parts.join(' · ');
}
/** One side's name with its flag (replays from before #1095 have none). */
function sideName(doc: ReplayDoc, side: 0 | 1): string {
  const country = doc.countries?.[side];
  return nameWithFlag(doc.names[side], country ? flagIcon(country as CountryCode) : '');
}

/** Both wobbles as they were worn: the winner is happy, the loser sad. A level result leaves both calm. */
export function replayLooks(doc: ReplayDoc, colorEffects: boolean): ResultFigure[] {
  const winner = replayWinner(doc);
  return ([0, 1] as const).map(side => ({
    skin: normSkinRef({ id: doc.skins[side].id, parts: [...doc.skins[side].parts] }), fill: doc.colors[side][0], side, colorEffects,
    face: winner === null ? 'neutral' : winner === side ? 'cheer' : 'lost',
  }));
}
/** The result as a picture; `won-0` and `won-1` name the big wobble. */
function picture(doc: ReplayDoc): string {
  const winner = replayWinner(doc), result = replayResult(doc);
  return beachPicture({ frame: 'card', sky: MODES[doc.rules.mode][1], figures: 2, className: `rp-pic${winner === null ? '' : ` won-${winner}`}`,
    content: scoreHtml(doc) + resultTag(result) });
}
const scoreHtml = (doc: ReplayDoc): string => `<span class="rp-score">${replayScore(doc).join(':')}</span>`;
const resultTag = (result: 'win' | 'loss' | null): string => result ? `<span class="rp-tag ${result}">${esc(t(result === 'win' ? 'screens.replays.win' : 'screens.replays.loss'))}</span>` : '';
/** `row`: a short row has no picture, so its line carries the score and the result. */
function info(doc: ReplayDoc, playable: boolean, now: number, row = false): string {
  const vs = `<span class="rp-vs">${esc(t('screens.replays.vs'))}</span>`;
  const when = playable ? [`<time datetime="${new Date(doc.createdAt).toISOString()}">${esc(dayText(doc.createdAt, now))}</time>`, ...modeLabel(doc).split(' · ').map(esc)]
    : [`<span class="rp-gone">${esc(t('screens.replays.unplayable'))}</span>`];
  const result = resultTag(replayResult(doc));
  const sub = subParts(row ? [`${scoreHtml(doc)}${result ? ` ${result}` : ''}`, ...when] : when);
  return `<div class="rp-info"><b class="rp-title">${doc.rules.mode === 'bot' ? '' : `${sideName(doc, 0)} `}${vs} ${sideName(doc, 1)}</b><small class="rp-sub">${sub}</small></div>`;
}
const round = (attrs: string, label: string, icon: string): string => `<button type="button" class="rp-round" ${attrs} aria-label="${esc(label)}"><span>${icon}</span></button>`;

/**
 * One match (#2883): the newest playable one as a large card with its picture, every other one as a short row (#3261). The yellow
 * button plays it; "…" opens Share and Delete, and Delete asks in place of the row. An old replay cannot play: it is grey and offers
 * Delete at once.
 */
function replayCard(doc: ReplayDoc, i: number, large: boolean, playable: boolean, canOpen: boolean, now: number): string {
  const del = confirmButtons(delId(i), 'screens.replays.delete', 'replay-delete'), name = matchName(doc);
  const head = `<article class="rp-card${large ? '' : ' rp-row'}"${playable ? '' : ' data-unplayable'}>${large ? picture(doc) : ''}
      <div class="rp-foot" id="rp-foot-${i}">${large ? '' : rowLooks(replayWinner(doc))}${info(doc, playable, now, !large)}`;
  if (!playable) return `${head}${del}</div></article>`;
  return `${head}
        ${canOpen ? round(`data-replay-open="${esc(doc.id)}"`, `${t('screens.replayViewer.play')}: ${name}`, PLAY_ICON) : ''}
        ${round(`id="rp-more-${i}" data-replay-more="${i}" aria-haspopup="dialog"`, `${t('screens.replays.more')}: ${name}`, MORE_ICON)}</div>
      <div class="rp-acts" id="rp-acts-${i}" hidden>${del}</div>
    </article>`;
}

/** What "…" offers; `share` is null where nothing can be published. A team replay stays on the device. */
export function replayMenu(doc: ReplayDoc, share: (() => void) | null, remove: () => void): PopupMenuEntry[] {
  return [
    ...share && !doc.rules.team ? [{ id: 'share', label: t('screens.replays.share'), run: share }] : [],
    { id: 'delete', label: t('screens.replays.delete'), danger: true, run: remove },
  ];
}

/** The list in display order (`replayOrder`), the ids number it: the first playable match is the large one. */
export function replayList(docs: readonly ReplayDoc[], verdict: (doc: ReplayDoc) => ReplayVerdict = () => 'ok', canOpen = false, now = Date.now()): string {
  // The player's own wobble: the caller paints every beach of the list with its looks.
  if (!docs.length) return emptyState({ scene: 'camera', title: t('screens.replays.emptyTitle'), text: t('screens.replays.emptyText'), textClass: 'rp-none',
    action: `<button type="button" class="btn primary" id="rp-play">${esc(t('screens.stats.play'))}</button>` });
  return `<div class="rp-grid">${replayOrder(docs, verdict).map((doc, i) => { const playable = verdict(doc) === 'ok'; return replayCard(doc, i, i === 0 && playable, playable, canOpen, now); }).join('')}</div>`;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface ReplaysPorts extends LivePanelPorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  replays: UiContext['replays'];
  session: Pick<SessionView, 'profile'>;
}

/** How long Watch waits for the first answer before it chooses its tab without one. */
const CHOOSE_MS = 1_000;
/** The tab Watch opens on: Live while a match runs, else Replays. Chosen once, at the first answer or after `CHOOSE_MS`, so a late one never changes the tab under the player. */
export const watchTab = (list: Pick<LiveMatchesView, 'state' | 'running'> | undefined): WatchTab => list?.state === 'ready' && list.running > 0 ? 'live' : 'replays';

/** Watch (#3081): the running matches of others and the player's own replays, each on its tab. Without live watching or offline there are only the replays, without tabs. */
export function mountReplays(root: HTMLElement, ctx: ReplaysPorts): ReplaysHandle {
  const el = insertCard(root, REPLAYS_DEF.id, HTML);
  let tab: WatchTab = 'replays';
  /** Runs while a cold load has no answer yet: the Live tab shows its loading line, and the tab is not chosen. */
  let choosing: ReturnType<typeof setTimeout> | null = null, offeredBefore = false;
  const offered = (): boolean => !!ctx.live && ctx.live.list.state !== 'off';
  const stopChoosing = (): void => { if (choosing !== null) clearTimeout(choosing); choosing = null; };
  /** Without live matches only the replays show; `tab` stays, so a short loss of the connection leads back to it. */
  const shownTab = (): WatchTab => offered() ? tab : 'replays';
  /** The match or replay on show was opened from this card: the return shows its tab and puts the focus on it, once. */
  let openedFrom: { tab: WatchTab; id: string } | null = null;
  const live = ctx.live ? mountLivePanel(ctx, ctx.live, id => { openedFrom = { tab: 'live', id }; }) : null;
  function renderTabs(): void {
    const list = ctx.live?.list, on = offered(), tabs = $('watch-tabs'), panel = $('wl-live'), own = $('rp-own');
    if (choosing !== null && list?.state !== 'loading') { stopChoosing(); tab = watchTab(list); }
    // The player is on a replay when the live matches return: stay there.
    if (on && !offeredBefore && own.contains(document.activeElement)) tab = 'replays';
    offeredBefore = on;
    const held = !on && (tabs.contains(document.activeElement) || panel.contains(document.activeElement));
    // The share panel takes the place of everything while it is open.
    tabs.hidden = !on || asked !== null;
    panel.hidden = shownTab() !== 'live'; own.hidden = shownTab() !== 'replays';
    if (!on || !list) { own.removeAttribute('role'); own.removeAttribute('aria-labelledby'); if (held) $('m-replays-back').focus({ preventScroll: true }); return; }
    own.setAttribute('role', 'tabpanel'); own.setAttribute('aria-labelledby', 'watch-tab-replays');
    tabs.setAttribute('aria-label', t('menu.main.watch'));
    tabRow(tabs, [{ id: 'live', label: t('watch.live'), count: list.running, controls: 'wl-live', elId: 'watch-tab-live' }, { id: 'replays', label: t('screens.title.replays'), controls: 'rp-own', elId: 'watch-tab-replays' }], tab,
      id => { stopChoosing(); hideActions(); tab = id as WatchTab; renderLive(); });
  }
  function renderLive(): void { renderTabs(); menu.place(); if (shownTab() === 'live') live?.render(); }
  let shown: string[] = [];
  let drawn = '', sharedCard = '';
  let figures: ResizeObserver | null = null, sharedFigures: ResizeObserver | null = null;
  const menu = createPopupMenu(el);
  /** The replay whose "…" opened the menu last. */
  let menuFor: string | null = null;
  let stopRows: (() => void) | null = null;
  /** The card whose Delete asks in place of its text, and its layer on the dismiss stack: Back closes it first. */
  let acting: number | null = null, leaveActing: (() => void) | null = null;
  function askDelete(i: number): void {
    hideActions();
    acting = i; tab = 'replays';
    $(`rp-foot-${i}`).hidden = true; $(`rp-acts-${i}`).hidden = false;
    leaveActing = dismissStack.push({ seen: () => !el.hidden, close: () => { const seen = !el.hidden; hideActions(true); return seen; } });
    openConfirm(delId(i));
  }
  function showMenu(i: number): void {
    hideActions();
    const id = shown[i]!, doc = ctx.replays.list().find(d => d.id === id);
    if (!doc) return;
    // The player is on this replay: live matches that return must not change the tab under the menu.
    stopChoosing(); tab = 'replays'; menuFor = id;
    menu.open($(`rp-more-${i}`), matchName(doc), replayMenu(doc, ctx.replays.share ? () => askShare(id) : null, () => askDelete(i)));
  }
  function hideActions(focus = false): void {
    menu.close();
    const i = acting;
    leaveActing?.(); leaveActing = null; acting = null;
    if (i === null) return;
    resetConfirmIdle(delId(i));
    $(`rp-foot-${i}`).hidden = false; $(`rp-acts-${i}`).hidden = true;
    if (focus) $(`rp-more-${i}`).focus();
  }
  /**
   * Sharing (#2644). `asked` is the replay the share panel is open for. Publishing waits for the player's yes in that panel.
   * `links` keeps the link of each replay published while this screen lives: every later copy, and a second Share on the same
   * card, reuses it and publishes nothing. `sharing` holds the ids with a publish request under way.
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
    renderLive();
    $('replays-list').hidden = open; $('replays-keeps').hidden = open || !shown.length;
    if (doc) {
      const card = `<article class="rp-card">${picture(doc)}<div class="rp-foot">${info(doc, true, Date.now())}</div></article>`;
      if (card !== sharedCard) {
        $('rp-share-card').innerHTML = sharedCard = card;
        sharedFigures?.disconnect();
        sharedFigures = paintBeachPictures($('rp-share-card'), replayLooks(doc, ctx.query.features.skins));
      }
    }
    $('rp-share-title').hidden = $('rp-share-text').hidden = !!link;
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
    const doc = ctx.replays.list().find(d => d.id === id);
    if (!doc || verdictOf(doc) !== 'ok' || !ctx.replays.share) return;
    hideActions();
    asked = id; copyStatus = null;
    offStack();
    // A panel left behind by a closed screen uses up no Back.
    const seen = (): boolean => asked !== null && !el.hidden;
    leaveStack = dismissStack.push({ seen, close: () => { const was = seen(); closeShare(); return was; } });
    showShare();
    $(links.has(id) ? 'rp-share-copy' : 'rp-share-cancel').focus();
  }
  function closeShare(): void {
    const id = asked;
    asked = null; copyStatus = null;
    offStack();
    showShare();
    const card = id === null ? -1 : shown.indexOf(id);
    if (card >= 0) $(`rp-more-${card}`).focus();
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
    // The panel was closed meanwhile: the link stays in `links`, the next Share on this card shows it.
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
  function render(): void {
    applyI18n(el);
    if (!el.hidden) setCardTitle(t('menu.main.watch'));
    $('replays-notice').hidden = !ctx.replays.refused;
    $('replays-offline').hidden = !(ctx.replays.signedIn?.() && ctx.replays.source?.() === 'local');
    const docs = replayOrder(ctx.replays.list(), verdictOf);
    // The device keeps few, the account more: say which number applies (#2612); a full list says the oldest goes first.
    const account = !!ctx.replays.signedIn?.() && ctx.replays.source?.() === 'account', keep = account ? ACCOUNT_REPLAY_MAX : MAX_ENTRIES;
    const keeps = $('replays-keeps');
    keeps.textContent = t(account ? 'screens.replays.keepsAccount' : 'screens.replays.keepsLocal', { n: keep });
    keeps.classList.toggle('full', docs.length >= keep);
    // Identical markup keeps its nodes, their wiring and the drawn looks: a background read re-renders the screen.
    const html = replayList(docs, verdictOf, !!ctx.replays.open), profile = ctx.session.profile, colorEffects = ctx.query.features.skins;
    const looks: ResultFigure[] = docs.length ? docs.flatMap(doc => replayLooks(doc, colorEffects))
      : [{ skin: profile?.skin ?? DEFAULT_SKIN_REF, fill: COLORS[profile?.color ?? DEFAULT_COLOR][0], face: 'neutral', side: 0, colorEffects }];
    const key = JSON.stringify([html, looks]), before = shown;
    shown = docs.map(d => d.id);
    showShare();
    if (key === drawn) return;
    drawn = key;
    // The new markup starts with every card closed; a menu or a question that was open hands the focus back to its replay's "…".
    const held = menu.isOpen() ? menuFor : acting === null ? null : before[acting]!;
    menu.close(); leaveActing?.(); leaveActing = null; acting = null;
    before.forEach((_, i) => resetConfirmIdle(delId(i)));
    figures?.disconnect(); stopRows?.();
    $('replays-list').innerHTML = html;
    // The large card takes the first two looks (or the empty list its one), the rows the pairs behind them.
    const large = !docs.length || verdictOf(docs[0]!) === 'ok';
    figures = paintBeachPictures($('replays-list'), large ? looks.slice(0, 2) : []);
    const pairs = docs.map((_, i) => looks.slice(2 * i, 2 * i + 2));
    stopRows = lazyRowLooks($('replays-list'), large ? pairs.slice(1) : pairs);
    shown.forEach((id, i) => setupConfirm(delId(i), 'screens.replays.deleteGo', () => {
      // The row is itself again while the server answers: never a lone Delete without its Cancel.
      if (acting === i) hideActions(true);
      const finish = (removed: boolean): void => { if (!removed) toast(t('screens.replays.deleteFailed')); render(); };
      const result = ctx.replays.remove(id);
      if (typeof result === 'boolean') finish(result);
      else void result.then(finish, () => finish(false));
    }, { onCancel: () => { if (acting === i) hideActions(true); else $(delId(i)).focus(); }, onToggle: asking => { if (asking) $(`${delId(i)}-cancel`).focus(); } }));
    if (held === null || el.hidden) return;
    const i = shown.indexOf(held);
    const dots = i < 0 || verdictOf(docs[i]!) !== 'ok' ? null : $(`rp-more-${i}`);
    (dots ?? $('replays-list').querySelector<HTMLElement>('button:not([hidden])') ?? $('m-replays-back')).focus({ preventScroll: true });
  }
  function open(on?: WatchTab): void {
    stopChoosing();
    live?.reorder();
    ctx.router.show(REPLAYS_DEF.id);
    hideActions();
    // A question on an old replay that was left open does not meet the player again.
    shown.forEach((_, i) => resetConfirmIdle(delId(i)));
    asked = null; copyStatus = null;
    offStack();
    const from = on === undefined || on === openedFrom?.tab ? openedFrom : null;
    openedFrom = null;
    tab = from?.tab ?? on ?? watchTab(ctx.live?.list);
    if (!from && !on && ctx.live?.list.state === 'loading') {
      tab = 'live';
      choosing = setTimeout(() => { choosing = null; tab = watchTab(ctx.live?.list); renderLive(); }, CHOOSE_MS);
    }
    render();
    setCardTitle(t('menu.main.watch'));
    if (from) ([...$(from.tab === 'live' ? 'wl-live' : 'rp-own').querySelectorAll<HTMLElement>('[data-live-open],[data-replay-open]')].find(b => !b.hidden && (b.dataset.liveOpen ?? b.dataset.replayOpen) === from.id) ?? $('m-replays-back')).focus();
    void ctx.replays.refresh?.().then(() => render());
  }
  $('replays-list').addEventListener('click', e => {
    if (closestTarget(e, '#rp-play')?.id === 'rp-play') { ctx.home.to('m-sub'); return; }
    const more = closestTarget(e, '[data-replay-more]')?.dataset.replayMore;
    if (more !== undefined) return showMenu(Number(more));
    const id = closestTarget(e, '[data-replay-open]')?.dataset.replayOpen;
    // The whole picture plays, as do the figures and names of a row: it presses the card's own button, which keeps one stop for the keyboard and the pad.
    if (id === undefined) {
      const card = closestTarget(e, '.rp-pic,.rp-two,.rp-row .rp-info')?.closest<HTMLElement>('.rp-card');
      // While Delete asks, the picture is quiet: a stray tap must not leave the question.
      if (!card?.querySelector('.replay-delete[hidden]')) card?.querySelector<HTMLElement>('[data-replay-open]')?.click();
      return;
    }
    const doc = ctx.replays.list().find(doc => doc.id === id);
    if (doc && verdictOf(doc) === 'ok') { openedFrom = { tab: 'replays', id: doc.id }; ctx.replays.open?.(doc); }
  });
  $('rp-share-cancel').addEventListener('click', closeShare);
  $('rp-share-done').addEventListener('click', closeShare);
  $('rp-share-go').addEventListener('click', () => { void publish(); });
  $('rp-share-copy').addEventListener('click', () => { void copyLink(); });
  $('m-replays-back').addEventListener('click', () => ctx.home.to('m-step1'));
  render();
  return { el, def: REPLAYS_DEF, render, open, renderLive, forget: () => { openedFrom = null; stopChoosing(); } };
}
