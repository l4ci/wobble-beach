# Stats sync and claim gold

The guest merge keeps stats from diverging devices and pays the claim gold of
merged achievement tiers in one step. `reconcileClaimGold` in
`src/profile/claim-reconciliation.ts` runs right after the data merge and before
`SyncingRepository` (`src/storage/syncing-repository.ts`, `saveUnion`) stamps and
persists the result. Saving the claim and paying it are one write, so a crash cannot
separate them.

Accounts use the production server economy (epoch 1): the server ledger owns account
claim gold. While an account owns the device, the guest `SyncingRepository` is held
(`guestCloudHeld`) and writes nothing. The merge changes no account command and not
the sync wire format. Local play without cloud sync claims gold through
`claimAchievement`.

Every `ProfileStats` field has a policy in `src/profile/stats-merge-policies.ts`;
adding a field requires choosing one. Storage applies the policies with one merge
function (`mergeStats` in `src/storage/sync-core.ts`). Ordinary fields use
last-write-wins, including gold, lifetime gold, XP and quest data. Invite joins use a
bounded union. `firstWinGold` and `careerStep` use the maximum; neither pays gold in
a merge. Achievement claims use the per-id maximum, capped by the losing
document's own reached tier; inventory achievements keep the catalogue-tier cap
because the stats document does not hold inventory. Unknown winner fields survive.

`reconcileClaimGold(winner, merged)` pays only the claim tiers the merge added to the
winning document, through the existing award function. It is pure with respect to its
inputs. A re-delivery finds the claim already present and pays nothing. Pulls and
rejected pushes go through the same `saveUnion` write-ahead path.
