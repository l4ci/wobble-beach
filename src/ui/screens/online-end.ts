import { sameEventPlaylist, weeklyEventAt, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import { eventRuleInputs } from '../../config/weekly-event';
import type { OnlineView } from '../../config/online-view';
import type { ScreenRouter } from '../router';
import type { ScreenRegistry, SessionQuery, SessionView, UiActions } from '../context';
import { getLang, t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { onlineErrorText, ruleLabels } from './online-status';
import { setScoreHtml, statsHtml, winnerSide } from './game-over';
import type { ScreenHandle } from './types';
import { insertBefore } from './types';
import { createAwardPresenter } from '../components/award-presenter';
import { ratingRowModel, renderRatingChange } from '../components/rating-change';
import { rankedStart, type OnlineCardAccount } from '../components/online-card';
import { boardHtml, setBoardTitle } from '../components/board';
import { rulePills } from '../components/rule-pills';

/** What the ribbon names (#1624): our win, our loss, or an end that counts for nobody. */
export type OnlineEndResult = 'win' | 'loss' | 'void';

export interface OnlineEndModel {
  playlist?: WeeklyEventDescriptor; visible: boolean; note: string; rematchLabel: string; rematchDisabled: boolean;
  /** The result and its ribbon text ("Sieg!", "Niederlage", "Ungewertet"). */ result: OnlineEndResult; title: string;
  /** A weekly event: its name and full rules, read before the explicit rematch (rule pills); absent otherwise. */ event?: { name: string; rules: string[] };
  /** The room under the code is gone: the way on is a new one. */ newRoom: boolean;
  /** After a ranked match the rematch button reads Nochmal Ranked and starts a new ranked search (#1425). */ rankedAgain: boolean;
}

/** The agreed AFK end: who was away, who won with which score, or why nothing counts. */
function afkNote(v: OnlineView): string {
  const e = v.afkEnd!;
  if (e.kind === 'unscored') return t(e.reason === 'untouched' ? 'online.end.afk.untouched' : 'online.end.afk.tie');
  const head = e.winner === v.side ? t('online.end.afk.win') : t('online.end.afk.lose', { name: v.cosmetics[e.winner].name });
  return `${head} ${t('online.end.afk.score', { sets: `${e.sets[0]}:${e.sets[1]}`, score: `${e.score[0]}:${e.score[1]}` })}`;
}

/**
 * The court winner counts only for a session that ended `over`: the deciding checkpoint was verified and the result recorded. The
 * simulation reaches `over` earlier; a desync, a lost link or an abandon in that window drops the result (#1652 review).
 */
export const settledCourtWinner = (v: OnlineView, courtWinner: 0 | 1 | null): 0 | 1 | null => v.endReason === 'over' ? courtWinner : null;

/**
 * Who won, from the end's own record: a departure, an agreed AFK end or a pause forfeit name their winner; a match played out and
 * settled on the court (`settledCourtWinner`) has one too. Anything else (a lost link, a desync, a scoreless abort, an unscored
 * AFK end) counts for nobody.
 */
export function endResult(v: OnlineView, courtWinner: 0 | 1 | null): OnlineEndResult {
  const winner = v.departureEnd ? v.departureEnd.winner
    : v.afkEnd ? (v.afkEnd.kind === 'scored' ? v.afkEnd.winner : null)
    : v.forfeitWinner ?? settledCourtWinner(v, courtWinner);
  return winner === null ? 'void' : winner === v.side ? 'win' : 'loss';
}

/**
 * The end-of-match overlay of an online match: after our ask the button waits, after the other side left it is locked.
 * `rankedReady`: a new ranked search can start (`rankedStart` is `search`); after a ranked match it turns the locked Rematch into Nochmal Ranked.
 * `courtWinner`: the side with more sets once the simulation is `over`, null before; it counts only for a settled end (`endResult`).
 */
export function endModel(mode: string, v: OnlineView, now?: number, rankedReady = false, courtWinner: 0 | 1 | null = null): OnlineEndModel {
  const model = ordinaryEndModel(mode, v, rankedReady, endResult(v, courtWinner));
  if (!v.playlist) return model;
  const expired = now !== undefined && now >= v.playlist.endsAt;
  const playlist = expired ? weeklyEventAt(now) : v.playlist;
  model.playlist = playlist;
  model.event = { name: t(playlist.nameKey), rules: ruleLabels(eventRuleInputs(playlist, 'online')) };
  if (expired && !v.conn.rematch.mine) model.rematchLabel = t('event.playNew');
  return model;
}

function ordinaryEndModel(mode: string, v: OnlineView, rankedReady: boolean, result: OnlineEndResult): OnlineEndModel {
  const title = t(`online.end.title.${result}`);
  const { rematch, error } = v.conn;
  const visible = mode === 'online' && v.phase === 'ended';
  const departure = v.departureEnd;
  const departureNote = departure ? `${t(departure.winner === v.side ? 'online.end.departure.win' : 'online.end.departure.lose')} ${t('online.end.departure.score', { sets: `${departure.sets[0]}:${departure.sets[1]}`, score: `${departure.score[0]}:${departure.score[1]}` })}` : '';
  const note = departureNote || (v.afkEnd ? afkNote(v) : v.message || (error ? onlineErrorText(error) : ''));
  // A ranked match is one pairing: no rematch (and no new room either, that would leave the queue behind); the way out stays.
  // Where a ranked search can start, the locked Rematch becomes Nochmal Ranked: a new search on the server, never the same opponent.
  // The no-rematch note only explains a locked Rematch, so it goes with the button (maintainer, #1425).
  if (!v.conn.policy.rematch) {
    if (rankedReady) return { result, title, visible, note, rematchLabel: t('online.end.rankedAgain'), rematchDisabled: false, newRoom: false, rankedAgain: true };
    return { result, title, visible, note: [note, t('online.end.rankedNote')].filter(Boolean).join(' · '), rematchLabel: t('online.end.rematch'), rematchDisabled: true, newRoom: false, rankedAgain: false };
  }
  if (!v.connectionAlive || error) return { result, title, visible, note, rematchLabel: t('online.end.rematch'), rematchDisabled: true, newRoom: true, rankedAgain: false };
  if (rematch.mine) return { result, title, visible, note, rematchLabel: t('online.end.waiting'), rematchDisabled: true, newRoom: false, rankedAgain: false };
  return { result, title, visible, note, rematchLabel: t('online.end.rematch'), rematchDisabled: false, newRoom: false, rankedAgain: false };
}

// The online end board (#1204 T11, mockup section I): on the game overlay host like the result board, no X (no neutral "go
// back"). The ribbon names the result; the body holds the set score of a match played out, today's note line, an event's
// rules, the rating row and the reward card; the footer the labelled buttons. The DOM keeps today's order (Rematch or New
// room first, the first Tab stop); CSS places Leave on the left (`.left`, as on the result board).
const HTML = boardHtml({
  id: 'online-end', titleKey: 'online.end.title.void',
  body: `<div class="go-score" hidden></div>
      <p class="go-stats" hidden></p>
      <p class="onote" id="oe-note" hidden></p>
      <div class="oe-event" hidden><p class="oe-event-name"></p><div class="rule-pills"></div></div>
      <div class="rating" id="oe-rating" hidden></div>
      <div class="awards"></div>`,
  foot: `<button type="button" class="btn primary" id="oe-rematch"></button>
      <button type="button" class="btn primary" id="oe-newroom" data-i18n="online.end.newRoom" hidden></button>
      <div class="left"><button type="button" class="btn" id="oe-leave" data-i18n="online.end.leave"></button></div>`,
});

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface OnlineEndPorts {
  router: Pick<ScreenRouter, 'show'>;
  actions: Pick<UiActions, 'exitToMenu' | 'online'>;
  query: Pick<SessionQuery, 'features' | 'online' | 'phase' | 'matchScore'>;
  screens: Pick<ScreenRegistry, 'onlineStatus'>;
  session: Pick<SessionView, 'mode' | 'lastAwards'>;
  /** Whether a new ranked search can start (Nochmal Ranked); absent without the account service. */
  account?: OnlineCardAccount;
}

/** Overlay over the canvas like game over (no router screen: the input keeps running); asks for a rematch, searches ranked again or leaves. */
export function mountOnlineEnd(ctx: OnlineEndPorts): ScreenHandle {
  const el = insertBefore('help', 'online-end', HTML);
  applyI18n(el);
  const presentAwards = createAwardPresenter(el);
  const rematch = el.querySelector<HTMLButtonElement>('#oe-rematch')!, note = el.querySelector<HTMLElement>('#oe-note')!;
  const rating = el.querySelector<HTMLElement>('#oe-rating')!;
  const newRoom = el.querySelector<HTMLButtonElement>('#oe-newroom')!;
  const score = el.querySelector<HTMLElement>('.go-score')!, stats = el.querySelector<HTMLElement>('.go-stats')!;
  const event = el.querySelector<HTMLElement>('.oe-event')!, eventName = el.querySelector<HTMLElement>('.oe-event-name')!;
  const eventRules = el.querySelector<HTMLElement>('.rule-pills')!;
  let shownTitle = '', shownScore = '', shownEvent = '';
  let shownPlaylist: WeeklyEventDescriptor | null = null;
  let activationPlaylist: WeeklyEventDescriptor | null | undefined;
  for (const button of [rematch, newRoom]) {
    button.addEventListener('pointerdown', () => { activationPlaylist = shownPlaylist; });
    button.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') activationPlaylist = shownPlaylist; });
  }
  /** The side that won on the court: only a match the simulation played out (`over`) has one. */
  const courtWinner = (): 0 | 1 | null => ctx.query.phase === 'over' ? winnerSide(ctx.query.matchScore) : null;
  const model = () => endModel(ctx.session.mode, ctx.query.online, ctx.actions.online.eventNow?.(), rankedStart(ctx.query.online.reach, ctx.account) === 'search', courtWinner());
  function confirmed(m: OnlineEndModel): boolean {
    const consent = activationPlaylist === undefined ? shownPlaylist : activationPlaylist;
    activationPlaylist = undefined;
    return m.playlist ? consent !== null && sameEventPlaylist(m.playlist, consent) : consent === null;
  }
  /** The focus before the board opened, to go back to when it closes (#1661). */
  let opener: HTMLElement | null = null;
  /** Pointer and touch input never get automatic focus (the `keyboard-nav.ts` rule); a key press since the last pointer press does. */
  let keyboardInput = false;
  document.addEventListener('pointerdown', () => { keyboardInput = false; }, true);
  document.addEventListener('keydown', () => { keyboardInput = true; }, true);
  const usable = (b: HTMLButtonElement): boolean => !b.disabled && !b.closest('[hidden], [inert]') && b.getClientRects().length > 0;
  /** The actions a keyboard reaches, in DOM order: Rematch or New room first, Leave last. */
  const actions = (): HTMLButtonElement[] => [...el.querySelectorAll<HTMLButtonElement>('button')].filter(usable);
  /** The Tab ring: the board's actions, then the shared toolbar (`keyboard-nav.ts` counts it in every view). */
  const ring = (): HTMLButtonElement[] => [...actions(), ...[...document.querySelectorAll<HTMLButtonElement>('#app-controls button')].filter(usable)];
  /** A menu layer (settings over the ended match, the pause card) or another modal dialog above the board owns the keyboard. */
  const coveredByLayer = (): boolean => !!document.querySelector('#menu:not(.hidden), [role="dialog"][aria-modal="true"]:not([hidden])');
  const focusIn = (target: HTMLElement | undefined): void => target?.focus({ preventScroll: true });
  // Modal for the keyboard (#1661): Tab and Shift+Tab cycle through the board and the toolbar, and a Tab from the body (after a tap on
  // the court) comes back in. Focus anywhere else, or a layer above the board, keeps the browser's own Tab.
  document.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || el.hidden || coveredByLayer()) return;
    const list = ring(); if (!list.length) return;
    const active = document.activeElement, at = list.indexOf(active as HTMLButtonElement);
    if (at < 0 && active && active !== document.body && active !== document.documentElement) return;
    e.preventDefault();
    focusIn(at < 0 ? list[e.shiftKey ? list.length - 1 : 0] : list[(at + (e.shiftKey ? -1 : 1) + list.length) % list.length]);
  });
  function render(): void {
    const m = model();
    const focused = document.activeElement as HTMLElement | null;
    const opening = el.hidden && m.visible, holding = !el.hidden && !!focused && el.contains(focused);
    if (!m.visible) { if (!el.hidden) close(holding); return; }
    if (opening) { opener = focused && focused !== document.body ? focused : null; el.hidden = false; }
    shownPlaylist = m.playlist ?? null;
    if (m.title !== shownTitle) { shownTitle = m.title; setBoardTitle(el, m.title); }
    // The board covers the painted score and stats lines of the court, so a match played out repeats them (as the result board).
    const online = ctx.query.online;
    const played = settledCourtWinner(online, courtWinner()) !== null && !online.departureEnd && !online.afkEnd && online.forfeitWinner == null;
    const scoreKey = played ? JSON.stringify([ctx.query.matchScore.sets, ctx.query.matchScore.setScores, ctx.query.matchScore.stats, getLang()]) : '';
    if (scoreKey !== shownScore) {
      shownScore = scoreKey;
      score.innerHTML = played ? setScoreHtml(ctx.query.matchScore) : ''; score.hidden = !played;
      stats.innerHTML = played ? statsHtml(ctx.query.matchScore) : ''; stats.hidden = !played;
    }
    const eventKey = m.event ? JSON.stringify(m.event) : '';
    if (eventKey !== shownEvent) {
      shownEvent = eventKey;
      event.hidden = !m.event;
      eventName.textContent = m.event?.name ?? '';
      eventRules.innerHTML = m.event ? rulePills(m.event.rules.map(label => ({ label }))) : '';
    }
    presentAwards(ctx.session.lastAwards, ctx.query.features.progression);
    renderRatingChange(rating, ratingRowModel(online.conn.policy.rated, online.rating));
    if (note.textContent !== m.note) { note.textContent = m.note; note.hidden = !m.note; }
    if (rematch.textContent !== m.rematchLabel) rematch.textContent = m.rematchLabel;
    if (rematch.disabled !== m.rematchDisabled) rematch.disabled = m.rematchDisabled;
    rematch.hidden = m.newRoom;
    if (newRoom.hidden === m.newRoom) newRoom.hidden = !m.newRoom;
    const roomLabel = t(m.playlist && ctx.query.online.playlist && m.playlist.weekId !== ctx.query.online.playlist.weekId ? 'event.playNew' : 'online.end.newRoom');
    if (newRoom.textContent !== roomLabel) newRoom.textContent = roomLabel;
    // On open after keyboard input the first action takes the focus; a focused action that turned disabled or hidden (the rematch
    // asked) hands it on.
    const active = document.activeElement as HTMLButtonElement | null;
    if ((opening && keyboardInput) || (holding && (!active || !el.contains(active) || active.disabled || active.closest('[hidden]')))) focusIn(actions()[0]);
  }
  /** Hides the board; a focus still inside goes back to the opener, or leaves the board when the opener is gone or hidden. */
  function close(holding: boolean): void {
    el.hidden = true;
    const back = opener; opener = null;
    if (!holding) return;
    if (back?.isConnected && !back.closest('[hidden], [inert]') && back.getClientRects().length) back.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement | null)?.blur();
  }
  const showStatus = (): void => ctx.screens.onlineStatus.open('again');
  rematch.addEventListener('click', () => {
    const m = model();
    if (!confirmed(m)) { render(); return; }
    if (m.rankedAgain) { searchRankedAgain(); return; }
    if (!m.rematchDisabled) { if (m.playlist) ctx.actions.online.rematch(m.playlist); else ctx.actions.online.rematch(); }
  });
  /** Nochmal Ranked: leaves this pairing and starts a new ranked search with the same action as the Online card's Ranked. */
  function searchRankedAgain(): void {
    ctx.actions.online.leave(); ctx.actions.exitToMenu();
    ctx.actions.online.ranked();
    showStatus();
  }
  newRoom.addEventListener('click', () => {
    const m = model();
    if (!confirmed(m)) { render(); return; }
    const rules = m.playlist ? eventRuleInputs(m.playlist, 'online') : ctx.query.online.rules;
    ctx.actions.online.leave(); ctx.actions.exitToMenu();
    if (m.playlist) ctx.actions.online.host({ ...rules, custom: { ...rules.custom } }, m.playlist);
    else ctx.actions.online.host({ ...rules, custom: { ...rules.custom } });
    showStatus();
  });
  el.querySelector('#oe-leave')!.addEventListener('click', () => { ctx.actions.online.leave(); ctx.actions.exitToMenu(); });
  return {
    el, def: { id: 'online-end', group: 'overlay' },
    /** Per frame: visibility from mode and match phase; the text nodes only change when the text does. */
    render,
  };
}
