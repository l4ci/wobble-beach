# #1051 Design note: server-checked match results and economy

Status: decided 2026-11-15 (section 8) and built in #1078. Historic design note, written as a proposal for AC-1; current behaviour is in `docs/accounts.md`. Base: `main` at `a2d87552`. Related: #1050 (plausibility bounds on uploaded saves), which this note assumes and does not repeat.

## 1. Where we stand

- **Results are client-side.** A finished match is settled by `settleGame` (`src/profile/settle.ts`) with `awardFor` / `afkAward` (`src/profile/economy.ts`) and written into `ProfileStats`. The profile reaches the server only as a sync doc (`packages/server/src/routes/sync.ts`), which checks the codec shape (`validateCurrentDoc`). #1050 adds bounds. Nothing on the server knows that a match took place.
- **Online matches are already cross-checked between the two peers.** Lockstep with confirmed inputs, a `checksumMatch` checkpoint every 30 ticks (`CHECKSUM_EVERY`, `src/game/online-match.ts:35`), and the result settles only when the checkpoint after the deciding tick agrees on both sides. A desync records nothing. So a forged frame cannot change an **honest** peer's profile. It can still change the cheater's own profile, because that profile is just a file the cheater edits.
- **The server does not know who played whom.** Signaling takes no device token (`packages/server/src/routes/signal.ts:15`). A room has two anonymous seat tokens (`rooms.ts`). The server sees pairing, `peer-left` and reconnects, but no account.
- **The ingredients for verification exist.** `OnlineLog` v2 (`src/game/online-log.ts`) holds seed, rules, build id, both sides' confirmed frames and the final checksum. `replayMatch` (`src/sim/replay.ts`) rebuilds the match bit for bit. The client already re-simulates every replay before playback, and `pnpm test:engines` checks that Chromium, WebKit and Node reach the same checksums. Account replays already upload to the server (`routes/replays.ts`, up to 20 per account, 1 MB each).
- **Gold has more sources than matches.** Level-up gold and milestone items (`levelRewards`), the reward streak, quests, achievements, the tournament win and shop spending all move `gold`. A check on match results alone does not make the gold balance trustworthy.

## 2. What we want to protect

Ranked by how likely each one is once a shared feature exists:

| # | Threat | Example |
|---|--------|---------|
| T1 | Edit your own save | Set `gold` to 999 999 in devtools |
| T2 | Claim a match that never happened, or a different result | Post "won 15:0" with no opponent |
| T3 | Collusion between two accounts | Your own second account loses on purpose, or both clients agree on a fake result |
| T4 | Farm bot matches | A script plays the strongest bot perfectly, or replays the same seed |
| T5 | Automated input (aimbot, macro) | A modified client plays the online match |
| T6 | Double credit | The same result is reported twice |

No option below stops T5, and none stops collusion where two accounts **really play** a match that one side throws. That needs detection (rate limits, distinct-opponent rules, moderation), not verification.

## 3. Prerequisites shared by every option

All three options need the same groundwork. It is a good part of the cost in each case:

- **P1: a server-owned ledger.** The protected values (rating, leaderboard points, and for trading the gold balance) live in a server table and are never read back from the client save. As long as shared features read the sync doc, T1 stays open whatever we verify. The client save stays as it is for local play.
- **P2: server-issued match identity.** At pairing the server issues a match id and records which account holds which seat. This means signaling accepts an optional session (today it is anonymous) and the handshake carries the match id. Without P2 a player can claim a match against anyone, or play both seats from two tabs.
- **P3: dedupe by match id** (T6). The ledger accepts each match id once.
- **Personal data.** Match history per account is new personal data. Account deletion and the deletion journal (`docs/account-operations.md`) must cover the new tables.

## 4. The options

### (a) Signed match receipts

At settlement each peer sends the server a receipt: match id, its side, result (`sets`, `setScores`, `smashes`, rules) and the final checkpoint hash, on an authenticated request (device or account session; that is the "signature", no new key material). The server stores the result when both receipts agree. Departure endings take one receipt plus the server's own `peer-left` record, which it already has.

