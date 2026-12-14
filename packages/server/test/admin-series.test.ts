import { VISIT_MODES } from '@wobble/shared';
import { expect, it } from 'vitest';
import { adminFixture } from './admin-http';

const DAY = 86_400_000, HOUR = 3_600_000;
const NOW = Date.UTC(2026, 10, 27, 9);
const TODAY = Date.UTC(2026, 10, 27);

type Counts = { visits: number; directVisits: number; registrations: number; matches: Record<string, number> };
const flat = (c: Counts) => [c.visits, c.directVisits, c.registrations, ...VISIT_MODES.map(m => c.matches[m]!)];
const sum = (rows: number[][]) => rows.reduce((a, r) => a.map((n, i) => n + r[i]!));

it('1630 serves 30 UTC days that reconcile with the rolling 7 and 30 day totals', async () => {
  const f = await adminFixture(NOW);
  const admin = await f.signIn('admin@example.com', true);
  // One visit with a match of every mode and a client `registered` event (ignored, #2488) at each moment. The two `tail`
  // moments lie inside a rolling window and before the first UTC day of the same length. The one registration is the admin's
  // first activation at NOW, read from the accounts table, so it has no tail.
  const moments = {
    now: NOW, firstOf7: TODAY - 6 * DAY, tail7: TODAY - 6 * DAY - 1,
    firstOf30: TODAY - 29 * DAY, tail30: TODAY - 29 * DAY - HOUR, outside: NOW - 30 * DAY - HOUR,
  };
  await f.visits.persist({
    seen: [],
    visits: Object.entries(moments).map(([id, at]) => ({ id, startedAt: at, referrerHost: id === 'now' ? 'search.example' : null, landingPath: '/' })),
    events: Object.entries(moments).flatMap(([id, at]) => [
      ...VISIT_MODES.map((mode, i) => ({ visitId: id, seq: i + 1, at, kind: 'match-start' as const, mode })),
      { visitId: id, seq: 9, at, kind: 'registered' as const, mode: null },
    ]),
  });
  const body = (await f.app.inject({ url: '/admin/stats', headers: { cookie: admin.cookie } })).json();
  const daily = body.tracking.daily;
  expect(daily).toMatchObject({ window: 'utc-days', since: '2026-10-28' });
  expect(daily.days).toHaveLength(30);
  expect(daily.days[0].day).toBe('2026-10-29');
  expect(daily.days[29]).toEqual({ day: '2026-11-27', visits: 1, directVisits: 0, registrations: 1, matches: { solo: 1, '2p': 1, bots: 1, tournament: 1, online: 1 } });
  expect(daily.days[28]).toEqual({ day: '2026-11-26', visits: 0, directVisits: 0, registrations: 0, matches: { solo: 0, '2p': 0, bots: 0, tournament: 0, online: 0 } });

  const tails: Record<number, number> = { 7: 1, 30: 1 }; // one seeded moment in each partial day
  for (const period of body.tracking.periods) {
    const rows = sum(daily.days.slice(-period.days).map(flat));
    const tail = tails[period.days]!;
    const difference = flat(period).map((total, i) => total - rows[i]!);
    console.info(`1630 ${period.days} days: rolling ${flat(period)} utc-days ${rows} difference ${difference}`);
    expect(difference).toEqual([tail, tail, 0, ...VISIT_MODES.map(() => tail)]);
  }
  // Nothing of the old response is gone.
  expect(Object.keys(body.tracking)).toEqual(expect.arrayContaining(['coverage', 'live', 'periods']));
  expect(body.tracking.periods.map((p: { days: number }) => p.days)).toEqual([7, 30]);
  expect(JSON.stringify(daily)).not.toMatch(/visitId|search\.example|landing|127\.0\.0\.1/);
  await f.app.close();
});

it('1630 refuses everyone but an admin session and records no start without data', async () => {
  const f = await adminFixture(NOW);
  const user = await f.signIn('player@example.com'), admin = await f.signIn('admin@example.com', true);
  for (const [headers, status] of [[{}, 401], [{ cookie: user.cookie }, 403]] as const) {
    const res = await f.app.inject({ url: '/admin/stats', headers });
    expect(res.statusCode).toBe(status);
    expect(res.body).not.toContain('daily');
  }
  const body = (await f.app.inject({ url: '/admin/stats', headers: { cookie: admin.cookie } })).json();
  expect(body.tracking.daily.since).toBeNull();
  expect(body.tracking.daily.days).toHaveLength(30);
  await f.app.close();
});
