import { ownTeamLook, ownTeamSide, teamMatch } from '../../game/team-match';
import { GROUND, W } from '../../config/constants';
import { TEAM_W } from '../../config/tower';
import { bonusRunLoader } from '../bonus-run-load';
import { ratingAskLoader } from '../rating-ask-load';
import { MATCH_ERROR_CODES, weekendBonusAt } from '@wobble/shared';
import { createMatchDay, createSeasons } from '../seasons';
import { createShowInputAssignments } from '../input-assignments';
import { createSessionFacade } from '../session-facade';
import { createSessionWait } from '../session-wait';
import { createDebugSession } from '../debug-session';
import { coreDebugMembers, createDebugApi } from '../debug-hook';
import { createMatchLifecycle, type MatchLifecycle } from '../match-lifecycle';
import { createLocalTickets } from '../local-tickets';
import { createOpenMatches } from '../open-match';
import { localStorageKv } from '../../storage/local-storage-repository';
import { podiumClaim } from '../tournament-podium';
import { nextMatch as upcomingMatch } from '../../tournament/bracket';
import { toast } from '../../ui/components/toast';
import { toastMatchStart } from '../../ui/components/match-start-notice';
import { toastOpenMatchNotStored } from '../../ui/components/open-match-notice';
import { toastPadFallback } from '../../ui/components/pad-fallback-notice';
import { ruleChanges } from '../../ui/components/rule-pills';
import { gameView } from '../game-view-load';
import { loadFailed } from '../load-failed';
import { mountStartWait, type StartWait } from '../../ui/components/start-wait';
import { t } from '../../i18n';
import { declaredOf } from '../online/declared';
import { unsentResult } from '../unsent-result';
import { createMatchAudio } from '../match-audio';
import { createUrlNavigation } from '../navigation/url-navigation';
import { createFxRng, randomFxSeed } from '../fx-rng';
import { late } from '../late';
import { recordStartedPlay } from '../play-history';
import { createShowTournamentUi, releasePointerLock } from '../screen-actions';
import * as G from '../../game/session';
import { trialMatch } from '../../game/playtest';
import { runMatch } from '../../game/run-match';
import { isPlaytest } from '../../game/playtest';
import { mathRng } from '../../sim/rng';
import { matchPointSides } from '../../sim/rules';
import { touchLimit } from '../../sim/side';
import { createBotStream, type BotStream } from '../../profile/bot-identity';
import { newId } from '../../profile/model';
import { equippedBall } from '../../data/balls';
import { defaultSkinRef } from '../../config/skin';
import { shownDaytime, shownFx, visibleFeatures } from '../../profile/features';
import { spawnParticles as fxSpawnParticles, sandSpray as fxSandSpray } from '../../fx/particles';
import { burstConfetti as fxBurstConfetti } from '../../fx/confetti';
import { reactToLanding, spawnGimmick } from '../../fx/gimmicks';
import { view } from '../../render/view';
import { pendingAllSkinParts, pendingSkinParts } from '../skin-parts';
import { isNight } from '../../data/daytime';
import { crowd } from '../../audio/crowd';
import { gameSounds } from '../../audio/game-sounds';
import { BUILD_ID } from '../../config/build';
import { deviceEnv, localInputCapabilities } from '../../ui/device';
import type { Side } from '../../sim/types';
import type { SessionDeps } from '../../game/session';
import type { EffectSinks } from '../../game/effects-bridge';
import type { VisitGroup } from './visits';
import type { MenuGroup } from './menu';
import type { RoutingGroup } from './routing';
import type { InputGroup } from './input';
import type { OnlineGroup } from './online';
import type { MatchScreens, ProfileScreens } from './screens';
import type { AppCore } from '../core';
import type { AccountGroup } from './account';
import { pickPersonality } from '../personality-pick';
import { matchAwards } from '../settlement';

type Slot<T extends object> = ReturnType<typeof late<T>>;

