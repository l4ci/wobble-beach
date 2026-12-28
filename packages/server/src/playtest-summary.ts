import { PLAYTEST_DEVICES, PLAYTEST_MATCHES, PLAYTEST_VOTE_MOVES, type PlaytestDevice, type PlaytestMatch, type PlaytestVoteMove } from '@wobble/shared/protocol';
import type { PlaytestRow } from './playtest-store';

interface Thumbs { up: number; down: number }
type Split = 'all' | PlaytestDevice | PlaytestMatch;
export interface PlaytestSummary {
  players: number;
  /** Finished matches the server settled, so of signed-in players only. A ticket does not know the device. */
  matches: Record<PlaytestMatch, number>;
  moves: Record<PlaytestVoteMove, Record<Split, Thumbs>>;
  comments: { day: string; device: PlaytestDevice; mode: PlaytestMatch; votes: PlaytestRow['votes']; comment: string }[];
}

/** Thumbs per move, in all and split by device and by bot or online, and the comments in the order of `rows`. */
export function summarizePlaytest(rows: readonly PlaytestRow[], matches: PlaytestSummary['matches']): PlaytestSummary {
  const count = (move: PlaytestVoteMove, of: readonly PlaytestRow[]): Thumbs => ({ up: of.filter(r => r.votes[move] === 'up').length, down: of.filter(r => r.votes[move] === 'down').length });
  const splits = (move: PlaytestVoteMove) => Object.fromEntries([
    ['all', count(move, rows)],
    ...PLAYTEST_DEVICES.map(d => [d, count(move, rows.filter(r => r.device === d))]),
    ...PLAYTEST_MATCHES.map(m => [m, count(move, rows.filter(r => r.mode === m))]),
  ]) as Record<Split, Thumbs>;
  return {
    players: rows.length, matches,
    moves: Object.fromEntries(PLAYTEST_VOTE_MOVES.map(m => [m, splits(m)])) as PlaytestSummary['moves'],
    comments: rows.filter(r => r.comment.trim()).map(r => ({ day: new Date(r.at).toISOString().slice(0, 10), device: r.device, mode: r.mode, votes: r.votes, comment: r.comment })),
  };
}

/** The summary for a terminal. A comment is text from strangers: it goes on one line, without characters that could steer the terminal. */
export function formatPlaytest(s: PlaytestSummary): string {
  const line = (text: string): string => text.replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '');
  return [`Playtest: ${s.players} devices voted`,
    `Finished matches of signed-in players: ${PLAYTEST_MATCHES.map(m => `${m} ${s.matches[m]}`).join('   ')}`, '',
    ...PLAYTEST_VOTE_MOVES.map(m => `${m.padEnd(8)}${Object.entries(s.moves[m]).map(([k, v]) => `${k} +${v.up} -${v.down}`).join('   ')}`), '',
    `Comments: ${s.comments.length}`, ...s.comments.map(c => `${c.day} ${c.device} ${c.mode}: ${line(c.comment)}`)].join('\n');
}
