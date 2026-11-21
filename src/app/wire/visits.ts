import { ROUTES, VISIT_MODES, type VisitMessage, type VisitMode } from '@wobble/shared/protocol';
import { accountApiOrigin } from '../account-service';
import { requestDeadline } from '../request-deadline';
import { createVisitTracker, type VisitTrackerDeps } from '../visit-tracker';
import type { AppCore } from '../core';

export interface VisitGroup {
  visits: { matchStart(mode: string): void; matchEnd(mode: string): void; registered(): void };
}

const SEND_DEADLINE_MS = 5000;

/** Public mode names: the client's `bot` (player vs bot) is `solo`; the rest keep their name. */
export function visitMode(mode: string): VisitMode | undefined {
  const name = mode === 'bot' ? 'solo' : mode;
  return (VISIT_MODES as readonly string[]).includes(name) ? name as VisitMode : undefined;
}

function browserDeps(url: string): VisitTrackerDeps {
  return {
    // Fire and forget: the status and body are never read; 404, 429 or a network error are the same no-op.
    send: (msg: VisitMessage) => requestDeadline(signal => globalThis.fetch(url, { method: ROUTES.visit.method, credentials: 'omit',
      referrerPolicy: 'no-referrer', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(msg), signal }), SEND_DEADLINE_MS),
    // text/plain keeps the beacon a CORS-safelisted request; the server reads the body as JSON anyway.
    beacon: (msg: VisitMessage) => navigator.sendBeacon?.(url, new Blob([JSON.stringify(msg)], { type: 'text/plain' })),
    visibility: { hidden: () => document.hidden, onChange: cb => { document.addEventListener('visibilitychange', cb); } },
    onPageHide: cb => { addEventListener('pagehide', cb); },
    schedule: (fn, ms) => { const id = setInterval(fn, ms); return () => { clearInterval(id); }; },
    referrer: () => document.referrer, path: () => location.pathname, host: () => location.hostname, newId: () => crypto.randomUUID(),
  };
}

/**
 * Anonymous visit tracking (#948). It is ON only with VITE_API_ORIGIN, the same switch that turns on the cloud backup and accounts:
 * the dev server and the Playwright pixel builds have none, so they never send anything. Nothing runs in a replay playback.
 */
export function buildVisits(h: { core: AppCore }): VisitGroup {
  const { S } = h.core.host;
  const origin = accountApiOrigin(import.meta.env.VITE_API_ORIGIN, location.origin);
  const tracker = origin === null ? null : createVisitTracker(browserDeps(`${origin}${ROUTES.visit.path}`));
  tracker?.start();
  const visits: VisitGroup['visits'] = {
    registered: () => { tracker?.event('registered'); },
    matchStart: mode => { if (!S.replayPlayer) tracker?.event('match-start', visitMode(mode)); },
    matchEnd: mode => { if (!S.replayPlayer) tracker?.event('match-end', visitMode(mode)); },
  };
  return { visits };
}
