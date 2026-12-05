# Changelog

## v0.26.0 — 2026-12-05

Shop and wardrobe sets reworked, a weekend bonus badge, a reset for Custom rules and branded sign-in mails.

### New

- The shop's set buy bar lists every item of the set with its price, strikes through the ones you own and shows what you save.
- The shop hides sets and items you already own. A new setting, "Show owned items in the shop", brings them back in New and Sets.
- Custom rules have a button that resets every modifier to its default.
- The weekend bonus shows as a small "Weekend ×2" badge on Home and Play; tap it for details and a countdown.
- Sign-in and account-deletion emails in German and English now come as branded mails with the Wobble Beach picture.

### Improved

- Eight sets now include a matching wobble colour or ball.
- Mild Custom modifiers (for example speed 1.25) count for standard quests; Custom speed 1.25 counts for the Turbo quest.
- Applying a set resets the slots the set does not cover, so the outfit matches the set.
- The wardrobe lists a set only when you own all of its parts.

### Fixed

- The selected wardrobe category chip no longer turns invisible after a tap.
- Security, performance and server optimisations.

## Stats
70 commits, 177 files changed, +2772 −933 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.25.0...v0.26.0

## v0.25.0 — 2026-12-04

Gingerbread items for Christmas, sets that bring their own colour and ball, link quality in online matches, and a faster start.

### New

- Gingerbread items for the Christmas season: an icing outfit, an icing smile, candy eyes and an icing swirl, plus a Gingerbread set that groups them in the shop.
- A set can now include a wobble colour and a ball. The Snowman set comes with the Snowman colour and the snowball.
- Online matches show the quality of the link to your opponent, and a notice when the game waits for the other player.

### Improved

- Online comes first on the Play screen, with search tiles, and the Play tiles appear faster.
- The game starts faster: the first load is about 89 KB smaller, because screens and flags load when they are first shown.
- Wobbles, their items and the camera move smoothly between frames, also after the game corrects an online opponent's position.
- Long item names in the shop and the wardrobe wrap instead of being cut off.
- With a mouse, standard buttons, chips and tabs light up on hover, and the gear and the gold chip react when you press them. On touch screens, a hover look no longer stays after a tap.
- Achievement progress lines on phones break in sensible places.
- Profiles that live on the server show a steady offline status when the server is out of reach.

### Fixed

- Players can no longer move during the countdown before a match.
- Career started from the home quick-play row no longer opens zoomed in.
- Achievement badges count rewards from the server correctly.
- The offline icon no longer flashes while the game first reads your gold.
- Security, performance and server optimisations.

## Stats
160 commits, 478 files changed, +7531 −794 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.24.0...v0.25.0

## v0.24.0 — 2026-12-03

Career mode, season tabs in the shop, and custom rules with tabs and help.

## New

- Career: beat a ladder of named bot opponents, league by league, with a boss at the end of each league. Your first win against each opponent pays gold, and your progress stays in your save and account.
- Career has its own card on the Play screen. After a career match it also shows in the home quick-play row, and New round on the result screen starts your next opponent.

## Improved

- The shop shows one tab per active season, each with its own countdown above its items.
- Set cards show one wobble wearing the whole set, at the size of a normal item card, and the set's rarity.
- The bot's play style is now always picked at random and no longer shown.
- Custom rules are grouped into tabs, and each rule has a help tip that explains what it does.
- Player names and scores in dark and light player colours are easier to read.

## Fixed

- Switching a custom rule such as speed-up rally no longer scrolls the list back to the top.
- Picks in dropdown lists work again on iPhone and iPad.
- The weekend bonus notice and the weekend pay always use the same time.
- Security, performance and server optimisations.

## Stats

83 commits, 327 files changed, 5822 insertions(+), 1336 deletions(-)

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.23.0...v0.24.0

## v0.23.0 — 2026-12-02

Bot personalities with named play styles, eight new match modifiers, and continent and country leaderboards.

## New

- You can pick a named play style for the bot, or let the game choose one at random. Each style has a strength and a weakness. Classic is the old bot.
- Custom matches and weekly events have eight new rules: net height, ball bounce, blob size, jump power, speed-up rally, golden point, time limit and catch-up.
- Continent and country leaderboards open next to the global one. After you play ranked, you can change your country once in 30 days. Players who stopped playing drop off the global board.
- Share an invite link with a friend. You both get 200 gold, and your friend is asked before the game keeps the code.
- Matches on Saturday and Sunday pay double XP and gold. Home and Play show how long the weekend bonus lasts, and the result screen names the extra.
- New beach sets: Ice cream seller, Sandcastle, Seagull, Surfer and Shark, plus eight animal bodies with their sets.
- Dozens of new sets made from existing items, among them Ballerina, Rock star, Nerd, Rapper, Tourist and Penguin. Mummy and Vampire are now Halloween sets.
- Your account number shows in the Account tab, and you can copy it. It never changes.

## Improved

- The shop has three tabs: New, Seasonal and Sets. You buy older single items in the wardrobe. Seasonal windows stay open for at least 14 days.
- The shop and the wardrobe group cosmetic sets into categories.
- You can play a tournament with the Custom rules from the solo setup and change them in a popup. A Custom tournament pays podium gold from 15 points.
- Settings tabs and quest names fit at 130% text size.
- The home wobble stands above the quick-play row, home badges are coloured by meaning, and reward toasts show the icon of what you got.
- On narrow landscape phones the brand stays visible, and the background search shows as one small pill on every screen.
- The shop and the wardrobe share one bar for the selected item.

## Fixed

- A tap now closes a toast or opens a home entry while it slides in.
- The fullscreen offer and the save-choice popup show on the beach board and close with a tap.
- The shop card is sharp when it sits in the centre.
- The main button of the control bar is yellow again.
- Security, performance and server optimisations.

## Stats

395 commits, 1101 files changed, 17419 insertions(+), 4160 deletions(-)

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.22.0...v0.23.0

## v0.22.0 — 2026-11-28

A weekly quest for the event of the week, a Play menu in three groups, and the online screens on the beach board look.

### New

- **Event quest.** A week with an event can bring a weekly quest for it: finish three event matches, against a bot or online, and claim 150 gold. You do not have to win. The quest ends when the event ends, so claim it before then.

### Improved

- **Play menu.** The modes sit in three groups: Solo, Local and Online. The event banner is smaller and shows a short countdown.
- **Online lobby.** The lobby uses the beach board look, and the rule dropdowns line up in one column.
- **Online status.** The screen that shows your connection and the search uses the beach board look.
- **Online end screen.** The end of an online match shows on a beach board with the result, the score and the match stats.

### Fixed

- Security, performance and server optimisations.

## Stats
37 commits, 220 files changed, +3715 −623 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.21.0...v0.22.0

## v0.21.0 — 2026-11-28

A zoom level setting for big screens, a wardrobe that fits small phones, and more menus on the beach board look.

### New

- **Zoom level.** A bar at the bottom of the screen has a slider that makes the court smaller on big screens. You see the change live and can Cancel or Save. The level is stored per device. On a phone in portrait the court already fills the width, so the setting is off there.
- **Help tips.** The leaderboard switch and the profile now have a help tip that explains what hiding does.

### Improved

- **Wardrobe on small phones.** The colours sit in one line beside the buttons. Gold and the rarity help show above the figure. A sideways swipe changes the category, and the sheet is taller on short screens.
- **Beach board menus.** Tournament setup and the online pause use the beach board look. The buttons at the foot of the game over board match the other boards.
- **Match setup.** Custom match choices use dropdowns.
- **Display settings.** Graphics are grouped as chips (Clouds, Sun, Sea, Shadows, Particles). Gimmicks and the FPS counter have their own switches.
- **Menu cards.** Popups no longer grow very tall on big desktop screens.
- **Quests.** The quests screen scales with the screen on desktop, so it reads well at every size.
- **Event popup.** The bot difficulty uses the same chips as the other settings.

### Fixed

- The bottom bar of the main menu is more compact on small and folded phones, so it takes less room.
- Claiming a live achievement tier that pays no gold now works.
- The bot difficulty in the event popup keeps its label when the popup refreshes.

## Stats
117 commits, 318 files changed, +7014 −1846 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.20.0...v0.21.0

## v0.20.0 — 2026-11-27

