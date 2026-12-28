import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, type WatchList } from '@wobble/shared';
import { encodeInputBody, FRAME_RECORD_BYTES, inputFrames, writeFrameRecord, type FramePair } from '@wobble/shared/match';
import type { AppDeps } from '../src/app';
import { loadLiveWatch } from '../src/config';
import { testApp } from './test-app';

let app: FastifyInstance | undefined;
let now = 1_000_000;
afterEach(async () => { await app?.close(); app = undefined; now = 1_000_000; });

const start = async (deps: Partial<AppDeps> = {}) => { app = await testApp({ now: () => now, ...deps }); await app.ready(); return app; };

type Msg = { t: string } & Record<string, unknown>;
/** A socket plus an inbox; `next` gives null when nothing arrives in time. */
async function connect(a: FastifyInstance, path: string) {
  const ws: WebSocket = await a.injectWS(path);
  const inbox: Msg[] = [];
  let wake: (() => void) | null = null;
  ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as Msg); wake?.(); });
  const closed = new Promise<number>(resolve => ws.on('close', code => resolve(code)));
  return {
    ws, closed, send: (m: unknown) => ws.send(JSON.stringify(m)),
    async next(ms = 600): Promise<Msg | null> {
      if (!inbox.length) await new Promise<void>(resolve => { wake = resolve; setTimeout(resolve, ms); });
      wake = null;
      return inbox.shift() ?? null;
    },
  };
}
type Client = Awaited<ReturnType<typeof connect>>;

const frames: FramePair[] = Array.from({ length: 2400 }, (_, t) => [
  { left: t % 90 < 45, right: false, axis: 0, jump: t % 70 === 0, jumpPressed: t % 70 === 0, dragX: null },
  { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: t % 200 < 100 ? 500 + (t % 40) : null },
]);
const digest = (part: readonly FramePair[]): string => {
  const bytes = new DataView(new ArrayBuffer(part.length * 2 * FRAME_RECORD_BYTES));
  part.flat().forEach((f, i) => writeFrameRecord(bytes, i * FRAME_RECORD_BYTES, f));
  return createHash('sha256').update(new Uint8Array(bytes.buffer)).digest('hex');
};
const inputs = (from: number, n: number, extra = {}) => ({ t: 'watch-inputs', from, n, body: encodeInputBody(frames.slice(from, from + n)), ...extra });
const check = (from: number, n: number, extra = {}) => ({ t: 'watch-check', from, n, digest: digest(frames.slice(from, from + n)), ...extra });
const look = (name: string) => ({ name, country: 'DE', color: 'orange', ball: 'ball:logo', skin: { id: 'classic', parts: ['hat:1'] } });
const head = { seed: 7, sim: 7, rules: { mode: 'online', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 1, ballR: 22, maxTouches: 3 }, daytime: 'noon', seasons: ['xmas'], looks: [look('Anna'), look('Ben')] };

const BUILD = 'abcdef012345';
/** Lets the server read what was sent, before the test moves the clock. */
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const settle = () => wait(50);
/** What a new viewer hears first, once the log is up to the present. */
const match = (to: number, viewers = 1) => ({ t: 'match', id: expect.any(String), kind: 'quick', head, to, viewers });
const list = async (a: FastifyInstance, sim = 7) => { const res = await a.inject({ method: 'GET', url: `/watch/matches?sim=${sim}` }); return { status: res.statusCode, body: res.json<WatchList>(), headers: res.headers }; };
/** Both players say who plays, as every client does when it hears `watch`. */
async function heads(m: { host: Client; guest: Client }, of: object = head) {
  for (const c of [m.host, m.guest]) c.send({ t: 'watch-head', signedIn: false, head: of });
  await settle();
}
/** A running quick match: both seats have heard that the server can show it. */
async function running(a: FastifyInstance, kind: 'quick' | 'code' = 'quick') {
  const host = await connect(a, '/signal'), guest = await connect(a, '/signal');
  host.send(kind === 'quick' ? { t: 'quick', build: BUILD } : { t: 'create' });
  const room = await host.next();
  guest.send(kind === 'quick' ? { t: 'quick', build: BUILD } : { t: 'join', code: room!.code });
  const seat = await guest.next();
  await host.next();   // peer-joined
  host.send({ t: 'match', running: true });
  return { host, guest, code: String(room!.code), seat: String(seat!.seat), announced: [await host.next(), await guest.next()] };
}
/** A spectator on the only running public match, after both players were asked. */
async function watching(a: FastifyInstance) {
  const m = await running(a); await heads(m);
  const id = (await list(a)).body.matches[0]!.id, viewer = await connect(a, '/watch');
  viewer.send({ t: 'open', id });
  const asked = [await m.host.next(), await m.guest.next()];
  expect([await m.host.next(), await m.guest.next()]).toEqual([{ t: 'viewers', n: 1 }, { t: 'viewers', n: 1 }]);
  return { ...m, id, viewer, asked };
}

