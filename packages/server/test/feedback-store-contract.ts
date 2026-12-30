import type { BugReport, FeedbackNote } from '@wobble/shared/protocol';
import { describe, expect, it } from 'vitest';
import { FEEDBACK_KEEP_DAYS, type FeedbackLimits, type FeedbackStore } from '../src/feedback-store';

const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 30, 12);
export const messageId = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const note = (n: number, over: Partial<FeedbackNote> = {}): FeedbackNote => ({ id: messageId(n), kind: 'feedback', account: false, rating: 4, text: 'Fun', ...over });
export const TECH = { version: '0.40.0', browser: 'Firefox 146, Windows', device: 'desktop' as const, screen: '1920x1080', lang: 'de', from: 'settings' };
export const report = (n: number, over: Partial<BugReport> = {}): BugReport => ({ id: messageId(n), kind: 'bug', account: false, text: 'Stuck', tech: TECH, ...over });
/** JSON of exactly `bytes` bytes. */
export const replayOf = (bytes: number) => ({ log: 'x'.repeat(bytes - 10) });

/** `make` gives an empty store and two accounts; the first has the public name Ada. */
export function feedbackStoreContract(name: string, make: (limits?: Partial<FeedbackLimits>) => Promise<{ store: FeedbackStore; accounts: [string, string] }>) {
  describe(`3096 ${name} feedback`, () => {
    it('keeps every field of both kinds, with the sender and its public name', async () => {
      const { store, accounts } = await make();
      expect(await store.save(note(1, { text: 'Schön\n"schnell"' }), null, NOW)).toEqual({ replay: false });
      expect(await store.save(note(2, { rating: null }), accounts[1], NOW + 1)).toEqual({ replay: false });
      expect(await store.save(report(3, { replay: { z: 1, a: ['Ann'] } }), accounts[0], NOW + 2)).toEqual({ replay: true });
      expect(await store.page('feedback', null)).toEqual([
        { id: messageId(2), at: NOW + 1, text: 'Fun', sender: { accountId: accounts[1], name: null }, rating: null },
        { id: messageId(1), at: NOW, text: 'Schön\n"schnell"', sender: null, rating: 4 },
      ]);
      expect(await store.page('bug', null)).toEqual([{ id: messageId(3), at: NOW + 2, text: 'Stuck', sender: { accountId: accounts[0], name: 'Ada' }, rating: null, tech: TECH, replay: 'kept' }]);
      expect(JSON.stringify((await store.replay(messageId(3)))!.body)).toBe('{"z":1,"a":["Ann"]}');
      expect(await store.replay(messageId(1))).toBeNull();
    });
    it('counts a rating whose text is blank, and lists no text for it', async () => {
      const { store } = await make();
      for (const [i, text] of ['', ' \n', '\u00a0', '\u2003\u3000', '\ufeff'].entries()) await store.save(note(i, { text }), null, NOW + i);
      await store.save(note(9, { text: '\u00a0Fun' }), null, NOW);
      expect([(await store.page('feedback', null)).map(r => r.text), (await store.ratings()).counts]).toEqual([['\u00a0Fun'], [0, 0, 0, 6, 0]]);
    });
    it('stores a message once per id', async () => {
      const { store } = await make();
      await store.save(report(1, { replay: { a: 1 } }), null, NOW);
      expect(await store.save(report(1, { text: 'Changed' }), null, NOW + 1)).toEqual({ replay: true });
      expect((await store.page('bug', null)).map(r => r.text)).toEqual(['Stuck']);
    });
    it('refuses a new message once full', async () => {
      const { store } = await make({ rows: 1 });
      await store.save(note(1), null, NOW);
      expect(await store.save(note(2), null, NOW)).toBe('full');
      expect(await store.save(note(1), null, NOW)).toEqual({ replay: false });
    });
    it('drops the oldest replays beyond the total and keeps their reports', async () => {
      const { store } = await make({ replayBytes: 250 });
      for (const n of [1, 2, 3]) expect(await store.save(report(n, { replay: replayOf(100) }), null, NOW + n)).toEqual({ replay: true });
      await store.save(report(4), null, NOW + 4);
      expect((await store.page('bug', null)).map(r => r.replay)).toEqual(['none', 'kept', 'kept', 'dropped']);
      expect(await store.replay(messageId(1))).toBeNull();
    });
    it('stores a report without a replay that is too large or not wanted', async () => {
      const { store } = await make();
      expect(await store.save(report(1, { replay: replayOf(524_289) }), null, NOW)).toEqual({ replay: false });
      expect(await store.save(report(2, { replay: replayOf(524_288) }), null, NOW + 1)).toEqual({ replay: true });
      expect(await store.save(report(3, { replay: { a: 1 } }), null, NOW + 2, false)).toEqual({ replay: false });
      expect((await store.page('bug', null)).map(r => r.replay)).toEqual(['dropped', 'kept', 'dropped']);
    });
    it('counts the ratings, also those without a text, per week from Monday to Sunday (UTC)', async () => {
      const { store } = await make();
      const sunday = Date.UTC(2026, 11, 27, 23, 59, 59), monday = Date.UTC(2026, 11, 28);
      await store.save(note(1, { rating: 1, text: '' }), null, sunday); await store.save(note(2, { rating: 5, text: '' }), null, monday);
      await store.save(note(3, { rating: 4 }), null, monday + 6 * DAY); await store.save(note(4, { rating: null }), null, monday); await store.save(report(5), null, monday);
      expect(await store.ratings()).toEqual({ counts: [1, 0, 0, 1, 1], weeks: [{ week: '2026-12-21', count: 1, sum: 1 }, { week: '2026-12-28', count: 2, sum: 9 }] });
      expect((await store.page('feedback', null)).map(r => r.id)).toEqual([messageId(3), messageId(4)]);
    });
    it('pages without a gap or a repeat, also over messages of the same time', async () => {
      const { store } = await make();
      for (let n = 1; n <= 7; n++) await store.save(note(n), null, NOW + (n > 5 ? 1 : 0));
      const seen: string[] = [];
      for (let page = await store.page('feedback', null, 3); page.length; page = await store.page('feedback', page.at(-1)!, 3)) seen.push(...page.map(r => r.id));
      expect(seen).toEqual([7, 6, 5, 4, 3, 2, 1].map(messageId));
    });
    it('deletes messages and replays after the stated days', async () => {
      expect(FEEDBACK_KEEP_DAYS).toBe(180);
      const { store } = await make();
      await store.save(report(1, { replay: { a: 1 } }), null, NOW - 180 * DAY - 1); await store.save(note(2), null, NOW - 180 * DAY);
      expect(await store.purge(NOW)).toBe(1);
      expect([await store.page('bug', null), await store.replay(messageId(1)), (await store.page('feedback', null)).length]).toEqual([[], null, 1]);
    });
    it('deletes the messages of one account and no other', async () => {
      const { store, accounts } = await make();
      await store.save(report(1, { replay: { a: 1 } }), accounts[0], NOW); await store.save(note(2), accounts[0], NOW); await store.save(note(3), accounts[1], NOW); await store.save(note(4), null, NOW);
      await store.deleteAllForAccount(accounts[0]);
      expect([(await store.page('bug', null)).length, await store.replay(messageId(1)), (await store.page('feedback', null)).map(r => r.id)]).toEqual([0, null, [messageId(4), messageId(3)]]);
    });
  });
}
