import { describe, expect, it } from 'vitest';
import { resultNote, resultTitle, setScoreHtml, statsHtml, winnerTitle } from '../../../src/ui/screens/game-over';
import type { MatchOverview, MatchScore } from '../../../src/ui/context';

// #1204 T6: the result board names the winner in its ribbon and shows the set score, both visible (no longer canvas only).
const overview: MatchOverview = {
  participants: [{ name: 'Lena', color: '#ff7a1a', difficulty: null }, { name: 'Tom', color: '#2f8cff', difficulty: null }],
  maxSets: 3, speedFactor: 1, custom: false, customRules: null, pointPlayed: true,
};
const PLAYED = { givenUp: false, giver: null } as const;
const won21: MatchScore = { sets: [2, 1], setScores: [[15, 12], [9, 15], [15, 13]], stats: { longest: 4, smashes: [3, 1], faults: [0, 1] }, result: { ...PLAYED, winner: 0 } };
const given = (giver: 0 | 1 | null, setScores: [number, number][] = [[15, 11], [6, 9]]): MatchScore => ({ sets: [1, 0], setScores, stats: won21.stats, result: { givenUp: true, giver, winner: giver === null ? null : giver === 0 ? 1 : 0 } });

describe('result board', () => {
  it('names the winner of a 2:1 match in one line', () => {
    expect(winnerTitle(overview, won21)).toBe('Lena gewinnt!');
    expect(winnerTitle(overview, { sets: [0, 1], setScores: [[11, 15]], stats: won21.stats, result: { ...PLAYED, winner: 1 } })).toBe('Tom gewinnt!');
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
    const html = setScoreHtml({ sets: [0, 1], setScores: [[1, 10]], stats: won21.stats, result: { ...PLAYED, winner: 1 } }, 1);
    expect(html).toContain('<span class="go-sets">1 : 10</span>');
    expect(html).not.toContain('Sätze');
  });
  it('keeps the sets large and the points per set small when the match has more sets', () => {
    expect(setScoreHtml({ sets: [1, 0], setScores: [[15, 9]], stats: won21.stats, result: { ...PLAYED, winner: 0 } }, 3)).toContain('<span class="go-sets">1 : 0</span><small>Sätze · 15:9</small>');
  });

  // #2410: a give-up ends with the score as it stands; the ribbon names no winner for the player who gave up.
  describe('after a give-up (#2410)', () => {
    it('a bot or career give-up reads "Aufgegeben" and names no winner', () => {
      expect(resultTitle(overview, given(0), 'bot')).toBe('Aufgegeben');
      expect(resultNote(overview, given(0), 'bot')).toBe('');
    });
    it('two players on one device read "Match vorzeitig beendet" with no winner', () => {
      expect(resultTitle(overview, given(null), '2p')).toBe('Match vorzeitig beendet');
      expect(resultNote(overview, given(null), '2p')).toBe('');
    });
    it('a tournament names the other player as the winner and who gave up, whoever leads', () => {
      expect(resultTitle(overview, given(1), 'tournament')).toBe('Lena gewinnt!');
      expect(resultNote(overview, given(1), 'tournament')).toBe('Tom hat aufgegeben');
      expect(resultTitle(overview, given(0), 'tournament')).toBe('Tom gewinnt!');
      expect(resultNote(overview, given(0), 'tournament')).toBe('Lena hat aufgegeben');
    });
    it('a give-up before the first point says that no reward is paid', () => {
      for (const mode of ['bot', '2p', 'tournament'] as const) expect(resultNote(overview, given(mode === '2p' ? null : 0, [[0, 0]]), mode)).toBe('Kein Punkt gespielt: keine Belohnung');
    });
    it('a played match keeps its winner title and no note', () => {
      expect(resultTitle(overview, won21, 'bot')).toBe('Lena gewinnt!');
      expect(resultNote(overview, won21, 'bot')).toBe('');
    });
    it('shows the running set after the finished sets', () => {
      expect(setScoreHtml(given(0), 3)).toContain('Sätze · 15:11 · 6:9');
    });
  });
});
