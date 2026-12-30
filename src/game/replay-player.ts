import { daytimeAtSet, type Daytime } from '../data/daytime';
import { checksumMatch } from '../sim/checksum';
import { configFromRules, type PlaceFrames, type ReplayHead } from '../sim/replay';
import { newMatchState, restartMatch, stepMatch } from '../sim/match';
import { seededRng } from '../sim/rng';
import { matchPointSides } from '../sim/rules';
import { touchLimit } from '../sim/side';
import { snapshotMatch, restoreMatch, type MatchSnapshot } from '../sim/snapshot';
import type { MatchConfig } from '../sim/types';
import type { SimEvent } from '../sim/events';
import { readReplay, type ReplayDoc } from '../storage/replay-codec';
import { createHud, syncPendingZoom, tickHud, type HudState } from './hud-state';
import { tickFaces, type Faces } from './faces';
import { handleSimEvents, type EffectSinks } from './effects-bridge';
import { replayLost } from './match-rules';

const INTERVAL = 300;
const withoutOwnSide = ({ ownSide: _sharer, ...doc }: ReplayDoc): ReplayDoc => doc;
interface Keyframe { tick: number; match: MatchSnapshot; rng: number; hud: HudState; faces: Faces }

/** What the renderer shows of a match that is not the one of this device: a replay or a running match of others (`live-player.ts`). An isolated simulation: no session, persistence, rewards or live game callbacks. */
export abstract class MatchPlayer {
  doc: ReplayDoc | null = null;
  match = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);
  hud = createHud();
  faces: Faces = [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }];
  tick = 0;
  playing = false;
  /** A running match, which only goes forward; false: a replay with a timeline. */
  abstract readonly live: boolean;
  abstract readonly length: number;
  protected rng = seededRng(0);
  protected config: MatchConfig | null = null;
  private setDaytimes: Daytime[] = [];
  get daytime(): Daytime | undefined { return this.setDaytimes.length ? daytimeAtSet(this.setDaytimes, this.match) : undefined; }

  /** One tick for the screen; `matchPoint` is called in the tick that shows MATCHPOINT. */
  abstract advance(events?: (events: readonly SimEvent[]) => void, matchPoint?: () => void): void;
  abstract dispose(): void;
  protected abstract frame(tick: number): PlaceFrames;
  /** The match before its first tick. */
  protected begin(doc: ReplayDoc, head: ReplayHead): void {
    this.doc = doc;
    this.setDaytimes = doc.scenery ? [doc.scenery.daytime, ...(doc.scenery.later ?? [])] : [];
    this.rng = seededRng(doc.seed); this.tick = 0; this.hud = createHud(); this.faces = structuredClone(doc.faces);
    if (head.rules.team) this.faces.push({ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 });
    this.match = newMatchState(doc.colors, doc.names); this.match.frame = doc.initialFrame ?? 0;
    this.config = configFromRules(head.rules, doc.names);
    restartMatch(this.match, this.config, this.rng);
    doc.mates?.forEach((mate, side) => { const b = this.match.blobs[side + 2]; if (b) [b.color, b.light] = mate.color; });
  }
  protected runTick(matchPoint?: () => void): readonly SimEvent[] {
    const doc = this.doc!;
    if (tickHud(this.hud)) matchPoint?.();
    tickFaces(this.faces);
    const events = stepMatch(this.match, this.config!, this.frame(this.tick), this.rng);
    this.tick++;
    if (events.length) this.showEvents(events, doc, matchPoint);
    syncPendingZoom(this.hud, this.match.phase, this.match.timer);
    return events;
  }
  /** The match as the win and loss callouts read it. */
  protected lossDoc(doc: ReplayDoc): ReplayDoc { return doc; }
  private showEvents(events: readonly SimEvent[], doc: ReplayDoc, matchPoint: () => void = () => {}): void {
    const noop = () => {};
    // Only presentation sinks exist here. Live callbacks cannot be passed to the player.
    const sinks: EffectSinks = { hud: this.hud, faces: this.faces, mode: () => doc.rules.mode, rand: () => 0, lost: winner => replayLost(this.lossDoc(doc), winner),
      maxTouches: side => touchLimit(this.config!, side), nameOf: i => doc.names[i], blobColor: i => this.match.blobs[i]!.color, matchPoint: () => matchPointSides(this.match, this.config!).length > 0,
      hitSound: noop, wallSound: noop, netSound: noop, jumpSound: noop, landSound: noop, sandSound: noop, pointSound: noop, matchEndSound: noop, matchPointSound: matchPoint, countdownSound: noop, serveSound: noop,
      buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop,
      onGameOver: noop, onNextSet: noop, onMatchRestarted: noop, onTournamentDue: noop };
    handleSimEvents(events, sinks);
  }
}

