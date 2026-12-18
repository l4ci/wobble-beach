import { describe, expect, it } from 'vitest';
import * as shared from '@wobble/shared/protocol';
import { CUSTOM_CHOICES, CUSTOM_DEFAULT, effTarget, speedFactor } from '../../../src/config/rules';
import { eventRuleInputs } from '../../../src/config/weekly-event';

const EPOCH = 1767571200000; // Monday 2026-01-05 00:00 UTC
const WEEK = 604800000;
const ids = ['jupiter', 'moon', 'mini', 'moon-huge', 'slow-mini', 'slow-jupiter'];
const overrides = [
  { gravity: 1.4 }, { gravity: 0.7 }, { ball: 0.7 },
  { gravity: 0.7, ball: 1.6 }, { speed: 0.75, ball: 0.7 },
  { speed: 0.75, gravity: 1.4 },
];

describe('weekly event contract', () => {
  it('exports the canonical catalogue and deterministic schedule', () => {
    for (const name of ['EVENT_PRESETS', 'weeklyEventAt', 'eventForWeek', 'isEventPlaylist', 'sameEventPlaylist', 'eventRulePredicates']) {
      expect(shared).toHaveProperty(name);
    }
  });

  it('contains exactly the six approved complete presets using current custom choices', () => {
    expect(shared.EVENT_PRESETS.map(p => p.eventId)).toEqual(ids);
    for (const [index, preset] of shared.EVENT_PRESETS.entries()) {
      expect(preset.rules).toEqual({ ...CUSTOM_DEFAULT, on: true, ...overrides[index] });
      expect(preset.nameKey).toBe(`event.name.${preset.eventId}`);
      for (const key of Object.keys(CUSTOM_CHOICES) as (keyof typeof CUSTOM_CHOICES)[]) {
        expect(CUSTOM_CHOICES[key]).toContain(preset.rules[key]);
      }
      expect(Object.isFrozen(preset)).toBe(true);
      expect(Object.isFrozen(preset.rules)).toBe(true);
    }
    expect(Object.isFrozen(shared.EVENT_PRESETS)).toBe(true);
  });

  it('schedules under catalogue version 2: Moon at 0.7, a version 1 identity (Moon at 0.55) refused (#2492)', () => {
    expect(shared.EVENT_CATALOGUE_VERSION).toBe(2);
    const moon = shared.EVENT_PRESETS.find(p => p.eventId === 'moon')!, huge = shared.EVENT_PRESETS.find(p => p.eventId === 'moon-huge')!;
    expect([moon.rules.gravity, huge.rules.gravity, huge.rules.ball]).toEqual([0.7, 0.7, 1.6]);
    const week = Array.from({ length: 12 }, (_, i) => shared.weeklyEventAt(EPOCH + i * WEEK)).find(e => e.eventId === 'moon')!;
    expect(week.catalogVersion).toBe(2);
    // The identity a released client sends and the descriptor it would hold for the same week are not the current catalogue.
    expect(shared.isEventPlaylist({ kind: 'event', catalogVersion: 1, weekId: week.weekId, eventId: 'moon' })).toBe(false);
    expect(shared.isWeeklyEventDescriptor({ ...week, catalogVersion: 1, rules: { ...week.rules, gravity: 0.55 } })).toBe(false);
  });

  it('pins v1 shuffle vectors, including negative blocks and boundary swaps', () => {
    // Independently derived with Python integer arithmetic (not imported scheduler code):
    // epoch 2026-01-05T00:00Z; block=floor(week/6); seed=((block*0x9e3779b1)
    // mod 2**32) XOR 0x57424531; xorshift32(13,17,5), descending Fisher-Yates
    // unsigned remainder. Blocks 1 and 3 swap their first two entries because
    // their raw first ID equals the preceding raw block's last ID.
    const vectors = [
      [-1, ['slow-mini', 'moon', 'slow-jupiter', 'jupiter', 'moon-huge', 'mini']],
      [0, ['moon-huge', 'slow-mini', 'mini', 'moon', 'jupiter', 'slow-jupiter']],
      [1, ['moon', 'slow-jupiter', 'jupiter', 'mini', 'moon-huge', 'slow-mini']],
      [3, ['moon', 'mini', 'slow-jupiter', 'moon-huge', 'jupiter', 'slow-mini']],
    ] as const;
    for (const [block, expected] of vectors) {
      expect(expected.map((_, i) => shared.weeklyEventAt(EPOCH + (block * 6 + i) * WEEK).eventId)).toEqual(expected);
    }
  });

  it('uses all presets once per six-week block with no consecutive repeat (blocks before the 2026-12-28 switch, #2441)', () => {
    let previous = '';
    for (let block = -100; block < 8; block++) {
      const blockIds = Array.from({ length: 6 }, (_, i) => shared.weeklyEventAt(EPOCH + (block * 6 + i) * WEEK).eventId);
      expect([...blockIds].sort()).toEqual([...ids].sort());
      for (const id of blockIds) {
        expect(id).not.toBe(previous);
        previous = id;
      }
    }
  });

  it('uses half-open UTC Monday periods independently of DST and local timezone', () => {
    for (const iso of ['2026-03-23', '2026-03-30', '2026-10-19', '2026-10-26', '2025-12-29', '2026-01-05']) {
      const start = Date.parse(`${iso}T00:00:00.000Z`);
      const current = shared.weeklyEventAt(start);
      expect(current).toMatchObject({ kind: 'event', catalogVersion: 2, weekId: iso, startsAt: start, endsAt: start + WEEK, offlineBotAvailable: true });
      expect(shared.weeklyEventAt(start - 1).endsAt).toBe(start);
      expect(shared.weeklyEventAt(start + WEEK - 1)).toEqual(current);
      expect(shared.weeklyEventAt(start + WEEK).weekId).not.toBe(iso);
      expect(shared.eventForWeek(iso)).toEqual(current);
    }
  });

  it('rejects invalid week identities and invalid timestamps', () => {
    for (const week of ['', '2026-1-05', '2026-01-06', '2026-02-30', '2026-01-05T00:00:00Z', '10000-01-03']) {
      expect(shared.eventForWeek(week)).toBeNull();
    }
    for (const now of [NaN, Infinity, -Infinity, Number.MAX_VALUE]) {
      expect(() => shared.weeklyEventAt(now)).toThrow(RangeError);
    }
  });

  it('validates scheduled identity without requiring the event to be current', () => {
    const event = shared.weeklyEventAt(EPOCH);
    const playlist = { kind: 'event', catalogVersion: 2, weekId: event.weekId, eventId: event.eventId };
    expect(shared.isEventPlaylist(playlist)).toBe(true);
    expect(shared.isEventPlaylist(event)).toBe(true);
    expect(shared.isEventPlaylist(shared.weeklyEventAt(EPOCH - WEEK))).toBe(true);
    for (const bad of [null, [], {}, { kind: 'event', catalogVersion: 2, weekId: 'bad' }, { ...playlist, kind: 'standard' }, { ...playlist, catalogVersion: 1 }, { ...playlist, catalogVersion: 3 },
      { ...playlist, weekId: '2026-01-06' }, { ...playlist, weekId: '2026-01-12' },
      { ...playlist, eventId: 'unknown' }, { ...playlist, eventId: 'huge' }, { ...playlist, eventId: 'fast-huge' }, { ...playlist, eventId: 'moon' }]) {
      expect(shared.isEventPlaylist(bad)).toBe(false);
    }
    expect(shared.sameEventPlaylist(event, playlist)).toBe(true);
    expect(shared.sameEventPlaylist(event, shared.weeklyEventAt(EPOCH + WEEK))).toBe(false);
    expect(shared.sameEventPlaylist(event, { ...playlist, catalogVersion: 1 })).toBe(false);
    expect(shared.sameEventPlaylist(event, { ...playlist, eventId: 'moon' })).toBe(false);
  });

  it('returns only nondefault modifiers in stable speed/gravity/ball order', () => {
    for (let i = 0; i < 6; i++) {
      const event = shared.weeklyEventAt(EPOCH + i * WEEK);
      const expected = (['speed', 'gravity', 'ball'] as const)
        .filter(property => event.rules[property] !== 1)
        .map(property => ({ property, value: event.rules[property] }));
      expect(shared.eventRulePredicates(event)).toEqual(expected);
      expect(expected.length).toBeGreaterThan(0);
    }
  });

  it('adapts every preset to isolated bot/online custom inputs with turbo disabled', () => {
    for (let i = 0; i < 6; i++) {
      const event = shared.weeklyEventAt(EPOCH + i * WEEK);
      for (const mode of ['bot', 'online'] as const) {
        const input = eventRuleInputs(event, mode);
        expect(input).toEqual({ mode, custom: event.rules, turbo: false, setsMode: 1 });
        expect(effTarget(input)).toBe(15);
        expect(speedFactor(input)).toBe(event.rules.speed);
        input.custom.gravity = 99;
        expect(event.rules.gravity).not.toBe(99);
        expect(eventRuleInputs(event, mode).custom.gravity).toBe(event.rules.gravity);
      }
    }
  });
});
