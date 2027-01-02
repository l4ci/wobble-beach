# Menus and navigation

[Documentation](README.md) · [Setup and commands](../README.md)

The home screen icon Watch opens the running matches of others ([live watching](online.md)) and the own [replays](replays.md).

On a desktop window (from 901 by 501 pixels) a signpost stands left of the wobble. Its boards open the weekly event, the next career opponent and today's quests. They replace the event button above the bar. A player without a finished match sees only the quests, Purist shows only the event, and a complete career has no board. Phones, and windows without room for the signpost, keep the event button. `signpostPlacement` (`src/render/menu-signpost.ts`) finds the place; `menu-scene-layout.ts` measures what it must not cover.

## Browser address

A language path such as `/de/` or `/en/` selects one of the eight languages; fragments such as `#/play/local` and `#/settings` select views. [URL mapping](navigation.md) covers direct entry, Back/Forward, room links and confirmation before leaving matches.

## Wardrobe

Back or tapping the scene outside the drawer, including the character, closes Wardrobe, discards unowned previews and restores the home camera. Drawer actions and dragging/scrolling out of it keep it open.

The Sets tab is always shown. A tap on a set only tries it on. For a complete set the item bar offers Equip, which wears its parts and puts the other slots back to default; a second tap ends the trial.

## Pause menu

The summary shows current participants, set format and effective speed; bots include difficulty. Online uses agreed room rules; tournaments show the current pairing. These details cannot be edited in Pause. Narrow views stack summary/actions in one scroll area.

After Resume the menu closes, and the court stands still for two seconds with 3, 2, 1 before the match goes on (`game/resume-countdown.ts`). This holds for every way to resume and for a pause that the game started. Input moves nobody meanwhile; a key or finger that is held at the end counts from then. A pause, or a lost focus, during the countdown opens the pause menu again. The countdown is no part of the match: match time, statistics, quests, checksums and replays do not contain it. A pause in the countdown of the match start goes on with that countdown, and a paused result has none. With reduced motion the numbers appear without the zoom. [Online](online.md#online-pauses) both players see it.

Bot-versus-bot shows End game; matches with humans show Give up.

## Quests

Home shows [daily/weekly quests](quests.md), progress and gold. The Goals button in the home bottom navigation opens the quests and the achievements. Its mark is a gold coin while a quest or an achievement has gold to collect, otherwise a yellow number: the quests of today and this week that are not finished. Once all are finished and collected it is a green check, with a clock before it while the last reward is saved. It is never red. Ranking beside it opens the leaderboard when the account service is on. Pause's Goals entry follows Statistics. Close/Escape restores trigger focus without resuming; local two-player allows participant-profile selection.

[Quest rules](quests.md) define mode eligibility, Custom minimum length, completed-match progress, explicit reward claims, saving/failure states and Purist visibility. Rewards require claiming; Purist hides the interface while progress continues. An unfinished quest to wear a colour, item or ball also opens the wardrobe from its card: the search holds the name, the item is selected in an owned colour, and Back returns to that quest. Its help then opens from the "?" alone. A paused match has no such link.

## Menu taglines

A random tagline beneath the logo stays throughout each page visit, across menus/Settings; language changes translate the same line. The logo is hidden while the play panel is open.

## Settings

The top-right gear opens Settings from home, the play panel, match/tournament setup, bracket and online room. Back/Escape restores that view, preserving drafts, room and tournament. During matches it first pauses normally; Back returns to Pause, and only Resume continues play. Online pause deadlines/budget continue through Settings. If the room starts meanwhile, the editor stays open and the new match pauses normally. On a match result the gear sits left of the menu button, which keeps its icon and its corner until the player leaves the result.

The play panel has the tabs Online, Solo and Local (and Playtest while one runs, with Vs Bot, 2v2 with three bots, the two online ways and the new moves). Solo holds Vs Bot, Career, Bonus Run, 2v2 (one person with three bots) and Bot vs Bot; Local holds 1v1, 2v2 and the tournament; Online holds Quick match, Ranked, Invite a friend, 2v2 (a room with a code) and the tournament between devices. A phone without a gamepad locks 1v1. Local 2v2 stays open there: one person plays with three bots, and a second person joins with a gamepad.

Paused local two-player/tournament matches allow separate participant-input selection. Exclusively assigned devices are disabled; changes affect match seats, preserving saved profile preferences.

Display's Fullscreen toggles fullscreen. Supported browsers offer it once per device on home; No thanks/Escape dismisses, leaving the toggle available. Unsupported browsers instead suggest adding the page to the home screen for browserless play, once per device; Close/Escape records dismissal likewise. Already running standalone/fullscreen from the home screen suppresses both offers, while supported fullscreen toggles remain available.

Invitation/room links defer offers until returning home after the online flow. Onboarding, joining, lobby and matches neither open them nor record them as shown. Fullscreen requires click/tap; Escape/system gestures exit without losing saves or changing the existing match pause.

## News

Home has a News icon in the icon rail at the top right. Clicking opens an overlay with the close X top-right, Older/Newer bottom and `#/news/<id>` address. The icon's badge shows the unread count.

Signed-in players count unopened articles from the previous visit's UTC calendar day (`previousVisit`), including on new devices. Older articles stop counting; list-only exposure may therefore become read next visit. Guests/accounts without previous visits count unopened articles from the last 7 days. Counters stay hidden until initial account lookup finishes. Opening immediately marks read; local `newsRead` persists across reloads without sync.

Articles are static German/English content. `src/data/news.ts` lists them (id, date, languages), and each text is its own file `src/data/news/<id>.<lang>.json`. The game fetches a text only when its post is shown, in the page language (#2089). Texts use `src/ui/markdown.ts`'s Markdown subset. The [release workflow](release.md) creates them from the changelog.