/** The id of this tab for the open match claim: it survives a reload (the session storage of the tab), so a reload continues at once. */
function tabId(): string {
  const key = 'wb.tab';
  try { const own = sessionStorage.getItem(key); if (own) return own; const id = crypto.randomUUID(); sessionStorage.setItem(key, id); return id; } catch { return crypto.randomUUID(); }
}

export interface MatchGroup {
  matchAdmissionSlot: Slot<() => boolean>;
  fxSeed: number;
  fxRng: ReturnType<typeof createFxRng>;
  seasonCalendar: ReturnType<typeof createSeasons>;
  seasons: ReturnType<typeof createSeasons>['current'];
  matchDay: ReturnType<typeof createMatchDay>;
  reducedMotion: () => boolean;
  navigationSlot: Slot<ReturnType<typeof createUrlNavigation>>;
  navigation: ReturnType<typeof createUrlNavigation>;
  session: ReturnType<typeof createSessionFacade>;
  /** The open bot match of the shown profile (#2407): its store, and what the notice and the start controls read. */
  openMatches: ReturnType<typeof createOpenMatches>;
  /** The course of the Bonus Run (#2976), loaded on demand. */
  bonusRun: ReturnType<typeof bonusRunLoader>;
  /** The local matches' server tickets; an online match on a newer ticket makes them forget older ones (#2794). */
  tickets: ReturnType<typeof createLocalTickets>;
  /** The one owner of match start and match end effects (#2095). */
  lifecycle: MatchLifecycle;
  debug: ReturnType<typeof createDebugSession>;
  deps: SessionDeps;
  sinks: EffectSinks;
}

/** How long the end of a run match stays on the court before the cards come (#2976). */
const RUN_END_MS = 2200;

interface MatchInputs {
  core: AppCore;
  visits: Pick<VisitGroup, 'visits'>;
  menu: Pick<MenuGroup, 'menu'>;
  input: Pick<InputGroup, 'inputApi' | 'frame'>;
  online: Pick<OnlineGroup, 'online' | 'eventNow'>;
  account: Pick<AccountGroup, 'matchTickets' | 'identity' | 'economy' | 'resultQueue' | 'resultRefused' | 'board' | 'careerWon'>;
  screens: Pick<MatchScreens, 'tournamentOverlay' | 'showControlHint'>;
  /** Read when the career or the match setup opens (#1852): the screens are mounted after this group. */
  profileScreens: Pick<ProfileScreens, 'adminScreen' | 'career' | 'lazy' | 'playtestScreen' | 'teamScreen' | 'bonusRunScreen' | 'feedbackScreen'>;
  /** Built after this group. */
  router: () => RoutingGroup['router'];
}

