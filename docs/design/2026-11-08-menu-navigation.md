# #453 Menu and navigation rework: brainstorm summary

Mockups: `/tmp/wobble-design/menu-nav-453.html` (open in a browser; phone-readable). Base: `main` at `f42d95a2`.

## Inventory facts
- 17 `group: 'menu'` screens: main menu, mode select, match setup, tournament setup, online lobby, online status, settings, profile (with the Konto tab since #475), stats/achievements, wardrobe, shop, replays, replay viewer, credits, admin, onboarding, pause.
- Two back styles: the white top-left `.back` pill labelled "Back" (play flow, wardrobe after #452) and a blue bottom "Close" in `.actions` (all `.cv` cards). Shop says "Back" at the bottom. Settings says "Back" only from pause.
- Two containers: `.cv` screens sit in the shared `.cardwrap` card. The play flow floats over the scene. Pause and the replay viewer have their own overlays.
- Back targets are hard-wired per screen (`router.show(...)`) or come from remembered openers (`profileFrom`, `statsFrom`, the settings return target). Esc clicks the Back button through the table in `menu-nav.ts`.
- There is no Home control below level 1. The deepest path is home, mode select, lobby, room status: three Backs to get home.
- Shop has no route, so its URL shows home. `/account` is an alias of `/profile/account`. `url-navigation.back(fallback, parent)` already supports parent-route Back.
- #449 to #452 are closed. Every variant keeps their results. #509 adds a news panel and overlay on home, with a URL fragment.

## Variants
**V1 Hub-and-spoke.** Home is the only hub. Every screen is one card, one level deep, with the white Back pill at the top-left and Back = home. The mode select goes because the home chips pick the mode. Stats merge into the profile. The shop merges into the wardrobe. Credits move into Settings. The online room status is the only level-2 screen, and its Back says "Lobby". Cost: low to medium.

**V2 Tabbed shell.** A permanent bar with Play, Wardrobe, Profile, Replays and Settings: a bottom bar on phones and a left rail on desktop. Each tab keeps its own stack with a Back pill. The dock and the pill go. It gives the best thumb reach. It costs the most, it collides with the scene framing (#450, #451) and with the bottom Buy/No bar (#452), and it feels like an app.

**V3 Layered sheets.** Home stays the stage. Menus stack as sheets: bottom sheets on phones and right-side sheets on desktop. Each sheet has a breadcrumb, Back (pop one) and an X (close all). Esc or a swipe pops one sheet. The route is the stack. It fits the wardrobe and news well. It needs a new sheet-stack component with focus handling per layer. Cost: medium to high.

## Recommendation
V1, plus two ideas from V3: a breadcrumb title on the one level-2 screen, and a bottom-sheet card on portrait phones. V1 removes every inconsistency found at the lowest cost, keeps home as the game's face and matches the pattern the maintainer chose in #452. I would switch to V2 if many new areas (friends, clubs, leagues) are planned soon. If the mode select must stay, V1 keeps depth 2 on the play path.

## Decision questions (recommended answer)
1. Which model? V1 hub-and-spoke, with a bottom-sheet card on portrait phones.
2. One top-left Back everywhere, and the bottom "Close" buttons go? Yes. The bottom row keeps only primary actions.
3. Does screen Back follow the structure or the history? The structure: screen Back and Esc go to the parent route. Browser Back keeps history.
4. Does the mode select (`/play`) go, so PLAY opens the last setup? Yes. `/play` becomes an alias of home.
5. Stats into profile tabs, and the shop into a wardrobe tab with a route? Yes. The shop gets `/wardrobe/shop`, and `/inventory` becomes an alias.
6. Credits into Settings "About", and admin stays a dock icon? Yes to both.
