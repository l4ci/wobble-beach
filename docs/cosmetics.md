# Cosmetics and beach decorations

[Documentation](README.md) · [Setup and commands](../README.md)

## Ball skins

Wardrobe's Balls category includes the free Wobble Beach logo ball, equipped on new profiles. Other balls, including white, cost 40, 110 or 220 gold by rarity, and a new purchase needs a player level: 1 for Pebble (40), 10 for Shell (110), 20 for Starfish (220). Seasonal balls need no level and sell only in their season; New Year, Valentine's Day, St Patrick's Day, Easter, midsummer, Halloween, winter and Christmas each have at least one. A set with a ball needs the level of its rarest permanent part. Locked tiles open the purchase bar; equipping requires purchase. Highlighting shows saved equipment; previews change neither ownership nor equipment.

The equipped ball rests on the home screen's sand, beside the character on the left in Wardrobe. All categories show the same complete scene, including previews of unowned balls. Choosing Cancel, another category or the close X discards previews. Buy/Cancel sit at the bottom, the close X top-right.

Each profile equips exactly one ball. Profile/setup selectors are removed. The Ball and Color tabs start with a Random tile, which wears a random owned ball or colour instead of a fixed pick; Custom rules' ball size remains separate.

Matches capture both participants' balls at startup. The serving player's ball appears, changing with service after scoring, never on opponent contact. Guests/profileless bots use the logo ball; both online peers share assignments. Skins affect neither trajectories, collision size nor rules.

Loading older saves preserves valid explicit selections and adds them to inventory. The free logo ball is always added; random/invalid selections become logo without unlocking others. Ownership/equipment persist with the profile; purchases update its gold balance.

## Wardrobe

Wardrobe is the place to browse, try on, buy and wear cosmetics. The home gold chip opens New, or the first active season or Sets when there is no New release. The Wardrobe button opens where the player left it: the first time on Wobble's first category (Color), after that on the last tab shown until the page is reloaded. Purist mode hides these entries. Old `#/shop` links use the same New, season and Sets start as the gold chip.

