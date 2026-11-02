import { CUSTOM_DEFAULT, type CustomRules, type GameMode } from '../config/rules';
import { BALL_R0, DEFAULT_MAX_TOUCHES } from '../config/constants';
import { COLORS, type ColorName } from '../data/colors';
import { randomName } from '../data/names';
import type { Daytime } from '../data/daytime';
import { createFxState, type FxState } from '../fx/state';
import { createHud, type HudState } from './hud-state';
import type { FaceState } from './faces';
import { newMatchState } from '../sim/match';
import type { Rng } from '../sim/rng';
import type { MatchState, Phase } from '../sim/types';
import { defaultSkinRef } from '../storage/skin';
import { createCameraState, type CameraState } from './camera';
import { defaultSettings } from '../storage/settings-codec';
import type { Settings, SkinRef, Profile, ProfileStats, Streak } from '../storage/types';
import type { GameAwardView } from '../profile/economy';
import { newTournament, type Tournament } from '../tournament/model';

/**
 * All mutable game state. Objects/arrays held by screens, render and input (`match`, `fxState`, `hud`, `tour`,
 * `devs`, `playerNames`, `fx`, `streaks`, `resolvedColor`) are created once and only mutated in place.
 * Reassignable fields (`custom`, `coopProf`, `profiles`, `profile`, ...) must be read live from `app.session`.
 */
export interface Session extends Omit<Settings, 'muted' | 'tourFormat'> {
  // Die gespeicherten Felder kommen aus `Settings`; `muted` lebt im Audio-Modul, `tourFormat` auf `tour` (D28).
  /** Spielerlevel je Seite, bei newGame aus dem Profil der Seite gesetzt; null = Gast oder Bot. Nicht gespeichert. */
  playerLevels: [number | null, number | null];
  /** Award des letzten Spiels je Seite für das Game-Over-Overlay; null = Seite ohne Profil/Award. Pro Spiel ein NEUES Tupel (Referenzvergleich). Nicht gespeichert. */
  lastAwards: [GameAwardView | null, GameAwardView | null];
  resolvedColor: [ColorName | null, ColorName | null];
  ballStyle: number;
  /** Legacy globals BALL_R / MAX_TOUCHES, set by applyCustomRules(). */
  ballR: number;
  maxTouches: number;
  pausedFrom: Phase | null;
  /** Tageszeit des laufenden Satzes; Mittag (Legacy-Optik) in Menü und Setup. Nicht gespeichert. */
  daytime: Daytime;
  /** Test-Hook (`__wbDebug.pinDaytime`): feste Tageszeit statt Zufall. Nicht gespeichert. */
  daytimePin: Daytime | null;
  streaks: Record<number, Streak>;
  tour: Tournament;
  profile: Profile | null;
  profiles: Profile[];
  /** Statistik je Profil-ID; bei boot() aus dem Repository gefüllt. */
  stats: Record<string, ProfileStats>;
  match: MatchState;
  fxState: FxState;
  hud: HudState;
  /** Blob face per side, derived from sim events (effects-bridge). Mutated in place. */
  faces: [FaceState, FaceState];
  /** Skin per side, assigned at game start from the side's profile (game/skins). Mutated in place. */
  skins: [SkinRef, SkinRef];
  /** Kamera (Ziel, Ist, Tween); der Loop schreibt sie fort, `app/` kopiert den Ist-Wert vor dem Zeichnen nach `view`. Nur das Menü nutzt sie. */
  camera: CameraState;
}

export interface UiState { menuMode: 'start' | 'pause'; /** Neigungs-Berechtigung verweigert (iOS): jede Geräteübernahme und -anzeige löst 'tilt' zu 'touch' auf. Nicht gespeichert. */ tiltDenied: boolean }

export interface AppState { session: Session; ui: UiState }

export interface AppInit {
  rng: Rng;
  /** Number of selectable ball styles (render/ball-styles). */
  ballStyleCount: number;
}

export function createAppState({ rng, ballStyleCount }: AppInit): AppState {
  const rand = () => rng.next();
  const { muted: _muted, tourFormat, ...saved } = defaultSettings();   // einzige Quelle der Defaults (storage/settings-codec)
  const session: Session = {
    ...saved,
    playerNames: [randomName(rand), randomName(rand)],   // Zufällige, nerdige Spielernamen statt ''
    playerLevels: [null, null],
    lastAwards: [null, null],
    resolvedColor: [null, null],
    ballStyle: Math.floor(rng.next() * ballStyleCount),
    ballR: BALL_R0,
    maxTouches: DEFAULT_MAX_TOUCHES,
    pausedFrom: null,
    daytime: 'noon',
    daytimePin: null,
    streaks: {},   // Siegesserie je Level; bei boot() aus dem Repository gefüllt, damit der Render-Pfad synchron liest
    tour: newTournament(tourFormat),
    profile: null,
    profiles: [],
    stats: {},
    // Match-Zustand (Physik, Regeln, Bots) lebt in src/sim; Deko-Zustand (Partikel, Konfetti, ...) in src/fx
    match: newMatchState([[COLORS.Orange[0], COLORS.Orange[1]], [COLORS.Blau[0], COLORS.Blau[1]]], ['Du', 'Bot']),
    fxState: createFxState(),
    hud: createHud(),
    faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }],
    skins: [defaultSkinRef(), defaultSkinRef()],
    camera: createCameraState(),
  };
  return { session, ui: { menuMode: 'start', tiltDenied: false } };
}
