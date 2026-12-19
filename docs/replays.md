# Replays

[Documentation](README.md) · [Setup and commands](../README.md)

## Recordings

The home screen's film icon, in the icon rail below News, opens completed matches as rows under day headings, playable ones newest first, then those that cannot play any more. A row shows both looks as worn, the names, time, length, mode and final score, with win or loss when the own side is known, else a trophy on the winner's name. Tournament and bot-v-bot matches record separately; round/match numbers distinguish same-round tournament games. Pauses record no input and disappear in playback.

Devices retain up to five matches, replacing the oldest. Sampled mouse/touch/tilt/gamepad input rounds to a fixed grid (whole-pixel mouse positions, 1/1024 axes), stored as compact changes. A roughly 10-minute tournament match (36,000 ticks), even moving every tick, needs at most about 0.85 MB, usually half; each replay allows 512 KiB of JSON (about 1 MB in device storage). Oversize recordings, scarce or blocked storage prevent saving. The list shows a warning until the next successful save. Under storage pressure, older replays disappear earlier or new recordings are discarded to protect profiles/saves. Recording failures never interrupt play, results or rewards.

Purist mode hides the button but keeps recording. Back/Escape returns to the main menu.

## Online duels

Normally completed online duels save on both devices after final checksums agree, with identical confirmed input, names, outfits and ball selection. Forfeits, disconnects, departures and checksum mismatches create no replay.

## Watch and delete

**Play** opens court, players and scoreboard. The timeline seeks and marks points. Back/forward buttons jump five seconds; holding scrubs continuously. Space toggles playback, arrows seek, Home/End jump to start/end. Playback changes no stats, streaks, XP or achievements.

**Hide controls** or **H** hides the bar, leaving only the small film icon at bottom right; touch, mouse, Enter or gamepad on it shows the controls again, as does **H**. Playback and keyboard controls keep running. The bar is back on the next open.

Before playback, the client resimulates and checks the final checksum. Mismatched/corrupt recordings show **Unplayable** but remain deletable. Build-version differences alone do not block playback.

Countdown compatibility remains: old recordings retain countdown movement and their original first serve; new recordings store simulation version and keep Wobbles still during countdown.

**Delete** requires confirmation. For account replays, this removes the server copy; failures leave the entry visible.

<a id="kontoreplays"></a>
## Account replays

Signed-in accounts retain up to 20 replays. Failed uploads stay local, retrying at next match end/list opening; pending uploads may exceed the device limit. Unreachable account service shows local entries with an offline notice. Signing out restores the local list. [Account/replay API](accounts.md#replay-api).

## Sharing

**Share** on a playable entry creates a separate public copy and copies `https://wobble-beach.gg/#replay=<shareId>` to the clipboard. It requires configured cloud service and a device key; success confirms copying. JSON over 512 KiB shows **Too large to share**. After ten requests/device/hour: **Please try again later**. Network/clipboard failures show errors.

Anyone with the link can watch without signing in. The browser removes the address-bar token, loads/verifies the replay and opens playback, including links opened in a running game. Unknown, expired or unverifiable links show **Replay no longer available** and return to the menu.

Shares expire after 30 days. Deleting device/account replays or the account never removes shares early. Public copies include recorded names/appearance.
