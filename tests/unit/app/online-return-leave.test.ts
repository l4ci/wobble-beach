import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TourSocket } from '../../../src/net/tournament-room';
import { buildOnlineTournament, type CupInputs } from '../../../src/app/wire/online-tournament';
import { world, type Page, type Wire } from './online-return-world';

/** The way of each page to the server, by the address it connects to. */
const net = vi.hoisted(() => new Map<string, () => TourSocket>());
vi.mock('../../../src/net/tournament-room', () => ({ connectTournament: (url: string) => net.get(url)!() }));
vi.mock('../../../src/app/account-request', () => ({ createAccountRequests: () => ({ send: () => Promise.resolve({ kind: 'ok', status: 201, body: { pass: 'pass' } }) }) }));

/** The server cannot be reached. */
const down = { now: false };
const dead = (): TourSocket => ({ send() {}, onOpen() {}, onMessage() {}, onClose: cb => { queueMicrotask(cb); }, close() {} });
/** The tournament of a page as the app wires it. */
const wired: Wire = (page, connect) => {
  const tab = new Map<string, string>(), host = `ws://page-${net.size}`;
  net.set(`${host}/tournament`, () => (down.now ? dead() : connect()));
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => tab.get(k) ?? null, setItem: (k: string, v: string) => { tab.set(k, v); }, removeItem: (k: string) => { tab.delete(k); } });
  const look = { name: 'guest', country: 'DE', color: 'orange', ball: 'ball:logo', skin: { id: 'classic', parts: [] } };
  return buildOnlineTournament({
    core: { host: { app: page.app } }, account: { identity: { view: {} } }, menu: {}, live: { open() {}, cancel() {} },
    match: { debug: { signalUrl: `${host}/signal`, build: () => 'b' }, navigation: { changed() {} }, session: { toMainMenu() {} } },
    online: () => ({ look: () => look, returns: { at: page.returns }, onlineActions: { challenge: (room: Parameters<Page['svc']['challenge']>[0]) => { page.svc.challenge(room); }, leave: () => { page.svc.leave(); } } }),
    profileScreens: { cupScreen: { render() {} }, lazy: { when() {} } }, router: () => ({ show() {}, visible: () => null }),
  } as unknown as CupInputs);
};
beforeEach(() => { down.now = false; vi.stubGlobal('document', { addEventListener() {}, visibilityState: 'visible', hidden: false }); vi.stubGlobal('addEventListener', () => {}); });

async function closed() {
  const w = await world({}, 'cup');
  await w.until(() => w.score('host').some(n => n > 0)); await w.run(1_000);
  w.close('guest', 'crash'); await w.run(1_000);
  return { ...w, tab: async () => { const p = await w.reopen('guest', 'b', wired); await w.run(100); return p; } };
}

describe('leaving the tournament screen and the way back into its match (#2964)', () => {
  it('a tab whose place moved to another tab takes nothing from that tab when it goes to the menu', async () => {
    const w = await closed(), a = await w.tab(), b = await w.tab();
    expect(a.cup!.view()).toMatchObject({ phase: 'ended', reason: 'moved' });
    a.cup!.leave();
    await w.run(2_000);
    expect(b.returns.view()).toMatchObject({ state: 'away', cup: true });
    b.returns.go();
    await w.until(w.playing, 10_000);
    // The first tab stays open: when the second one closes too, it offers the match and holds the place again.
    w.close('guest', 'crash'); w.pages.guest = a;
    await w.run(3_000);
    expect(a.returns.view()).toMatchObject({ state: 'away', cup: true });
    expect(a.cup!.view()).toMatchObject({ phase: 'running', linked: true });
  });
  it('a tournament that could not be reached leaves the way back', async () => {
    const w = await closed();
    down.now = true;
    const p = await w.tab();
    await w.until(() => p.cup!.view().phase === 'ended', 20_000);
    expect(p.cup!.view().reason).toBe('offline');
    p.cup!.leave();
    expect(p.returns.view()).toMatchObject({ state: 'away', cup: true });
    down.now = false;
    p.returns.go();
    await w.until(w.playing, 10_000);
    await w.run(200);
    expect(p.cup!.view()).toMatchObject({ phase: 'running', linked: true, playing: true });
  });
  it('a player who gives the running tournament up has no way back', async () => {
    const w = await closed(), p = await w.tab();
    expect(p.cup!.view().phase).toBe('running');
    p.cup!.leave();
    expect(p.returns.view()).toBeNull();
    expect([w.devs.guest.kv.size, w.devs.guest.key]).toEqual([0, null]);
  });
  it('giving up another tournament keeps it', async () => {
    const w = await closed(), a = await w.tab(), b = await w.tab(), { settings } = a.cup!.view();
    a.cup!.leave(); a.cup!.create(settings); await w.run(100);
    expect(a.cup!.view().phase).toBe('room');
    a.cup!.leave(); await w.run(1_500);
    expect(b.returns.view()).toMatchObject({ state: 'away', cup: true });
  });
});
