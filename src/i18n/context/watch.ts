import type { deWatch } from '../lang/de/watch';

export const ctxWatch = {
  'watch.noneText': 'Text under the empty-list heading: invites the player to start a match that others can watch.',
  'watch.failedText': 'Text in the list when it could not be loaded; a retry button follows.',
  'watch.full': 'Label on a match without a free place for one more spectator. Keep under 10 characters.',
  'watch.fullText': 'Notice after a tap on a full match.',
  'watch.open': 'Spoken label of the yellow play button on a match: watch it. A verb. Keep under 16 characters.',
  'watch.private': 'Kind of a match, below the names on its card: a private match that only friends of the players can see. Neutral about who the friend is. Keep under 24 characters.',
  'watch.live': 'Heading above the running matches on the Watch screen, and small red badge on a running match: it is shown live. Keep under 12 characters.',
  'watch.connecting': 'Status in the spectator view before the match appears. Keep under 40 characters.',
  'watch.waiting': 'Status in the spectator view while no play arrives, for example during a pause of the players. Keep under 40 characters.',
  'watch.ended': 'Ribbon title when a watched match ended without a winner. Keep under 26 characters.',
  'watch.endedText': 'Text under that title: a player left before the last point.',
  'watch.rematchText': 'Text on the end panel of a watched match, sometimes after the text above: when the same two players start another match, it appears here by itself.',
  'watch.unavailable': 'Ribbon title when a match cannot be watched any more. Keep under 26 characters.',
  'watch.unavailableText': 'Text under that title: the match ended for spectators or is no longer public.',
  'watch.lost': 'Ribbon title when the connection of this device broke while watching. Keep under 26 characters.',
  'watch.lostText': 'Text under that title; a retry button follows.',
  'watch.others': 'Button after a watched match: back to the list of running matches. Keep under 22 characters.',
} satisfies Record<keyof typeof deWatch, string>;
