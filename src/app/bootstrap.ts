import { hasFine, hasCoarse, hasTilt } from '../ui/context';
import { DIFF } from '../config/difficulty';
import * as G from '../game/session';
import { startLoop } from '../game/loop';
import { applySettings } from '../game/settings-store';
import { newPlayerStats } from '../tournament/model';
import { view, resize } from '../render/view';
import { drawFpsOverlay } from '../render/hud';
import { audio } from '../audio/context';
import { resolveActiveRef } from '../profile/player-slots';
import { app, S, canvas, ctx, fx, streaks, tour, repo, startCloud, applyColors, resetPositions } from './host';
import { collectSettings, saveProfile } from './persistence';
import { profileById, applyProfileToPlayer1, refreshProfileButton } from './profile-service';
import { applyDocumentLanguage, applyLanguage } from './language';
import { reportBootFailure } from './boot-error';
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
  applyLanguage(null);
  applyDocumentLanguage();
  const { step, draw, menu, tournamentSetup, openRoomLink } = wireApp();
  // 1. Repository, settings/profiles/stats/tour players/streaks laden, Migrationen (in loadProfiles/loadSettings)
  const inputsReady = await repo.initializeInputs?.({ hasFine, hasCoarse, hasTilt });
  const [st, tp, prof] = await Promise.all([repo.loadSettings(collectSettings()), repo.loadTourPlayers(), repo.loadProfiles()]);
  for (const l of DIFF.keys()) streaks[l] = await repo.loadStreak(l);
  if (st) applySettings(app, st, audio);
  applyLanguage(S.lang);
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
  if (document.fonts && document.fonts.load) document.fonts.load('64px "Luckiest Guy"').catch(() => {});
  startLoop(step, draw, () => G.speedFactor(app), ({ fpsShown, frameMs }) => { if (fx.fps) drawFpsOverlay(ctx(), view, fpsShown, frameMs); });
  // 6. Cloud-Sicherung im Hintergrund: der Start wartet nicht darauf, Fehler bleiben im Repository.
  if (inputsReady?.ok !== false) void startCloud();
}
