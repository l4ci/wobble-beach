# Online

[Documentation](README.md) · [Setup and commands](../README.md)

## Online gameplay

Online matches buffer local input for 2-4 ticks (about 33-67 ms at normal speed). The host chooses the number in the handshake from five pings: half the round trip plus 8 ms to spare, and up to 16 ms when the round trip varies ([measurements](online-latency.md#one-more-tick-for-a-varying-link-2930)). Missing opponent input triggers joint ball/player prediction for at most eight ticks (133 ms), then waiting. Late input can visibly correct positions and ball contacts. Points, effects and results use confirmed input only; final results also await checksum agreement.

Small corrections blend over three ticks, comparing previously displayed positions with recalculated positions before the last tick. Unchanged objects gain no offset from landings, bounces, wall contacts or post-point rolling. Large jumps display immediately. Smoothing affects neither simulation nor checksums.

With `?wbdebug=1`, `__wbDebug.online.netStats()` reports RTT, jitter, confirmed/displayed progress, waits, corrections and local frame gaps. Large frame gaps prove local stalls; missing opponent input alone does not prove network failure. Diagnostics never change the negotiated buffer mid-match. [#1880 measurements](online-latency.md) define corrections/waits and reproduce high or rising RTT.

## Both players in step (#2925)

The guest begins a match when the host's `start` message arrives. A host that begins at once leads for the whole match, and only the host has to guess the other player's moves and correct its picture. `src/net/clock-align.ts` keeps both sides at the same tick:

- The host builds the match when it sends `start`, but its first tick waits half the round trip of the handshake.
- In the match each side compares its own tick with the tick numbers of the inputs that arrive, less half the latest measured round trip. Of the inputs it takes the smallest value of the last half second, so one late message is no lead. A pause or a new link clears both, and a ping sent before it no longer counts.
- The side that leads by more than 0.75 ticks runs its tick clock 2 % slower until the lead is 0.25 ticks or less. The other side never runs faster. No tick is skipped or run twice; the picture blends between ticks as always.
- After a dropout (#2968) one side can lead by eight or nine ticks: it heard the other one until its own inputs were missed, and ran on to its prediction limit. When no input came for 500 ms, or the match got a new link after a lost one, the leading side runs 10 % slower while it leads by more than 2 ticks, until the lead is 1 tick, and for 3 seconds at most. Then the 2 % apply again. While the match is held (a pause, or a new link that the other side has not answered yet) the rest of the 3 seconds waits, so a pause during a dropout does not lose it. An ordinary pause and the start of a match do not count as a dropout. In the model both sides are in step at most 2 seconds after play runs again, and at most 4.5 seconds after the connection is back, because the browser can wait up to 3 seconds before it resends; with 2 % alone it took about 6 seconds after play ran again.
- It works only while the input delay covers the way of an input (half the round trip) with 4 ms to spare: up to 125 ms round trip at normal speed and 4 ticks of delay, 98 ms at Turbo. On a longer way both sides have to guess, and sharing the lead would only give the guest the host's jumps. A link that is too long at the start of a match runs as it did before. If the way gets longer during a match, both sides stay at the same tick, so the guest takes over a part of the host's corrections and jumps.
- No message between the players is new, and the simulation is unchanged. `CLOCK_ALIGN=off` turns it off ([deploy.md](deploy.md#players-in-step-2925)).

Measurement: `WB_EXPERIENCE=1 pnpm exec vitest run tests/unit/net/clock-align.test.ts --disable-console-intercept`. The real game: `tests/engines/online-in-step.spec.ts`.

Dropouts: `WB_EXPERIENCE=1 pnpm exec vitest run tests/unit/net/dropout.test.ts --disable-console-intercept` plays two real matches on a simulated clock, over a link that resends as the browser does.

## Weekly event

Mode selection shows the event name, fixed rules and remaining time. Events change worldwide Monday 00:00 UTC. Expanding the card shows the local changeover time, all three bot levels, separate online matchmaking and code rooms. Saved Custom settings and ordinary bot difficulty persist. Normal bot/online rewards apply, without an event bonus.

The versioned `@wobble/shared` catalogue, week calculation and test vectors define six presets: Jupiter (gravity 1.4), Moon (0.7), small ball (0.7), large Moon ball (gravity 0.7, size 1.6), small ball at speed 0.75 and Jupiter at speed 0.75. Each plays one set to 15, win by two, maximum three contacts. Deterministic shuffling uses each preset once per six-week block without adjacent repeats across blocks. Published catalogue versions are immutable: version 1 had Moon and the large Moon ball at gravity 0.55; version 2 (#2492) plays them at 0.7 and keeps the schedule. A week has exactly one version (`isEventPlaylist` checks the identity against its week): every week before Monday 2026-12-28 00:00 UTC (`EVENT_SWITCH_MS`) is version 2; from that Monday on, version 3 draws from fourteen presets, the six above plus Heat-up, Blitz, Giants, Ants, Trampoline, Moon wall (gravity 0.7, net 1.3), Smash court and Rubber ball (#2441), in shuffled blocks of fourteen weeks that show each mode once; the switch week shows one of the new modes. Version 2 weeks stay byte for byte, so stored identities and quest boards of past weeks stay valid. A client and a server of different versions cannot read each other's event identity. Online, `event-info` fails to parse and event play is unavailable. A signed-in released tab still shows its own local event; its bot ticket request after the switch carries the identity of the old schedule (version 2 for a version 3 week), which the new server refuses as an invalid ticket (`isMatchTicketRequest` checks `isEventPlaylist`), so that player gets the start-refusal notice. A new client against an old server loses online event play the same way. Quick match and ranked queues are keyed by build and the handshake refuses mixed builds, so two builds never play one match. The ticket route still stores the old Moon gravity 0.55 from a released client (it simulated that value); saved Custom settings and stored Moon quests with 0.55 read as 0.7. Rules also support net height, bounce, Wobble size, Golden Point, time limit, catch-up help, rally speed and jump strength; version 1 presets use none.

After match end, disconnected event-room seats remain reserved for 60 seconds for reconnection/result agreement, except when a player leaves on purpose; other players receive "Room full".

Event matchmaking never silently switches to standard quick match: an empty queue offers bots or an explicit switch. Before offering online play, `event-info` confirms server support and the current event. Old/unreachable servers show an error; bots remain available. Code rooms receive server rules. Both peers validate week, catalogue version, event ID and every rule during handshake; an event must never silently become an ordinary match.

Running matches retain rules across changeover, including reconnection. Already-connected pairs have at most 45 seconds for their first start. The host checks before sending start; admitted guests follow that decision even if delivery exceeds the window. Old search slots expire; newcomers cannot join expired event rooms. Subsequent matches show new rules and require fresh consent. For connected pairs, the host updates the room via `playlist` before both consent.

Quests retain their profile timezone. `eventRulePredicates` supplies deviations in speed, gravity, ball size, net height, bounce, Wobble size, Golden Point, time limit, catch-up help, rally speed and jump strength. Quest rules freeze on assignment and remain achievable in ordinary Custom mode after changeover. Quest-candidate integration is separate (#1038).

## Online playtest (#2982)

A playtest between two players carries `moves: 1` in the rules both sides agree on. Everything else about the match is an unrated match with the standard rules.

- Queue: the `quick` message carries `playtest: true`. The server pairs such players only with each other, under the same limits as any other search. `GET /playtest` answers `online: true`; the game offers the online playtest only then, so it never sends the field to an older server. The `create` message of a room with a code carries the same field. With `PLAYTEST=off` (docs/deploy.md) the answer has no `online`, and the server refuses both with `bad-request`. Nobody can watch a room with this field.
- Room for friends: the host's rules carry the moves. A guest who joins by code sees the "Playtest" label in the rules.
- Frames: crouch and dive travel as two flags of an input frame. A side whose match has no moves drops a frame that carries one, like any malformed message.
- Loading: the moves load before the link is made, or, for a guest who joins by code, before the guest sends its `welcome`, because the host can start right after that. The guest has 10 seconds; then it refuses the match with `reject`, so the host does not wait. A page that returns to a closed match loads them first. When they do not load, the attempt fails and no match starts.
- Nobody watches: the room has no public kind, a room for friends says `none`, and no stream is made. The game keeps no replay of it.
- It pays the gold and XP of an unrated match. Rating, records, quests, achievements, streaks, statistics and the score between friends leave it out. A ranked ticket always has the standard rules.

## Shared scenery

Peers see identical gimmick types at identical ticks under the same sky. The host sends the opening `daytime` and active `seasons`, theme weeks included, in `hello`. Both peers use the match seed to pick the same arena and shuffle the remaining times of day. The arena lasts the whole match. Each new set gets a different light unless Custom fixes it. The guest returns to local time afterward. Invalid/missing fields reject `hello` as `invalid`. No protocol-version change is needed: handshake already rejects mixed builds.

`src/fx/scenery-plan.ts` derives type, tick, direction and spawn parameters solely from seed/tick. `sceneryFrom` derives the scenery seed from the match seed; handshake needs no extra randomness. Each device computes the plan; prediction, rollback and reconnection never duplicate spawns. Local filters apply only at spawn: disabling sea effects removes water gimmicks, reduced motion replaces fireworks/fireflies with the simple motif, disabling gimmicks removes everything. A second gimmick of the same type never appears.

The background actors of an arena (train, rover, stadium wave, toucan, monkey, cable car, skier, hay bale chase, paper lanterns; `src/config/arena-actors.ts`) take their turns from the same plan. `actorTurn` in `src/fx/arena-actors.ts` reads only an entry's seed and the arena, so both peers agree. The plan itself is unchanged. An actor is absent between its turns, and with gimmicks off or reduced motion it never appears.

Reactions (taps, hits, bursting, fright), splashes, collapsing castles, particles, clouds and confetti remain local. Trajectories may differ by a few pixels; only type/spawn tick synchronize. Local, bot and tournament matches retain local clocks/randomness.

`OnlineLog` version 2 records host `daytime`/`seasons`; version 1 remains readable. Replay documents carry them as `scenery`, though playback currently shows no gimmicks. `tests/engines/scenery.spec.ts` compares checksums of the first 200 plan entries across Chromium, WebKit and Node.

## Online pauses

Code rooms and quick match grant each player 30 pause seconds across all sets. Menu pauses and lost focus count equally. After the first point, an active opponent may end an exhausted allowance as the pausing player's loss. After 60 seconds of continuous confirmed pause, termination is automatic; simultaneous expiry is unscored.

After the last pause ends, both players see 3, 2, 1 for two seconds (`RESUME_COUNTDOWN_MS`) and the match goes on in the same moment. This needs no message of its own: each side starts the countdown when the shared pause state (`pause-state` and its answer) says that nobody pauses, and the host adds half of that round trip. No tick runs and no input is sent meanwhile, so results, checksums and replays do not know about it. The countdown is pause time of the player who resumed: it uses up that player's 30 seconds, and with less than two seconds left the match goes on at once. A new pause ends it, and only the time it ran counts. There is none in the countdown of the match start, and none after a reconnection.

Before any confirmed point, waiting ends unscored after 15 seconds. Disconnection consumes no pause allowance. Reconnection allows 60 seconds, except unranked confirmed 0:0 ends after 15. Ranked 0:0 retains 60 seconds because departure can count (below). Expiry follows departure scoring. Scored pause termination changes games/wins/losses only, without XP, gold or achievements. Timely return resumes play. Rematches require a connection; otherwise the result screen offers a new room.

## Leaving and disconnection

Leaving after one confirmed point is a loss. Ranked 0:0 also counts once the server can judge departure: menu departure/received `leave` requires both peers' first 30 confirmed ticks; silent departure (closed tab/lost connection) requires 120, when the server holds the departing player's checkpoint (`DEPARTURE_VERIFIED`, `src/config/net.ts`). Earlier 0:0 departures, and every unranked 0:0 departure, count for neither player.

This covers Leave, closing/reloading tabs and proven signalling departures without timely reconnection. The remaining player wins at the confirmed score even when behind. The result screen reports departure and score ("Opponent left: win awarded").

Winners receive ordinary online XP for actual points/smashes, game/win bonuses, and gold for actual points, won sets and match victory. No points/sets are invented. Winning continues the reward streak; leavers are paid what they played by the give-up rule (points, won sets and smashes; no game XP, win bonus or match gold; nothing before the first point) and lose their streak. Receipt and credit save together, preventing duplicate payouts even after reload.

After the first confirmed point, storage provisionally resets the streak so closing a tab cannot preserve it. The live page retains the previous value: timely reconnection resumes, scored settlement uses it, unscored settlement restores it. Ranked 0:0 has no provisional reset: closing the tab preserves the streak despite a server-scored loss. Checksum desync remains unscored and restores it. Persistence requires working device storage.

Results stay local to profiles; signalling stores none. Departure scoring requires `leave` or signalling `peer-left`. After reconnection expires, only a still-registered player with that proof wins; failure to restore one's own signalling seat counts locally as a loss. P2P failure with both signalling seats occupied is unscored on both devices: no games, wins, losses, rewards or streak change; provisional resets are restored. Local results are not server-certified. Ranked results are: the server verifies them and rates them for the leaderboard ([Accounts](accounts.md#leaderboard-1333)).

### When the network path goes (#2931)

The match keeps its link until another one works. A second connection is prepared, beside the old one, when

- play has stood still for 800 ms because inputs of the other side are missing, about 1 second after the last one (`EARLY_WAIT_MS`, [below](#an-early-second-connection-2970));
- ICE says `disconnected` for 1 second (`ICE_WEAK_MS`). Chromium says so about 5.5 seconds after the path died on one side and 7.5 seconds on the other;
- the other player asks for it (`ready` on the signalling socket), so the first side that notices starts it on both, as long as both signalling sockets work;
- the signalling socket dies during play and nothing arrives from the other player for 1 second, as when a phone leaves its Wi-Fi.

The match changes over when the new connection is open and has carried a message: each side sends a `netPing` with `n: 0`, which asks for no answer, as soon as its end is open. Both sides then `sync`. If the old path comes back first, a side that had seen the loss ends its attempt and stays on the old link. Once its end of the new connection is open it no longer ends the attempt, because the other side may have changed over already. A side that was only asked listens on until its attempt runs out (15 seconds at most), and the match changes over if a new connection opens in that time. After 4 seconds of `disconnected` a side gives the old link up: it closes it, the 60 seconds start, and the same attempt goes on. The other side cannot go back to a closed link, so both meet on the new one, also when the old path returns just then. A path that is away for less than 1 second starts no connection.

A player who joins with the token of its own seat gets that seat at once, also while the server still holds the dead socket (up to 20 seconds, two pings). This holds only for a room with both players. If a socket looks open but the server does not answer within 3 seconds, the client opens another one beside it, one at a time, and changes over when that one opens.

Measured in Chromium with a cut UDP path, `tests/engines/network-gap.spec.ts`, standstill before and after the change:

| Case | Before | After |
| --- | ---: | ---: |
| Path away for 1 / 2 / 3 s | 1.1 / 2.8 / 5.7 s | 1.1 / 2.8 / 5.7 s |
| Path gone, both signalling sockets alive | 10.5 s | 7.3 s |
| One player left the network, the server still holds the old socket | 17.8 to 18.0 s | 1.7 s |

A real change of networks can only be measured on a phone. The first row is from before #2970.

### An early second connection (#2970)

When data is lost, the browser sends it again after a wait that doubles up to 3 seconds. The path can be back for that long before the match goes on. A message on the same channel, or a second channel on the same connection, waits too. A new connection does not, so one is prepared before ICE notices the loss (`src/app/online/early-link.ts`). It needs no new message type.

- It reads the wait of the match for inputs, not the silence of the link: when only one direction is lost, a ping still arrives every second.
- One try at a time, and at least 10 seconds from the end of one to the start of the next (`EARLY_PAUSE_MS`). All early tries of a device together ask for at most 5 connections in a match (`EARLY_MAX`), and a repeat after a failure counts. After that only the other reasons above start a connection.
- That limit covers only what a device starts itself here. A search that the other player asks for (`ready`) or that ICE starts is not counted. As before, it lasts 15 seconds at most and tries again 0.5 seconds after a failure, so about 30 connections, one after the other.
- When play goes on over the old link, the try ends, unless ICE still says `disconnected`.
- A device has at most two connections at once, the old one and one try, as before #2970. Each asks for one relay allocation per TURN address, so with the two in `deploy/.env.example` (UDP and TCP) that is at most 4 requests per device. coturn grants 2 per address identity and refuses the rest. A try that gets no relay can still open a direct connection; if it opens none, the match stays on the old link. A relayed match may therefore gain nothing, because both relay places of the address can be in use already. This was not measured.

Measured in Chromium with a 50 ms round trip (`tests/engines/network-gap.spec.ts`), time from the return of the path until play runs again, the slowest side and direction:

| Path away for | Before | After |
| --- | ---: | ---: |
| 2 s | 0.99 s | 0.38 s |
| 3 s | 2.98 s | 0.49 s |
| 5 s | 0.98 s | 0.36 s |
| 6 s | 3.02 s | 0.36 s |
| 2 / 3 / 5 / 6 s, one player without any network | 0.91 / 2.92 / 0.92 / 2.96 s | 0.98 / 1.61 / 0.35 / 0.37 s |

The gain needs signalling. A phone without any network loses that too, and its TCP connection also waits before it sends again. In the last row the test holds the signalling socket back for a modelled TCP wait, so on a phone it can take longer. The match goes on over whichever connection comes first.

<a id="turn-relay-und-gemeinsame-adressen"></a>
### When a page is closed or crashes (#2964)

A closed tab, a reload or a crash loses the page, not the seat. A new page of the same browser can go on with the match while the other player still waits. This works for quick, code and Ranked matches, for the weekly event and for tournaments between devices.

- **What the browser keeps.** While a match runs, `src/app/online/return.ts` writes one record to `bv.onlineReturn.v1` every 2 seconds: room code, seat, the agreed start, rules, pause time, time spent away and the last checked state. The page certificate goes to IndexedDB, not to local storage. Both go when the match ends. After a missed return the seat goes; the opponent's name, the last score, the place in the tournament and the id of the match ticket stay, for 24 hours or until the player closes the notice.
- **Who may return.** The playing tab holds a Web Lock, so a second tab offers nothing. A browser without Web Locks or IndexedDB offers no return. Neither does a page of another build.
- **How the match goes on.** The new page joins its old seat and sends `sync` with `next: 0`. The other side answers with `history`: the inputs of both players since the first tick. The new page takes only as many as its own record allows, checks them against its last stored checkpoint, plays them without sound or picture, and both sides go on from the same tick. A page of an older build is never paired with a newer one, so it never gets this message.
- **The message.** `{ t: 'history', match, from, n, host, guest, verified, body }`, one part at a time. `match` is the number of the match in the room, `from` and `n` are the first tick and the count of ticks in this part, `host` and `guest` are how many inputs each side has made, `verified` is the last tick both sides agreed on, and `body` holds the inputs. It has no personal data, and it goes only between the two players.
- **How long.** The wait is the usual one: 60 seconds, or 15 seconds in an unranked match without a confirmed point. Time that a player spent away with a closed page counts against the same 60 seconds, so closing the page again gives no new time. The new page stops looking 2 seconds before the wait ends, and the time it needs to play the past again counts too. A page that closes in the countdown after a pause keeps the counted time as used pause time; after the return the match goes on without a second countdown.
- **Weekly event.** The record names the event, and the new page asks for the room of that event. An event that does not read gives no way back, so it never becomes an ordinary match. The week may change while the page is closed.
- **Tournaments.** The record also holds the room, the seat there, the match of the bracket and its run. A new tab takes the place in the tournament again, and the card stands on the tournament screen where the bracket asks for the next step. Until the player is back in the match the server hears that this page does not have it, as after every reload; after that it hears `here` with the seed again. So the bracket, the wait and the opponent's result do not change, and the match keeps its run. Giving the tournament up ends the way back too.
- **Afterwards.** Loss, rating, gold and XP follow the rules above. A player who comes back too late reads how the match ended (`end` in the record). The bracket decides for a tournament match. For a match with a ticket the server's result counts; the page asks for it 2 minutes after the last sign of the closed page and once more after 12 minutes. A read counts as a sign of life of the seat, so an earlier one could delay the result of the other player. Without either, the rule decides: time over is a loss, or the match does not count while no point was played. A tournament match at 0:0 says only that there is no way back until the bracket answers, because the other player may get the win. When the other player had ended the match first, the page says only that there is no way back. The record goes at the moment the match ends, before its result is paid, so a finished match is never offered again.
- **Where the code is.** All of it loads with the match code, or at the start when a record exists (`src/app/online/return-app.ts`), not with the first load. The page certificate lives only in `src/app/online/page-certificate.ts`: a new page adopts the stored one there, and every connection shows it.

## Performance overlay (#2967)

The switch in Settings, Display (stored as `fx.fps`) shows the frame rate everywhere, and in an online match also the connection step, delay, variation, connection type and the time waited. The small connection mark is then part of it. With the switch off, `app/fps-overlay.ts` asks one flag per frame and nothing else loads or measures.

- `app/perf-monitor.ts` reads the values at most twice a second and the connection type every two seconds, since not every browser reports a new path by itself. `PeerLink.path()` gives only a type and UDP or TCP, never an address. "Same network" needs a private address at both ends; browsers often hide them, and then the display says only "Direct".
- `game/perf-recorder.ts` keeps the history: a loss from 1.2 s without a packet, a frame rate under 45 for 3.5 s, and a page that stood still for 0.7 s, which is not a loss. It holds at most 300 entries and halves them in a long match, keeping the worse values.
- The last match is in `bv.perfHistory.v1`, on this device only and outside the account save. The next online match replaces it, and switching the overlay off deletes it.

## Live watching (#2895)

A player can watch a running quick, ranked or event match of others, and a private match (room code, challenge) when a friend plays in it, at least 5 seconds late. The entry is the strip in the Online section of the play screen. Whether it is there is decided when that screen opens, from what the server last answered (the main menu asks once), so nothing on the open screen moves. The strip leads to the list (`#/watch`) and from there to the match (`#/watch/match`). The friends list has the button Watch in the place of Challenge while a friend plays a match the player can watch. The players of a tournament between devices can watch its running matches from the bracket ([below](#watching-a-tournament)). The server does not see the inputs of a match, so the players send them.

What the players send, over the signalling socket:

- When a match starts, the server sends both seats `watch` with `on: false`. A client that never gets this message sends nothing. Each side then sends `watch-head` (seed, sim version, rules, looks, whether somebody is signed in) once per match, and the host `watch-score` once per point, so the list has names and a score before anybody watches. While a side does not know yet who is signed in, or the read failed, it says "signed in", so a hidden player is never listed by mistake; `watch-account` corrects it.
- When the first spectator opens the match, the server sends `on: true` with the tick to start from and what this side sends (`as`); 30 seconds after the last one left, `on: false`. While it is on, one side, at first the host, sends `watch-inputs` once a second: the confirmed inputs of both sides, run-length encoded like a replay. The other side sends `watch-check` every 2 seconds: a SHA-256 digest of the same ticks and a state checksum. A side that is behind catches up in parts, never more than 600 ticks in one. Parts are paced by number and by size over a sliding minute (`createWatchBudget`), across rematches on the same connection, so there is always room for signalling.
- When the connection of the side that sends the inputs is lost, the server asks the other one to go on with them, from the last tick that one has confirmed. It keeps that part; the one who returns sends the digests, from the last tick it has confirmed itself. The server remembers this for each side, so also after several changes nobody is asked to check its own ticks: inputs for ticks that are here already count as the confirmation of them. A client opens a new signalling socket only when the direct link to the opponent is lost too, so a match can go on for long with one of the two away. The host alone sends the score, so the list shows the last known score meanwhile.
- At the end each side sends `watch-end` with the length of the match and then the rest of its part, also in several messages. If the rest does not arrive in time, spectators see that the match ended early.
- Of the spectators the players hear only on and off and how many there are: `viewers` with a number, nothing about who. It is sent when the number changed, at once for the first spectator and else at most every 5 seconds, and again to a player who comes back on a new connection. `on: false` counts as 0. A client from before this message ignores it.

What the server does (`packages/server/src/watch.ts`):

- It releases a tick at least 5 seconds after it arrived and, while both players are connected, only when both sides agree. While the connection of one is lost, the inputs of the other count without the comparison; it is made up for when the player is back. This does not apply to a player who left the match. Inputs that bring a watched match further keep its room. Ticks that wait for the comparison count towards the 2 MB one match may hold in memory, so with one player away the watching ends after about half an hour; the match itself goes on. With the parts of one second and the reserve of the spectator's device, the picture is about 6.5 to 7 seconds behind. If they disagree, spectators get `end` with `unavailable`; the match itself goes on. The score in the list is the host's alone and only as old as the picture.
- One function decides who can watch what, for the list and for the socket. People without an account can watch. A match is left out when one of its players is signed in and hides the online status, or when the server cannot tell; a change of the switch counts at once, during a match for people who watch already and between two matches for the rematch. A rematch with a signed-in player is shown only after the account's own connection has claimed the seat again.
- A private match is for friends of one of its two players, and only while the host's choice is `friends`. Nobody else finds it in the list, in the number of matches, or by its id. The friendships come from the server's own data, never from a client.
- To know who asks, the server gives each signed-in presence socket a `watch-pass` after `hello`. The client names it as `Authorization: Watch <pass>` of `GET /watch/matches` and as `pass` in `open`. It works while that socket is open, and it says nothing about the account. An older server gives none, so a client sends nothing new to it. The answer differs per player and is never cached.
- Access can end during a match: the friendship ends, a player hides the online status, the account is deleted, the spectator signs out, or the host seat changes to another person. The spectator then gets `end` with `unavailable`. A closed presence socket alone (a hidden page) ends nothing. Each rematch is checked again for each spectator.
- Friends hear over the presence socket which match they can watch: `friend-match` with the friend's public id and `match` (`id`, `sim`) or null. It is sent only when it changed, and it counts against the limit of 20 changes per minute and account; a change over the limit follows later. The client shows a match only when it has the same sim version.
- `GET /watch/matches` answers with the matches of the caller's sim version. `GET /watch` is a WebSocket of its own: 100 spectators per match, 500 in total, 20 per address. A spectator gets seed, sim version, rules, daytime, seasons, and for each player name, country, colour, ball and skin. Never the room code, the invite token or the ticket id.
- The log lives in memory only and goes shortly after the match. The end that either side reports counts, and so does a player whose connection has been gone for 60 seconds. After those 60 seconds the match is not in the list any more; who watches already goes on as long as the other player sends.
- When a quick or event match is over and both players are still in the room, the spectators stay connected for up to 3 minutes. If the players start again, the spectators get that match on the same socket, under the same rules for who can watch and how many. If a player leaves or the time is up, they hear that no rematch comes. Ranked matches have no rematch.
- Every field of a message has a strict check with bounds, and an error in a message handler closes that socket only (`socket-guard.ts`).
- One number of spectators for the players, the list and the spectators, so all of them show the same; it can be up to 5 seconds old. Whether a match is full follows the real number.
- No database, and no name in the server log.
- The host of a private match says who may watch it, `friends` or `none`, with the message `spectators`. `room` and `joined` tell the host with `spectators: true` that the server takes it; an older server gets nothing. The server keeps the choice with the room, so it holds after a reconnect, for a rematch and for a restarted log, and takes it from the host only. If another person gets the host seat, the choice is gone. With `none` nobody can watch and no player is asked for inputs. Without a choice, as from an older client, nobody can watch. The choice is no rule of the match: it goes to the other player in `hello` beside the rules, and both see it before the match. Only the room for a custom match asks for it; the saved answer counts for private matches with standard rules and for challenges too, and is `friends` until the host changes it. It counts for the matches of a tournament between devices as well, where the host seat of each match sends it. There `friends` lets the players of the tournament watch. A tournament match opens no screen with the rules before it, so the waiting room says that everybody in it can watch (`cup.watchNote`), if the server gave a pass. `FRIENDS_CAN_WATCH` (`src/config/net.ts`) turns the choice on in the client.
- `LIVE_WATCH=off` turns all of it off ([deploy.md](deploy.md#live-watching-2895)).

What the players see: the eye with that number beside the menu button (`ui/components/match-viewers.ts`), and nothing while nobody watches. On narrow phones held upright, where the score reaches up to the button, it stands under the score and the reaction button. The place follows the window alone, so it does not jump with the number, and it moves nothing else.

What the spectator's device does:

- `game/live-player.ts` simulates the match from its first input, like a replay, and then follows the inputs that arrive. It keeps about 1.5 seconds in reserve, runs up to 10 % faster to catch up, and jumps when it is far behind.
- After the end it shows the result and, while a rematch is possible, says so; the rematch replaces the result by itself.
- Watching starts no reward, statistic, quest, replay or "in a match" status. The court sounds and the background of the arena play as in a match.
- `app/live-watch.ts` reads the list every 10 seconds while it shows, and every 30 seconds for the number on the strip. It does not ask while the page is hidden or an own match runs, and asks at once after that. The start of an own match ends watching.

<a id="watching-a-tournament"></a>
In a tournament between devices:

- Whoever has a place in the tournament can watch its running matches, also after a lost match. Nobody else can, friends of the players included, and no list shows them. A player who gives the tournament up stops watching at once. The delay, the limits and the rule about a hidden online status are the same as for every match.
- The host seat goes to the first player of a match, whose name is on top in the bracket. With `none` from its host, or without a choice as from an older client, a match shows its running score in the bracket but cannot be watched.
- `joined` of the tournament socket brings a pass (`watch`) for this player, and `bracket` names the matches that can be watched: number in the bracket, id, simulation version, and whether the match is full. The client sends the pass with `open`, as a signed-in player does. Clients from before this ignore both fields. The server looks once a second whether that list changed, because a match can be watched only a moment after its start.
- The match room carries the tournament (`RoomView.tour`), so `mayWatch` decides here too. A repeat of a match has a room of its own, so no rematch is promised.
- The button Watch stands beside the two names, or Full. The close button of the match and "Other matches" lead back to the bracket.
- While the own match waits for this player's Ready, no match can be watched. When that match is known, the bracket comes back by itself, which ends watching, also when the match was still loading. The player then has the usual 90 seconds to press Ready. Who has pressed Ready can watch until the opponent has too: the start of the own match ends it. An own match is never offered, also not to a page that was loaded again during it.
- One pass opens one view at a time; a second one ends the first, but only when the second match has a place left. The place of the first view counts as free. This holds for every pass, also outside tournaments.

In a test build, `?wbdebug=1&wbwatch=on` makes this side send without a spectator and `wbwatch=off` stops it from sending. Every other build ignores the switch.

Measured in December 2026 (Chromium, throttled): the sending player's processor time changes by -0.0 ± 1.9 percentage points at 4x (32.8 % with and without) and +0.7 ± 2.0 at 6x (44.5 % to 45.1 %), so the difference is within the noise of about 3 points. With the list and the present pacing (8 pairs instead of 12) the change is -0.1 ± 0.9 and +1.0 ± 1.8 points. With a spectator the host sends one message a second, 135 to 400 bytes; without one it sends only the score, 0.18 messages and 6 bytes a second. A spectator who joins after 10 minutes needs 36 to 79 ms at 6x to compute them. 500 spectators through Caddy with TLS: server 0.9 to 1.5 % of one core and 62 to 92 MB, Caddy 1.2 to 1.3 % and 129 MB, 0.2 MB/s in total; the entry of 495 at once takes 36 MB/s for 2.4 seconds.

A player who takes the inputs over sends the same: 1.14 messages and 150 to 157 bytes a second. Ticks per second and messages to the opponent do not change, and the processor time did not rise (8 pairs at 4x and 8 at 6x).

Measure again: `tests/engines/online-watch.spec.ts` (sending player; `WB_WATCH_SIDE=guest` for the one who takes over) and `packages/server/test/watch-load.measure.ts` (500 spectators).

## Tournaments between devices (#2892)

Up to 16 players meet in a room and play a bracket, each on their own device. The entry is the Tournament tile in the Online section of the play screen; the address of a room (`#/t/<token>`) is the link friends open. Rooms are private: only people with the link get in. Accounts and guests can play. The tournament on one device (`#/tournament`) is a separate thing and unchanged.

What the server does (`packages/server/src/tournament-rooms.ts`, contract in `packages/shared/src/protocol/tournament-room.ts`):

- `POST /tournament/pass` answers a single-use pass for the account, the guest device or, without either, the address. The WebSocket `GET /tournament` redeems it with its first message, so no secret stands in a URL.
- Until the start the host sets the places (4, 8 or 16) and the rules, removes players (they may join again) or bans them (for this room only). When the host leaves, the player who joined next becomes the host. The start needs 3 players and freezes everything.
- The bracket is single elimination with a match for third place. The server draws it and is the only one that writes results. Both players of the next match press Ready within 90 seconds; then the server reserves an ordinary private room for the two. The game runs directly between them, as in every online match. While a match runs, its players get no news of the others.
- A match has a result when both devices report the same one. A player who reports an own loss is believed at once. A win that only one side reports is checked by replaying its input log; both devices name the seed of the match at its start, and a log counts only for that seed and the reported end. A report about a player who left waits for the reconnect time, and the server asks that player's page first. If neither page has the match any more, it is played again at once. If both report no result, they play once more, then the draw decides.
- A player whose connection breaks has 60 seconds to come back. After that the opponent advances, also without having pressed Ready. A pressed Ready survives the break and keeps the full 60 seconds, also past the common deadline. A player who has no match left can go to another room.
- First place pays 60 gold (`packages/server/src/online-podium.ts`), once per account and UTC day, when the server checks matches (`MATCH_VERIFY=1`) and the economy is live. At least four accounts must have played a verified match, and the winner needs two verified wins. Only matches that the server has verified to the end count, and Custom matches below 15 points do not. The proof is the server's own tickets, found by both accounts, the seed and the time, not what the devices say. While a ticket is still open the server asks again every 5 seconds, for the 10 minutes in which the finished bracket stays. It also asks again after a failed booking, and logs `tournament-prize-failed` once per room. The entry has the source `tournament` and the receipt `online-tournament:<day>`; the account row is locked for the booking, so repeated or simultaneous calls pay once. Only the winner hears of it, with the message `prize`, also after a reload. An older client ignores the message and still has the gold.
- Everything lives in memory: a restart of the server ends the running tournaments. A match that runs at that moment may finish between the two devices; its board then leads to the reason. A room without a start closes after 15 minutes. A finished bracket stays for 10 minutes, so a player can look again.

What the client does:

- `app/online-tournament.ts` holds one connection for the whole tournament and comes back by itself after a broken connection or a page that slept. The place is kept in the session storage of the tab (`wb.cup`), so a reload keeps it. A match that was running at the reload or in a closed tab can be continued ([above](#when-a-page-is-closed-or-crashes-2964)).
- A match of the bracket uses the policy `BRACKET` (`config/match-policy.ts`): one try to connect, no rematch, and its end leads back to the bracket. A match with a guest uses `BRACKET_UNPAID`: no gold, no XP, no statistics and no change of a streak, no ticket is asked for, and the room says so. A match of two accounts pays as every unranked match does. The device keeps its result and its log until the server has settled the match.
- The screen stays on (`app/wake-lock.ts`) while the tournament runs, where the browser allows it.

## TURN relay and shared addresses

The server names a STUN server in the first message of every signalling socket (`stun`). It needs no login and no relay place. One setting decides whether STUN and relay are our own or Cloudflare's; [deploy.md](deploy.md#cloudflare-relay-3004) lists the limits of each.

Only paired-room seats can use TURN, after the server forwards the first P2P-handshake signal (`ready`, offer or answer), or at latest after 10 seconds paired. Clients first send inert `ready`, then request once; `turn` alone does not qualify. Each address may make at most 240 credential requests/hour, enough for two players behind it to play 15 matches with reconnects and reloads. Players sharing a public address (NAT: Wi-Fi, schools, mobile CGNAT) share those requests and one live credential. On our own relay they also share two relay allocations; on Cloudflare's, five players per address can have relay access at the same time. One IPv6 /56 network has at most 20 addresses with a live credential. Beyond the limit, connections use STUN only and may fail on restrictive networks; the game then says that no relay is free for this network, and says "Relay full" only when the relay is full. Operations: [docs/deploy.md](deploy.md).

## Online inactivity (AFK)

Each player's inactivity clock runs only while gameplay/input actually flows. Pauses, connection trouble, missing opponent input, loading stalls and clock jumps do not count. Movement, jumping and new touch targets reset it; stick/tilt noise does not. Either player's pause stops both clocks; visible warnings persist and resume with elapsed time intact.

After 15 seconds, both peers show a silent warning/countdown while play continues. Deliberate input dismisses it. After another 15 seconds (30 total), peers agree a future settlement tick, read its score and end only with matching results. Earlier natural scoring or pause termination takes precedence.

The leader wins (sets, then current-set score). Simultaneous inactivity with tied scores, or no points yet, yields no result, stats or rewards. Scored endings award XP for completed sets plus current-set points; gold covers completed sets, with at least 20 for the declared winner. Payout is exactly once, including reloads. Games/wins/losses count normally; wins continue the streak, losses reset it. Leaving cancels unconfirmed AFK settlement and uses departure rules; desync stays unscored.
