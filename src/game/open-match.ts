import { eventForWeek, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import { CLASSIC_PAIR } from '../config/bot-personality';
import { COLORS, type ColorName } from '../data/colors';
import { DEFAULT_BALL } from '../data/balls';
import type { Daytime } from '../data/daytime';
import { levelFor, shownEconomy } from '../profile/economy';
import { checksumMatch } from '../sim/checksum';
import { hasIntent } from '../sim/input-intent';
import { replayCursor, type FramePair } from '../sim/replay';
import type { SeededRng } from '../sim/rng';
import { copyMatch } from '../sim/snapshot';
import { isMatchRunning } from '../sim/phase-class';
import type { MatchState, Side } from '../sim/types';
import { decodeReplay, type ReplayDoc } from '../storage/replay-codec';
import type { OpenMatchVariant } from '../storage/open-match';
import { careerOpponent } from '../data/career';
import { ReplayRecorder } from './replay-recorder';
import { applyCustomRules, resetMatchHud } from './match-rules';
import { resetFaces } from './faces';
import { resetCamera } from './camera';
import { clearReason, clearZoom } from './hud-state';
import { playtestLevel } from './playtest';
import { teamMatch } from './team-match';
import type { RunRival } from './run-match';
import type { AppState, MatchVariant } from './state';
import type { Profile } from '../config/types';

/**
 * Continue a started bot match after a reload (#2407). The sim is deterministic, so a match is its seed, its rules and the inputs so
 * far: `snapshotOpenMatch` takes them as a replay document (written at the start, at each point end, at each pause and when the match
 * is left), `rebuildMatch` plays them again to the exact tick and `adoptOpenMatch` puts that match into the session, on the pause screen.
 */

/** What the game hands the host to keep: the replay as far as played, and what a replay does not hold. */
export interface OpenMatchSnapshot {
  replay: ReplayDoc;
  variant: OpenMatchVariant | null;
  daytime: Daytime;
  weekendFactor: number;
  bot: { name: string; skin: { id: string; parts: string[] } } | null;
  /** The id of the server ticket the match plays on; null without one. */
  ticketId: string | null;
}
export interface OpenMatchSink {
  /** Keeps the match; may refuse (a full store), then the match just cannot be continued. */
  write(snapshot: OpenMatchSnapshot): void;
  /** The match ended, was given up or was left for good: nothing is open any more. */
  clear(): void;
}

const variantOf = (v: MatchVariant | null): OpenMatchVariant | null => !v || v.kind === 'playtest' || v.kind === 'team' ? null   // never kept (`keepOpenMatch`)
  : v.kind === 'run' ? { kind: 'run', seed: v.seed, step: v.rules.step, ...(v.again && { again: true }) }
  : v.kind === 'career' ? { kind: 'career', opponent: v.opponent }
    : { kind: 'event', weekId: v.event.weekId, catalogVersion: v.event.catalogVersion, eventId: v.event.eventId, level: v.level };

/**
 * The open match as it stands, or null when there is none to keep: only a local match against a bot that records (free, career or
 * weekly event) in a running or paused phase, never the attract match, a team match (#3000), a result or a given-up match.
 */
export function snapshotOpenMatch(app: AppState): OpenMatchSnapshot | null {
  const s = app.session, m = s.match;
  const phase = m.phase === 'paused' ? s.pausedFrom : m.phase;
  if (s.mode !== 'bot' || s.attract || teamMatch(s) || s.giveUp || !s.replayRecorder || phase === null || !isMatchRunning(phase)) return null;
  const bot = s.botIdentities[1];
  return {
    replay: s.replayRecorder.snapshot(m, phase), variant: variantOf(s.matchVariant), daytime: s.daytime, weekendFactor: s.weekendFactor,
    bot: bot ? { name: bot.name, skin: { id: bot.skin.id, parts: [...bot.skin.parts] } } : null, ticketId: s.ticketLog?.id ?? null,
  };
}
/** Keeps the open match now; a failed snapshot never interrupts the match. */
export function keepOpenMatch(app: AppState, sink: Pick<OpenMatchSink, 'write'> | undefined): void {
  if (!sink || playtestLevel(app.session) !== null) return;   // a playtest's rules may be gone tomorrow (#2982)
  try { const snapshot = snapshotOpenMatch(app); if (snapshot) sink.write(snapshot); }
  catch (error) { console.warn('Open match was not kept', error); }
}

/** A match played again to the tick it was stored at. */
export interface RebuiltMatch { state: MatchState; rng: SeededRng; frames: FramePair[] }
/** Ticks played between two turns of the event loop: a typical match is 36,000 ticks, the largest 648,000. */
export const REBUILD_CHUNK = 6_000;

/**
 * Plays the stored match again from its seed and rules. Null when it cannot be rebuilt: the log ends in a game over, or the state
 * it reaches is not the one that was stored (`finalChecksum`), which means this build does not play that match as the one that started it.
 * `turn` hands control back between chunks, so the page stays responsive; `progress` reports the ticks played so far.
 */
export async function rebuildMatch(doc: ReplayDoc, turn: () => Promise<void>, progress?: (played: number, total: number) => void): Promise<RebuiltMatch | null> {
  let log;
  try { log = decodeReplay(doc); } catch { return null; }
  const frames = [...log.frames], cursor = replayCursor(log, frames[Symbol.iterator]());
  while (cursor.ticks < frames.length) {
    const done = cursor.advance(REBUILD_CHUNK);
    if (done) { if (done.winner !== null) return null; break; }
    progress?.(cursor.ticks, frames.length);
    await turn();
  }
  if (cursor.ticks !== frames.length || (checksumMatch(cursor.state) >>> 0) !== doc.finalChecksum) return null;
  return { state: cursor.state, rng: cursor.rng, frames };
}

/** What `adoptOpenMatch` needs besides the rebuilt match. */
export interface AdoptDeps {
  profileOf(side: Side): Profile | null;
  serverEconomy?(profileId: string): { gold: number; xp: number } | null;
  /** The host records replays (`SessionDeps.replay`): the continued match records on. */
  records: boolean;
  openMenu(kind: 'pause'): void;
}

/**
 * Puts a rebuilt match into the session on the pause screen: the match continues at the exact stored tick when the player resumes,
 * like a return from a pause; the open rally is not restarted. Rules come from the stored match (`resumedRules`), looks from its
 * replay document; effects, faces and the camera start fresh. The recorder and the ticket log take up where they stopped, so the
 * match ends with the same replay and the same upload as one that was never interrupted.
 */
export function adoptOpenMatch(app: AppState, deps: AdoptDeps, doc: ReplayDoc, rebuilt: RebuiltMatch, variant: OpenMatchVariant | null, extra: { daytime: Daytime; weekendFactor: number; bot: OpenMatchSnapshot['bot']; /** Of a match of a Bonus Run. */ rival?: RunRival | null; ticketId: string | null }): void {
  const s = app.session, blobs = s.match.blobs, running = rebuilt.state.phase;
  s.mode = 'bot'; s.attract = null; s.giveUp = null;
  s.matchVariant = variant === null ? null : variant.kind === 'career' && careerOpponent(variant.opponent) ? { kind: 'career', opponent: variant.opponent }
    : variant.kind === 'event' ? { kind: 'event', event: eventForWeek(variant.weekId) as WeeklyEventDescriptor, level: variant.level }
      : variant.kind === 'run' && extra.rival && doc.rules.run ? { kind: 'run', seed: variant.seed, again: variant.again, rules: doc.rules.run, rival: extra.rival } : null;
  s.resumedRules = structuredClone(doc.rules);
  s.resumedSeasons = [...(doc.scenery?.seasons ?? [])];
  s.personality = doc.rules.personality ?? CLASSIC_PAIR;
  copyMatch(s.match, rebuilt.state);
  for (const i of [0, 1] as const) {
    blobs[i].color = doc.colors[i][0]; blobs[i].light = doc.colors[i][1]; blobs[i].name = doc.names[i];
    s.skins[i] = { id: doc.skins[i].id, parts: [...doc.skins[i].parts] };
    s.resolvedColor[i] = (Object.keys(COLORS) as ColorName[]).find(k => COLORS[k][0] === doc.colors[i][0]) ?? null;
    s.ballBySide[i] = doc.ballBySide?.[i] ?? DEFAULT_BALL;
    const p = deps.profileOf(i);
    s.playerLevels[i] = p ? levelFor(shownEconomy(deps.serverEconomy?.(p.id), s.stats[p.id]).xp) : null;
    s.playerCountries[i] = p ? p.country : null;
    s.inputSeen[i] = rebuilt.frames.some(f => hasIntent(f[i]));
  }
  s.botIdentities = [null, extra.bot ? { name: extra.bot.name, skin: { id: extra.bot.skin.id, parts: [...extra.bot.skin.parts] } } : null];
  s.botsPrepared = false;
  s.weekendFactor = extra.weekendFactor; s.daytime = extra.daytime;
  // The arena and the lights of the later sets were chosen at the start (a random arena from the seed, a career opponent's home arena):
  // the replay document holds them. A record from before arenas has none, which plays as the original beach with the stored light.
  s.arena = doc.scenery?.arena;
  s.setDaytimes = doc.scenery ? [doc.scenery.daytime, ...(doc.scenery.later ?? [])] : [extra.daytime];
  s.matchIdentity++; s.lastAwards = [null, null]; s.botWatchRecordedSeconds = 0;
  s.localRng = rebuilt.rng;
  s.replayRecorder = deps.records ? ReplayRecorder.resume(doc, rebuilt.rng) : null;
  s.ticketLog = extra.ticketId ? { id: extra.ticketId, frames: rebuilt.frames.map(([a, b]) => [{ ...a }, { ...b }]) } : null;
  resetMatchHud(app); applyCustomRules(app);
  resetFaces(s.faces); resetCamera(s.camera); clearZoom(s.hud); clearReason(s.hud);
  s.pausedFrom = running; s.match.phase = 'paused';
  deps.openMenu('pause');
}