/** Match area: effects seed, season calendar, the session facade, its deps, the effect sinks and the debug hook. */
export function buildMatch(h: MatchInputs): MatchGroup {
  const { app, S } = h.core.host;
  const { savePlayHistory } = h.core.persistence;
  const { startQuestMatch } = h.core.quests;
  const { profileAt, profileById, rerollAfterQuit, refreshMenuBlobColor, rerollRandomPicks } = h.core.profiles;
  const fxSeed = randomFxSeed();
  const fxRng = createFxRng(fxSeed);
  const seasonCalendar = createSeasons({ now: () => new Date(), matchSeasons: () => G.matchSeasons(S) });
  const seasons = seasonCalendar.current, matchDay = createMatchDay(seasonCalendar);
  const reducedMotionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  const reducedMotion: MatchGroup['reducedMotion'] = () => reducedMotionQuery.matches;
  // Session changes go through the facade: it reports each change exactly once to URL navigation (deps below, lazy)
  // URL navigation is built last, from every group; the session facade and the router call it before it exists.
  const navigationSlot = late<ReturnType<typeof createUrlNavigation>>('navigation');
  const navigation = navigationSlot.ref;
  // The weekly-event admission is built in the UI context, from `session.startMatch`: the session asks it before each new match.
  const matchAdmissionSlot = late<() => boolean>('match admission');
  /**
   * The profile on a side of the match a ticket is for. In a tournament `tour.cur` still names the last match until the next one
   * starts, so a ticket asked for before that looks at the upcoming bracket match: the same one `nextMatch` makes current.
   */
  const seatProfile = (side: Side) => {
    // A ticket for two against two names its one profile first, wherever it stands on the court (#3327).
    const own = ownTeamSide(S);
    if (own !== undefined) return side === 0 && own !== null ? profileAt(own) : null;
    if (S.mode !== 'tournament') return profileAt(side);
    const m = upcomingMatch(S.tour), slot = m ? (side === 0 ? m.a : m.b) : null;
    return typeof slot === 'number' ? profileById(S.tour.players[slot]?.profileId) : null;
  };
  // Signed-in bot, 2p and tournament matches take a server ticket (#1346, shadow); without an account client every start stays synchronous.
  const tickets = createLocalTickets({
    client: h.account.matchTickets, now: () => performance.now(), account: () => h.account.identity.view.session?.accountId ?? null,
    // #2671: a start between page load and the first session read waits for that read, only on a device that holds an account.
    sessionPending: createSessionWait({ expected: () => !!h.core.host.accountCloud?.view.scope, reads: () => h.account.identity.sessionRead().count, onChange: fn => h.account.identity.onChange(fn) }),
    sessionUnknown: () => !!h.core.host.accountCloud?.view.scope && !h.account.identity.view.session && (h.account.identity.sessionRead().count === 0 || !!h.account.identity.sessionRead().failed),
    declared: side => { const p = seatProfile(side), worn = ownTeamLook(S); return declaredOf({ skin: worn?.skin ?? p?.skin ?? defaultSkinRef(), color: worn?.color ?? p?.color ?? S.playerColor, ball: equippedBall(p) }, Date.now()); },
    // Retry live rewards and signed-in career confirmations; shadow career retries carry no pending gold.
    unsent: { awards: () => matchAwards(S), queue: e => h.account.resultQueue?.enqueue(unsentResult(e)), takes: id => !!h.account.resultQueue && !!h.account.economy?.live(id) },
    // A match that earns nothing after all (#2788): the result queue's notice, for live profiles only.
    refused: (ticketId, profileIds) => h.account.resultRefused?.(ticketId, profileIds),
    // A booked match: the main menu, profile button and screens show the server's new numbers without a reload (#1548).
    careerWon: h.account.careerWon,
    settled: id => h.account.economy?.settled(id),
    log: { info: line => console.info(line), warn: line => console.warn(line) },
  });
  /** The server's economy is live for a profile seated in the match that would start now (#1346, #1540). */
  const liveSeat = (): boolean => [0, 1].some(i => { const p = seatProfile(i as Side); return !!p && !!h.account.economy?.live(p.id); });
  let startWait: StartWait | null = null;
  const ratingAsk = ratingAskLoader(() => ({ session: S, router: h.router(), rate: rating => { h.profileScreens.feedbackScreen.open('m-step1', rating); } }));
  const lifecycle = createMatchLifecycle({
    recordPlay: () => recordStartedPlay(S, savePlayHistory), startQuests: () => startQuestMatch(profileAt),
    visitStart: mode => h.visits.visits.matchStart(mode), visitEnd: mode => h.visits.visits.matchEnd(mode),
    // An online result is recorded as a replay at the settled game-over callback, beside the local recorder in G.gameOver.
    finish: winner => { if (S.mode === 'online') h.online.online.service?.recordReplay(); G.gameOver(app, winner, app.session.match.stats, deps); },
    rerollPicks: (kinds, opts) => { rerollRandomPicks(kinds, opts); }, releasePointer: releasePointerLock,
    trial: () => trialMatch(S) !== null, trialChanged: () => { session.trialChanged(); },
    askRating: () => { if (!isPlaytest(S)) ratingAsk.finished(); }, dropRating: ratingAsk.started,   // a playtest has its own question (#2982)
  });
  const openMatches = createOpenMatches({ kv: localStorageKv(), now: () => Date.now(), session: S, profileIds: () => S.profiles.map(p => p.id), tab: tabId(), tickets, notStored: toastOpenMatchNotStored });
  h.core.onProfileDeleted(id => openMatches.dropProfile(id));
  const bonusRun = bonusRunLoader(() => ({ S, kv: localStorageKv(), rng: mathRng, openMatches, profiles: h.core.profiles, session }));
  const session = createSessionFacade({
    runRival: bonusRun.rival,
    openMatch: { entry: openMatches.entry, claim: openMatches.claim, now: () => Date.now(), close: openMatches.close, markUnpaid: openMatches.markUnpaid,
      refused: () => toast(t('screens.menu.openMatchBlocked')), unusable: () => toast(t('screens.menu.openMatchLost')) },
    tickets, seatProfile, live: liveSeat,
    // Signed-in bot practice during an outage pays nothing, including in shadow economy; nor does two against two without a ticket (#3327).
    offlineStart: refusal => { if (liveSeat() || ((S.mode === 'bot' || teamMatch(S)) && h.account.identity.view.session)) toastMatchStart(refusal); },
    startRefused: (refusal, retryInMs) => toastMatchStart(refusal, true, retryInMs),
    runRefused: from => { bonusRun.course()?.backTo(from); h.profileScreens.bonusRunScreen.wentBack(from); if (from === null) toastMatchStart(MATCH_ERROR_CODES.runOrder.error, true); },
    runWaits: () => h.profileScreens.bonusRunScreen.waits(),
    // #1540: the layer that takes every click and key while a live start waits for its ticket; mounted on first use.
    startWait: on => { startWait ??= mountStartWait(document.body, () => session.cancelStart()); if (on) startWait.show(); else startWait.hide(); },
    // #2088: the first start of a visit waits for the game-view chunk behind the same layer, unless the idle prefetch brought it.
    view: {
      ready: () => gameView.current() !== null,
      load: gameView.load,
      failed: loadFailed,
    },
    app, deps: () => deps, navigation: () => navigation, game: G,
    rerollAfterQuit, afterMainMenu: refreshMenuBlobColor, afterTeam: () => { h.profileScreens.teamScreen.open(); }, freshNumbers: () => h.profileScreens.playtestScreen.fresh(), afterPlaytest: (finished, mode, moves) => { h.profileScreens.playtestScreen.left(finished, mode, moves); }, afterTrial: () => { h.profileScreens.adminScreen.trialLeft(); }, afterRun: () => { h.profileScreens.bonusRunScreen.left(); }, afterGiveUp: mode => lifecycle.givenUp(mode),
    matchStarted: (mode, how) => { lifecycle.started(mode, how); if (runMatch(S)) h.profileScreens.bonusRunScreen.started(); },
    beforeNewMatch: () => !matchAdmissionSlot.bound || matchAdmissionSlot.ref(),
    openCareer: () => h.profileScreens.career.open(),
    // #2648: only the two outfits of the first frame, so an unrelated part that is slow or gone holds no match up. Bot vs bot
    // restarts itself with new random looks and nothing waits then: it needs every part before the first start.
    skinParts: stored => {
      if (!stored) matchDay.begin();
      return !stored && S.mode === 'bots' ? pendingAllSkinParts() : pendingSkinParts(stored ?? G.startSkins(app, deps, bots.ahead()));
    },
    // The load failed (offline, a removed chunk): the same notice as a screen that cannot load; a tap tries the start again.
    partsFailed: retry => toast({ notice: 'mark:warning', title: t('screens.common.loadFailed'), sub: t('screens.common.loadRetry'), action: { label: t('screens.common.noticeRetry'), run: retry } }),
  });
  const debug = createDebugSession(location.search);
  const bots = createBotStream(createFxRng(debug.botSeed), matchDay.sets);
  const deps = createDeps({ ...h, fxRng, bots, seasons, tickets, openMatches, bonusRun, unpaid: () => session.unpaid(), runEnds: ms => { const id = S.matchIdentity; setTimeout(() => { if (S.matchIdentity === id && S.match.phase === 'over' && runMatch(S)) session.startOrRestart(); }, ms); } });
  const sinks = createSinks({ ...h, fxRng, deps, seasonCalendar, matchDay, session, lifecycle });
  installDebug({ ...h, debug, seasons, reducedMotion, seasonCalendar });
  return { matchAdmissionSlot, openMatches, bonusRun, fxSeed, fxRng, seasonCalendar, seasons, matchDay, reducedMotion, navigationSlot, navigation, session, tickets, lifecycle, debug, deps, sinks };
}

