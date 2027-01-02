import { weekendBonusAt } from '@wobble/shared';
import type { AppState, TrialMatch } from '../game/state';
import type { TrialStart } from '../ui/contracts/playtest';
import type * as Game from '../game/session';
import type { SessionDeps } from '../game/session';
import type { GameMode } from '../config/rules';
import type { Profile, SkinRef } from '../config/types';
import type { Side } from '../sim/types';
import { careerComplete, climbCareer } from '../game/career';
import type { MovesRules } from '../config/moves';
import { isPlaytest, onlinePlaytest, playedMoves, renewPlaytest, selectTrial, trialMatch } from '../game/playtest';
import { teamMatch } from '../game/team-match';
import { runMatch, runOutcome, type RunOutcome, type RunRival } from '../game/run-match';
import type { LocalTickets, StartNow } from './local-tickets';
import { startGate } from './start-gate';
import { adoptOpenMatch, rebuildMatch, type RebuiltMatch } from '../game/open-match';
import type { OpenMatch } from '../storage/open-match';

/** The slice of url-navigation that session changes need. */
export interface NavigationSink { changed(replace?: boolean): void }

export type SessionOps = Pick<typeof Game, 'newGame' | 'pauseGame' | 'resumeGame' | 'startOrRestart' | 'startMatch' | 'toMainMenu' | 'showTournament' | 'giveUp' | 'giveUpLeaves'>;

/**
 * The one way the host changes the session (new game, pause, match start, tournament plan). Every change tells
 * URL navigation exactly once, so a caller cannot skip the URL sync by reaching for `game/session` directly.
 * A match start pushes a history entry; every other change replaces the current one. Leaving to the main menu
 * is not announced here: it goes through the router, whose `onShow` schedules the URL write.
 */