describe('live watching: the players (#2895)', () => {
  it('tells both seats of a running match that it can be shown, and asks for nothing while nobody watches', async () => {
    const m = await running(await start());
    expect(m.announced).toEqual([{ t: 'watch', on: false, key: expect.any(String) }, { t: 'watch', on: false, key: expect.any(String) }]);
    expect(m.announced[0]!.key).not.toBe(m.announced[1]!.key);
  });

  it('asks both seats for the match from its first tick when the first spectator comes, and to stop 30 seconds after the last one went', async () => {
    const m = await watching(await start());
    expect(m.asked).toMatchObject([{ t: 'watch', on: true, as: 'inputs', from: 0 }, { t: 'watch', on: true, as: 'check', from: 0 }]);
    const second = await connect(app!, '/watch');
    second.send({ t: 'open', id: m.id });
    second.ws.terminate(); await second.closed;
    expect(await m.host.next(150), 'a second spectator costs the players nothing').toBeNull();
    m.viewer.ws.terminate(); await m.viewer.closed; await settle();
    await wait(300); now += 29_000;
    expect([await m.host.next(), await m.guest.next()]).toEqual([{ t: 'viewers', n: 0 }, { t: 'viewers', n: 0 }]);
    expect(await m.host.next(300)).toBeNull();
    now += 1000;
    expect(await m.host.next()).toMatchObject({ t: 'watch', on: false });
    expect(await m.guest.next()).toMatchObject({ t: 'watch', on: false });
  });

  it('asks only for the rest when somebody watches again', async () => {
    const m = await watching(await start());
    m.host.send(inputs(0, 120)); m.host.send(inputs(120, 60)); m.guest.send(check(0, 120));
    await settle(); now += 5000; expect(await m.viewer.next()).toEqual(match(120)); await m.viewer.next();
    m.viewer.ws.terminate(); await m.viewer.closed; await wait(300); now += 30_000; for (const c of [m.host, m.guest]) expect([await c.next(), await c.next()]).toMatchObject([{ t: 'viewers', n: 0 }, { t: 'watch', on: false }]);
    const again = await connect(app!, '/watch');
    again.send({ t: 'open', id: m.id });
    expect(await m.host.next()).toMatchObject({ t: 'watch', on: true, from: 180 });
    expect(await m.guest.next()).toMatchObject({ t: 'watch', on: true, from: 120 });
    expect(await again.next(300), 'waits until the log is up to the present, so nobody sees an old scene first').toBeNull();
    m.host.send(inputs(180, 60)); m.guest.send(check(120, 120)); await settle(); now += 5000;
    expect(await again.next()).toEqual(match(240));
    expect(await again.next(), 'the log the server already has').toMatchObject({ t: 'inputs', from: 0, n: 120 });
  });

  it('asks a player again who comes back on a new socket', async () => {
    const m = await watching(await start());
    m.host.send(inputs(0, 120)); m.guest.send(check(0, 120));
    m.guest.ws.terminate(); expect(await m.host.next()).toEqual({ t: 'peer-left' });
    now += 5000; expect(await m.viewer.next(), 'the socket was lost, so the host counts alone').toEqual(match(120));
    const back = await connect(app!, '/signal');
    back.send({ t: 'join', code: m.code, seat: m.seat });
    const heard = [await back.next(), await back.next(), await back.next()];
    expect(heard).toContainEqual({ t: 'viewers', n: 1 });
    expect(heard).toContainEqual(expect.objectContaining({ t: 'joined' }));
    expect(heard).toContainEqual({ t: 'watch', on: true, as: 'check', from: 120, key: m.announced[1]!.key });
  });
});

