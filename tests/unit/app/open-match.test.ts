import { MOVES } from '../../../src/sim/moves';
import { TEAM } from '../../../src/sim/team';
import { installMoves } from '../../../src/sim/moves-port';
import { installTeam } from '../../../src/sim/tower-port';
import { selectTeam } from '../../../src/game/team-match';
import { wireBonusRun } from '../../../src/app/bonus-run';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import * as G from '../../../src/game/session';
import type { MatchTicketEnd } from '../../../src/game/session';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { runMatch } from '../../../src/game/run-match';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { createSessionFacade } from '../../../src/app/session-facade';
import type { SkinRef } from '../../../src/config/types';
import type { LocalTickets } from '../../../src/app/local-tickets';
import { createOpenMatches } from '../../../src/app/open-match';
import { createOpenMatchStore, OPEN_MATCH_LIFE_MS, readOpenMatches } from '../../../src/storage/open-match';
import { KEYS } from '../../../src/storage/keys';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { quantDrag } from '../../../src/sim/input-grid';
import { mathRng, seededRng } from '../../../src/sim/rng';
import { checksumMatch } from '../../../src/sim/checksum';
import { isMatchRunning } from '../../../src/sim/phase-class';
import { onlineMatch } from '../../../src/game/online-match';
import type { HandshakeResult } from '../../../src/net/handshake';
import type { Cosmetics } from '../../../src/net/protocol';
import { newPlayerStats, newTournament } from '../../../src/tournament/model';
import { nextMatch, startRun } from '../../../src/tournament/run';
import { fakeLink } from '../net/fake-channel';
import { stubDocument } from '../ui/fake-dom';
import { fakePorts } from '../ui/fake-ports';
import { mountOnlineEnd, type OnlineEndPorts } from '../../../src/ui/screens/online-end';
import { RANKED, UNRATED } from '../../../src/config/match-policy';
import type { Profile } from '../../../src/config/types';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));

const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const DAY = 24 * 60 * 60_000;   // the epoch is a Thursday
const noop = () => {};
const settle = () => new Promise<void>(r => setTimeout(r, 5));
const profile = (id: string, name: string, color: Profile['color']): Profile => ({
  id, name, color, device: 'arrows', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', skin: { id: 's', parts: [] }, inventory: ['ball:logo'],
});
const PROFILE = profile('p1', 'Ann', 'Orange'), OTHER = profile('p2', 'Ben', 'Blau');

function memoryKv(): KeyValueStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); }, keys: () => [...map.keys()] };
}

/** One page of the app: a session, its facade and the open-match service on a shared storage. */
function page(kv: KeyValueStore, clock: { now: number }, opt: { tab?: string; owners?: string[]; taken?: { expiresAt: number }; weekendFactor?: number; skinParts?: Parameters<typeof createSessionFacade>[0]['skinParts'] } = {}) {
  const rng = seededRng(31), app = createAppState({ createFxState, rng }), s = app.session;
  s.streaks[1] = { cur: 0, best: 0 }; s.mode = 'bot'; s.level = 1;
  s.custom.on = true; s.custom.points = 5; s.custom.sets = 1; s.custom.deuce = false;
  const owners = opt.owners ?? ['p1'];
  // The collection: A (p1) is active, B (p2) is the other profile on this device.
  s.profiles = [PROFILE, OTHER]; s.profile = PROFILE;
  const notStored: (() => boolean)[] = [];
  const open = createOpenMatches({ notStored: current => { notStored.push(current); }, kv, now: () => clock.now, session: s, profileIds: () => owners, tab: opt.tab ?? 'tab-a',
    tickets: { takenOf: () => opt.taken ? { account: null, profiles: ['p1', null], expiresAt: opt.taken.expiresAt } as never : null } });
  const ended: MatchTicketEnd[] = [], restored: string[] = [];
  const calls = { notStored, given: 0, settled: 0, refused: 0, unusable: 0, afterGiveUp: 0, started: [] as string[], menus: [] as string[] };
  const deps: G.SessionDeps = { rng, profileOf: () => PROFILE, burstConfetti: noop, buzz: noop, tourRecord: noop,
    recordProfileGame: () => { calls.settled++; }, recordGiveUp: () => { calls.given++; }, saveStreak: noop,
    openMenu: kind => { calls.menus.push(kind); }, closeMenu: noop, showTournamentUi: noop, flashControlHint: noop,
    replay: { meta: () => ({ id: 'replay-1', createdAt: 1, build: 'test' }), save: noop }, openMatch: open.sink, ticketEnded: e => { ended.push(e); }, weekendFactor: () => opt.weekendFactor ?? 1 };
  const run = wireBonusRun({ S: s, kv, rng: { ...rng, next: () => 77 / 0x100000000 }, openMatches: open, profiles: { recordRunBest: noop },
    session: { openClosesStart: () => facade.openClosesStart(), startMatch: () => facade.startMatch(), continueOpenMatch: () => { facade.continueOpenMatch(); } } });
  deps.runEnded = run.ended;
  const runLeft: string[] = [];
  const facade: ReturnType<typeof createSessionFacade> = createSessionFacade({ runRival: async at => run.rivalOf(at), afterRun: o => { runLeft.push(o.end); }, app, deps: () => deps, navigation: () => ({ changed: noop }), game: G, rerollAfterQuit: noop, afterMainMenu: noop, ...(opt.skinParts ? { skinParts: opt.skinParts } : {}),
    tickets: { start: () => ({ kind: 'now', ticket: null, unpaid: false }), primeTournament: noop, restore: (id: string) => { restored.push(id); } } as unknown as LocalTickets,
    afterGiveUp: () => { calls.afterGiveUp++; }, matchStarted: (_m, how) => { calls.started.push(how); },
    openMatch: { entry: open.entry, claim: open.claim, now: () => clock.now, close: open.close, markUnpaid: open.markUnpaid, refused: () => { calls.refused++; }, unusable: () => { calls.unusable++; } } });
  const sinks: EffectSinks = { hud: s.hud, faces: s.faces, mode: () => s.mode, rand: () => 0, lost: () => false, blobColor: i => s.match.blobs[i].color, nameOf: i => s.playerNames[i],
    hitSound: noop, wallSound: noop, netSound: noop, jumpSound: noop, landSound: noop, sandSound: noop, pointSound: noop, matchEndSound: noop, countdownSound: noop, serveSound: noop,
    buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop, onGameOver: w => G.gameOver(app, w, s.match.stats, deps), onNextSet: noop, onMatchRestarted: noop, onTournamentDue: noop };
  const controls = () => [{ ...idle, dragX: quantDrag(s.match.ball.x - 35), jump: s.match.ball.y > 300 }, idle] as const;
  const tick = (n = 1) => { for (let i = 0; i < n && s.match.phase !== 'over'; i++) G.tickGame(app, { rng: mathRng, controls, updateDecor: noop, sinks, openMatch: deps.openMatch }); };
  const untilPoint = () => { for (let i = 0; i < 100_000 && s.match.score[0] + s.match.score[1] === 0; i++) tick(); };
  return { runLeft, run, app, s, open, facade, calls, tick, untilPoint, deps, owners, ended, restored };
}

