import { BALL_G0, BALL_R0, BLOB_G0, BLOB_G_HOLD0, DEFAULT_MAX_TOUCHES, GROUND, NET_TOP, TOUCHES_UNLIMITED, TICK_HZ } from './constants';

// Eigener Modus (Lokal Coop, Bot, Turnier und Online): Regeln frei wählbar
export interface CustomRules { on: boolean; speed: number; sets: number; points: number; deuce: boolean; gravity: number; ball: number; touches: number; net: number; bounce: number; blob: number; golden: boolean; time: number; catchup: boolean; speedup: boolean; jump: number }
export type GameMode = 'bot' | '2p' | 'bots' | 'tournament' | 'online';
export interface RuleInputs { mode: GameMode; custom: CustomRules; turbo: boolean; setsMode: 1 | 3 | 5 }

/** Wählbare Werte des Eigenen Modus (die UI hängt nur Beschriftungen an). */
export const CUSTOM_CHOICES = {
  speed: [0.75, 1, 1.25, 1.5],
  sets: [1, 3, 5],
  points: [5, 10, 15, 21, 25],
  deuce: [true, false],
  gravity: [1, 0.55, 1.4],
  ball: [1, 1.6, 0.7],
  touches: [1, 2, 3, TOUCHES_UNLIMITED],
  /** Factors on the net height (#1691), the speed the ball keeps at a contact (#1692) and the wobble size (#1693). */
  net: [1, 0.7, 1.3],
  bounce: [1, 0.8, 1.2],
  blob: [1, 0.75, 1.35],
  /** One point decides a set (#1694); seconds of play per set, 0 = no limit (#1695); the leader runs slower (#1696). */
  golden: [false, true],
  time: [0, 60, 90, 120],
  catchup: [false, true],
  /** Each touch of a rally speeds the ball up (#1697); factor on the take-off speed of a jump (#1698). */
  speedup: [false, true],
  jump: [1, 0.75, 1.25],
} as const;

export const CUSTOM_DEFAULT: CustomRules = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1 };
/** True when custom rules can end a set before the points target: golden point (#1694) or a time limit (#1695). Such a match is short. */
export function endsSetsEarly(custom: Partial<Pick<CustomRules, 'on' | 'golden' | 'time'>>): boolean { return !!custom.on && (!!custom.golden || !!custom.time); }
/** A Custom tournament pays first-place gold and counts for tournament achievements from this points target on (#1667 D1); never with golden point or a time limit. */
export const PRIZE_MIN_POINTS = 15;
/**
 * True when the podium of a tournament played by `custom` pays first-place gold and counts as a tournament win (#1667 D1): false
 * only for Custom on below `PRIZE_MIN_POINTS` or with rules that end sets early. The one rule of the client award, the client registration, the setup's hint (D2)
 * and the server registration (`@wobble/shared/match`), so they cannot differ.
 */
export function podiumCounts(custom: Pick<CustomRules, 'on' | 'points'> & Partial<Pick<CustomRules, 'golden' | 'time'>>): boolean {
  return !custom.on || (custom.points >= PRIZE_MIN_POINTS && !endsSetsEarly(custom));
}
/** True when `r` differs from the default rules in any field other than `on` (the play-time choice that counts for house rules). */
export function customDiffers(r: CustomRules): boolean {
  return (Object.keys(CUSTOM_DEFAULT) as (keyof CustomRules)[]).some(k => k !== 'on' && r[k] !== CUSTOM_DEFAULT[k]);
}
/** The rule fields a match plays by, as rule inputs and the server's ticket rules both carry them. */
export type PlayRules = Pick<RuleInputs, 'custom' | 'turbo' | 'setsMode'>;
/**
 * True when `a` and `b` play by the same rules: turbo, sets mode and every custom field (`Object.is`, so -0 and NaN count as
 * values; a field a stored ticket lacks counts as its default). The one rule comparison of tickets and the handshake (#1599): a new rule field is compared here or nowhere.
 */
export function samePlayRules(a: PlayRules, b: PlayRules): boolean {
  return a.turbo === b.turbo && a.setsMode === b.setsMode
    && (Object.keys(CUSTOM_DEFAULT) as (keyof CustomRules)[]).every(k => Object.is(a.custom[k] ?? CUSTOM_DEFAULT[k], b.custom[k] ?? CUSTOM_DEFAULT[k]));
}
/** Quick match: normal speed, one set, no custom mode. */
export const QUICK_RULES: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } };

/** Bot level of an online match: only bots read it, so any fixed value keeps both sides' `MatchConfig` equal. */
export const ONLINE_LEVEL = 1;

export function customOn(r: RuleInputs): boolean { return (r.mode === '2p' || r.mode === 'online' || r.mode === 'bot' || r.mode === 'tournament') && r.custom.on; }
export function speedFactor(r: RuleInputs): number { return customOn(r) ? r.custom.speed : (r.turbo ? 1.25 : 1); }
/** Punkte bis zum Satzgewinn; aus `turbo` abgeleitet, nie gespeichert. */
export function targetScore(turbo: boolean): number { return turbo ? 10 : 15; }
export function goldenOn(r: RuleInputs): boolean { return customOn(r) && !!r.custom.golden; }
export function effTarget(r: RuleInputs): number { return goldenOn(r) ? 1 : customOn(r) ? r.custom.points : targetScore(r.turbo); }
export function effSets(r: RuleInputs): number { return customOn(r) ? r.custom.sets : r.setsMode; }
export function effDeuce(r: RuleInputs): boolean { return goldenOn(r) ? false : customOn(r) ? r.custom.deuce : true; }
/** Ticks of play per set (#1695); 0 = no limit. */
export function timeLimitTicks(r: RuleInputs): number { return customOn(r) ? (r.custom.time ?? 0) * TICK_HZ : 0; }
export function catchUpOn(r: RuleInputs): boolean { return customOn(r) && !!r.custom.catchup; }
export function speedUpOn(r: RuleInputs): boolean { return customOn(r) && !!r.custom.speedup; }
export function jumpK(r: RuleInputs): number { return customOn(r) ? r.custom.jump ?? 1 : 1; }
export function gravK(r: RuleInputs): number { return customOn(r) ? r.custom.gravity : 1; }
export function ballG(r: RuleInputs): number { return BALL_G0 * gravK(r); }
export function blobG(r: RuleInputs, hold: boolean): number { return (hold ? BLOB_G_HOLD0 : BLOB_G0) * gravK(r); }
export function effBallR(r: RuleInputs): number { return BALL_R0 * (customOn(r) ? r.custom.ball : 1); }
// `??` and `!!`: rules recorded before #1691 to #1698 (replays, tickets, fixtures) lack these fields and play as the default.
export function netTop(r: RuleInputs): number { return GROUND - Math.round((GROUND - NET_TOP) * (customOn(r) ? r.custom.net ?? 1 : 1)); }
export function bounceK(r: RuleInputs): number { return customOn(r) ? r.custom.bounce ?? 1 : 1; }
export function blobK(r: RuleInputs): number { return customOn(r) ? r.custom.blob ?? 1 : 1; }
export function effMaxTouches(r: RuleInputs): number { return customOn(r) ? r.custom.touches : DEFAULT_MAX_TOUCHES; }

/** Existing zoom entrance, followed by four seconds of stable text at the played speed. */
export const SET_BREAK_ENTRANCE_TICKS = 30;
export const SET_BREAK_READ_SECONDS = 4;
export function setBreakTicks(r: RuleInputs): number {
  return SET_BREAK_ENTRANCE_TICKS + Math.ceil(SET_BREAK_READ_SECONDS * TICK_HZ * speedFactor(r));
}
