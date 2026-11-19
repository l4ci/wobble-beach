# #1051 Design note: server-checked match results and economy

Status: proposal for AC-1. The maintainer picks an option (AC-2); nothing is built before that. Base: `main` at `a2d87552`. Related: #1050 (plausibility bounds on uploaded saves), which this note assumes and does not repeat.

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

Maintainer choice 5 (2026-11-18) keeps AFK, departure and missing-receipt endings rewarded, with server checkpoints and deadlines. Two reviews of PR #1221 shaped the rule. The first build let presence decide (a resent old checkpoint counted). The second settled only from states both seats confirmed, but then the seat that falls behind controls what gets confirmed: it stops confirming and leaves. The maintainer decided on 2026-11-19 (decision comment on #1078): **the complete log wins.** Accepted risk: the staying seat can invent the silent seat's inputs after the last state both seats confirmed.

### 9.1 Facts

1. **Checkpoint.** A seat sends `{ tick, digest }`. `tick` counts frames: the state after `tick` frames, a multiple of 30 (`MATCH_CHECKPOINT_STRIDE`). The client's checkpoint keys are zero-based (its checkpoint after frame index 29, 59, …), so the client sends its key + 1. `digest` commits to the input log up to `tick` (9.3). The u32 state checksum stays a peer-to-peer desync hint and is no confirmation: about 2^32 offline tries forge it, and set scores, statistics and play time are outside it.
2. **Log.** A seat's verified log of the ticket (re-simulated by the server). It is *complete* when it ends at a game over. The server keeps its digest chain (9.3), its end state and the state after every tick that changed the score, so later decisions never run a log again.
3. **Mutual state.** The highest tick T where both seats committed the same digest: each by a checkpoint at T or by its log. The server records it on the ticket the moment the second commitment arrives and only ever raises it; later checkpoints cannot remove it. Every stored log reaches T and has that digest there (9.2), so any stored log gives the score at T.

### 9.2 What the server refuses

4. A checkpoint at a tick that is no multiple of 30, at or below the seat's previous one, past the seat's own log, or beyond what the time since issue allows.
5. A checkpoint whose digest contradicts a stored log at that tick (its own or the other seat's) or the mutual state. It does not enter the ring.
6. A log that contradicts the mutual state (another digest at T, or shorter than T) or the seat's own stored checkpoints (another digest at their tick, or shorter than one). It is refused (`rejected/contradicts`) without closing the ticket, so a seat cannot void a match with a false log. A refused log is not stored; the seat may submit again within its rate limits.

### 9.3 The digest chain (wire contract for slice 5)

`D0 = SHA-256("wobble-match-chain/1" ‖ 0x00 ‖ ticket id as UTF-8)`; `Dk = SHA-256(D(k−1) ‖ frames (k−1)·30 … k·30−1)`, where each frame pair is 16 bytes, the record of the log digest (`packages/server/src/match-digest.ts`): per side flags (u8: left 1, right 2, jump 4, jumpPressed 8), axis in 1/1024 (i16 LE), drag present (u8, 0 or 1), drag x in whole px (i32 LE, 0 without drag). The checkpoint at tick 30·k sends the first 16 bytes of `Dk` as 32 lowercase hex characters (128 bit). The chain binds the ticket, and it commits to every input before the tick, so it commits to every state that follows from them: score, set scores, statistics, play time. The client can compute it incrementally (one hash per stride) with WebCrypto.

### 9.4 Decisions

7. **Same log from both seats.** Complete: settled now, as before. Not complete: the client's AFK rule, read from the log in ticks, decides now; no side idle that long: case 10 at the deadline.
8. **One complete log, the other seat silent.** It settles from that log (`ending: 'one-receipt'`) when the objection time (`objectionMs`, 90 s after it arrived) ends without an objection, and a mutual state exists. The log agrees with it by rule 6. No mutual state: `void` (`unattested`), because then the log would invent the whole match for the other seat.
9. **Objection.** The silent seat submits its own log before the objection time ends:
   - the same log: case 7;
   - another complete log: `rejected/disagree`, as before;
   - another log at least as long as the complete one, but not complete: `rejected/disagree` (it played past the other's game over);
   - another shorter, incomplete log: both logs agree up to the mutual state (rule 6), and the incomplete log shows nothing after it that the other seat confirmed, so the complete log wins at once (`one-receipt`). No mutual state: `void` (`unattested`).
   A log after the objection time finds the ticket closed. Presence decides nothing: checkpoints neither object nor extend the objection time.
10. **No complete log.** At the deadline (last log or new checkpoint of either seat + 90 s, at most 10 min after the first log), the mutual state decides: won sets, then points of the running set (`ending: 'departure'`). No mutual state: `unattested`; no point played: `untouched`; level: `undecided` (all `void`).
11. **A log that contradicts the mutual state never settles** (rule 6 refuses it before it is stored).
12. **Order.** Version invalidation runs before any deadline decision, in every entry point (submit, join, checkpoint, status, sweep).

### 9.5 Rates

13. Checkpoints and status reads share a budget of 40 per minute per account, below one per stride (120 per minute). Slice 5 sends one checkpoint every 4th stride (120 ticks, 2 s): 30 per minute, 10 left for status reads. The mutual state is then at most about 2 s plus the network delay behind the play.