async function started(kv = memoryKv(), clock = { now: 1_000_000 }) {
  const a = page(kv, clock);
  expect(a.facade.newGame()).toBe(true);
  a.untilPoint(); a.tick(40); a.facade.pauseGame();
  return { kv, clock, a };
}

describe('the open bot match across a reload (#2407)', () => {
  it('keeps the started match for the profile with the stored limit', async () => {
    const { a, clock } = await started();
    const view = a.open.view()!;
    expect(view.state).toBe('open');
    expect(view.opponent).toBe(G.nameOf(a.app, 1));
    expect(view.expiresAt).toBe(clock.now + OPEN_MATCH_LIFE_MS);
    expect(view.sets[0] + view.sets[1] + view.score[0] + view.score[1]).toBeGreaterThan(0);
  });

  it('continues on the pause screen at the stored tick and ends like a match without a break', async () => {
    const { kv, clock, a } = await started();
    const stored = a.s.match, atCut = checksumMatch({ ...stored, phase: a.s.pausedFrom! });
    const b = page(kv, clock);
    b.facade.continueOpenMatch();
    await settle();
    expect(b.s.match.phase).toBe('paused');
    expect(b.calls.menus).toEqual(['pause']);
    expect(checksumMatch({ ...b.s.match, phase: b.s.pausedFrom! })).toBe(atCut);
    expect(b.calls.started).toEqual(['resume']);
    b.facade.resumeGame();
    for (let i = 0; i < 100_000 && b.s.match.phase !== 'over'; i++) b.tick();
    expect(b.s.match.phase).toBe('over');
    expect(b.calls.settled).toBe(1);
    expect(b.open.entry()).toBeNull();
    // the same match without the break
    const whole = page(memoryKv(), clock);
    whole.facade.newGame();
    for (let i = 0; i < 100_000 && whole.s.match.phase !== 'over'; i++) whole.tick();
    expect(checksumMatch(b.s.match)).toBe(checksumMatch(whole.s.match));
  });

  it('reports each refused write once, not per tick, and drops the report when it no longer holds (#2733)', () => {
    const kv = memoryKv(), write = kv.set.bind(kv), full = () => { throw new DOMException('full', 'QuotaExceededError'); };
    const a = page(kv, { now: 1_000_000 }), reports = a.calls.notStored;
    expect(a.facade.newGame()).toBe(true);
    expect(reports).toHaveLength(0);
    kv.set = full;
    a.untilPoint();
    expect(reports).toHaveLength(1);
    a.tick(40);
    expect(reports).toHaveLength(1);
    a.facade.pauseGame();
    expect(reports.map(current => current())).toEqual([false, true]);
    a.facade.resumeGame(); a.tick(5);
    kv.set = write;
    a.facade.pauseGame();
    expect(reports.map(current => current())).toEqual([false, false]);
    a.facade.resumeGame(); a.tick(5);
    kv.set = full;
    a.facade.pauseGame();
    expect(reports.map(current => current())).toEqual([false, false, true]);
    a.open.close();
    expect(reports.map(current => current())).toEqual([false, false, false]);
  });

  it('a team match (#3000) starts beside an open match and leaves it as it is, also after its end', async () => {
    installMoves(MOVES); installTeam(TEAM);
    const { kv, clock } = await started();
    const before = page(kv, clock).open.entry()!.replay.id;
    const ends: ((p: ReturnType<typeof page>) => void)[] = [
      p => { G.gameOver(p.app, 0, p.s.match.stats, p.deps); },
      p => { p.s.match.score = [1, 0]; p.s.pausedFrom = p.s.match.phase; p.s.match.phase = 'paused'; expect(G.giveUp(p.app, p.deps, null)).toBe(true); },
      p => { p.facade.toMainMenu(); },
      p => { p.s.match.score = [0, 0]; p.s.pausedFrom = p.s.match.phase; p.s.match.phase = 'paused'; p.facade.giveUp(); expect(p.s.match.phase).toBe('menu'); },   // before the first point
    ];
    for (const end of ends) {
      const p = page(kv, clock);
      selectTeam(p.s, [true, true, false, true], 1);
      expect(p.facade.newGame()).not.toBe(false);
      expect(p.calls.refused).toBe(0);
      expect(p.s.match.blobs).toHaveLength(4);
      end(p);
      expect(p.open.entry()?.replay.id).toBe(before);
    }
  });

  it('refuses a free bot start while a match is open and says why', async () => {
    const { kv, clock } = await started();
    const b = page(kv, clock);
    expect(b.facade.newGame()).toBe(false);
    expect(b.calls.refused).toBe(1);
    expect(b.s.match.phase).toBe('menu');
    expect(b.facade.openClosesStart()).toBe(true);
    // tournaments and two players on one device stay free
    b.s.mode = '2p'; b.s.devs = ['wasd', 'arrows'];
    expect(b.facade.newGame()).toBe(true);
  });

  it('starts a tournament match from the bracket while a bot match is open, and the bot match stays open (#2736)', async () => {
    const { kv, clock } = await started();
    const stored = JSON.stringify(readOpenMatches(kv));
    const b = page(kv, clock), s = b.s;   // the reload
    s.mode = 'tournament'; s.tour = newTournament('single');
    for (const [name, device] of [['Ann', 'wasd'], ['Ben', 'arrows']] as const) s.tour.players.push({ name, color: 'Orange', device, profileId: null, stats: newPlayerStats() });
    startRun(s.tour, seededRng(2), s.custom);
    expect(nextMatch(s.tour)).not.toBeNull();
    b.facade.showTournament();
    expect(s.match.phase).toBe('tourney');
    b.facade.startMatch();   // the bracket's Play (match setup)
    expect(isMatchRunning(s.match.phase)).toBe(true);
    expect(s.mode).toBe('tournament');
    expect(b.calls.refused).toBe(0);
    b.tick(200); b.facade.pauseGame();
    expect(JSON.stringify(readOpenMatches(kv)), 'the stored bot match is untouched').toBe(stored);
    expect(b.open.view()).not.toBeNull();
  });

  /** The reload with an open bot match, then a running online match on top of it. */
  async function onlineOverOpen() {
    const { kv, clock } = await started();
    const stored = JSON.stringify(readOpenMatches(kv));
    const b = page(kv, clock), guest = page(memoryKv(), clock), link = fakeLink({ seed: 7 });
    const cos = (name: string, color: string): Cosmetics => ({ name, color, skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
    const result: HandshakeResult = { rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...b.s.custom } }, seed: 4242, daytime: 'noon', seasons: [],
      maxPredictionTicks: 8, delay: 3, cosmetics: [cos('Ann', 'Orange'), cos('Gus', 'Blau')] };
    // The online service starts the match after the handshake (`online-service`): no open-match check sits on that path.
    for (const [side, p] of [[0, b], [1, guest]] as const) onlineMatch(p.app).start({ result, side, channel: link.ends[side], build: 'b', now: () => clock.now });
    for (let i = 0; i < 600; i++) { clock.now += 1000 / 60; link.advance(); b.tick(); guest.tick(); }
    expect(b.s.mode).toBe('online');
    expect(b.s.online.runner?.ticks ?? 0, 'the online match runs').toBeGreaterThan(0);
    const expectStored = () => {
      expect(JSON.stringify(readOpenMatches(kv)), 'the stored bot match is untouched').toBe(stored);
      expect(b.open.view()).not.toBeNull();
    };
    return { b, expectStored };
  }

  it('starts an online match while a bot match is open, and the bot match stays open (#2736)', async () => {
    const { b, expectStored } = await onlineOverOpen();
    b.facade.pauseGame();
    expectStored();
  });

  it('keeps the open bot match when the player leaves the online match for the menu (#2778)', async () => {
    const { b, expectStored } = await onlineOverOpen();
    b.facade.pauseGame();
    onlineMatch(b.app).leave(); b.facade.toMainMenu();   // the pause card's Leave
    expect(b.s.match.phase).toBe('menu');
    expect(b.s.mode).toBe('bot');
    expectStored();
  });

  describe('the end board of an online match', () => {
    afterEach(() => { vi.unstubAllGlobals(); });
    it.each([
      ['New room', '#oe-newroom', UNRATED, 'host'],
      ['Ranked again', '#oe-rematch', RANKED, 'ranked'],
    ] as const)('%s keeps the open bot match (#2778)', async (_name, selector, policy, next) => {
      const { b, expectStored } = await onlineOverOpen();
      expect(onlineMatch(b.app).giveUp()).toBe(true);
      const clicks: Record<string, () => void> = {}, calls: string[] = [];
      const node = (id: string) => ({ querySelectorAll: () => [], hidden: false, disabled: false, textContent: '', innerHTML: '', dataset: {}, replaceChildren: noop,
        addEventListener: (type: string, fn: () => void) => { if (type === 'click') clicks[id] = fn; } });
      const nodes: Record<string, unknown> = {};
      const element = { hidden: true, classList: { toggle: noop }, querySelectorAll: () => [], querySelector: (id: string) => nodes[id] ??= node(id) };
      stubDocument({ activeElement: null, addEventListener() {}, getElementById: (id: string) => id === 'help' ? { insertAdjacentHTML() {} } : element });
      const rules = { mode: 'online', turbo: false, setsMode: 1, custom: { ...b.s.custom } };
      mountOnlineEnd(fakePorts<OnlineEndPorts>({
        session: b.s,
        query: { features: { progression: true }, phase: b.s.match.phase, online: { reach: 'ok', rules, side: 0, phase: 'ended', connectionAlive: policy === RANKED, message: '', cosmetics: b.s.online.cosmetics, conn: { error: null, policy, rematch: { mine: false } } } },
        actions: { exitToMenu: () => { b.facade.toMainMenu(); }, online: { leave: () => { onlineMatch(b.app).leave(); }, host: () => { calls.push('host'); }, ranked: () => { calls.push('ranked'); }, rematch: () => { calls.push('rematch'); } } },
        screens: { onlineStatus: { open: noop } },
        cloud: { account: { ready: true, view: { enabled: true, session: { accountId: 'a', isAdmin: false, csrfToken: 'x' } } },
          friendOffer: { publicId: () => null, send: async () => ({ ok: false, error: 'offline' }) }, friends: { view: () => ({ status: 'off', reply: null, pending: [] }) } },
      } as never));
      clicks[selector]!();
      expect(calls).toEqual([next]);
      expect(b.s.match.phase).toBe('menu');
      expectStored();
    });
  });

  it('keeps the open bot match when the attract match ends in the menu (#2778)', async () => {
    const { kv, clock } = await started();
    const stored = JSON.stringify(readOpenMatches(kv));
    const b = page(kv, clock);
    G.startAttract(b.app, b.deps); b.tick(5);
    expect(b.s.attract).toEqual({ prevMode: 'bot' });
    b.facade.toMainMenu();
    expect(b.s.mode).toBe('bot');
    expect(JSON.stringify(readOpenMatches(kv))).toBe(stored);
  });

  it('removes the entry when the player leaves the running bot match for the menu, new or continued (#2778)', async () => {
    const { kv, clock, a } = await started();
    expect(a.open.entry()).not.toBeNull();
    const b = page(kv, clock);
    b.facade.continueOpenMatch();
    await settle();
    b.facade.resumeGame(); b.tick(5);
    expect(b.open.entry()).not.toBeNull();
    b.facade.toMainMenu();
    expect(b.open.entry()).toBeNull();
    expect(b.facade.newGame()).toBe(true);
    b.untilPoint();
    expect(b.open.entry()).not.toBeNull();
    b.facade.toMainMenu();
    expect(b.open.entry()).toBeNull();
  });

  it('waits for the outfits stored with the match before it continues, not for those of a new start (#2648)', async () => {
    const { kv, clock, a } = await started();
    const stored = structuredClone(a.s.skins);
    let loaded = false, release!: () => void;
    const load = new Promise<void>(resolve => { release = resolve; });
    const skinParts = vi.fn((_stored?: readonly SkinRef[]) => (loaded ? null : load));
    const b = page(kv, clock, { skinParts });
    b.facade.continueOpenMatch();
    await settle();
    expect(skinParts.mock.calls).toEqual([[stored]]);
    expect(b.s.match.phase).toBe('menu');
    loaded = true; release();
    await settle();
    expect(b.s.match.phase).toBe('paused');
    expect(b.s.skins).toEqual(stored);
  });

  it('gives the match up from the notice: a result with the score it had, once, and the entry is gone', async () => {
    const { kv, clock } = await started();
    const b = page(kv, clock);
    b.facade.giveUpOpenMatch();
    await settle();
    expect(b.s.match.phase).toBe('over');
    expect(b.s.giveUp).toEqual({ giver: 0 });
    expect(b.calls.given).toBe(1);
    expect(b.calls.afterGiveUp).toBe(1);
    expect(b.open.entry()).toBeNull();
    b.facade.giveUpOpenMatch();
    await settle();
    expect(b.calls.given).toBe(1);
    expect(b.facade.newGame()).toBe(true);
  });

  it('ends a match past its limit as a give-up when the player takes the result', async () => {
    const { kv, clock } = await started();
    clock.now += OPEN_MATCH_LIFE_MS + 1;
    const b = page(kv, clock);
    expect(b.open.view()!.state).toBe('expired');
    b.facade.continueOpenMatch();
    await settle();
    expect(b.s.match.phase).toBe('over');
    expect(b.calls.given).toBe(1);
    expect(b.calls.settled).toBe(0);
    expect(b.open.entry()).toBeNull();
  });

  it('sends the log of a match past its limit as a give-up on its ticket, so the server books what the device shows (#2683)', async () => {
    const { kv, clock } = await started();
    const store = createOpenMatchStore(kv), m = store.get('p1')!;
    const saturday = 2 * DAY + 5;   // the ticket ran out on a Saturday, the player takes the result on the Monday
    store.put({ ...m, expiresAt: saturday, ticket: { id: 't1', account: 'acc', profiles: ['p1', null], expiresAt: saturday }, weekendFactor: 1 });
    clock.now = 4 * DAY + 5;
    const b = page(kv, clock);
    b.facade.continueOpenMatch();
    await settle();
    expect(b.restored).toEqual(['t1']);
    expect(b.ended).toHaveLength(1);
    expect(b.ended[0]).toMatchObject({ id: 't1', checksum: m.replay.finalChecksum, giveUp: { seat: 0 } });
    expect(b.calls.given).toBe(1);
    expect(b.facade.unpaid()).toBe(false);
    expect(b.s.weekendFactor).toBe(2);   // the server books with the factor of the expiry, not of the start or of now
    expect(b.s.giveUp).toEqual({ giver: 0 });
    b.facade.continueOpenMatch();
    await settle();
    expect(b.ended).toHaveLength(1);
  });

  it('gives no weekend factor to a match whose ticket ran out on a weekday, also when its result is taken on a weekend (#2683)', async () => {
    const { kv, clock } = await started();
    const store = createOpenMatchStore(kv), m = store.get('p1')!, friday = DAY + 5;
    store.put({ ...m, expiresAt: friday, ticket: { id: 't1', account: 'acc', profiles: ['p1', null], expiresAt: friday }, weekendFactor: 1 });
    clock.now = 2 * DAY + 5;
    const b = page(kv, clock, { weekendFactor: 2 });
    b.facade.continueOpenMatch();
    await settle();
    expect(b.s.match.phase).toBe('over');
    expect(b.s.weekendFactor).toBe(1);
  });

  it('closes a match that does not rebuild, with a message and no result', async () => {
    const { kv, clock } = await started();
    const store = createOpenMatchStore(kv), m = store.get('p1')!;
    store.put({ ...m, replay: { ...m.replay, finalChecksum: (m.replay.finalChecksum + 1) >>> 0 } });
    const b = page(kv, clock);
    b.facade.continueOpenMatch();
    await settle();
    expect(b.calls.unusable).toBe(1);
    expect(b.open.entry()).toBeNull();
    expect(b.s.match.phase).toBe('menu');
    expect(b.calls.given).toBe(0);
  });

  it('keeps each profile its own match and drops it with the profile', async () => {
    const { kv, clock, a } = await started();
    const other = createOpenMatches({ notStored: noop, kv, now: () => clock.now, session: { profile: OTHER }, profileIds: () => ['p1', 'p2'], tab: 'tab-a', tickets: { takenOf: () => null } });
    expect(other.view()).toBeNull();
    other.dropProfile('p1');
    expect(a.open.view()).toBeNull();
  });

  it('abandons the match as before when the player leaves a running one for the main menu, and closes it on a give-up before the first point', async () => {
    const clock = { now: 5 }, kv = memoryKv(), a = page(kv, clock);
    a.facade.newGame(); a.tick(30);
    a.facade.toMainMenu();
    expect(a.open.entry()).toBeNull();
    const b = page(kv, clock);
    b.facade.newGame(); b.tick(30); b.facade.pauseGame();
    expect(b.open.entry()).not.toBeNull();
    b.facade.giveUp();
    expect(b.open.entry()).toBeNull();
    expect(b.calls.given).toBe(0);
  });

  it('sweeps damaged records and matches of another sim version at boot, for the player to be told', async () => {
    const { kv, a } = await started();
    a.owners.push('old', 'broken');
    const m = readOpenMatches(kv)[0]!;
    kv.map.set(KEYS.openMatch, JSON.stringify({ version: 1, entries: [{ ...m, profileId: 'old', replay: { ...m.replay, rules: { ...m.replay.rules, simVersion: 5 } } }, { ...m, profileId: 'broken', startedAt: -1 }, m] }));
    expect(a.open.sweep()).toEqual({ damaged: 1, unusable: 1 });
    expect(readOpenMatches(kv).map(e => e.profileId)).toEqual(['p1']);
    expect(a.open.sweep()).toEqual({ damaged: 0, unusable: 0 });
  });

  it('limits a match with a ticket by the ticket, which the server needs the log before (H2)', async () => {
    const clock = { now: 1_000_000 }, limit = clock.now + 3_600_000, kv = memoryKv();
    const b = page(kv, clock, { taken: { expiresAt: limit } });
    b.facade.newGame(); b.untilPoint(); b.facade.pauseGame();
    const stored = readOpenMatches(kv)[0]!;
    expect(stored.expiresAt).toBe(clock.now + OPEN_MATCH_LIFE_MS);   // no ticket here: the limit of the match itself
    kv.map.clear();
    // the same match under a ticket id (the facade of this test holds no ticket service)
    b.open.sink.write({ replay: stored.replay, ticketId: 't1', variant: null, daytime: stored.daytime, weekendFactor: 1, bot: stored.bot });
    expect(b.open.entry()!.ticket!.expiresAt).toBe(limit);
    expect(b.open.view()!.expiresAt).toBe(limit);
    clock.now = limit;
    expect(b.open.view()!.state).toBe('expired');
  });

  it('drops the record of a profile that the collection no longer holds, without a notice, and keeps the others (M1, AC-8)', async () => {
    const { kv, a } = await started();
    a.owners.splice(0, a.owners.length, 'p1', 'p2');   // a replaced collection that still holds the profile
    expect(a.open.sweep()).toEqual({ damaged: 0, unusable: 0 });
    expect(a.open.entry()).not.toBeNull();
    a.owners.splice(0, a.owners.length, 'p2');         // sign-out or an account switch: the profile is gone
    expect(a.open.sweep()).toEqual({ damaged: 0, unusable: 0 });
    expect(readOpenMatches(kv)).toEqual([]);
    expect(kv.map.has(KEYS.openMatch)).toBe(false);
  });

  it('lets one tab continue a match: a second tab finds it taken and leaves it alone (M4)', async () => {
    const { kv, clock } = await started();
    // the reloaded tab keeps its id (the session of the tab), so a reload continues at once; another tab does not
    const b = page(kv, clock), c = page(kv, clock, { tab: 'tab-c' });
    b.facade.continueOpenMatch();
    c.facade.continueOpenMatch();
    await settle();
    expect(b.s.match.phase).toBe('paused');
    expect(c.s.match.phase).toBe('menu');
    expect(c.calls.unusable).toBe(1);
    expect(c.calls.given).toBe(0);
    expect(c.open.entry()).not.toBeNull();          // the match of the first tab is not closed by the second
    c.facade.giveUpOpenMatch();
    await settle();
    expect(c.s.match.phase).toBe('menu');
    expect(c.calls.given).toBe(0);
  });
});

