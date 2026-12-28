import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { ROUTES, type Spectators, type WatchKind, type WatchList } from '@wobble/shared';
import type { AppDeps } from '../src/app';
import { memoryWorld } from '../src/memory-world';
import { createRooms, type Member, type RoomView } from '../src/rooms';
import { mayWatch } from '../src/watch';
import { testApp } from './test-app';
import { head, table, viewer } from './watch-table';

// Who may watch, as the host chose it (#2895): the server keeps the choice with the room and decides by it.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

const asks = (t: ReturnType<typeof table>) => [...t.asked.host, ...t.asked.guest].filter(a => a.on);

describe('a host who lets nobody watch (#2895)', () => {
  it('is not in the list, cannot be opened by a known id, and no player is asked for inputs', () => {
    const t = table(), id = t.id(), s = viewer();
    t.room({ spectators: 'none' });
    expect([t.running(), t.hub.open(id, s.v)]).toEqual([0, 'not-found']);
    t.pass(1_000);
    expect(asks(t)).toEqual([]);
  });

  it('ends watching at once and stops the players when the choice comes while somebody watches', () => {
    const t = table(), s = viewer();
    t.hub.open(t.id(), s.v); t.both(0, 120); t.skip(5_000);
    expect(t.asked.host.at(-1)!.on).toBe(true);
    t.room({ spectators: 'none' }); t.pass(250);
    expect([s.got.at(-1), s.state.closed]).toEqual([{ t: 'end', reason: 'unavailable' }, true]);
    expect([t.asked.host.at(-1)!.on, t.asked.guest.at(-1)!.on]).toEqual([false, false]);
  });

  it('stops the players also when the last spectator has just left', () => {
    const t = table(), s = viewer();
    t.hub.open(t.id(), s.v); t.both(0, 120); t.hub.leave(s.v); t.pass(250);
    expect(t.asked.host.at(-1)!.on, 'they go on for a while').toBe(true);
    t.room({ spectators: 'none' }); t.pass(250);
    expect([t.asked.host.at(-1)!.on, t.asked.guest.at(-1)!.on]).toEqual([false, false]);
  });

  it.each([
    ['a player comes back on a new connection', (t: ReturnType<typeof table>) => {
      t.room({ guest: null, held: 'guest', spectators: 'none' });
      t.room({ spectators: 'none', guest: { send: t.guest.send } });
    }],
    ['a rematch starts', (t: ReturnType<typeof table>) => { t.room({ running: false, spectators: 'none' }); t.room({ spectators: 'none' }); t.heads({ seed: 8 }); }],
    ['a rematch starts and the room never said that the match ended', (t: ReturnType<typeof table>) => { t.heads({ seed: 8 }); }],
  ])('keeps it when %s', (_, happens) => {
    const t = table({}), id = t.id();
    t.room({ spectators: 'none' });
    happens(t); t.pass(1_000);
    expect([t.running(), t.hub.open(id, viewer().v), asks(t)]).toEqual([0, 'not-found', []]);
  });

  it('does not show the rematch to those who watched the match before', () => {
    const t = table(), s = viewer();
    t.hub.open(t.id(), s.v); t.both(0, 120); t.skip(5_000);
    for (const m of [t.host, t.guest]) t.say(m, { t: 'watch-end', ticks: 120 });
    t.pass(6_000);
    expect(s.got.at(-1)).toMatchObject({ t: 'end', rematch: true });
    const heard = s.got.length, asked = asks(t).length;
    t.room({ running: false, spectators: 'none' }); t.room({ spectators: 'none' }); t.heads({ seed: 8 }); t.pass(180_000);
    expect(s.got.slice(heard)).toEqual([{ t: 'end', reason: 'over' }]);
    expect(asks(t)).toHaveLength(asked);
  });
});

