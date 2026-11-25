import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * #1435 AC-1: the signed-in account services send through the one request adapter (`src/app/account-request.ts`)
 * and build no request themselves: no fetch, no auth or CSRF header, no credentials or cache mode.
 */
const SERVICES = ['app/online/match-ticket.ts', 'app/board-entry.ts', 'app/leaderboard.ts', 'app/economy-service.ts'];
const REQUEST_BUILDING = [/\bfetch\b/, /Authorization/, /Bearer/, /X-CSRF-Token/, /credentials\s*:/, /cache\s*:/, /requestDeadline/];

describe('account services build no request (#1435)', () => {
  it.each(SERVICES)('%s', file => {
    const text = readFileSync(join(process.cwd(), 'src', file), 'utf8');
    expect(REQUEST_BUILDING.filter(re => re.test(text)).map(String)).toEqual([]);
  });
});
