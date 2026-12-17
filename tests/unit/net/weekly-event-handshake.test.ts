import { expect, it } from 'vitest';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { guestHandshake } from '../../../src/net/handshake';
import { handChannel } from './fake-channel';

it('rejects an unexpected event identity in a Standard handshake', async () => {
  const channel = handChannel();
  const cosmetics = { name: 'Player', color: 'Orange', ball: 'ball:logo' as const, country: 'XX', level: null, skin: { id: 'bumps', parts: [] } };
  const guest = guestHandshake({ channel, build: 'b', cosmetics });
  const result = guest.preview.then(() => 'accepted', () => 'rejected');
  channel.deliver(Object.assign({ t: 'hello' as const, build: 'b', seed: 1, daytime: 'noon' as const, seasons: [], cosmetics,
    rules: { mode: 'online' as const, turbo: false, setsMode: 1 as const, custom: { ...CUSTOM_DEFAULT } } }, { playlist: weeklyEventAt(1767571200000) }));
  expect(await result).toBe('rejected');
  expect(channel.sent).toContainEqual({ t: 'reject', reason: 'invalid' });
  guest.close();
});

it('accepts the signaled event identity and complete canonical rules', async () => {
  const { eventRuleInputs } = await import('../../../src/config/weekly-event');
  const event = weeklyEventAt(1767571200000), channel = handChannel();
  const cosmetics = { name: 'Player', color: 'Orange', ball: 'ball:logo' as const, country: 'XX', level: null, skin: { id: 'bumps', parts: [] } };
  const guest = guestHandshake({ channel, build: 'b', cosmetics, expectPlaylist: event, expectRules: eventRuleInputs(event, 'online') });
  channel.deliver({ t: 'hello', build: 'b', seed: 1, daytime: 'noon', seasons: [], cosmetics, rules: eventRuleInputs(event, 'online'), playlist: event });
  expect((await guest.preview).playlist).toEqual({ kind: 'event', catalogVersion: 2, weekId: event.weekId, eventId: event.eventId });
  channel.deliver({ t: 'start', delay: 3, maxPredictionTicks: 8 });
  expect((await guest.started).rules).toEqual(eventRuleInputs(event, 'online'));
  guest.close();
});

for (const field of ['on', 'speed', 'sets', 'points', 'deuce', 'gravity', 'ball', 'touches'] as const) it(`rejects event rules differing in ${field}`, async () => {
  const { eventRuleInputs } = await import('../../../src/config/weekly-event');
  const event = weeklyEventAt(1767571200000), channel = handChannel();
  const cosmetics = { name: 'Player', color: 'Orange', ball: 'ball:logo' as const, country: 'XX', level: null, skin: { id: 'bumps', parts: [] } };
  const guest = guestHandshake({ channel, build: 'b', cosmetics, expectPlaylist: event });
  const result = guest.preview.then(() => 'accepted', () => 'rejected');
  const rules = eventRuleInputs(event, 'online');
  const changed = { on: false, speed: 0.75, sets: 3, points: 21, deuce: false, gravity: 1.4, ball: 0.7, touches: 2 };
  Object.assign(rules.custom, { [field]: changed[field] });
  channel.deliver({ t: 'hello', build: 'b', seed: 1, daytime: 'noon', seasons: [], cosmetics, rules, playlist: event });
  expect(await result).toBe('rejected'); guest.close();
});

it('rejects a missing or wrong event identity even with exact event rules', async () => {
  const { eventRuleInputs } = await import('../../../src/config/weekly-event');
  const event = weeklyEventAt(1767571200000), next = weeklyEventAt(event.endsAt);
  for (const playlist of [undefined, next]) {
    const channel = handChannel();
    const cosmetics = { name: 'Player', color: 'Orange', ball: 'ball:logo' as const, country: 'XX', level: null, skin: { id: 'bumps', parts: [] } };
    const guest = guestHandshake({ channel, build: 'b', cosmetics, expectPlaylist: event });
    const result = guest.preview.then(() => 'accepted', () => 'rejected');
    channel.deliver({ t: 'hello', build: 'b', seed: 1, daytime: 'noon', seasons: [], cosmetics, rules: eventRuleInputs(event, 'online'), ...(playlist ? { playlist } : {}) });
    expect(await result).toBe('rejected'); guest.close();
  }
});

// #2441: from 2026-12-28 the identity names catalogue version 3; the handshake takes the version of the week and no other.
const SWITCH = Date.parse('2026-12-28T00:00:00Z'), WEEK_MS = 604800000;
const cosmeticsOf = { name: 'Player', color: 'Orange', ball: 'ball:logo' as const, country: 'XX', level: null, skin: { id: 'bumps', parts: [] } };
for (const i of Array.from({ length: 14 }, (_, n) => n)) {
  const event = weeklyEventAt(SWITCH + i * WEEK_MS);
  it(`week ${i} after the switch (${event.eventId}): the preview carries version 3 and a version 2 identity is rejected`, async () => {
    const { eventRuleInputs } = await import('../../../src/config/weekly-event');
    const channel = handChannel();
    const guest = guestHandshake({ channel, build: 'b', cosmetics: cosmeticsOf, expectPlaylist: event, expectRules: eventRuleInputs(event, 'online') });
    channel.deliver({ t: 'hello', build: 'b', seed: 1, daytime: 'noon', seasons: [], cosmetics: cosmeticsOf, rules: eventRuleInputs(event, 'online'), playlist: event });
    expect((await guest.preview).playlist).toEqual({ kind: 'event', catalogVersion: 3, weekId: event.weekId, eventId: event.eventId });
    guest.close();
    const other = handChannel();
    const stale = guestHandshake({ channel: other, build: 'b', cosmetics: cosmeticsOf, expectPlaylist: event });
    const result = stale.preview.then(() => 'accepted', () => 'rejected');
    other.deliver({ t: 'hello', build: 'b', seed: 1, daytime: 'noon', seasons: [], cosmetics: cosmeticsOf, rules: eventRuleInputs(event, 'online'), playlist: { ...event, catalogVersion: 2 } });
    expect(await result).toBe('rejected');
    stale.close();
  });
}