async function socket(app: FastifyInstance) {
  const ws = await app.injectWS('/signal'), inbox: { t: string; code?: string; seat?: string; spectators?: true }[] = [];
  ws.on('message', raw => { inbox.push(JSON.parse(String(raw)) as { t: string }); });
  const of = (t: string) => inbox.filter(m => m.t === t);
  return { ws, inbox, of, send: (m: unknown) => ws.send(JSON.stringify(m)), heard: async (t: string, n = 1) => { for (let i = 0; i < 300 && of(t).length < n; i++) await pause(5); expect(of(t).length, t).toBeGreaterThanOrEqual(n); return of(t).at(-1)!; } };
}
const pause = (ms = 60) => new Promise(r => setTimeout(r, ms));
async function world(watch: AppDeps['watch'] = {}) {
  const now = () => 1_000_000, app = await testApp({ store: memoryWorld(now).store, now, watch });
  await app.ready();
  closers.push(() => app.close());
  const listed = async () => (await app.inject({ method: 'GET', url: `${ROUTES.watchMatches.path}?sim=7` })).json<WatchList>().matches;
  return { app, listed, host: await socket(app), guest: await socket(app) };
}
type World = Awaited<ReturnType<typeof world>>;
/** Two strangers in a public match, the only one that anybody could watch today. */
async function quick({ host, guest }: World): Promise<string> {
  host.send({ t: 'quick', build: 'abcdef012345' }); const { code } = await host.heard('room');
  guest.send({ t: 'quick', build: 'abcdef012345' }); await guest.heard('joined');
  return code!;
}
const play = async ({ host, guest }: World) => { host.send({ t: 'match', running: true }); await pause(); for (const s of [host, guest]) s.send({ t: 'watch-head', signedIn: false, head }); await pause(); };

describe('who may be watched (#2895)', () => {
  const open = { account: null, shows: null, signedIn: false, friends: null, out: false }, known = (friends: string[], shows = true) => ({ account: 'a', shows, signedIn: true, friends: new Set(friends), out: false });
  const MAY: Record<string, [string, WatchKind | null, Spectators | undefined, string | null, boolean][]> = {
    public: [['anybody', 'quick', undefined, null, true], ['anybody', 'quick', 'none', null, false], ['a friend', 'quick', 'none', 'f', false]],
    private: [
      ['a friend', null, 'friends', 'f', true], ['a friend', null, 'none', 'f', false], ['a friend of a host who said nothing', null, undefined, 'f', false],
      ['a stranger', null, 'friends', 'x', false], ['somebody without an account', null, 'friends', null, false],
    ],
  };
  it.each(Object.values(MAY).flat())('lets %s watch by kind and choice (%s, %s, %s): %s', (_, kind, spectators, viewer, may) => {
    for (const seats of [{ host: known(['f']), guest: open }, { host: open, guest: known(['f']) }]) expect(mayWatch({ kind, spectators, seats }, viewer)).toBe(may);
  });
  it('lets not even a friend watch while the other player hides the status, signed out or is not known', () => {
    for (const guest of [known([], false), { ...known([]), out: true }, { ...open, signedIn: true }, { ...open, signedIn: null }]) expect(mayWatch({ kind: null, spectators: 'friends', seats: { host: known(['f']), guest } }, 'f')).toBe(false);
  });
});

describe('the choice and the host seat (#2895)', () => {
  function room() {
    let view: RoomView | null = null;
    const rooms = createRooms({ now: () => 0, idleMs: 60_000, onRoom: (_, v) => { view = v; } });
    const member = (): Member => ({ send() {} }), host = member(), guest = member(), made = rooms.create(host);
    if ('error' in made) throw new Error(made.error);
    rooms.join(made.code, guest);
    rooms.setSpectators(host, 'friends');
    return { rooms, member, host, guest, ...made, said: () => view!.spectators };
  }
  it('does not go to another person who gets the seat', () => {
    const { rooms, member, host, code, said } = room();
    rooms.leave(host);
    expect(rooms.join(code, member())).toMatchObject({ role: 'host' });
    expect(said()).toBeUndefined();
  });
  it('stays for the host who comes back to the same seat', () => {
    const { rooms, member, host, code, seat, said } = room();
    rooms.leave(host, true);
    expect(rooms.join(code, member(), seat)).toMatchObject({ role: 'host', seat });
    expect(said()).toBe('friends');
  });
  it('stays when another guest comes', () => {
    const { rooms, member, guest, code, said } = room();
    rooms.leave(guest);
    expect(rooms.join(code, member())).toMatchObject({ role: 'guest' });
    expect(said()).toBe('friends');
  });
  it('stays none for the guest of a tournament match who comes back after a lost connection', () => {
    let view: RoomView | null = null;
    const rooms = createRooms({ now: () => 0, idleMs: 60_000, onRoom: (_, v) => { view = v; } }), said = () => view!.spectators;
    const member = (): Member => ({ send() {} }), host = member(), guest = member(), made = rooms.reserveChallenge(['anna', 'ben'], 'cup');
    if ('error' in made) throw new Error(made.error);
    rooms.join(made.code, host, made.hostSeat);
    const joined = rooms.join(made.code, guest, made.guestSeat);
    if ('error' in joined) throw new Error(joined.error);
    rooms.setSpectators(host, 'friends'); rooms.setSpectators(guest, 'none');
    rooms.leave(guest, true);
    expect(said(), 'while the guest is away').toBe('none');
    expect(rooms.join(made.code, member(), joined.seat)).toMatchObject({ role: 'guest' });
    expect(said()).toBe('none');
  });
});

