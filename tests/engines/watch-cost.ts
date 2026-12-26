import type { ClientMsg } from '@wobble/shared/protocol';
import { createWatchBudget, createWatchStream } from '../../src/app/online/watch-stream';
import { CUSTOM_DEFAULT } from '../../src/config/rules';
import type { WatchLog } from '../../src/game/online-match';
import { replayCursor, type FramePair } from '../../src/sim/replay';
import type { InputFrame } from '../../src/sim/types';
import { encodeInputBody, inputFrames } from '../../src/storage/input-body';
import { scripted } from './online-experience';

/** `WATCH_PART_TICKS`; files in tests/engines take only types from the shared package. */
const PART_TICKS = 600;

/** Finger play that never rests, the largest stream measured for the design; `scripted` is keyboard play. */
const finger = (side: 0 | 1) => (t: number): InputFrame => ({ ...scripted(side)(t), axis: 0, left: false, right: false, dragX: 100 + side * 400 + Math.round(120 * Math.sin((t + side * 9) / 17)) });
const log = (ticks: number, touch: boolean): FramePair[] => {
  const [a, b] = ([0, 1] as const).map(side => (touch ? finger(side) : scripted(side)));
  return Array.from({ length: ticks }, (_, t) => [a!(t), b!(t)]);
};

/** Milliseconds of main-thread work per second of play for each player's stream, and the text it sends. The digest runs off the main thread. */
export async function watchCost(seconds: number, touch: boolean) {
  const frames = log(seconds * 60, touch), out: { side: number; msPerSecond: number; bytesPerSecond: number; messages: number }[] = [];
  for (const side of [0, 1] as const) {
    const sent: string[] = [];
    let ticks = 0, now = 0;
    const asked = { t: 'watch', key: 'k', on: true, as: side ? 'check' : 'inputs', from: 0 } as const;
    const stream = createWatchStream({ side, force: null, asked: () => asked, now: () => now, account: () => null, budget: createWatchBudget(() => now), later: () => {}, claim: () => {}, send: (m: ClientMsg) => { sent.push(JSON.stringify(m)); },
      head: () => ({ seed: 1, sim: 7, rules: {} as never, daytime: 'noon', seasons: [], looks: [] as never }) });
    const state: WatchLog = { get ticks() { return ticks; }, ended: false, score: [0, 0], frames: (from, to) => frames.slice(from, to), sum: () => 1 };
    const from = performance.now();
    for (; ticks < frames.length; now += 1000 / 60) { ticks++; stream.step(state); }
    const ms = performance.now() - from;
    await new Promise(resolve => setTimeout(resolve, 200));
    out.push({ side, msPerSecond: ms / seconds, bytesPerSecond: sent.reduce((n, s) => n + s.length, 0) / seconds, messages: sent.length });
  }
  return out;
}

/** Time a spectator's device needs to read and compute a match of `ticks` ticks, as parts from the server. */
export function watchCatchUp(ticks: number, touch: boolean): { ms: number; ticks: number; bytes: number } {
  const frames = log(ticks, touch), parts: { n: number; body: string }[] = [];
  for (let at = 0; at < ticks; at += PART_TICKS) { const part = frames.slice(at, at + PART_TICKS); parts.push({ n: part.length, body: encodeInputBody(part) }); }
  const wire = parts.map(p => JSON.stringify(p));
  const from = performance.now();
  // Long enough that no game over ends it early.
  const cursor = replayCursor({ seed: 7, rules: { mode: 'online', turbo: false, setsMode: 5, custom: { ...CUSTOM_DEFAULT, on: true, sets: 5, points: 99 } } },
    (function* () { for (const raw of wire) { const p = JSON.parse(raw) as { n: number; body: string }; yield* inputFrames(p.body, p.n); } })());
  cursor.advance(Infinity);
  return { ms: performance.now() - from, ticks: cursor.ticks, bytes: wire.reduce((n, s) => n + s.length, 0) };
}
