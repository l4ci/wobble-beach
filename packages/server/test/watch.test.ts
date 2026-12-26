import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import { encodeInputBody, FRAME_RECORD_BYTES, inputFrames, writeFrameRecord, type FramePair } from '@wobble/shared/match';
import type { AppDeps } from '../src/app';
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
const look = (name: string) => ({ name, color: 'orange', ball: 'ball:logo', skin: { id: 'classic', parts: ['hat:1'] } });
const head = { seed: 7, sim: 7, rules: { mode: 'online', turbo: false, setsMode: 1 }, daytime: 'noon', seasons: ['xmas'], looks: [look('Anna'), look('Ben')] };

const BUILD = 'abcdef012345';
/** Lets the server read what was sent, before the test moves the clock. */
const settle = () => new Promise(resolve => setTimeout(resolve, 50));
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
  const m = await running(a), id = a.watch.ids()[0]!, viewer = await connect(a, '/watch');
  viewer.send({ t: 'open', id });
  const asked = [await m.host.next(), await m.guest.next()];
  return { ...m, id, viewer, asked };
}
const heads = (m: { host: Client; guest: Client }) => { m.host.send({ t: 'watch-head', head }); m.guest.send({ t: 'watch-head', head }); };

describe('live watching: the players (#2895)', () => {
  it('tells both seats of a running match that it can be shown, and asks for nothing while nobody watches', async () => {
    const m = await running(await start());
    expect(m.announced).toEqual([{ t: 'watch', on: false }, { t: 'watch', on: false }]);
  });

  it('asks both seats for the match from its first tick when the first spectator comes, and to stop when the last one goes', async () => {
    const m = await watching(await start());
    expect(m.asked).toEqual([{ t: 'watch', on: true, from: 0 }, { t: 'watch', on: true, from: 0 }]);
    const second = await connect(app!, '/watch');
    second.send({ t: 'open', id: m.id });
    second.ws.terminate(); await second.closed;
    expect(await m.host.next(150), 'a second spectator costs the players nothing').toBeNull();
    m.viewer.ws.terminate();
    expect(await m.host.next()).toEqual({ t: 'watch', on: false });
    expect(await m.guest.next()).toEqual({ t: 'watch', on: false });
  });

  it('asks only for the rest when somebody watches again', async () => {
    const m = await watching(await start());
    heads(m); m.host.send(inputs(0, 120)); m.host.send(inputs(120, 60)); m.guest.send(check(0, 120));
    await settle(); now += 4000; expect(await m.viewer.next()).toMatchObject({ t: 'match' }); await m.viewer.next();
    m.viewer.ws.terminate(); await m.host.next(); await m.guest.next();
    const again = await connect(app!, '/watch');
    again.send({ t: 'open', id: m.id });
    expect(await m.host.next()).toEqual({ t: 'watch', on: true, from: 180 });
    expect(await m.guest.next()).toEqual({ t: 'watch', on: true, from: 120 });
    expect(await again.next()).toMatchObject({ t: 'match' });
    expect(await again.next(), 'the log the server already has').toMatchObject({ t: 'inputs', from: 0, n: 120 });
  });

  it('asks a player again who comes back on a new socket', async () => {
    const m = await watching(await start());
    heads(m); m.host.send(inputs(0, 120)); m.guest.send(check(0, 120));
    m.guest.ws.terminate(); expect(await m.host.next()).toEqual({ t: 'peer-left' });
    const back = await connect(app!, '/signal');
    back.send({ t: 'join', code: m.code, seat: m.seat });
    const heard = [await back.next(), await back.next()];
    expect(heard).toContainEqual(expect.objectContaining({ t: 'joined' }));
    expect(heard).toContainEqual({ t: 'watch', on: true, from: 120 });
  });
});

