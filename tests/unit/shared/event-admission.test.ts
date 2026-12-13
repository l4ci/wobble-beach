import { expect, it } from 'vitest';
import { EVENT_ADMISSION_GRACE_MS, eventAdmissionEndsAt, eventAdmits, weeklyEventAt, type EventAdmissionStage } from '@wobble/shared/protocol';
import { EVENT_ADMISSION_TABLE, TABLE_GRACE_MS } from '../../fixtures/event-admission-table';

const event = weeklyEventAt(1767571200000), { startsAt, endsAt } = event, grace = EVENT_ADMISSION_GRACE_MS;

// One row per stage: does it get the grace, and the admission verdict around both edges of the window.
it.each<[EventAdmissionStage, boolean]>([
  ['searching', false],
  ['paired', true],
  ['host-start', true],
  ['rematch', false],
])('%s: grace %s', (stage, graced) => {
  const closes = endsAt + (graced ? grace : 0);
  expect(eventAdmissionEndsAt(event, stage)).toBe(closes);
  expect(eventAdmits(event, stage, startsAt - 1)).toBe(false);
  expect(eventAdmits(event, stage, startsAt)).toBe(true);
  expect(eventAdmits(event, stage, endsAt - 1)).toBe(true);
  expect(eventAdmits(event, stage, endsAt)).toBe(graced);
  expect(eventAdmits(event, stage, closes - 1)).toBe(true);
  expect(eventAdmits(event, stage, closes)).toBe(false);
});

// The shared table: the server test (packages/server/test/event-admission-table.test.ts) asks its rooms the same questions.
it('uses the grace the shared table spells out', () => expect(grace).toBe(TABLE_GRACE_MS));
it.each(EVENT_ADMISSION_TABLE)('table: $stage at endsAt + $at admits $admits', ({ stage, at, admits }) => {
  expect(eventAdmits(event, stage, endsAt + at)).toBe(admits);
});
