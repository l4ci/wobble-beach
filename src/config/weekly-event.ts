import type { WeeklyEventDescriptor } from '@wobble/shared/protocol';
import type { RuleInputs } from './rules';

/** Isolated match inputs: never inherit ordinary Custom settings or Turbo. */
export function eventRuleInputs(event: WeeklyEventDescriptor, mode: 'bot' | 'online'): RuleInputs {
  return { mode, custom: { ...event.rules }, turbo: false, setsMode: 1 };
}