describe('live watching: a lost socket and a player who leaves (#2895)', () => {
  it('has the guest send the inputs when the host loses its socket', async () => {
    const m = await watching(await start());
    m.host.ws.terminate();
    expect(await m.guest.next()).toEqual({ t: 'peer-left' });
    expect(await m.guest.next()).toEqual({ t: 'watch', on: true, as: 'inputs', from: 0, key: m.announced[1]!.key });
    m.guest.send(inputs(0, 60)); await settle(); now += 5000;
    expect(await m.viewer.next()).toEqual(match(60));
    expect(await m.viewer.next()).toMatchObject({ t: 'inputs', from: 0, n: 60 });
  });
  it('keeps the room while the guest sends alone for longer than a silent room may stay', async () => {
    const a = await start(), m = await watching(a);
    m.host.ws.terminate(); await m.guest.next(); await m.guest.next();
    for (let i = 0; i < 9; i++) {
      now += 50_000; m.guest.send(inputs(i * 60, 60)); await settle();
      const visitor = await connect(a, '/signal');
      visitor.send({ t: 'create' }); await visitor.next();   // the server drops silent rooms now
      visitor.ws.terminate(); await visitor.closed;
    }
    expect(m.guest.ws.readyState).toBe(m.guest.ws.OPEN);
    now += 5000; const got = []; for (let msg = await m.viewer.next(400); msg; msg = await m.viewer.next(400)) got.push(msg);
    expect(got.filter(msg => msg.t === 'inputs')).toHaveLength(9);
    expect(got.filter(msg => msg.t === 'end')).toEqual([]);
  });
  it('asks the guest for nothing when the host leaves', async () => {
    const m = await watching(await start());
    m.host.send({ t: 'leave' });
    expect(await m.guest.next()).toEqual({ t: 'peer-left' });
    expect(await m.guest.next(200)).toBeNull();
  });
});

