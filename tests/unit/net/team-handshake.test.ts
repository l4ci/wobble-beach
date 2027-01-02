import { describe, expect, it } from 'vitest';
import { MOVES_STANDARD } from '../../../src/config/moves';
import { CUSTOM_DEFAULT, QUICK_RULES, samePlayRules, type RuleInputs, type TeamRules } from '../../../src/config/rules';
import { guestHandshake, hostHandshake, parseRules } from '../../../src/net/handshake';
import type { Cosmetics, NetMsg } from '../../../src/net/protocol';
import { fakeLink } from './fake-channel';

type Seats = [0 | 1 | 2 | 3, 0 | 1 | 2 | 3];
const cos = (name: string): Cosmetics => ({ name, color: 'Orange', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
/** The rules of a room for two against two (#3000): the host at `seats[0]`, the guest at `seats[1]`, bots elsewhere. */
const team = (seats: Seats, level = 1): TeamRules => ({ v: 1, bots: [0, 1, 2, 3].map(p => !(seats as number[]).includes(p)) as unknown as TeamRules['bots'], online: { seats, level } });
const rules = (seats: Seats = [0, 1], level = 1): RuleInputs => ({ mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT }, team: team(seats, level) });

function setup(o: { guestBuild?: string; expectRules?: RuleInputs; hostLineUp?: boolean; tamper?: (m: NetMsg, from: 0 | 1) => NetMsg } = {}) {
  const link = fakeLink({ seed: 7, minLatency: 1, maxLatency: 1, jitter: 0, ...(o.tamper ? { tamper: o.tamper } : {}) });
  let clock = 0;
  const seen: { host: TeamRules[]; guest: TeamRules[] } = { host: [], guest: [] }, sent: NetMsg[] = [];
  const base = link.ends[1], guestEnd = { ...base, send: (m: NetMsg) => { sent.push(m); base.send(m); } };
  const host = hostHandshake({ channel: link.ends[0], build: 'aaa', rules: rules(), seed: 5, daytime: 'noon', seasons: [], cosmetics: cos('Hosti'), now: () => clock, onTeam: t => { seen.host.push(t); } });
  const guest = guestHandshake({ channel: guestEnd, build: o.guestBuild ?? 'aaa', cosmetics: cos('Gasti'), now: () => clock, onTeam: t => { seen.guest.push(t); }, ...(o.expectRules ? { expectRules: o.expectRules } : {}), ...(o.hostLineUp ? { hostLineUp: true } : {}) });
  const errors: unknown[] = [];
  for (const p of [host.result, guest.preview, guest.started]) p.catch(e => { errors.push(e); });
  const pump = async (n = 20) => { for (let i = 0; i < n; i++) { clock += 50; link.advance(); await Promise.resolve(); await Promise.resolve(); } };
  return { host, guest, seen, sent, errors, pump, link };
}

describe('the line-up of an online match of two against two (#3000)', () => {
  it('travels in the rules: people on one side or on both, one level for the bots', () => {
    for (const seats of [[0, 1], [0, 2], [3, 1], [2, 3]] as Seats[]) expect(parseRules(rules(seats, 2)), String(seats)).toEqual(rules(seats, 2));
  });

  it('is refused when it is not one this build plays', () => {
    expect(parseRules(rules())).not.toBeNull();
    const bad: Record<string, unknown> = {
      version: { ...team([0, 1]), v: 2 }, 'one place for both': team([1, 1]), 'no such place': team([0, 4 as 3]), 'a half place': team([0, 1.5 as 1]),
      level: team([0, 1], 9), 'other bots than the seats say': { ...team([0, 1]), bots: [false, false, false, true] }, 'no seats': { v: 1, bots: [false, false, true, true] },
      text: 'team', null: null,
      'bots as text': { ...team([0, 1]), bots: 'false,false,true,true' }, 'texts for bots': { ...team([0, 1]), bots: ['false', 'false', 'true', 'true'] }, 'bots in lists': { ...team([0, 1]), bots: [[false], [false], [true], [true]] },
      'too many bots': { ...team([0, 1]), bots: [false, false, true, true, true] }, 'bots with a length only': { ...team([0, 1]), bots: { length: 4 } }, 'bots without a text': { ...team([0, 1]), bots: { toString: 0, valueOf: 0 } },
      'a bot without a text': { ...team([0, 1]), bots: [false, false, true, { toString: 0, valueOf: 0 }] }, 'seats without a text': { ...team([0, 1]), online: { seats: [{ toString: 0 }, 1], level: 1 } }, 'a level without a text': { ...team([0, 1]), online: { seats: [0, 1], level: { toString: 0 } } },
    };
    for (const [why, value] of Object.entries(bad)) expect(parseRules({ ...rules(), team: value }), why).toBeNull();
    for (const other of [{ moves: 1 as const }, { moves: MOVES_STANDARD }, { turbo: true }, { setsMode: 3 as const }, { custom: { ...CUSTOM_DEFAULT, on: true } }]) expect(parseRules({ ...rules(), ...other }), JSON.stringify(other)).toBeNull();
  });

  it('3248 a guest of an invitation takes the line-up the host has by now, and nothing but two against two', async () => {
    const changed = setup({ expectRules: rules([2, 0], 0), hostLineUp: true });
    await changed.pump();
    expect(changed.errors).toEqual([]);
    expect((await changed.guest.preview).rules).toEqual(rules([0, 1], 1));
    const strict = setup({ expectRules: rules([2, 0], 0) });
    await strict.pump();
    expect(strict.errors).not.toEqual([]);
    const single = setup({ expectRules: rules([2, 0]), hostLineUp: true, tamper: (m, from) => from === 0 && m.t === 'hello' ? { ...m, rules: QUICK_RULES } : m });
    await single.pump();
    expect(single.errors).not.toEqual([]);
  });

  it('counts in the comparison of rules', () => {
    expect(samePlayRules(rules([0, 1]), rules([0, 1]))).toBe(true);
    expect(samePlayRules(rules([0, 1]), rules([0, 3]))).toBe(false);
    expect(samePlayRules(rules([0, 2]), rules([2, 0]))).toBe(false);
    expect(samePlayRules(rules([0, 1], 0), rules([0, 1], 1))).toBe(false);
  });

  it('each player chooses the own place, the host the level, and both start with the same line-up', async () => {
    const s = setup();
    await s.pump();
    s.guest.choose(2); await s.pump(3);
    expect(s.seen.host.at(-1)).toEqual(team([0, 2])); expect(s.seen.guest.at(-1)).toEqual(team([0, 2]));
    s.host.setTeam({ place: 3 }); s.host.setTeam({ level: 0 }); await s.pump(3);
    expect(s.seen.guest.at(-1)).toEqual(team([3, 2], 0));
    const mine = s.host.start(); await s.pump(3);
    const theirs = await s.guest.started;
    expect(mine.rules).toEqual(rules([3, 2], 0)); expect(theirs).toEqual(mine);
  });

  it('a place somebody has stays theirs, whoever asks', async () => {
    const s = setup();
    await s.pump();
    s.guest.choose(0); await s.pump(3);
    s.host.setTeam({ place: 1 }); await s.pump(3);
    expect([s.seen.host, s.seen.guest]).toEqual([[], []]);   // nothing changed, so nobody hears anything
    expect(s.host.start().rules.team).toEqual(team([0, 1]));
  });

  it('two choices that cross on the way end in one line-up, the one the host starts with', async () => {
    const s = setup();
    await s.pump();
    s.guest.choose(2); s.host.setTeam({ place: 2 }); await s.pump(4);
    expect(s.seen.guest.at(-1)).toEqual(team([2, 1]));
    s.guest.choose(3);
    const mine = s.host.start(); await s.pump(4);   // the wish arrives after the start: it changes nothing
    expect((await s.guest.started).rules).toEqual(mine.rules);
  });

  it('a guest that moves the host or the level is not heard', async () => {
    const s = setup({ tamper: (m, from) => from === 1 && m.t === 'lineup' ? { ...m, seats: [3, m.seats[1]], level: 2 } : m });
    await s.pump();
    s.guest.choose(2); await s.pump(3);
    expect(s.host.start().rules.team).toEqual(team([0, 2], 1));
  });

  it('a line-up of the host that cannot be played ends the handshake', async () => {
    const s = setup({ tamper: (m, from) => from === 0 && m.t === 'lineup' ? { ...m, seats: [1, 1] } : m });
    await s.pump();
    s.host.setTeam({ place: 2 }); await s.pump(3);
    expect(s.errors.map(e => (e as { reason?: string }).reason)).toContain('invalid');
  });

  const lineup = (seats: unknown, level: unknown = 1) => ({ t: 'lineup', seats, level }) as unknown as NetMsg;
  it('the host leaves out wishes that change nothing or are none, and takes ten per second', async () => {
    const s = setup(), answers: NetMsg[] = [];
    await s.pump();
    s.link.ends[1].onMessage(m => { answers.push(m); });
    const wishes = async (list: unknown[]) => { for (const seats of list) s.link.ends[1].send(lineup(seats)); await s.pump(2); };
    await wishes([...Array.from({ length: 50 }, () => [0, 1]), undefined, null, 7, [], [0], [0, 0], [0, 4], [0, '2'], [0, { toString: 0 }]]);
    expect([answers, s.seen.host]).toEqual([[], []]);
    await s.pump(25);
    await wishes(Array.from({ length: 50 }, (_, i) => [0, i % 2 ? 3 : 2]));
    expect([answers.length, s.seen.host.length]).toEqual([10, 10]);
    await s.pump(25);
    s.guest.choose(2); await s.pump(3);
    expect(s.seen.guest.at(-1)).toEqual(team([0, 2])); expect(s.host.start().rules.team).toEqual(team([0, 2])); expect(s.errors).toEqual([]);
  });

  it('the guest leaves out a line-up it has, shows thirty per second and starts with the last one', async () => {
    const s = setup();
    await s.pump();
    for (let i = 0; i < 50; i++) s.link.ends[0].send(lineup([0, 1]));
    await s.pump(2);
    expect(s.seen.guest).toEqual([]);
    for (let i = 0; i < 101; i++) s.link.ends[0].send(lineup([i % 2 ? 3 : 2, 1]));
    await s.pump(2);
    expect(s.seen.guest).toHaveLength(30);
    s.host.start(); await s.pump(3);
    expect((await s.guest.started).rules.team).toEqual(team([2, 1])); expect(s.errors).toEqual([]);
  });

  it('another build and a search without the mode refuse it before anything is played', async () => {
    const old = setup({ guestBuild: 'old' }); await old.pump();
    expect(old.sent).toEqual([{ t: 'reject', reason: 'version' }]);
    const quick = setup({ expectRules: QUICK_RULES }); await quick.pump();
    expect(quick.sent).toEqual([{ t: 'reject', reason: 'invalid' }]);
    for (const s of [old, quick]) expect(s.errors).toHaveLength(3);
  });
});
