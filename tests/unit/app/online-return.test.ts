import { describe, expect, it } from 'vitest';
import { onlineReturnTexts } from '../../../src/ui/components/online-return-texts';
import { adoptPageCertificate, pageCertificate } from '../../../src/app/online/page-certificate';
import { RANKED, UNRATED } from '../../../src/config/match-policy';
import { readOnlineReturn, writeOnlineReturn } from '../../../src/game/online-return';
import { PLAYTEST_RULES } from '../../../src/game/playtest';
import { pauseGame } from '../../../src/game/session';
import type { NetMsg } from '../../../src/net/protocol';
import { checksumMatch } from '../../../src/sim/checksum';
import type { InputFrame } from '../../../src/sim/types';
import { KEYS } from '../../../src/storage/keys';
import { IDLE, RULES, slowReplay, world } from './online-return-world';

describe('a new page offers the match of the closed one (#2964)', () => {
  it.each([['host', 'close'], ['host', 'crash'], ['guest', 'close'], ['guest', 'crash']] as const)('%s, %s: back into the same match, to one result', async (s, how) => {
    const toTheEnd = s === 'host' && how === 'crash';   // once is enough here: `game/online-return.test.ts` plays every case to its end
    const w = await world();
    await w.until(() => w.score('host').some(n => n > 0));
    await w.run(3_000);
    const before = [...w.score(w.other(s))];
    w.close(s, how);
    await w.run(4_000);
    const p = await w.reopen(s), side = s === 'host' ? 0 : 1;
    const v = p.returns.view()!;
    expect(v).toMatchObject({ state: 'away' });
    expect(v.score[0] + v.score[1]).toBeGreaterThan(0);
    expect((v as { seconds: number }).seconds).toBeLessThanOrEqual(56);
    p.returns.go();
    await w.until(w.playing, 10_000);
    expect(p.opened).toEqual([true]);
    expect(p.returns.view()).toBeNull();
    expect(w.o(s).side).toBe(side);
    expect(p.app.session.match.score[0] + p.app.session.match.score[1]).toBeGreaterThanOrEqual(before[0]! + before[1]!);
    if (!toTheEnd) { await w.run(2_000); expect(w.playing()).toBe(true); return; }
    await w.until(() => w.o('host').phase === 'ended' && w.o('guest').phase === 'ended');
    expect([w.o('host').endReason, w.o('guest').endReason]).toEqual(['over', 'over']);
    expect(checksumMatch(w.pages.host.app.session.match)).toBe(checksumMatch(w.pages.guest.app.session.match));
    await w.run(1_000);
    for (const d of Object.values(w.devs)) expect([d.kv.size, d.key, d.locked]).toEqual([0, null, null]);   // nothing outlives the match
  }, 15_000);   // a whole match, tick by tick

  it.each(['host', 'guest'] as const)('%s, back so fast that the other side still has the old link: the request for the inputs is not lost (#2970)', async s => {
    const w = await world();
    await w.until(() => w.score('host').some(n => n > 0));
    await w.run(3_000);
    const old = w.net.pair!;
    old.host.severed = old.guest.severed = true;   // no close reaches the player who stays
    w.close(s, 'crash');
    await w.run(200);
    const p = await w.reopen(s);
    p.returns.go();
    await w.until(w.playing, 3_000);
    expect(old[w.other(s)].readyState).toBe('closed');
    await w.run(2_000);
    expect(w.playing()).toBe(true);
  }, 15_000);

  it('a playtest keeps its moves over the second link that is made as soon as play stands still (#2970, #2982)', async () => {
    const w = await world({}, 'code', PLAYTEST_RULES);
    await w.run(3_000);
    const old = w.net.pair!;
    old.host.severed = old.guest.severed = true;   // the old link carries nothing, and no side hears that it ended
    await w.until(() => w.net.pair !== old && w.net.pair!.host.readyState === 'open' && old.host.readyState === 'closed', 5_000);
    await w.until(w.playing, 1_000);
    const crouches = (s: 'host' | 'guest') => (w.pages[s].app.session.match.blobs[1].mv?.low ?? 0) > 0;
    expect([crouches('host'), crouches('guest')]).toEqual([false, false]);
    w.devs.guest.low = true;
    await w.until(() => crouches('host') && crouches('guest'), 2_000);
    await w.run(3_000);
    expect(w.playing()).toBe(true);   // checksums still agree
  }, 15_000);

  // A search takes other steps than a code match to the same seat (`game/online-conn.ts`).
  it.each([['host', false], ['guest', false], ['host', true], ['guest', true]] as const)('%s of a searched match (Ranked: %s) joins its room again', async (s, ranked) => {
    const w = await world();
    for (const x of ['host', 'guest'] as const) Object.assign(w.o(x).conn, { quick: true, policy: ranked ? RANKED : UNRATED, rankedMode: ranked ? 'classic' : null });
    const { code, role } = w.o(s).conn;
    await w.run(5_000);
    w.close(s, 'crash');
    await w.run(3_000);
    const p = await w.reopen(s);
    p.returns.go();
    await w.until(w.playing, 10_000);
    expect(w.o(s).conn).toMatchObject({ code, role, quick: true, policy: ranked ? RANKED : UNRATED, rankedMode: ranked ? 'classic' : null });
  });

  it.each(['host', 'guest'] as const)('%s closes while the other side is paused: the pause goes on', async s => {
    const w = await world(), stay = w.other(s);
    await w.until(() => w.score('host').some(n => n > 0));
    pauseGame(w.pages[stay].app, { openMenu() {} });
    await w.run(3_000);
    w.close(s, 'crash');
    await w.run(1_000);
    (await w.reopen(s)).returns.go();
    await w.until(() => w.o(s).phase === 'paused-remote' && w.o(stay).phase === 'paused-local', 10_000);
  });

  it('the win streak that the closed page held back is there again, and the stored one stays lost until then', async () => {
    const w = await world({ held: 7 });
    await w.until(() => w.score('host').some(n => n > 0));
    await w.run(3_000);
    w.close('guest', 'crash');
    await w.run(3_000);
    const p = await w.reopen('guest');
    expect(p.app.session.stats.p!.rewardStreak).toBe(0);
    p.returns.go();
    await w.until(w.playing, 10_000);
    expect(p.app.session.stats.p!.rewardStreak).toBe(7);
  });

  it('twice in a row, from the record that the returned page keeps', async () => {
    const w = await world();
    await w.run(5_000);
    for (let i = 0; i < 2; i++) {
      w.close('guest', 'crash'); await w.run(2_000);
      (await w.reopen('guest')).returns.go();
      await w.until(w.playing, 10_000); await w.run(3_000);
    }
    expect(w.o('host').away[1]).toBeGreaterThan(4_000);
  });
});