The tabs sit on two levels of chips (#2608). Level 1 lists New, Seasons (only while a season runs), Sets, Ball and Wobble, and fits a 320 px phone without scrolling. Every tab shows its name when all names fit the row; otherwise only the selected tab does, and the others keep theirs as a tooltip (#2813). Wobble opens a second row with the other categories (Color, Hair, Head, Eyes, Glasses, Mouth, Neck, Body); with two seasons running, Seasons opens a second row to choose the season, with one it opens that season directly. Each entry returns to the tab last shown in it. A tile shows its item name in full: a long name gets smaller, down to 12 px, before it takes a third line, and only a word wider than the tile at 12 px breaks (#2814). A long compound marks its parts with soft hyphens (`\u00ad`) in the translation and then breaks only there (#2866); any other word breaks where the browser hyphenates it. Back leaves the wardrobe from either level. New shows permanent items from the highest sold release; each item's `release` lives in `src/data/cosmetic-records.ts`. Owned items stay visible. A season tab shows only its season's items and a countdown that updates every second. If a season ends while its tab is open, the wardrobe drops that tab and its trial selection. Category tabs show seasonal items only when owned, including after the season ends.

On a phone or tablet held upright (#2934) the wardrobe is a bottom sheet with one row of categories: New, Seasons, Sets, Balls and Wobble's categories, each with its icon, or the worn item, over the name. The Seasons button shows the ball of the first running season, and each button in the row of running seasons shows its own (#3137); a season without a ball shows a clock. A phone cuts the last button off to show that more follow; two running seasons keep their second row. The arrow on the upper edge, or a drag of that edge, pulls the sheet up over most of the beach. Choosing an item lowers it again, and Cancel, Buy or Wear bring the list back to its place. The selected-item bar never covers the chosen tile. A tap on a part of the figure opens the category of that part; a tap on the beach does not close the sheet. Desktop and landscape screens keep the two levels and the side panel.

Every tab uses the wardrobe's canonical tiles and selected-item bar. A part has one tile with its colour variants; selecting an unowned item tries it on, Buy purchases and wears it, and Wear equips an owned selection. Trying on and Cancel do not save equipment. A purchase answer ends the trial and moves the focus only while the bought item or set is still selected; a later selection stays. The same canonical `buyStatus` and `buy` rules enforce prices, gold and season availability.

Sets groups permanent sets and visible seasonal sets under their category headings. A seasonal set appears during its season, or outside it when every part is owned; a partly owned set is then hidden and its owned parts stay in the item tabs. Outside its season, a retained seasonal set shows no price or Buy action; complete owned sets can still be worn. Available incomplete sets can be bought for the price of their missing parts with the existing set discount. Struck-through prices and savings appear only when the saving is above zero. Buying every part individually also completes a set. There is no separate shop screen or owned-items setting; old saves carrying that setting still load.

Run `pnpm ui:library` and find the changed ID in [Assets](ui-library.md#finding-artwork-and-audio). Inspect the base item, its variants and any outfit or career skin using it. Check the [wardrobe showcase cases](ui-library.md#menu-profile-wardrobe-and-registry-cases) at desktop and phone widths for ownership, prices and seasonal visibility. The gallery includes all seasons.

## Bot identities

Bots draw random names/outfits from the existing catalog. Setup/play show the same identity, robot mark and translated difficulty, e.g. "Pixel Pirate (Hard)" with the robot mark. Names/outfits survive sets, Pause and language changes; new matches and automatic bot-versus-bot restarts redraw them. Purist mode uses default characters. Outfits affect neither ownership nor strength.

## Beach decorations

Click/tap the cruise ship to break and sink it. Touching the kite string breaks it there, releasing the kite. Sandcastles collapse on contact or nearby landings. Decorations affect neither physics, scoring nor rewards.

## Seasonal visitors

Selected holidays occasionally replace familiar decorations. The device's local calendar refreshes at startup/between sets. Windows include both endpoints and last at least 14 days; seasonal wardrobe items/sets share them (mummy/vampire: Halloween). Overlapping holidays all remain active; when replacing the same motif, the later-starting holiday wins.

| Occasion | Window | Motif |
| --- | --- | --- |
| New Year | December 26 to January 8 | Distant fireworks and party-hat crab |
| Valentine's Day | February 1 to 14 | Bird pair with heart trail |
| St. Patrick's Day | March 4 to 17 | Rainbow, shamrocks, decorative gold pot |
| Easter | 14 days through Easter Monday, Western calendar | Running rabbit |
| Midsummer | June 14 to 27, at night | Fireflies |
| Halloween | October 18 to 31 | Pumpkins and bats |
| Christmas | December 13 to 26 | Santa's reindeer sleigh |
| Winter | December to February, including leap day | Snowman |

All obey Gimmicks. Purist mode disables gimmicks and locks their setting; leaving restores the saved choice. They affect neither rules nor rewards, appear at most two at once, and overlapping holidays never increase spawn frequency. With system reduced motion, existing rockets/bats replace fireworks/fireflies. Pumpkins/snowmen ignore touches/landings. Winter applies worldwide. Online uses the host's sky ([shared scenery](online.md#shared-scenery)), removing timezone differences.

Each of them also hangs a flag on the main menu, the same one as a [theme week](#theme-weeks) (#3142): the ball of the season, its name (`menu.week.<season>`, part of the first load) and the days that are left, "last day" at the end. It opens the season in the wardrobe. Of all that run on a day, holidays and theme weeks alike, the one that ends first has the flag. So Christmas shows until December 26, New Year until January 8, and winter on the days without a shorter one.

## Theme weeks

Six theme weeks a year (#2950) fill gaps between the holidays. A week is a season of its own (`ThemeWeekId`), so shop and server use the same sale window code. It runs Monday to Sunday by the device's local calendar and changes no visitors.

`src/data/theme-weeks.ts` holds both lists that decide what runs:

- `THEME_WEEKS`: the Monday of each week per year. A year without a row has no weeks. For a new year, add one row; `tests/unit/data/theme-weeks.test.ts` checks for Mondays and for overlaps with a holiday (Easter moves) or another week.
- `WEEK_SETS`: the sets of each week that is complete in the game. Only these weeks run (`OPEN_WEEKS`). A week that is dated but not listed shows nothing anywhere.

To open a week, add its ball or balls (Shell, 110 gold, `season` set to the week, in no set; the first in the records is the picture on the menu flag and the wardrobe button), its row in `WEEK_SETS`, and its name for the menu flag in `WEEK_NAMES` (`src/ui/screens/main-menu.ts`, text `menu.week.<week>` in eight languages; it is part of the first load, so only open weeks have one). The sets stay on sale all year. In the week the wardrobe shows its category first: its balls, then every set of the week, also those above the player's level. The main menu shows a still violet flag under the profile chip; it opens that category. It follows midnight while the menu stays open. Purist, a player without a profile, the notice of a match in progress and the account hint hide it. Bots wear a whole set of the week in place of random parts, two bots in one match never the same one; setup, start and automatic rematch read the date again, and an online host sends the seasons of the moment; career bots keep their own outfit, and Purist shows the default look. One arena is decorated at its outer edges (`WEEK_DECOR` in `src/render/arenas/week-decor.ts`): it is painted once into the cached picture, and Purist and the switch for extras turn it off. The scenery stretches with the screen, but the flag poles do not, so a decoration near a pole takes its place in world units (Moon Base: the telescope of Space Week keeps to the screen edge, and stays away where the pole leaves no room for it). A week can have its decoration before it opens. The chance of that arena stays the same. A replay, a watched match and a match that goes on after a reload show the seasons they were played with; a local replay from before this version has none and shows the plain arena.

| Week | 2027 | 2028 | Open |
| --- | --- | --- | --- |
| Fairy Tale | April 19 to 25 | April 24 to 30 | yes |
| Space | May 17 to 23 | May 15 to 21 | yes |
| Ocean | July 19 to 25 | July 17 to 23 | yes |
| Champions | August 16 to 22 | August 14 to 20 | yes |
| Superhero | September 13 to 19 | September 11 to 17 | yes |
| Time Travel | November 8 to 14 | November 6 to 12 | yes |

## Spring, summer and autumn

Three long seasons (#3143, `QuarterId` in `src/config/sky.ts`) fill the year together with winter: spring from March to May, summer from June to August, autumn from September to November. One of the four runs on every day, so the wardrobe always has its Seasons button. Holidays and theme weeks run on top and stand first.

Each has a ball that is sold only then. Its category also lists `SEASON_PICKS` (`src/data/season-picks.ts`): sets and items that fit. They stay on sale all year at their own price and level, and none is in two seasons, a holiday or a theme week.

These seasons have no decoration in the arena, and a match does not name them. `matchSeasonIds` leaves them out of the handshake, the live view and the replay, because an older version refuses a replay with a season name it does not know. The shop asks `itemSeasons` and still sees them.

The server prices their items from the same tables and needs no migration. It goes live before the client.

## Contact sheet and quality checks

`pnpm asset:sheet <part-id>` (default output `tmp/asset-sheets/<part-id>.png`, a gitignored scratch path) shows deformations, reverse direction, head shapes and variants in a PR strip, followed by frame, mirror, color and face measurements. Frame violations, mirror deviation >= 3%, color change <= 30%, and resting-face coverage > 2% exit 1 after writing PNG. Extreme-face coverage/body contact are warnings. Never commit the sheet (AGENTS.md, Verification); name its scratch path in the PR body. [Cosmetic skill](../.claude/skills/new-cosmetic/SKILL.md) lists details/exceptions.

## Price bands and color ladder

Sold items cost multiples of 10 gold: Pebble 20 to 80, Shell 90 to 180, Starfish 200 to 380, Pearl 400 to 700. Gold body color is the 1000-gold exception. Purple costs 700; Lavender, Magenta and Berry sit lower within Pearl. Black/White precede dark/vivid colors and patterns; basic/pastel colors sit lowest. Five free body colors and level rewards remain unsold.

The [full color ladder](mechanics/economy.md#shop-prices) lists every body color/variant and tier. Wardrobe and its purchase bar price the selected variant. `pnpm prices:table` compares every sold ID with the previous catalogue, reporting both totals. The catalogue version is a content hash of the sale table (`src/profile/shop.ts`). A changed table makes the server reject purchase requests from an older catalogue and prompts a reload. Ownership/booked gold remain unchanged. Deploy API before webclient.
