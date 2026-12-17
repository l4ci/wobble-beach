import { expect, test } from '@playwright/test';
import { openCase } from './open-case';

/**
 * #2227: a case without a `referral` option has an inert invite port that keeps the invite gate closed, so a signed-in profile
 * shows no Invite tab there. Only the invite cases, which pass a referral view, show it.
 */
const WITHOUT_INVITE = ['profile-board', 'profile-board-hidden', 'profile-friend-requests', 'profile-show-status', 'profile-rank', 'profile-rank-inactive', 'account-session', 'account-status'];

for (const id of WITHOUT_INVITE) {
  test(`2227 ${id}: no Invite tab without a referral service`, async ({ page }) => {
    await openCase(page, id, { frame: true });
    await expect(page.locator('#pf-tab-invite')).toHaveCount(0);
  });
}

test('2227 profile-invite: the Invite tab shows where the case sets a referral view', async ({ page }) => {
  await openCase(page, 'profile-invite', { frame: true });
  await expect(page.locator('#pf-tab-invite')).toHaveCount(1);
});