describe('only the page that left can come back (#2964)', () => {
  it('a second open tab offers nothing while the first one plays, and changes nothing', async () => {
    const w = await world();
    await w.run(5_000);
    const first = w.pages.guest, second = await w.reopen('guest');
    w.pages.guest = first;
    expect(second.returns.view()).toBeNull();
    second.returns.go();
    await w.run(3_000);
    expect(w.playing()).toBe(true);
    expect(w.devs.guest.kv.has(KEYS.onlineReturn)).toBe(true);
    expect(second.opened).toEqual([]);
  });
  it('of two new tabs, one gets the match', async () => {
    const w = await world();
    await w.run(5_000);
    w.close('guest', 'crash'); await w.run(1_000);
    const a = await w.reopen('guest'), b = await w.reopen('guest');
    w.pages.guest = a;
    a.returns.go(); b.returns.go();
    await w.until(w.playing, 10_000);
    expect([a.opened, b.opened]).toEqual([[true], []]);
    await w.run(2_000);
    expect(b.returns.view()).toBeNull();
    expect(w.playing()).toBe(true);
  });
  it('a page without the certificate of the match gets no way in, and the other player wins', async () => {
    const w = await world();
    await w.until(() => w.score('host').some(n => n > 0)); await w.run(3_000);
    w.close('guest', 'crash'); w.devs.guest.key = { print: '99' } as unknown as RTCCertificate;
    await w.run(1_000);
    const p = await w.reopen('guest');
    p.returns.go();
    await w.run(61_000, 100);
    expect(w.o('host')).toMatchObject({ phase: 'ended', endReason: 'disconnected', departureEnd: { winner: 0 } });
    expect(p.opened).toEqual([]);
    expect(p.returns.view()).toMatchObject({ state: 'over' });
  });
  it('inputs that are not the ones this device has seen are refused', async () => {
    const w = await world();
    await w.run(8_000);
    w.close('guest', 'crash');
    const kv = { get: (k: string) => w.devs.guest.kv.get(k) ?? null, set: (k: string, v: string) => { w.devs.guest.kv.set(k, v); }, remove() {} };
    const r = readOnlineReturn(kv)!;
    expect(r.room!.check!.tick).toBeGreaterThan(0);
    writeOnlineReturn(kv, { ...r, room: { ...r.room!, check: { ...r.room!.check!, digest: '0'.repeat(32) } } });
    const p = await w.reopen('guest');
    p.returns.go();
    await w.run(5_000);
    expect(p.opened).toEqual([]);
    expect(p.returns.view()).toMatchObject({ state: 'over' });
  });
});