A fullscreen offer, a ball marker at the top edge, new shop prices, and gold and XP booked on the server for signed-in players.

### New

- **Fullscreen.** The main menu offers fullscreen once, and Settings has a switch for it. Browsers that cannot go fullscreen show a hint to add the game to the home screen. The offer waits while you arrive through an invite or room link and opens when you are back in the main menu.
- **Ball marker.** When the ball flies above the screen, a round marker at the top edge shows your ball, spinning, and its height. It keeps a readable size on phones.
- **Server economy.** For signed-in players the server now books gold, XP and quest rewards. Guests keep the local economy.

### Improved

- **Shop prices.** Cosmetics are priced by rarity, with a fixed step for each colour variant.
- **Quest countdown.** The time to the next daily and weekly quests shows days, hours and minutes in your language, in a larger line.
- **Hair and hats.** Six hairstyles fit the turned head. Five head items sit lower, and the diving helmet sits close to the head at the front.
- **Freckles** are smaller: six dots spread over the cheeks.
- The main menu shows your new gold and XP right after a local match.
- Achievement previews show what a tier pays and whether you can claim it.

### Fixed

- The buttons at the top right keep clear of the notch and the rounded corners on phones.
- A click on the hidden net post in the home scene plays no sound.
- Ground effects in the home scene no longer show through objects in front of them.
- Freckles no longer reach past the body outline.

### Under the hood

- Encrypted daily backups of the database and the deletion journal, with an off-host copy kept for 14 days.
- All server time runs through one clock, and every signed-in request of the client goes through one adapter.

## Stats
256 commits, 491 files changed, +10111 −2126 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.19.0...v0.20.0

## v0.19.0 — 2026-11-26

The result screen and the tournament bracket move onto the beach board, bot matches start at once, and the leaderboard marks provisional ranks.

### Improved

- **Result screen on the beach board.** It repeats the match stats, and "Neue Runde" is the first Tab stop.
- **Tournament bracket on the beach board**, like pause and match setup.
- **Bot matches start at once** for signed-in players.
- **Leaderboard.** A rank from few matches shows as provisional. A verified ranked result appears on an open board within 60 seconds.
- After a ranked match, the next search starts from your new rating.

### Fixed

- The result's Exit button has the height of the other controls.
- The award lines on the result keep their figures aligned.

### Under the hood

- Preparation for gold and XP booked on the server. Nothing changes for players yet.

## Stats
159 commits, 333 files changed, +13348 −2553 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.18.0...v0.19.0

## v0.18.0 — 2026-11-24

Ranked duels with a rating and a leaderboard, an Online card on the play screen, and drawn icons in place of emoji.

### New

- **Ranked duels.** Signed-in players can search for a ranked 1v1. The server checks both results and updates an Elo rating after each match.
- **Leaderboard.** The top 100 and your own rank, refreshed while the screen is open. "Hide me" in the profile settings keeps you off it.
- **Rating on the end screen.** After a ranked match the end screen shows the rating change, and "Nochmal Ranked" starts the next search.
- **Online card.** Quick match, Ranked and "invite a friend" start from one card on the play screen.
- **Cosmetic sets.** The shop has a Sets tab, the wardrobe wears a whole set at once, and an achievement counts complete sets.
- **Rebind keys and pad buttons** in Settings, Input.
- **Imprint and privacy pages.**
- Five weekly quests instead of two. Quest gold is paid at a claim button.

### Improved

- **Pause and match setup** sit on the beach board, like the other menus.
- Flags, the robot mark, profile marks and reactions are drawn icons, the same on every device.
- The touch reaction picker opens where you tap.
- The control hint stops once every seated profile has 10 games.
- Dropdowns show an icon per option; home rail tooltips open beside the icon.

### Fixed

- A ranked match that loses its link at 0:0 no longer counts.
- Quitting a ranked match past the reconnect window counts as a loss for the quitter.
- Long labels fit the home bar and quest tabs.

## Stats
378 commits, 941 files changed, +23234 −2115 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.17.0...v0.18.0

## v0.17.0 — 2026-11-21

More than a hundred new cosmetics, 18 patterned skins, a Seasonal shop tab and a calmer Purist mode.

### New

- **107 new cosmetics.** Hats, hair, outfits, faces and eight new balls, from knight helmets and cowboy hats to a penguin costume and a pumpkin ball. Seasonal pieces show up in a new Seasonal shop tab only while they can be bought.
- **Patterned skins.** 18 new body skins, from zebra, tiger and camouflage to a sunset and a pastel rainbow, 200 gold each. Bots and random picks wear them too.
- **Equip button.** The wardrobe has an Equip button, and the shop and wardrobe share one footer.
- **Purist mode** turns the beach gimmicks off, hides gold and shows the mode on the logo.
- **A match behind onboarding.** New players see two bots play on the beach behind the welcome panel.
- Quests show live reset countdowns.

### Improved

- **Gold** looks the same everywhere, and tapping it on the home screen opens the shop. The rarity legend sits in the shop header.
- **Home screen.** The version sits above the logo and the weekly event chip is orange.
- **Panels.** The close button is centred, panels have more room, and tooltips are clearer. Menus keep their zoom when a panel opens.
- **Profile.** The profile panel is tidier, and achievements can be filtered.
- Credits moved to Settings, under About. Languages show their name in your language and in their own.
- Hats and hair follow the shape of the head when it stretches.

### Fixed

- The menu focus ring no longer sticks, and cloud tops are no longer cut off.
- Paused online matches count in your stats, and a pause over a result no longer counts as playing for quests.
- Security, performance and server optimisations.

## Stats
422 commits, 1423 files changed, +18388 −3440 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.16.0...v0.17.0

## v0.16.0 — 2026-11-19

Six new languages, a new look for the home screen and panels, drawn icons in place of emoji, and week-long quests.

### New

- **Six new languages.** The game now speaks Spanish, Italian, French, Polish, Turkish and Danish. Pick your language in the settings. The wording may still improve.
- **New look.** The home screen has a lobby layout, and menus open as beach-board panels with one shared open and close movement. The wardrobe has the new look too.
- **Drawn icons.** Game modes, rules, the shop and wardrobe categories, locks, awards and popups use drawn icons in place of emoji.
- **Weekly quests** are bigger goals for the whole week and pay more gold. Your current weekly quests start fresh with this version; daily quests and earned gold stay. A help button on the quest board lists the modes where quests do not count.
- **Quick play.** The home screen offers buttons for the mode you played last, the mode you play most, and the weekly event.
- **Beach life.** Crabs come in new colours, with a rare gold one. Shells lie on the sand, a clam opens when you tap it, and a hermit crab hides in its shell.
- **Settings** are sorted into tabs: General, Input, Display and Sound.

### Improved

- **Phones.** The play screen and headlines fit small screens, cards are no longer cut off in landscape, and controls are more compact on all screens.
- **Popups.** Achievement and notification popups are compact and stack, and the quest popup shows one line per quest.
- **Shop prices** are more varied, also per colour.
- Panels close with a tap outside them, and scrolling areas fade at their edges.
- A quest that is complete but not yet credited shows a saving mark.

### Fixed

- The version number no longer shows on the play and online screens.
- Replays show the players' country flags.
- Security, performance and server optimisations.

## Stats
546 commits, 1240 files changed, +31321 −3540 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.15.0...v0.16.0

## v0.15.0 — 2026-11-15

Quests, weekly events, a winter wardrobe, the shop is back, and menus work with a gamepad.

### New

- **Daily and weekly quests.** A quest board sets daily and weekly goals that pay gold.
- **Weekly events.** Each week brings a special game mode with its own rules, against bots and online.
- **Winter wardrobe.** A Christmas set, a Snowman set and a wrapped-present ball, on sale in winter. Seasonal items can only be bought in their season.
- **The shop is back.** It has its own screen with the wardrobe's categories and a Featured view with the newest items and what is in season. Colours are shown like in the wardrobe; what you own is dimmed, and items you own in every colour are hidden.
- **Gamepad menus.** With a gamepad you can move through all menus, confirm, go back and pause.
- **Gold** has a metallic shine, and the start screen explains the game and lets you pick a language.
- **Settings:** the effects volume can be typed in as a number.

### Improved

