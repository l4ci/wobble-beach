import { describe, expect, it } from 'vitest';
import { setScoreHtml, statsHtml, winnerTitle } from '../../../src/ui/screens/game-over';
import type { MatchOverview, MatchScore } from '../../../src/ui/context';

// #1204 T6: the result board names the winner in its ribbon and shows the set score, both visible (no longer canvas only).
const overview: MatchOverview = {
  participants: [{ name: 'Lena', color: '#ff7a1a', difficulty: null }, { name: 'Tom', color: '#2f8cff', difficulty: null }],
  maxSets: 3, speedFactor: 1, custom: false, customRules: null,
};
const won21: MatchScore = { sets: [2, 1], setScores: [[15, 12], [9, 15], [15, 13]], stats: { longest: 4, smashes: [3, 1], faults: [0, 1] } };

describe('result board', () => {
  it('names the winner of a 2:1 match in one line', () => {
    expect(winnerTitle(overview, won21)).toBe('Lena gewinnt!');
    expect(winnerTitle(overview, { sets: [0, 1], setScores: [[11, 15]], stats: won21.stats })).toBe('Tom gewinnt!');
  });
  it('shows the sets won and every set result', () => {
    const html = setScoreHtml(won21, 3);
    expect(html).toContain('2 : 1');
    expect(html).toContain('Sätze · 15:12 · 9:15 · 15:13');
  });
  it('repeats the match stats the court paints under the board, in the same texts (orchestrator call, round 26)', () => {
    const html = statsHtml(won21);
    expect(html).toContain('Längster Ballwechsel: 4 Berührungen');
    expect(html).toContain('Schmetterbälle 3 : 1   ·   Zu viele Berührungen 0 : 1');
  });
  // #2162 AC-1: one set has no set count worth showing large; its points are the score.
  it('shows the points as the large score of a one-set match, without a set line', () => {
    const html = setScoreHtml({ sets: [0, 1], setScores: [[1, 10]], stats: won21.stats }, 1);
    expect(html).toContain('<span class="go-sets">1 : 10</span>');
    expect(html).not.toContain('Sätze');
  });
  it('keeps the sets large and the points per set small when the match has more sets', () => {
    expect(setScoreHtml({ sets: [1, 0], setScores: [[15, 9]], stats: won21.stats }, 3)).toContain('<span class="go-sets">1 : 0</span><small>Sätze · 15:9</small>');
  });
});
