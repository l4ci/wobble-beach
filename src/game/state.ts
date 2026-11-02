import { CUSTOM_DEFAULT, type GameMode, type RuleInputs } from '../config/rules';
import { BALL_R0, DEFAULT_MAX_TOUCHES } from '../config/constants';
import { COLORS, type ColorName } from '../data/colors';
import { randomName } from '../data/names';
import type { Daytime } from '../data/daytime';
import { createFxState, type FxState } from '../fx/state';
import { createHud, type HudState } from './hud-state';
import type { FaceState } from './faces';
import { newMatchState } from '../sim/match';
import type { SimEvent } from '../sim/events';
import type { Cosmetics } from '../net/protocol';
import type { Runner } from '../net/runner';
import type { Rng, SeededRng } from '../sim/rng';
import type { MatchState, Phase, Side } from '../sim/types';
import { defaultSkinRef } from '../storage/skin';
import { createCameraState, type CameraState } from './camera';
import { defaultSettings } from '../storage/settings-codec';
import type { Settings, SkinRef, Profile, ProfileStats, Streak } from '../storage/types';
import type { GameAwardView } from '../profile/economy';
import { newTournament, type Tournament } from '../tournament/model';
import type { TickDeps } from './session';

/** `idle` = no online match; `ended` = over or aborted, `endReason` says which. */
export type OnlinePhase = 'idle' | 'playing' | 'ended';
export type OnlineEnd = 'over' | 'desync';
/** Before the match: `waiting` = host has a room and waits for a guest, `connecting` = link or handshake under way, `found` = both sides know each other. */
export type OnlineConnPhase = 'idle' | 'waiting' | 'connecting' | 'found' | 'failed';
/** `no-direct` = timeout or ICE, `version` = the builds differ, `closed` = the other side left, `other` = anything else. */
export type OnlineFailure = 'not-found' | 'full' | 'no-direct' | 'version' | 'closed' | 'other';

/** The way to the other side (app/online-service.ts); the screens `online-lobby` and `online-status` show it. */
export interface OnlineConn {
  phase: OnlineConnPhase;
  role: 'host' | 'guest' | null;
  /** Room code; '' until the server made the room. */
  code: string;
  error: OnlineFailure | null;
  /** Type of the local ICE candidate in use (`PairType`), null until known. */
  pairType: string | null;
  /** After a match: whether this side asked for a rematch (the other side's ask only shows as the start). */
  rematch: { mine: boolean };
}

/**
 * Online match (game/online.ts). Created once, mutated in place. The handshake rules live here and never touch the
 * local `turbo`/`setsMode`/`custom`/`level`, so the local settings survive the match (`rules()` reads this in mode 'online').
 */
export interface OnlineState {
  /** The side this device plays on the net (0 = host). Its own controls always drive side 0 locally, `controls()[0]`. */
  side: Side;
  rules: RuleInputs;
  /** `[host, guest]`, as in `HandshakeResult`. */
  cosmetics: [Cosmetics, Cosmetics];
  phase: OnlinePhase;
  endReason: OnlineEnd | null;
  /** What to tell the player when the match ended abnormally; '' otherwise. */
  message: string;
  /** Mode to return to; 'online' is never saved (settings). */
  prevMode: GameMode;
  /** Simulation rng of the running match: seeded from the handshake, never `mathRng`. */
  rng: SeededRng | null;
  runner: Runner | null;
  /** The host's tick wiring of the current tick: the runner samples and reports through it. */
  tickDeps: TickDeps | null;
  /** First checkpoint tick at or after the tick the sim reached `over`, null before. The result counts once the checkpoints up to it agree. */
  settleAt: number | null;
  /** Events of the deciding tick held back until the result is verified (game over → statistics). */
  held: SimEvent[];
  conn: OnlineConn;
  /** Checksums of the last checkpoints (tick → sum) of the running match; the debug hook compares them across peers. */
  checkpoints: Map<number, number>;
}

export function createOnlineState(): OnlineState {
  const cos = (): Cosmetics => ({ name: '', color: 'Orange', skin: { ...defaultSkinRef() } });
  return {
    side: 0, rules: { mode: 'online', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 }, cosmetics: [cos(), cos()],
    phase: 'idle', endReason: null, message: '', prevMode: 'bot', rng: null, runner: null, tickDeps: null, settleAt: null, held: [],
    conn: { phase: 'idle', role: null, code: '', error: null, pairType: null, rematch: { mine: false } },
    checkpoints: new Map(),
  };
}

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
  online: OnlineState;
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
    online: createOnlineState(),
  };
  return { session, ui: { menuMode: 'start', tiltDenied: false } };
}
