# #453 Design note: menu structure, navigation and chrome

Status: the maintainer answered the six brainstorm questions and the five follow-up questions on 2026-11-08, then revised the shop, tournament and home points after trying the demo. Base: `main` at `f42d95a2`. Mockups: [`2026-11-08-menu-navigation.html`](2026-11-08-menu-navigation.html) (V1 is the chosen model).

## 1. Target structure and navigation model (AC-1)

**Model: hub-and-spoke.** Home (`m-step1`) is the only hub. Every menu screen opens one level below home, except the play path, which keeps depth 2 (home, mode select, setup) and depth 3 for the online room status.

**Back.** Screen Back and Esc go to the structural parent route from the table below. They do not follow history. The browser's Back keeps walking history as today. Implementation uses the existing `url-navigation.back(fallback, parent)`, which already goes to the nearest history entry of the parent route or replaces the entry with the parent.

**Home.** There is no separate Home control. From any depth, repeated Back reaches home. The deepest path is home, mode select, online lobby, room status.

**Deep links.** A route opens its screen directly. Back from a deep-linked screen goes to its parent route, so a link to `/play/online` followed by Back shows `/play`, then home. Guards stay as in `screen-routes.ts` (feature gates, session expiry, admin gate, live-match leave confirmation).

**Tabs inside a screen** (profile tabs, stats/achievements, settings General/About) are siblings. Back from any tab goes to the screen's parent, never to the sibling tab.

**Editors keep their opener (Q2).** Settings opens over a screen, a paused match, a result or the tournament through `settings-navigation.ts`. Its Back keeps returning to that opener, because the parent of "Settings over a paused match" is the match. The structural rule applies when no opener is recorded, for example on a deep link.

### Routes and parents

