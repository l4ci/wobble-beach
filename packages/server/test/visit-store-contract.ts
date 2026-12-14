import { describe, expect, it } from 'vitest';
import type { VisitEventRow, VisitRow, VisitStart, VisitStore } from '../src/visit-store';

const DAY = 86_400_000, HOUR = 3_600_000;
const D3 = Date.UTC(2026, 10, 3), NOW = Date.UTC(2026, 10, 4, 12); // 2026-11-04 12:00 UTC; 11-03 is finished, 11-04 is not
export interface VisitFixture { store: VisitStore; read(): Promise<{ visits: VisitRow[]; events: VisitEventRow[] }> }
const start = (id: string, startedAt: number, referrerHost: string | null = null, landingPath: string | null = '/'): VisitStart => ({ id, startedAt, referrerHost, landingPath });
const ev = (visitId: string, seq: number, at: number, kind: VisitEventRow['kind'] = 'match-start', mode: VisitEventRow['mode'] = 'solo'): VisitEventRow => ({ visitId, seq, at, kind, mode: kind === 'registered' ? null : mode });
const empty = { visits: [], seen: [], events: [] };
const totals = async (store: VisitStore, day: string) => Object.fromEntries((await store.daily(day, day)).map(r => [`${r.metric}:${r.key}`, r.value]));

