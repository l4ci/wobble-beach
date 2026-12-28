import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { delayFor, guestHandshake, hostHandshake, type HandshakeResult } from '../../../src/net/handshake';
import type { Cosmetics } from '../../../src/net/protocol';
import { seededRng } from '../../../src/sim/rng';
import { speedOf, type ExperienceScenario } from '../../engines/online-experience';
import { fakeLink } from './fake-channel';
import { modelExperience } from './experience-model';
import { lossyLink } from './lossy-link';

/** #2930: the input delay of a match, from the handshake that chooses it to the corrections it leaves. */
const tickMs = (turbo: boolean) => 1000 / 60 / speedOf(turbo);
const COSMETICS: Cosmetics = { name: 'Player', color: '#ff7a1a', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null };
const hello = { build: 'aaa', seed: 1, daytime: 'dusk', seasons: ['winter'], cosmetics: COSMETICS } as const;
const rules = (turbo: boolean) => ({ mode: 'online' as const, turbo, setsMode: 5 as const, custom: CUSTOM_DEFAULT });

/** What the host chooses when its five pings take these times. */
async function chosen(rtts: readonly number[], turbo = false): Promise<number> {
  const link = fakeLink({ seed: 1, minLatency: 1, maxLatency: 1, jitter: 0, duplicate: 0 });
  let now = 0, pongs = 0;
  link.ends[0].onMessage(m => { if (m.t === 'pong') now += rtts[pongs++]!; });   // ahead of the host's own listener
  const host = hostHandshake({ ...hello, channel: link.ends[0], rules: rules(turbo), now: () => now });
  guestHandshake({ ...hello, channel: link.ends[1] });
  for (let i = 0; i < 40; i++) link.advance();
  return (await host.result).delay;
}

/** The handshake over the link of the match model, on its 1 ms clock: `rttMs` in the mean, each way up to `jitterMs` longer than its shortest. */
async function negotiated(rttMs: number, jitterMs: number, turbo: boolean, seed: number): Promise<HandshakeResult> {
  const noise = seededRng(seed + 500);
  let now = 0;
  const link = lossyLink({ seed: 1, loss: 0, latency: () => (rttMs - jitterMs) / 2 + noise.next() * jitterMs, rto: 250 });
  const host = hostHandshake({ ...hello, channel: link.ends[0], rules: rules(turbo), now: () => now });
  guestHandshake({ ...hello, channel: link.ends[1] });
  while (now < 2000) { now++; link.advance(); }
  return host.result;
}

function play(rttMs: number, jitterMs: number, turbo: boolean, delays: readonly number[], seconds: number) {
  const way = (rttMs - jitterMs) / 2, link: ExperienceScenario = { name: `${rttMs} ms`, oneWayMs: [way, way], burstsMs: [], hitchesMs: [] };
  const runs = delays.map((delay, i) => modelExperience(link, turbo, { apart: true, align: true, finger: true, jitterMs, delay, seconds, phase: i * 63, screenOffsetMs: i * (1000 / 60) / delays.length }));
  const minutes = runs.length * seconds / 60;
  return ([0, 1] as const).map(side => {
    const of = runs.map(r => r.results[side]!), inputs = of.flatMap(r => r.inputMs);
    return {
      corrections: Math.round(of.reduce((n, r) => n + r.net.corrections, 0) / minutes),
      largestPx: Math.round(Math.max(0, ...of.flatMap(r => [...r.ballPx, ...r.playerPx]))),
      inputMs: +(inputs.reduce((a, b) => a + b, 0) / inputs.length).toFixed(1),
      stalls: of.reduce((n, r) => n + r.stallMs.length, 0),
    };
  });
}

describe('input delay of a match (#2930)', () => {
  it.each([[30, 2], [50, 2], [80, 3], [100, 4]])('a steady link of %i ms keeps its %i ticks', async (rtt, ticks) => {
    expect(await chosen([rtt, rtt, rtt, rtt, rtt])).toBe(ticks);
  });
  it.each([[50, 3], [80, 4]])('a link of %i ms whose round trip varies gets %i ticks', async (rtt, ticks) => {
    expect(await chosen([rtt - 3, rtt, rtt + 2, rtt - 1, rtt + 3])).toBe(ticks);
  });
  it('one slow answer is no variation', async () => {
    expect(await chosen([80, 80, 400, 80, 80])).toBe(3);
  });
  it('spares 16 ms at most, so a short link never gets a second tick more, and never more than four ticks', async () => {
    expect(await chosen([20, 60, 30, 80, 25])).toBe(2);
    expect(await chosen([100, 300, 200, 500, 150])).toBe(4);
    for (const turbo of [false, true]) for (let rtt = 0; rtt <= 300; rtt++) {
      const steady = delayFor(rtt, tickMs(turbo)), varied = delayFor(rtt, tickMs(turbo), 1000);
      expect(varied - steady, `${rtt} ms`).toBeGreaterThanOrEqual(0);
      expect(varied - steady, `${rtt} ms`).toBeLessThanOrEqual(1);
      expect(varied).toBeLessThanOrEqual(4);
    }
  });

  it.each([50, 80])('at %i ms with 5 ms of variation each way, the corrections of both sides fall by at least 80 %%', async rtt => {
    const today = delayFor(rtt, tickMs(false)), seeds = [0, 1, 2, 3, 4, 5];
    const delays = await Promise.all(seeds.map(async seed => (await negotiated(rtt, 5, false, seed)).delay));
    const before = play(rtt, 5, false, seeds.map(() => today), 3), after = play(rtt, 5, false, delays, 3);
    const sum = (sides: typeof before) => sides[0]!.corrections + sides[1]!.corrections;
    expect(sum(before)).toBeGreaterThan(100);
    expect(sum(after)).toBeLessThanOrEqual(sum(before) * 0.2);
    for (const side of [0, 1] as const) expect(after[side]!.corrections).toBeLessThanOrEqual(before[side]!.corrections);
  });

  // The figures of docs/online-latency.md: WB_EXPERIENCE=1 pnpm exec vitest run tests/unit/net/input-delay.test.ts --disable-console-intercept
  it.runIf(process.env.WB_EXPERIENCE)('measures the table', async () => {
    for (const turbo of [false, true]) for (const rtt of [30, 50, 80, 100]) for (const jitterMs of [0, 2, 5, 10]) {
      const delays: number[] = [];
      for (let seed = 0; seed < 24; seed++) delays.push((await negotiated(rtt, jitterMs, turbo, seed)).delay);
      const [host, guest] = play(rtt, jitterMs, turbo, delays, 30);
      console.info(`[#2930] ${JSON.stringify({ rtt, turbo, jitterMs, delays: [2, 3, 4].map(d => delays.filter(x => x === d).length), host, guest })}`);
    }
  }, 300_000);
});