describe('live watching: the spectator (#2895)', () => {
  it('hears the match and its inputs 5 seconds after the last of them was played, once both players agree', async () => {
    const m = await watching(await start());
    m.host.send(inputs(0, 60)); m.host.send(inputs(60, 60, { sum: 99 }));
    await settle(); now += 60_000;
    expect(await m.viewer.next(), 'one word alone is not enough').toBeNull();
    m.guest.send(check(0, 120, { sum: 99 }));
    expect(await m.viewer.next()).toEqual(match(120));
    const parts = [await m.viewer.next(), await m.viewer.next()] as unknown as { body: string; n: number; sum?: number }[];
    expect(parts.flatMap(p => [...inputFrames(p.body, p.n)])).toEqual(frames.slice(0, 120));
    expect(parts[1]!.sum).toBe(99);
    m.host.send(inputs(120, 60)); m.host.send(inputs(180, 60)); m.guest.send(check(120, 120));
    await settle(); now += 4999;   // since its last tick was played
    expect(await m.viewer.next()).toBeNull();
    now += 1;
    expect(await m.viewer.next()).toMatchObject({ t: 'inputs', from: 120, n: 60 });
  });

  it('joins at the present: a long log comes first, and the first picture waits for its end', async () => {
    const m = await watching(await start());
    m.host.send(inputs(0, 600)); m.host.send(inputs(600, 600)); m.guest.send(check(0, 600)); m.guest.send(check(600, 600));
    await settle(); now += 5000;
    expect(await m.viewer.next(), 'full parts: the player is still catching up').toBeNull();
    m.host.send(inputs(1200, 120)); m.guest.send(check(1200, 120)); await settle(); now += 5000;
    expect(await m.viewer.next()).toEqual(match(1320));
    const second = await connect(app!, '/watch');
    second.send({ t: 'open', id: m.id });
    expect(await second.next(), 'the next one waits for nothing').toEqual(match(1320, 2));
  });

  it('hears how many watch', async () => {
    const m = await watching(await start());
    m.host.send(inputs(0, 120)); m.guest.send(check(0, 120)); await settle(); now += 5000;
    expect(await m.viewer.next()).toEqual(match(120)); await m.viewer.next();
    const second = await connect(app!, '/watch');
    second.send({ t: 'open', id: m.id }); await settle(); now += 5000;
    expect(await m.viewer.next()).toEqual({ t: 'viewers', n: 2 });
    second.ws.terminate(); await second.closed; await settle(); now += 5000;
    expect(await m.viewer.next()).toEqual({ t: 'viewers', n: 1 });
  });

  it.each([
    ['other inputs', () => ({ ...check(0, 120), digest: 'f'.repeat(64) })],
    ['another state', () => check(0, 120, { sum: 98 })],
  ])('sees nothing of a match when the other player reports %s', async (_name, bad) => {
    const m = await watching(await start());
    m.host.send(inputs(0, 120, { sum: 99 })); m.guest.send(bad());
    now += 60_000;
    const heard = [await m.viewer.next(), await m.viewer.next()];
    expect(heard).toContainEqual({ t: 'end', reason: 'unavailable' });
    expect(heard).not.toContainEqual(expect.objectContaining({ t: 'inputs' }));
    expect(await m.host.next()).toMatchObject({ t: 'watch', on: false });
    const late = await connect(app!, '/watch');
    late.send({ t: 'open', id: m.id });
    expect(await late.next()).toEqual({ t: 'error', code: 'not-found' });
  });

  it('sees nothing when the players do not agree on who plays', async () => {
    const m = await running(await start());
    m.host.send({ t: 'watch-head', signedIn: false, head });
    m.guest.send({ t: 'watch-head', signedIn: false, head: { ...head, looks: [look('Anna'), look('Somebody famous')] } });
    await settle();
    expect((await list(app!)).body).toEqual({ running: 0, matches: [] });
  });

  it('gets a clean name and never the room code, a seat or a field the design does not list', async () => {
    const m = await running(await start());
    await heads(m, { ...head, ticket: 'T1', invite: 'I1', looks: [{ ...look('An\u202ena'), publicId: 'P1' }, look('Ben')] });
    const { body } = await list(app!), id = body.matches[0]!.id;
    expect(body).toEqual({ running: 1, matches: [{ id, kind: 'quick', score: [0, 0], viewers: 0, full: false, looks: head.looks }] });
    const viewer = await connect(app!, '/watch');
    viewer.send({ t: 'open', id }); await m.host.next(); await m.guest.next();
    m.host.send(inputs(0, 120)); m.guest.send(check(0, 120)); await settle(); now += 5000;
    expect(await viewer.next()).toEqual(match(120));
    expect(id).not.toContain(m.code);
  });

  it('hears the end after the last released tick', async () => {
    const m = await watching(await start());
    m.host.send(inputs(0, 120)); m.guest.send(check(0, 120));
    m.host.send({ t: 'match', running: false });
    expect(await m.viewer.next(400), 'the last ticks keep their delay').toBeNull();
    expect((await list(app!)).body.running, 'an ended match is not in the list').toBe(0);
    // The rest of the match comes after the flag.
    m.host.send(inputs(120, 7)); m.guest.send(check(120, 7));
    await settle(); now += 5000;
    expect([await m.viewer.next(), await m.viewer.next(), await m.viewer.next(), await m.viewer.next()]).toEqual([
      match(127),       expect.objectContaining({ from: 0, n: 120 }), expect.objectContaining({ from: 120, n: 7 }), { t: 'end', reason: 'over', rematch: true }]);
  });

  it('starts over when a rematch begins before the server heard of the first end', async () => {
    const m = await watching(await start());
    m.host.send(inputs(0, 120)); await settle();
    m.guest.send({ t: 'watch-head', signedIn: false, head: { ...head, seed: 8 } });   // whichever side is first
    expect(await m.viewer.next()).toEqual({ t: 'end', reason: 'over', rematch: true });
    expect(await m.host.next()).toMatchObject({ t: 'watch', on: false });
    expect((await list(app!)).body.running, 'the other side still speaks of the old match').toBe(0);
    m.host.send({ t: 'watch-head', signedIn: false, head: { ...head, seed: 8 } }); await settle();
    const { id } = (await list(app!)).body.matches[0]!, again = await connect(app!, '/watch');
    expect(id).not.toBe(m.id);
    again.send({ t: 'open', id });
    expect(await m.host.next()).toMatchObject({ t: 'watch', on: true, from: 0 });
  });

  it('never hears of a room that a code made, and the server asks its players for nothing', async () => {
    const a = await start(), host = await connect(a, '/signal'), guest = await connect(a, '/signal');
    host.send({ t: 'create' });
    guest.send({ t: 'join', code: (await host.next())!.code }); await guest.next(); await host.next();
    host.send({ t: 'match', running: true });
    expect([await host.next(200), await guest.next(50)]).toEqual([null, null]);
    await heads({ host, guest });
    expect((await list(a)).body).toEqual({ running: 0, matches: [] });
    const viewer = await connect(a, '/watch');
    viewer.send({ t: 'open', id: 'nope' });
    expect(await viewer.next()).toEqual({ t: 'error', code: 'not-found' });
  });

  it('has its own limits: per match and in total, apart from the players', async () => {
    const a = await start({ watch: { perMatch: 1, total: 2 } });
    const m = await watching(a);
    const second = await connect(a, '/watch');
    second.send({ t: 'open', id: m.id });
    expect(await second.next()).toEqual({ t: 'error', code: 'full' });
    expect((await list(a)).body.matches[0]).toMatchObject({ viewers: 1, full: true });
    await expect(connect(a, '/watch')).rejects.toThrow(/429/);
    await expect(connect(a, '/signal')).resolves.toBeTruthy();
  });

  it('ignores a stream nobody asked for', async () => {
    const m = await running(await start());
    await heads(m); m.host.send(inputs(0, 600)); m.host.send({ t: 'watch-inputs', from: 0, n: 60, body: 'not a body' });
    expect(await m.host.next(200)).toBeNull();
  });

  it.each(['Azzzz*60', 'Fg*60', 'Fw*60'])('refuses inputs that no player of a match one can watch can make: %s', async body => {   // Fg, Fw: the moves of the playtest (#2982)
    const m = await watching(await start());
    m.host.send({ t: 'watch-inputs', from: 0, n: 60, body });
    expect([await m.viewer.next(), await m.viewer.next()]).toContainEqual({ t: 'end', reason: 'unavailable' });
  });
});

