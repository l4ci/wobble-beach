import { isAdminPlaytest, type PlaytestVoteMessage } from '@wobble/shared/protocol';
import type { AdminPlaytest } from '@wobble/shared';
import { expect, it } from 'vitest';
import { memoryPlaytestStore } from '../src/playtest-store';
import { summarizePlaytest } from '../src/playtest-summary';
import { adminFixture } from './admin-http';

const START = Date.UTC(2026, 11, 28), MATCHES = { bot: 7, online: 2 };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
async function make(count: number, over: { on?: boolean; enabled?: boolean; matches?: () => Promise<typeof MATCHES> } = {}) {
  const store = memoryPlaytestStore();
  for (let i = 0; i < count; i++) await store.save({ id: id(i), device: (['keyboard', 'touch', 'gamepad'] as const)[i % 3]!, mode: i % 2 ? 'online' : 'bot',
    votes: { crouch: i % 4 ? 'up' : 'down', ...(i % 5 ? {} : { dive: 'up' as const }) }, comment: i % 2 ? '' : `Comment <b>${i}</b>` } satisfies PlaytestVoteMessage, START - 1000 + i);
  const f = await adminFixture(START, { store, matches: () => Promise.resolve(MATCHES), ...over }), admin = await f.signIn('admin@example.test', true);
  const get = (query = '', cookie: string | undefined = admin.cookie) => f.app.inject({ method: 'GET', url: `/admin/playtest${query}`, headers: cookie ? { cookie } : {} });
  return { ...f, store, get };
}

it('2982 gives an admin the numbers of the report and the comments newest first, and never the number of a device', async () => {
  const { app, store, get } = await make(12), res = await get(), body = res.json<AdminPlaytest>(), report = summarizePlaytest(await store.all(), MATCHES);
  expect([res.statusCode, res.headers['cache-control'], isAdminPlaytest(body)]).toEqual([200, 'no-store', true]);
  expect(body).toMatchObject({ asOf: new Date(START).toISOString(), votesOn: true, players: 12, matches: MATCHES, nextCursor: null });
  expect(body.moves).toEqual({ crouch: report.moves.crouch.all, spike: report.moves.spike.all, dive: report.moves.dive.all });
  expect(body.comments).toEqual(report.comments);
  expect(body.comments.map(c => c.comment)).toEqual([10, 8, 6, 4, 2, 0].map(i => `Comment <b>${i}</b>`));
  expect(body.comments[0]).toEqual({ day: '2026-12-27', device: 'touch', mode: 'bot', votes: { crouch: 'up', dive: 'up' }, comment: 'Comment <b>10</b>' });
  expect(res.body).not.toContain('00000000-0000-4000');
  await app.close();
});
it('2982 narrows votes and comments by controls and by bot or online, both at once', async () => {
  const { app, get } = await make(12);
  const touch = (await get('?controls=touch')).json<AdminPlaytest>(), both = (await get('?controls=touch&match=bot')).json<AdminPlaytest>();
  expect([touch.players, touch.moves.crouch, touch.matches]).toEqual([4, { up: 3, down: 1 }, MATCHES]);
  expect([both.players, both.comments.map(c => [c.device, c.mode])]).toEqual([2, [['touch', 'bot'], ['touch', 'bot']]]);
  for (const bad of ['?controls=phone', '?match=ranked', '?cursor=-1', '?cursor=x', '?cursor=1&cursor=2']) expect((await get(bad)).statusCode, bad).toBe(400);
  await app.close();
});
it('2982 sends the comments in pages of 50', async () => {
  const { app, get } = await make(240), seen: string[] = [];
  let cursor: string | null = '0', pages = 0;
  while (cursor !== null) {
    const page: AdminPlaytest = (await get(`?cursor=${cursor}`)).json();
    expect(page.comments.length).toBeLessThanOrEqual(50); expect(page.players).toBe(240);
    seen.push(...page.comments.map(c => c.comment)); cursor = page.nextCursor; pages++;
  }
  expect([pages, seen.length, new Set(seen).size]).toEqual([3, 120, 120]);
  await app.close();
});
it('2982 gives nothing to a player, a guest and a signed-out request', async () => {
  const { app, signIn, get } = await make(4), player = await signIn('player@example.test');
  for (const [cookie, status] of [[player.cookie, 403], ['', 401], ['wobble_session=made-up', 401]] as const) {
    const res = await app.inject({ method: 'GET', url: '/admin/playtest', headers: cookie ? { cookie } : {} });
    expect([res.statusCode, res.body.includes('Comment'), res.body.includes('crouch')]).toEqual([status, false, false]);
  }
  expect((await get()).statusCode).toBe(200);
  await app.close();
});
it('2982 says when the votes are off and still shows the old ones; a failed read is an error', async () => {
  for (const over of [{ enabled: false }, { on: false }]) {
    const { app, get } = await make(4, over);
    expect((await get()).json()).toMatchObject({ votesOn: false, players: 4 });
    await app.close();
  }
  const { app, get } = await make(1, { matches: () => Promise.reject(new Error('down')) }), res = await get();
  expect([res.statusCode, res.json()]).toEqual([503, { error: 'playtest-unavailable' }]);
  await app.close();
});
