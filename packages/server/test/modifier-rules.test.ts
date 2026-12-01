import { describe, expect, it } from 'vitest';
import { RANKED_RULES, type MatchTicketRequest } from '@wobble/shared';
import { storedRules } from '../src/routes/matches';

/** The ticket rules of the modifiers (#1691 to #1696). */
const request = (custom: Record<string, unknown>): MatchTicketRequest =>
  ({ mode: 'online', rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...RANKED_RULES.custom, on: true, ...custom } } }) as unknown as MatchTicketRequest;

describe('modifier ticket rules', () => {
  it('keeps allowed choices and refuses any other value', () => {
    expect(storedRules(request({ net: 1.3, bounce: 0.8, blob: 0.75 }))?.custom).toMatchObject({ net: 1.3, bounce: 0.8, blob: 0.75 });
    for (const bad of [{ net: 2 }, { bounce: 0 }, { blob: -1 }]) expect(storedRules(request(bad))).toBeNull();
  });
  it('reads a request from before the modifiers as the default', () => {
    expect(storedRules(request({ net: undefined, bounce: undefined, blob: undefined }))?.custom).toMatchObject({ net: 1, bounce: 1, blob: 1 });
  });
});

describe('golden point, time limit and catch-up in ticket rules (#1694, #1695, #1696)', () => {
  it('keeps allowed choices and refuses any other value', () => {
    expect(storedRules(request({ golden: true, time: 90, catchup: true }))?.custom).toMatchObject({ golden: true, time: 90, catchup: true });
    for (const bad of [{ golden: 1 }, { time: 30 }, { catchup: 'on' }]) expect(storedRules(request(bad))).toBeNull();
  });
  it('reads a request from before them as the default', () => {
    expect(storedRules(request({ golden: undefined, time: undefined, catchup: undefined }))?.custom).toMatchObject({ golden: false, time: 0, catchup: false });
  });
});

describe('speed-up rally and jump power in ticket rules (#1697, #1698)', () => {
  it('keeps allowed choices and refuses any other value', () => {
    expect(storedRules(request({ speedup: true, jump: 1.25 }))?.custom).toMatchObject({ speedup: true, jump: 1.25 });
    for (const bad of [{ speedup: 1 }, { jump: 0 }, { jump: 2 }]) expect(storedRules(request(bad))).toBeNull();
  });
  it('reads a request from before them as the default', () => {
    expect(storedRules(request({ speedup: undefined, jump: undefined }))?.custom).toMatchObject({ speedup: false, jump: 1 });
  });
});