- **Protects:** T2 against a single cheater; T6 with P3. The server gets a match history that leaderboards can count.
- **Does not protect:** T3. The hash is checked against nothing but the other hash, so two modified clients that agree on a fake result get it stored. T4: bot matches have no second peer. T1 only through P1. The rewards are still computed by the client.
- **Cost:** medium. P1 to P3, a receipt endpoint and table, pending-receipt timeouts, a client outbox with retry, and rules for one-sided endings (departure, AFK, a lost connection at the end).
- **Risks:** an honest player whose peer never reports loses the result, so we need a grace window and a one-receipt rule that the cheater cannot use (the departure rule already ties this to server evidence). It adds little over today's peer checksum for honest players. Its main value is the server record.

### (b) Server recompute of rewards from receipts

The server runs the shared award rules (`awardFor`, `afkAward`, the streak, level rewards) on the agreed result and credits the ledger. The client shows the server's numbers.

- **Note:** (b) is a layer, not an alternative. It needs a trusted result as input, from (a) or (c). With (a) underneath it still trusts the two clients for the result.
- **Protects:** T1 for the protected currency, because the client can no longer write gold or XP that counts. Together with (a): T2, T6.
- **Does not protect:** T3, T4, T5, and nothing that (a) or (c) below it does not protect.
- **Cost:** high. Everything that moves gold must move to the server, or the ledger and the save drift apart: quests, achievements, the tournament win, the shop. The economy rules must move from `src/profile` into a package the server can import (`@wobble/shared` or a new one) without breaking the layer rules. Existing balances need a one-time migration: keep them (they are unverified) or start the ledger at zero. That is a **one-way door**. Offline and guest play then earn nothing that counts, which is a product decision.
- **Risks:** version skew between client and server award rules during a deploy; a second source of truth for gold that disagrees with what the player sees offline.

### (c) Server re-simulation of the confirmed input log

At settlement both peers (or one, with the other confirming the match id) upload the `OnlineLog`. The server runs `replayMatch` in Node, compares the result with `end.checksum` and **derives the result itself**: sets, set scores and smashes come from the simulation, not from the client.

- **Protects:** T2 completely, and the T3 form "both clients agree on a fake result": a stored result must come from some input sequence through the real physics. T6 with P3. T4 partly: the bot runs inside the sim on the seeded `Rng`, so bot matches can be verified too. A scripted perfect player still passes, and the seed is chosen by the client today. Every result also gets a replay for disputes and moderation.
- **Does not protect:** T5; T3 where a real match is thrown; T1 only through P1.
- **Cost:** medium to high.
  - CPU, measured on `main` (dev machine, Node 26, `replayMatch` over 36 000 ticks, three runs): **about 1 µs per tick**, 33–37 ms for 10 minutes of bot play and 13 ms with idle online inputs. A typical match costs well under 0.1 s of server time on the dev machine. Not measured on Eve.
  - Payload: ≤ 0.85 MB per 10-minute match, usually about half (`docs/replays.md`). The upload path and the 1 MB limit already exist.
  - Packaging: the server must import `src/sim` (and `src/config` for the rules). Today it imports only `@wobble/shared`. The sim needs to move into a workspace package, or the server bundles it.
  - Version pinning: a log replays only on the sim build that recorded it (`OnlineLog.build`). The server must keep the previous builds' sims for a while, or reject logs from older builds after a deploy.
  - P1 to P3 as for (a).
- **Risks:** a determinism break between Node and a browser engine would reject honest players. `test:engines` and `sim/math.ts` guard this today; with (c) it becomes a production dependency. CPU abuse through uploads needs a per-account rate limit and a tick cap (the triage notes `MAX_TICKS` at 1 000 000, about 1 s per log). AFK endings depend on wall-clock deadlines that the log does not prove; the server can check the state at the cutoff tick, not the timing.

## 5. Comparison

| | (a) Receipts | (b) Recompute (on top of a or c) | (c) Re-simulation |
|---|---|---|---|
| T1 own save | P1 only | yes, for the currency | P1 only |
| T2 fake match | single cheater | as below | yes |
| T3 fake agreed result | no | as below | yes |
| T3 thrown real match | no | no | no |
| T4 bot farming | no | as below | partly |
| T5 automation | no | no | no |
| Server CPU | none | negligible | ~1 µs/tick |
| Storage | small row per match | row per credit | log ≤ 1 MB per match, or drop it after checking |
| New moving parts | receipt endpoint, timeouts | economy on server, balance migration | sim package, build pinning |
| One-way door | no | yes (balance migration) | no |

