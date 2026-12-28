import type { AdminConnections } from '@wobble/shared/protocol';
import { CONNECT_FAILURE_REASONS } from '@wobble/shared/protocol';
import { afterEach, expect, it } from 'vitest';
import { setLang, t } from '../../../src/i18n';
import { adminConnectionFigures } from '../../../src/ui/screens/admin-connections';

afterEach(() => { setLang('de'); });
type Over = { relay?: Partial<AdminConnections['relay']>; month?: AdminConnections['month']; outcomes?: Partial<AdminConnections['outcomes']> };
const data = ({ relay, month, outcomes }: Over = {}): AdminConnections => ({
  asOf: '2026-12-28T10:00:00.000Z', relay: { active: 'cloudflare', cloudflare: 'ok', ownSingles: 3, since: '2026-12-27T08:00:00.000Z', ...relay },
  month: month === undefined ? { bytes: 123_456_000_000, limit: 350e9, resets: '2027-01-01' } : month,
  outcomes: { days: 30, opened: 200, relayed: 30, minOpened: 100, failures: [{ reason: 'timeout', count: 1200 }, { reason: 'ice-failed', count: 2 }], ...outcomes },
});
const text = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const shown = (over?: Over): string => text(adminConnectionFigures(data(over)));

it('3007 shows the amount of the month as an estimate, with the limit and the day of the next count', () => {
  setLang('en');
  const html = shown();
  expect(html).toContain('Estimate of our server 123.5 GB');
  expect(html).toContain('Limit 350 GB');
  expect(html).toContain('Next count starts Jan 1');
  expect(html).toContain(t('admin.connections.monthHint'));
  expect(shown({ month: null })).toContain(t('admin.connections.monthNone'));
});
it('3007 names the relay in use, whether it gives access, and why our own relay has taken over', () => {
  setLang('en');
  expect(shown()).toContain('Relay in use Cloudflare New relay access Available');
  expect(shown({ relay: { active: 'own', cloudflare: 'used-up' } })).toMatch(/taken over: the limit of the month is reached\..*Jan 1\. Relay in use Our own relay New relay access Available/);
  expect(shown({ relay: { active: 'own', cloudflare: 'failing' } })).toMatch(/Our own relay has taken over: Cloudflare gives no access/);
  expect(shown({ relay: { active: 'own', cloudflare: 'no-key' } })).toMatch(/Our own relay is in use: the key for Cloudflare is missing.*New relay access Available/);
  const noKey = shown({ relay: { cloudflare: 'no-key' } });
  expect(noKey).toMatch(/key for Cloudflare is missing.*New relay access Stopped/);
  expect(noKey).not.toContain('30 seconds');
  expect(shown({ relay: { cloudflare: 'used-up' } })).toMatch(/until Jan 1\. Relay in use Cloudflare New relay access Stopped/);
  expect(shown({ relay: { cloudflare: 'failing' } })).toContain('New relay access Stopped');
  expect(shown({ relay: { cloudflare: 'starting' } })).toContain('New relay access Starting');
  const own = shown({ relay: { active: 'own', cloudflare: null }, month: null }), none = shown({ relay: { active: null, cloudflare: null }, month: null });
  expect(own).toContain('Relay in use Our own relay New relay access Available');
  expect(own).not.toContain('taken over');
  expect(none).toContain('Relay in use None New relay access Stopped');
  // Our own relay steps in for single requests only beside Cloudflare.
  expect([shown().includes(t('admin.connections.singles')), own.includes(t('admin.connections.singles'))]).toEqual([true, false]);
});
it('3007 shows the share over the relay with the number behind it, and says below 100 that it is not reliable yet', () => {
  setLang('en');
  expect(shown()).toContain('Over the relay 15% 30 of 200 connections');
  const unsure = t('admin.connections.unsure', { min: 100 });
  expect([shown({ outcomes: { opened: 100 } }).includes(unsure), shown({ outcomes: { opened: 99 } }).includes(unsure)]).toEqual([false, true]);
  const none = shown({ outcomes: { opened: 0, relayed: 0, failures: [] } });
  expect(none).toContain('Over the relay – 0 of 0 connections');
  expect(none).toContain(unsure);
  expect(none).toContain(t('admin.connections.noFailures'));
});
it('3007 names every reason of a failure in plain words, never its code', () => {
  setLang('en');
  const html = shown({ outcomes: { failures: CONNECT_FAILURE_REASONS.map((reason, i) => ({ reason, count: 1000 + i })) } });
  expect(html).toContain('Failed connections 14,091');
  for (const reason of CONNECT_FAILURE_REASONS) expect(html).toContain(t(`admin.connections.reason.${reason}`));
  expect(html).not.toMatch(/ice-failed|not-found|handshake|signaling/);
});
it('3007 counts reasons it does not know as one "Other reason", and never prints them', () => {
  setLang('en');
  const html = adminConnectionFigures(data({ outcomes: { failures: [{ reason: '<img src=x>', count: 4 }, { reason: 'timeout', count: 3 }, { reason: 'toString', count: 2 }] } }));
  expect(html).not.toMatch(/<img|toString/);
  expect(text(html)).toMatch(/Failed connections 9 .*Other reason 6 No connection in time 3/);
});
it('3007 shows a small amount as below 0.1 GB, and only a true zero as 0', () => {
  const amount = (bytes: number) => /data-estimate>([^<]*)</.exec(adminConnectionFigures(data({ month: { bytes, limit: 350e9, resets: '2027-01-01' } })))?.[1];
  setLang('en'); expect([0, 1, 49_999_999, 50_000_000].map(amount)).toEqual(['0 GB', '&lt; 0.1 GB', '&lt; 0.1 GB', '0.1 GB']);
  setLang('de'); expect(amount(1)).toBe('&lt; 0,1 GB');
});
