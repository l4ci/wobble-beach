import type { WeeklyEventDescriptor } from '@wobble/shared/protocol';

/** App owns the wall clock, capability probe and match admission. */
export interface WeeklyEventPorts {
  now(): number;
  checkOnline(): Promise<WeeklyEventDescriptor>;
  startBot(event: WeeklyEventDescriptor, level: number): void;
  quick(event: WeeklyEventDescriptor): void;
  host(event: WeeklyEventDescriptor): void;
  /** Why the bot start is closed (a match in progress, #2407), or null. Absent: never closed. */
  botBlocked?(): string | null;
}