describe('the choice on the signalling socket (#2895)', () => {
  it('is offered to a host only by a server that can show matches', async () => {
    const on = await world(), off = await world({ enabled: false });
    on.host.send({ t: 'create' }); off.host.send({ t: 'create' });
    expect((await on.host.heard('room')).spectators).toBe(true);
    expect(await off.host.heard('room')).not.toHaveProperty('spectators');
  });

  it('is offered again to a host that comes back on a new socket', async () => {
    const w = await world();
    w.host.send({ t: 'create' }); const { code, seat } = await w.host.heard('room');
    w.guest.send({ t: 'join', code }); expect(await w.guest.heard('joined'), 'a guest has no say').not.toHaveProperty('spectators');
    w.host.ws.terminate(); await w.guest.heard('peer-left');
    const back = await socket(w.app);
    back.send({ t: 'join', code, seat });
    expect(await back.heard('joined')).toMatchObject({ role: 'host', spectators: true });
  });

  it('holds for the room of the host, also after the connection of the host was lost', async () => {
    const w = await world();
    const code = await quick(w), { seat } = w.host.of('room')[0]!;
    w.host.send({ t: 'spectators', who: 'none' }); await play(w);
    expect(await w.listed()).toEqual([]);
    w.host.ws.terminate(); await w.guest.heard('peer-left');
    const back = await socket(w.app);
    back.send({ t: 'join', code, seat }); await back.heard('joined');
    await play({ ...w, host: back });
    expect(await w.listed()).toEqual([]);
    expect([...back.of('watch'), ...w.guest.of('watch')].filter(m => (m as { on?: boolean }).on)).toEqual([]);
  });

  it('is not the guest\'s, and says nothing when it is not one of the two', async () => {
    const w = await world();
    await quick(w);
    w.guest.send({ t: 'spectators', who: 'none' }); await play(w);
    expect(await w.listed()).toHaveLength(1);
    w.host.send({ t: 'spectators', who: 'everybody' });
    expect(await w.host.heard('error')).toMatchObject({ code: 'bad-request' });
    expect(await w.listed()).toHaveLength(1);
  });

  it('counts at once while the match runs', async () => {
    const w = await world();
    await quick(w); await play(w);
    expect(await w.listed()).toHaveLength(1);
    w.host.send({ t: 'spectators', who: 'none' }); await pause();
    expect(await w.listed()).toEqual([]);
  });

  it.each([['friends'], ['none'], [undefined]] as const)('leaves a private match closed to strangers (%s)', async who => {
    const w = await world();
    w.host.send({ t: 'create' }); const { code } = await w.host.heard('room');
    if (who) w.host.send({ t: 'spectators', who });
    w.guest.send({ t: 'join', code }); await w.guest.heard('joined');
    await play(w);
    expect(await w.listed()).toEqual([]);
    // Only where friends may watch do the players hear of it, and nobody is asked for inputs before one does.
    expect([w.host.of('watch').length, w.guest.of('watch').length]).toEqual(who === 'friends' ? [1, 1] : [0, 0]);
    expect([...w.host.of('watch'), ...w.guest.of('watch')].filter(m => (m as { on?: boolean }).on)).toEqual([]);
    expect(w.host.of('error')).toEqual([]);
  });
});

