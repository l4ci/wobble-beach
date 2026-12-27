import type { deWatch } from '../de/watch';
import type { Msg } from '../../types';
export const enWatch = {
  'watch.noneText': 'Start one yourself. Others can then watch you play.',
  'watch.failedText': 'The running matches could not be loaded.',
  'watch.full': 'Full',
  'watch.fullText': 'All places for this match are taken. Pick another one.',
  'watch.open': 'Watch',
  'watch.private': 'Private · friend',
  'watch.live': 'Live',
  'watch.connecting': 'Connecting to the match …',
  'watch.waiting': 'Waiting for the players …',
  'watch.ended': 'Match ended',
  'watch.endedText': 'The match ended early.',
  'watch.rematchText': 'If they play again, you will see that too.',
  'watch.unavailable': 'No longer live',
  'watch.unavailableText': 'You can no longer watch this match.',
  'watch.lost': 'Connection lost',
  'watch.lostText': 'Check your internet connection.',
  'watch.others': 'Other matches',
} as const satisfies Record<keyof typeof deWatch, Msg>;