/** Plays a stored match, with keyframes to move in it. */
export class ReplayPlayer extends MatchPlayer {
  readonly live = false;
  private shared = false;
  private ready = false;
  private disposed = false;
  private frames: PlaceFrames[] = [];
  private keys: Keyframe[] = [];
  constructor(private readonly yieldFrame: () => Promise<void> = async () => {}) { super(); }
  get length(): number { return this.doc?.length ?? 0; }
  get marks(): ReplayDoc['marks'] { return this.doc?.marks ?? []; }

  /**
   * Reads and plays the match once in pieces of `INTERVAL` ticks, with a frame of the screen between them. Rejects when the match does not end in the recorded state (#3152).
   * `shared`: the own side is the player who shared the replay, so the callouts ignore it (#2887). The end sound still follows `doc.ownSide`.
   */
  async load(doc: ReplayDoc, shared = false): Promise<void> {
    this.shared = shared;
    this.ready = false; this.playing = false; this.disposed = false;
    const { head, frames } = readReplay<PlaceFrames>(doc);
    this.frames = [];
    this.begin(structuredClone(doc), head);
    this.keys = []; this.capture();
    for (const frame of frames) {
      this.frames.push(frame);
      this.runTick();
      if (this.tick % INTERVAL === 0 || this.tick === this.length) {
        this.capture(); await this.yieldFrame();
        if (this.disposed) return;
      }
    }
    if (checksumMatch(this.match) !== doc.finalChecksum) throw new Error('Replay checksum mismatch');
    this.ready = true; this.seek(0);
  }
  play(): void { if (!this.ready) return; if (this.tick === this.length) this.seek(0); this.playing = this.length > 0; }
  pause(): void { this.playing = false; }
  dispose(): void { this.disposed = true; this.ready = false; this.pause(); }
  seek(target: number): void {
    if (!this.ready || !Number.isFinite(target)) return;
    target = Math.max(0, Math.min(this.length, Math.floor(target)));
    const key = this.keys[Math.floor(target / INTERVAL)]!;
    restoreMatch(this.match, key.match); this.rng.seek(key.rng); this.tick = key.tick;
    this.hud = structuredClone(key.hud); this.faces = structuredClone(key.faces);
    while (this.tick < target) this.runTick();
    if (this.tick === this.length) this.pause();
  }
  step(n: number): void { this.seek(this.tick + n); }
  advance(events?: (events: readonly SimEvent[]) => void, matchPoint?: () => void): void {
    if (!this.playing) return;
    const emitted = this.runTick(matchPoint);
    events?.(emitted);
    if (this.tick === this.length) this.pause();
  }
  private capture(): void {
    this.keys.push({ tick: this.tick, match: snapshotMatch(this.match), rng: this.rng.state(), hud: structuredClone(this.hud), faces: structuredClone(this.faces) });
  }
  protected frame(tick: number): PlaceFrames { return this.frames[tick]!; }
  protected override lossDoc(doc: ReplayDoc): ReplayDoc { return this.shared ? withoutOwnSide(doc) : doc; }
}