describe('the open bot match belongs to the active profile, whatever mode the menu shows (#2708)', () => {
  it('keeps the home notice and the start lock in every selected mode', async () => {
    const { kv, clock } = await started();
    const b = page(kv, clock);   // the reload
    for (const mode of ['bot', 'bots', '2p', 'online', 'tournament'] as const) {
      b.s.mode = mode;
      expect(b.open.view(), mode).not.toBeNull();
      expect(b.facade.openClosesStart(), mode).toBe(true);
    }
  });

  it('neither shows nor hands over the first profile\'s match after a switch to another profile, and shows it again after the switch back', async () => {
    const { kv, clock } = await started();
    const b = page(kv, clock);
    b.s.mode = '2p'; b.s.coopProf = ['p1', 'p2'];   // two players puts A on side 0 …
    b.s.profile = OTHER;                            // … and the switch to B leaves it there
    expect(b.open.view()).toBeNull();
    expect(b.facade.openClosesStart()).toBe(false);
    expect(b.open.claim()).toBeNull();
    b.facade.continueOpenMatch();
    await settle();
    expect(b.s.match.phase).toBe('menu');
    expect(b.calls.started).toEqual([]);
    expect(readOpenMatches(kv).map(e => e.profileId)).toEqual(['p1']);
    b.s.profile = PROFILE;
    expect(b.open.view()).not.toBeNull();
    expect(b.open.claim()).not.toBeNull();
  });

  it('writes and clears on a continue the entry of the profile that started the match', async () => {
    const { kv, clock } = await started();
    const b = page(kv, clock);
    b.s.mode = '2p'; b.s.coopProf = ['p2', 'p1'];   // the menu shows B on side 0; A is still the active profile
    const before = b.open.entry()?.replay;
    expect(before).toBeDefined();
    b.facade.continueOpenMatch();
    await settle();
    expect(b.s.match.phase).toBe('paused');
    b.facade.resumeGame();
    b.tick(140);   // 3, 2, 1 (#2966), then 20 ticks of play
    b.facade.pauseGame();   // the pause writes the match at its exact tick
    expect(readOpenMatches(kv).map(e => e.profileId)).toEqual(['p1']);
    expect(b.open.entry()!.replay).not.toEqual(before);
    b.facade.resumeGame();
    for (let i = 0; i < 100_000 && b.s.match.phase !== 'over'; i++) b.tick();
    expect(b.s.match.phase).toBe('over');
    expect(readOpenMatches(kv)).toEqual([]);
  });
});

