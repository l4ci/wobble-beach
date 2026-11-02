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
import { reportBootFailure } from './boot-error';
import { step, draw, menu, tournamentSetup } from './wiring';

/**
 * Bootstrap order (spec 6.9). Module evaluation has already done the synchronous part of step 3/4
 * (state creation, random names, render assets GLITTER/CLOUDS/sandTex, screen mounts, input listeners; see host.ts, wiring.ts).
 * The statement order below is the observable order of the former app.js and must not change.
 */
export async function boot(): Promise<void> {
  try { await bootSteps(); } catch (e) { reportBootFailure(e); }
}

async function bootSteps(): Promise<void> {
  // 1. Repository, settings/profiles/stats/tour players/streaks laden, Migrationen (in loadProfiles/loadSettings)
  const [st, tp, prof] = await Promise.all([repo.loadSettings(collectSettings()), repo.loadTourPlayers(), repo.loadProfiles()]);
  for (const l of DIFF.keys()) streaks[l] = await repo.loadStreak(l);
  if (st) applySettings(app, st, audio);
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
  // 4. Farben, Startmenü (Screens sind in wiring.ts gemountet)
  applyColors(true);
  menu.openMenu('start');
  // 5. Skalierung, Startpositionen, Schrift, Schleife
  resize(canvas);
  resetPositions();
  if (document.fonts && document.fonts.load) document.fonts.load('64px "Luckiest Guy"').catch(() => {});
  startLoop(step, draw, () => G.speedFactor(app), ({ fpsShown, frameMs }) => { if (fx.fps) drawFpsOverlay(ctx, view, fpsShown, frameMs); });
  // 6. Cloud-Sicherung im Hintergrund: der Start wartet nicht darauf, Fehler bleiben im Repository.
  void startCloud();
}