export function visitStoreContract(name: string, make: () => Promise<VisitFixture>) {
  describe(`948 ${name} visit store`, () => {
    describe('949 admin activity snapshot', () => {
      it('counts the last lifecycle event per live visit, ignores registrations and expires silent matches', async () => {
        const { store } = await make();
        await store.persist({
          visits: [start('edge', NOW - 60_000), start('stale', NOW - 60_001), start('ended', NOW - 1000), start('registered', NOW - 1000), start('old', NOW - 31 * DAY), start('future', NOW + 1), start('future-seen', NOW - 1000)],
          seen: [{ id: 'old', at: NOW }, { id: 'future-seen', at: NOW + 1 }],
          events: [ev('edge', 1, NOW - 60_000), ev('stale', 1, NOW - 60_001, 'match-start', 'online'),
            ev('ended', 2, NOW, 'match-end'), ev('ended', 1, NOW - 1000),
            ev('registered', 1, NOW - 1000, 'match-start', 'tournament'), ev('registered', 2, NOW, 'registered'),
            ev('old', 2, NOW - 1, 'match-start', 'online'), ev('old', 1, NOW, 'match-end'),
            ev('old', 3, NOW + 1, 'match-end'), ev('future', 1, NOW + 1), ev('future-seen', 1, NOW - 1000)],
        });
        expect((await store.stats(NOW)).live).toEqual({ windowSeconds: 60, visitors: 4, matches: { total: 3, solo: 1, '2p': 0, bots: 0, tournament: 1, online: 1 } });
        expect((await store.stats(NOW + 60_002)).live).toEqual({ windowSeconds: 60, visitors: 0, matches: { total: 0, solo: 0, '2p': 0, bots: 0, tournament: 0, online: 0 } });
      });
      it('uses inclusive rolling 7/30-day boundaries, event times and raw rows without adding daily totals', async () => {
        const { store } = await make();
        await store.persist({
          visits: [start('now', NOW, 'search.example'), start('week', NOW - 7 * DAY), start('before-week', NOW - 7 * DAY - 1, 'search.example'), start('month', NOW - 30 * DAY, 'direct'), start('old', NOW - 30 * DAY - 1), start('future', NOW + 1)], seen: [],
          events: [ev('now', 1, NOW), ev('week', 1, NOW - 7 * DAY, 'match-start', 'tournament'), ev('week', 2, NOW - 7 * DAY + 1, 'match-end'),
            ev('before-week', 1, NOW - 7 * DAY - 1, 'match-start', 'online'), ev('month', 1, NOW - 30 * DAY, 'registered'),
            ev('old', 1, NOW, 'match-start', 'bots'), ev('future', 1, NOW + 1)],
        });
        const result = await store.stats(NOW);
        expect(result.periods).toEqual([
          { days: 7, from: '2026-10-28T12:00:00.000Z', to: '2026-11-04T12:00:00.000Z', visits: 2, directVisits: 1, referrers: [{ host: 'search.example', visits: 1 }], matches: { solo: 1, '2p': 0, bots: 1, tournament: 1, online: 0 }, registrations: 0 },
          { days: 30, from: '2026-10-05T12:00:00.000Z', to: '2026-11-04T12:00:00.000Z', visits: 4, directVisits: 1, referrers: [{ host: 'search.example', visits: 2 }, { host: 'direct', visits: 1 }], matches: { solo: 1, '2p': 0, bots: 1, tournament: 1, online: 1 }, registrations: 0 },
        ]); // a `registered` event is visit context: the admin route counts registrations from accounts (#2488)
        await store.rollUp(NOW);
        expect(await store.stats(NOW)).toEqual(result);
      });
      it('ranks at most 50 referrer hosts with deterministic ties and keeps direct visits separate', async () => {
        const { store } = await make();
        await store.persist({ visits: [
          ...Array.from({ length: 51 }, (_, i) => start(`h${i}`, NOW, `h${String(i).padStart(2, '0')}.example`)),
          start('extra', NOW, 'h50.example'), start('direct', NOW),
        ], seen: [], events: [] });
        for (const p of (await store.stats(NOW)).periods) {
          expect(p.visits).toBe(53); expect(p.directVisits).toBe(1);
          expect(p.referrers).toHaveLength(50);
          expect(p.referrers[0]).toEqual({ host: 'h50.example', visits: 2 });
          expect(p.referrers[1]).toEqual({ host: 'h00.example', visits: 1 });
          expect(p.referrers[49]).toEqual({ host: 'h48.example', visits: 1 });
        }
      });
      it('keeps every recorded mode in the live total and split', async () => {
        const { store } = await make();
        const modes = ['solo', '2p', 'bots', 'tournament', 'online'] as const;
        await store.persist({ visits: modes.map(mode => start(mode, NOW)), seen: [], events: modes.map(mode => ev(mode, 1, NOW, 'match-start', mode)) });
        expect((await store.stats(NOW)).live.matches).toEqual({ total: 5, solo: 1, '2p': 1, bots: 1, tournament: 1, online: 1 });
      });
      it('reports recorded zeros for an empty store', async () => {
        const { store } = await make(), result = await store.stats(NOW);
        expect(result.coverage).toBe('recorded'); expect(result.live.visitors).toBe(0); expect(result.live.matches.total).toBe(0);
        expect(result.periods.map(p => [p.days, p.visits, p.directVisits, p.registrations, p.referrers])).toEqual([[7, 0, 0, 0, []], [30, 0, 0, 0, []]]);
      });
    });

    describe('1630 daily series', () => {
      const flat = (c: { visits: number; directVisits: number; registrations: number }) => [c.visits, c.directVisits, c.registrations];
      it('counts each UTC day with its boundaries and keeps the first recorded day past raw retention', async () => {
        const { store } = await make(), midnight = Date.UTC(2026, 10, 4), first = midnight - 29 * DAY;
        await store.persist({
          visits: [start('today', midnight), start('yesterday', midnight - 1, 'direct'), start('first', first), start('before', first - 1), start('future', NOW + 1)], seen: [],
          events: [ev('today', 1, midnight, 'match-start', 'bots'), ev('yesterday', 1, midnight - 1, 'registered'), ev('yesterday', 2, midnight - 1, 'match-end'),
            ev('before', 1, first - 1), ev('future', 1, NOW + 1)],
        });
        const daily = (await store.stats(NOW)).daily!;
        expect(daily.since).toBe(new Date(first - DAY).toISOString().slice(0, 10));
        expect(daily.days).toHaveLength(30);
        expect(daily.days.map(flat).slice(-2)).toEqual([[1, 0, 0], [1, 1, 0]]); // `registered` counts nothing here (#2488)
        expect(daily.days[29]!.matches).toEqual({ solo: 0, '2p': 0, bots: 1, tournament: 0, online: 0 });
        expect(daily.days[28]!.matches).toEqual({ solo: 0, '2p': 0, bots: 0, tournament: 0, online: 0 });
        expect(flat(daily.days[0]!)).toEqual([1, 1, 0]);
        // Raw rows go after 90 days; the daily totals still name the first recorded day.
        await store.rollUp(NOW + 100 * DAY);
        expect((await store.stats(NOW + 100 * DAY)).daily!.since).toBe(daily.since);
      });
      it('names no first day for an empty store', async () => {
        const { store } = await make(), daily = (await store.stats(NOW)).daily!;
        expect(daily.since).toBeNull();
        expect(daily.days.every(d => d.visits === 0 && d.registrations === 0)).toBe(true);
      });
    });

    describe('persist', () => {
      it('stores a new visit with last seen at its start', async () => {
        const { store, read } = await make();
        await store.persist({ ...empty, visits: [start('a', D3 + 5, 'example.org', '/play')] });
        expect(await read()).toEqual({ visits: [{ id: 'a', startedAt: D3 + 5, lastSeenAt: D3 + 5, referrerHost: 'example.org', landingPath: '/play' }], events: [] });
      });
      it('keeps null referrer and path as null', async () => {
        const { store, read } = await make();
        await store.persist({ ...empty, visits: [start('a', D3, null, null)] });
        expect((await read()).visits[0]).toMatchObject({ referrerHost: null, landingPath: null });
      });
      it('moves last seen forward and never back', async () => {
        const { store, read } = await make();
        await store.persist({ ...empty, visits: [start('a', 1000)] });
        await store.persist({ ...empty, seen: [{ id: 'a', at: 9000 }] });
        await store.persist({ ...empty, seen: [{ id: 'a', at: 4000 }] });
        expect((await read()).visits[0]!.lastSeenAt).toBe(9000);
      });
      it('applies a visit and its last seen from one batch', async () => {
        const { store, read } = await make();
        await store.persist({ visits: [start('a', 1000)], seen: [{ id: 'a', at: 7000 }], events: [] });
        expect((await read()).visits[0]!.lastSeenAt).toBe(7000);
      });
      it('does not overwrite a visit that already exists', async () => {
        const { store, read } = await make();
        await store.persist({ ...empty, visits: [start('a', 1000, 'first.example', '/one')] });
        await store.persist({ ...empty, visits: [start('a', 5000, 'second.example', '/two')] });
        expect((await read()).visits).toEqual([{ id: 'a', startedAt: 1000, lastSeenAt: 1000, referrerHost: 'first.example', landingPath: '/one' }]);
      });
      it('does not create a visit from a last seen update', async () => {
        const { store, read } = await make();
        await store.persist({ ...empty, seen: [{ id: 'ghost', at: 5 }] });
        expect((await read()).visits).toEqual([]);
      });
      it('stores an event once per (visit, seq), first write wins', async () => {
        const { store, read } = await make();
        await store.persist({ ...empty, visits: [start('a', 1000)], events: [ev('a', 1, 1100, 'match-start', 'solo')] });
        await store.persist({ ...empty, events: [ev('a', 1, 1200, 'match-start', 'online'), ev('a', 2, 1300, 'match-end')] });
        expect((await read()).events).toEqual([ev('a', 1, 1100, 'match-start', 'solo'), { visitId: 'a', seq: 2, at: 1300, kind: 'match-end', mode: 'solo' }]);
      });
      it('does not create a visit for an event of an unknown visit', async () => {
        const { store, read } = await make();
        await store.persist({ ...empty, events: [ev('ghost', 1, 1000)] });
        expect(await read()).toEqual({ visits: [], events: [] });
      });
      it('stores an event of a visit that arrives in the same batch', async () => {
        const { store, read } = await make();
        await store.persist({ visits: [start('a', 1000)], seen: [], events: [ev('a', 1, 1001, 'registered')] });
        expect((await read()).events).toEqual([ev('a', 1, 1001, 'registered')]);
      });
      it('accepts an empty batch', async () => {
        const { store, read } = await make();
        await store.persist(empty);
        expect(await read()).toEqual({ visits: [], events: [] });
      });
    });

    describe('roll-up', () => {
      it('writes totals for a finished day: visits, referrers, duration, matches, registrations', async () => {
        const { store } = await make();
        await store.persist({
          visits: [start('a', D3 + HOUR, 'search.example'), start('b', D3 + 2 * HOUR, 'search.example'), start('c', D3 + 3 * HOUR, 'other.example'), start('d', D3 + 4 * HOUR, null)],
          seen: [{ id: 'a', at: D3 + HOUR + 5_000 }, { id: 'b', at: D3 + 2 * HOUR + 90_000 }, { id: 'c', at: D3 + 3 * HOUR + 10 * 60_000 }],
          events: [ev('a', 1, D3 + HOUR + 100, 'match-start', 'solo'), ev('a', 2, D3 + HOUR + 200, 'match-end'), ev('b', 1, D3 + 2 * HOUR + 100, 'match-start', 'solo'),
            ev('c', 1, D3 + 3 * HOUR + 100, 'match-start', 'online'), ev('d', 1, D3 + 4 * HOUR + 100, 'registered')],
        });
        const r = await store.rollUp(NOW);
        expect(r).toEqual({ days: ['2026-11-03'], deleted: 0 });
        expect(await totals(store, '2026-11-03')).toEqual({
          'visits:': 4, 'referrer:search.example': 2, 'referrer:other.example': 1, 'referrer:direct': 1,
          'duration:<10s': 2, 'duration:1-5m': 1, 'duration:5-30m': 1,
          'matches:solo': 2, 'matches:online': 1, 'registrations:': 1,
        });
      });
      it('writes the visits and registrations rows even when they are zero', async () => {
        const { store } = await make();
        await store.persist({ visits: [start('a', D3, null)], seen: [], events: [] });
        await store.rollUp(NOW);
        expect(await totals(store, '2026-11-03')).toMatchObject({ 'visits:': 1, 'registrations:': 0 });
      });
      it('puts duration bucket edges on the lower bucket boundary', async () => {
        const { store } = await make();
        const cases: [string, number][] = [['<10s', 9_999], ['10-60s', 10_000], ['10-60s', 59_999], ['1-5m', 60_000], ['1-5m', 299_999], ['5-30m', 300_000], ['5-30m', 1_799_999], ['30m+', 1_800_000]];
        await store.persist({ visits: cases.map((_, i) => start(`v${i}`, D3 + i)), seen: cases.map(([, d], i) => ({ id: `v${i}`, at: D3 + i + d })), events: [] });
        await store.rollUp(NOW);
        const t = await totals(store, '2026-11-03'), want: Record<string, number> = {};
        for (const [b] of cases) want[`duration:${b}`] = (want[`duration:${b}`] ?? 0) + 1;
        expect(Object.fromEntries(Object.entries(t).filter(([k]) => k.startsWith('duration:')))).toEqual(want);
      });
      it('counts a visit on its start day even when it ends after midnight UTC, and its events on their own day', async () => {
        const { store } = await make();
        await store.persist({ visits: [start('a', D3 - 10_000, 'x.example')], seen: [{ id: 'a', at: D3 + 10 * 60_000 }], events: [ev('a', 1, D3 + 60_000, 'match-start', 'bots')] });
        const r = await store.rollUp(NOW);
        expect(r.days).toEqual(['2026-11-02', '2026-11-03']);
        expect(await totals(store, '2026-11-02')).toMatchObject({ 'visits:': 1, 'referrer:x.example': 1, 'duration:5-30m': 1 });
        expect(await totals(store, '2026-11-03')).toMatchObject({ 'visits:': 0, 'matches:bots': 1 });
      });
      it('leaves the current unfinished day without totals and keeps its rows', async () => {
        const { store, read } = await make();
        await store.persist({ visits: [start('a', NOW - HOUR)], seen: [], events: [ev('a', 1, NOW - HOUR + 1)] });
        expect(await store.rollUp(NOW)).toEqual({ days: [], deleted: 0 });
        expect(await store.daily('2026-01-01', '2026-12-31')).toEqual([]);
        expect(await read()).toMatchObject({ visits: [{ id: 'a' }], events: [{ visitId: 'a' }] });
      });
      it('is idempotent: a second run writes nothing new and totals stay identical', async () => {
        const { store } = await make();
        await store.persist({ visits: [start('a', D3, 'x.example')], seen: [{ id: 'a', at: D3 + 20_000 }], events: [ev('a', 1, D3 + 5)] });
        await store.rollUp(NOW);
        const first = await store.daily('2026-11-01', '2026-11-30');
        expect(await store.rollUp(NOW)).toEqual({ days: [], deleted: 0 });
        expect(await store.daily('2026-11-01', '2026-11-30')).toEqual(first);
      });
      it('does not change totals of a rolled-up day when late rows arrive', async () => {
        const { store } = await make();
        await store.persist({ visits: [start('a', D3)], seen: [], events: [] });
        await store.rollUp(NOW);
        await store.persist({ visits: [start('late', D3 + 5)], seen: [], events: [] });
        await store.rollUp(NOW);
        expect((await totals(store, '2026-11-03'))['visits:']).toBe(1);
      });
      it('keeps the 50 top referrer hosts and folds the rest into other', async () => {
        const { store } = await make();
        const visits: VisitStart[] = [];
        for (let h = 0; h < 53; h++) for (let n = 0; n < 60 - h; n++) visits.push(start(`h${h}-${n}`, D3 + visits.length, `host${String(h).padStart(2, '0')}.example`)); // host00 has the most, host52 the fewest
        visits.push(start('direct', D3 + 99_999));
        await store.persist({ visits, seen: [], events: [] });
        await store.rollUp(NOW);
        const t = await totals(store, '2026-11-03'), refs = Object.keys(t).filter(k => k.startsWith('referrer:'));
        expect(refs).toHaveLength(52); // 50 hosts + other + direct
        expect(t['referrer:host00.example']).toBe(60);
        expect(t['referrer:host49.example']).toBe(11);
        expect(t['referrer:host50.example']).toBeUndefined();
        expect(t['referrer:other']).toBe(10 + 9 + 8);
        expect(t['referrer:direct']).toBe(1);
        expect(t['visits:']).toBe(visits.length);
      });
      it('breaks ties between hosts by name', async () => {
        const { store } = await make();
        const visits: VisitStart[] = [];
        for (let h = 0; h < 51; h++) visits.push(start(`v${h}`, D3 + h, `h${String(h).padStart(2, '0')}.example`));
        await store.persist({ visits, seen: [], events: [] });
        await store.rollUp(NOW);
        const t = await totals(store, '2026-11-03');
        expect(t['referrer:h49.example']).toBe(1);
        expect(t['referrer:h50.example']).toBeUndefined();
        expect(t['referrer:other']).toBe(1);
      });
    });

    describe('retention', () => {
      const old = NOW - 100 * DAY, cutoffDay = Date.UTC(2026, 10, 4) - 90 * DAY;
      it('deletes raw rows older than 90 days once their day has totals, and keeps the totals', async () => {
        const { store, read } = await make();
        await store.persist({ visits: [start('old', old), start('fresh', NOW - DAY)], seen: [], events: [ev('old', 1, old + 5), ev('fresh', 1, NOW - DAY + 5)] });
        const r = await store.rollUp(NOW);
        expect(r.deleted).toBe(2);
        const raw = await read();
        expect(raw.visits.map(v => v.id)).toEqual(['fresh']);
        expect(raw.events.map(e => e.visitId)).toEqual(['fresh']);
        expect((await totals(store, new Date(old).toISOString().slice(0, 10)))['visits:']).toBe(1);
      });
      it('keeps rows of the last 90 days', async () => {
        const { store, read } = await make();
        await store.persist({ visits: [start('edge', cutoffDay), start('before', cutoffDay - 1)], seen: [], events: [] });
        await store.rollUp(NOW);
        expect((await read()).visits.map(v => v.id)).toEqual(['edge']);
      });
      it('deletes nothing on a second run', async () => {
        const { store } = await make();
        await store.persist({ visits: [start('old', old)], seen: [], events: [] });
        expect((await store.rollUp(NOW)).deleted).toBe(1);
        expect(await store.rollUp(NOW)).toEqual({ days: [], deleted: 0 });
      });
    });

    describe('daily', () => {
      it('returns the rows of an inclusive day range in day, metric, key order', async () => {
        const { store } = await make();
        await store.persist({ visits: [start('a', D3 - DAY, 'a.example'), start('b', D3, 'b.example')], seen: [], events: [] });
        await store.rollUp(NOW);
        const rows = await store.daily('2026-11-03', '2026-11-03');
        expect(rows.every(r => r.day === '2026-11-03')).toBe(true);
        expect(rows.map(r => `${r.metric}:${r.key}`)).toEqual(['duration:<10s', 'referrer:b.example', 'registrations:', 'visits:']);
        expect((await store.daily('2026-11-02', '2026-11-03')).length).toBeGreaterThan(rows.length);
        expect(await store.daily('2026-11-05', '2026-11-09')).toEqual([]);
      });
    });
  });
}