describe('#2976 a match of a Bonus Run', () => {
  const openOnline = (app: ReturnType<typeof page>['app']) => {
    const look = (name: string): Cosmetics => ({ name, color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
    const result: HandshakeResult = { rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } }, seed: 7, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [look('Hanna'), look('Gus')] };
    onlineMatch(app).start({ result, side: 0, channel: fakeLink({ seed: 3 }).ends[0], build: 'b' });
  };
  /** Match 1 of a run, on pause after its first point. */
  async function runStarted(kv = memoryKv(), clock = { now: 1_000_000 }) {
    const a = page(kv, clock);
    a.run.start();
    a.untilPoint(); a.tick(40); a.facade.pauseGame();
    return { kv, clock, a, score: [...a.s.match.score] };
  }
  const resumed = async (kv: ReturnType<typeof memoryKv>, clock: { now: number }) => { const b = page(kv, clock); b.run.play(); await settle(); return b; };

  it('goes on after a reload at its score, against the same rival, and its end moves the run on', async () => {
    const { kv, clock, a, score } = await runStarted(), rival = runMatch(a.s)!.rival;
    expect(a.open.view()).toMatchObject({ run: 1, state: 'open' });   // the notice names the run
    const b = await resumed(kv, clock);
    expect(b.s.match.phase).toBe('paused');
    expect(b.s.match.score).toEqual(score);
    expect(runMatch(b.s)).toMatchObject({ seed: 77, rules: { step: 1, picks: [] }, rival });
    b.facade.resumeGame();
    for (let i = 0; i < 100_000 && b.s.match.phase !== 'over'; i++) b.tick();
    const won = b.s.match.sets[0] > b.s.match.sets[1];
    // The page closes on the result: the run knows it already, and no match is open any more.
    const c = page(kv, clock);
    expect(c.open.entry()).toBeNull();
    expect(c.run.view().kind).toBe(won ? 'cards' : 'start');
  });
  it('left for the menu it stays open at its score: no free second try', async () => {
    const { kv, clock, a, score } = await runStarted();
    a.facade.toMainMenu();
    expect(a.run.view().kind).toBe('due');
    a.run.play(); await settle();
    expect(a.s.match.score).toEqual(score);
    a.facade.toMainMenu();
    expect((await resumed(kv, clock)).s.match.score).toEqual(score);
  });
  it('past its limit it starts again, and the run stays', async () => {
    const { kv, clock } = await runStarted();
    clock.now += DAY + 1;
    const b = page(kv, clock);
    expect(b.open.view()).toBeNull();
    b.run.play(); await settle();
    expect(b.s.match.score).toEqual([0, 0]);
    expect(runMatch(b.s)!.rules.step).toBe(1);
  });
  it('a match of another sim version is dropped without the notice of a lost match', async () => {
    const { kv, clock } = await runStarted();
    const doc = JSON.parse(kv.map.get('bv.openMatch.v1')!) as { entries: { replay: { rules: { simVersion: number } } }[] };
    doc.entries[0]!.replay.rules.simVersion = 5;
    kv.map.set('bv.openMatch.v1', JSON.stringify(doc));
    const b = page(kv, clock);
    expect(b.open.sweep()).toEqual({ damaged: 0, unusable: 0 });
    expect(b.run.view().kind).toBe('due');
  });
  it('a tab that another one passed leaves the stored match alone (N)', async () => {
    const kv = memoryKv(), clock = { now: 1_000_000 }, a = page(kv, clock, { tab: 'old' });
    a.run.start(); a.untilPoint(); a.tick(40); a.facade.pauseGame();
    clock.now += 6 * 60_000;   // the hold of the old tab is over
    const b = page(kv, clock, { tab: 'new' });
    b.run.play(); await settle(); b.facade.resumeGame(); b.tick(30); b.facade.pauseGame();
    const kept = kv.map.get(KEYS.openMatch);
    expect(b.s.match.phase).toBe('paused');
    a.facade.resumeGame(); a.tick(5); a.facade.pauseGame();
    expect(kv.map.get(KEYS.openMatch)).toBe(kept);
    a.facade.giveUp();
    expect(kv.map.get(KEYS.openMatch)).toBe(kept);
    expect(b.open.entry()).not.toBeNull();
  });
  it('given up it ends the run at once', async () => {
    const { kv, clock, a } = await runStarted();
    a.facade.giveUp();
    expect(a.open.entry()).toBeNull();
    expect(a.run.view()).toMatchObject({ kind: 'result', end: 'gaveUp' });
    expect(page(kv, clock).run.view().kind).toBe('start');
  });
  it('given up from the home screen after a reload it ends the run too', async () => {
    const { kv, clock } = await runStarted(), b = page(kv, clock);
    b.facade.giveUpOpenMatch(); await settle();
    expect(b.open.entry()).toBeNull();
    expect(b.run.view()).toMatchObject({ kind: 'result', end: 'gaveUp' });
  });
  it('given up on the home screen before its first point it takes the way every run match leaves by, so nothing of the run stays on show (I)', async () => {
    const kv = memoryKv(), clock = { now: 1_000_000 }, a = page(kv, clock);
    a.run.start(); a.tick(5);
    a.facade.toMainMenu();
    expect(a.runLeft).toEqual(['left']);
    a.facade.giveUpOpenMatch(); await settle();
    expect(a.runLeft).toEqual(['left', 'left']);
    expect(runMatch(a.s)).toBeNull();
    expect(a.open.entry()).toBeNull();
    expect(a.run.view().kind).toBe('due');
  });
  describe('the menu over the result of a match (#3097)', () => {
    type Page = ReturnType<typeof page>;
    /** The match on court ends for this side, and the player opens the pause over its result. */
    const pausedResult = (a: Page, winner: 0 | 1) => {
      a.s.match.sets = winner === 0 ? [1, 0] : [0, 1]; a.s.match.phase = 'over';
      G.gameOver(a.app, winner, a.s.match.stats, a.deps);
      a.facade.pauseGame();
      expect([a.s.match.phase, a.s.pausedFrom]).toEqual(['paused', 'over']);
    };
    const begun = (kv = memoryKv()) => { const a = page(kv, { now: 1_000_000 }); a.run.start(); return a; };
    const cards = (a: Page) => { const v = a.run.view(); if (v.kind !== 'cards') throw new Error(`expected cards, got ${v.kind}`); return v; };

    it.each([[0, 'won', 'cards'], [1, 'lost', 'result']] as const)('Resume leads on in the run: %s %s', (winner, end, kind) => {
      const a = begun();
      pausedResult(a, winner);
      a.facade.resumeGame();
      expect(a.runLeft).toEqual([end]);
      expect(a.s.match.phase).toBe('menu');
      expect(a.run.view().kind).toBe(kind);
    });
    it('Resume after a lost match leads to the Second Chance, and each win on the way counts once', () => {
      const a = begun();
      let wins = 0;
      for (; wins < 60 && !a.run.match().picks.includes('second'); wins++) {
        pausedResult(a, 0); a.facade.resumeGame();
        const { offer } = cards(a);
        a.run.take(offer.find(id => id === 'second') ?? offer[0]!); a.run.play();
      }
      expect(a.run.running()!.wins).toBe(wins);
      pausedResult(a, 1); a.facade.resumeGame();
      expect(a.runLeft.at(-1)).toBe('lost');
      expect(a.run.view()).toMatchObject({ kind: 'due', again: expect.any(String) as string });
    });
    it('the next match starts when the browser\'s Back left the pause for the card of the run', () => {
      const a = begun();
      pausedResult(a, 0);   // Back shows the card and leaves the session as it is
      a.run.take(cards(a).offer[0]!);
      const before = a.s.matchIdentity;
      a.run.play();
      expect(a.s.matchIdentity).toBe(before + 1);
      expect(runMatch(a.s)!.rules.step).toBe(2);
      expect(['paused', 'over']).not.toContain(a.s.match.phase);
      expect(a.run.running()!.wins).toBe(1);
    });
    it('leaving it, or a reload on it, keeps the win and the cards', () => {
      const kv = memoryKv(), a = begun(kv);
      pausedResult(a, 0);
      const before = cards(a);
      expect(page(kv, { now: 1_000_000 }).run.view()).toEqual(before);
      a.facade.toMainMenu();
      expect(a.runLeft).toEqual(['won']);
      expect(a.run.view()).toEqual(before);
      expect(a.run.running()!.wins).toBe(1);
      expect(a.open.entry()).toBeNull();
    });
    it('Resume over the result of an ordinary match shows that result again', () => {
      const a = page(memoryKv(), { now: 1_000_000 });
      a.facade.newGame();
      pausedResult(a, 0);
      a.facade.resumeGame();
      expect(a.s.match.phase).toBe('over');
      expect(a.runLeft).toEqual([]);
    });
  });
  it('keeps the result when an online match opens over it, also over a pause (E)', async () => {
    for (const paused of [false, true]) {
      const { kv, clock, a } = await runStarted();
      a.facade.resumeGame();
      for (let i = 0; i < 100_000 && a.s.match.phase !== 'over'; i++) a.tick();
      const kind = a.run.view().kind;
      expect(kind).not.toBe('due');
      if (paused) a.facade.pauseGame();
      openOnline(a.app);
      expect(runMatch(a.s)).toBeNull();
      expect(a.run.view().kind).toBe(kind);
      expect(page(kv, clock).run.view().kind).toBe(kind === 'cards' ? 'cards' : 'start');
    }
  });
});
