import { describe, expect, it } from 'vitest';
import { RANKED_RULES, type MatchTicketRequest } from '@wobble/shared';
import { storedRules } from '../src/routes/matches';

/** The ticket rules of the modifiers net height, bounce and wobble size (#1691, #1692, #1693). */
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
