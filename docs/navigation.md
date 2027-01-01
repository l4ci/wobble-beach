# Navigation and shared links

[Documentation](README.md) · [Menus](menus.md)

All eight languages (da, de, en, es, fr, it, pl, tr) have real HTML entries at
`/<lang>/`, for example `/de/` and `/en/`. The root `/`
selects the saved preference, then browser language, then English, and replaces
its address with the language entry. An explicit language entry applies for the
visit; choosing a language in Settings saves that preference and replaces the
current URL while retaining its destination and room. Existing `*/index.html`
entries remain reloadable at their original path, including subpath hosts.

Each delivered language page contains localized title, description and social
metadata, a self-canonical, reciprocal alternatives for all eight languages and `/` as
`x-default`. Canonical and Open Graph page URLs contain neither room queries nor
screen fragments. Screen fragments describe app navigation, not indexable pages.

| Fragment | Destination and guard |
| --- | --- |
| none, `#/` | Main menu; onboarding without a profile |
| `#/play` | The PLAY panel over the home screen, on the tab of the mode played last |
| `#/play/bot`, `#/play/bots` | Bot match setup, without starting a match |
| `#/play/local` | Local setup; an unavailable device returns to the play panel with its explanation |
| `#/play/tournament` | Tournament setup; retains the current participant draft |
| `#/play/online` | Online lobby; never creates a room or starts matchmaking by history |
| `#/play/online/status` | Current waiting, connected or failed connection; otherwise lobby |
| `#/settings` | Settings using its existing screen/pause/result/tournament return transaction |
| `#/me` | My profile with all statistics from local data, opened from the profile menu: Edit; Share link and Public profile for a signed-in account that shows this profile (no Share link while the profile is private). Over a paused match it has no buttons |
| `#/profile` | Editor of the active profile: name, country, delete |
| `#/profile/new` | New profile: a suggestion that exists only after Create |
| `#/profile/stats` | Former address of the statistics; opens My profile (`#/me`) |
| `#/profile/achievements` | Former address of the achievements; opens Goals (`#/quests`) on the tab Achievements |
| `#/quests` | Goals when enabled: Today, This week and Achievements, opened on the first tab with gold to collect; a fresh load uses the active profile |
| `#/profile/account` | Account when the account service is enabled |
| `#/profile/invite` | Old address of the invites, still in messages: opens Friends, and the address is rewritten to `#/friends` |
| `#/inventory` | Wardrobe when enabled and a profile exists |
| `#/shop` | Old alias of `#/inventory`, starting on New, the first active season or Sets; the address is rewritten to `#/inventory` |
| `#/credits` | Credits |
| `#/feedback` | Rating, feedback and bug report (#3096) |
| `#/news/<id>` | News article over the main menu; an unknown id replaces with the main menu and an explanation |
| `#/watch` | Watch: running matches of others and the replay library on two tabs, when enabled; the former `#/replays` opens it too |
| `#/replays/view` | Current in-memory replay viewer; fresh load replaces with the library |
| `#/account` | Old alias of `#/profile/account`; the address is rewritten to it |
| `#/leaderboard` | Leaderboard when the account service is enabled |
| `#/friends` | Friends list when signed in or when the account service is enabled |
| `#/p/<id>` | Public player profile, signed in or not; an unknown, malformed or private id shows not found |
| `#/career` | Career; leads to the play panel when the career is hidden (Purist) |
| `#/admin` | Administration only with current administrator authorization |
| `#/onboarding` | Onboarding; an existing profile replaces this with the main menu |
| `#/tournament` | Current in-memory tournament bracket; fresh load opens tournament setup |
| `#/match/bot`, `#/match/bots`, `#/match/local`, `#/match/tournament`, `#/match/online` | Current in-memory match; an expired identity or fresh load opens its setup/lobby |
| Match fragment plus `/pause` | Current paused match; never resumes it on traversal |

Unsupported or unavailable destinations replace with the main menu and an explanation. Onboarding retains a requested destination
and continues once after profile creation. Replays, profiles, scores, settings
drafts and match data are not serialized into routes.

The home gold chip opens Wardrobe on New, falling back to the first active season
and then Sets. The Wardrobe dock button and `#/inventory` open the tab last shown, the first
time Color.

A distinct user destination pushes one history entry. Initial normalization,
guard fallbacks, language choices and automatic room/session changes replace it.
Duplicate `popstate`/`hashchange` events do not perform a second action. Quests
has its own history entry: browser Back and the phone back gesture return to its
opener, and Forward opens it again. Reloading Quests shows the active profile
without recreating a match. Opening Quests and returning to its home or pause
opener keep a waiting room or background quick search, as Settings does. In-app Back
uses a prior owned entry, or the screen's existing parent action for a direct
entry. The home profile button opens a small menu over the main menu (own
profile, the other profiles, New profile, account); it has no address, and Back
closes it. Edit and Public profile on My profile push their
own entry, so their X returns to My profile; its X returns home. "Change" on the
leaderboard opens Account, whose X returns to the leaderboard. Profile edits keep their
existing immediate-save behavior and close cleanup. History applies setup mode
in memory without saving settings and reuses the
prepared setup when the mode is unchanged. An explicit click on a match-setup mode
refreshes device and profile defaults every time. History returns use the existing short menu animation.

Every screen that can go back has one Back control: the round close X
(`closeButton()` in `src/ui/components/close-button.ts`). On a card or board it
sits on the panel's top-right corner. In the replay
viewer it sits on the playback bar's corner and hides with the bar. Escape and pad B
activate the visible screen's X, so Back plays its sound once. The onboarding start
view has no Back.

The PLAY panel (`m-sub`) is a screen that stands on another one: `over` in
`SCREEN_META` names the home screen, and the router keeps that screen visible below
it. The home screen hides its quick row and logo and makes them inert meanwhile
(`covered` in `main-menu.ts`); only its bottom bar stays in reach. A second press on
PLAY, the X, Escape, pad B, Back and a tap beside the panel close it, and the focus
returns to PLAY. Code that asks whether the home screen is shown must also ask that
no panel stands on it. A setup, search or lobby started in the panel returns to the
same tab and tile (`returnFocus` sets both). `lastPlayTile` in the settings of the
device names the tile of the last match. The tab Playtest is there only while
`ctx.playtest` is; without it a stored playtest tile opens Solo. The Back of the
playtest card returns to what opened it, the panel or a news post (`playtestFrom` in
`app/navigation/wire.ts`).

Goals, My profile, the profile editor, New profile, Account, Watch, News and Settings use the centred home
scene when opened in the menu, including direct addresses. Credits and
Feedback keep the camera and scene of their opener. The PLAY panel keeps the home scene and moves the
wobble above its top edge (`menu-scene-layout.ts`). Setups, leaderboard and career keep the
court view; Settings over a paused match keeps that match behind it.

Back/Forward or a hash edit that would leave a live match pauses through the
existing game action and asks Leave or Stay. Stay retains the paused match. Leave
uses the normal room departure/game exit before applying the latest requested
destination. The coordinator restores owned history entries without pushing
confirmation loops; external document exits remain ordinary browser navigation.
Settings over a pause, result or bracket uses the existing return transaction and
does not ask Leave/Stay. The Quests screen opened over a paused match also keeps
that match and its participants: Back returns to the pause list, while navigation
away from the match still asks Leave/Stay. History never starts or resumes a match.

Code rooms keep `?room=CODE` in both host and guest addresses until departure or
failure, including through kickoff and rematch. A copied invitation contains only
the selected language entry, validated code and `#/play/online`; credentials,
debug queries and match fragments are excluded. Quick-match search, retry and
pairing keep the room code out of the address bar. After the waiting alternative
appears, the player can still copy a room invitation with the Share button. A room link is an invitation while joinable, not a
reconnect or saved-match capability. An occupied/expired room shows the existing
connection failure and clears the stale code.

A plain initial invitation joins after onboarding. History returning to an
inactive room offers its code in the lobby and requires a deliberate Join; that
action retains invitation credit. Account sign-in and deletion fragments are
consumed before route intake and scrubbed without erasing history ownership.
Account confirmation remains explicit, and a sanitized pending room/destination
continues after Account Back and onboarding. A same-tab token without an explicit
screen route or a new room invitation returns through the existing origin entry,
keeping Settings Back usable. The current connection's retained room query stays
part of that origin. Neither credentials nor
consumed link tokens enter history state or generated invitations.

Public `#replay=TOKEN` links use the same consumed-link dispatcher before screen
routing. A verified shared replay can be watched before onboarding; its payload
stays in memory. Opening one over a live match pauses and uses the existing
Leave/Stay transaction. New navigation cancels a pending share response. See
[Replays](replays.md) for public link lifetime and sharing behavior.

Build/deployment checks, language document caching and crawler preview routing
are described in [deploy.md](deploy.md).
