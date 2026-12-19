import { describe, expect, it } from 'vitest';
import * as shared from '@wobble/shared/protocol';
import { CUSTOM_CHOICES, CUSTOM_DEFAULT, effTarget, speedFactor } from '../../../src/config/rules';
import { eventRuleInputs } from '../../../src/config/weekly-event';

// #2441: from Monday 2026-12-28 the weekly event draws from fourteen modes (catalogue version 3). Every earlier week keeps the
// version 2 schedule (six presets) byte for byte. Vectors below come from an independent Python derivation, never from this code.
const EPOCH = 1767571200000; // Monday 2026-01-05 00:00 UTC
const WEEK = 604800000;
const SWITCH = Date.parse('2026-12-28T00:00:00.000Z');
const SWITCH_WEEK = (SWITCH - EPOCH) / WEEK; // 51
const at = (weekFromSwitch: number) => shared.weeklyEventAt(SWITCH + weekFromSwitch * WEEK);
const NEW_IDS = ['heat-up', 'blitz', 'giants', 'ants', 'trampoline', 'moon-wall', 'smash-court', 'rubber-ball'] as const;
const OLD_IDS = ['jupiter', 'moon', 'mini', 'moon-huge', 'slow-mini', 'slow-jupiter'] as const;

/** Weeks -30 to 50 around the epoch (week 0 = 2026-01-05), read from the version 2 scheduler before #2441. */
const BEFORE_SWITCH = [
  'moon', 'mini', 'jupiter',
  'slow-mini', 'moon-huge', 'slow-jupiter',
  'mini', 'slow-jupiter', 'moon',
  'jupiter', 'slow-mini', 'moon-huge',
  'slow-jupiter', 'moon-huge', 'mini',
  'slow-mini', 'moon', 'jupiter',
  'moon', 'slow-mini', 'slow-jupiter',
  'moon-huge', 'mini', 'jupiter',
  'slow-mini', 'moon', 'slow-jupiter',
  'jupiter', 'moon-huge', 'mini',
  'moon-huge', 'slow-mini', 'mini',
  'moon', 'jupiter', 'slow-jupiter',
  'moon', 'slow-jupiter', 'jupiter',
  'mini', 'moon-huge', 'slow-mini',
  'slow-jupiter', 'slow-mini', 'moon',
  'moon-huge', 'jupiter', 'mini',
  'moon', 'mini', 'slow-jupiter',
  'moon-huge', 'jupiter', 'slow-mini',
  'moon-huge', 'slow-mini', 'moon',
  'jupiter', 'mini', 'slow-jupiter',
  'moon-huge', 'jupiter', 'mini',
  'slow-mini', 'moon', 'slow-jupiter',
  'moon', 'slow-jupiter', 'mini',
  'jupiter', 'slow-mini', 'moon-huge',
  'slow-jupiter', 'jupiter', 'mini',
  'moon', 'slow-mini', 'moon-huge',
  'slow-jupiter', 'moon-huge', 'moon',
] as const;

/** Blocks 0 and 1 of the version 3 schedule, and block 47 (the first one whose raw first entry repeats the block before). */
const BLOCK_0 = ['moon-wall', 'jupiter', 'ants', 'mini', 'heat-up', 'smash-court', 'blitz', 'slow-jupiter', 'moon', 'slow-mini', 'trampoline', 'rubber-ball', 'giants', 'moon-huge'];
const BLOCK_1 = ['ants', 'moon-huge', 'giants', 'moon-wall', 'heat-up', 'mini', 'rubber-ball', 'moon', 'slow-jupiter', 'trampoline', 'blitz', 'slow-mini', 'jupiter', 'smash-court'];
const BLOCK_2 = ['jupiter', 'moon-huge', 'slow-mini', 'ants', 'smash-court', 'blitz', 'moon-wall', 'mini', 'giants', 'heat-up', 'moon', 'slow-jupiter', 'rubber-ball', 'trampoline'];
const BLOCK_3 = ['giants', 'smash-court', 'heat-up', 'moon-wall', 'jupiter', 'blitz', 'mini', 'rubber-ball', 'moon', 'moon-huge', 'trampoline', 'slow-jupiter', 'ants', 'slow-mini'];
const BLOCK_47 = ['moon-huge', 'mini', 'moon-wall', 'rubber-ball', 'moon', 'heat-up', 'slow-jupiter', 'trampoline', 'giants', 'blitz', 'smash-court', 'ants', 'slow-mini', 'jupiter'];