export function createSessionFacade(d: { app: AppState; deps(): SessionDeps; navigation(): NavigationSink; game: SessionOps;
  /** Main-branch behaviour (#577): draw the next Random pick before leaving a running match. */
  rerollAfterQuit(): void;
  /** After the main menu: show the menu blob in the colour of the next pick. */
  afterMainMenu(): void;
  /** A match of two against two was left (#3000). */
  afterTeam?(): void;
  /** A playtest match was left (#2982); `finished`: it was played to its end. */
  /** Asks for the active numbers of the moves when the last answer is old (#3065); settles soon and never rejects. */
  freshNumbers?(): Promise<void>;
  /** `moves`: the numbers of the finished match. */
  afterPlaytest?(finished: boolean, mode: 'bot' | 'online', moves: MovesRules): void;
  /** A trial match of the admin was left (#3065): it asks for no vote and leads back to the numbers. */
  afterTrial?(): void;
  /** A match of a Bonus Run was left (#2976): the run goes on with this outcome. */
  afterRun?(outcome: RunOutcome): void;
  /** A local match was given up and settled (#2410): the match end report of the funnel, the next Random picks, the pointer. */
  afterGiveUp?(mode: GameMode): void;
  /** Once per match that really started: `rematch` from `startOrRestart` after game over, else `new`. A resume or a refused start reports nothing. */
  matchStarted?(mode: GameMode, how: 'new' | 'rematch' | 'resume'): void;
  /** Admission for a fresh match (for example, an expired event needs new consent). Never gates a resume. */
  beforeNewMatch?(): boolean;
  /** Server tickets for local bot, 2p and tournament matches (#1346). Absent: every start is synchronous, as without an account. */
  tickets?: LocalTickets;
  /**
   * The profile on a side for a ticket request. In a tournament it is the one of the upcoming bracket match (`tour.cur` still
   * names the last match before the next one starts); absent: `deps().profileOf`.
   */
  seatProfile?(side: Side): Profile | null;
  /**
   * A fresh match in a ticket mode started without a ticket while the last attempt to get one failed for being offline, or while
   * the economy is live for a seated profile (`live`): the match pays nothing. `refusal` names a final server refusal, if any.
   */
  offlineStart?(refusal?: string): void;
  /** A signed-in bot start has no ticket: keep its current screen and name the refusal or remaining wait. */
  startRefused?(refusal: string, retryInMs?: number): void;
  /** The server refused the place of a run match (#3118): the run goes on from match `from`, or is over (null). */
  runRefused?(from: number | null): void;
  /** The next match of a Bonus Run needs a connection (#3118): nothing started, and the run waits at that match. */
  runWaits?(): void;
  /** The server's economy is live for a profile seated in the match that would start now (#1540). Absent: never. */
  live?(): boolean;
  /** A live start waits for its ticket (true) or stopped waiting (false); the host blocks input meanwhile (#1540). */
  startWait?(waiting: boolean): void;
  /** Opens the career screen (#1852). Absent: a complete career's "New round" replays its last opponent. */
  openCareer?(): void;
  /**
   * The game-view code (#2088). A start or a tournament waits for it behind the same layer as a ticket wait; once it is there
   * every start goes ahead at once. `failed`: the code did not arrive, `retry` repeats the start. Absent: never waits.
   */
  view?: { ready(): boolean; load(): Promise<unknown>; failed(retry: () => void, repeated: boolean): void };
  /**
   * Skin parts the match draws first (#2091, #2648): of the outfits a start right now would show, or of the `stored` ones of a
   * continued match. Null when they are loaded, else the load to wait for. A fresh start waits for it like for a ticket, then goes
   * ahead unless the session or a seat changed. Absent: never waits.
   */
  skinParts?(stored?: readonly SkinRef[]): Promise<void> | null;
  /** That load failed (offline, a removed chunk): say so; `retry` tries the same start again. Absent: the start ends silently. */
  partsFailed?(retry: () => void): void;
  /** The rival of a stored match of a Bonus Run (#2976), with the code of the run loaded; null when the run is not at that match. */
  runRival?(open: OpenMatch): Promise<RunRival | null>;
  /**
   * The open bot match of the shown profile (#2407). While one exists, a free bot, career or weekly event match cannot start
   * (`refused` says why); `continueOpenMatch` and `giveUpOpenMatch` rebuild it from its stored inputs.
   */
  openMatch?: {
    entry(): OpenMatch | null;
    /** The match for this tab to continue; null when another tab plays it: the notice of this tab then says the match cannot be continued. */
    claim(): OpenMatch | null;
    /** Wall clock in ms since the epoch. */
    now(): number;
    /** The match is over for good: forget it. */
    close(): void;
    /** The continued match plays without a ticket where one was wanted: it pays nothing. */
    markUnpaid(): void;
    /** A start was refused because a match is open. */
    refused(): void;
    /** The stored match does not rebuild in this build: it is gone and has no score to settle. */
    unusable(): void;
  };
}) {
  const { app, game } = d;
  let unpaidIdentity: number | null = null;
  const announce = (replace = true): void => d.navigation().changed(replace);
  /** `game/session` bumps `matchIdentity` for every new match; a resume, an input conflict or an online no-op leaves it. */
  const tracked = <T>(run: () => T, how: 'new' | 'rematch' = 'new'): T => {
    const before = app.session.matchIdentity;
    const result = run();
    if (app.session.matchIdentity !== before) d.matchStarted?.(app.session.mode, how);
    return result;
  };
  /** The profile id on a side for a ticket request: in a tournament the upcoming bracket match's (`seatProfile`). */
  const seat = (i: Side): string | null => (d.seatProfile ? d.seatProfile(i) : d.deps().profileOf(i))?.id ?? null;
  /** The start's deps with the ticket it plays on. A start that pays nothing (offline or live, without a ticket) says so (`offlineStart`). */
  const depsFor = (now: StartNow | null): SessionDeps => {
    const base = d.deps();
    if (now?.ticket) return { ...base, ticket: now.ticket };
    if (now?.unpaid) d.offlineStart?.(now.refusal);
    return base;
  };
  /** What a waiting start must find unchanged to go ahead: no other match opened and no other phase was entered meanwhile. */
  const sessionKey = (): string => { const s = app.session; return `${s.mode}|${s.match.phase}|${s.matchIdentity}|${s.attract}`; };
  /** The same for a wait for outfits: they belong to the seated profiles, so another profile on a side ends the wait (#2648). */
  const seatedKey = (): string => `${sessionKey()}|${seat(0)}|${seat(1)}`;
  /** The live start waiting for its ticket, or null. A second start during the wait starts nothing; any other change cancels it. */
  let waiting: object | null = null;
  let releaseWait: (() => void) | undefined;
  const endWait = (): void => { if (waiting === null) return; waiting = null; const release = releaseWait; releaseWait = undefined; release?.(); d.startWait?.(false); };
  /**
   * A signed-in match start in a ticket mode asks `LocalTickets.start` once: go ahead now (on a ticket, without one, or paying
   * nothing), or wait (#1540). While it waits the host blocks input; the start goes ahead only if the session did not move on.
   */
  /** Holds input while `until` settles, then runs `then` unless the wait was cancelled or the session moved on; a rejection starts nothing. */
  const hold = (until: Promise<unknown>, then: () => void, onFail: () => void = () => {}, cancel?: () => void, key = sessionKey): void => {
    const token = {}, before = key();
    waiting = token; releaseWait = cancel; d.startWait?.(true);
    const goes = (next: () => void) => (): void => { releaseWait = undefined; endWait(); next(); };
    // Current: not cancelled meanwhile and no other match or phase entered (`key`).
    startGate(() => waiting === token && key() === before)(until, {
      run: goes(then), failed: goes(onFail),
      superseded: () => { if (waiting === token) endWait(); },   // the session moved on (an online match opened): release, start nothing
    });
  };
  /**
   * Runs `run` once the skin parts the match draws first are loaded (#2091); at once when they are. After the wait it asks again:
   * an account refresh or Purist mode may have changed an outfit meanwhile. A failed load starts nothing and offers a retry of
   * this same start, which does nothing once the session or a seat has changed (no second career climb). `cancel`: see `hold`.
   */
  const withParts = (run: () => void, stored?: readonly SkinRef[], cancel?: () => void, trial?: { parts(): Promise<unknown> | null; failed(): void; key(): string }): void => {
    const key = trial?.key ?? seatedKey;
    if (waiting !== null) return;
    const parts = trial ? trial.parts() : d.skinParts?.(stored) ?? null;
    if (!parts) { run(); return; }
    hold(parts, () => withParts(run, stored, cancel, trial), () => {
      trial?.failed();
      const at = key();
      d.partsFailed?.(() => { if (key() === at) withParts(run, stored, cancel, trial); });
    }, cancel, key);
  };
  /**
   * Runs `run` once the game-view code is there (#2088); at once when it is. A failed load starts nothing and offers
   * `failed`'s retry of this same start (a second failure while online reloads the page). `dropped`: the wait ended without a start.
   */
  const withView = (run: () => void, tries = 0, dropped?: () => void): void => {
    if (waiting !== null) return;
    const view = d.view;
    if (!view || view.ready()) { run(); return; }
    hold(view.load(), run, () => {
      dropped?.();
      const key = sessionKey();
      view.failed(() => { if (sessionKey() === key) withView(run, tries + 1, dropped); }, tries > 0);
    }, dropped);
  };
  const start = (run: (deps: SessionDeps) => void): void => withView(() => withParts(() => {
    const tickets = d.tickets, answer = tickets ? tickets.start(app.session, seat, () => !!d.live?.()) : null;
    const proceed = (now: StartNow | null): void => {
      if (now?.blocked) {
        if (now.runFrom !== undefined) { d.runRefused?.(now.runFrom); return; }
        if (now.runWaits) { d.runWaits?.(); return; }
        const refusal = now.refusal ?? 'verifier-busy';
        if (now.retryInMs) d.startRefused?.(refusal, now.retryInMs); else d.startRefused?.(refusal);
        return;
      }
      const before = app.session.matchIdentity;
      run(depsFor(now));
      if (app.session.matchIdentity !== before) { unpaidIdentity = now?.unpaid ? app.session.matchIdentity : null; if (now?.unpaid) d.openMatch?.markUnpaid(); }
    };
    if (answer?.kind !== 'wait') { proceed(answer); return; }
    // `until` never rejects; a rejection still ends the wait and checks admission. An outfit may have changed during the wait (#2648).
    const after = (): void => withParts(() => proceed(answer.resume()), undefined, answer.cancel);
    hold(answer.until, after, after, answer.cancel);
  }));
  /** A free bot, career or weekly event start while a bot match is open (#2407): refused, with the reason. A team match (#3000) counts nowhere and leaves the open match alone. */
  const openBlocks = (): boolean => {
    if (app.session.mode !== 'bot' || teamMatch(app.session) || !d.openMatch?.entry()) return false;
    d.openMatch.refused();
    return true;
  };
  /**
   * Rebuilds the open match and puts it on the pause screen (#2407); `then` decides what follows. A match that does not rebuild is
   * dropped with a message. A match past its limit ends as a give-up at once (`settle`), on its ticket: the server still takes the
   * give-up of a bot match then and books it (#2683).
   */
  const reopen = (settle: boolean): void => {
    const open = d.openMatch;
    if (!open?.entry() || waiting !== null || app.session.match.phase !== 'menu') return;
    // Taken before the rebuild, which takes a while: a second tab that asks now finds the match held, and a crash here frees it again after a while.
    const entry = open.claim();
    if (!entry) { open.unusable(); return; }
    const expired = open.now() >= entry.expiresAt;
    let rebuilt: RebuiltMatch | null = null, rival: RunRival | null = null, noCode = false;
    const rebuild = async (): Promise<void> => {
      if (entry.variant?.kind === 'run') {
        try { rival = await d.runRival!(entry); } catch { noCode = true; }
        if (!rival) return;
      }
      try { rebuilt = await rebuildMatch(entry.replay, () => new Promise<void>(resolve => { setTimeout(resolve, 0); })); } catch { rebuilt = null; }
    };
    withView(() => withParts(() => hold(rebuild(), () => {
      if (noCode) { d.partsFailed?.(() => reopen(settle)); announce(); return; }   // the match stays open
      if (!rebuilt) { open.close(); open.unusable(); announce(); return; }
      const ticket = entry.ticket, deps = d.deps();
      // A late give-up is booked with the weekend factor of the ticket's expiry, whenever its log arrives (`bookingsOf`): the card shows the same.
      const weekendFactor = expired && ticket ? weekendBonusAt(ticket.expiresAt).factor : entry.weekendFactor;
      adoptOpenMatch(app, { profileOf: deps.profileOf, serverEconomy: deps.serverEconomy, records: !!deps.replay, openMenu: deps.openMenu }, entry.replay, rebuilt, entry.variant,
        { daytime: entry.daytime, weekendFactor, bot: entry.bot, rival, ticketId: ticket?.id ?? null });
      if (ticket) d.tickets?.restore(ticket.id, { account: ticket.account, profiles: ticket.profiles, expiresAt: ticket.expiresAt, ...(ticket.career ? { career: ticket.career } : {}), ...(entry.variant?.kind === 'run' ? { run: true } : {}) });
      unpaidIdentity = entry.unpaid ? app.session.matchIdentity : null;
      d.matchStarted?.('bot', 'resume');
      if (settle || expired) {
        // Before the first played point nothing counts: the match just closes, as a give-up of today leaves.
        if (game.giveUpLeaves(app)) { toMainMenu(); open.close(); announce(); return; }   // a run match stays open on leaving: close it after
        if (game.giveUp(app, deps, 0)) { d.afterGiveUp?.('bot'); announce(); }
        return;
      }
      announce(false);
    }), entry.replay.skins));
  };
  /** A playtest match ended before this one: a rematch left early still leaves a finished match behind (#2982). */
  let playtestDone: MovesRules | null = null;
  /** The online playtest the player just left, by its match identity: leaving clears the online state before the menu opens. */
  let leftOnline: number | null = null;
  let trialWatch: ((trial: TrialMatch | null) => void) | undefined;
  /** Tells the bar which trial is on court (#3065), or that none is: after every start of a match and on the way to the menu. */
  const trialChanged = (): void => { trialWatch?.(trialMatch(app.session)); };
  /**
   * Starts a trial (#3065) from the menu, or the trial on court again with other numbers; in any other match it does nothing. The
   * session becomes a trial only when the match starts, so a start that waits, fails or is cancelled leaves mode and variant alone.
   * `load` brings the code of the moves, `wanted` says whether the page is still open. No ticket is asked for.
   */
  const startTrial = async (trial: TrialMatch, { load, wanted }: { load(): Promise<unknown>; wanted(): boolean }): Promise<TrialStart> => {
    const s = app.session, from = trialMatch(s), before = sessionKey();
    const goes = (): boolean => from ? trialMatch(s) === from : wanted();
    const refused = (): TrialStart | null => waiting !== null ? 'dropped' : !from && s.match.phase !== 'menu' ? 'busy' : null;
    const early = refused(); if (early) return early;
    if (!from) await load();
    const late = refused(); if (late) return late;
    if (sessionKey() !== before || !goes()) return 'dropped';
    if (d.openMatch?.entry()) { d.openMatch.refused(); return 'dropped'; }
    /** The outfits of the trial's first frame, asked for as if it were selected. */
    const parts = (): Promise<unknown> | null => {
      const { mode, matchVariant } = s;
      selectTrial(s, trial);
      try { return d.skinParts?.() ?? null; } finally { s.mode = mode; s.matchVariant = matchVariant; }
    };
    /** The trial on court plays on while an outfit loads, so only another match ends the wait for the other numbers, and no new phase. */
    const key = from ? (): string => `${s.mode}|${s.matchIdentity}|${seat(0)}|${seat(1)}` : seatedKey;
    const play = (): TrialStart => {
      if (!goes()) return 'dropped';
      const { mode, matchVariant, matchIdentity } = s;
      if (s.match.phase === 'paused') game.resumeGame(app, d.deps());   // a start would only go on with the paused match
      selectTrial(s, trial);
      tracked(() => game.startMatch(app, d.deps()));
      if (s.matchIdentity === matchIdentity) { s.mode = mode; s.matchVariant = matchVariant; return 'dropped'; }
      unpaidIdentity = null; announce(false);
      return 'started';
    };
    return new Promise(resolve => {
      const dropped = (): void => { resolve('dropped'); };
      withView(() => withParts(() => { resolve(play()); }, undefined, dropped, { parts, failed: dropped, key }), 0, dropped);
    });
  };
  const toMainMenu = (): void => {
    const online = leftOnline === app.session.matchIdentity, playtest = online || isPlaytest(app.session), played = !online && app.session.match.phase === 'over' ? playedMoves(app.session) : playtestDone ?? playedMoves(app.session), finished = playtestDone !== null || app.session.match.phase === 'over';
    playtestDone = null; leftOnline = null;
    const run = runMatch(app.session) && runOutcome(app.session), trial = trialMatch(app.session) !== null, team = !playtest && app.session.mode !== 'online' && teamMatch(app.session);
    endWait(); d.rerollAfterQuit(); game.toMainMenu(app, d.deps()); d.afterMainMenu();
    trialChanged();
    if (trial) d.afterTrial?.();
    else if (playtest) d.afterPlaytest?.(finished, online ? 'online' : 'bot', played);
    if (run) d.afterRun?.(run);
    if (team) d.afterTeam?.();
  };
  /**
   * The pause lies over the finished match of a run (#3097). The run shows no result board, and the timer that leaves its result
   * (`runEnds`) passed during the pause: a resume to that result would leave the player with nothing to press.
   */
  const pausedRunResult = (): boolean => { const s = app.session; return s.match.phase === 'paused' && s.pausedFrom === 'over' && runMatch(s) !== null; };
  return {
    /** Before an online match is left or played again (#2982): remembers a playtest, and whether it was played to its end. */
    noteOnlinePlaytest(leaves: boolean): void {
      const s = app.session;
      const at = onlinePlaytest(s);
      if (!at) return;
      if (at === 'finished') { playtestDone = playedMoves(s); void d.freshNumbers?.(); }
      if (leaves) leftOnline = s.matchIdentity;
    },
    /** True when the match started now; false when it was refused, or waits for its ticket and starts later (#1540). */
    newGame(): boolean {
      if (waiting !== null || d.beforeNewMatch?.() === false || openBlocks()) return false;
      let started = false;
      start(deps => { started = tracked(() => game.newGame(app, deps)); announce(); });
      return started;
    },
    pauseGame(reason?: Parameters<SessionOps['pauseGame']>[2]): void { endWait(); game.pauseGame(app, d.deps(), reason); announce(); },
    resumeGame(): void {
      if (pausedRunResult()) { toMainMenu(); return; }
      endWait(); game.resumeGame(app, d.deps()); announce();
    },
    startOrRestart(): void {
      if (waiting !== null) return;
      const over = app.session.match.phase === 'over';
      if (over && runMatch(app.session)) { toMainMenu(); return; }   // the run decides what comes next (#2976)
      // A complete career has no next opponent (#1852): leave the match for the career screen; no match and no ticket start.
      if (over && d.openCareer && careerComplete(app.session)) { toMainMenu(); d.openCareer(); return; }
      if (over && (d.beforeNewMatch?.() === false || openBlocks())) return;
      if (over && isPlaytest(app.session)) {
        playtestDone = playedMoves(app.session);
        // A rematch is a new match, so it takes the numbers that are active now (#3065). A trial has its own.
        const fresh = trialMatch(app.session) ? null : d.freshNumbers?.();
        const go = (): void => { renewPlaytest(app.session); start(deps => { tracked(() => game.startOrRestart(app, deps), 'rematch'); announce(); }); };
        if (fresh) hold(fresh, go); else go();
        return;
      }
      // A career rematch meets the next opponent of the ladder (#1836); chosen before the ticket request, which names it.
      if (over) climbCareer(app.session);
      if (over && app.session.mode !== 'tournament') start(deps => { tracked(() => game.startOrRestart(app, deps), 'rematch'); announce(); });
      else { tracked(() => game.startOrRestart(app, d.deps()), 'rematch'); announce(); }
    },
    startMatch(): void {
      if (waiting !== null) return;
      if (pausedRunResult()) app.session.match.phase = 'over';   // Back left the pause for the card of the run: its match is a new one, not a resume
      const fresh = app.session.match.phase !== 'paused';
      if (fresh && (d.beforeNewMatch?.() === false || openBlocks())) return;
      if (fresh) start(deps => { tracked(() => game.startMatch(app, deps)); announce(false); });
      else { tracked(() => game.startMatch(app, d.deps())); announce(false); }
    },
    showTournament(): void {
      endWait();
      // The tournament's matches start without the ticket funnel (`startOrRestart` from the bracket): the code loads here.
      withView(() => { d.rerollAfterQuit(); game.showTournament(app, d.deps()); d.tickets?.primeTournament(app.session, seat); announce(); });
    },
    toMainMenu,
    startTrial, trialChanged,
    /** Leaves the trial on court; in any other match it does nothing. */
    leaveTrial(): void { if (trialMatch(app.session)) toMainMenu(); },
    watchTrial(fn: (trial: TrialMatch | null) => void): void { trialWatch = fn; },
    /** Gives up the paused local match (#2410): ends it with the score now and settles it once; a second call does nothing. */
    giveUp(giver?: Side): void {
      endWait();
      // Before the first played point nothing counts: it is the leave of today, with no result board (#2410).
      if (game.giveUpLeaves(app)) { const own = app.session.mode === 'bot' && !teamMatch(app.session); toMainMenu(); if (own) d.openMatch?.close(); return; }
      const mode = app.session.mode;
      if (game.giveUp(app, d.deps(), giver ?? null)) { d.afterGiveUp?.(mode); announce(); }
    },
    /** A start that picks its bot variant first (a career opponent, the weekly event) asks before it does: true when a match in progress closes it, and says why (#2407). */
    openClosesStart(): boolean {
      if (!d.openMatch?.entry()) return false;
      d.openMatch.refused();
      return true;
    },
    /** The player continues the open bot match from the notice (#2407): it opens on the pause screen at its stored tick. */
    continueOpenMatch(): void { reopen(false); },
    /** The player gives the open bot match up from the notice: it ends as a give-up with the score it had (#2410), settled once. */
    giveUpOpenMatch(): void { reopen(true); },
    leaveTournament(): void { endWait(); game.toMainMenu(app, d.deps()); },
    /** True while a live start waits for its ticket (#1540): the host ignores menu input that bypasses the wait layer. */
    starting(): boolean { return waiting !== null; },
    /** Reward suppression belongs only to the match admitted without a ticket. */
    unpaid(): boolean { return unpaidIdentity === app.session.matchIdentity; },
    /** Drops a waiting start: nothing starts when its ticket arrives (browser back, #1540). */
    cancelStart(): void { endWait(); },
    /** A step outside `game/` (online match opened, link state changed, start screen opened) changed what the URL should say. */
    announce(): void { announce(); },
  };
}
