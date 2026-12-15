import { wire as appWire } from '../../src/app/wiring';
import { buildMatch as appBuildMatch, type MatchGroup } from '../../src/app/wire/match';
import { createAccountMatchTest } from '../../src/app/account-match-test';

export type { AccountMatchTest } from '../../src/app/account-match-test';

let match: MatchGroup;
let manualTicks = false;

/** Captures the production match ports in this test build, including ticket admission and result upload. */
export function buildMatch(h: Parameters<typeof appBuildMatch>[0]): MatchGroup {
  match = appBuildMatch(h);
  return match;
}

/**
 * Stands in for `src/app/wiring` in the accounts build (alias in tests/accounts/vite.config.ts): main.ts boots the real
 * app with this `wire`, which wires as usual and publishes the named port `src/app/account-match-test.ts` (#2455).
 */
export function wire(...args: Parameters<typeof appWire>): ReturnType<typeof appWire> {
  const wired = appWire(...args);
  Object.assign(window, { accountMatchTest: createAccountMatchTest(args[0], match, () => { manualTicks = true; }) });
  return { ...wired, step() { if (!manualTicks) wired.step(); } };
}