/** Every field at the event default, then the changes of one mode (the issue table, Moon wall as decided on 2026-12-17). */
const DEFAULTS = { on: true, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 };
const MODES = {
  'heat-up': { ...DEFAULTS, speedup: true },
  blitz: { ...DEFAULTS, time: 60, catchup: true },
  giants: { ...DEFAULTS, blob: 1.35, net: 1.3 },
  ants: { ...DEFAULTS, blob: 0.75, net: 0.7 },
  trampoline: { ...DEFAULTS, bounce: 1.2, jump: 1.25 },
  'moon-wall': { ...DEFAULTS, gravity: 0.7, net: 1.3 },
  'smash-court': { ...DEFAULTS, net: 0.7, speedup: true },
  'rubber-ball': { ...DEFAULTS, ball: 0.7, bounce: 1.2 },
} as const;

describe('weekly event schedule, catalogue version 3 from 2026-12-28 (#2441)', () => {
  it('starts on Monday 2026-12-28 00:00 UTC, one named constant, week 51 of the schedule', () => {
    expect(shared.EVENT_SWITCH_MS).toBe(SWITCH);
    expect(new Date(SWITCH).getUTCDay()).toBe(1);
    expect(SWITCH_WEEK).toBe(51);
  });

  it('keeps every week before the switch exactly as version 2 gives it today (weeks -30 to 50)', () => {
    expect(BEFORE_SWITCH).toHaveLength(81);
    BEFORE_SWITCH.forEach((id, i) => {
      const event = shared.weeklyEventAt(EPOCH + (i - 30) * WEEK);
      expect(event.eventId).toBe(id);
      expect(event.catalogVersion).toBe(2);
      expect(shared.eventForWeek(event.weekId)).toEqual(event);
    });
    expect(shared.EVENT_CATALOGUE_VERSION).toBe(2);
    expect(shared.EVENT_PRESETS.map(p => p.eventId)).toEqual(OLD_IDS);
  });

  it('flips at the exact millisecond: 2026-12-27T23:59:59.999Z is version 2, 2026-12-28T00:00:00.000Z is version 3', () => {
    const before = shared.weeklyEventAt(SWITCH - 1), after = shared.weeklyEventAt(SWITCH);
    expect(before).toMatchObject({ catalogVersion: 2, weekId: '2026-12-21', endsAt: SWITCH });
    expect(after).toMatchObject({ catalogVersion: 3, weekId: '2026-12-28', startsAt: SWITCH, eventId: 'moon-wall' });
    expect(BEFORE_SWITCH[SWITCH_WEEK - 1 + 30]).toBe(before.eventId);
    expect(shared.eventForWeek('2026-12-28')).toEqual(after);
    expect(shared.eventForWeek('2026-12-21')).toEqual(before);
  });

  it('pins the first 28 weeks after the switch (blocks 0 and 1) and the next two blocks', () => {
    const ids = (from: number, n = 14) => Array.from({ length: n }, (_, i) => at(from + i).eventId);
    expect(ids(0, 28)).toEqual([...BLOCK_0, ...BLOCK_1]);
    expect(ids(28)).toEqual(BLOCK_2);
    expect(ids(42)).toEqual(BLOCK_3);
    for (let i = 0; i < 28; i++) expect(at(i).catalogVersion).toBe(3);
  });

  it('applies the repeat swap of a block whose first entry equals the last of the block before (block 47)', () => {
    expect(Array.from({ length: 14 }, (_, i) => at(47 * 14 + i).eventId)).toEqual(BLOCK_47);
    expect(at(46 * 14 + 13).eventId).toBe('mini');
  });

  it('shows a new mode in the switch week and every id once per block, with no repeat in consecutive weeks', () => {
    expect(NEW_IDS).toContain(at(0).eventId);
    expect(NEW_IDS).toContain(at(0).eventId);
    const all = [...OLD_IDS, ...NEW_IDS].sort();
    for (let block = 0; block < 300; block++) {
      expect(Array.from({ length: 14 }, (_, i) => at(block * 14 + i).eventId).sort()).toEqual(all);
    }
    // The old week before the switch against the first new week, then 2000 weeks on.
    let previous = shared.weeklyEventAt(SWITCH - 1).eventId;
    for (let week = 0; week < 2000; week++) {
      const id = at(week).eventId;
      expect(id).not.toBe(previous);
      previous = id;
    }
  });

  it('carries the same event on client and server for any clock (one shared function, no clock read)', () => {
    for (const now of [SWITCH - WEEK, SWITCH - 1, SWITCH, SWITCH + 1, SWITCH + 5 * WEEK + 12345]) {
      const e = shared.weeklyEventAt(now);
      expect(shared.eventForWeek(e.weekId)).toEqual(e);
      expect(shared.isWeeklyEventDescriptor(JSON.parse(JSON.stringify(e)))).toBe(true);
    }
  });
});

