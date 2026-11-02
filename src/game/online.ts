import { COLOR_NAMES, COLORS, type ColorName } from '../data/colors';
import { levelFor } from '../profile/economy';
import type { Channel } from '../net/channel';
import type { HandshakeResult } from '../net/handshake';
import { createLockstep } from '../net/lockstep';
import type { Cosmetics } from '../net/protocol';
import { createRunner } from '../net/runner';
import { restartMatch } from '../sim/match';
import { seededRng } from '../sim/rng';
import type { Side } from '../sim/types';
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
  o.phase = 'playing'; o.endReason = null; o.message = '';
  o.rng = seededRng(result.seed);

  resetMatchHud(app); applyCustomRules(app);
  const colors = onlineColors(o.cosmetics);
  for (const i of [0, 1] as const) { s.resolvedColor[i] = colors[i]; [s.match.blobs[i].color, s.match.blobs[i].light] = COLORS[colors[i]]; }
  resetFaces(s.faces); resetCamera(s.camera);
  const cfg = matchConfig(app);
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
    onEvents: events => handleSimEvents(events, o.tickDeps!.sinks),
    onDesync: tick => {
      if (o.phase !== 'playing') return;   // a late checksum after a normal end is no news
      o.phase = 'ended'; o.endReason = 'desync';
      o.message = `Die Spielstände weichen ab (Tick ${tick}). Das Match wurde beendet.`;
    },
  });
}

/** Back to the local game: stops listening, restores the mode from before. The channel is the caller's to close. */
export function leaveOnline(app: AppState): void {
  const s = app.session, o = s.online;
  o.runner?.dispose();
  o.runner = null; o.rng = null; o.tickDeps = null;
  o.phase = 'idle';
  if (s.mode === 'online') s.mode = o.prevMode;
}
