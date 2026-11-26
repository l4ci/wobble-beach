# Stats sync and claim gold

Design for #1432: retain the existing guest merge and reconcile its claim gold in
`profile/`, immediately after the data merge and before the repository stamps and
persists the result. A separate asynchronous payment would leave a crash window
between saving the claim and paying it.

Accounts already use the production server economy (epoch 1): the server ledger
owns account claim gold. The guest `SyncingRepository` is held during account
ownership. This refactor does not change account commands or the sync wire format.
Local play without cloud sync continues to claim gold through `claimAchievement`.

Every `ProfileStats` field has a policy in `profile/stats-merge-policies.ts`.
Storage applies those policies with one merge function. Ordinary fields use
last-write-wins, including gold, lifetime gold, XP and quest data. Invite joins use
a bounded union. Achievement claims use per-id max, capped by the losing document's
own reached tier; inventory achievements keep the catalogue-tier cap because the
stats document does not contain inventory. Unknown winner fields survive.

`reconcileClaimGold(winner, merged)` pays only the newly merged claim tiers through
the existing award function. It is pure with respect to its inputs. Re-delivery
finds the claim already present and pays nothing. Pulls and rejected pushes use the
same reconciliation and write-ahead persistence boundary.
