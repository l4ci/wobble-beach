import { describe, expect, it } from 'vitest';
import { RECONNECT_MS, SCORELESS_ABANDON_MS } from '../../../src/config/net';
import { CATCH_UP, SLOWDOWN } from '../../../src/net/clock-align';
import { DROP_AT_MS, dropoutMatch, type Dropout } from './dropout-model';
import { RESEND_MAX_MS } from './resending-link';

/** #2968: does a match recover by itself when the path of one player was bad for seconds and nobody pauses? */
const WHO = ['both', 'host', 'guest'] as const, GAPS_MS = [2000, 5000, 15_000, 28_000] as const;
const CASES = ([1, 0.9] as const).flatMap(loss => WHO.flatMap(who => GAPS_MS.map(gapMs => ({ loss, who, gapMs }))));
const seconds = (ms: number) => +(ms / 1000).toFixed(1);

describe('a match after a dropout without a pause', () => {
  it.each(CASES)('loss $loss from $who for $gapMs ms: both run again after one resend wait and are in step at most 2 s later', c => {
    const r = dropoutMatch({ ...c, align: true }), runsAgain = Math.max(...r.smoothAfterMs);
    expect(r.stallsBefore).toEqual([0, 0]);
    expect(runsAgain).toBeLessThanOrEqual(RESEND_MAX_MS + 200);   // the browser's own wait, no message can shorten it
    expect(r.inStepAfterMs - runsAgain).toBeLessThanOrEqual(2000);
    expect(r.peers.filter(p => p.slowMs.has(1 - CATCH_UP)).length).toBeLessThanOrEqual(1);   // no swing: the other side never has to catch up
    expect(Math.abs(r.after.apart)).toBeLessThanOrEqual(1);
  });

  // #2972 review: after a new link the host can hear inputs while it still waits for the guest to answer, and is held once more after them.
  it.each([0, 70, 140, 210])('over a new link, the guest cut off %i ms after the host, both are in step at most 2 s after play runs again', guestLaterMs => {
    const r = dropoutMatch({ gapMs: 6000, loss: 1, who: 'host', guestLaterMs, relinkAfterMs: 6000, align: true });
    expect(r.peers.map(p => p.phases.map(x => x.phase))).toEqual([['playing', 'reconnecting', 'playing'], ['playing', 'reconnecting', 'playing']]);
    expect(r.inStepAfterMs - Math.max(...r.smoothAfterMs)).toBeLessThanOrEqual(2000);
    for (const p of r.peers) expect(p.slowMs.get(1 - CATCH_UP) ?? 0).toBeLessThanOrEqual(3000);
  });

  it.each(CASES)('loss $loss from $who for $gapMs ms, the host pauses meanwhile: in step at most 2 s after play runs again', c => {
    const r = dropoutMatch({ ...c, align: true, pauseUntilAfterMs: 0 });
    expect(r.inStepAfterMs - Math.max(...r.smoothAfterMs)).toBeLessThanOrEqual(2000);
  });

  // The way swings by up to 40 ms and one packet in a hundred is lost; every run has the start of a match in it.
  it.each([20, 60, 120].flatMap(rttMs => [0, 40].flatMap(jitterMs => [false, true].flatMap(turbo => [0, 0.01].map(strayLoss => ({ rttMs, jitterMs, turbo, strayLoss }))))))(
    'without a dropout nobody runs more than 2 % slower: $rttMs ms, up to $jitterMs ms more, Turbo $turbo, stray loss $strayLoss', c => {
      for (const seed of [1, 2]) for (const p of dropoutMatch({ ...c, seed, gapMs: 0, loss: 0, who: 'both', align: true }).peers)
        expect([...p.slowMs.keys()].filter(pace => pace < 1 - SLOWDOWN)).toEqual([]);
    });

  it('switched off, nobody runs slower after a dropout', () => {
    for (const p of dropoutMatch({ gapMs: 5000, loss: 1, who: 'guest', align: false }).peers) expect([...p.slowMs]).toEqual([]);
  });

  it.each(CASES)('loss $loss from $who for $gapMs ms: the match ends with one agreed result and one log', c => {
    const [host, guest] = dropoutMatch({ ...c, align: true, points: 5 }).finish();
    expect(host).toMatchObject({ end: 'over', afterDropout: true });
    expect(host!.sum).toBeDefined();
    expect(guest).toEqual(host);
  });

  it('a link that stays lost shows the notice at once and ends the match after the same time as before', () => {
    const lost = 4000, r = dropoutMatch({ gapMs: 200_000, loss: 1, who: 'both', align: true, linkLostAfterMs: lost });
    for (const p of r.peers) {
      const at = (phase: string) => p.phases.find(x => x.phase === phase)!.at - DROP_AT_MS - lost;
      expect(at('reconnecting')).toBeLessThan(50);
      const wait = p.app.session.match.score.some(n => n > 0) ? RECONNECT_MS : SCORELESS_ABANDON_MS;
      expect(Math.abs(at('ended') - wait)).toBeLessThan(50);
      expect(p.o.endReason).toBe('disconnected');
    }
  });

  // The figures of the PR table: WB_EXPERIENCE=1 pnpm exec vitest run tests/unit/net/dropout.test.ts --disable-console-intercept
  it.runIf(process.env.WB_EXPERIENCE)('measures the table', () => {
    const ways: Record<string, Partial<Dropout>> = { on: { align: true }, off: { align: false }, pause: { align: true, pauseUntilAfterMs: 0 } };
    for (const rttMs of [60, 180]) for (const c of CASES) {
      const cells = Object.entries(ways).map(([name, way]) => { const r = dropoutMatch({ align: true, ...c, rttMs, ...way }); return `${name} ${seconds(Math.max(...r.smoothAfterMs))} / ${seconds(r.inStepAfterMs)}`; });
      console.info(`[#2968] ${rttMs} ms, loss ${c.loss}, ${c.who}, ${c.gapMs / 1000} s: ${cells.join(', ')}`);
    }
  }, 120_000);
});