function createDeps(h: MatchInputs & Pick<MatchGroup, 'fxRng' | 'openMatches' | 'bonusRun' | 'seasons'> & { tickets: ReturnType<typeof createLocalTickets>; bots: BotStream; unpaid(): boolean; /** Leaves a finished run match after `ms`; a tap or key does it sooner (#2976). */ runEnds(ms: number): void }): SessionDeps {
  const { S, fx, fxState, repo, buzz, replayService } = h.core.host;
  const { reportSave } = h.core.persistence;
  const { refreshQuests } = h.core.quests;
  const { profileAt, tourRecord, recordProfileGame, recordGiveUp, recordBotWatchTime } = h.core.profiles;
  const runPaid = (): void => { if (runMatch(S)) h.bonusRun.course()?.paid(S.lastAwards[0]); };
  const paysNothing = (): boolean => (S.mode === 'bot' || typeof ownTeamSide(S) === 'number') && h.unpaid();
  const showTournamentUi = createShowTournamentUi({ closeMenu: () => h.menu.menu.closeMenu(), hideMenuButton: () => h.menu.menu.hideButton(), releasePointerLock, showOverlay: () => h.screens.tournamentOverlay.show() });
  return {
    weekendFactor: () => weekendBonusAt(h.online.eventNow()).factor,
    rng: mathRng, profileOf: profileAt, serverEconomy: id => h.account.economy?.view(id) ?? null, publicIdOf: id => h.account.board.publicIdOf(id), generateBot: h.bots.next, seasons: h.seasons, pickPersonality,
    ruleWords: r => ruleChanges(r).map(p => p.label),
    replay: { meta: () => ({ id: newId(mathRng), createdAt: Date.now(), build: BUILD_ID }), save: doc => { if (!replayService.onMatchEnd(doc)) console.warn('Replay was not saved (size or storage limit)'); } },
    // Confetti is drawn on the normal court, a team match (#3000) on a wider one about the ground (`drawFrame`).
    burstConfetti: (x, y, colors, n) => { const k = teamMatch(S) ? W / TEAM_W : 1; fxBurstConfetti(fxState, h.fxRng, fx.particles, x * k, GROUND + (y - GROUND) * k, colors, n); },
    buzz, recordBotWatchTime,
    recordProfileGame: (winner, ms) => {
      if (runMatch(S)) h.runEnds(RUN_END_MS);
      if (paysNothing()) recordProfileGame(winner, ms, true); else recordProfileGame(winner, ms);
      runPaid();
    },
    // A finished tournament registers the winner's podium (AC-7); only for someone signed in, nothing shown.
    recordGiveUp: (giver, ms) => { if (runMatch(S)) h.runEnds(0); recordGiveUp(giver, ms, paysNothing()); runPaid(); },
    tourRecord: (winIdx, ms, givenUp) => { tourRecord(winIdx, ms, givenUp); if (S.tour.stage === 'done' && h.account.identity.view.session) { const claim = podiumClaim(S.tour); if (claim) void h.tickets.register(claim); } },
    inputEnvironment: () => ({ ...localInputCapabilities(), gamepads: deviceEnv().gamepads }),
    padFallback: () => h.input.inputApi.pad.fallback(), padFallbackNotice: toastPadFallback,
    showInputAssignments: createShowInputAssignments({
      resetInput: () => h.input.inputApi.resetAll(), releasePointerLock, isTournament: () => S.mode === 'tournament', showTournamentUi: () => showTournamentUi(),
      showMatchSetup: () => { h.profileScreens.lazy.when('m-step2', () => { h.menu.menu.showMatchSetup(); }); },
    }),
    saveStreak: (l, st) => reportSave(repo.saveStreak(l, st)),
    openMenu: kind => { if (kind === 'pause') refreshQuests(true); h.menu.menu.openMenu(kind); }, closeMenu: () => h.menu.menu.closeMenu(),
    showTournamentUi, ticketEnded: end => h.tickets.ended(end), openMatch: h.openMatches.sink, runEnded: outcome => h.bonusRun.course()?.ended(outcome),
    // The help line under the court names the devices of this match (#2645): the start may have changed them.
    flashControlHint: humans => { h.menu.menu.refreshHelp(); h.screens.showControlHint(humans); },
  };
}

