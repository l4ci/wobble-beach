import { toast } from '../ui/components/toast';
import { lateTextsSettled, t } from '../i18n';
import { speedFactor } from '../config/rules';
import { localInputCapabilities } from '../ui/device';
import { DIFF } from '../config/difficulty';
import * as G from '../game/session';
import { onlineMatch } from '../game/online-match';
import { startLoop } from '../game/loop';
import { onlineView } from '../game/online-match';
import { isOnlinePaused } from '../game/match-rules';
import { applySettings } from '../game/settings-store';
import { newPlayerStats } from '../tournament/model';
import { resize } from '../render/view';
import { prepareParticipantMarks } from '../render/participant-marks';
import { audio } from '../audio/context';
import { loadRecordings } from '../audio/recordings';
import { resolveActiveRef } from '../profile/player-slots';
import { inputKey } from '../profile/input-selection';
import { countryMark } from '../profile/participant-label';
import { carryEdits, carryInputEdits, holdSave, type HeldSave } from '../profile/window-edits';
import { loadAllSkinParts, loadSkinParts } from '../render/skins/registry';
import { holdSkinPreload, preloadSkinParts, releaseSkinPreload } from './skin-parts';
import { createHost } from './host';
import { createCore, type AppCore } from './core';
import { applyDocumentLanguage, applyLanguage, languageFromPath } from './language';
import { reportBootFailure } from './boot-error';
import { registerServiceWorker } from './service-worker';
import { hideBootLoading } from './boot-loading';
import { gameView, onlineCode } from './game-view-load';
import { ARENA_BOOT_WAIT_MS, arenaArtWithin, settleHomeArena } from './arena-load';
import type { Wired } from './wiring';
import type { SaveRepository } from '../storage/repository';
import type { ProfileStats } from '../config/types';

/** Both entry points prepare the same profile data and drawings; their selection and recovery policies differ. */
async function loadAccountCollection(repo: SaveRepository, stored: Awaited<ReturnType<SaveRepository['loadProfiles']>>, options: {
  activeFallback: 'none' | 'first';
  statsFailure: 'empty' | 'throw';
  skinParts: 'stored' | 'all';
}) {
  let { profiles, activeId } = stored;
  let stats: Record<string, ProfileStats> | undefined;
  try {
    stats = Object.fromEntries(await Promise.all(profiles.map(async p => [p.id, await repo.loadStats(p.id)] as const)));
  } catch (error) {
    if (options.statsFailure === 'throw') throw error;
    profiles = []; activeId = null; // legacy: corrupt profile data falls back to empty at boot
  }
  const profile = profiles.find(p => p.id === activeId) ?? (options.activeFallback === 'first' ? profiles[0] ?? null : null);
  // A failed skin chunk keeps the default look; marks already settle on decode failure or timeout (#1460, #2091).
  const ready = Promise.all([
    prepareParticipantMarks(profiles.map(p => countryMark(p.country))),
    (options.skinParts === 'all' ? loadAllSkinParts() : loadSkinParts(profiles.map(p => p.skin))).catch(() => {}),
  ]);
  return { profiles, profile, stats, ready };
}

/**
 * Bootstrap order (spec 6.9). `createHost()` builds state, repositories and render assets first;
 * `wire()` mounts the screens and input listeners next, all inside the error boundary.
 * The statement order below is the observable order of the former app.js and must not change.
 * `wireApp` is injected (main.ts passes `wire`), so this module imports no DOM-bound screen code;
 * `makeCore` is injected for tests, which build state from `createAppState` and a memory repository.
 */
export async function boot(wireApp: (core: AppCore) => Wired, makeCore: () => Promise<AppCore> = async () => createCore(await createHost())): Promise<void> {
  try { await bootSteps(wireApp, makeCore); } catch (e) { reportBootFailure(e); }
}

