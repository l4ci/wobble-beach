# Cosmetics and beach decorations

[Documentation](README.md) · [Setup and commands](../README.md)

## Ball skins

Wardrobe's Balls category includes the free Wobble Beach logo ball, equipped on new profiles. Other balls, including white, have individual prices within their rarity bands, without level requirements. Locked tiles open the purchase bar; equipping requires purchase. Highlighting shows saved equipment; previews change neither ownership nor equipment.

The equipped ball rests on the home screen's sand, beside the character on the left in Wardrobe. All categories show the same complete scene, including previews of unowned balls. Choosing No, another category or Back discards previews. Buy/No sit at the bottom, Back top-left.

Each profile equips exactly one ball. Profile/setup selectors and random selection are removed; Custom rules' ball size remains separate.

Matches capture both participants' balls at startup. The serving player's ball appears, changing with service after scoring, never on opponent contact. Guests/profileless bots use the logo ball; both online peers share assignments. Skins affect neither trajectories, collision size nor rules.

Loading older saves preserves valid explicit selections and adds them to inventory. The free logo ball is always added; random/invalid selections become logo without unlocking others. Ownership/equipment persist with the profile; purchases update its gold balance.

## Shop

Wardrobe also lists the newest permanent release in a New tab before its categories, including owned items. The home gold chip opens that tab; the Wardrobe button keeps opening Colors. New uses the wardrobe's usual try-on, Buy and Wear controls, and the tabs share one scrolling row at every screen size. See the `wardrobe-new` [UI-library case](ui-library.md).

The home dock opens Shop only with an active profile outside Purist mode. Its tabs are New (default), active seasons and Sets, without Wardrobe category tabs since #1684. Older individual items are bought in Wardrobe; see [Shop cases](ui-library.md). Both use `buyItem` through `buyStatus`/`buy`, with identical price, gold, level and season rules; purchases are immediately wearable.

Each part has one tile. Select it, then choose a color and buy in the footer (`variantSwatchHtml`, `src/ui/cosmetic-tiles.ts`). Only unowned colors are selectable. Fully owned seasonal parts disappear (`shopGroups`, `src/profile/shop.ts`); New and Sets can retain owned cards when showing owned items is enabled. Variantless colors/balls follow the same ownership filtering. New and active-season tabs remain even when fully owned; Sets appears while sets remain purchasable.

New shows permanent items from the highest release currently sold, one tile per part with its variants; seasonal items have separate tabs and season notices. Each item's `release` lives in `src/data/cosmetic-records.ts`; `src/data/releases.ts` derives the version list. Variants inherit their part's release; new items receive the next version. `tests/unit/data/cosmetic-records.test.ts` rejects sold items without known releases; IDs are unique.

## Bot identities

Bots draw random names/outfits from the existing catalog. Setup/play show the same identity, robot mark and translated difficulty, e.g. "Pixel Pirate (Hard)" with the robot mark. Names/outfits survive sets, Pause and language changes; new matches and automatic bot-versus-bot restarts redraw them. Purist mode uses default characters. Outfits affect neither ownership nor strength.

## Beach decorations

Click/tap the cruise ship to break and sink it. Touching the kite string breaks it there, releasing the kite. Sandcastles collapse on contact or nearby landings. Decorations affect neither physics, scoring nor rewards.

## Seasonal visitors

Selected holidays occasionally replace familiar decorations. The device's local calendar refreshes at startup/between sets. Windows include both endpoints and last at least 14 days; seasonal shop items/sets share them (mummy/vampire: Halloween). Overlapping holidays all remain active; when replacing the same motif, the later-starting holiday wins.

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

## Contact sheet and quality checks

`pnpm asset:sheet <part-id>` (default output `tmp/asset-sheets/<part-id>.png`, a gitignored scratch path) shows deformations, reverse direction, head shapes and variants in a PR strip, followed by frame, mirror, color and face measurements. Frame violations, mirror deviation >= 3%, color change <= 30%, and resting-face coverage > 2% exit 1 after writing PNG. Extreme-face coverage/body contact are warnings. Never commit the sheet (AGENTS.md, Verification); name its scratch path in the PR body. [Cosmetic skill](../.claude/skills/new-cosmetic/SKILL.md) lists details/exceptions.

## Price bands and color ladder

Sold items cost multiples of 10 gold: Pebble 20 to 80, Shell 90 to 180, Starfish 200 to 380, Pearl 400 to 700. Gold body color is the 1000-gold exception. Purple costs 700; Lavender, Magenta and Berry sit lower within Pearl. Black/White precede dark/vivid colors and patterns; basic/pastel colors sit lowest. Five free body colors and level rewards remain unsold.

The [full color ladder](mechanics/economy.md#shop-prices) lists every body color/variant and tier. Shop, Wardrobe and purchase bar price the selected variant. `pnpm prices:table` compares every sold ID with the previous catalogue, reporting both totals. The catalogue version is a content hash of the sale table (`src/profile/shop.ts`). A changed table makes the server reject purchase requests from an older catalogue and prompts a reload. Ownership/booked gold remain unchanged. Deploy API before webclient.