/** Side effects of a sim tick (logic: game/effects-bridge.ts); `hud` is the same object the renderer reads */
function createSinks(h: MatchInputs & Pick<MatchGroup, 'fxRng' | 'deps' | 'seasonCalendar' | 'matchDay' | 'session' | 'lifecycle'>): EffectSinks {
  const { app, S, fx, fxState, hud, blobs, buzz, nameOf } = h.core.host;
  const { endMatch, trackOnlineStreak } = h.core.profiles;
  const { fxRng } = h;
  return {
    hud, faces: [...S.faces, ...S.mateFaces], mode: () => S.mode, rand: () => fxRng.next(), lost: winner => G.deviceLost(app, winner), maxTouches: side => touchLimit(G.matchConfig(app), side), blobColor: i => blobs[i].color, nameOf,
    matchPoint: () => matchPointSides(S.match, G.matchConfig(app)).length > 0,   // the post-tick (online: confirmed) match
    ...gameSounds, ...createMatchAudio(app, gameSounds, crowd), buzz,
    spawnParticles: (x, y, color, n) => fxSpawnParticles(fxState, fxRng, fx.particles, x, y, color, n),
    sandSpray: (x, n, big) => fxSandSpray(fxState, fxRng, fx.particles, x, n, big),
    landNear: x => reactToLanding(fxState, fxRng, fx.particles, teamMatch(S) ? x * W / TEAM_W : x),
    onMatchEnd: e => { void endMatch(e); releasePointerLock(); },
    trackOnlineStreak,
    onGameOver: winner => h.lifecycle.ended(winner, S.mode),
    onNextSet: () => { h.seasonCalendar.refresh(); G.pickSetDaytime(app); },
    // The sim restarts only bot vs bot itself; the attract match (#1240) is that mode as scenery.
    onMatchRestarted: () => { const before = S.matchIdentity; h.matchDay.begin(); G.onMatchRestarted(app, h.deps); if (S.matchIdentity !== before) h.lifecycle.started(S.mode, S.attract ? 'attract' : 'auto'); },
    onTournamentDue: () => h.session.showTournament(),
  };
}

