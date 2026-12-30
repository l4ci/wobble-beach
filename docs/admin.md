# Admin metrics

[Documentation](README.md) · [Project start and commands](../README.md)

Confirmed admin accounts see an **Admin** entry in the settings. The view loads on open and on **Refresh**; no polling, no push.

## Access rules

For `GET /api/admin/stats` (including the optional `tracking` section of `AdminStats`), `GET /api/admin/accounts` and `GET /api/admin/connections`:

- Each request checks session, current server role and cloud readiness, and uses the shared auth request limit: no session 401, no admin role 403, limit 429, locked deletion journal 503.
- Responses carry `Cache-Control: no-store`.
- Sign-out, account switch and detected loss of rights clear shown data and discard late responses.

## Totals (`GET /api/admin/stats`)

Totals only: activated accounts, known unlinked guest devices, new accounts/devices in the last 7/30 days, and separate counts plus bytes for documents, deletion markers and account documents.

Guests are devices, not people; offline-only guests are missing. New devices include linked ones. Counts are current stock, so deletions can lower them. Migration 006 records the first activation of new accounts; unconfirmed sign-in links do not count. Historical accounts without a provable time show separately as unknown and are missing from the 7/30-day values. The memory adapter reports the database size as unavailable.

Open signalling rooms count this server instance, waiting rooms included, not running P2P matches. The last 30 UTC days show successful code/quick room creations; joins and failed requests do not count, reconnect re-creations count again. Migration 007 adds metric tables only. Events hold a random dedup ID, time and room type, no player or device ID. Signalling never waits for the metric store; a queue of at most 256 events is saved concurrently, and retries do not count twice.

Days before recording started stay unknown. Started days, overflow, store errors and unprovable restart gaps show as incomplete; their values are lower bounds. A clean earlier shutdown does not prove coverage until the next start: a whole process without a reachable database could have run in between. A later successful save does not remove such gaps. If metric access hangs, room actions stay available, the queue stays bounded and the admin view reports missing availability. The PostgreSQL database size includes these metric tables.

Targeted isolated check, in addition to the account integration tests (pick port and database names from your worker block):

```sh
docker run --rm -d --name wobble-admin-pg-w1 \
  -e POSTGRES_USER=wobble_test -e POSTGRES_PASSWORD=wobble_test \
  -e POSTGRES_DB=wobble_test_w1 -p 127.0.0.1:20002:5432 postgres:16-alpine
docker exec wobble-admin-pg-w1 pg_isready -U wobble_test -d wobble_test_w1
DATABASE_URL=postgres://wobble_test:wobble_test@127.0.0.1:20002/wobble_test_w1 \
  pnpm -F @wobble/server exec vitest run --config vitest.int.config.ts test/admin-store.int.test.ts test/room-metrics-store.int.test.ts
pnpm build:cloud
PORT=20000 pnpm exec playwright test tests/visual/admin.spec.ts --project=desktop --project=mobile
docker stop wobble-admin-pg-w1
```

Wait for readiness first. The test database is disposable; the tests empty their application tables. Never use a production `DATABASE_URL`.

## Admin view tabs

