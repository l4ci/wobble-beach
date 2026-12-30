import { describe, expect, it } from 'vitest';
import { createSeasons, itemSeasons } from '../../../src/app/seasons';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { createFxState } from '../../../src/fx/state';
import { newGame, tickGame, type SessionDeps } from '../../../src/game/session';
import { createAppState } from '../../../src/game/state';
import { watchedMatchDoc } from '../../../src/game/online-log';
import { guestHandshake, hostHandshake } from '../../../src/net/handshake';
import type { Cosmetics, NetMsg } from '../../../src/net/protocol';
import { seededRng } from '../../../src/sim/rng';
import { decodeReplay, validateReplayDoc, type ReplayDoc } from '../../../src/storage/replay-codec';
import { fakeLink } from '../net/fake-channel';

/** Every season name a build before spring, summer and autumn knows. It refuses a replay with any other. Frozen: never add to it. */
const OLD_NAMES = ['newYear', 'valentine', 'stPatrick', 'easter', 'midsummer', 'halloween', 'christmas', 'winter', 'weekFairy', 'weekSpace', 'weekOcean', 'weekChampions', 'weekHeroes', 'weekTime'];
const noop = () => {};
const DAYS = [['spring', [4, 4], []], ['summer', [6, 6], []], ['autumn', [9, 5], []], ['autumn with Halloween', [9, 20], ['halloween']]] as const;
const noon = ([month, date]: readonly [number, number]) => new Date(2027, month, date, 12);

/** Plays the start of a local bot match on `day` and gives its replay as it is stored. */
function recorded(day: Date): ReplayDoc {
  const rng = seededRng(31), app = createAppState({ createFxState, rng }), s = app.session;
  s.mode = 'bot'; s.turbo = false; s.level = 1; s.setsMode = 1;
  const deps = { rng, profileOf: () => null, seasons: createSeasons({ now: () => day, matchSeasons: () => undefined }).current,
    burstConfetti: noop, buzz: noop, tourRecord: noop, recordProfileGame: noop, recordGiveUp: noop, saveStreak: noop, openMenu: noop, closeMenu: noop, showTournamentUi: noop, flashControlHint: noop,
    replay: { meta: () => ({ id: 'replay-1', createdAt: 1, build: 'test' }), save: noop } } satisfies SessionDeps;
  expect(newGame(app, deps)).toBe(true);
  const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
  const sinks = new Proxy({ hud: s.hud, faces: s.faces, mode: () => s.mode, rand: () => 0, lost: () => false, blobColor: () => '#fff', nameOf: () => '' }, { get: (t, k) => Reflect.get(t, k) ?? noop }) as never;
  for (let i = 0; i < 200; i++) tickGame(app, { rng, controls: () => [idle, idle], updateDecor: noop, sinks });
  return JSON.parse(JSON.stringify(s.replayRecorder!.snapshot(s.match, 'play'))) as ReplayDoc;
}

describe('a match in spring, summer or autumn (#3143)', () => {
  it.each(DAYS)('%s: the replay has no season name that an older build refuses', (name, date, shown) => {
    const day = noon(date);
    expect(itemSeasons(day)).toContain(name.split(' ')[0]);
    const doc = recorded(day);
    expect(doc.length).toBeGreaterThan(0);
    expect(validateReplayDoc(doc)).toBe(true);
    expect(doc.scenery!.seasons).toEqual(shown);
    expect(doc.scenery!.seasons.filter(id => !OLD_NAMES.includes(id))).toEqual([]);
  });

  it.each(DAYS)('%s: host, guest and live view get no such name either', async (_name, date, shown) => {
    const day = noon(date);
    const cosmetics: Cosmetics = { name: 'Hanna', color: 'Orange', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null };
    const rules: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } };
    const link = fakeLink({ seed: 7 }), sent: NetMsg[] = [], clock = { ms: 0 }, now = () => clock.ms;
    const channel = { ...link.ends[0], send: (m: NetMsg) => { sent.push(m); link.ends[0].send(m); } };
    const seasons = createSeasons({ now: () => day, matchSeasons: () => undefined }).local();
    const host = hostHandshake({ channel, build: 'b', rules, seed: 7, daytime: 'noon', seasons, cosmetics, now });
    const guest = guestHandshake({ channel: link.ends[1], build: 'b', cosmetics });
    const pump = async () => { for (let i = 0; i < 40; i++) { clock.ms += 50; link.advance(); await Promise.resolve(); await Promise.resolve(); } };
    await pump(); host.start(); await pump();
    const [a, b] = await Promise.all([host.result, guest.started]);
    expect([a.seasons, b.seasons]).toEqual([shown, shown]);
    expect(sent.length).toBeGreaterThan(0);
    expect(JSON.stringify(sent)).not.toMatch(/spring|summer|autumn/);
    const doc = watchedMatchDoc({ seed: a.seed, sim: 1, rules, daytime: 'noon', seasons: [...a.seasons], looks: a.cosmetics } as never, 'w1');
    expect(doc?.scenery?.seasons).toEqual(shown);
  });

  it('still opens replays from before: with winter, with a theme week, with no season, and without scenery', () => {
    const doc = recorded(new Date(2027, 6, 6, 12));
    for (const seasons of [['winter'], ['christmas', 'winter'], ['weekFairy'], []]) {
      const old = { ...doc, scenery: { ...doc.scenery!, seasons } };
      expect(validateReplayDoc(old), seasons.join()).toBe(true);
      expect(decodeReplay(old as ReplayDoc).frames.length, seasons.join()).toBe(doc.length);
    }
    const { scenery: _none, ...bare } = doc;
    expect(validateReplayDoc(bare)).toBe(true);
  });
});
