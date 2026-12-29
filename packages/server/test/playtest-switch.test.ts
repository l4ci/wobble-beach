import type { ServerMsg } from '@wobble/shared';
import { afterEach, expect, it } from 'vitest';
import { memoryPlaytestStore } from '../src/playtest-store';
import { testApp } from './test-app';

const apps: Awaited<ReturnType<typeof testApp>>[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(a => a.close())); });

async function make(on: boolean) {
  const app = await testApp({ newSecret: () => 's', playtest: { store: memoryPlaytestStore(), on } });
  apps.push(app); await app.ready();
  const first = async (msg: object) => {
    const ws = await app.injectWS('/signal');
    const answer = new Promise<ServerMsg>(resolve => { ws.on('message', raw => { resolve(JSON.parse(String(raw)) as ServerMsg); }); });
    ws.send(JSON.stringify(msg));
    return answer;
  };
  return { app, first };
}

it('2982 the switch ends the whole playtest: no online, no votes, no search and no room; normal play goes on', async () => {
  const { app, first } = await make(false);
  expect((await app.inject({ method: 'GET', url: '/playtest' })).json()).toEqual({ votes: false, set: null });
  const vote = { id: '00000000-0000-4000-8000-000000000001', device: 'touch', mode: 'bot', votes: { crouch: 'up' }, comment: '' };
  const post = (payload: object) => app.inject({ method: 'POST', url: '/playtest/votes', payload });
  expect((await post(vote)).statusCode).toBe(404);
  expect((await post({ ...vote, votes: {} })).statusCode).toBe(204);
  expect(await first({ t: 'quick', build: 'aaaaaaaaaaaa', playtest: true })).toEqual({ t: 'error', code: 'bad-request' });
  expect(await first({ t: 'create', playtest: true })).toEqual({ t: 'error', code: 'bad-request' });
  expect(await first({ t: 'quick', build: 'aaaaaaaaaaaa' })).toMatchObject({ t: 'room' });
  expect(await first({ t: 'create' })).toMatchObject({ t: 'room' });
});
it('2982 switched on, a playtest search and a playtest room are taken', async () => {
  const { first } = await make(true);
  expect(await first({ t: 'quick', build: 'aaaaaaaaaaaa', playtest: true })).toMatchObject({ t: 'room' });
  expect(await first({ t: 'create', playtest: true })).toMatchObject({ t: 'room' });
});