- **Home** (opens first): current visits and the link to **Statistics**.
- **Statistics**: live values with five game modes, a 7/30-day switch, the referrer list, and verified bot match win rates by personality and difficulty.
- **Accounts**: account and device totals, the list "Last online per account".
- **Connections**: the relay in use, this month's estimated relay data, the share of connections over the relay and the failed ones by reason ([below](#connections-and-relay-data)).
- **Feedback**: ratings, feedback and bug reports from players ([below](#feedback-and-bug-reports)).
- **System**: six storage values, open rooms of this instance, the daily code/quick table. Sizes use B, KiB, MiB or larger, with the exact byte count below.

Tabs are local view state. **Refresh** keeps tab and period; X and Escape leave the view. On each opening the account list loads only when **Accounts** is first selected, and the connections only when **Connections** is; after that **Refresh** also reloads the first account page and the connections. Missing visit data shows as **Unavailable** on Home; other data stays reachable in its tabs.

## Visits and events

The server counts visits and a few game events in its own PostgreSQL. No third parties, cookies or browser storage. The visit ID lives only in page memory and ends with the page load.

**Recorded:** visit ID (random UUID), start time and last activity (server clock), referrer host, landing path without query and fragment, and the events `match-start` (with mode `solo`, `2p`, `bots`, `tournament`, `online`), `match-end` and `registered` (first account activation). Duration is `last_seen_at - started_at`, a lower bound.

**Not recorded:** IP address (used only in memory for the rate limit), user agent, device or account ID, client timestamps, query parameters, game content.

**Wire:** `POST /api/visit`, response 204, body at most 1 KiB. Ten new visits and 60 messages per minute and IP. A visit is ignored after 24 h. The path does not depend on cloud readiness.

Without `first`, messages for a visit ID unknown to the running process are dropped before the queue, also after an API restart or eviction from the bounded live store: heartbeats and events of that page load are missing until a new start with `first`. An unknown ID takes no queue slot or live entry.

**Retention:** an hourly job writes totals for each completed UTC day to `visit_daily` (visits, visits per referrer host with the top 50 plus `other`, duration classes, matches per mode, `registered` visit events as `registrations`). Raw data (`visits`, `visit_events`) is deleted after 90 days, only for days with totals; the totals stay. All numbers are lower bounds: ad blockers and visitors without JavaScript are missing.

**Registrations:** the statistics count a registration on the server: an account whose first activation (`created_at`, set in the same transaction by every sign-in path, link or code) lies in the window or day. It is the same read as **New accounts** and `growth.accounts`, so the numbers agree; a deleted account leaves all of them, and an account of unknown creation date is in none. No client message is needed, so a blocker, a lost request or an API restart loses nothing (#2488). The client still passes `firstActivation: true` once as a `registered` visit event, without account ID, email or other account data. That event is visit context only (which visit signed up): it is stored and rolled up into `visit_daily`, but no statistic counts it.

## Visit statistics in the admin view

**Current visits** counts stored visits with last activity at most 60 seconds before the data time. One page load is one visit: several tabs or a reload can count one person twice. The client sends visible heartbeats every 30 seconds, game events with the next message; the server normally saves every five seconds, so match changes lag twice. Without new activity a visit drops out after the window, even with the tab open.

**Active matches** counts at most one match per active visit: the last stored game event by sequence number must be `match-start` with no later `match-end`. Registration events do not affect match state. A silent visit stops counting after 60 seconds, even mid-match. Total and split cover `solo`, `2p`, `bots`, `tournament` and `online`. Online counts participating visits, not unique P2P games; both sides can report one match. Tournament matches count per recorded game. These numbers are separate from open signalling rooms (waiting rooms included).

**Last 7 / 30 days** are rolling windows of exactly 7 or 30 times 24 hours up to the data time, both ends included. Visits count by start time, matches by event time and registrations by first activation, so an active visit outside the window can still add match events. Shown: visits, top 50 referrer hosts (ties alphabetical), direct visits separately, started matches per mode, registrations. The lists use raw data within the 90-day retention, not frozen daily totals, so roll-ups cause no double counting.

All visit numbers are lower bounds. Blocked, lost or dropped messages and unrecorded periods are missing. Registrations are no visit number: they are exact, from the accounts table. **Unavailable** means missing or unreadable visit data, never zero visits or matches. The memory adapter counts only since its process start.

## Daily series

`GET /api/admin/stats` also returns two series over the last 30 **UTC calendar days**, oldest first; the last day is still running. Both carry `window: 'utc-days'`; a day without data is a zero row. The admin view shows them as charts.

- `tracking.daily`: per day visits, direct visits, started matches per mode and registrations, from raw data (not from `visit_daily`, which lacks the running day) and in the same snapshot as the 7/30-day totals. Registrations per day are `growth.accounts` of the same day. `since` is the first day with recorded data (`null`: none); earlier rows are zero because nothing was recorded. If visit tracking is unavailable, the series is missing with the whole section.
- `growth`: per day new activated accounts (`accounts`), new devices (`devices`, linked ones included) and new unlinked guest devices (`guestDevices`). Accounts with unknown creation date are only in `accounts.unknownCreatedAt`. Counts are current stock; a device linked later is no longer a guest.

**Difference from the 7/30-day totals:** totals are rolling 24-hour multiples, series are calendar days. The sum of the last 7 (30) rows misses what lies between the window start and the next UTC midnight: up to 24 hours.

## Verified bot matches

**Statistics → Bot matches** uses verified finished matches of signed-in players: free bot matches, career opponents and weekly bot events. Guests and unsigned/offline matches are missing. Bot-vs-bot, local two-player, tournament and online matches do not count. Tickets need a settled, verified result; rejected, void, open and expired unverified tickets are excluded. Anonymised tickets and accounts pending deletion are excluded.

The table groups matches by the bot's personality and difficulty level. Each cell shows the finished match count and the **player's** win rate; the bot wins the rest. The player is side 0, the bot side 1, so the personality is `rules.personality[1]`; an absent personality means Classic. Results count on their server verification day, including accepted results uploaded later. Every cell or chart point with one match or more shows its percentage beside the match count. A rate from fewer than **10 matches** is marked as a **small sample**: the table cell has a yellow tint, the chart point a dashed ring, and the cell text, chart readout and screen-reader table add "small sample". A cell without a match shows **no data** and the chart leaves a gap.

The existing **7 / 30 days** switch selects UTC calendar days, including the running day. The chart has one line per personality: daily for 7 days, Monday-start UTC weeks for 30 days. The first and current weeks can be partial; the first bucket is labelled by its first day in the selected window. The difficulty filter affects the chart and its accessible values table; the summary table keeps all three levels. Pointer/tap readouts and the accessible table include sample counts, and name a rate from fewer than 10 matches as a small sample. Weekly and combined-level percentages use total wins divided by total matches, rather than averaging percentages. Refresh keeps the selected period and level; reopening Admin resets them.

**Wire:** the optional `bots` field of `GET /api/admin/stats` is `{ window: 'utc-days', minMatches: 10, days: [{ day, personality, level, matches, playerWins }] }`. It covers the same 30 UTC days as the daily series and contains only groups with matches. It adds no account, profile, device or match identifiers. The existing `growth` and `tracking.daily` contracts are unchanged. Missing, malformed or unreadable bot data shows **Unavailable**, while a valid empty period shows **No verified bot matches**. A failed bot read leaves the other statistics available. No new tracking or retention policy is introduced; these aggregates use the existing match ledger.

## Connections and relay data

`GET /api/admin/connections` (#3007) returns totals only: no name, account, address or room. The tab has three parts.

- **Relay:** the relay that gives new access, and whether access is available, starting or stopped. One sentence gives the reason when our own relay has taken over: the monthly limit is reached, Cloudflare gives no access, or its key is missing in the settings. The server asks Cloudflare again every 30 seconds after a fault, but never without a key. States and causes: [deploy.md](deploy.md#state-and-failures). **Single requests** counts how often our own relay served one request because Cloudflare had no access ready. The server keeps this number in memory, so it starts at zero with each start of the API; the time is shown below it.
- **This month:** the row of the current UTC month in `relay_month`, in decimal gigabytes, with the limit and the first day of the next count. It is our server's estimate and too high on purpose ([Free traffic](deploy.md#free-traffic)). The API writes it every minute, so it can lag by that much. The exact amount is only in the Cloudflare account; the budget alert there is the second line. Without a row and without Cloudflare, the tab says that nothing is counted.
- **Last 30 UTC days:** the share of connections over the relay with the counts behind it, and the failed connections by reason, from `connect_outcome_daily` ([Daily connection counts](deploy.md#daily-connection-counts-2581)). Both players of a match report, so one match usually counts twice. Below **100 connections** (`ADMIN_MIN_CONNECTIONS`) the tab says that the share is not reliable yet. With 100 connections, a share of 15 % is only sure to about 7 points either way. All counts are lower bounds.

**Wire:** `{ asOf, relay: { active, cloudflare, ownSingles, since }, month: { bytes, limit, resets } | null, outcomes: { days, opened, relayed, minOpened, failures: [{ reason, count }] } }`. `active` is `cloudflare`, `own` or `null`; `cloudflare` is `ok`, `starting`, `failing`, `no-key`, `used-up` or `null` (not set up). `active: 'own'` beside a `cloudflare` state means that our own relay has taken over. The page accepts a `reason` it does not know (up to 64 characters) and counts it under "Other reason". A store error returns 503 with `connections-unavailable`, never zeros.

## Last online per account

`GET /api/admin/accounts` is the explicit exception to the totals-only contract of `/api/admin/stats`: only confirmed admins may read the account UUID, `accounts.last_online_at` and the device count of other activated accounts. `deviceCount` is the number of linked devices, revoked ones excluded. The reply also returns the published leaderboard name, public ID and hidden state from `board_entries` (`name`, `public_id`, `hidden`). Names from unpublished profiles or saves are never read. Not returned: email addresses (masked ones too), device IDs, saves and the previous visit. Reserved, not yet activated accounts and accounts pending deletion are missing. Timestamp write rules are unchanged.

The list shows full account UUIDs and published player names. Visible names link to `#/p/<publicId>`, the same address as the leaderboard. Hidden names carry a **Hidden** mark with no link; their public profiles remain unavailable. Accounts without a published entry show no name or link. Newest recorded activity first, unknown times (`null`) last; ties sort by UUID ascending. Unknown means missing historical recording, not "never online". The localized time includes the time zone. The stored value can lag and does not prove presence.

**Wire:** response `{ asOf, accounts: [{ accountId, lastOnlineAt, deviceCount, name?, publicId?, hidden? }], nextCursor }`. The optional `name`, `publicId` and `hidden` fields are present together for a published entry, including a hidden one; all three are absent before publication. Older servers omit them and the client keeps the UUID/time display. Times are ISO UTC strings; `lastOnlineAt` and `nextCursor` may be `null`. A page holds at most 50 accounts. **Next 50 accounts** replaces the visible page; the client passes the cursor URL-encoded as `?cursor=…`. The cursor holds the last sort value and the UUID, not an offset, so paging works even after that account is deleted. An invalid cursor returns 400. The list is live, not a snapshot: accounts active while paging can move ahead of the cursor. **Refresh** reloads a list already used in this opening from the first page.

Each page follows the [access rules](#access-rules) (401/403/429/503, `no-store`). Store errors return 503 with `accounts-unavailable`, never an invented empty list. Account activity has its own data time and loading, empty and error states; **Refresh** retries an error. Sign-out, account switch and detected loss of rights clear both displays. The list is held in memory only.

## Feedback and bug reports

The **Feedback** tab (#3096) has three pages. Each loads when it is first opened, and **Refresh** loads the open page again.

- **Ratings** (`GET /api/admin/feedback/ratings`): the average, the number of each rating and the average per week. A week without ratings is a gap in the chart.
- **Feedback** and **Bugs** (`GET /api/admin/feedback/messages?kind=&cursor=`): 50 messages per page, newest first. A message sent with the account shows the leaderboard name, or the account UUID without one. All other messages have no sender, whether the player was signed in or not.
- A bug report shows the technical data the player saw before sending. If the server kept the replay, a button loads it (`GET /api/admin/feedback/replays/:id`) and plays it in the replay viewer. It enters no replay list and has no link. If the game rules changed since, the page says that this version cannot play it and names the version of the report.

Limits, retention and the switch are in [deploy.md](deploy.md). The [access rules](#access-rules) apply. Sign-out clears the texts; a replay that is already playing stays open until the viewer is closed, which then leads home.
