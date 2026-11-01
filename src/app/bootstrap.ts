import { DIFF } from '../config/difficulty';
import * as G from '../game/session';
import { startLoop } from '../game/loop';
import { applySettings } from '../game/settings-store';
import { newPlayerStats } from '../tournament/model';
import { view, resize } from '../render/view';
import { drawFpsOverlay } from '../render/hud';
import { audio } from '../audio/context';
import { updateProfileButton } from '../ui/screens/profile';
import { resolveActiveRef } from '../profile/player-slots';
import { app, S, canvas, ctx, fx, streaks, tour, repo, applyColors, resetPositions } from './host';
import { collectSettings, saveProfile } from './persistence';
import { profileById, applyProfileToPlayer1, levelOf } from './profile-service';
import { step, draw, menu, tournamentSetup } from './wiring';

/**
 * Bootstrap order (spec 6.9). Module evaluation has already done the synchronous part of step 3/4
 * (state creation, random names, render assets GLITTER/CLOUDS/sandTex, screen mounts, input listeners; see host.ts, wiring.ts).
 * The statement order below is the observable order of the former app.js and must not change.
 */
export async function boot(): Promise<void> {
  try { await bootSteps(); } catch (e) { reportBootFailure(e); }
}

/** Fehlergrenze: Konsole für Entwickler, sichtbarer Hinweis für Spieler. Sonst bliebe die Seite ohne Menü und ohne Meldung stehen. */
function reportBootFailure(e: unknown): void {
  console.error('Wobble Beach: Start fehlgeschlagen', e);
  const box = document.createElement('div');
  box.id = 'boot-error';
  box.setAttribute('role', 'alert');
  box.textContent = `Wobble Beach konnte nicht starten. Bitte Seite neu laden. (${e instanceof Error ? e.message : String(e)})`;
  Object.assign(box.style, { position: 'fixed', inset: '0', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px', textAlign: 'center', background: '#1d2340', color: '#fff', font: '600 18px system-ui, sans-serif', zIndex: '9999' });
  document.body.append(box);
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
  if (S.profile) { applyProfileToPlayer1(); updateProfileButton(S.profile, levelOf(S.profile)); }
  // 3. Render-Assets und Audio sind beim Modul-Laden entstanden (host.ts); Audio initialisiert lazy beim ersten Ton
  // 4. Farben, Startmenü (Screens sind in wiring.ts gemountet)
  applyColors(true);
  menu.openMenu('start');
  // 5. Skalierung, Startpositionen, Schrift, Schleife
  resize(canvas);
  resetPositions();
  if (document.fonts && document.fonts.load) document.fonts.load('64px "Luckiest Guy"').catch(() => {});
  startLoop(step, draw, () => G.speedFactor(app), ({ fpsShown, frameMs }) => { if (fx.fps) drawFpsOverlay(ctx, view, fpsShown, frameMs); });
}
