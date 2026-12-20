import { describe, expect, it } from 'vitest';
import type { Msg } from '../../../src/i18n/types';

// #2690: a notice with an action button has its own button. Its texts never tell the player to tap the notice.
const catalogues = Object.entries(import.meta.glob<Record<string, Record<string, Msg>>>(
  '../../../src/i18n/lang/*/index.ts', { eager: true },
)).map(([path, module]) => { const code = path.split('/').at(-2)!; return [code, module[code]!] as const; });

// Notices that offer an action (ui/screens/referral.ts, ui/screens/quests.ts, app/load-failed.ts, app/wire/match.ts) and their button labels.
const ACTION_NOTICE_KEYS = [
  'screens.common.loadFailed', 'screens.common.loadRetry', 'screens.common.noticeRetry',
  'referral.toast', 'referral.toastSub', 'screens.common.noticeView',
  'quests.ready', 'screens.common.noticeClaim',
];
// The imperative "tap / touch" of each language (de tippen, es tocar, it toccare, fr toucher, pl dotknąć / stuknąć, tr dokunmak, da trykke).
const TAP = /\b(tap|tippe\w*|toca\w*|tocc\w*|touch\w*|dotknij\w*|stuknij\w*|dokun\w*|tryk\w*|klik\w*|click\w*|klick\w*)\b/i;

describe('action notice texts (#2690)', () => {
  it('has a catalogue for each language', () => expect(catalogues.length).toBeGreaterThanOrEqual(8));
  for (const [code, table] of catalogues) {
    for (const key of ACTION_NOTICE_KEYS) {
      it(`${code} ${key} does not say to tap`, () => {
        const text = table[key];
        expect(typeof text).toBe('string');
        expect(text as string).not.toMatch(TAP);
      });
    }
  }
});