async function bootSteps(wireApp: (core: AppCore) => Wired, makeCore: () => Promise<AppCore>): Promise<void> {
  const core = await makeCore(), host = core.host;
  const { app, S, canvas, streaks, tour, repo, startCloud, accountCloud, onAccountCollectionChange, applyColors, resetPositions, menuReady } = host;
  const { collectSettings, saveProfile, saveStatsOf, saveSettings, reportSave } = core.persistence;
  const { applyProfileToPlayer1, refreshProfileButton } = core.profiles;
  const { initializeQuests, replaceQuestCollection, activateQuestProfile, observeQuestMatch } = core.quests;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) accountCloud?.resume(); });
  // 0. Browser language, before the screens build their texts; the stored choice follows once settings are loaded
  await applyLanguage(null, (navigator.languages?.length ? navigator.languages : navigator.language), languageFromPath(location.pathname));
  applyDocumentLanguage();
  // The robot and the neutral flag for the canvas HUD decode beside the storage loads; the flags of the stored profiles follow
  // once they are loaded. The start screen waits for them, so the first frames draw no name without its mark. Other flags
  // decode on demand, and the canvas holds a label back until its drawing is ready (#1460).
  const bootMarks = prepareParticipantMarks([{ kind: 'bot' }, countryMark(null)]);
  const { step, draw, menu, tournamentSetup, openRoomLink, sweepOpenMatches, startAccount, refreshAccountViews, prepareCollectionReload, perfFrame, syncBoard, sendReferral, warmScreens, preloadScreens, addressScreen } = wireApp(core);
  // Test builds mount the late screens before the start menu (below); their code loads meanwhile, beside the boot reads.
  const mountEarly = __WB_DEBUG_HOOK__ && !new URLSearchParams(location.search).has('wblazy');
  if (mountEarly) warmScreens();
  const addressed = addressScreen();   // a late card or text that fails leaves the start alone; the card reports it when it opens
  // 1. Repository, load settings/profiles/stats/tour players/streaks, migrations (in loadProfiles/loadSettings)
  const inputsReady = await repo.initializeInputs(localInputCapabilities());
  const [st, tp, prof] = await Promise.all([repo.loadSettings(collectSettings()), repo.loadTourPlayers(), repo.loadProfiles()]);
  for (const l of DIFF.keys()) streaks[l] = await repo.loadStreak(l);
  if (st) applySettings(app, st, audio);
  await applyLanguage(S.lang, (navigator.languages?.length ? navigator.languages : navigator.language), languageFromPath(location.pathname));
  if (tp) tour.players = tp.map(p => Object.assign({}, p, { stats: newPlayerStats() }));
  // Skin parts load on demand (#2091). The menu figure wears the active profile's skin, and a profile switch shows another
  // stored one, so their parts load beside the reads below and the start screen waits for them. Test builds load every
  // part here, so pixel scenarios and harness hooks draw any look at once; other builds fetch the rest at idle (below).
  // A failed chunk (offline, a deploy removed it) does not stop the start: the frame draws that figure in the default look
  // until a later load brings its parts (`drawableSkin`).
  const collection = await loadAccountCollection(repo, prof, { activeFallback: 'none', statsFailure: 'empty', skinParts: __WB_DEBUG_HOOK__ ? 'all' : 'stored' });
  try {
    S.profiles = collection.profiles;
    S.profile = collection.profile;
    if (collection.stats) S.stats = collection.stats;
    if (S.profile) saveProfile();
  } catch { S.profiles = []; S.profile = null; } // legacy: corrupt profile data falls back to empty
  // 2. coopProf fix, reconcile tournament profiles, apply the active profile to player 1
  S.coopProf[0] = resolveActiveRef(S.coopProf[0], S.profile ? S.profile.id : null);
  tournamentSetup.syncProfiles();
  if (S.profile) { applyProfileToPlayer1(); refreshProfileButton(); }
  // Before the quests listen for the same return to the page: they must renew the newest save, not the one this tab remembers.
  host.followGuestSave(() => {
    if (!menuReady()) return;
    applyProfileToPlayer1(); refreshProfileButton(); applyColors(false); refreshAccountViews();
  });
  await initializeQuests();
  // 3. Render assets were built in createHost(); audio initializes lazily on the first sound
  // 4. Colours, start menu (screens are mounted in wire())
  applyColors(true);
  await Promise.all([bootMarks, collection.ready, addressed, lateTextsSettled()]);   // the stored language may differ from the one `addressed` loaded
  // Late screens (#1878) and the game view (#2088) load at idle once the menu works. Test builds load them before it instead, so
  // every harness wait that sees the start screen also sees them and matches start at once; `?wblazy=1` leaves both on demand.
  // A failed fetch (offline, a reload mid-import) is left for the first start, as for the screens: it never fails the boot.
  if (mountEarly) await Promise.all([preloadScreens(), onlineCode.load().catch(() => undefined)]);
  menu.openMenu('start');
  // A stored match in progress that did not read or that this build cannot rebuild is closed; it has no score to settle (#2407).
  const dropClosedMatches = (): void => { const lost = sweepOpenMatches(); if (lost.damaged + lost.unusable > 0) toast(t('screens.menu.openMatchLost')); };
  dropClosedMatches();
  openRoomLink();
  // 5. Scaling, start positions, font, loop
  resize(canvas());
  resetPositions();
  // The score font is preloaded from the HTML (same origin); this starts the load for canvas text, which never triggers one by itself.
  if (document.fonts?.load) document.fonts.load('64px "Luckiest Guy"').catch(() => {});
  holdSkinPreload();   // the ticks below already ask for every part (the demo match behind onboarding)
  startLoop(() => { observeQuestMatch(); step(); }, draw, () => S.replayPlayer?.doc ? speedFactor(S.replayPlayer.doc.rules) * (S.replayPlayer.live ? S.replayPlayer.rate : 1) : G.speedFactor(app) * onlineMatch(app).pace(), perfFrame,
    // tests/visual/determinism.js freezes the clock at exactly one tick per frame and sets `__frozenClock`; the app then shows the newest tick (alpha 1) so references stay put. Nothing else sets it.
    () => !(window as { __frozenClock?: boolean }).__frozenClock,
    // Only paused/finished scenes get the lower rate (#1879); menu and live play retain #827's cadence.
    () => {
      const phase = onlineView(S).phase;
      if (!S.replayPlayer && S.mode === 'online' && phase !== 'idle') {
        return isOnlinePaused(phase) || phase === 'ended' ? 'resting' : 'display';
      }
      return S.match.phase === 'paused' || S.match.phase === 'over' ? 'resting' : S.match.phase === 'menu' ? 'menu' : 'display';
    });
  // The home screen paints the beach arena, so the boot screen waits (at most 1.5 s) for that art: the first frame the player sees is
  // the final one. If the art is late or fails, the old scene stands in and the arena waits for the next scene change, so the home
  // background never swaps under the player. `?wblazy=1` keeps every chunk on demand.
  if (!(__WB_DEBUG_HOOK__ && new URLSearchParams(location.search).has('wblazy'))) settleHomeArena(await arenaArtWithin(ARENA_BOOT_WAIT_MS));
  hideBootLoading();
  releaseSkinPreload();
  // Fetch the late screens, the game view and every skin part once the menu shows, so a later first open, wardrobe or match
  // start is instant; a failure waits for that open (screens and match starts load what they need again). Not earlier: on a slow
  // line these files would take the bandwidth of the arena art that the boot screen waits for (#2868). The code of online matches
  // (#2980) follows them, so that a match on this device never waits behind it. The sound recordings (#2877)
  // come last, after everything a match needs. Test builds fetch none, so the suites stay fast; `?wbsounds=1` turns them on there.
  if (!__WB_DEBUG_HOOK__) (globalThis.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 1)))(() => { void Promise.all([preloadScreens(), gameView.warm(), preloadSkinParts()]).then(() => onlineCode.warm()).then(() => loadRecordings()); });
  else if (new URLSearchParams(location.search).has('wbsounds')) void loadRecordings();
  registerServiceWorker();
  // An incoming collection replaces stored data as a unit. The repository keeps writes fenced
  // until this menu state has caught up; an old tab or changing scope must never save stale S.
  // The loads below take time (flag and skin images), and the menu stays usable meanwhile. What the player changes in
  // that window is refused by the fence, so it is read against a copy taken here and put on top of the loaded save
  // (`carryEdits` has the rule), then saved once the fence is open. Only those edits move: the rest of S never does (#2660).
  const held = (): HeldSave => ({ profiles: S.profiles, activeId: S.profile?.id ?? null, stats: S.stats });
  const deviceSettings = (): string => JSON.stringify({ ...collectSettings(), inputPreferences: null });
  onAccountCollectionChange(async reason => {
    if (reason !== 'incoming') { replaceQuestCollection(); prepareCollectionReload(); location.reload(); return false; }
    if (!accountCloud || !menuReady()) return false;
    const { scope, epoch } = accountCloud.view;
    const base = holdSave(held()), baseInputs = structuredClone(S.inputPreferences), baseSettings = deviceSettings();
    const profiles = await repo.loadProfiles();
    const [settings, collection, nextStreaks] = await Promise.all([
      repo.loadSettings(collectSettings()),
      loadAccountCollection(repo, profiles, { activeFallback: 'first', statsFailure: 'throw', skinParts: 'stored' }),
      Promise.all([...DIFF.keys()].map(async level => [level, await repo.loadStreak(level)] as const)),
    ]);
    await collection.ready;
    const stats = collection.stats;   // always loaded here (`statsFailure: 'throw'`); never the held stats, which are one side of the merge
    if (!stats || scope !== accountCloud.view.scope || epoch !== accountCloud.view.epoch || !menuReady()) return false;
    const edits = carryEdits(base, held(), { profiles: collection.profiles, activeId: collection.profile?.id ?? null, stats });
    const inputEdits = carryInputEdits(baseInputs, S.inputPreferences, settings?.inputPreferences ?? S.inputPreferences, collection.profiles.map(p => p.id));
    const settingsEdited = deviceSettings() !== baseSettings;
    replaceQuestCollection();
    S.profiles = collection.profiles;
    S.profile = collection.profiles.find(p => p.id === edits.activeId) ?? collection.profile;
    S.stats = stats;
    dropClosedMatches();   // the records of profiles that this collection does not hold have no owner to continue them (#2407)
    for (const [level, value] of nextStreaks) streaks[level] = value;
    if (settings) S.inputPreferences = settings.inputPreferences;
    S.coopProf[0] = resolveActiveRef(S.coopProf[0], S.profile?.id ?? null);
    tournamentSetup.syncProfiles();
    applyProfileToPlayer1(); refreshProfileButton(); applyColors(false);
    refreshAccountViews();
    syncBoard();
    // Account hydration releases its write fence after this callback returns; the carried edits are saved behind it.
    // A save that still fails shows the usual notice and stays in memory only.
    setTimeout(() => {
      activateQuestProfile();
      if (edits.profiles) saveProfile();
      for (const id of edits.stats) saveStatsOf(id);
      for (const id of inputEdits) reportSave(repo.setInputSelection(id, S.inputPreferences.choices[inputKey(id)] ?? []));
      if (settingsEdited) void saveSettings();
    }, 0);
    return true;
  });
  // Identity resolves in the background: play never waits, but guest uploads must wait so a
  // returning account or an email fragment cannot lose an existing device-cloud candidate.
  // The invite link code goes out after the cloud start: a first-visit guest only has its device key then.
  void startAccount().then(() => (inputsReady?.ok !== false ? startCloud().then(sendReferral) : undefined)).catch(() => {
    // Unknown identity leaves cloud paused. The account screen exposes retry; local play continues.
  });
}
