import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 15;
export const caseDecls = [
  kase('replays-empty', 'empty'),
  kase('replays-one', 'one'),
  kase('replays-long', 'long'),
  kase('replays-list', 'playable', 'offline-notice', 'refused-notice', 'delete-armed', 'delete-ready', 'delete-cancelled'),
  kase('replays-verdict', 'ok', 'checksum', 'invalid'),
  kase('replays-share-denied', 'clipboard-denied'),
  kase('replays-share-too-large', 'too-large'),
  kase('replays-share-try-later', 'try-later'),
  kase('replay-viewer', 'paused', 'playing', 'loading', 'seeked', 'marks')
];
export const decl = caseDeclaration(caseDecls);