describe('what the page checks of the inputs it gets back (#2964)', () => {
  /** The inputs the player who stayed answers with, changed. */
  const answer = (w: Awaited<ReturnType<typeof world>>, change: (guest: InputFrame[]) => InputFrame[]) => {
    const l = w.o('host').lockstep!, real = l.past.bind(l);
    l.past = () => { const p = real(); return { ...p, frames: [p.frames[0], change([...p.frames[1]])] }; };
  };
  it('more of its own than it can have made', async () => {
    const w = await world();
    await w.run(5_000); w.close('guest', 'crash'); await w.run(2_000);
    answer(w, own => [...own, ...Array<InputFrame>(2_000).fill({ ...IDLE, right: true, axis: 1 })]);
    const p = await w.reopen('guest');
    p.returns.go(); await w.run(5_000);
    expect(p.opened).toEqual([]);
    expect(p.returns.view()).toMatchObject({ state: 'over' });
  });
  it('those before a second crash too, right after a return', async () => {
    const w = await world();
    await w.run(8_000); w.close('guest', 'crash'); await w.run(2_000);
    const first = await w.reopen('guest');
    first.returns.go(); await w.until(w.playing, 10_000);
    w.close('guest', 'crash'); await w.run(2_000);
    answer(w, own => own.map((f, t) => (t > 60 && t < 90 ? { ...f, jump: !f.jump } : f)));
    const p = await w.reopen('guest');
    p.returns.go(); await w.run(5_000);
    expect(p.opened).toEqual([]);
    expect(p.returns.view()).toMatchObject({ state: 'over' });
  });
});

describe('an honest page always gets back in (#2964)', () => {
  // Its last inputs never reached the other side: at every place between two checkpoints.
  it.each([0, 6, 12, 18, 24])('after its sending stalled, %i ticks past a checkpoint', async offset => {
    const w = await world();
    await w.run(5_000);
    await w.until(() => w.o('guest').runner!.stepped % 30 === offset);
    w.o('guest').channel!.send = () => {};
    await w.run(3_000);
    w.close('guest', 'close'); await w.run(1_000);
    const p = await w.reopen('guest');
    p.returns.go();
    await w.until(w.playing, 10_000);
    expect(p.opened).toEqual([true]);
  });
  it('after the clock of the device went back during the match', async () => {
    const w = await world();
    await w.run(4_000);
    w.devs.guest.clock = -3_600_000;
    await w.run(12_000);
    w.close('guest', 'crash'); await w.run(2_000);
    const p = await w.reopen('guest');
    p.returns.go();
    await w.until(w.playing, 10_000);
    expect(p.opened).toEqual([true]);
  });
});

