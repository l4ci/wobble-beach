# Quests

[Documentation](README.md) · [Accounts and saves](accounts.md)

Each local profile receives three daily and five weekly quests from 20 daily/17 weekly candidates, including event quest W15 and the Bonus Run quests D19, D20, W16 and W17. No rerolls. Completed quests await Claim (#1408): only clicking pays gold, without XP, difficulty factors or streak multipliers. Unclaimed quests expire at their day/week reset. Purist mode hides quests but progress continues; claim outside that mode before reset to receive gold.

Daily slots A/B/C pay 5/10/15 gold, and finishing all three adds a bonus of 30 gold (#3256), claimed as a quest is, once per profile and day, also before the three rows are claimed. The bonus also expires at the day reset and is not part of the limits below; weekly R/S/T pay 100 each, U/V 150 each. Limits: 30 daily, 600 weekly, 810 over seven days. B draws ordinary/Custom quests at 80/20; R/S/T at 75/25. Assignment fixes targets/rewards. Midweek assignments receive full weekly targets/gold.

Old remaining-day scaling is gone. A save with that exact weekly shape (target ceil(t·r/7), gold floor(g·r/7), shared r) still loads: the reader clears only that weekly set (archived periods too), keeps its Monday key, and activation draws full targets/gold for that week. Keys never move backward. Current-week progress is lost; dailies, gold and other data survive. Replacement quests keep the discarded IDs, so an already-claimed weekly reward can be earned once more. A valid period envelope (kind, catalogue version, Monday key) with an empty list stays readable until activation fills it. Other invalid weekly sets reject the whole save, like other corrupt quests. Visit-day targets must fit the remaining week.

First activation permanently saves the profile's IANA timezone. Daily reset is midnight; weekly reset Monday 00:00 there, including after travel/device changes. DST uses calendar boundaries, not fixed 24-hour intervals. Clock rollback never reopens old quests of an account; a guest's boards follow the device clock, so a clock that was ahead and is right again draws today's (#3165). Skipped periods are not backfilled.

Each quest has mode conditions. Normally completed matches count. A given-up match counts only its points, sets, touches and smashes, never as a match played or won. Replays, bot spectating and other early ends do not count. Custom eligibility specifies at least 15 points/set. Standard Turbo remains allowed where eligible. Eligible online Custom matches count despite awarding no ordinary match gold/XP. Points span all sets; wins mean match wins. Equipment, colour, ball and rules freeze at match start. End-of-match progress caps at the target, without carrying excess into later periods.

Two against two (2v2) in Solo and Local counts like a match of one against one for the player of this device, on any of the four places (#3327). Points, sets and the win are those of the side; touches and smashes only those of the own wobble. Quests against a bot move only when nobody else plays along. 2v2 has fixed rules, so quests for Custom rules, the weekly event, Turbo or three sets cannot move. A match that the server cannot check counts for nothing. Online 2v2 does not count yet.

Matches crossing resets use their start-time quests; at most one old daily and one old weekly period may temporarily survive. Reload cannot resume unfinished matches. Removing required colours/cosmetics from the catalogue replaces only affected quests with the designated Turbo target, preserving identity, progress and credited gold. Reduced profile inventory alone never changes assigned quests.

The quests are two of the three tabs of Goals ("Today", "This week", "Achievements"), a card in the menu style. Goals opens on the first tab with gold to collect, otherwise on Today, and each tab shows how many of its entries have gold to collect. The mark on the Goals button of the home screen is described in [the menus](menus.md#quests). The corner Close and Escape restore focus to the menu/pause entry. Initial focus goes to profile selection for multiple profiles, otherwise the active tab. Short screens scroll content while title/Close remain fixed. The address is `#/quests`; address/view changes clear inherited title and return state. Keyboard behavior matches other cards. "Save again" uses the shared secondary button.

<a id="bonus-run-quests-3100"></a>
## Bonus Run quests (#3100)

| Type | Slot | Goal | Gold | Counts |
| --- | --- | --- | --- | --- |
| D19 | daily A | play 1 run | 5 | the first match of a run ended, won or lost |
| D20 | daily C | beat 2 rivals in one run | 15 | the second match of a run won |
| W16 | weekly R/S/T | play 4 or 5 runs | 100 | the first match of a run ended, won or lost |
| W17 | weekly U/V | beat 3 rivals in one run, in 2 runs | 150 | the third match of a run won |

A run counts at most once in each. A match given up does not count. A Second Chance comes only after the third win, so none of these matches is played twice. A list holds at most one of the four types.

A list with one of them has catalogue version 3; every other list keeps version 1 or 2. A client from before them reads the other lists as before and rejects the whole quest state that holds a version-3 list. Signed in, it shows "Loading quests …" until its reload, while the server goes on counting. A guest's save written by a newer tab shows "These quests cannot be loaded. Your save is preserved."

Lists assigned before the release stay until their day or week ends. The server goes live before the client. Rollback: stop the draw in `period` (`src/profile/quest-model.ts`) and keep the types, the codec and the counting, or guests with a stored version-3 list cannot load their quests.

<a id="event-quest-w15-1586"></a>
## Event quest W15 (#1586)

W15, "Play this week's event", is tier V: 150 gold for three matches (maintainer decision 2026-11-28). Weeks drawn during an event use catalogue version 2 and a separate draw seed. Only these can place W15 in either 150-gold slot U/V, at most once/week, without guarantee. Five slots/600-gold limit remain. The quest records the assigned event's UTC week/ID; localized menu text supplies its name. Daily periods stay version 1. Existing version 1 periods load/pay unchanged, without rerolling.

Any normally completed match of that exact event counts, against any bot level or online; winning is unnecessary. Local play uses the selected menu event; online uses the room playlist. Identical Custom rules, another event, two-player, tournament, bot-v-bot, replays, AFK, aborts and forfeits do not count. Event Custom rules still exclude standard quests D01/W05; other quests retain their own conditions.

Deadline is the earlier of event end (Monday 00:00 UTC) and profile-zone week end (Monday 00:00 there). East of UTC the week ends first; west, the event. Draws with fewer than 24 hours remaining use version 1 without W15 (`QUEST_EVENT_MIN_MS`); existing weeks never redraw. The row shows the deadline when the event ends first. After event end, unclaimed W15 stays "Ended", pays nothing, counts as neither open nor claimable, and never switches events.

With live economy, the server draws using its clock. Progress requires a ticket issued for the current event's exact rules (Turbo off, one set). `MatchTicketRequest.event` identifies it; server clock/schedule validation stores it on the ticket (migration 039), otherwise returning `400 event-unavailable`. Online tickets count for both seats. Tickets without an event, including all pre-#1586 tickets, cannot count. Requests prove admission to event rules, not which button was clicked. Claims after event end return `unknown-quest`, like expired periods; retries of booked requests still return their booking.

Older clients cannot read catalogue version 2. Locally, strict parsing rejects the quest state and shows "These quests cannot be loaded. Your save remains intact." Gold, stats and stored quest state remain unchanged; quests neither progress nor pay. With live economy, older clients cannot read server state and indefinitely show "Loading quests ..." without quests. Reloading fixes both. Measured using pre-#1586 `main` against saved version 2 state.

A tab that keeps running the schedule from before 2026-12-28 can draw a weekly board after that Monday whose W15 names the old schedule's mode for the week (#2441). The new build reads such a save: that weekly set is dropped like an old scaled week (its Monday key stays, the next activation redraws it with the scheduled mode), unless one of its quests is already claimed; then it reads as it is, and its W15 cannot progress. The daily quests, the zone and every other week are untouched.

Rollback: `questEventAt` in `src/profile/quest-catalogue.ts` controls new W15 draws on client/server. Returning `null` restores version 1 draws; stored W15 remains readable, progresses and pays until its deadline. Never redeploy pre-#1586 code while version 2 states exist: its server ignores event deadlines and its clients cannot load them. Additive migration 039 remains.

## Daily bonus (#3256)

The bonus is not a fourth quest: its id is that of the day's quests with slot `Z`, its receipt is the optional `daily.bonus` of the quest state, and `dailyBonus()` derives whether it is claimable. The claim uses the quest claim route and books one `quest` ledger entry under that receipt. A build without the bonus ignores the field and keeps it. The message about finished quests includes a ready bonus, and its button claims one reward after the other. The opening of the economy closes a bonus that the stored save shows as claimed.

## Storage and sync

Optional `ProfileStats.quests` shares `stats:<profileId>` with `gold`/`goldEarned`. Completed quests carry `quest:<Quest-ID>` receipts; completed progress and receipt belong together. Progress, receipt and gold save atomically. Redelivery/retried failed writes never pay twice.

Absent fields stay absent until activation; old saves are not proactively rewritten. Unknown schemas/corrupt quests survive reads, writes and sync unchanged. Strict parsing exposes no playable state, so runtime may generate neither quests nor gold from them. Corrupt payouts have no automatic repair.

Sync transfers saved quest state. Offline devices may diverge; conflicts use the existing whole-save choice, keeping gold/receipts together without adding progress or balances across saves. Selected credited quests never repay. This extra stats field never resets guest outbox, cursor or pending changes.

## Server quests

Signed-in profiles have server quest state using the same rules: server time, saved timezone/inventory, verified-match progress, and W01 visit days solely from server visit events. Completed quests await claim (#1408). `POST /account/quests/claim` pays once per receipt, only for current-period quests completed in server state. With the live economy (`ECONOMY_LIVE=1`, in production since 2026-11-26) the server state is authoritative and the client shows it. A parity test (`packages/server/test/quest-parity.test.ts`) runs identical visits/matches for one week, claiming each quest on completion, and requires identical quests, progress and receipts on client and server. Storage/lock order: [Accounts](accounts.md).