describe('catalogue version and week agree (#2441)', () => {
  const v3Week = at(0), v2Week = shared.weeklyEventAt(SWITCH - 1);
  const identity = (e: shared.EventPlaylist, over: object = {}) => ({ kind: 'event', catalogVersion: e.catalogVersion, weekId: e.weekId, eventId: e.eventId, ...over });

  it('accepts a playlist only with the version of its week', () => {
    expect(shared.isEventPlaylist(identity(v3Week))).toBe(true);
    expect(shared.isEventPlaylist(identity(v2Week))).toBe(true);
    expect(shared.isEventPlaylist(identity(v3Week, { catalogVersion: 2 }))).toBe(false);
    expect(shared.isEventPlaylist(identity(v2Week, { catalogVersion: 3 }))).toBe(false);
    expect(shared.isEventPlaylist(identity(v2Week, { catalogVersion: 1 }))).toBe(false);
    expect(shared.isEventPlaylist(identity(v3Week, { catalogVersion: 4 }))).toBe(false);
    expect(shared.isEventPlaylist(identity(v3Week, { eventId: 'moon' }))).toBe(false);
  });

  it('keeps a stored identity of a past week valid and resolving to the same mode after the switch', () => {
    for (let week = -30; week < SWITCH_WEEK; week++) {
      const e = shared.weeklyEventAt(EPOCH + week * WEEK);
      expect(shared.isEventPlaylist({ kind: 'event', catalogVersion: 2, weekId: e.weekId, eventId: e.eventId })).toBe(true);
      expect(shared.isEventPlaylist({ kind: 'event', catalogVersion: 3, weekId: e.weekId, eventId: e.eventId })).toBe(false);
    }
  });

  it('refuses a descriptor of the other version and a sameEventPlaylist across versions', () => {
    expect(shared.isWeeklyEventDescriptor({ ...v3Week, catalogVersion: 2 })).toBe(false);
    expect(shared.isWeeklyEventDescriptor({ ...v2Week, catalogVersion: 3 })).toBe(false);
    expect(shared.sameEventPlaylist(v3Week, identity(v3Week, { catalogVersion: 2 }))).toBe(false);
    expect(shared.sameEventPlaylist(v3Week, identity(v3Week))).toBe(true);
  });
});

describe('the eight new modes (#2441)', () => {
  const week = (id: string) => at(Array.from({ length: 14 }, (_, i) => i).find(i => at(i).eventId === id)!);

  it('lists fourteen presets: the six of version 2, then the eight in table order', () => {
    expect(shared.EVENT_PRESETS_V3.map(p => p.eventId)).toEqual([...OLD_IDS, ...NEW_IDS]);
    expect(Object.isFrozen(shared.EVENT_PRESETS_V3)).toBe(true);
  });

  it.each(NEW_IDS)('%s plays exactly its table row, every other rule at the event default', id => {
    const event = week(id);
    expect(event.rules).toEqual(MODES[id]);
    expect(event.nameKey).toBe(`event.name.${id}`);
    expect(Object.isFrozen(event.rules)).toBe(true);
    for (const mode of ['bot', 'online'] as const) {
      const input = eventRuleInputs(event, mode);
      expect(input).toEqual({ mode, custom: MODES[id], turbo: false, setsMode: 1 });
      expect(effTarget(input)).toBe(15);
      expect(speedFactor(input)).toBe(1);
    }
  });

  it.each(NEW_IDS)('%s uses only values the Custom menu offers today', id => {
    for (const key of Object.keys(CUSTOM_CHOICES) as (keyof typeof CUSTOM_CHOICES)[]) {
      expect(CUSTOM_CHOICES[key] as readonly unknown[]).toContain(MODES[id][key]);
    }
    expect({ ...CUSTOM_DEFAULT, ...MODES[id] }).toEqual(MODES[id]);
  });

  it('Moon wall is the Moon gravity (0.7) with a net of 1.3; the retired 0.55 is not used', () => {
    expect(week('moon-wall').rules).toMatchObject({ gravity: 0.7, net: 1.3 });
    for (const preset of shared.EVENT_PRESETS_V3) expect(preset.rules.gravity).not.toBe(0.55);
  });

  it('lists the changed rules of each mode in stable order', () => {
    expect(shared.eventRulePredicates(week('blitz')).map(p => p.property)).toEqual(['time', 'catchup']);
    expect(shared.eventRulePredicates(week('smash-court')).map(p => p.property)).toEqual(['net', 'speedup']);
  });
});