describe('live watching: the list (#2895)', () => {
  it('shows a running match with its score of 5 seconds ago, only to a viewer who can play it back', async () => {
    const m = await running(await start());
    expect((await list(app!)).body, 'nobody said yet who plays').toEqual({ running: 0, matches: [] });
    await heads(m);
    m.host.send({ t: 'watch-score', score: [1, 0] }); m.guest.send({ t: 'watch-score', score: [0, 9] }); await settle();
    expect((await list(app!)).body.matches[0]!.score).toEqual([0, 0]);
    now += 3000; m.host.send({ t: 'watch-score', score: [2, 0] }); await settle(); now += 2000;
    expect((await list(app!)).body.matches[0]!.score, 'the host counts, the guest has no say').toEqual([1, 0]);
    now += 3000;
    const got = await list(app!);
    expect(got.body.matches[0]!.score).toEqual([2, 0]);
    expect(got.headers['cache-control']).toBe('no-store');
    expect((await list(app!, 8)).body, 'another simulation version').toEqual({ running: 0, matches: [] });
    expect((await app!.inject({ method: 'GET', url: '/watch/matches' })).statusCode).toBe(400);
  });

  it('is full everywhere once all places of the server are taken', async () => {
    await watching(await start({ watch: { total: 1 } }));
    expect((await list(app!)).body.matches[0]).toMatchObject({ viewers: 1, full: true });
  });

  it('is off as a whole when the server says so: no word to the players, no list, no socket', async () => {
    const a = await start({ watch: { enabled: false } }), m = await running(a);
    expect(m.announced).toEqual([null, null]);
    expect((await a.inject({ method: 'GET', url: '/watch/matches?sim=7' })).statusCode).toBe(404);
    await expect(connect(a, '/watch')).rejects.toThrow(/404/);
  });

  it.each([[undefined, true], ['', true], ['1', true], ['on', true], ['0', false], ['off', false], ['false', false]])('LIVE_WATCH=%s is %s', (value, on) => {
    expect(loadLiveWatch({ LIVE_WATCH: value })).toBe(on);
  });
  it('refuses a LIVE_WATCH it does not know, so a typing error does not leave watching on', () => { expect(() => loadLiveWatch({ LIVE_WATCH: 'of' })).toThrow(/LIVE_WATCH/); });
});
