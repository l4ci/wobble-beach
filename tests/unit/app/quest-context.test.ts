import { expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { COLORS, FREE_COLORS } from '../../../src/data/colors';
import { BALL_IDS, DEFAULT_BALL } from '../../../src/data/balls';
import type { TeamRules } from '../../../src/config/rules';
import type { ColorName } from '../../../src/data/colors';
import type { TeamLook } from '../../../src/profile/team-look';
import { selectTeam } from '../../../src/game/team-match';
import { questGiveUpResult, questInventory, questParticipants, questResult } from '../../../src/app/quest-context';
import { questDepartureResult } from '../../../src/profile/settle';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { selectWeeklyEvent } from '../../../src/game/weekly-event';
import { clearMatchVariant } from '../../../src/game/match-variant';
import type { Profile } from '../../../src/config/types';
const profile = (id = 'p'): Profile => ({
  id,
  name: id,
  color: 'Rot',
  country: 'DE',
  device: 'wasd',
  ball: DEFAULT_BALL,
  ballEquipmentVersion: 2,
  skin: { id: 'plain', parts: ['cap:rot'] },
  inventory: ['plain', 'cap:rot', 'color:Gold', BALL_IDS[1]!, 'unknown', 'ball:unknown', 'color:Unknown']
});
const session = () => createAppState({ rng: seededRng(1), createFxState }).session;
it.each([0, 1, 2])('captures event difficulty %i and rules independently of ordinary preferences', level => {
  const s = session(), p = profile();
  s.level = (level + 1) % 3;
  const event = weeklyEventAt(1767571200000);
  selectWeeklyEvent(s, event, level);
  const captured = questParticipants(s, () => p)[0]!;
  expect(captured.botLevel).toBe(level);
  expect(captured.rules).toEqual({ mode: 'bot', custom: event.rules, turbo: false, setsMode: 1 });
  clearMatchVariant(s);
  expect(captured.botLevel).toBe(level);
  expect(captured.rules.custom).toEqual(event.rules);
  expect(questParticipants(s, () => p)[0]!.botLevel).toBe(s.level);
});
it('builds canonical owned pools with free colours, default head/ball and no unknown IDs', () => {
  const p = profile(), pool = questInventory(p);
  expect(new Set(pool.colors)).toEqual(new Set([...FREE_COLORS, 'Gold']));
  expect(new Set(pool.items)).toEqual(new Set(['bumps', 'plain', 'cap:rot']));
  expect(new Set(pool.balls)).toEqual(new Set([DEFAULT_BALL, BALL_IDS[1]]));
  p.inventory.push('cap:rot');
  expect(questInventory(p).items).toHaveLength(3);
});
it('captures the correct local sides and logical equipped cosmetics despite Purist renderer suppression', () => {
  const s = session(), p = profile(), other = profile('q');
  s.mode = '2p';
  s.matchIdentity = 12;
  s.skins = [{ id: 'bumps', parts: [] }, { id: 'bumps', parts: [] }];
  s.resolvedColor = ['Gold', 'Blau'];
  s.ballBySide = [BALL_IDS[1]!, DEFAULT_BALL];
  const inputs = questParticipants(s, i => i === 0 ? p : other);
  expect(inputs.map(q => [q.profileId, q.side, q.matchId])).toEqual([['p', 0, '12'], ['q', 1, '12']]);
  expect(inputs[0]?.loadout).toEqual({
    color: 'Gold',
    items: ['plain', 'cap:rot'],
    ball: BALL_IDS[1]
  });
  p.skin.parts.length = 0;
  s.custom.gravity = 4;
  s.resolvedColor[0] = 'Rot';
  expect(inputs[0]?.loadout.items).toEqual(['plain', 'cap:rot']);
  expect(inputs[0]?.rules.custom.gravity).not.toBe(4);
});
it.each([0, 1, 2, 3] as const)('captures the player of a match of two against two at place %i with their own touches and smashes (#3327)', own => {
  const s = session(), p = profile(), side = own & 1, bots = [0, 1, 2, 3].map(i => i !== own) as unknown as TeamRules['bots'];
  const look = (color: ColorName) => ({ name: 'x', color, skin: { id: 'plain', parts: ['cap:rot'] } });
  const seated = (i: 0 | 1) => i === side ? p : null, looks = [look('Blau'), look('Blau'), look('Blau'), look('Blau')] as [TeamLook, TeamLook, TeamLook, TeamLook];
  looks[own] = look('Gold');
  selectTeam(s, bots, 2, { looks });
  s.ballBySide[side] = BALL_IDS[1]!;
  const [q, ...more] = questParticipants(s, seated);
  expect(more).toEqual([]);
  expect(q).toMatchObject({ profileId: 'p', side, botLevel: 2, rules: { mode: 'bot', turbo: false, setsMode: 1 }, loadout: { color: 'Gold', items: ['plain', 'cap:rot'], ball: BALL_IDS[1] } });
  const stats = { longest: 1, rally: 1, faults: [0, 0] as [number, number], touches: [12, 16] as [number, number], smashes: [6, 5] as [number, number], places: { touches: [9, 4, 3, 12] as [number, number, number, number], smashes: [1, 2, 5, 3] as [number, number, number, number] } };
  for (const r of [questResult(s, 0, stats), questGiveUpResult(s, 0, stats)]) expect([r.touches[side], r.smashes[side], r.touches[1 - side]]).toEqual([stats.places.touches[own], stats.places.smashes[own], stats.touches[1 - side]]);
  selectTeam(s, [false, false, true, true], 2, { looks, own });   // with a friend: no level of a bot, so no quest against one
  expect(questParticipants(s, seated).map(x => [x.side, x.rules.mode, x.botLevel])).toEqual([[side, '2p', undefined]]);
  selectTeam(s, [false, true, true, true], 2, { looks, own: null });
  expect(questParticipants(s, () => null)).toEqual([]);
});
it('uses actual tournament blob colours and frozen online handshake cosmetics', () => {
  const s = session(), p = profile();
  s.mode = 'tournament';
  s.resolvedColor = ['Rot', 'Blau'];
  s.match.blobs[0].color = COLORS.Gold[0];
  expect(questParticipants(s, () => p)[0]?.loadout.color).toBe('Gold');
  s.mode = 'online';
  s.online.side = 1;
  s.online.cosmetics[1].skin = { id: 'spiky', parts: ['sunglasses'] };
  s.online.rules.custom.speed = 1.5;
  const inputs = questParticipants(s, () => p);
  expect(inputs).toHaveLength(1);
  expect(inputs[0]?.side).toBe(1);
  expect(inputs[0]?.loadout.items).toEqual(['spiky', 'sunglasses']);
  expect(inputs[0]?.rules.custom.speed).toBe(1.5);
  s.online.cosmetics[1].skin.parts.length = 0;
  expect(inputs[0]?.loadout.items).toEqual(['spiky', 'sunglasses']);
});
it('excludes duplicate profiles, bot spectators, replays and the bot side', () => {
  const s = session(), p = profile();
  s.mode = '2p';
  expect(questParticipants(s, () => p)).toHaveLength(1);
  s.mode = 'bot';
  expect(questParticipants(s, () => p).map(q => q.side)).toEqual([0]);
  s.mode = 'bots';
  expect(questParticipants(s, () => p)).toEqual([]);
  s.mode = 'bot';
  s.replayPlayer = {} as NonNullable<typeof s.replayPlayer>;
  expect(questParticipants(s, () => p)).toEqual([]);
});
it('copies all finished set scores and each side statistic, preserving side winner', () => {
  const s = session();
  s.match.setScores = [[15, 10], [8, 15], [17, 15]];
  s.match.stats.touches = [22, 33];
  s.match.stats.smashes = [4, 7];
  const result = questResult(s, 1, s.match.stats);
  expect(result).toEqual({
    endKind: 'normal',
    winner: 1,
    setScores: [[15, 10], [8, 15], [17, 15]],
    touches: [22, 33],
    smashes: [4, 7]
  });
  s.match.setScores[0]![0] = 999;
  s.match.stats.touches[1] = 999;
  expect(result.setScores[0]).toEqual([15, 10]);
  expect(result.touches).toEqual([22, 33]);
});
it('names the weekly event on a bot event match and on an online playlist, and on nothing else (#1586)', () => {
  const p = profile(), event = weeklyEventAt(1767571200000), key = { weekId: event.weekId, eventId: event.eventId };
  const bot = session();
  selectWeeklyEvent(bot, event, 1);
  expect(questParticipants(bot, () => p)[0]!.event).toEqual(key);
  const online = session();
  online.mode = 'online'; online.online.side = 0; online.online.playlist = event;
  expect(questParticipants(online, () => p)[0]!.event).toEqual(key);
  online.online.playlist = null;
  expect(questParticipants(online, () => p)[0]).not.toHaveProperty('event');
  expect(questParticipants(session(), () => p)[0]).not.toHaveProperty('event');
  const two = session(); two.mode = '2p';
  expect(questParticipants(two, () => p)[0]).not.toHaveProperty('event');
});

it('reads an online departure as the server does (#2694): open set, no touches, the local smashes', () => {
  const evidence = { sets: [1, 0] as [number, number], score: [6, 9] as [number, number], setScores: [[15, 11]] as [number, number][] };
  const stats = { longest: 0, rally: 0, smashes: [4, 2] as [number, number], faults: [0, 0] as [number, number], touches: [41, 37] as [number, number] };
  const outcome = { kind: 'departure' as const, id: '1:departure', winner: 1 as const, evidence };   // the settlement passes its `ScoredDeparture`
  expect(questDepartureResult(outcome, stats)).toEqual({ endKind: 'giveup', winner: 1, setScores: [[15, 11]], open: [6, 9], touches: [0, 0], smashes: [4, 2] });
  // A set break reads as an open 0-0.
  expect(questDepartureResult({ ...outcome, evidence: { ...evidence, score: [15, 11] } }, stats).open).toEqual([0, 0]);
});
