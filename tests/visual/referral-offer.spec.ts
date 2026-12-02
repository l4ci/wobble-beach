import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { expectBooted } from './wait-for-state';

// Ask first (#1806): an invite link's code is stored only after the guest accepts the invitation.
const CODE = 'ABCD2345';
const KEY = 'bv.referral.v1';

async function boot(page: Page, o: { signedIn?: boolean } = {}) {
  const reads: string[] = [], puts: unknown[] = [];
  await page.addInitScript(preset => {
    if (localStorage.getItem('bv.settings')) return;   // a reload keeps what the app wrote
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
  }, PRESETS.player);
  await page.route('**/api/**', route => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/api/account') return route.fulfill({ status: o.signedIn ? 200 : 401, json: o.signedIn ? { accountId: 'player', isAdmin: false, email: 'p@example.com', csrfToken: 'csrf' } : {} });
    if (pathname === '/api/devices') return route.fulfill({ status: 200, json: { deviceId: 'device-1', secret: 'device-secret' } });
    if (pathname === `/api/v4/referral/invitation/${CODE}`) { reads.push(pathname); return route.fulfill({ status: 200, json: { name: 'Sunny', gold: 200 } }); }
    if (pathname === '/api/v4/referral/pending' && route.request().method() === 'PUT') { puts.push(route.request().postDataJSON()); return route.fulfill({ status: 204 }); }
    return route.fulfill({ status: 503, json: {} });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/dist-cloud/index.html?ref=${CODE}`);
  await expectBooted(page);
  return { reads, puts };
}

const kept = (page: Page) => page.evaluate(key => localStorage.getItem(key), KEY);

test.describe('referral offer', () => {
  test.use({ locale: 'en-US' });

  test('yes stores the code and sends it @desktop', async ({ page }) => {
    const { puts } = await boot(page);
    const offer = page.locator('#referral-offer');
    await expect(offer).toBeVisible();
    await expect(page.locator('#referral-offer-body')).toHaveText('Accept the invitation from Sunny? You both get 200 gold if you accept.');
    await expect(page.locator('#referral-decline')).toBeFocused();
    expect(await kept(page)).toBeNull();
    await page.locator('#referral-accept').click();
    await expect(offer).not.toBeVisible();
    // The device key is there: the code goes straight to the server, which then owns it.
    await expect.poll(() => puts).toEqual([{ code: CODE }]);
    await expect.poll(() => kept(page)).toBeNull();
  });

  test('no stores nothing and sends nothing @desktop', async ({ page }) => {
    const { puts } = await boot(page);
    await expect(page.locator('#referral-offer')).toBeVisible();
    await page.locator('#referral-decline').click();
    await expect(page.locator('#referral-offer')).not.toBeVisible();
    await page.reload();
    await expectBooted(page);
    await expect(page.locator('#referral-offer')).not.toBeVisible();
    expect(await kept(page)).toBeNull();
    expect(puts).toEqual([]);
  });

  test('Escape declines @desktop', async ({ page }) => {
    const { puts } = await boot(page);
    await expect(page.locator('#referral-offer')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#referral-offer')).not.toBeVisible();
    expect(await kept(page)).toBeNull();
    expect(puts).toEqual([]);
  });

  test('ignoring it and reloading stores nothing @desktop', async ({ page }) => {
    const { reads, puts } = await boot(page);
    await expect(page.locator('#referral-offer')).toBeVisible();
    await page.reload();
    await expectBooted(page);
    // The reload's address has no `ref` any more: the question does not come back.
    await expect.poll(() => reads.length).toBe(1);
    await expect(page.locator('#referral-offer')).not.toBeVisible();
    expect(await kept(page)).toBeNull();
    expect(puts).toEqual([]);
  });

  test('a signed-in player is not asked and nothing is read or stored @desktop', async ({ page }) => {
    const { reads, puts } = await boot(page, { signedIn: true });
    await expect(page.locator('#m-profile1')).toHaveClass(/account-signed-in/);
    await expect(page.locator('#referral-offer')).not.toBeVisible();
    expect(reads).toEqual([]);
    expect(await kept(page)).toBeNull();
    expect(puts).toEqual([]);
  });
});
