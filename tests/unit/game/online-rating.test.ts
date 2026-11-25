import { describe, expect, it, vi } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { onlineMatch, type OnlineVerify } from '../../../src/game/online-match';
import { createAppState } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import type { HandshakeResult } from '../../../src/net/handshake';
import type { Cosmetics } from '../../../src/net/protocol';
import { fakeLink } from '../net/fake-channel';

// #1424: the rating outcome of a ticket's seat lands on the match it belongs to, and on no later one.
const RULES: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } };
const cos = (name: string): Cosmetics => ({ name, color: 'Orange', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
const hs: HandshakeResult = { rules: RULES, seed: 4242, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [cos('A'), cos('B')] };
const seat = (): OnlineVerify => ({ confirmed: vi.fn(), idle: vi.fn(), ended: vi.fn() });
const RATED = { kind: 'rated', before: 1000, after: 1012, provisional: false } as const;

function start(app: ReturnType<typeof createAppState>, verify?: OnlineVerify) {
  const link = fakeLink({ seed: 1 });
  onlineMatch(app).start({ result: hs, side: 0, channel: link.ends[0], build: 'b', ...(verify ? { verify } : {}) });
}

describe('the rating outcome of the online state', () => {
  it('is null at the start of a match and holds the seat\'s outcome once it reports', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) }), s = seat();
    start(app, s);
    expect(onlineMatch(app).view().rating).toBeNull();
    onlineMatch(app).rate(s, RATED);
    expect(onlineMatch(app).view().rating).toEqual(RATED);
  });

  it('a seat of an earlier match lands nowhere once a new match started, and the new match starts clean', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) }), old = seat(), next = seat();
    start(app, old);
    onlineMatch(app).rate(old, RATED);
    start(app, next);
    expect(onlineMatch(app).view().rating).toBeNull();
    onlineMatch(app).rate(old, { kind: 'unrated' });
    expect(onlineMatch(app).view().rating).toBeNull();
    onlineMatch(app).rate(next, { kind: 'unknown' });
    expect(onlineMatch(app).view().rating).toEqual({ kind: 'unknown' });
  });

  it('a match with no seat takes no outcome', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) });
    start(app);
    onlineMatch(app).rate(seat(), RATED);
    expect(onlineMatch(app).view().rating).toBeNull();
  });

  it('#1449: says whether the outcome landed, so only the running or last match hands its rating on', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) }), old = seat(), next = seat();
    start(app, old);
    expect(onlineMatch(app).rate(old, RATED)).toBe(true);
    start(app, next);
    expect(onlineMatch(app).rate(old, RATED)).toBe(false);
    expect(onlineMatch(app).rate(next, RATED)).toBe(true);
  });
});