## 6. Recommendation

**(c) on top of P1 to P3, with (b) only for the ranked values.** Build it when the first shared feature is scheduled.

1. Which shared feature comes first decides how much of (b) we need. Leaderboards and ranked play need trusted **results** and a server-side rating. They do not need a server-side gold balance. Trading needs a server-side gold balance, so it needs (b) in full, with every gold source and the shop on the server. I recommend we keep (b) to the rating and leave gold client-side until trading is real.
2. (c) costs not much more than (a) and closes T3's fake-result form, which is the cheat that matters on a leaderboard (alt accounts). The logs, the upload path and the Node determinism check exist already, and the measured CPU cost is small.
3. `.rota/MILESTONES.md` already describes the target as "a leaderboard that verifies results by replay instead of trust". (c) is that target.
4. (a) is a fallback if the sim package and build pinning look too expensive. Its receipt endpoint, ledger and match id are the same groundwork, so nothing built for (a) is wasted if (c) follows.

## 7. Questions for the maintainer (AC-2)

1. Option: (c) + P1–P3 + rating-only (b), as recommended; or (a) first; or (b) in full?
2. Which shared feature comes first: leaderboard, ranked, or trading?
3. Do bot matches count for anything shared? If yes, the seed must come from the server too.
4. Existing gold and XP when a ledger starts: keep the unverified values, or start the ledger at zero?

## 8. Decision (AC-2)

