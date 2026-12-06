# Hardening notes from security audit run-1: triage

Source: section 6 of the audit report (state `597ac06c`, issue #713). No note is a vulnerability on its own. Decisions: **Fix** (own small issue), **Covered** (existing issue) or **Drop** (with reason).

## Audit snapshot (historical)

State at audit time (HEAD of `w1/713`); each Fix was proposed as its own issue. Current code and deploy configuration are the truth: these rows are not open vulnerabilities and set no limits.

Fix decisions:

| # | Note | Fix |
|---|------|-------------|
| 1 | No `frame-ancestors` / `X-Frame-Options` in edge Caddy and `deploy/Caddyfile`; `deploy/` had no CSP | Both headers in the header block (UI redress) |
| 2 | No CSP | Own issue; first check inline scripts and styles in `index.html`, start with `Content-Security-Policy-Report-Only` |
| 3 | `wbdebug=1&wbsignal=<url>` worked in release (`debug-session.ts:42-44`) | `signalUrl` and `stunOnlyIce` only with `import.meta.env.DEV` or `ws://localhost`/`127.0.0.1` |
| 4 | `esc()` did not encode `'` | Align with `markdown.ts escapeHtml` |
| 5 | `errorHandler` passed unknown errors through (`errors.ts:45`): Postgres code and message in 500 | Unknown errors to `{error:'internal'}` with status 500, detail to the log |
| 6 | `GET /replays/:shareId` and account replay `:id` passed any string (NUL too) to Postgres | Reject non-UUIDs before the query, removing the `22021` path of row 5. With 5 |
| 7 | `routePath`: `encodeURIComponent` let `.` and `..` through | Reject dot segments (`packages/shared/src/protocol/routes.ts`); defense in depth (server assigns UUIDs) |
| 8 | `MAX_TICKS` 1 000 000 at about 36 000 per match | Lower to the real maximum; a 512-KiB replay made the viewer run 1 M ticks (client DoS via shared link) |
| 9 | Quick match and rematch: guest did not check rules (`QUICK_RULES`, previous rules) | `reject 'invalid'` on mismatch, else strangers land in Turbo/Best-of-5. Product hardening (symmetric rules) |
| 10 | Cookie without `__Host-`, `cookieSecret` took the first `wobble_session` value | Accept the last or exactly one value, reject several. Rename to `__Host-` only when `Path=/api` moves to `/` |
| 11 | Login mail budget only a one-minute window (about 4320 mails/day per address), no global limit | Hourly/daily cap per address and global (Resend reputation, quota) |
| 12 | `/preview` without own limit, second oracle for room codes | Own `rateLimit` (e.g. 10/min/IP, IP key only). With 13 |
| 13 | `/signal` join budget per connection (about 200 tries/min/IP) | Also charge joins to the IP key; maybe 5-letter codes (4 of 32 letters: about 1.05 M codes) |
| 14 | `TURN_SECRET` on the coturn command line, visible in the host process list | Config file or secret mount |
| 15 | Images not pinned by digest, `pnpm` without hash | Pin digests; choose Renovate or manual upkeep |
| 16 | `.dockerignore` listed only `deploy/.env` | `**/.env*` |
| 17 | `compose`: no `cap_drop: ALL`, `read_only`, `no-new-privileges` | Standard hardening; test write paths (upload volumes, tmp) |
| 18 | `AuthBudgets.take` scanned the whole map per call | Expiry queue, together with #703 (table fill) |

Covered by existing issues:

| Note | Issue |
|------|-------|
| `normStats` did not normalize all counters, `stats.ts` put them raw into `innerHTML`; profile ID charset (`doc-keys.ts`); missing CSP as amplifier | #709 (CSP: row 2) |
| IPv6 `/64`; `trustProxy` was a boolean; `trustProxy: true` took the leftmost `X-Forwarded-For` value | #700 |
| Web Caddy overwrote `X-Forwarded-For` on the crawler path; all previews shared one bucket | #700 |
| 426 check and `/connect-failures` CORS compared the raw path | #705 |
| Reconnect: a stranger took the free seat; when the host left a code room, a third player became host | #710 |
| Zero-cost pause: guest set `point=true` via `pause-intent`/`pause-sync`/`pause-state-ack` | #706 |
| coturn: 41 relay ports, quota 80, anonymous credentials; deny list without `192.0.0.0/24`, `198.18.0.0/15`, `240.0.0.0/4` | #708 (add to the deny list there) |
| Lockstep frames without match ID; seed as the only match ID | #712 |
| Visual test server: `listen` without host, dotfiles reachable | #701 |
| `room_metric_events`, quotas, idle sockets | #707, #711 |

## Dropped

| Note | Reason |
|------|--------|
| A new login link does not revoke older ones; logout ends only the current session | All links go to the same mailbox and expire after `AUTH_LOGIN_TTL_MS`. Not promised. Relevant only if "sign out everywhere" is wanted (product question) |
| Shared replays have no owner field; account deletion cannot revoke them | Intended per `docs/accounts.md` (30-day TTL); changes only with the contract |
| A room link joins on first load without confirmation | Intended per `docs/navigation.md`. Product decision |
| No `iceTransportPolicy: 'relay'` | The direct path is documented intent; an opt-in costs TURN load. Only on user request |
| `/preview` reveals host names | The code is a bearer capability and reveals the name anyway. Only the limit matters (row 12) |
| Serve the card only for the exact crawler path | User agents can be faked; impractical |
| Host name in preview text (≤ 18 characters) | Escaped, no markup. Spoofing at this length is acceptable |
| `signal` payloads keep extra keys | The receiving parser already ignores them. No exploit path |
| `rooms.card()` calls `sweep()` per request | Negligible, bounded by rate limit and room count |
| `deviceBySecretHash` lookup also for 429 requests | Cheap, bounded by the limit. Reassess after #700 |
| Deletion journal reads and parses everything per deletion; `reconcile` purges all old intents | Linear in lifetime deletions, small today. Reassess on growth |
| Journal integrity depends on the operator | Documented operationally; a rule in `CLAUDE.md` |
| Pg and memory logout reach the same state differently | Not a bug. A cascade test (migration 004) would be nice, not a security item. See below |
| `normalizedEmail` allows `%` and `!` | Mail goes only to the domain's MTA; no injection, depends on its relay policy. Low |
| Lenient `normalizeCollection` on restore | Stored rows only come from validated writes |
| `/signal` accepts any origin | No ambient credential, no cross-site hijack. An allowlist needs dev exceptions; small benefit |
| Room codes: host name visible after joining | See row 13 |
| `ReplayService.share` hard-codes `https://wobble-beach.gg` | Single deployment. Not a security topic |
| Device hijack on account deletion (`memory-store.ts` 54-56) | Caused by #702; fixed with it |
| Self-farming of own AFK/forfeit wins | Intended (same principal); `claimSettlement`/`afkReceipts` prevent double credit |
| Legacy `pause`/`resume` variants in the guard | Small. Remove when `protocol.ts` is next touched; no issue |
| Visual test server: dual stack | Belongs to #701 |

## Open question

Note "Pg and memory logout": an integration test for the migration 004 cascade is cheap. It has no security weight and gets no issue until someone touches the migration.
