import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { isVisitMessage, ROUTES } from '../../packages/shared/src/protocol';
import { expectBooted } from './wait-for-state';

// The standard pixel build (`dist`) has no VITE_API_ORIGIN, so the visit tracker is off there. The cloud build (`dist-cloud`,
// VITE_API_ORIGIN=/api) turns it on; this spec runs that build against a mocked API.
const VISIT_PATH = `/api${ROUTES.visit.path}`;

async function boot(page: Page, build: 'dist' | 'dist-cloud', visitReachable = true) {
  const bodies: string[] = [], other: string[] = [];
  await page.addInitScript(preset => {
    localStorage.clear(); for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
    // Record beacons instead of sending them: engines differ in whether page.route sees a beacon.
    (navigator as { sendBeacon: unknown }).sendBeacon = (_url: string, data: Blob) => { void data.text().then(t => { (window as unknown as { __beacons: string[] }).__beacons.push(t); }); return true; };
    (window as unknown as { __beacons: string[] }).__beacons = [];
  }, PRESETS.player);
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname === VISIT_PATH) { bodies.push(route.request().postData() ?? ''); return visitReachable ? route.fulfill({ status: 204 }) : route.abort(); }
    other.push(url.pathname);
    return route.fulfill({ status: url.pathname === '/api/account' ? 401 : 503, json: {} });
  });
  await page.goto(`/${build}/index.html`);
  await expectBooted(page);
  return { bodies, other, beacons: () => page.evaluate(() => (window as unknown as { __beacons: string[] }).__beacons) };
}
const storageState = (page: Page) => page.evaluate(async () => ({
  cookies: document.cookie.split(';').map(c => c.split('=')[0]!.trim()).filter(Boolean).sort(),
  // The cloud build's sync outbox (`bv.sync`, `bv.sync.token`) writes when it settles, independent of the tracker; both snapshots ignore it.
  keys: Object.keys(localStorage).filter(k => !k.startsWith('bv.sync')).sort(),
  session: Object.keys(sessionStorage).sort(),
  databases: ((await indexedDB.databases?.()) ?? []).map(d => d.name).sort(),
}));

test('tracker off in the pixel build: no /visit request at all @desktop', async ({ page }) => {
  const f = await boot(page, 'dist');
  await page.evaluate(() => dispatchEvent(new Event('pagehide')));
  expect(f.bodies).toEqual([]);
  expect(await f.beacons()).toEqual([]);
});

test('tracking on leaves cookies, localStorage, sessionStorage and IndexedDB as they are and sends only the visit id @desktop', async ({ page, context }) => {
  // Baseline: the same cloud build with the visit endpoint unreachable and no beacon sent.
  const base = await boot(page, 'dist-cloud', false);
  const before = await storageState(page);
  expect(base.bodies.length).toBeGreaterThan(0);   // it still tried; an unreachable endpoint changes no storage
  await page.close();

  const page2 = await context.newPage();
  const f = await boot(page2, 'dist-cloud');
  await expect.poll(() => f.bodies.length).toBeGreaterThan(0);
  await page2.evaluate(() => { dispatchEvent(new Event('pagehide')); });
  await expect.poll(async () => (await f.beacons()).length).toBeGreaterThan(0);
  const after = await storageState(page2);
  expect(after).toEqual(before);
  expect((await context.cookies()).map(c => c.name)).toEqual([]);

  const messages = [...f.bodies, ...await f.beacons()].map(b => JSON.parse(b) as unknown);
  for (const m of messages) {
    expect(isVisitMessage(m)).toBe(true);
    expect(Object.keys(m as object).every(k => k === 'visit' || k === 'first' || k === 'events')).toBe(true);
  }
  const ids = new Set(messages.map(m => (m as { visit: string }).visit));
  expect(ids.size).toBe(1);
  // The random visit id may hold a run of 10+ digits by chance; it is the one identifier allowed, so strip it before the timestamp check.
  const raw = [...f.bodies, ...await f.beacons()].join('').replaceAll([...ids][0] as string, '');
  expect(raw).not.toMatch(/\d{10,}/);   // no timestamp
  expect(raw).not.toMatch(/"(at|time|ts|timestamp|device|user|account|profile|session)"/i);
  expect(f.other.filter(p => p.includes('visit'))).toEqual([]);
});
