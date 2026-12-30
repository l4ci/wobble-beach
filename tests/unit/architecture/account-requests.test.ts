import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * #1435 AC-1, widened by #1505: every module in `src/app` sends to the account API through the one request adapter
 * (`src/app/account-request.ts`) and builds no request itself: no fetch, no auth or CSRF header, no credentials or cache
 * mode, no own deadline. The scan covers every module, so a new one is checked without being listed. Comments are not
 * code and are dropped before the scan.
 */
const APP = join(process.cwd(), 'src', 'app');
const FETCH = /\bfetch\b/, DEADLINE = /requestDeadline/;
const REQUEST_BUILDING = [FETCH, /Authorization/, /Bearer/, /X-CSRF-Token/, /credentials\s*:/, /cache\s*:/, DEADLINE];

/** The named exceptions: which patterns a module may contain, and why. */
const EXCEPTIONS: Record<string, { allows: RegExp[]; reason: string }> = {
  'account-request.ts': { allows: REQUEST_BUILDING, reason: 'the adapter itself: the one place that builds an account request' },
  'request-deadline.ts': { allows: [DEADLINE], reason: 'defines the deadline helper the adapter and the exceptions use; sends nothing' },
  'cloud-transport.ts': { allows: REQUEST_BUILDING, reason: 'guest sync (#1435 kept it apart): its routes trust the device secret alone and send credentials omit' },
  'cloud.ts': { allows: [FETCH], reason: 'guest sync: wraps the fetch it hands to cloud-transport.ts (410 fence, pause); adds no header or mode' },
  'online/connect-report.ts': { allows: REQUEST_BUILDING, reason: 'anonymous connect-failure report: no account, credentials omit' },
  'wire/visits.ts': { allows: REQUEST_BUILDING, reason: 'anonymous visit report: no account, credentials omit' },
  'playtest-votes.ts': { allows: REQUEST_BUILDING, reason: 'anonymous playtest votes (#2982): no account may be tied to them, credentials omit' },
  'playtest.ts': { allows: [FETCH], reason: 'wiring: hands the browser fetch to playtest-votes.ts' },
  'feedback-service.ts': { allows: REQUEST_BUILDING, reason: 'anonymous feedback and guest bug reports (#3096): no account may be tied to them, credentials omit; a message with the account goes through the adapter' },
  'feedback.ts': { allows: [FETCH], reason: 'wiring: hands the browser fetch to feedback-service.ts and to the adapter' },
  'rating-ask-card.ts': { allows: [FETCH], reason: 'wiring: hands the browser fetch to feedback-service.ts, which asks whether the form is open' },
  'host.ts': { allows: [FETCH], reason: 'wiring: hands the browser fetch to the guest cloud and the account cloud adapter' },
  'wire/online-tournament.ts': { allows: [FETCH], reason: 'wiring: hands the browser fetch to the account adapter that asks the match server for a tournament pass' },
  'wire/account.ts': { allows: [FETCH], reason: 'wiring: hands the browser fetch to the account adapters' },
};

const stripComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
function modules(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? modules(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []);
}
const FILES = modules(APP).map(f => relative(APP, f).split('\\').join('/')).sort();

describe('account requests go through the adapter (#1435, #1505)', () => {
  it.each(FILES)('%s', file => {
    const code = stripComments(readFileSync(join(APP, file), 'utf8'));
    const allowed = EXCEPTIONS[file]?.allows ?? [];
    expect(REQUEST_BUILDING.filter(re => !allowed.includes(re) && re.test(code)).map(String)).toEqual([]);
  });

  it('every exception names an existing module and a reason', () => {
    for (const [file, { reason }] of Object.entries(EXCEPTIONS)) {
      expect(FILES).toContain(file);
      expect(reason.length).toBeGreaterThan(20);
    }
  });
});
