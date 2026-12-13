import type { EventAdmissionStage } from '@wobble/shared/protocol';

/** One admission question: `stage` asks `at` ms after the event's `endsAt`; `admits` is the answer client and server must both give. */
export interface EventAdmissionRow { stage: EventAdmissionStage; at: number; admits: boolean }

/** Grace in the table, spelled out so a change to `EVENT_ADMISSION_GRACE_MS` must also change this spec. */
export const TABLE_GRACE_MS = 45_000;

const edges = (stage: EventAdmissionStage, graced: boolean): EventAdmissionRow[] => [
  { stage, at: -1, admits: true },
  { stage, at: 0, admits: graced },
  { stage, at: TABLE_GRACE_MS - 1, admits: graced },
  { stage, at: TABLE_GRACE_MS, admits: false },
];

/** The weekly-event window around reset, read by the client test (tests/unit/shared) and the server test (packages/server/test). */
export const EVENT_ADMISSION_TABLE: readonly EventAdmissionRow[] = [
  ...edges('searching', false),
  ...edges('paired', true),
  ...edges('host-start', true),
  ...edges('rematch', false),
];
