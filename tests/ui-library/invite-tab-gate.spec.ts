import { expect, test } from '../support/test';
import { openCase } from './open-case';
import { openVerifiedFrame } from './verified-frame';

/**
 * #2227: a case without a `referral` option has an inert invite port that keeps the invite gate closed, so the Friends screen of a
 * signed-in player shows no invite there. Only the invite cases, which pass a referral view, show it.
 */
const WITHOUT_INVITE = ['friends-list', 'presence-groups', 'friends-empty', 'requests', 'loading', 'offline'];

for (const state of WITHOUT_INVITE) {
  test(`2227 friends ${state}: no invite without a referral service`, async ({ page }) => {
    await openVerifiedFrame(page, 'friends', state);
    await expect(page.locator('#m-friends')).toBeVisible();
    await expect(page.locator('#fr-invite')).toBeHidden();
  });
}

for (const id of ['profile-invite-signed-out', 'profile-invite-purist']) {
  test(`2227 ${id}: a referral view alone does not open the invite`, async ({ page }) => {
    await openCase(page, id, { frame: true });
    await expect(page.locator('#m-friends')).toBeVisible();
    await expect(page.locator('#fr-invite')).toBeHidden();
  });
}

test('2227 profile-invite: the invite shows where the case sets a referral view', async ({ page }) => {
  await openCase(page, 'profile-invite', { frame: true });
  await expect(page.locator('#fr-invite')).toBeVisible();
  await expect(page.locator('#fr-ref-invite-label')).toBeVisible();
});
