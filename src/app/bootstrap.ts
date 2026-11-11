import { speedFactor } from '../config/rules';
import { localInputCapabilities } from '../ui/device';
import { DIFF } from '../config/difficulty';
import * as G from '../game/session';
import { startLoop } from '../game/loop';
import { applySettings } from '../game/settings-store';
import { newPlayerStats } from '../tournament/model';
import { view, resize } from '../render/view';
import { drawFpsOverlay } from '../render/hud';
import { audio } from '../audio/context';
import { resolveActiveRef } from '../profile/player-slots';
import { app, S, canvas, ctx, fx, streaks, tour, repo, startCloud, accountCloud, onAccountCollectionChange, applyColors, resetPositions } from './host';
import { collectSettings, saveProfile } from './persistence';
import { setFxDefaults } from '../storage/settings-codec';
import type { FxFlags } from '../config/types';
import { profileById, applyProfileToPlayer1, refreshProfileButton } from './profile-service';
import { applyDocumentLanguage, applyLanguage, languageFromPath } from './language';
import { reportBootFailure } from './boot-error';
import { hideBootLoading } from './boot-loading';
import type { Wired } from './wiring';

/**
 * Bootstrap order (spec 6.9). Module evaluation only creates state and render assets (host.ts);
 * `wire()` mounts the screens and input listeners first, inside the error boundary.
 * The statement order below is the observable order of the former app.js and must not change.
 * `wireApp` is injected (main.ts passes `wire`), so this module imports no DOM-bound screen code.
 */
export async function boot(wireApp: () => Wired): Promise<void> {
  try { await bootSteps(wireApp); } catch (e) { reportBootFailure(e); }
}

async function bootSteps(wireApp: () => Wired): Promise<void> {
  // 0. Sprache des Browsers, bevor die Screens ihre Texte bauen; die gespeicherte Wahl folgt nach dem Laden der Einstellungen
  await applyLanguage(null, navigator.language, languageFromPath(location.pathname));
  applyDocumentLanguage();
  const { step, draw, menu, tournamentSetup, openRoomLink, startAccount, refreshAccountViews, prepareCollectionReload, fpsVisible } = wireApp();
  // 1. Repository, settings/profiles/stats/tour players/streaks laden, Migrationen (in loadProfiles/loadSettings)
  // The system's reduced-motion preference sets the ambient effects that run on their own. It is only a default:
  // every default the repository writes carries it, and an effect the player saved replaces it on load (#842).
  const calm: Partial<FxFlags> = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? { clouds: false, particles: false } : {};
  setFxDefaults(calm); Object.assign(fx, calm);
  const inputsReady = await repo.initializeInputs(localInputCapabilities());
  const [st, tp, prof] = await Promise.all([repo.loadSettings(collectSettings()), repo.loadTourPlayers(), repo.loadProfiles()]);
  for (const l of DIFF.keys()) streaks[l] = await repo.loadStreak(l);
  if (st) applySettings(app, st, audio);
  await applyLanguage(S.lang, navigator.language, languageFromPath(location.pathname));
  if (tp) tour.players = tp.map(p => Object.assign({}, p, { stats: newPlayerStats() }));
  try {
    S.profiles = prof.profiles;
    S.profile = profileById(prof.activeId);
    S.stats = Object.fromEntries(await Promise.all(S.profiles.map(async p => [p.id, await repo.loadStats(p.id)] as const)));
    if (S.profile) saveProfile();
  } catch { S.profiles = []; S.profile = null; } // legacy: corrupt profile data falls back to empty
  // 2. coopProf-Fix, Turnier-Profile abgleichen, aktives Profil auf Spieler 1 anwenden
  S.coopProf[0] = resolveActiveRef(S.coopProf[0], S.profile ? S.profile.id : null);
  tournamentSetup.syncProfiles();
  if (S.profile) { applyProfileToPlayer1(); refreshProfileButton(); }
  // 3. Render-Assets und Audio sind beim Modul-Laden entstanden (host.ts); Audio initialisiert lazy beim ersten Ton
  // 4. Farben, Startmenü (Screens sind in wire() gemountet)
  applyColors(true);
  menu.openMenu('start');
  openRoomLink();
  // 5. Skalierung, Startpositionen, Schrift, Schleife
  resize(canvas());
  resetPositions();
  // The score font is preloaded from the HTML (same origin); this starts the load for canvas text, which never triggers one by itself.
  if (document.fonts?.load) document.fonts.load('64px "Luckiest Guy"').catch(() => {});
  startLoop(step, draw, () => S.replayPlayer?.doc ? speedFactor(S.replayPlayer.doc.rules) : G.speedFactor(app), ({ fpsShown, frameMs, painted }) => { if (painted && fx.fps && fpsVisible()) drawFpsOverlay(ctx(), view, fpsShown, frameMs); },
    // tests/visual/determinism.js freezes the clock at exactly one tick per frame and sets `__frozenClock`; the app then shows the newest tick (alpha 1) so references stay put. Nothing else sets it.
    () => !(window as { __frozenClock?: boolean }).__frozenClock,
    // Menu scene: 60 draws per second at most; matches keep the display rate (maintainer decision, #827).
    () => S.match.phase === 'menu');
  hideBootLoading();
  // An incoming collection replaces stored data as a unit. The repository keeps writes fenced
  // until this menu state has caught up; an old tab or changing scope must never save stale S.
  onAccountCollectionChange(async reason => {
    if (reason !== 'incoming') { prepareCollectionReload(); location.reload(); return false; }
    const menuReady = (): boolean => S.match.phase === 'menu' && S.tour.stage !== 'running';
    if (!accountCloud || !menuReady()) return false;
    const { scope, epoch } = accountCloud.view;
    const profiles = await repo.loadProfiles();
    const [settings, stats, nextStreaks] = await Promise.all([
      repo.loadSettings(collectSettings()),
      Promise.all(profiles.profiles.map(async p => [p.id, await repo.loadStats(p.id)] as const)),
      Promise.all([...DIFF.keys()].map(async level => [level, await repo.loadStreak(level)] as const)),
    ]);
    if (scope !== accountCloud.view.scope || epoch !== accountCloud.view.epoch || !menuReady()) return false;
    S.profiles = profiles.profiles;
    S.profile = profiles.profiles.find(p => p.id === profiles.activeId) ?? profiles.profiles[0] ?? null;
    S.stats = Object.fromEntries(stats);
    for (const [level, value] of nextStreaks) streaks[level] = value;
    if (settings) S.inputPreferences = settings.inputPreferences;
    S.coopProf[0] = resolveActiveRef(S.coopProf[0], S.profile?.id ?? null);
    tournamentSetup.syncProfiles();
    applyProfileToPlayer1(); refreshProfileButton(); applyColors(false);
    refreshAccountViews();
    return true;
  });
  // Identity resolves in the background: play never waits, but guest uploads must wait so a
  // returning account or an email fragment cannot lose an existing device-cloud candidate.
  void startAccount().then(() => (inputsReady?.ok !== false ? startCloud() : undefined)).catch(() => {
    // Unknown identity leaves cloud paused. The account screen exposes retry; local play continues.
  });
}