describe('the end of the match (#2964)', () => {
  it('leaves nothing on either device, from the same moment on', async () => {
    const w = await world();
    await w.until(() => w.score('host').some(n => n > 0)); await w.run(3_000);
    expect([w.devs.host.kv.size, w.devs.guest.kv.size]).toEqual([1, 1]);
    w.pages.guest.svc.giveUp();
    expect(w.o('guest').phase).toBe('ended');
    expect(w.devs.guest.kv.size).toBe(0);
    for (let i = 0; i < 50 && w.o('host').phase !== 'ended'; i++) await w.run(1);
    expect([w.o('host').phase, w.devs.host.kv.size]).toEqual(['ended', 0]);
  });
});

describe('when there is no way back (#2964)', () => {
  it('both pages closed: neither one names a winner', async () => {
    const w = await world();
    await w.until(() => w.score('host').some(n => n > 0)); await w.run(3_000);
    w.close('host', 'crash'); w.close('guest', 'crash');
    await w.run(61_000, 100);
    for (const s of ['host', 'guest'] as const) {
      const v = (await w.reopen(s)).returns.view()!;
      expect(v.state).toBe('over');
      expect(onlineReturnTexts(v).line).not.toContain(v.opponent);
    }
  });
  it('both pages come back at the same time: nobody has the match any more, and both say so', async () => {
    const w = await world();
    await w.until(() => w.score('host').some(n => n > 0)); await w.run(3_000);
    w.close('host', 'crash'); w.close('guest', 'crash'); await w.run(2_000);
    const pages = [await w.reopen('host'), await w.reopen('guest')];
    for (const p of pages) p.returns.go();
    await w.run(61_000, 100);
    for (const p of pages) {
      expect(p.opened).toEqual([]);
      expect(p.app.session.online.phase).toBe('idle');
      expect(p.returns.view()).toMatchObject({ state: 'over' });
    }
    expect([w.devs.host.key, w.devs.guest.key]).toEqual([null, null]);
  });
  it('a slow page near the end of the time does not take the match up, and the player who stayed wins', async () => {
    const w = await world();
    await w.until(() => w.score('host').some(n => n > 0)); await w.run(3_000);
    w.close('guest', 'crash');
    const p = await w.reopen('guest');
    await w.until(() => (p.returns.view() as { seconds: number }).seconds <= 3);
    slowReplay.ms = 3_500;
    p.returns.go();
    await w.until(() => w.o('host').phase === 'ended', 10_000);
    expect(slowReplay.ms).toBe(0);
    expect(w.o('host')).toMatchObject({ endReason: 'disconnected', departureEnd: { winner: 0 } });
    expect(p.opened).toEqual([]);
    expect(p.app.session.online.phase).toBe('idle');
    expect(p.returns.view()).toMatchObject({ state: 'over' });
  });
  it('after the time the page says that the match is over, and keeps nothing of the seat', async () => {
    const w = await world();
    await w.until(() => w.score('host').some(n => n > 0)); await w.run(3_000);
    w.close('guest', 'crash');
    await w.run(61_000, 100);
    expect(w.o('host').endReason).toBe('disconnected');
    const p = await w.reopen('guest');
    expect(p.returns.view()).toMatchObject({ state: 'over' });
    expect(readOnlineReturn({ get: k => w.devs.guest.kv.get(k) ?? null, set() {}, remove() {} })!.room).toBeNull();
    expect(w.devs.guest.key).toBeNull();
    p.returns.dismiss();
    expect(p.returns.view()).toBeNull();
    expect(w.devs.guest.kv.size).toBe(0);
  });
  it('an offer that is not taken turns into that notice when its time is over', async () => {
    const w = await world();
    await w.until(() => w.score('host').some(n => n > 0)); await w.run(3_000);
    w.close('guest', 'crash');
    const p = await w.reopen('guest');
    await w.run(30_000, 100);
    expect((p.returns.view() as { seconds: number }).seconds).toBeLessThanOrEqual(30);
    await w.run(32_000, 100);
    expect(p.returns.view()).toMatchObject({ state: 'over' });
  });
  it('a playtest whose moves do not load any more ends for this page, and the other player wins as today (#2982)', async () => {
    const w = await world({}, 'code', PLAYTEST_RULES);
    await w.run(4_000);
    w.close('guest', 'crash'); await w.run(500);
    w.devs.guest.moves = () => Promise.reject(new Error('offline'));
    const p = await w.reopen('guest');
    p.returns.go();
    await w.run(6_000);
    expect(p.returns.view()).toMatchObject({ state: 'over' });
    expect([p.app.session.online.conn.phase, p.opened]).toEqual(['idle', []]);
    await w.until(() => w.o('host').phase === 'ended');
  });
  it('a playtest whose moves load for more than 10 seconds ends for this page too (#2982)', async () => {
    const w = await world({}, 'code', PLAYTEST_RULES);
    await w.run(4_000);
    w.close('guest', 'crash'); await w.run(500);
    w.devs.guest.moves = () => new Promise(() => {});
    const p = await w.reopen('guest');
    p.returns.go();
    await w.run(9_000);
    expect(p.returns.view()).toMatchObject({ state: 'joining' });
    await w.run(1_500);
    expect(p.returns.view()).toMatchObject({ state: 'over' });
    expect(p.app.session.online.conn.phase).toBe('idle');
  });
  it('the other player ended the match in the meantime', async () => {
    const w = await world();
    await w.run(4_000);
    w.close('guest', 'crash'); await w.run(500);
    w.pages.host.svc.leave();
    await w.run(1_000);
    const p = await w.reopen('guest');
    p.returns.go();
    expect(p.returns.view()).toMatchObject({ state: 'joining' });
    await w.run(6_000);
    expect(p.returns.view()).toMatchObject({ state: 'over' });
    expect(p.app.session.online.conn.phase).toBe('idle');
  });
  it('another build does not go on with it', async () => {
    const w = await world();
    await w.run(4_000);
    w.close('guest', 'crash');
    expect((await w.reopen('guest', 'c')).returns.view()).toMatchObject({ state: 'over' });
  });
  it('giving up drops it; the other side waits no longer than today', async () => {
    const w = await world();
    await w.until(() => w.score('host').some(n => n > 0)); await w.run(3_000);
    w.close('guest', 'crash');
    const p = await w.reopen('guest');
    p.returns.dismiss();
    expect([w.devs.guest.kv.size, w.devs.guest.key]).toEqual([0, null]);
    await w.run(60_500, 100);
    expect(w.o('host')).toMatchObject({ phase: 'ended', departureEnd: { winner: 0 } });
  });
  it('a start of something else online drops it', async () => {
    const w = await world();
    await w.run(4_000);
    w.close('guest', 'crash');
    const p = await w.reopen('guest');
    p.svc.quick();
    expect(p.returns.view()).toBeNull();
    expect(w.devs.guest.kv.size).toBe(0);
  });
  it('a browser that cannot keep the certificate records nothing', async () => {
    const w = await world();
    w.close('guest', 'crash');
    await w.run(61_000, 100);
    w.devs.host.storeWorks = false;
    w.pages.host.svc.leave(); w.devs.host.kv.clear();
    const s = w.pages.host.app.session.online;
    w.pages.host.returns.began({ side: 0, result: { rules: RULES, seed: 9, daytime: 'noon', seasons: [], delay: 3, maxPredictionTicks: 8, cosmetics: s.cosmetics }, seat: () => 'x', peer: 'y', challenge: false, weekendFactor: 1, ticket: null });
    await w.run(3_000);
    expect(w.devs.host.kv.size).toBe(0);
    expect(w.devs.host.locked).toBeNull();
  });
  it('a player with the old behaviour never answers: the page says so when the time is over, and that player wins as today', async () => {
    const w = await world();
    await w.until(() => w.score('host').some(n => n > 0)); await w.run(3_000);
    w.close('guest', 'crash'); await w.run(500);
    const old = w.pages.host.app.session.online;
    Object.defineProperty(old, 'returning', { get: () => true, set() {}, configurable: true });   // as if the request meant nothing to it
    const p = await w.reopen('guest');
    p.returns.go();
    await w.run(62_000, 50);
    expect(p.opened).toEqual([]);
    expect(p.returns.view()).toMatchObject({ state: 'over' });
    expect(old).toMatchObject({ phase: 'ended', departureEnd: { winner: 0 } });
  });
});

