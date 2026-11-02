import { COLOR_NAMES, COLORS, type ColorName } from '../data/colors';
import { levelFor } from '../profile/economy';
import type { Channel } from '../net/channel';
import type { HandshakeResult } from '../net/handshake';
import { createLockstep } from '../net/lockstep';
import type { Cosmetics } from '../net/protocol';
import { createRunner } from '../net/runner';
import { checksumMatch } from '../sim/checksum';
import { newMatchState, restartMatch } from '../sim/match';
import { seededRng } from '../sim/rng';
import type { MatchState, Side } from '../sim/types';
import type { Profile } from '../storage/types';
import { resetCamera } from './camera';
import { handleSimEvents } from './effects-bridge';
import { resetFaces } from './faces';
import { showZoom } from './hud-state';
import { applyCustomRules, matchConfig, resetMatchHud } from './session';
import { assignOnlineSkins } from './skins';
import type { AppState, Session } from './state';

/** Ticks between two checksum checkpoints; with the 2–8 tick delay a forged frame is flagged well inside 60 ticks. */
export const CHECKSUM_EVERY = 30;
const CHECKPOINTS_KEPT = 40;

const isColor = (c: string): c is ColorName => Object.prototype.hasOwnProperty.call(COLORS, c);
const firstFree = (taken: ColorName): ColorName => COLOR_NAMES.find(c => c !== taken) as ColorName;

/** `[host, guest]` colours: the host keeps its own; the guest too, unless it is equal or unknown, then the first free one in `COLORS` order. */
export function onlineColors(c: readonly [Pick<Cosmetics, 'color'>, Pick<Cosmetics, 'color'>]): [ColorName, ColorName] {
  const host = isColor(c[0].color) ? c[0].color : COLOR_NAMES[0];
  const guest = isColor(c[1].color) && c[1].color !== host ? c[1].color : firstFree(host);
  return [host, guest];
}

/** Which profile plays on `side`: only the one on this device, the opponent's belongs to their own statistics. */
export function onlineProfileAt(s: Pick<Session, 'online' | 'profile'>, side: number): Profile | null {
  return s.online.side === side ? s.profile : null;
}

/** Overwrites `target` with `src`, keeping every object and array identity (consumers hold `blobs`, `ball`, `trail`, ...). */
function assignInPlace(target: unknown, src: unknown): void {
  const t = target as Record<string, unknown>, f = src as Record<string, unknown>;
  if (Array.isArray(f)) (t as unknown as unknown[]).length = f.length;
  for (const k of Object.keys(f)) {
    const a = t[k], b = f[k];
    if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) assignInPlace(a, b);
    else t[k] = b;
  }
}

/**
 * Puts every simulation field into the state of a fresh `newMatchState`, so what the menu, an earlier match or a bot
 * left behind (frame, autoRestart, ball.ang, bot targets, ...) cannot make two peers start from different states.
 * Colours and names stay: they are no part of the checksum and are set right after.
 */
export function resetSimState(m: MatchState): void {
  const [a, b] = m.blobs;
  assignInPlace(m, newMatchState([[a.color, a.light], [b.color, b.light]], [a.name, b.name]));
}

export interface OnlineStart { result: HandshakeResult; side: Side; channel: Channel }

/**
 * Starts the lockstep match of a finished handshake. Rules, seed, colours, skins, names and ball style all come from
 * `result`, nothing from the local settings or `mathRng`, so both sides build the same sim and show each other's looks.
 */
export function startOnline(app: AppState, { result, side, channel }: OnlineStart): void {
  const s = app.session, o = s.online;
  o.runner?.dispose();
  if (s.mode !== 'online') o.prevMode = s.mode;
  s.mode = 'online';
  o.side = side;
  o.rules = { ...result.rules, mode: 'online', custom: { ...result.rules.custom } };
  o.cosmetics = [structuredClone(result.cosmetics[0]), structuredClone(result.cosmetics[1])];
  o.phase = 'playing'; o.endReason = null; o.message = ''; o.settleAt = null; o.held = [];
  o.rng = seededRng(result.seed);
  o.checkpoints.clear();

  resetMatchHud(app); applyCustomRules(app);
  const colors = onlineColors(o.cosmetics);
  for (const i of [0, 1] as const) { s.resolvedColor[i] = colors[i]; [s.match.blobs[i].color, s.match.blobs[i].light] = COLORS[colors[i]]; }
  resetFaces(s.faces); resetCamera(s.camera);
  const cfg = matchConfig(app);
  resetSimState(s.match);
  restartMatch(s.match, cfg, o.rng);
  assignOnlineSkins(app);
  const mine = s.profile;
  s.playerLevels = [null, null];
  if (mine) s.playerLevels[side] = levelFor(s.stats[mine.id]?.xp ?? 0);
  s.lastAwards = [null, null];
  s.ballStyle = result.ballStyle;
  showZoom(s.hud, '3', '#ffffff');

  o.runner = createRunner({
    match: s.match, cfg, rng: o.rng, channel,
    lockstep: createLockstep({ side, delay: result.delay, checksumEvery: CHECKSUM_EVERY }),
    sampleLocal: () => o.tickDeps!.controls()[0],   // set by tickOnline before every runner tick
    frozen: () => s.match.phase === 'over',
    onEvents: events => {
      const tick = o.runner!.ticks - 1;
      if ((tick + 1) % CHECKSUM_EVERY === 0) {
        o.checkpoints.set(tick, checksumMatch(s.match));
        o.checkpoints.delete(tick - CHECKSUM_EVERY * CHECKPOINTS_KEPT);
      }
      // The result counts only once the checkpoint after the deciding tick agrees on both sides (`tickOnline`), so the
      // game-over event waits: it records the statistics.
      if (events.some(e => e.kind === 'gameOver')) {
        const t = o.runner!.ticks - 1;
        o.settleAt = Math.ceil((t + 1) / CHECKSUM_EVERY) * CHECKSUM_EVERY - 1;
      }
      o.held.push(...events.filter(e => e.kind === 'gameOver'));
      handleSimEvents(events.filter(e => e.kind !== 'gameOver'), o.tickDeps!.sinks);
    },
    onDesync: tick => {
      if (o.phase !== 'playing') return;   // a late checksum after the result was settled is no news
      o.phase = 'ended'; o.endReason = 'desync'; o.held = [];
      o.message = `Die Spielstände weichen ab (Tick ${tick}). Das Match wurde beendet.`;
    },
  });
}

/** Back to the local game: stops listening, restores the mode from before. The channel is the caller's to close. */
export function leaveOnline(app: AppState): void {
  const s = app.session, o = s.online;
  o.runner?.dispose();
  o.runner = null; o.rng = null; o.tickDeps = null; o.settleAt = null; o.held = [];
  o.phase = 'idle';
  if (s.mode === 'online') s.mode = o.prevMode;
}
