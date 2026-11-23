import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ratingRowModel } from '../../../src/ui/components/rating-change';
import { setLang, t } from '../../../src/i18n';
import type { OnlineRating } from '../../../src/config/online-view';

// #1424: the one rating row of a ranked end screen; one pure model, one text per state.
beforeEach(() => setLang('en'));
afterEach(() => setLang('de'));

const text = (m: ReturnType<typeof ratingRowModel>): string => ('text' in m ? m.text : '');
const rated = (before: number | null, after: number, provisional = false): OnlineRating => ({ kind: 'rated', before, after, provisional });

describe('ratingRowModel', () => {
  it('shows nothing in a match that is not ranked, whatever the outcome', () => {
    for (const r of [null, undefined, { kind: 'pending' }, rated(1000, 1010)] as const) expect(ratingRowModel(false, r).kind).toBe('none');
  });

  it('is pending while the ticket is open (no outcome yet), with no digits', () => {
    for (const r of [null, undefined, { kind: 'pending' }] as const) {
      const m = ratingRowModel(true, r);
      expect(m.kind).toBe('pending');
      expect(text(m)).toBe(t('online.rating.pending'));
      expect(text(m)).not.toMatch(/\d/);
    }
  });

  it('a gain shows old, new and a plus delta in plain digits', () => {
    const m = ratingRowModel(true, rated(1012, 1030));
    expect(m).toMatchObject({ kind: 'rated', before: '1012', after: '1030', provisional: false, delta: { text: '+18', tone: 'gain' } });
    expect(text(m)).toBe('Rating 1012 → 1030 +18');
  });

  it('a loss uses the real minus sign U+2212', () => {
    const m = ratingRowModel(true, rated(1030, 1016));
    expect(m).toMatchObject({ delta: { text: '−14', tone: 'loss' } });
    expect(text(m)).toBe('Rating 1030 → 1016 −14');
  });

  it('no change reads ±0', () => {
    expect(ratingRowModel(true, rated(1000, 1000))).toMatchObject({ kind: 'rated', delta: { text: '±0', tone: 'even' } });
  });

  it('never groups thousands', () => {
    const m = ratingRowModel(true, rated(1012, 1030));
    expect(text(m)).not.toContain('1 012');
    expect(ratingRowModel(true, rated(10012, 10030))).toMatchObject({ before: '10012', after: '10030' });
  });

  it('a provisional rating carries the leaderboard mark after the new rating', () => {
    const m = ratingRowModel(true, rated(980, 1004, true));
    expect(m).toMatchObject({ kind: 'rated', provisional: true });
    expect(text(m)).toBe('Rating 980 → 1004 ? +24');
  });

  it('a first rating has no old value and no delta', () => {
    const m = ratingRowModel(true, rated(null, 1000, true));
    expect(m).toMatchObject({ kind: 'first', before: null, after: '1000', delta: null, provisional: true });
    expect(text(m)).toBe('First rating 1000 ?');
  });

  it('unrated says "no change", never why and never digits', () => {
    const m = ratingRowModel(true, { kind: 'unrated' });
    expect(m.kind).toBe('unrated');
    expect(text(m)).toBe(t('online.rating.noChange'));
    expect(text(m)).not.toMatch(/\d/);
  });

  it('unknown promises a later update, with no digits', () => {
    const m = ratingRowModel(true, { kind: 'unknown' });
    expect(m.kind).toBe('unknown');
    expect(text(m)).toBe(t('online.rating.unknown'));
    expect(text(m)).not.toMatch(/\d/);
  });
});
