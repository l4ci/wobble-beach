import { describe, expect, it } from 'vitest';
import { BRACKET, BRACKET_UNPAID, RANKED, UNRATED } from '../../../src/config/match-policy';

// #1437: the ranked rules are data, chosen once per attempt. The seams that read them are tested in
// app/online-ranked (ticket, retry, failure, rematch, alternatives), game/online-match (departure, reconnect window)
// and ui/online-status (rated).
describe('match policy', () => {
  it('Ranked: the server ticket, one pairing that fails as one, no rematch, no offers, a counted 0:0 departure, a rating', () => {
    expect(RANKED).toEqual({ ticket: 'paired', retry: false, failure: 'ranked', alternatives: false, rematch: false, scorelessDepartureCounts: true, rated: true, bracket: false, pays: true });
  });

  it('rooms and quick match: an issued ticket, retries, their own failures, rematch, offers, no 0:0 departure, no rating', () => {
    expect(UNRATED).toEqual({ ticket: 'issued', retry: true, failure: 'kept', alternatives: true, rematch: true, scorelessDepartureCounts: false, rated: false, bracket: false, pays: true });
  });

  it('a match of a tournament between devices (#2892) is an ordinary match that nobody repeats: the bracket decides what comes next', () => {
    expect(BRACKET).toEqual({ ...UNRATED, retry: false, alternatives: false, rematch: false, bracket: true });
    expect(BRACKET_UNPAID).toEqual({ ...BRACKET, ticket: 'none', pays: false });
  });

  it('both values are frozen: no caller can turn one policy into the other', () => {
    expect(Object.isFrozen(RANKED) && Object.isFrozen(UNRATED)).toBe(true);
  });
});