The maintainer answered the questions above on 2026-11-15 (decision comments on #1051, round 17):

1. Option: **(b) as a full server economy.** All gold sources and the shop move to the server. The trusted result under (b) is **(c)**, server re-simulation of the confirmed input log. This goes beyond the recommendation in section 6, which kept (b) to the rating.
2. First shared feature: the **leaderboard**.
3. Only online matches count on the leaderboard. Bot matches still pay gold, verified by re-simulation with a server-issued seed.
4. When the ledger starts, existing gold and XP are kept in full as the opening balance.

The build is #1078.

## 9. Slice 3: settling online endings (#1078)

Maintainer choice 5 (2026-11-18) keeps AFK, departure and missing-receipt endings rewarded, with server checkpoints and deadlines. Three reviews of PR #1221 each found a new way for one seat to take or erase a result, so the rule got a design step of its own (design note on #1078, approved on 2026-11-19 with all five recommended choices). Starting point: the complete log wins (maintainer, same day). This section is that design, edited to fit this file.

**Goal:** settle AFK, departure, lost-connection and missing-receipt endings of an online ticket so that no seat, acting alone, turns a loss into a win, except within the accepted risk of 2026-11-19 (the staying seat can invent the silent seat's inputs after the last mutual state) and the residual X (9.6). **Not here:** collusion between two accounts (slice 4; this slice only records data), automated input and lookahead (T5), client integration (slice 5), local and bot tickets (unchanged).

### 9.1 Facts

1. **Checkpoint.** A seat sends `{ tick, digest }`. `tick` counts frames: the state after `tick` frames, a multiple of 30 (`MATCH_CHECKPOINT_STRIDE`). The client's checkpoint keys are zero-based (its checkpoint after frame index 29, 59, …), so the client sends its key + 1. `digest` is the chain link at `tick` (9.3). The u32 state checksum stays a peer-to-peer desync hint and is no confirmation: about 2^32 offline tries forge it, and set scores, statistics and play time are outside it.
2. **Log.** A seat's verified log of the ticket (re-simulated by the server). It is *finished* when it ends at a game over. The server keeps its chain links, its checksum trail, its end state and the state after every tick that changed the score, so later decisions never run a log again.
3. **Lockstep, not rollback.** A frame sampled at tick t runs at t + delay on both sides (`src/net/lockstep.ts:16`), with a delay of 2 to 4 ticks (`src/net/handshake.ts:19,25`). A tick is confirmed only when both frames are there (`lockstep.ts:95`, `src/net/runner.ts:88-97`); prediction is display only. At confirmed tick N both clients hold the same input log for ticks 0 to N−1 (`framesThrough(N)`, `lockstep.ts:158`), so honest input chains never differ. The u32 state checksum can differ (a desync); the input chain cannot.
4. **Peer-to-peer, unsigned.** Inputs travel over a WebRTC data channel (`src/net/webrtc.ts`) as plain `{ t: 'input', tick, frame }`. The server relays signalling and TURN only and sees no input during play. So: when one seat stops sending frames, the lockstep stalls for both, and any log past that tick holds invented frames for the seat that stopped, whoever sends it. Nobody can fabricate anything at or below the mutual tick (128-bit chain, bound to the ticket). Above it a seat can fabricate both seats' inputs, withhold checkpoints, cut the link and keep talking to the server. A seat cannot make the other seat silent toward the server. **The server cannot tell who cut the link** (the client says the same: "P2P-only failure with both seats present identifies no leaver", `src/game/online-match.ts`). After the last mutual state, two seats that both stay in contact are symmetric.
5. **Tick rate.** Online play runs at 60 × `speedFactor(rules)` ticks per second (`src/net/handshake.ts:123`, `src/config/rules.ts:31`). Online tickets may carry turbo (1.25) and custom speed 0.75 to 1.5 (`storedRules`, `packages/server/src/match-submit.ts`), so up to 90 ticks per second.

### 9.2 Evidence

6. **Commitment.** A checkpoint `{tick, link}` or a log (all its links and the full log digest). A seat's own commitments must stay consistent. A commitment that contradicts the seat's own earlier commitment or the mutual state is refused, without closing the ticket and without storing it.
7. **Mutual.** The highest stride tick at which both seats committed the same link. Stored apart from the checkpoint ring; it only rises.
8. **Divergence.** The seats committed different links at the same stride tick, or sent two different finished logs (or a finished and an unfinished log that cannot be its prefix). It is **stored, not refused**: `diverged = {tick, at, firstSeat}`, the lowest such tick. The chain is cumulative, so the mutual tick stays below `diverged.tick` for good. A contradiction from a live seat is evidence.
9. **Presence.** `seen[seat]`: the server time of the seat's last request that the server accepts and handles under the ticket's row lock: a status read, any checkpoint the store judges (a repeat, a divergent one, or one it refuses such as `regress`, `conflict`, `past-end`, `ahead`), any log call the store judges (replays and store refusals such as `used`, `digest`, `contradicts`, `checksum` included). A request the route refuses before the store (an invalid body, the rate limit) is **not** contact; an honest client sends none (rule narrowed by the maintainer, 2026-11-19, "path a"). `seen` only rises: a request handled after a newer one never moves it back. Seat Q is **outlasted** when `seen[other] − seen[Q] ≥ SILENCE_MS`. This uses stored times only, so it does not depend on when the sweep runs. Silence hurts only the silent seat, so nobody gains by faking it. Presence is cheap to fake, so on its own it never wins.
10. **Receipt marker.** `received[seat]`: one marker `{id, at, length}` per request, written under the row lock when a log arrives, before it is digested and re-simulated. Only its own request clears it (stored or refused); it is never refreshed; at most 8 per seat. `pend(Q)`: Q has a marker younger than `PENDING_MAX_MS`. The stored log keeps its own marker's time.
11. **Tail.** `tail(F) = F.length − mutual.tick`: the part of a finished log that the other seat did not confirm.
12. **Stored per ticket** (migration 020): `checkpoints`, `ends`, `mutual`, `due_at`, `joined_at`, `seen`, `received`, `diverged`, `closing` (rule, tail, `seen`, outlasted seat, `diverged`) and `evidence_at` (the first evidence, written once). Slice 4 reads `closing` to count divergences and interrupted endings per account and per pair of accounts.

### 9.3 The digest chain (wire contract for slice 5)

`D0 = SHA-256("wobble-match-chain/1" ‖ 0x00 ‖ ticket id as UTF-8)`; `Dk = SHA-256(D(k−1) ‖ frames (k−1)·30 … k·30−1)`, where each frame pair is 16 bytes, the record of the log digest (`packages/server/src/match-digest.ts`): per side flags (u8: left 1, right 2, jump 4, jumpPressed 8), axis in 1/1024 (i16 LE), drag present (u8, 0 or 1), drag x in whole px (i32 LE, 0 without drag). The checkpoint at tick 30·k sends the first 16 bytes of `Dk` as 32 lowercase hex characters (128 bit). The chain binds the ticket, and it commits to every input before the tick, so it commits to every state that follows from them: score, set scores, statistics, play time. The client can compute it incrementally (one hash per stride) with WebCrypto.

### 9.4 Decision table

The rules are evaluated in order, under the row lock, at every entry (log receipt, verified log, checkpoint, status read, sweep), after the request's own marker, presence and commitment are written. The first match wins. `objEnd`: the finished log's marker time + `OBJECTION_MS`. `cap`: the ticket's first log, marker or divergence (`evidence_at`, stored once; nothing later moves or removes it) + `DECIDE_MAX_MS`.

| R | Logs | Mutual / divergence | Presence and timers | Outcome | Basis |
|---|---|---|---|---|---|
| 0 | any | any | open ticket of another version | void `version` | deploy |
| 1 | two equal, finished | – | at once | settled | normal |
| 2 | two equal, unfinished | – | the AFK rule fires (30 s at the ticket's tick rate, as the client counts it in time) | settled `afk` / void `simultaneous` | agreed idle |
| 3 | one finished F (other: none, a prefix, or divergent) | mutual exists, tail(F) ≤ `MAX_TAIL_TICKS` | now ≥ objEnd, not pend(other) | settled `one-receipt` | the other seat confirmed all but the last ≤ 4 s |
| 4 | one finished F | mutual exists, any tail, any divergence | other outlasted, now ≥ objEnd, not pend(other) | settled `one-receipt` | the complete log wins against a silent seat (accepted risk) |
| 5 | unfinished only; the staying seat has one | mutual exists | other outlasted, not pend(other) | settled `departure`, winner = the staying seat, facts = its log's end; void `untouched` when no point was played, except on a ranked ticket (#1332: the leaver loses at 0:0 too) | the leaver loses (the client's rule) |
| 6 | two different finished logs, or a divergence not settled above | – | now ≥ `diverged.at` + `OBJECTION_MS` | void `diverged` | someone lied; the server cannot tell who |
| 7 | any other state with a log or marker | – | now ≥ cap | void `unattested` (no mutual), `unconfirmed` (F with a long tail, the other seat live), else `interrupted` | no agreement |
| 8 | any | – | none of the above | stays open | – |

13. **R6 does not cut R3.** While one finished log with a short tail waits for its objection time, R6 does not fire: a divergence inside a short tail is settled by R3, and the winner keeps the result (threat F). Read from the design's "not settled above" and its check of F.
14. **R2 without an idle side** stays open: then R5 (one seat left) or R7 (`interrupted`) decides.
15. **One neutral reason.** A void ticket shows one reason, the same to both seats; `diverged`, `interrupted` and `unconfirmed` blame no seat (maintainer choice 5 of the design: "match could not be verified, no result", wording in slice 5).

### 9.5 Refusals that never close an online ticket

16. A checkpoint at a tick that is no multiple of 30, at or below the seat's previous one with another link, past the seat's own log, or beyond the wall-clock bound (9.7).
17. A checkpoint or log that contradicts the seat's own commitments or the mutual state (`checkpoint-conflict`, `rejected/contradicts`).
18. A log past the wall-clock bound (`too-fast`, finished or not), a log with a wrong end checksum (`checksum`) or trailing frames (`trailing-frames`). Each refusal counts as presence and clears the seat's marker; nothing is stored, and the seat may send again within its rate limits. A local ticket still closes as `rejected`.
19. **Expiry** (24 h) applies only while the ticket never held a log, marker or divergence. A ticket with checkpoints only (no divergence) holds no evidence, so it expires like an unsubmitted ticket. *Addition, orchestrator ruling, round 22, to confirm with the maintainer:* past its expiry, a status read of an open ticket that never held evidence answers `expired`, with no result and no award, the same word the upload refusal uses (`ticket-expired`); the row stays `open` and is derived on read, so a polling client gets an end. After that, both seats may submit and checkpoint until the ticket closes, so expiry never shortens a window.

### 9.6 Threats

| # | Attack | Gains | Answer |
|---|---|---|---|
| A | Lead, confirm, then go silent | win | R5: the silent seat loses. A leader that stays in contact: residual X (void) |
| B | Flood the ring to evict evidence | erase | `mutual` is stored apart |
| C | Forge the 32-bit checksum | win | 128-bit chain |
| D | A fabricated finished log while the opponent plays | win | the wall-clock bound on every log; the R3 tail bound; live divergence is evidence. Void at worst (X) |
| E | An honest shorter objection loses at once | — | no immediate loss; R3 and R4 need a short tail or a silent seat |
| F | A different log closes the ticket as `disagree` | erase | no `disagree` for online tickets; a finished log with a short tail wins over a divergent objection (R3, rule 13) |
| G | An objection lost in the verifier queue | win | the receipt marker holds R3 to R5 |
| H | Expiry cuts the objection time | win | expiry is ignored once evidence exists (rule 19) |
| I | No mutual state | — | void `unattested` |
| J | Two accounts fabricate together | win | slice 4; `closing` records the data |
| K | A seat's own bad log closes the ticket as `rejected` | erase | refused without closing (rule 18) |
| L | Honest turbo or fast custom checkpoints refused as `ahead` | — | the bound uses the ticket's tick rate |
| X | (residual) A seat that stays in contact diverges or cuts the link | void | accepted (choice 1); recorded for slice 4 |

**Residual X.** A seat that keeps talking to the server can cut the link, withhold checkpoints or diverge, and turn an unfinished match into a void (R6, R7). No rule avoids this without blame (rule 4). The alternative, the score at the last agreed state, lets a leading cheater win instead. Accepted until inputs are signed or relayed. **The tail:** a cheater already at match point can fabricate the last rally against a live opponent (bounded to `MAX_TAIL_TICKS`, about 4 s at speed 1). Without the bound, a losing seat that stays live voids every finished match with a junk log.

### 9.7 Timers and bounds

| Constant | Value | Reason |
|---|---|---|
| `TICK_HZ(rules)` | 60 × `speedFactor` | the true online rate (L) |
| `RATE_SLACK`, `ALLOWANCE_TICKS` | 1.05, 300 | every checkpoint and every log, finished or not: `length ≤ (now − joinedAt) × TICK_HZ / 1000 × RATE_SLACK + ALLOWANCE_TICKS`, with `now` the marker time |
| `MAX_TAIL_TICKS` | 240 | above the checkpoint interval (120) + one stride + delay + round trip; about 4 s at speed 1 |
| `SILENCE_MS` | 90 000 | above `RECONNECT_MS` 60 s (`src/config/net.ts`) and `PAUSE_ABANDON_MS` 60 s, plus 30 s to upload |
| `OBJECTION_MS` | 90 000 | from the finished log's marker; checkpoints do not extend it. A pending marker holds R3 and R4 until the objection resolves or `PENDING_MAX_MS` runs out |
| `PENDING_MAX_MS` | 30 000 | above the verifier's worst case (8 queued × 2 s deadline + run) |
| `DECIDE_MAX_MS` | 600 000 | bounds how long a live cheater can hold a ticket open; markers do not extend it |
| Expiry | 24 h | rule 19 |

### 9.8 State machine

```
open/playing --log or marker--> open/claimed (F: objEnd) | open/awaiting (no F)
open/* --divergence--> open/diverged (window)
open/* --R0..R7--> settled | void(reason)
```

20. **Under the row lock:** read the clock (a request that waited on a lock never acts on a time before one already answered, so `expired` stays final), void another version (R0), write the marker and `seen` (every authenticated request is contact from its arrival: replays and refusals too), apply the commitment, evaluate R1 to R8 once, write the patch and the new `due_at` = the earliest of objEnd, `diverged.at` + `OBJECTION_MS`, each marker + `PENDING_MAX_MS` and cap that is still ahead. Outlasting needs no timer: the staying seat's next request triggers it (slice 5 polls), and the sweep reads the stored times.
21. **Outside the lock:** digest, chain, re-simulation. The second locked step evaluates again from scratch; a ticket closed meanwhile answers with its verdict.
22. **Idempotence:** a log is known by its digest; a repeat answers with the stored verdict. A checkpoint repeat is presence only.
23. **Crashes:** a crash after the marker and before the store leaves a marker that ages out after `PENDING_MAX_MS`; the client retries. A crash in the sweep rolls back and `due_at` stays; the sweep skips locked rows.

### 9.9 Rates

24. Per account, checkpoints and status reads have separate budgets, so a checkpoint burst cannot starve presence: checkpoints 120 per minute and 7200 per hour, status reads 20 per minute and 1200 per hour. Each hourly limit is 60 times its minute limit, so it never binds before the minute limit (orchestrator ruling, round 22). Honest cadence: during play one checkpoint per 2 s of play (every 4th stride at speed 1, 120 ticks; at speed 1.5 every 6th stride, 180 ticks): 30 per minute, 1800 per hour, a quarter of each checkpoint limit. While the link is down, the match is paused, or the ticket is still open after the match, one status read every 15 s: 4 per minute, 240 per hour, a fifth of each status limit, and 6 reads within `SILENCE_MS`. So an honest client cannot be judged silent by these limits. At speed 1.5 the 180-tick interval plus one stride, the input delay and a round trip comes to about 230 ticks, just inside `MAX_TAIL_TICKS` (240). The submit budget is unchanged; each seat stores one log and holds one marker at a time. **Two matches at once** on one account (two tabs) checkpoint 60 per minute and 3600 per hour together: still half of each limit, so the limit leaves the same room as for one match at the old size (decided in #1245: allow it with room, rather than state one match per account). **The budget table** (`MATCH_BUDGET_BUCKETS`, 100 000) holds the keys of all routes: an active account holds up to eight (minute and hour for issue and join, submit, checkpoint and status), so it serves 12 500 accounts in one hour that use every route, 25 000 that only play. A full table refuses a new key and so an honest seat; the table is sized so that the refusal is not reached at the expected load.

### 9.10 For slice 4 and slice 5

25. **Slice 4:** two accounts that fabricate together (J) can settle any result; slice 4 counts `closing` per account and per pair of accounts (diverged, interrupted and unconfirmed endings, and one-receipt and departure wins) before rewards depend on them.
26. **Slice 5:** the client keeps its status poll under the rate limit and never relies on a refused request as presence. Also: the client keeps every frame of the match in memory (`lockstep.ts:64-65`, never pruned), so `framesThrough` can feed the chain at any tick, but it rebuilds the array from tick 0 on every call; the chain should be fed one stride at a time as the match runs (WebCrypto SHA-256 is async). Prove in `test:engines` that both seats get the same links, `-0` included. Checkpoints every 4th stride at the same ticks on both seats, a final one at the game over; status every 15 s while the link is down, paused or the ticket is open; the unfinished log when the reconnect window ends. Optional later: peer-countersigned links, which shorten withheld tails but do not remove X.
27. **Open before `MATCH_VERIFY` is switched on (#1231, closed 2026-11-20):** the shared-IP session budget of the account routes (`packages/server/src/routes/accounts.ts`) can be exhausted by unauthenticated requests, and then refuses an honest seat's authenticated status reads too. Shipped auth code outside this slice; filed as #1231, outside slice 5 and the cutover.
28. **Assumptions:** honest clients never diverge in inputs, so a divergence is a lie or a bug. The sub-stride tail (≤ 29 ticks) of a shorter log is not compared.
29. **Decided in #1245, left for later slices:** closed tickets are never pruned (slice 4 or slice 6 adds the retention, with the per-account counts of rule 25). The idle-side awards change shipped without an `ECONOMY_VERSION` bump; slice 4 settles it (bump, or show that the pinned version covers it) before any award is paid from the server. `decide` voids a ticket with `interrupted` (rule R7) if a finished log ever lacks its verified result, instead of throwing: no path reaches it, and a throw would make the sweep retry the ticket for ever. `settleDue` reads the clock after the locks like every other entry (rule 20).
