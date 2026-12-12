import { expect, it } from 'vitest';
import { EVENT_ADMISSION_GRACE_MS, weeklyEventAt, type EventAdmissionStage } from '@wobble/shared';
import { createRooms, type Member, type Rooms } from '../src/rooms';
import { EVENT_ADMISSION_TABLE, TABLE_GRACE_MS } from '../../../tests/fixtures/event-admission-table';

// AC-1 of #2277: the server answers the shared table (tests/fixtures/event-admission-table.ts) the client test answers.
const turn = { urls: ['turn:relay.example:3478'], secret: 'a'.repeat(32) };
const member = (address: string): Member => ({ address, send() {} });
const event = weeklyEventAt(1_800_000_000_000);

/** Brings a room into `stage` before reset; the returned probe asks the server each way it can admit (TURN, start). */
const setups: Record<EventAdmissionStage, (rooms: Rooms, host: Member, guest: Member, code: string) => () => boolean[]> = {
  searching: (rooms, host) => () => [rooms.setMatch(host, true) === undefined],
  paired: (rooms, host, guest, code) => { rooms.join(code, guest); return () => [rooms.turn(host) !== undefined]; },
  'host-start': (rooms, host, guest, code) => { rooms.join(code, guest); return () => [rooms.setMatch(host, true) === undefined]; },
  rematch: (rooms, host, guest, code) => {
    rooms.join(code, guest);
    rooms.setMatch(host, true);
    rooms.setMatch(host, false);
    return () => [rooms.turn(host) !== undefined, rooms.setMatch(host, true) === undefined];
  },
};

it('uses the grace the shared table spells out', () => expect(EVENT_ADMISSION_GRACE_MS).toBe(TABLE_GRACE_MS));
it.each(EVENT_ADMISSION_TABLE)('table: $stage at endsAt + $at admits $admits', ({ stage, at, admits }) => {
  let time = event.endsAt - 60_000;
  const rooms = createRooms({ now: () => time, idleMs: 10 * 60_000, turn });
  const host = member('host'), guest = member('guest');
  const room = rooms.create(host, undefined, undefined, event);
  if ('error' in room) throw new Error(room.error);
  const probe = setups[stage](rooms, host, guest, room.code);
  time = event.endsAt + at;
  expect(probe().every(answer => answer === admits)).toBe(true);
});