- **Fairer rewards.** Longer matches pay more, and leaving a running online match counts as a loss.
- **Wardrobe:** grids fit the screen better, thumbnails scroll, tapping outside the drawer closes it, beards fit side-facing figures, and the monocle sits over the right eye.
- **Settings** keep their place when you toggle a switch.
- Online play and cloud saves are more robust.

### Fixed

- The Credits screen has the right background.
- A pending save choice is kept when you log out.

## Stats
291 commits, 742 files changed, +18269 −2459 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.14.0...v0.15.0

## v0.14.0 — 2026-11-13

Level rewards, one online save per account, and a sturdier online game.

### New

- **Level rewards.** Every level-up pays 20 × level in gold (40 × level at levels 30, 40, 50 …). Levels 5, 10, 15 and 20 unlock a gold headband, cap, wizard hat and crown that the shop never sells. The profile shows the next reward, and the result card says "Level-up! +N Gold". Profiles that are already past level 1 get the rewards for those levels at their next match.
- **One online save per account.** When the device save and the account save both hold progress and differ, a popup lets the player keep one; the other save is deleted everywhere. Equal saves, an empty side or an unchanged device save resolve on their own. Account snapshots are gone. A failed write, a reload or a second tab never loses a save, and the choice reopens until it is settled.
- **New achievements:** online wins, wardrobe collector, gold earned, reactions sent, replays watched, logo ball, rematch, house rules, newsreader and a hidden polyglot.
- **Main menu:** the version number sits above the logo, and the icon buttons show a styled label on hover and keyboard focus.
- **News** count unread posts from the day of your previous visit when you are signed in.
- **Settings** explain how to trigger the reaction wheel for each input method.
- **Sound:** fuller hits, a rubber wall, a mesh net and shorter whistles. The UI library has a sound page that plays the game's own audio.
- The post-round screen shows the win streak above XP and gold.

### Fixed

- The link-drop and reconnect engine specs no longer race the page; a flaky deletion spec in WebKit is settled.
- Collector achievements now fire when a level reward completes a stage.

### Internal

- The online service is split into attempt, signaling, reconnect and cosmetics parts; a superseded attempt can no longer touch its old link.
- The server stores last-online and previous-visit per account, and records first-party visits and funnel events without IP, user agent or account id. A passive heartbeat no longer extends an idle session.
- `/healthz` reports the release version and the same readiness as the cloud gate. TURN relay bandwidth, quota, port range and credential lifetime are set from a measured match rate.
- New screens and components must have a UI-library entry; `check:ui-library` fails for unmapped ones. Playwright runs make no sound. ESLint ignores rota worktrees. The full gate now runs locally before each merge, not in CI.

### Deploy notes

- Migration 015 drops the `account_snapshots` table for good; an older API image cannot run against the database afterwards, so do not roll back the API image past this release. Migrations 013, 014 and 016 add visit tracking and last-online columns.
- `ACCOUNT_MAX_SNAPSHOTS` and `ACCOUNT_MAX_SNAPSHOT_BYTES` are gone; remove them from `deploy/.env`.
- The TURN relay port range is now UDP 49160–49999: open it in the firewall before recreating coturn.
- `deploy/docker-compose.yml` now passes every operator-tunable server setting to the API, so overrides in `deploy/.env` that had no effect before take effect after the recreate. Check them.
- `deploy.sh` writes `SIGNAL_BUILD_IDS` on deploy and rollback (`SIGNAL_BUILD_GUARD`, default on): quick-match clients on an old build are refused until they reload. New optional `ENV_FILE`, `ENV_BACKUP_DIR` and `KEEP_ENV_BACKUPS` control the env backups.

## Stats
109 commits, 509 files changed, +8046 −1736 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.13.0...v0.14.0

## v0.13.0 — 2026-11-11

Emoji reactions, livelier bots, stats from the pause menu, a sign-in code in the login mail and an onboarding start screen, plus a large hardening pass over online play, accounts, the server and the deploy.

### New

