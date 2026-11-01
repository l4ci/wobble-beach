import { CUSTOM_DEFAULT, type CustomRules, type GameMode } from '../config/rules';
import { BALL_R0, DEFAULT_MAX_TOUCHES } from '../config/constants';
import { COLORS, type ColorName } from '../data/colors';
import { randomName } from '../data/names';
import { createFxState, type FxState } from '../fx/state';
import type { HudState } from '../render/hud';
import type { FaceState } from './faces';
import { newMatchState } from '../sim/match';
import type { Rng } from '../sim/rng';
import type { MatchState, Phase } from '../sim/types';
import { defaultSkinRef } from '../storage/skin';
import type { Device, SkinRef, FxFlags, Profile, ProfileRef, ProfileStats, Streak } from '../storage/types';
import { newTournament, type Tournament } from '../tournament/model';

/**
 * All mutable game state. Objects/arrays held by screens, render and input (`match`, `fxState`, `hud`, `tour`,
 * `devs`, `playerNames`, `fx`, `streaks`, `resolvedColor`) are created once and only mutated in place.
 * Reassignable fields (`custom`, `coopProf`, `profiles`, `profile`, ...) must be read live from `app.session`.
 */
export interface Session {
  mode: GameMode;
  setsMode: 1 | 3;
  turbo: boolean;
  level: number;
  targetScore: number;
  vibration: boolean;
  custom: CustomRules;
  devs: [Device, Device];
  playerNames: [string, string];
  /** Spielerlevel je Seite, bei newGame aus dem Profil der Seite gesetzt; null = Gast oder Bot. */
  playerLevels: [number | null, number | null];
  coopProf: [ProfileRef, ProfileRef];
  playerColor: ColorName | 'random';
  botColorChoice: ColorName | 'random';
  resolvedColor: [ColorName | null, ColorName | null];
  ballChoice: number | 'random';
  ballStyle: number;
  /** Legacy globals BALL_R / MAX_TOUCHES, set by applyCustomRules(). */
  ballR: number;
  maxTouches: number;
  fx: FxFlags;
  pausedFrom: Phase | null;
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
}

export interface UiState { menuMode: 'start' | 'pause' }

export interface AppState { session: Session; ui: UiState }

export interface AppInit {
  rng: Rng;
  /** Number of selectable ball styles (render/ball-styles). */
  ballStyleCount: number;
}

export function createAppState({ rng, ballStyleCount }: AppInit): AppState {
  const rand = () => rng.next();
  const session: Session = {
    mode: 'bot',
    setsMode: 1,
    turbo: false,   // Turbo: 25 % schneller, Satz nur bis 10
    level: 1,
    targetScore: 15,
    vibration: true,
    custom: Object.assign({}, CUSTOM_DEFAULT),
    devs: ['auto', 'arrows'],   // Eingabegerät je Spieler: auto | mouse | wasd | arrows | touch
    playerNames: [randomName(rand), randomName(rand)],   // Zufällige, nerdige Spielernamen
    playerLevels: [null, null],
    coopProf: ['__active', null],   // Lokal Coop: Profil-IDs je Seite (null = freier Name)
    playerColor: 'Orange',
    botColorChoice: 'random',
    resolvedColor: [null, null],
    ballChoice: 'random',   // 'random' oder Index
    ballStyle: Math.floor(rng.next() * ballStyleCount),
    ballR: BALL_R0,
    maxTouches: DEFAULT_MAX_TOUCHES,
    fx: { gimmicks: true, clouds: true, sun: true, sea: true, shadows: true, particles: true, fps: false },   // Anzeige-Optionen
    pausedFrom: null,
    streaks: {},   // Siegesserie je Level; bei boot() aus dem Repository gefüllt, damit der Render-Pfad synchron liest
    tour: newTournament('single'),
    profile: null,
    profiles: [],
    stats: {},
    // Match-Zustand (Physik, Regeln, Bots) lebt in src/sim; Deko-Zustand (Partikel, Konfetti, ...) in src/fx
    match: newMatchState([[COLORS.Orange[0], COLORS.Orange[1]], [COLORS.Blau[0], COLORS.Blau[1]]], ['Du', 'Bot']),
    fxState: createFxState(),
    hud: { message: '', msgTimer: 0, reason: '', reasonTimer: 0, scoreFx: null, zoomFx: null },
    faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }],
    skins: [defaultSkinRef(), defaultSkinRef()],
  };
  return { session, ui: { menuMode: 'start' } };
}
