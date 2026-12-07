<a id="menüs-und-navigation"></a>
# Menus and navigation

[Documentation](README.md) · [Setup and commands](../README.md)

The home film icon opens [local replays](replays.md).

<a id="browser-adresse"></a>
## Browser address

`/de/` and `/en/` select language; fragments such as `#/play/local` and `#/settings` select views. [URL mapping](navigation.md) covers direct entry, Back/Forward, room links and confirmation before leaving matches.

<a id="umkleide"></a>
## Wardrobe

Back or tapping the scene outside the drawer, including the character, closes Wardrobe, discards unowned previews and restores the home camera. Drawer actions and dragging/scrolling out of it keep it open.

Sets appears once any set part is owned. Equip set equips owned parts, leaving other slots unchanged; complete sets show Set complete.

<a id="pausemenü"></a>
## Pause menu

The summary shows current participants, set format and effective speed; bots include difficulty. Online uses agreed room rules; tournaments show the current pairing. These details cannot be edited in Pause. Narrow views stack summary/actions in one scroll area.

Bot-versus-bot shows End game; matches with humans show Give up.

## Quests

Home shows [daily/weekly quests](quests.md), progress and gold. The profile-adjacent quest icon opens the full list from every view. Its badge counts unfinished daily/weekly quests, excluding completed quests awaiting persistence; zero hides it. Pause's Quests entry follows Statistics. Close/Escape restores trigger focus without resuming; local two-player allows participant-profile selection.

[Quest rules](quests.md) define mode eligibility, Custom minimum length, completed-match progress, explicit reward claims, saving/failure states and Purist visibility. Rewards require claiming; Purist hides the interface while progress continues.

<a id="menüsprüche"></a>
## Menu taglines

A random tagline beneath the logo stays throughout each page visit, across menus/Settings; language changes translate the same line. Mode selection has its own subtitle.

<a id="einstellungen"></a>
## Settings

The top-right gear opens Settings from home, mode selection, match/tournament setup, bracket and online room. Back/Escape restores that view, preserving drafts, room and tournament. During matches it first pauses normally; Back returns to Pause, and only Resume continues play. Online pause deadlines/budget continue through Settings. If the room starts meanwhile, the editor stays open and the new match pauses normally.

Paused local two-player/tournament matches allow separate participant-input selection. Exclusively assigned devices are disabled; changes affect match seats, preserving saved profile preferences.

Display's Fullscreen toggles fullscreen. Supported browsers offer it once per device on home; No thanks/Escape dismisses, leaving the toggle available. Unsupported browsers instead suggest adding the page to the home screen for browserless play, once per device; Close/Escape records dismissal likewise. Already running standalone/fullscreen from the home screen suppresses both offers, while supported fullscreen toggles remain available.

Invitation/room links defer offers until returning home after the online flow. Onboarding, joining, lobby and matches neither open them nor record them as shown. Fullscreen requires click/tap; Escape/system gestures exit without losing saves or changing the existing match pause.

## News

Home lists the three newest articles (title, date, excerpt) below-left of the logo. Clicking opens an overlay with Close top-left, Older/Newer bottom and `#/news/<id>` address. Phones/short landscape views (width <= 700 px or height <= 500 px) replace the list with a round top-left News icon. Icon/heading share an unread count.

Signed-in players count unopened articles from the previous visit's UTC calendar day (`previousVisit`), including on new devices. Older articles stop counting; list-only exposure may therefore become read next visit. Guests/accounts without previous visits count unopened articles from the last 7 days. Counters stay hidden until initial account lookup finishes. Opening immediately marks read; local `newsRead` persists across reloads without sync.

Articles are static German/English content. `src/data/news.ts` lists them (id, date, languages), and each text is its own file `src/data/news/<id>.<lang>.json`. The game fetches a text only when its post is shown, in the page language (#2089). Texts use `src/ui/markdown.ts`'s Markdown subset. The [release workflow](release.md) creates them from the changelog.