- **Emoji reactions** in a match, picked from a radial menu, with a lockout that grows when they are spammed. (#869)
- **Livelier bots.** Bots wiggle, hop and react to points. (#870)
- **Stats and achievements from the pause menu.** The stats screen shows the running game as a preview, and recently unlocked achievements come first. (#863, #864, #867)
- **Onboarding start screen** with the logo and a login choice. (#868)
- **Sign-in code.** The login mail carries a 6-digit code next to the link. (#874)
- **Effects volume** as its own setting. (#900)

### Changed

- Fonts are self-hosted, and only the active language is loaded. (#907)
- A freed seat in an online room is held for its player for 60 s, but only while a match runs. In a lobby the seat is free at once. (#896, #920)
- A guest device that the server no longer knows registers again in the same session, without a message. (#921)
- Translated counts pick singular or plural word forms. (#887)
- The host waits for a guest as long as the server keeps an idle room. (#888)
- Rendering does less work per frame: skin, HUD fit, match status, canvas rect and blur were cut, and the static background layers are cached. (#904, #926)
- The reduced-motion system preference no longer changes the start defaults of ambient effects. (#922)

### Fixed

- A double-elimination loss counts once. (#885)
- Four client storage and sync bugs, tab scope, the sign-in link and the replay index. (#872, #902)
- Online link: ICE `disconnected` handling, relink from the settled side, cheaper prediction. (#901)
- Keyboard focus moves after non-pointer navigation, and arrow keys include links. (#889)

### Accessibility

- Markup for menus, canvas, toast and noscript, better contrast, a visible focus ring and accessible names. An axe scan runs in the tests. (#875, #905)

### Security and server

- Anonymous quotas: unused devices expire, shared replays have a ceiling, idle signalling sockets are closed. Quick match can be limited to the deployed build ids (`SIGNAL_BUILD_IDS`). (#862, #896)
- Auth budgets and login limits are stricter, `/preview` and `/ice` limits key on the IPv6 /64 and are lower. (#861, #886, #895)
- The edge enforces a Content-Security-Policy and bounds request size and upstream time. (#894, #927)
- Containers run read-only, without extra capabilities and not as root. Base images are pinned by digest and pnpm by hash. The API image is slimmer and carries version labels. (#825, #866, #897)
- New `/healthz` route, a request log without secrets, and a ping script for healthchecks.io. (#892, #924)
- Account poll and guest push cost less on server and network. Pool, shutdown and start-up paths are bounded. (#873, #898)

### Deploy notes

- Deploy client and server together. Migrations 010 to 012 only add columns, an index and a table.
- The web container listens on 8080 and no longer runs as root. Do not set `SITE_ADDRESS=:80` in `deploy/.env`.
- `deploy/migrate.sh` needs a running, healthy `db` and no longer starts or recreates it. It runs `node dist/migrate.mjs` in the API image. (#899, #925)
- `deploy/deploy.sh` does the scripted deploy with health check and rollback. Run it before building images by hand, or it cannot tag the rollback images. (#893)
- Copy the edge snippet by hand, validate the full Caddy config and reload. The enforced CSP in this release allows the self-hosted fonts.

### Internal

- One gate command (`pnpm gate`) with a shared build and parallel steps, used by rota and by CI after each merge. PostgreSQL integration tests, a soak test for rooms and signalling, vitest 5, ESLint, coverage and supply-chain guards. (#899, #903, #906, #914, #923)
- MIT `LICENSE` and a licence check for shipped dependencies. (#908, #911)
- Refactors without behaviour change: wire contract as a package with a layer-order test, online service split, pause and account cloud state machines, storage upgrade decisions, navigation modules, fewer UI casts. (#912, #913, #915 to #918)

### Known issues

- One online test (`710 a dropped link reconnects`) fails in about one of three runs. It is tracked in #910.

## Stats
231 commits, 827 files changed, +14099 −2411 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.12.0...v0.13.0

## v0.12.0 — 2026-11-10

Sixteen new cosmetics, four balls and eight colours, a compact variant bar in the wardrobe, a loading screen and a funny 404, and a security pass over login, rate limits and online play.

### New

- **Sixteen cosmetics.** Diving mask, heart glasses, star glasses, 3D glasses and ski goggles (eye line); tongue, lollipop and fangs (mouth); whistle, bow tie and gold medal (neck); swim ring, striped swimsuit, Hawaiian shirt, life vest and hero cape (body). Colour variants where the part has them. Mouth parts replace the expression mouth they would double. (#675, #676, #677)
- **Four balls:** coconut, pufferfish, disco ball and eight ball. (#674)
- **Eight colours:** Bordeaux, Peach, Sand, Mustard, Lime, Petrol, Lavender and Magenta. The colour grid is now ordered as a hue gradient. (#673)
- **Variant bar.** Colour variants of an item open in a bar at the bottom of the wardrobe for every slot, with one name, one gold balance and larger dots. The buy and wear action stays in the bar when the first colour is already owned. (#671)
- **Loading screen** with the spinning main ball, and a **404** for unknown paths: a static page from the server and a not-found screen in the game for unknown routes. (#669, #670)
- **Home screen.** Sixteen taglines under the logo; on desktop the tagline is wider and centred under the logo. The desktop news heading shows the unread count as a raised badge. (#741, #740)

### Changed

- Head shape and hair are one exclusive wardrobe choice. The wardrobe opens on its first visible tab, and Wardrobe is a PLAY-style text link on the home screen. (#667)
- The disconnected Gamepad chip shows a plain label and explains at the chip when clicked, with one tip open at a time. (#738)
- The news overlay opens at the top, with a yellow Close at the bottom right and paging on the left. The home news icon is centred. (#659, #658)
- Profile Close returns to the overlay's opener in one press, also after tab switches. Close on Stats returns to where the overlay was opened. (#661)
- **Architecture.** OnlineMatch owns the online connection, SyncOutbox is its own module, online play shares the scenery seed, UI contracts are separate from device probes, behaviour moved out of `wire()` into per-area builders, and the switch and tab row are shared atoms. No behaviour change. (#592, #537, #533, #539, #538, #532, #679)

### Security

- **Login.** Login links are bound to the browser that requested them (`__Secure-wobble_login` cookie). Login mails are capped per IP, per address and globally per hour and day. Duplicate `wobble_session` cookies are refused. (#702, #716, #703, #728, #727)
- **Rate limits** key on the trusted-proxy client address and on the IPv6 /64. `/preview` is rate-limited, `/signal` joins and quick-match listings are counted per IP. (#700, #718, #704, #729)
- **Online play.** The guest checks forfeit and AFK claims, and the host's rules in quick match and rematch, against its own state. A reconnect keeps the peer's pinned DTLS fingerprint. The lockstep tick window and sync resends are bounded. (#706, #726, #710, #712)
- **Server and edge.** Stats counters are whole numbers and escaped (stored XSS). Percent-encoded and dot-segment paths no longer pass the cloud gate. Raw server errors are hidden, replay ids must be UUIDs, and replays are capped at 3 hours of ticks. Room metrics older than 30 days are deleted. The edge sends `frame-ancestors`, `X-Frame-Options` and a report-only CSP. `TURN_SECRET` moved off the coturn command line into a config file, and `.env` files stay out of the Docker build context. (#709, #705, #734, #724, #725, #707, #720, #721, #730, #732)
- `wbsignal` and STUN-only overrides work only in dev builds against loopback, and the HTML escape helper encodes single quotes. The audit triage is in the docs. (#722, #723, #713)

### Fixed

- Selecting an owned colour in the wardrobe recolours the blob again. (#666)
- The switch check mark sits inside the knob, not above the toggle. (#668)
- A hidden menu no longer covers the match, and the desktop wardrobe title shows again. (#651)

### Deploy notes

- Pull the repo on Eve before you recreate the API container. The API now takes `TRUST_PROXY` only as a list of proxy addresses or names and refuses `1` or `true` at start; the compose file sets `loopback,uniquelocal` (#718).
- Sync the Wobble Caddy snippet (frame headers, report-only CSP), validate the full configuration and reload Caddy. The web container's own Caddyfile now keeps the edge `X-Forwarded-For` on the `/preview` hop.
- Recreate coturn (secret file) and web.

## Stats
217 commits, 598 files changed, +8455 −2115 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.11.0...v0.12.0

## v0.11.0 — 2026-11-09

Ten new cosmetics and a Random ball and colour in a reordered wardrobe, a news panel on the home screen, smoother ball motion, one input device per player, and a client-server contract shared from one package.

### New

- **Ten cosmetics.** Nerd glasses and Monocle (eye line), Lipstick lips and Big grin (mouth), Scarf and Bandana (neck), Space suit and Rock'n'roll jumpsuit (body), Pompadour hair and Cyclops eye. Colour variants where listed; 125 gold base, 90 per variant. (#569, #570, #571, #572, #573)
- **Random ball and colour.** Colour and Ball are the first wardrobe categories, colours sit in a compact swatch grid, and both categories get a Random tile. A Random pick rerolls after every match except bot vs bot, when you click the menu ball or blob, and when you leave to the menu. Tournament colours still come from the bracket; Random ball applies there. Online opponents see the drawn value. (#584)
- **News panel.** The home screen shows the three newest posts; phones and short screens get a round icon with an unread badge instead. Articles open at `#/news/<id>`. A post counts as unread for seven days, per device, never synced. `pnpm news:draft` drafts a post from the newest CHANGELOG section and folds security, server and deploy bullets into one line. (#578)
- **One input device per player.** Each player picks exactly one device, WASD or Touch by default. The gamepad is listed but disabled until a pad connects. Saved multi-device lists migrate to one device; a desktop "auto" becomes Mouse. The vs-bot setup drops its input and player rows: device, name and colour come from the active profile. (#564, #563)
- **Smoother motion.** Ball, blobs and trail are blended between the 60 Hz sim ticks, so 120 Hz screens see no stepping, and the ball trail fades with speed. The sim and its checksums are untouched. (#582)
- **Pause overview with every custom rule.** The pause screen lists each rule that differs from the default and shows the real speed label (Slow, Normal, Turbo, Hyper) instead of "Custom". Online shows the host's rules. (#549)
- **UI library.** `pnpm ui:library` serves a catalog of every screen state on a white sheet; `pnpm check:ui-library` and `pnpm test:ui-library` cover it. Contract tests inside `pnpm check` fail when a screen gains a control the catalog does not map. (#567)

### Changed

- Phone HUD: score 42 px, names 20 px. Touch controls hide at game over while keyboard and gamepad stay armed for the rematch keys. The post-game reward block shrinks to +XP, +gold, a level pill and one line (Streak ×n, or "Level up!"); the gold-parts, multiplier and "to go" texts and their i18n keys are gone. (#583)
- The locked 2P quick button is hidden on the main menu until a gamepad lifts the lock. The short-phone layout applies up to 700 px height, so the profile pill clears the tagline at 375×667. (#574, #544)
- The ball keeps the finished rally's skin through point, set end, game over and pause, and switches at the next serve. (#540)
- An agreed online forfeit settles like a win for the winner: streak up, achievement toasts, still no XP or gold. The loser's streak breaks. Replay routes answer 404 for not found and 400 for an invalid choice instead of 409 for both. (#605)
- A scored AFK win pays the reward-streak multiplier on top of the AFK base; the first AFK win is 1.0×. (#542)
- A failed account deletion shows the request button again plus "Ausblenden"; retry works without a reload. (#541)
- **Architecture pass.** The client-server route table lives in `packages/shared`, peer and signaling messages are validated at one boundary, server routes share one auth and error-to-status policy, game settlement is one pure function, storage has one doc-key codec and a streak codec, and screens come from one typed registry with narrow per-screen ports. No behaviour change beyond the fixes below. #591, #592 and #595 stay open as partial. (#604)

### Fixed

- Deleting a cloud replay no longer fails with 400: a bodyless DELETE sent a JSON content type. (#604)
- Sync: a failed local streak write no longer pushes a streak tombstone, a rejected key is no longer re-pushed on every flush, and a delete in a second tab survives an owner pull in the same millisecond. (#604)
- Online AFK settlement no longer stalls on fractional afk-prepare deadlines. (#604)
- Tournament seeds shuffle without bias, and side B never gets side A's colour from an empty pool. (#604)
- A colour picked in bots mode is no longer overwritten by a stale roll after switching to bot or 2P. (#543)
- A stale Turbo choice no longer caps per-point gold at 10 in a local Custom match. (#546)

### Known

- The UI library case `game-over-awards/streak` is red since the slim reward block (#598). `pnpm test:ui-library` is outside `pnpm check` and the merge gate.

### Design records

- Menu navigation rework (#453): brainstorm, demo and the settled design note under `docs/design/2026-11-08-menu-navigation*`. Reward card variants (#581) in `docs/design/2026-11-08-reward-card.html`.

## Stats
212 commits, 752 files changed, +16677 −3104 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.10.0...v0.11.0

## v0.10.0 — 2026-11-08

Profile and account merge into one Spieler overlay with a Konto tab, stats get their own screen, and every overlay closes with the same button.

### New

- **One player overlay.** Profile and account are two tabs, Profil and Konto, under the same pill header. Close works from either tab through one rule set. `/profile/account` is the tab's route; `/account` stays as an alias for e-mail links and bookmarks. Without an account service the tab row is hidden and the profile looks as before.
- **Konto tab rebuilt.** One identity line, one status line and at most one action per state, picked by a single selector. Pending confirmation comes first, then account status, then save status. Candidate cards appear only when there is a choice, backups are a sub-view with their own Back, and the guest-save link needs a session plus a held guest save. The status line is one live region that announces only when its text changes.
- **Stats screen.** Stats and achievements leave the profile and open as their own screen with a yellow title and two chips. Close returns to wherever it was opened from, and the profile with its pending edits stays open underneath.
- **Account state on the profile pill.** The pill shows a check when signed in and a dot when not, and its accessible name carries the state. The dock button that duplicated this is gone, and the account nudge bubble now hangs above the pill on every layout.
- **Deletion as a link and a box.** Profile and account deletion share one pattern: a red text link that expands to a box with one sentence, Cancel and a countdown on the go button. Targets are 44 px high, and the box opens by itself when a deletion e-mail link arrives.
- **Signed-in e-mail.** `GET /account` and `POST /account/confirm` return the account e-mail, so the Konto tab can show which account is signed in. A client that meets an older API during a deploy treats the missing field as optional.
- **Copyable room link.** The online room link drops the `#/play/online` hash and sits in a read-only field with a copy button.

### Changed

- Only the button that leaves an overlay says "Close". Buttons that step back inside an overlay keep "Back": Stats to profile, and Settings opened from the pause list. Closing the profile still saves and toasts when a field changed.
- The pause headline is yellow like other highlights, and the "Esc = Resume" hint is gone; Esc still resumes.
- Unhashed public files (og-image, favicons, touch icon) get `Cache-Control: max-age=86400, must-revalidate` on the edge Caddy. Reload the Caddy config on deploy.
- Removed i18n keys: the per-state `account.*` status texts and `account.save.*` labels the old Konto overlay used, the profile `save`, `saveClose`, `close` and `pick` keys, and `account.dock.*` (now `account.pill.*`).

### Fixed

- Escape dismisses the account nudge and focus returns to the pill.
- The Konto tab no longer shows up to five action buttons at once.

### Design records

- Mockups under `docs/design/`: the profile-and-account merge (#475), and the on/off switch and tab atoms (#532) for a later release.

## Stats
50 commits, 160 files changed, +2261 −662 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.9.0...v0.10.0

## v0.9.0 — 2026-11-07

Colours become wardrobe cosmetics, Custom rules reach bot matches and pay out, and the in-match toolbar shrinks to a burger.

### New

- **Colour as a wardrobe cosmetic.** Rot, Blau, Grün, Gelb and Orange are free; the other 16 colours cost 75 to 300 gold. The wardrobe gets a Colour category with swatches, preview and buy. The profile editor loses its colour row, onboarding offers the free five, and bot, two-player and tournament pickers only show colours the relevant profile owns. Existing profiles keep their colour through the migration.
- **Custom rules in bot matches.** The bot setup gets the Standard / Custom switch with the same rows as local two-player setup. Every Custom match now awards XP and gold with the normal formula; the "Custom online pays 0" rule is gone. The gold extra per won set follows the points target (5 → 1, 10 → 3, 15 → 5, 21 → 8, 25 → 10), so a Turbo match pays 3 per set.
- **Wardrobe entry and coloured dock.** A "Garderobe" / "Wardrobe" row sits below the mode row. Dock icons and the settings cog carry palette colours on their white discs.
- **In-match toolbar.** In a match the menu button is an icon-only burger that turns into an X while paused. The cog is hidden in a match; Settings sits in the pause list between Resume and End game.

### Changed

- **Cloud save routes move to `/v3`.** Old clients on `/v2/sync` and `/v2/account/saves` get 426 and keep their stored state; deploy the api container before web. Profile inventories are version 2 and carry colour ids.
- Short portrait phones get a lower main-menu stack so the second menu row clears the tagline.

### Fixed

- The profile pill refreshes at once when the wardrobe equips a colour.
- The toolbar X is named for the screen that is visible, not one navigation late.

## Stats
18 commits, 481 files changed, +1447 −554 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.8.0...v0.9.0

## v0.8.0 — 2026-11-07

Online matches now end idle players fairly, gold comes from points scored, and the menu gained sound and polish.

### Online play

- Idle players get a warning after 15 s and lose the match after 30 s while play continues; the result is settled at an agreed cutoff with the normal score hierarchy and credited exactly once on both peers, also across a reconnect (`576785b`, `b836f82`, `5b54470`, `0f5d652`, `fb094ac`).
- The idle clock pauses during any pause, idle wins count for streaks, and scripted matches stay active (`d22bf3d`, `34c1f4c`).
- Two-browser coverage of the whole idle flow and a rules doc (`8d7d2e3`, `9f7c13d`).
- The server refuses a weak `TURN_SECRET` at start, shares the ICE rate constants with the client and pins the fallback servers (`7fca4af`).
- Anonymous connect failures share one contract between client and server (`c5eeb51`); coturn runs with host networking and a corrected peer policy (`dcfc624`, `a14b438`).

### Gold and shop

- Gold is awarded for capped points scored, with set and match extras; quick-match rewards follow (`7d59068`, `972b265`, `3dbcee0`).
- Shop prices are rebalanced for the points economy (`647a30f`, `17e2a23`).

### Sound

- New Settings row "Point sound": whistle, bell or bu-bup (`0f8e40d`).
- Tapping the menu logo ball plays the ball-touch thump; the first touch tap unlocks audio on release (`1983e21`, `786c668`).

### Menu and HUD

- The logo stays visible, dimmed behind Replays, Profile, Settings and Account (`6d223b4`, `5febc22`).
- Local matches with a guest show plain names: no flag or level placeholders in the setup headline, HUD and spoken labels; replays keep the neutral flag (`c32945c`, `ab03a5f`).
- Profile stat numbers use the menu yellow; the FPS counter shows only in matches and on the main menu (`ed7117b`, `d3910d4`).
- Equipped balls show in the menu scene and the wardrobe frames the full scene (`2214e48`); the seal wakes while it walks away (`5aca6bd`).
- Short landscapes keep the setup controls in a usable scroll surface and sub-screen content follows its header (`777400a`, `e875c4f`); mobile reward cards stay clear of the painted match stats (`f3a6062`).
- The language survives history traversal (`f262b69`); the solo stick-jump help says the whole screen (`b1ce89a`); replay delete confirmation is styled and isolated (`8c7d313`).
- The link preview image is drawn with the game renderer and shows the Play-card wobbles (`48d033b`, `447955b`).

### Fixes

- WebKit no longer drops a click when a late account response re-renders a label: unchanged i18n text is not rewritten (`32ff80c`).
- Authenticated account transactions are centralized on the server (`fbc125b`).

### Tests

- Visual and online specs wait for painted geometry and frozen clocks instead of sleeping; control-hint placement is pinned to the real control anchors; references renewed where the UI changed (`21d63e6`, `e34fc0c`, `183ef04`, `50354b4`, `2f9035d`).

## Stats
76 commits, 538 files changed, +5057 −673 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.7.0...v0.8.0

## v0.7.0 — 2026-11-06

Replays mit Wiedergabe, Teilen und Konto-Speicher, Ballskins im Shop, Siegesserie-Bonus und Saison-Kulisse am Strand.

### Neu

- Replays: Beendete Bot-, Zweispieler-, Turnier- und Online-Matches werden aufgezeichnet. Das Replay-Menü zeigt die letzten 5 lokalen Aufzeichnungen, bei Turnieren mit Runde und Spielnummer. Die Wiedergabe läuft im echten Spielfeld mit Play/Pause, 5-Sekunden-Sprüngen, Vorspulen und einer Zeitleiste mit farbigen Punktmarken. Ein Replay lässt sich löschen. Lässt es sich nicht mehr abspielen, steht ein Hinweis da.
- Replays im Konto und per Link: Wer angemeldet ist, behält bis zu 20 Replays im Konto und sieht sie auf jedem Gerät. Fehlgeschlagene Uploads werden später wiederholt. „Teilen“ erzeugt einen öffentlichen Link, der nach 30 Tagen abläuft und ohne Anmeldung abspielbar ist.
- Ballskins kosten jetzt Gold: Das Logo ist kostenlos und Standard, jeder andere Ball kostet 100 Gold und liegt danach im Inventar. Im Spiel erscheint bei jedem Aufschlag der Ball des aufschlagenden Spielers, auch online. Bisher gewählte Bälle bleiben erhalten; die frühere Zufallswahl wird zum Logo-Ball.
- Siegesserie: Bot- und Online-Siege zählen als Serie. Ab dem zweiten Sieg in Folge steigen XP und Gold von 1,2-fach bis 2,0-fach ab Sieg 10. Eine Niederlage setzt die Serie zurück. Die Endkarten zeigen Serie und Bonus.
- Saison-Kulisse am Strand: Kürbisse zu Halloween, Weihnachtsmann mit Rentieren, Osterhase, Schneemann, Feuerwerk und weitere Gäste, nach dem Datum des Geräts. Sie sind reine Deko und ändern nichts am Spiel.
- Spielerbeschriftung: Menschen erscheinen mit Landesflagge und Level, z. B. „🇩🇪 Name (Lv 4)“, Bots mit Roboter und Schwierigkeit, z. B. „🤖 Name (Schwer)“. Das gilt im HUD, im Match-Setup und in der Online-Lobby.
- Neue Erfolge: „Screensaver“ für Bot-gegen-Bot-Zuschauen (10, 30 und 60 Minuten) und „5 Freunde über deinen Link beigetreten“.
- Das Konto sitzt im Hauptmenü-Dock neben den Erfolgen. Gäste ab Level 2 oder mit einem beendeten Match erhalten einmal am Tag einen kurzen Hinweis, ihren Fortschritt mit einem Konto zu sichern.
- Sprach-URLs und echte Adressen: Die Seite hat eigene Startseiten unter `/de/` und `/en/`. Bildschirme, Sprachwechsel und Raumcodes stehen in der Adresszeile, Zurück und Vor funktionieren. In einem laufenden Match pausiert Zurück zuerst und fragt nach.
- Raumlinks zeigen in Chat-Apps eine Vorschau mit dem Namen des Gastgebers.
- Online-Verbindungen, die direkt scheitern, fallen auf ein TURN-Relay zurück.

### Verbessert

- Die Pause zeigt eine reine Übersicht des laufenden Matches mit beiden Spielern, Satzformat, Tempo und Bot-Schwierigkeit. Die Eingabezuordnung für pausierte Teilnehmer bleibt erreichbar. Sind online beide pausiert, läuft der Auto-Ende-Zähler nicht weiter.
- Das letzte Profil lässt sich löschen, danach startet die Einführung. „Zurücksetzen“ in Statistik und Erfolgen entfällt.
- Verliert die Sitzung ihr Konto, steht „Du wurdest abgemeldet“ da, und das Spiel kehrt zum unveränderten Gastspeicher zurück. Abgelaufene oder bereits benutzte Anmeldelinks zeigen eine klare Fehlermeldung mit der Möglichkeit, einen neuen Link anzufordern. Ein unveränderter Konto-Wechsel auf einem Gerät löst auf dem anderen keinen Konflikt mehr aus.
- Touch: Bei „Stick hoch“ startet der Joystick überall im unteren Bereich, zusätzliche Finger springen nicht mehr. Die Start-Hinweise liegen über dem festen Stick und Sprungknopf. Bei „Stick hoch“ mit festen Steuerelementen zeigen sie eine Wischbewegung nach oben.
- Neigungsempfindlichkeit und Neustart der Kalibrierung stehen nur noch in den Einstellungen und nur, wenn Neigung gewählt ist. Die Wahl „Sprung per Knopf oder Stick“ steht direkt unter dem Eingabegerät.
- Der HUD am Desktop ist kompakter. Die Ziffern 1/2 an den Namen erscheinen nur bei gleichen Farben.
- Die Spielauswahl zeigt echte Wobbles statt Silhouetten. Menü-Akzente nutzen die Farben des Logos: Überschriften gelb, Auswahl blau, Zahlen weiß.
- Feinschliff: sichtbarer Fokus, 44-px-Touch-Ziele, kürzere Einblendungen, Tabellenziffern und sanftere Toast-Ausblendungen.
- „Bot gegen Bot“ behält die gespeicherte Spielerfarbe.
- Nach einer gescheiterten Online-Verbindung wird ein anonymer Bericht ohne IP-Adressen gesendet.

### Betrieb und Kompatibilität

- TURN-Relay (optional): In `deploy/.env` `TURN_SECRET`, `TURN_URLS` und `TURN_EXTERNAL_IP` setzen, coturn mit dem Compose-Profil `turn` starten, in der Firewall 3478/UDP, 3478/TCP und 49160–49200/UDP öffnen und `api` neu erstellen. Ohne diese Schlüssel läuft alles wie bisher mit STUN. Schritte stehen in `docs/deploy.md`, Abschnitt „TURN relay“.
- Datenbank: Migration 008 legt die Replay-Tabellen an. Sie läuft beim Start der API. Öffentliche Replay-Links laufen nach 30 Tagen ab, Kontolöschung entfernt die Replays des Kontos.
- Ballskins: Der Cloud-Speicher nutzt neue v2-Routen. Ältere Clients erhalten 426 und müssen die Seite neu laden. Offene Tabs mit altem Stand ebenfalls. Gewählte Bälle werden einmalig in Besitz und Auswahl umgewandelt.
- Frontend und API gemeinsam aktualisieren, die API zuerst: Sie muss mit den v2-Spielstandrouten laufen, bevor der neue Client ausgeliefert wird. Nach dem ersten Speichern von Ball-Ausrüstung darf die API nicht mehr auf einen alten Spielstanddecoder zurückgerollt werden. Das Online-Protokoll hat sich geändert (Ball, Land, Level, Pause-Status); beide Seiten brauchen denselben Build, nach dem Update beide Browser neu laden. Für Raumvorschauen die Container `web` und `api` neu erstellen, am Edge-Caddy ist nichts zu ändern.
- Neue Endpunkte: `GET /api/ice`, `GET /api/preview`, Replay-Routen unter `/api/account/replays` sowie öffentliche Share-Links, außerdem ein anonymer Verbindungsbericht.
- Replays: Aufzeichnungen sind neu in diesem Release, ältere Versionen haben keine. Ein Replay gilt als abspielbar, wenn die erneute Simulation die gespeicherte Prüfsumme trifft. Das Build-Kennzeichen spielt dabei keine Rolle.

### Entwicklung

- Die Engine-Tests starten Chromium ohne mDNS-Kandidaten und akzeptieren srflx-Paare. Das schließt die zwei bekannten Ausfälle (#329, #348).
- Die Account-Suite läuft als eigener Befehl `pnpm test:accounts`. Test-Sequenzierung für geteilte Sammlungen, Turnier-Auslosung und Pause-Aufnahmen ist deterministisch.
- Die Pixeltests sind auf das gemessene Inventar korrigiert, veraltete Legacy- und Rollback-Pfade sind entfernt. Neue Referenzbilder liegen jeweils in eigenen Commits.

## Stats

273 Commits, 679 Dateien, +12.834 / −1.439 Zeilen.

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.6.0...v0.7.0

## v0.6.0 — 2026-11-05

Einstellungen immer oben rechts, Touch-Steuerung mit festem Joystick und Sprungknopf, Raumlink sofort nach dem Erstellen und viele Feinschliffe.

### Neu

- Das Zahnrad für die Einstellungen sitzt jetzt auf jedem Bildschirm oben rechts: Hauptmenü, Spielauswahl, Match- und Turniervorbereitung, Spielplan, Online-Raum und im Spiel. Zurück oder Escape führt dorthin, wo man herkam; Entwürfe, Raum und Turnier bleiben erhalten. Im Match öffnet es zuerst die Pause.
- Touch-Steuerung: Der Joystick steht standardmäßig fest unten links, der Sprungknopf unten rechts. In den Einstellungen lassen sich „Feste Steuerung“ und „Automatisch ausblenden“ umschalten. Auch bestehende Profile bekommen die neuen Standards; wer die alte schwebende Steuerung will, schaltet „Feste Steuerung“ aus und „Automatisch ausblenden“ ein. Lokale Zweispieler-Partien auf einem Handy behalten die schwebenden Sticks.
- Nach „Raum erstellen“ stehen Raumlink und Teilen-Knopf sofort bereit.

### Verbessert

- Satz- und Matchgewinn-Ansagen zeigen nur den Namen in der Spielerfarbe, der Rest steht in Weiß. Die Ansagen nach jedem Ballwechsel bleiben unverändert.
- Ein Turnier startet erst ab drei Spielern.
- Auf „Wie spielst du?“ stehen die Gruppenüberschriften in Weiß mit Kontur.
- Das Profil-Widget in Statistik und Erfolgen sitzt auf der Oberkante des Fensters.
- Die Turnierstatistik am Ende passt auf Handybildschirme; die Tabelle scrollt innerhalb ihrer Karte.
- Kontosync fragt im Leerlauf alle 15 Sekunden statt alle 1,5 Sekunden nach, wartet nach „Too Many Requests“ die vom Server genannte Zeit ab und zieht sich bei Fehlern schrittweise zurück. Lokale Änderungen werden weiter sofort übertragen, außer während einer solchen Wartezeit.
- Scheitert eine Online-Verbindung, steht in der Browser-Konsole eine aufklappbare Diagnose: Grund, Rolle, Dauer, ICE-Zustände und Kandidatentypen, ohne IP-Adressen.

### Entwicklung

- Die README ist in thematische Seiten unter `docs/` aufgeteilt; `docs/README.md` sagt, wohin neue Hinweise gehören.
- Die vollständige Prüfung läuft mit parallelen Playwright-Workern in rund sieben statt zwanzig Minuten. Abdeckung und Bildtoleranz sind unverändert. `PW_WORKERS` (1–4) legt die Zahl der Worker fest, `PW_WORKERS=1` läuft seriell. Diagnosebilder der Pixeltests liegen jetzt unter `test-results/`.
- Bekannt: Zwei Online-Tests (Verbindungstyp bei ICE, gerenderter Freiflug) schlagen unter Last gelegentlich fehl (#329, #348).

## Stats

55 Commits, 339 Dateien, +2.685 / −431 Zeilen.

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.5.0...v0.6.0

## v0.5.0 — 2026-11-04

Best of 5, Satz-Diamanten in den Spielerfarben, interaktive Strand-Gimmicks und Bots mit eigenen Namen.

### Neu

- Best of 5 für reguläre Matches, Turniere und Online-Räume. Fünf Sätze bringen mehr Gold als drei, nach Online-Matches wird das verdiente Gold angezeigt.
- Statt der Satzzeile zeigen Diamanten über dem Spielstand den Verlauf der Serie, jeder in der Farbe des Satzgewinners. Abzeichen neben den Namen und eine Ansage für Screenreader machen das Ergebnis ohne Farbe lesbar.
- Bots spielen mit zufälligen Namen und Outfits, die ein Match lang gleich bleiben. Der Schwierigkeitsgrad steht sichtbar dabei, z. B. „🤖 Name (Schwer)“.
- Am Strand reagiert die Kulisse: Das Kreuzfahrtschiff bricht auseinander und sinkt, die Drachenschnur reißt an der berührten Stelle, Sandburgen fallen auf Antippen zusammen.
- Neues Logo mit drehendem Ball. Der Logo-Ball ist auch als kostenloser Spielball zu haben und Standard für neue Profile. Unter dem Logo steht pro Besuch ein zufälliger Spruch, das Spielmenü hat einen frechen Untertitel.
- Beim ersten Start lässt sich die Sprache wählen. Im Purist-Modus herrscht immer Mittagslicht.

### Verbessert

- Die Satzansage zwischen zwei Sätzen nennt Gewinner und Satznummer und bleibt bei jedem Tempo vier Sekunden lesbar.
- Auf dem Handy erholt sich die Ansicht nach dem Drehen des Geräts. Die Quick-Match-Leiste passt auf schmale Bildschirme. „Neigung neu ausrichten“ steht jetzt in den Einstellungen statt im Spiel-HUD.
- Lokale Eingaben werden sinnvoll verteilt, belegte Geräte sind gesperrt. Im Online-Raum steht die Moduswahl über den Regelfeldern, Custom-Matches bringen kein XP und kein Gold.
- Gürtel und Tutu reichen bis an die Körperkontur, auch wenn sich die Figur verformt. Die Garderobe ist auf schmalen Querformat-Bildschirmen aufgeräumt, die Tastatursymbole sind lesbar.
- Im Bot-gegen-Bot-Modus gibt es keine Farbwahl mehr für die Bots, beide bekommen eine zufällige Farbe. Die Pause zeigt dort „Spiel beenden“ statt „Aufgeben“.

### Betrieb und Kompatibilität

- Die Seite läuft jetzt unter wobble-beach.gg. Die alte Domain leitet weiter, Browser-Speicher und Cookies werden nicht übernommen. Dafür müssen `PUBLIC_ORIGIN` und der SMTP-Absender auf die neue Domain zeigen, die Versanddomain ist bei Resend verifiziert, und der API-Container wird neu erstellt. Auf Eve ist das erledigt.
- Aufgezeichnete Replays mit mehreren Sätzen aus älteren Versionen laufen mit der längeren Satzpause ab und stimmen danach nicht mehr mit dem Original überein.
- Frontend und API gemeinsam aktualisieren. Online-Regeln kennen jetzt Best of 5, ältere Builds werden beim Verbindungsaufbau abgewiesen. Nach dem Update beide Browser neu laden.
- Die API startet über `tsx` statt `pnpm start`.
- Bekannt: Bot gegen Bot überschreibt die gespeicherte Spielerfarbe von Spielern ohne Profil (#328). Die Rotation auf iOS Chrome ist auf echten Geräten noch nicht bestätigt (#294).

## Stats

144 Commits, 453 Dateien, +7.406 / −642 Zeilen.

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.4.0...v0.5.0

## v0.4.0 — 2026-11-03

Konten mit gemeinsamen Spielständen, flüssigeres Online-Spiel und Admin-Kennzahlen.

### Neu

- Anmeldung per E-Mail-Link. Spielstände lassen sich zwischen Geräten teilen; bei Konflikten wählst du ausdrücklich den gewünschten Stand. Kontolöschung entfernt auch verknüpfte Cloud-Sicherungen.
- Admin-Menü mit Konten-, Geräte-, Raum- und Speicherkennzahlen. Messlücken werden sichtbar ausgewiesen.
- Mehrere Eingaben gleichzeitig, gespeicherte Auswahl pro Gerät und Profil sowie einstellbare Neigungsempfindlichkeit. Im lokalen Zweispielermodus lösen beide Spieler Eingabekonflikte selbst auf.
- Neue Kopfform, ausdrucksabhängige Augen, Goldkette, Umhang, Latzhose und Tutu. Hals- und Körperteile haben getrennte Plätze; Katalogbilder zeigen die vollständige Figur.

### Verbessert

- Online-Eingaben reagieren durch begrenzte Vorhersage und Korrektur flüssiger. Pausen und Wiederverbindung haben abgestimmte Fristen; unklare Verbindungsabbrüche bleiben ohne Wertung.
- Menü und Credits zeigen keine doppelte Versionsnummer mehr. Online-Spiel ist im Startmenü erreichbar, der erweiterte Shop bleibt vorerst ausgeblendet. Die Dock-Symbole sind vereinheitlicht.
- Mobile Pausenbedienung, runder Touch-Stick, verspätete Neigungsfreigaben und das Speichern der Sprache sind korrigiert. Körperteile folgen der Verformung der Spielfigur.

### Betrieb und Kompatibilität

- Frontend und API gemeinsam aktualisieren. Online-Partien benötigen die gleiche Protokollversion; nach dem Update beide Browser neu laden.
- Konten benötigen SMTP-Konfiguration und dieselbe öffentliche Origin für Browser und API. Eve ist für Resend über Port 587 mit verpflichtendem STARTTLS vorbereitet.
- Datenbankmigrationen laufen beim API-Start. Das separate dauerhafte Löschjournal muss vor der Freigabe von Cloud und Konten initialisiert sein; auf Eve ist das bereits geschehen. Bei Datenbank-Restores immer das aktuelle Journal erhalten.
- Adminrechte werden serverseitig vergeben. Historische Konten ohne bekanntes Erstellungsdatum und Zeiten vor der Raum-Instrumentierung werden nicht als vollständige Statistik dargestellt.

## Stats

126 Commits, 544 Dateien, +14.513 / −1.193 Zeilen.

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.3.0...v0.4.0

## v0.3.0 — 2026-11-02

Online-Duell über WebRTC, Cloud-Sicherung und Englisch als zweite Sprache.

### Online-Duell
- Zwei Spieler verbinden sich direkt per WebRTC: Raum mit 4-Zeichen-Code oder Quick-Match. Die Regeln legt der Host fest, der Gast sieht sie vor dem Start.
- Nach 20 s Quick-Match ohne Partner erscheinen „Link teilen“ und „Gegen Bot spielen“; die Suche läuft im Hintergrund weiter.
- Pause und Fokusverlust sind gespiegelt, nach 60 s endet das Match ohne Wertung. Bei Verbindungsabbruch gibt es 10 s zum Wiederverbinden. Rematch über denselben Code.
- Ungleiche Versionen werden erkannt und führen zu „Seite neu laden“. Ein Desync wird erkannt und beendet das Match mit Meldung.

### Cloud-Sicherung
- Fortschritt wird pro Gerät auf dem Server gesichert, ohne Konto. Der Server begrenzt Dokumente, Größe und Geräte.

### Sprache
- Alle Texte laufen über eine Sprachschicht, Englisch ist neu und in den Einstellungen wählbar.

### Spiel und Oberfläche
- Zufällige Tageszeit je Satz mit Sonnenstand, Schatten und Nachtmodus; nachts Fledermäuse und Igel. Die Drachen-Schnur endet an einem kleinen Boot.
- Gürtel im Taillen-Slot, Shop nach Slots gruppiert.
- Rückkehr in Menüs ist kürzer, „Bewegung reduzieren“ wird in den Menüs beachtet, kleine Knöpfe haben größere Klickflächen, Hover bleibt auf Touch nicht mehr hängen.
- Favicon, Seitentitel und Open-Graph-Daten.

### Technik und Betrieb
- **Deploy ändert sich:** `deploy/docker-compose.yml` startet jetzt `web`, `api` und `db`. `web` und `api` lauschen auf Loopback hinter dem Edge-Caddy, die Datenbank ist nur im Compose-Netz erreichbar. In `deploy/.env` ist `POSTGRES_PASSWORD` Pflicht, und ein altes `SITE_ADDRESS=<domain>` muss raus oder auf `:80` (siehe `deploy/.env.example`). Der Edge-Caddy leitet `/api/*` ohne Präfix an die API (`deploy/caddy/wobble-beach.fun.caddy`).
- Die Cloud-Sicherung ist nur aktiv, wenn der Client mit `API_ORIGIN` gebaut wird; ohne bleibt er rein lokal. Limits und Signaling lassen sich per Umgebungsvariable anpassen (`packages/server/src/config.ts`), die Standardwerte gelten automatisch.
- Speicherstände werden beim Laden automatisch übernommen: Die Sprache folgt ohne gespeicherten Wert dem Browser, gespeicherte Länder werden zu Ländercodes, Unbekanntes wird zu `DE`.
- Neue Tabellen legt der Server beim Start an (`packages/server/migrations`).
- Asset-Pipeline für Cosmetics: `pnpm asset:sheet <teil-id>` erzeugt Kontaktbogen und Passform-Prüfung.

### Bekannte Einschränkungen
- Kein TURN-Server: Hinter strengen NATs, etwa manchen Mobilfunknetzen, kann die Verbindung scheitern.
- Online-Match: „Zurück“ aus den Einstellungen im Pause-Menü führt ins Hauptmenü, ohne Weg zurück ins Match (#225).

### Stats
165 commits, 413 files changed, +16183 −1181 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.2.0...v0.3.0

## v0.2.0 — 2026-11-02

Erste getaggte Version: Wobble Beach als TypeScript-Spiel mit Fortschrittssystem, Sync-Grundlage und überarbeiteter Steuerung.

### Spiel
- Ball-Basisradius 28 statt 24, Blobs 5 % schneller, Sprungimpuls wieder wie im Original (−14.2); 8 weitere Ballstile und 12 weitere Spielerfarben aus der neuesten Legacy-Fassung.
- Gehaltene Sprungtaste springt nach jeder Landung erneut; pro Punkt ein einzelner Pfiff, der dreiteilige Abpfiff nur bei Satz- und Spielende.
- Gamepad als Eingabequelle; Touch-Einstellung „Sprung per Touch“ (Standard „Extra-Taste“, neu „Stick nach oben“); 2-Spieler-Modus auf Telefonen ohne zweites Eingabegerät gesperrt; automatische Pause bei Fokusverlust.
- Reaktionen am Strand: Seehund-Schnauben, Sandburg reagiert auf Landungen, Punktreaktionen blenden nach 85 Frames aus.

### Fortschritt und Wirtschaft
- Gold und XP nach jedem Spiel, Level im Profil, im HUD und als Badge im Menü; Level-Ring, Profil-Kopfzeile und Belohnungskarte am Spielende.
- Inventar als Umkleide mit Kamerazoom, Shop mit Kauf gegen Gold, Item-Katalog mit Farbvarianten, neue Slots für Haar und Mund, sechs Hüte (Zweispitz, Krone, Piratenhut, Fahrradhelm, Soldatenhelm, Zauberhut).
- XP-Balance: erste Partien zahlen mehr, Best-of-3 zahlt pro Satz mit Serienbonus.
- Puristen-Modus (Standard aus) blendet Skins, Shop, Inventar, XP, Level und Erfolge lokal aus; Hilfe-Tooltip in den Einstellungen.

### Profile und Speicher
- Profil-Identität und Statistik liegen in getrennten Speichern (`bv.identities`, `bv.stats.<id>`); alte Speicherstände werden beim ersten Laden automatisch übernommen, die alten Schlüssel bleiben unverändert liegen. Fehlendes Inventar und fehlende Gold/XP-Werte werden mit Defaults ergänzt.
- Sync-Grundlage: Server- und Shared-Workspace mit Sync-Protokoll, Postgres-DocStore mit Limits, `SyncingRepository` mit Outbox, Backoff, Last-Write-Wins, Erst-Seed und Cross-Tab-Sicherheit. Der ausgelieferte Client speichert weiterhin nur lokal; die Verdrahtung kommt mit dem Account-Linking (#10).

### Menü und Oberfläche
- Game-Over-Overlay, Pause-Beschriftung „Verlassen“, Overlay-Scrolling mit fixiertem Kopf, Touch-Hinweis auf dem Game-Over-Screen ausgeblendet.
- Credits neu (Arcade Volleyball 1987 als Inspiration), Menütexte „Lokaler Multiplayer“ und „Lokales Turnier“, zentrierte Versionszeile, Credits-Link als Textlink.

### Technik
- Pixel-Suite mit eigenem Server und Port, WebKit als zweites Playwright-Projekt, Golden-Fixtures für Bot-Partien, Mechanik-Doku unter `docs/mechanics` mit Drift-Check (bricht `pnpm check` bei Abweichung).
- Import-Richtung und browserfreie Schichten durch Architektur-Tests gesichert; Sim typisiert mit `noUncheckedIndexedAccess`.
- Static-Deploy des Clients per Docker Compose und Caddy (`deploy/.env` aus `deploy/.env.example`, `SITE_ADDRESS`); Server braucht `DATABASE_URL` und legt seine Tabellen beim Start selbst an. `VERSION` ist die Quelle der Versionsnummer, Release-Checkliste in `.rota/RELEASE.md`.

### Stats
384 commits, 430 files changed, +27162 −31 lines

