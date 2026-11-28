import { expect, it } from 'vitest';
import { adminFixture } from './admin-http';

const DAY = 86_400_000, HOUR = 3_600_000;
const NOW = Date.UTC(2026, 10, 27, 9);
const TODAY = Date.UTC(2026, 10, 27);
type Row = { day: string; accounts: number; devices: number; guestDevices: number };

it('1631 serves new accounts and devices per UTC day that reconcile with the 7 and 30 day totals', async () => {
  const f = await adminFixture(NOW);
  const moments = [TODAY - 29 * DAY - HOUR, TODAY - 29 * DAY, TODAY - 6 * DAY - 1, TODAY - 6 * DAY, NOW - 1];
  let owner!: { accountId: string; sessionHash: string };
  for (const [i, at] of moments.entries()) {
    f.at(at);
    await f.store.createDevice(`guest${i}`);
    owner = await f.signIn(`player${i}@example.com`);
  }
  // A linked device: part of the new devices, not of the new guest devices.
  f.store.accounts.bindSessionCheck?.(f.auth.isSessionLive!.bind(f.auth));
  const linked = await f.store.createDevice('linked');
  await f.store.accounts.select({ accountId: owner.accountId, sessionHash: owner.sessionHash, now: () => NOW - 1 }, linked,
    { local: [], accountRevision: 0, deviceRevision: 0, choice: 'local' }, { maxDocs: 10, maxBytes: 1000 });
  f.at(NOW);
  const admin = await f.signIn('admin@example.com', true);
  const body = (await f.app.inject({ url: '/admin/stats', headers: { cookie: admin.cookie } })).json();
  expect(body.growth.window).toBe('utc-days');
  const days: Row[] = body.growth.days;
  expect(days).toHaveLength(30);
  expect(days[29]).toEqual({ day: '2026-11-27', accounts: 2, devices: 2, guestDevices: 1 });
  expect(days[28]).toEqual({ day: '2026-11-26', accounts: 0, devices: 0, guestDevices: 0 });
  for (const n of [7, 30] as const) {
    const rows = days.slice(-n);
    const accounts = rows.reduce((s, r) => s + r.accounts, 0), devices = rows.reduce((s, r) => s + r.devices, 0);
    const key = n === 7 ? 'new7Days' : 'new30Days';
    console.info(`1631 ${n} days: accounts rolling ${body.accounts[key]} utc-days ${accounts}; devices rolling ${body.devices[key]} utc-days ${devices}`);
    // One account and one guest device sit in the partial day before the first UTC day.
    expect(body.accounts[key] - accounts).toBe(1);
    expect(body.devices[key] - devices).toBe(1);
  }
  expect(body.accounts).toMatchObject({ total: 6, unknownCreatedAt: 0 });
  await f.app.close();
});

it('1631 lists the linked device count per account without any device identifier', async () => {
  const f = await adminFixture(NOW);
  const owner = await f.signIn('owner@example.com');
  f.store.accounts.bindSessionCheck?.(f.auth.isSessionLive!.bind(f.auth));
  const proof = { accountId: owner.accountId, sessionHash: owner.sessionHash, now: () => NOW };
  let revision = 0;
  for (const name of ['one', 'two']) {
    const device = await f.store.createDevice(`secret-${name}`);
    revision = (await f.store.accounts.select(proof, device, { local: [], accountRevision: revision, deviceRevision: 0, choice: 'local' }, { maxDocs: 10, maxBytes: 1000 })).revision;
  }
  await f.store.createDevice('guest');
  const admin = await f.signIn('admin@example.com', true);
  const res = await f.app.inject({ url: '/admin/accounts', headers: { cookie: admin.cookie } });
  const counts = Object.fromEntries(res.json().accounts.map((a: { accountId: string; deviceCount: number }) => [a.accountId, a.deviceCount]));
  expect(counts).toEqual({ [owner.accountId]: 2, [admin.accountId]: 0 });
  expect(res.body).not.toMatch(/dev-|secret|example\.com|deviceId/);
  await f.app.close();
});