describe('the record (#2964)', () => {
  it('that does not read is none', () => {
    const kv = (raw: string) => ({ get: () => raw, set() {}, remove() {} });
    for (const raw of ['', '{', 'null', '[]', '{"build":"b"}']) expect(readOnlineReturn(kv(raw))).toBeNull();
  });
  it('holds no input of the players', async () => {
    const w = await world();
    await w.run(5_000);
    const raw = w.devs.host.kv.get(KEYS.onlineReturn)!;
    expect(raw.length).toBeLessThan(4_000);
    expect(raw).not.toMatch(/frames|jumpPressed|body/);
    const msg: NetMsg['t'] = 'history';
    expect(raw).not.toContain(msg);
  });
});

describe('two pages of one device (#2964)', () => {
  it('a second page that plays another match, or drops an offer, leaves the first one its way back', async () => {
    const w = await world();
    await w.run(3_000);
    const first = w.pages.guest, key = w.devs.guest.key, second = await w.reopen('guest');
    w.pages.guest = first;
    const o = first.app.session.online;
    second.returns.began({ side: 1, result: { rules: RULES, seed: 9, daytime: 'noon', seasons: [], delay: 3, maxPredictionTicks: 8, cosmetics: o.cosmetics }, seat: () => 'x', peer: 'y', challenge: false, weekendFactor: 1, ticket: null });
    second.returns.left(); second.returns.dismiss();
    await w.run(100);
    expect(w.devs.guest.key).toBe(key);
    expect(readOnlineReturn({ get: k => w.devs.guest.kv.get(k) ?? null, set() {}, remove() {} })!.room!.result.seed).toBe(o.seed);
    w.close('guest', 'crash'); await w.run(1_000);
    (await w.reopen('guest')).returns.go();
    await w.until(w.playing, 10_000);
  });
});

it('there is one page certificate: the one a returned page adopts is the one its links show (#2964)', () => {
  const files = import.meta.glob<string>('../../../src/**/*.ts', { eager: true, query: '?raw', import: 'default' });
  expect(Object.entries(files).filter(([, text]) => text.includes('.generateCertificate(')).map(([file]) => file.split('/src/')[1])).toEqual(['app/online/page-certificate.ts']);
  const adopted = {} as RTCCertificate;
  adoptPageCertificate(adopted);
  return expect(pageCertificate()).resolves.toBe(adopted);
});

it('an online match loads its own code, its end screen and the way back together (#2964)', () => {
  const wire = Object.values(import.meta.glob<string>('../../../src/app/wire/online.ts', { eager: true, query: '?raw', import: 'default' }))[0]!;
  expect(/matchCode: \(\) => Promise\.all\(\[([^\]]+)\]\)/.exec(wire)?.[1]).toBe('onlineCode.load(), h.matchScreens.onlineEnd.load(), h.returns.load()');
});
