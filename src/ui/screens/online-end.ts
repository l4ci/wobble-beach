import { ONLINE_END_DEF } from './defs';
import { sameEventPlaylist, weeklyEventAt, type FriendRelation, type FriendsReply, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import { eventRuleInputs } from '../../config/weekly-event';
import type { OnlineView } from '../../config/online-view';
import { courtSide } from '../../config/team';
import { countedOnlineResult, type OnlineCountedResult } from '../../config/online-result';
import type { ScreenRouter } from '../router';
import type { ScreenRegistry, SessionQuery, SessionView, UiActions } from '../context';
import { getLang, t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { onlineErrorText, ruleLabels } from './online-status';
import { createScoreFloor, setScoreHtml, statsHtml, winnerSide } from './game-over';
import type { ScreenHandle } from './types';
import { insertBefore } from './types';
import { createResultFigures } from '../components/result-figures';
import { createAwardPresenter } from '../components/award-presenter';
import { modeName } from '../components/profile-rank';
import { ratingRowModel, renderRatingChange } from '../components/rating-change';
import { rankedStart, type OnlineCardAccount } from '../components/online-card';
import { boardHtml, setBoardTitle } from '../components/board';
import { createBoardFocus } from '../board-focus';
import { bindMatchFacts, resultBodyHtml } from '../components/result-board';
import { rulePills } from '../components/rule-pills';
import { friendRefusalText } from '../components/friend-action';
import type { CupUi } from '../contracts/online-tournament';
import type { PerfEntryUi } from '../contracts/perf';
import type { FriendActionResult, FriendsUi } from '../contracts/friends';

/** What the ribbon names (#1624): our win, our loss, or an end that counts for nobody. */
export type OnlineEndResult = 'win' | 'loss' | 'void';

export interface OnlineEndModel {
  /** Repeat the court's set score and stats only for a settled match played out on court. */ played: boolean;
  playlist?: WeeklyEventDescriptor; visible: boolean; note: string; rematchLabel: string; rematchDisabled: boolean;
  /** The result and its ribbon text ("Sieg!", "Niederlage", "Ungewertet"). */ result: OnlineEndResult; title: string;
  /** The side the counted result names, null when nothing counts; the figures on the board show it (#2809). */ winner: 0 | 1 | null;
  /** A weekly event: its name and full rules, read before the explicit rematch (rule pills); absent otherwise. */ event?: { name: string; rules: string[] };
  /** The room under the code is gone: the way on is a new one. */ newRoom: boolean;
  /** A match of a tournament between devices (#2892): the one button leads back to the bracket. */ toBracket?: boolean;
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
 * The end-of-match overlay of an online match: after our ask the button waits, after the other side left it is locked.
 * `rankedReady`: a new ranked search can start (`rankedStart` is `search`); after a ranked match it turns the locked Rematch into Nochmal Ranked.
 * `courtWinner`: the side with more sets once the simulation is `over`, null before; the shared result classifies whether it counts.
 */
export function endModel(mode: string, v: OnlineView, now?: number, rankedReady = false, courtWinner: 0 | 1 | null = null): OnlineEndModel {
  const model = ordinaryEndModel(mode, v, rankedReady, countedOnlineResult(v, courtWinner));
  if (!v.playlist) return model;
  const expired = now !== undefined && now >= v.playlist.endsAt;
  const playlist = expired ? weeklyEventAt(now) : v.playlist;
  model.playlist = playlist;
  model.event = { name: t(playlist.nameKey), rules: ruleLabels(eventRuleInputs(playlist, 'online')) };
  if (expired && !v.conn.rematch.mine) model.rematchLabel = t('event.playNew');
  return model;
}

/** The score line of a departure: sets won and the current points. */
function departureScore(d: NonNullable<OnlineView['departureEnd']>): string {
  return t('online.end.departure.score', { sets: `${d.sets[0]}:${d.sets[1]}`, score: `${d.score[0]}:${d.score[1]}` });
}

/** The note of a left or dropped opponent or seat: the counted win or loss with its score line; empty when nothing counted. */
function departureNote(v: OnlineView): string {
  const d = v.departureEnd;
  return d ? `${t(d.winner === v.side ? 'online.end.departure.win' : 'online.end.departure.lose')} ${departureScore(d)}` : '';
}

/**
 * The note of a give-up (#2412), from either side. The leaver reads the loss with the score line when a point or set was played,
 * else that nothing is paid (a ranked 0:0 give-up still loses on the server, but pays nothing). The staying player reads the win
 * with the score line when the departure counted, else that nothing counts.
 */
function giveUpNote(v: OnlineView): string {
  const own = v.endReason === 'gaveUp';
  if (!own && v.endReason !== 'peerGaveUp') return '';
  const d = v.departureEnd;
  const counted = !!d && (!own || [...d.sets, ...d.score].some(n => n > 0));
  if (!d || !counted) return t(own ? 'online.end.gaveUp.none' : 'online.end.peerGaveUp.none');
  return `${t(own ? 'online.end.gaveUp.lose' : 'online.end.peerGaveUp.win')} ${departureScore(d)}`;
}

function ordinaryEndModel(mode: string, v: OnlineView, rankedReady: boolean, counted: OnlineCountedResult): OnlineEndModel {
  const result: OnlineEndResult = counted.winner === null ? 'void' : counted.winner === courtSide(v) ? 'win' : 'loss';
  const title = t(`online.end.title.${result}`), winner = counted.winner, played = counted.kind === 'court';
  const { rematch, error } = v.conn;
  const visible = mode === 'online' && v.phase === 'ended';
  const note = (v.rules.team && v.message) || giveUpNote(v) || departureNote(v) || (v.afkEnd ? afkNote(v) : v.message || (error ? onlineErrorText(error) : ''));
  // A ranked match is one pairing: no rematch (and no new room either, that would leave the queue behind); the way out stays.
  // Where a ranked search can start, the locked Rematch becomes Nochmal Ranked: a new search on the server, never the same opponent.
  // The no-rematch note only explains a locked Rematch, so it goes with the button (maintainer, #1425).
  if (v.conn.policy.bracket) return { result, title, winner, played, visible, note, rematchLabel: t('cup.toBracket'), rematchDisabled: false, newRoom: false, rankedAgain: false, toBracket: true };
  if (!v.conn.policy.rematch) {
    if (rankedReady) return { result, title, winner, played, visible, note, rematchLabel: v.conn.rankedMode ? t('online.end.againIn', { mode: modeName(v.conn.rankedMode) }) : t('online.end.rankedAgain'), rematchDisabled: false, newRoom: false, rankedAgain: true };
    return { result, title, winner, played, visible, note: [note, t('online.end.rankedNote')].filter(Boolean).join(' · '), rematchLabel: t('online.end.rematch'), rematchDisabled: true, newRoom: false, rankedAgain: false };
  }
  if (!v.connectionAlive || error) return { result, title, winner, played, visible, note, rematchLabel: t('online.end.rematch'), rematchDisabled: true, newRoom: true, rankedAgain: false };
  if (rematch.mine) return { result, title, winner, played, visible, note, rematchLabel: t('online.end.waiting'), rematchDisabled: true, newRoom: false, rankedAgain: false };
  return { result, title, winner, played, visible, note, rematchLabel: t('online.end.rematch'), rematchDisabled: false, newRoom: false, rankedAgain: false };
}

/** How the player stands to `publicId` by the friends list (#2326); `none` while the list is not read. */
export function friendRelationIn(reply: FriendsReply | null, publicId: string): FriendRelation {
  if (!reply) return 'none';
  const has = (rows: readonly { publicId: string }[]): boolean => rows.some(p => p.publicId === publicId);
  if (has(reply.friends)) return 'friend';
  if (has(reply.outgoing.map(r => r.player))) return 'outgoing';
  return has(reply.incoming.map(r => r.player)) ? 'incoming' : 'none';
}

/** Add friend on the end board (#2326): hidden, or the button's label and state and the line beside it. */
export type OnlineEndFriend = { shown: false } | { shown: true; label: string; disabled: boolean; note: string };

/**
 * Add friend for an account opponent (#2326): only for a signed-in player and an opponent whose public id the server confirmed for
 * this match. `outcome`: null before the press, `busy` while the request is out, then the answer. A refusal names its reason; only a
 * failed connection lets the player press again. `relation` comes from the friends list: a friend gets no button, a request already
 * out shows Request sent; the answer to a press on this board wins over it.
 */
export function onlineEndFriend(signedIn: boolean, publicId: string | null, outcome: FriendActionResult | 'busy' | null, relation: FriendRelation = 'none'): OnlineEndFriend {
  if (!signedIn || publicId === null) return { shown: false };
  const add = t('screens.friends.add');
  if (outcome === null && relation === 'friend') return { shown: false };
  if (outcome === null && relation === 'outgoing') return { shown: true, label: t('screens.friends.sent'), disabled: true, note: '' };
  if (outcome === null || outcome === 'busy') return { shown: true, label: add, disabled: outcome === 'busy', note: '' };
  if (outcome.ok) return { shown: true, label: t(outcome.result === 'accepted' ? 'screens.friends.mark' : 'screens.friends.sent'), disabled: true, note: '' };
  if (outcome.error === 'stale') return onlineEndFriend(signedIn, publicId, null, relation);
  return { shown: true, label: add, disabled: outcome.error !== 'offline', note: friendRefusalText(outcome.error) };
}

// The online end board (#1204 T11, mockup section I): on the game overlay host like the result board, no X (no neutral "go
// back"). The ribbon names the result; the body is the one of components/result-board.ts (#3259), with today's note line, an
// event's rules and the rating row before the reward card; the footer the main button and Leave as an icon. The DOM keeps today's order (Rematch or New
// room first, the first Tab stop); CSS places Leave on the left (`.left`, as on the result board).
const HTML = boardHtml({
  id: 'online-end', titleKey: 'online.end.title.void',
  body: resultBodyHtml({
    before: '<p class="oe-mode" id="oe-mode" hidden></p>',
    notes: `<p class="onote" id="oe-note" hidden></p>
      <div class="oe-event" hidden><p class="oe-event-name"></p><div class="rule-pills"></div></div>
      <div class="rating" id="oe-rating" hidden></div>`,
    after: `<p class="oe-friend" id="oe-friend-row" hidden><button type="button" class="btn" id="oe-friend"></button><span class="oe-friend-note" id="oe-friend-note" role="status"></span></p>
      <div id="oe-perf" hidden></div>`,
  }),
  foot: `<button type="button" class="btn primary" id="oe-rematch"></button>
      <button type="button" class="btn primary" id="oe-newroom" data-i18n="online.end.newRoom" hidden></button>
      <div class="left"><button type="button" class="btn" id="oe-leave" data-foot-icon="exit" data-i18n="online.end.leave" data-i18n-title="online.end.leave"></button></div>`,
});

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface OnlineEndPorts {
  router: Pick<ScreenRouter, 'show'>;
  actions: Pick<UiActions, 'exitToMenu' | 'online'>;
  query: Pick<SessionQuery, 'features' | 'online' | 'phase' | 'matchScore' | 'matchOverview'>;
  screens: Pick<ScreenRegistry, 'onlineStatus'>;
  session: Pick<SessionView, 'mode' | 'lastAwards'>;
  /** The tournament between devices (#2892) this match may belong to. */
  cup?: Pick<CupUi, 'back'>;
  perf?: PerfEntryUi;
  /** Whether a new ranked search can start (Nochmal Ranked); absent without the account service. */
  cloud?: {
    account: OnlineCardAccount;
    /** A ranked result changes the rating: the Play menu reads the player's place again on the next visit (#2588). */
    leaderboard?: { rankedEnded(): void };
  /** Add friend (#2326): the opponent's public id the server confirmed for this match (null: none), and the request. */
    friendOffer: { publicId(): string | null; send(publicId: string): Promise<FriendActionResult> };
  /** The friends list (#2326): an opponent already a friend gets no Add friend, a request already out shows Request sent. */
    friends: Pick<FriendsUi, 'view'>;
  } | null;
}

/** Overlay over the canvas like game over (no router screen: the input keeps running); asks for a rematch, searches ranked again or leaves. */
export function mountOnlineEnd(ctx: OnlineEndPorts): ScreenHandle {
  const el = insertBefore('help', 'online-end', HTML);
  applyI18n(el);
  const presentAwards = createAwardPresenter(el);
  const rematch = el.querySelector<HTMLButtonElement>('#oe-rematch')!, note = el.querySelector<HTMLElement>('#oe-note')!;
  const leave = el.querySelector<HTMLButtonElement>('#oe-leave')!;
  const rating = el.querySelector<HTMLElement>('#oe-rating')!;
  const rankedMode = el.querySelector<HTMLElement>('#oe-mode')!;
  const newRoom = el.querySelector<HTMLButtonElement>('#oe-newroom')!;
  const score = el.querySelector<HTMLElement>('.go-score')!, showFacts = bindMatchFacts(el);
  const drawFigures = createResultFigures(el), scoreFloor = createScoreFloor(), noticeRow = el.querySelector<HTMLElement>('.go-notice');
  const event = el.querySelector<HTMLElement>('.oe-event')!, eventName = el.querySelector<HTMLElement>('.oe-event-name')!;
  const eventRules = el.querySelector<HTMLElement>('.rule-pills')!;
  const friendRow = el.querySelector<HTMLElement>('#oe-friend-row')!, friendButton = el.querySelector<HTMLButtonElement>('#oe-friend')!;
  const friendNote = el.querySelector<HTMLElement>('#oe-friend-note')!;
  /** The opponent the Add friend state belongs to; a new opponent starts over. */
  let friendFor: string | null = null, friendOutcome: FriendActionResult | 'busy' | null = null, shownFriend = '';
  const perf = el.querySelector<HTMLElement>('#oe-perf')!;
  let shownTitle = '', shownScore: string | null = null, shownEvent = '';   // null: the first render always hides what was not played
  /** The rating of this end board already told the leaderboard service (#2588); closing the board starts the next match over. */
  let rankedMarked = false;
  let shownPlaylist: WeeklyEventDescriptor | null = null;
  let activationPlaylist: WeeklyEventDescriptor | null | undefined;
  for (const button of [rematch, newRoom]) {
    button.addEventListener('pointerdown', () => { activationPlaylist = shownPlaylist; });
    button.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') activationPlaylist = shownPlaylist; });
  }
  /** The side that won on the court: only a match the simulation played out (`over`) has one. */
  const courtWinner = (): 0 | 1 | null => ctx.query.phase === 'over' ? winnerSide(ctx.query.matchScore) : null;
  const model = () => endModel(ctx.session.mode, ctx.query.online, ctx.actions.online.eventNow?.(), rankedStart(ctx.query.online.reach, ctx.cloud?.account) === 'search', courtWinner());
  function confirmed(m: OnlineEndModel): boolean {
    const consent = activationPlaylist === undefined ? shownPlaylist : activationPlaylist;
    activationPlaylist = undefined;
    return m.playlist ? consent !== null && sameEventPlaylist(m.playlist, consent) : consent === null;
  }
  // The footer first (Rematch or New room, then Leave), then the body: Add friend (#2326) and the match facts.
  const focus = createBoardFocus(el, '.board-foot button', '.board-body button');
  function render(): void {
    const m = model();
    if (!m.visible) { scoreFloor(null); rankedMarked = false; }
    if (!focus.show(m.visible)) return;
    shownPlaylist = m.playlist ?? null;
    if (m.title !== shownTitle) { shownTitle = m.title; setBoardTitle(el, m.title); }
    // The board covers the painted score and stats lines of the court, so a match played out repeats them (as the result board).
    const online = ctx.query.online;
    const played = m.played;
    const scoreKey = played ? JSON.stringify([ctx.query.matchOverview.maxSets, ctx.query.matchScore.sets, ctx.query.matchScore.setScores, ctx.query.matchScore.stats, getLang()]) : '';
    if (scoreKey !== shownScore) {
      shownScore = scoreKey;
      score.innerHTML = played ? setScoreHtml(ctx.query.matchScore, ctx.query.matchOverview.maxSets) : ''; score.hidden = !played;
      showFacts(played ? statsHtml(ctx.query.matchScore) : '');
    }
    const eventKey = m.event ? JSON.stringify(m.event) : '';
    if (eventKey !== shownEvent) {
      shownEvent = eventKey;
      event.hidden = !m.event;
      eventName.textContent = m.event?.name ?? '';
      eventRules.innerHTML = m.event ? rulePills(m.event.rules.map(label => ({ label }))) : '';
    }
    presentAwards(ctx.session.lastAwards, ctx.query.features.progression);
    renderRatingChange(rating, ratingRowModel(online.conn.policy.rated, online.rating, online.conn.rankedMode));
    el.classList?.toggle('rated', !rating.hidden);   // the sideways and short layouts of a rated end (screens/pause.css)
    // The mode of a ranked match over its score (#2926); a server with one ranked mode names none.
    const modeText = online.conn.rankedMode ? `${t('menu.online.ranked')} ${modeName(online.conn.rankedMode)}` : '';
    if (rankedMode.textContent !== modeText) { rankedMode.textContent = modeText; rankedMode.hidden = !modeText; }
    // Once per ranked match: the rating step arrived, so the place on the Ranked tile is out of date (#2588 AC-9).
    const ratingIn = online.conn.policy.rated && (online.rating?.kind === 'rated' || online.rating?.kind === 'unknown');
    if (ratingIn && !rankedMarked) ctx.cloud?.leaderboard?.rankedEnded();
    rankedMarked = ratingIn;
    renderFriend();
    ctx.perf?.entry(perf);
    if (note.textContent !== m.note) { note.textContent = m.note; note.hidden = !m.note; }
    if (rematch.textContent !== m.rematchLabel) rematch.textContent = m.rematchLabel;
    if (rematch.disabled !== m.rematchDisabled) rematch.disabled = m.rematchDisabled;
    rematch.hidden = m.newRoom;
    if (leave.hidden !== !!m.toBracket) leave.hidden = !!m.toBracket;
    if (newRoom.hidden === m.newRoom) newRoom.hidden = !m.newRoom;
    const roomLabel = t(m.playlist && ctx.query.online.playlist && m.playlist.weekId !== ctx.query.online.playlist.weekId ? 'event.playNew' : 'online.end.newRoom');
    if (newRoom.textContent !== roomLabel) newRoom.textContent = roomLabel;
    drawFigures(ctx.query.matchOverview, m.winner, ctx.query.features.skins, 'online');
    scoreFloor(played ? score : null, noticeRow);
    focus.settle();
  }
  /** Add friend (#2326): written only when it changes (the board renders every frame). */
  function renderFriend(): void {
    const id = ctx.cloud?.friendOffer.publicId() ?? null;
    if (id !== friendFor) { friendFor = id; friendOutcome = null; }
    const f = onlineEndFriend(!!ctx.cloud?.account.view.session, id, friendOutcome, id === null ? 'none' : friendRelationIn(ctx.cloud?.friends.view().reply ?? null, id));
    const key = JSON.stringify(f);
    if (key === shownFriend) return;
    shownFriend = key;
    friendRow.hidden = !f.shown;
    if (!f.shown) return;
    friendButton.textContent = f.label; friendButton.disabled = f.disabled;
    friendNote.textContent = f.note;
  }
  friendButton.addEventListener('click', () => {
    const id = friendFor, offer = ctx.cloud?.friendOffer;
    if (id === null || !offer || friendOutcome === 'busy') return;
    friendOutcome = 'busy'; render();
    void offer.send(id).then(result => { if (friendFor === id) { friendOutcome = result; render(); } });
  });
  const showStatus = (): void => ctx.screens.onlineStatus.open('again');
  rematch.addEventListener('click', () => {
    const m = model();
    if (!confirmed(m)) { render(); return; }
    if (m.toBracket) { ctx.cup?.back(); return; }
    if (m.rankedAgain) { searchRankedAgain(); return; }
    if (!m.rematchDisabled) { if (m.playlist) ctx.actions.online.rematch(m.playlist); else ctx.actions.online.rematch(); }
  });
  /** Nochmal Ranked: leaves this pairing and starts a new ranked search with the same action as the Online card's Ranked. */
  function searchRankedAgain(): void {
    const mode = ctx.query.online.conn.rankedMode ?? undefined;   // the same mode again (#2926), read before `leave` forgets it
    ctx.actions.online.leave(); ctx.actions.exitToMenu();
    ctx.actions.online.ranked(mode);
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
  leave.addEventListener('click', () => { ctx.actions.online.leave(); ctx.actions.exitToMenu(); });
  return {
    el, def: ONLINE_END_DEF,
    /** Per frame: visibility from mode and match phase; the text nodes only change when the text does. */
    render,
  };
}