| Route | Screen | Parent | Aliases |
|---|---|---|---|
| `#/` (empty) | Home `m-step1` | none | `/onboarding` after onboarding |
| `/play` | Mode select `m-sub` | `#/` | |
| `/play/bot`, `/play/local`, `/play/bots` | Match setup `m-step2` | `/play` (paused match: pause) | |
| `/play/tournament` | Tournament setup `m-tour` | `/play` | |
| `/play/online` | Online lobby `m-online` | `/play` | |
| `/play/online/status` | Online status `m-online-status` | `/play/online` | |
| `/wardrobe` | Wardrobe `m-inventory` (items carry prices and are bought here) | `#/` | `/inventory` |
| `/profile`, `/profile/account` | Profile with Konto tab `m-profile` | opener, else `#/` | `/account` |
| `/profile/stats`, `/profile/achievements` | Stats `m-stats` | opener, else `#/` (Q1) | |
| `/replays` | Replays `m-replays` | `#/` | |
| `/replays/view` | Replay viewer `m-replay-viewer` | `/replays` | |
| `/settings` | Settings `m-settings` | opener, else `#/` | |
| `/settings/about` | Settings, About section (the only way to credits) | same as `/settings` | `/credits` |
| `/admin` | Admin `m-admin` | `#/` | |
| `/news/<id>` | News overlay (#509) | `#/` | |
| `/onboarding` | Onboarding `m-onboard` | none | |
| `/match/<mode>/pause` | Pause `m-pause` | out of scope | |

### Shared chrome pattern

- **Back control.** One white pill, the existing `.back` style (ink border, white fill), in the top-left corner of the card header. The label is "Back" on every screen. Esc activates it.
- **Title.** In the same header row, right of Back, left-aligned. The header stays sticky while the content scrolls. The global `#m-title` in `.ptitle` is replaced by a per-card header title.
- **Container.** Every menu screen uses the `.cardwrap` card over the dimmed scene. This includes the play-path screens, which float over the scene today (Q3).
- **Bottom sheet.** At `(orientation:portrait) and (max-width:700px)` the card becomes a bottom sheet: full width, top corners rounded, no bottom border, max height about 90 % of the viewport. Landscape phones and desktop keep the centred card. 700px matches the existing mobile rules in `transitions-mobile.css`.
- **Bottom row.** `.actions` keeps only primary actions (Start, Join, Save, Buy/No). All "Close" buttons go.
- **Home entries.** PLAY and Wardrobe are display text links of the same kind (Luckiest Guy, ink stroke); Wardrobe is the smaller one below PLAY. The quick-mode selectors (vs Bot, 2 Players, Tournament, Online) stay skewed chips, so they read as a different control. Today `#m-wardrobe` is a chip in the second `.sub` row.
- **Dock.** Home only: wardrobe, replays, trophy and the gated admin icon. The shop dock icon and the credits text link go. The gear stays top-right in `#app-controls`.
- **Exceptions.** Pause and the replay viewer keep their own overlays. The replay viewer's Back moves from the control bar to the top-left pill.

## 2. Screen decisions (AC-2)

| Screen | Decision | Target route | Parent |
|---|---|---|---|
| Home `m-step1` | stays | `#/` | none |
| Mode select `m-sub` | stays, becomes a card | `/play` | home |
| Match setup `m-step2` | stays, becomes a card | `/play/<mode>` | `/play` |
| Tournament setup `m-tour` | stays, becomes a card; keeps the free participant list (add row, no fixed bracket size, Start needs at least 3 players) | `/play/tournament` | `/play` |
| Online lobby `m-online` | stays, becomes a card | `/play/online` | `/play` |
| Online status `m-online-status` | stays, becomes a card | `/play/online/status` | `/play/online` |
| Settings `m-settings` | stays, absorbs credits | `/settings` | opener |
| Profile + Konto `m-profile` | stays | `/profile`, `/profile/account` | opener |
| Stats `m-stats` | stays, own screen | `/profile/stats`, `/profile/achievements` | opener (Q1) |
| Wardrobe `m-inventory` | stays, shows the gold balance; items are bought from their priced tiles | `/wardrobe` | home |
| Shop `m-shop` | merges into wardrobe: it sold the same parts for gold, so the screen and its dock icon go | `/wardrobe` | home |
| Replays `m-replays` | stays | `/replays` | home |
| Replay viewer `m-replay-viewer` | stays, Back moves top-left | `/replays/view` | `/replays` |
| Credits `m-credits` | moves into Settings "About" | `/settings/about` | as settings |
| Admin `m-admin` | stays, gated dock icon | `/admin` | home |
| Onboarding `m-onboard` | stays, no Back | `/onboarding` | none |
| Pause `m-pause` | stays, out of scope | `/match/<mode>/pause` | n/a |

No screen goes. Account is no screen today: since #475 it is the Konto tab of the profile.

## 3. Follow-up items (AC-3)

Each item renews its own visual references in a separate PNG-only commit.

1. **Structural Back through a parent-route map.** Add one parent map, route every Back handler and Esc through `back(fallback, parent)`. Files: `src/app/screen-routes.ts`, `src/app/url-navigation.ts`, `src/ui/menu-nav.ts`, `src/app/screen-actions.ts`, `src/app/wiring.ts`, `tests/unit/app/screen-routes.test.ts`, `tests/unit/ui/menu-nav.test.ts`, `tests/visual/url-navigation.spec.ts`. Depends on: none.
2. **Shared card header with top-left Back; remove bottom Close.** Add a header helper and use it in the card screens. Files: new `src/ui/components/menu-header.ts`, `src/ui/screens/{settings,profile,stats,replays,admin,credits}.ts`, `index.html` (`.ptitle`/`#m-title`), `src/styles/base.css`, `src/styles/screens/main-menu.css`, `src/styles/screens/profile-credits.css`, `src/i18n/lang/{de,en}/` (`screens.common.close` use). Depends on: 1.
3. **Play path as cards.** Mode select, match setup and tournament setup move into the card with the shared header. Tournament setup keeps its free participant list: one slot per participant, an "add participant" slot, no fixed bracket size, Start disabled below 3 players. Files: `src/ui/screens/{mode-select,match-setup,tournament-setup}.ts`, `src/styles/screens/{mode-select,match-setup}.css`, `src/styles/screens/transitions-mobile.css`, `src/app/menu-scene-layout.ts`. Depends on: 2.
4. **Online lobby and status as cards.** Files: `src/ui/screens/{online-lobby,online-status}.ts`, `src/styles/screens/online.css`, `src/styles/screens/transitions-mobile.css`. Depends on: 2.
5. **Portrait bottom sheet for the menu card.** Files: `src/styles/base.css`, `src/styles/screens/transitions-mobile.css`, `src/styles/screens/profile-credits.css`. Depends on: 2.
6. **Merge the gold shop into the wardrobe; route `/wardrobe` with `/inventory` alias.** The wardrobe shows the gold balance; the shop screen and its dock icon go. Files: `src/ui/screens/inventory.ts`, `src/ui/screens/shop.ts` (module goes), `src/ui/screens/main-menu.ts` (remove `#m-shop1`), `src/app/screen-routes.ts`, `src/app/screen-actions.ts` (`openShop`), `src/app/wiring.ts`, `src/ui/menu-nav.ts` (`shop-back`), `src/styles/screens/profile-credits.css`, `tests/visual/wardrobe-*.spec.ts`. Depends on: 1.
7. **Credits as the Settings "About" section with `/settings/about` and `/credits` alias.** Files: `src/ui/screens/settings.ts`, `src/ui/screens/credits.ts` (content moves, module goes), `src/ui/screens/main-menu.ts` (remove the `#m-credits1` link and `.credlink`), `src/styles/screens/main-menu.css`, `src/app/screen-routes.ts`, `src/app/wiring.ts`, `src/ui/menu-nav.ts`, `src/styles/screens/profile-credits.css`. Depends on: 1, 2.
8. **Replay viewer Back as the top-left pill.** Files: `src/ui/screens/replay-viewer.ts`, `src/styles/screens/replay-viewer.css`, `tests/unit/ui/replay-viewer.test.ts`. Depends on: 2.
9. **Wardrobe as a PLAY-style text link on home.** Replace the `#m-wardrobe` chip with a display text link below PLAY; the quick-mode chips stay. Files: `src/ui/screens/main-menu.ts`, `src/styles/screens/main-menu.css`, `src/styles/screens/transitions-mobile.css`, `src/app/menu-scene-layout.ts` (obstacle rects), `tests/visual/main-menu-shortcuts.spec.ts`. Depends on: none.

Order: 1, then 2, then 3 to 8 in parallel; 6 and 9 need only 1 or nothing. Items 3, 4, 5 and 9 all touch `transitions-mobile.css`: no two of them in the same round.

### Parked for later

- **Shop tab in the wardrobe at `/wardrobe/shop`.** A separate shop tab returns only if the shop sells something that is not a wardrobe item (for example gold packs). Not a follow-up item now.

### Interaction with open items

- **#509 news panel.** Its overlay should use the shared header from item 2, and its route becomes `/news/<id>` with parent home. Its overlay gets the top-left Back with prev/next in the bottom row (Q4), so its AC-2 "Close control" needs a change before it is built. If #509 lands before item 2, item 2 converts its overlay too. Item 9 and #509 both change the home layout in `main-menu.ts`, `main-menu.css` and `menu-scene-layout.ts`: not in the same round.
- **#550, #560, #565 (wardrobe).** All three edit `SLOTS` or tiles in `src/ui/screens/inventory.ts`, like item 6. Run item 6 after them, or not in the same round. #565 also edits `profile-credits.css`.

## 4. Settled questions

All five are answered by the maintainer (2026-11-08). The demo [`2026-11-08-menu-navigation-demo.html`](2026-11-08-menu-navigation-demo.html) shows each answer.

- **Q1 Stats parent.** Back returns to the opener: home from the dock trophy, profile from the profile. A deep link goes home. Routes stay under `/profile`.
- **Q2 Opener rule.** Settings, profile and stats keep returning to their opener instead of the pure parent-route rule. Settings over a paused match returns to the match.
- **Q3 Play path in cards.** Yes. Mode select, setups, lobby and room status move into the card with the shared header (items 3 and 4).
- **Q4 News overlay control.** The top-left Back like every card, with prev/next in the bottom row. No close X.
- **Q5 Credits link on home.** It goes. Credits are reached only through Settings, About. `/credits` stays an alias of `/settings/about` so old links work.
- **Revisions after the demo.** No shop tab: items are bought in the wardrobe, and `/wardrobe/shop` is parked. Tournament setup keeps the free participant count. On home, Wardrobe is a PLAY-style text link, distinct from the quick-mode chips.