/** Test hook for visual scenarios (only in test builds, `pnpm build:test`, and with ?wbdebug=1) */
function installDebug(h: MatchInputs & Pick<MatchGroup, 'debug' | 'seasons' | 'reducedMotion' | 'seasonCalendar'>): void {
  const { S, fx, fxState } = h.core.host;
  const { debug } = h;
  // Build-time gate: a production build drops the fixtures with this branch; no URL can bring them back.
  if (!__WB_DEBUG_HOOK__ && !import.meta.env.DEV) return;
  debug.install(createDebugApi(S, debug.setBuild, (type, x) => {
    // Debug fixtures preserve their explicitly controlled legacy RNG; runtime spawning uses fxRng.
    const before = fxState.gimmicks.length;
    spawnGimmick(fxState, mathRng, { arena: S.arena, fx: shownFx(fx, visibleFeatures(S)), view, night: isNight(shownDaytime(S.daytime, visibleFeatures(S))), seasons: h.seasons(), reducedMotion: h.reducedMotion() }, type);
    if (x !== undefined && fxState.gimmicks.length > before) fxState.gimmicks[before]!.x = x;
  }, () => h.online.online.service?.dropLink(), () => h.online.online.service?.exportLog(), debug.setLink, debug.setFixture, { view, paint: () => h.input.frame.draw(), scene: () => h.input.frame.buildScene() }, h.seasonCalendar.pin), window);
  debug.attach({ ...coreDebugMembers(h.core), seasons: h.seasons });
}