describe('live watching: the spectator (#2895)', () => {
  it('hears the match and its inputs 5 seconds after the first of them was played, once both players agree', async () => {
    const m = await watching(await start());
    heads(m);
    m.host.send(inputs(0, 60)); m.host.send(inputs(60, 60, { sum: 99 }));
    const first = await m.viewer.next();
    expect(first).toEqual({ t: 'match', head });
    now += 60_000;
    expect(await m.viewer.next(), 'one word alone is not enough').toBeNull();
    m.guest.send(check(0, 120, { sum: 99 }));
    const parts = [await m.viewer.next(), await m.viewer.next()] as unknown as { body: string; n: number; sum?: number }[];
    expect(parts.flatMap(p => [...inputFrames(p.body, p.n)])).toEqual(frames.slice(0, 120));
    expect(parts[1]!.sum).toBe(99);
    m.host.send(inputs(120, 60)); m.host.send(inputs(180, 60)); m.guest.send(check(120, 120));
    await settle(); now += 3999;   // the part covers one second of play, so its first tick is 4999 ms old
    expect(await m.viewer.next()).toBeNull();
    now += 1;
    expect(await m.viewer.next()).toMatchObject({ t: 'inputs', from: 120, n: 60 });
  });

  it.each([
    ['other inputs', () => ({ ...check(0, 120), digest: 'f'.repeat(64) })],
    ['another state', () => check(0, 120, { sum: 98 })],
  ])('sees nothing of a match when the other player reports %s', async (_name, bad) => {
    const m = await watching(await start());
    heads(m); m.host.send(inputs(0, 120, { sum: 99 })); m.guest.send(bad());
    now += 60_000;
    const heard = [await m.viewer.next(), await m.viewer.next()];
    expect(heard).toContainEqual({ t: 'end', reason: 'unavailable' });
    expect(heard).not.toContainEqual(expect.objectContaining({ t: 'inputs' }));
    expect(await m.host.next()).toEqual({ t: 'watch', on: false });
    const late = await connect(app!, '/watch');
    late.send({ t: 'open', id: m.id });
    expect(await late.next()).toEqual({ t: 'error', code: 'not-found' });
  });

  it('sees nothing when the players do not agree on who plays', async () => {
    const m = await watching(await start());
    m.host.send({ t: 'watch-head', head });
    m.guest.send({ t: 'watch-head', head: { ...head, looks: [look('Anna'), look('Somebody famous')] } });
    expect(await m.viewer.next()).toEqual({ t: 'end', reason: 'unavailable' });
  });

  it('gets a clean name and never the room code, a seat or a field the design does not list', async () => {
    const m = await watching(await start());
    const extra = { ...head, ticket: 'T1', invite: 'I1', looks: [{ ...look('An\u202ena'), publicId: 'P1', country: 'DE' }, look('Ben')] };
    m.host.send({ t: 'watch-head', head: extra }); m.guest.send({ t: 'watch-head', head: extra });
    const got = await m.viewer.next();
    expect(got).toEqual({ t: 'match', head });
    expect(m.id).not.toContain(m.code);
  });

  it('hears the end after the last released tick', async () => {
    const m = await watching(await start());
    heads(m); m.host.send(inputs(0, 120)); m.guest.send(check(0, 120));
    m.host.send({ t: 'match', running: false });
    expect(await m.viewer.next()).toMatchObject({ t: 'match' });
    expect(await m.viewer.next(400), 'the last ticks keep their delay').toBeNull();
    // The rest of the match comes after the flag.
    m.host.send(inputs(120, 7)); m.guest.send(check(120, 7));
    await settle(); now += 4000;
    expect([await m.viewer.next(), await m.viewer.next(), await m.viewer.next()]).toEqual([
      expect.objectContaining({ from: 0, n: 120 }), expect.objectContaining({ from: 120, n: 7 }), { t: 'end', reason: 'over' }]);
  });

  it('starts over when a rematch begins before the server heard of the first end', async () => {
    const m = await watching(await start());
    heads(m); m.host.send(inputs(0, 120)); await m.viewer.next();
    m.host.send({ t: 'watch-head', head: { ...head, seed: 8 } });
    expect(await m.viewer.next()).toEqual({ t: 'end', reason: 'over' });
    expect(await m.host.next()).toEqual({ t: 'watch', on: false });
    const [id] = app!.watch.ids(), again = await connect(app!, '/watch');
    expect(id).not.toBe(m.id);
    again.send({ t: 'open', id });
    expect(await m.host.next()).toEqual({ t: 'watch', on: true, from: 0 });
  });

  it('cannot open a room that a code or a challenge made, a finished match or an unknown one', async () => {
    const a = await start();
    const m = await running(a, 'code');
    expect(m.announced[0]).toEqual({ t: 'watch', on: false });
    expect(a.watch.ids()).toEqual([]);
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
    await expect(connect(a, '/watch')).rejects.toThrow(/429/);
    await expect(connect(a, '/signal')).resolves.toBeTruthy();
  });

  it('ignores a stream nobody asked for', async () => {
    const m = await running(await start());
    heads(m); m.host.send(inputs(0, 600)); m.host.send({ t: 'watch-inputs', from: 0, n: 60, body: 'not a body' });
    expect(await m.host.next(200)).toBeNull();
  });

  it('refuses inputs that no player can make', async () => {
    const m = await watching(await start());
    heads(m); m.host.send({ t: 'watch-inputs', from: 0, n: 60, body: 'Azzzz*60' });
    expect([await m.viewer.next(), await m.viewer.next()]).toContainEqual({ t: 'end', reason: 'unavailable' });
  });
});
