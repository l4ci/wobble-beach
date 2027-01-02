# Changelog

## v0.43.0 — 2027-01-02

The menus have a clearer look, you can arrange the touch controls yourself, and friends can join you for 2v2.

## New

- Arrange the touch controls: move each one, change its size and how visible it is. Your device remembers the arrangement.
- Invite a friend to 1v1 or 2v2 from the friends list or the waiting room. Your friend joins without a code.
- Finish all three daily quests and claim 30 extra gold.
- The leaderboard shows the figure of each player, and the best three stand on a podium.

## Improved

- Match setup shows the court, the bot and your rules in one line. Tap the line to change the rules.
- The online lobby has one tab to create a room and one to enter a code.
- The local tournament shows each player as a tile.
- Goals, friends, profile, settings, pause, match end, watch and replays are easier to read.
- Tap your figure on the home screen to open the wardrobe. The buy button shows the price or the gold you still need.
- Quests for custom mode use the same names as the match setup, and the speeds show their number.
- On touch screens, a tap counts only on a control or right beside it.
- On the iPhone Duo, home screen, wardrobe and match use the space beside the system bar.

## Fixed

- On a phone, friend requests show the whole name.
- The QR code opens only when you tap it, so the 2v2 room fits on a phone.

## Stats
247 commits, 910 files changed, +10852 −3270 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.42.1...v0.43.0

## v0.42.1 — 2026-12-31

Sign in more easily on a phone, and play 2v2 with bots when you are signed in.

## Fixed

- On a phone, the code field stays visible when the keyboard is open.
- The wardrobe uses the full width of the front display on the iPhone Duo.
- 2v2 with bots starts again when you are signed in.

## Stats
10 commits, 19 files changed, +217 −27 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.42.0...v0.42.1

## v0.42.0 — 2026-12-31

Get a message when a friend invites you, put the game on your home screen, and collect new items for summer and autumn.

## New

- Alerts: get a message when a friend invites you, somebody joins your room, or your tournament match is ready, even when the game is closed. You choose each type in the new Alerts tab of the settings.
- Reminders for quests, seasons, news and playtests. They are off until you turn them on, and at most one comes per day.
- Add the game to the home screen of your phone and open it like an app. On an iPhone, alerts need this.
- Summer brings the Beach holiday set and autumn the Autumn wind set, each with four new items.

## Improved

- Goals shows quests and achievements as one calm list. Tap a row to see its help.
- Friends has its own Invite tab with your link, a copy button and the QR code.
- The achievement for complete sets now has steps at 1, 5, 20 and 50 sets.
- The game uses the same word for the same thing everywhere, and old help texts are corrected.
- The privacy page lists all stored data and how long it is kept.

## Fixed

- Long titles are shown in full.
- Comments and names are no longer cut in the middle of an emoji.
- A wrong clock on your device no longer blocks the daily quests of guests.
- The local tournament says when a phone needs a keyboard or controller for two players.
- The sound pauses when you leave the tab.
- Security, performance and server optimisations.

## Stats
160 commits, 862 files changed, +10118 −1783 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.41.0...v0.42.0

## v0.41.0 — 2026-12-31

Play two against two, see on the beach what is being celebrated, and wear new items through the year.

## New

- Two against two: four wobbles on one court. Play with three bots, on one device, or online with a friend. You find 2v2 under PLAY in Online, Solo and Local.
- A flag on the home screen shows the current holiday or season and how many days are left. It starts with New Year.
- Spring, summer and autumn join winter as seasons. Spring brings the new Butterfly set.
- Six theme weeks a year with their own sets, from fairy tales and space to superheroes. The first one starts in April.
- Goals shows how many quests are still open, a coin when a reward waits, and a green check when all quests are done.
- Now and then the home screen asks for a rating. "Not now" closes it.

## Improved

- The profile of another player now looks like My profile.
- The Seasons button in the wardrobe shows the ball of the current holiday.
- On a phone, a match shows one hint at a time, and the message for too many touches names the limit.
- The tab for playing on one device is now called Local.

## Fixed

- Progress as a guest is kept when the game is open in two tabs.
- The tabs stay in view when you switch them.
- Notices no longer cover the title of the pause menu.
- On slow phones, the picture no longer stops when a large text appears in a match.
- Pause messages in online matches come in the right order.
- Security, performance and server optimisations.

## Stats
147 commits, 561 files changed, +6796 −1469 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.40.0...v0.41.0

## v0.40.0 — 2026-12-30

A tidier home screen, all ways to play in one panel, and more reasons to go on a long Bonus Run.

## New

- PLAY opens a small panel over the home screen with every way to play. "Again" next to it starts the mode you played last with one tap.
- On a desktop, a signpost on the beach shows the weekly event, your next career opponent and today's quests.
- Goals puts daily quests, weekly quests and achievements on one screen.
- Watch shows live matches and your replays in one place.
- Search for players by name on the Friends screen and send them a friend request. With the exact # and number you find a player directly.
- Send feedback, rate the game or report a bug from the settings. Feedback is anonymous unless you choose your name.

## Bonus Run

- The next opponent waits until you press "Fight".
- A run now counts for quests and achievements. There are four new quests, and an achievement for 1, 10 and 100 won matches.
- When you have collected almost all bonuses, you can pick gold or XP cards for the next match.
- After match 18 the opponents keep getting stronger.

## Improved

- All menus share one look: the same sizes for buttons, cards and badges, and panels that open at the same height.
- Your statistics are now on My profile.
- Match Setup and the custom rules are easier to read.
- The playtest invitation is now in the news.

## Fixed

- A Bonus Run no longer gets stuck when you open the menu after a match and then resume.
- The menu button keeps its icon after a match.
- In Safari, buttons stay pressed while you hold them.

## Stats
321 commits, 1307 files changed, +19796 −8341 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.39.0...v0.40.0

## v0.39.0 — 2026-12-29

A new solo mode: win short matches, pick a bonus after each win and see how far you get.

## New

- Bonus Run is a new solo mode. You win short matches to 5 points and choose one of three bonuses after each win. There are 14 bonuses, for example a higher jump, a lower net or a slower ball.
- You keep your bonuses for the whole run, but the rivals get stronger. Lose one match and the run is over.
- Each point you score pays gold and XP, also in a match you lose.
- The run is saved. You can close the game and go on later, and your best run stays on the tile.

## Improved

- Playtest: a crouched wobble is now about 30 % lower, not almost half, so it no longer looks flat.
- The performance overlay is now one thin line above the score and no longer covers the court.

## Fixed

- A match against the bot that you paused with a gamepad now pays its gold and XP.
- On a 4:3 screen, the key display for two players no longer runs off the bottom edge.
- The Weekend Bonus medal comes back when it did not load the first time.
- In Safari, the wardrobe keeps your place when you turn the phone.

## Stats
114 commits, 650 files changed, +8357 −1113 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.38.0...v0.39.0

## v0.38.0 — 2026-12-28

Go back into an online match after a closed tab, try new moves in Playtest, and pick from 21 new costumes and 22 new balls.

## New
- If you close the tab or the browser crashes during an online match, you can go back into it. This also works in event and tournament matches.
- Playtest is a new mode with three moves we are still trying out: crouch, spike and dive. Play it against a bot or online, then give each move a thumbs up or down and leave a comment.
- Online tournaments have a list of open rooms, you can invite friends directly, and you can watch the matches that are running. Each player can refuse spectators.
- Friends can watch your private matches.
- First place in an online tournament pays gold, and so does every achievement.
- 21 costume sets: dragon, alien, clown, farmer, builder, four heroes, Colour Squad, sheriff, bath time, racing driver, boxer, karate, wrestler, caveman, jester, merfolk, pyjama party and beekeeper.
- 22 new balls. Love Hearts, Fireworks and Lucky Coin are on sale only in their season.
- The arenas have new visitors, among them prairie dogs, a chameleon, a lake dragon and a roof cat.

## Improved
- Eleven animal costumes now reach past the body, and tails, arms and wings swing when you move.
- A paused match counts down 3, 2, 1 before it goes on.
- Online matches cope better with a connection that varies or drops out for a moment.
- The FPS counter is now a performance overlay. It also shows your connection quality and how you are connected.
- The wardrobe has its categories in a column beside the beach on wide screens.
- The leaderboard podium shows the wobbles of the top three.
- Friend actions have coloured icons, and Remove sits behind the dots so you don't press it by accident.
- The menu loads faster.

## Fixed
- A new colour stays after you equip it.
- The wobble in the menu wears your profile colour in every mode.
- Security, performance and server optimisations.

## Stats
534 commits, 1146 files changed, +38221 −8003 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.37.0...v0.38.0

## v0.37.0 — 2026-12-27

Watch online matches live, play tournaments with your friends, and wear twelve new costumes.

## New
- Watch running online matches live. The Online section shows which matches are on, and an eye shows how many people are watching.
- Play online tournaments with friends. Open a room for 4, 8 or 16 places, send the link, and everyone plays the same bracket on their own device.
- Twelve costume sets: unicorn, bodybuilder, astronaut, fighter pilot, golfer, masked avenger, musketeer, soldier, robot, dinosaur, wizard and flamingo. The robot comes with its own ball.

## Improved
- After a lost network, an online match continues much sooner.
- Both players see an online match more closely in step.
- All nine arenas have taller backgrounds. The stadium is calmer, and the crowd wave comes less often.
- The wardrobe shows more items at once on phones and upright tablets.
- Reactions are normal emojis again.
- The applause lasts longer and fades out.
- The menu loads faster.

## Fixed
- A profile switch is kept when you reload the page right away.
- The wardrobe panel reaches the edge of the screen on phones.
- Security, performance and server optimisations.

## Stats
195 commits, 748 files changed, +20007 −4209 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.36.0...v0.37.0

## v0.36.0 — 2026-12-26

Save your favourite outfits, and hear each arena.

## New
- Save up to five outfits of your own in the wardrobe, under Sets. Tap a set to see it on your wobble, then equip it with one button. You need an account, and your sets are there on all your devices.
- Each of the nine arenas has its own background sound.
- Settings, Sound has a new control for background and crowd.

## Improved
- Menu and reward sounds are real recordings.

## Fixed
- Security, performance and server optimisations.

## Stats
21 commits, 121 files changed, +2141 −208 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.35.0...v0.36.0

## v0.35.0 — 2026-12-26

Hear real recordings and a crowd in every match, switch profiles from a small menu, and get your gold and XP for online matches.

## New
- Ball, player, whistle and match sounds are real recordings.
- A small crowd reacts to points, match point and the end of a match. Some points won by a smash get a big cheer.
- The profile button opens a small menu. Switch your profile with two taps and see whether your progress is saved.
- Each replay is a card with both wobbles in the outfits of that match, the score and the winner.
- The leaderboard has a podium on the beach and one bar for your own rank.
- The statistics show your wins first, on a beach picture.

## Improved
- After a point in an online match, the winner reads a cheer and the loser reads a losing text. Both used to read a cheer.
- Account, profile editor and new profile are separate windows.
- Invites have one place, the Friends screen.
- Matches need less computing power.

## Fixed
- Signed-in players get gold, XP, quest and achievement progress for online matches again.
- The result card shows the gold for every level you reach.
- Several online matches in a row no longer end with the message "Relay full".
- The controls in the lobby no longer cover the help buttons.
- Texts such as "MAX 3!" no longer appear in custom matches with another touch limit.
- Security, performance and server optimisations.

## Stats
83 commits, 463 files changed, +8573 −3805 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.34.1...v0.35.0

## v0.34.1 — 2026-12-25

The ball marker stays still at the top edge again, and the menu opens sooner on slow connections.

## Improved
- The menu opens sooner on slow connections.

## Fixed
- The marker for a high ball stays at the top edge of the screen. It no longer jumps down below the score.
- An online match that ends for inactivity between two sets no longer pays the XP of the last set twice.
- Security, performance and server optimisations.

## Stats
7 commits, 23 files changed, +108 −94 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.34.0...v0.34.1

## v0.34.0 — 2026-12-24

See your wobble celebrate on the result board, find your way in redrawn menus, and sign out your other devices.

## New
- The result board shows both wobbles in their outfits. The winner cheers.
- The tournament podium shows the first three wobbles on gold, silver and bronze steps.
- Career shows each opponent in their full outfit.
- The custom rules show a picture of every arena, in the light you choose.
- Sign out all your other devices from the Account tab with a code sent by email.

## Improved
- The menus and the wardrobe show the beach from the home screen.
- Each play mode has its own small picture.
- The welcome screen shows your new wobble in the colour you pick.
- Lines connect the matches in the tournament bracket.
- The leaderboard marks the top three in gold, silver and bronze.
- The weekly event shows its rules as icons and says when it ends.
- Locked wardrobe items appear in full colour, and the selected tab shows its name.
- The diving and knight helmets go around the face. Ten more items are redrawn, including the Earth ball and the heart, star and pixel eyes.
- Coral Cove, Jungle and Lantern Lake follow the time of day.
- A soft shade on the sand replaces the dark strips beside the court.
- The replay controls are one slim row below the court.
- A local match no longer waits for outfit parts that nobody wears.

## Fixed
- The ball marker no longer covers the score.
- XP and player headings are easy to read on light cards.
- Match statistics count the points of every set.
- If your opponent leaves right after the deciding point, the played result counts for both of you.
- Leaving an online match no longer deletes your open bot match.
- A cancelled or slow match start no longer breaks your win streak.
- If a local match cannot be booked, the game tells you and removes the reward from the result board.
- A late purchase no longer changes names in a running match.
- The code field stays open when you leave the Account tab to read the email.
- Long names are no longer cut off on the welcome screen on phones.
- Security, performance and server optimisations.

## Stats
237 commits, 1007 files changed, +9256 −1571 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.33.0...v0.34.0

## v0.33.0 — 2026-12-22

Continue a bot match after a reload, use bigger menus on large screens, and give up an online match with a proper end screen.

## New
- A bot match, Career match or weekly event match you started stays open when you pause, reload or close the tab. A card on the home and play screens shows the score and how long you have to finish it, and Resume opens the match where it was last saved.
- Menus grow with the window on large screens. During a match, the menu button, notices and help line grow too. Phone sizes stay as they were.
- Give up in an online match now leads both players to the end screen, and in unranked matches you can ask for a rematch from there.

## Improved
- The game asks once before you give up a bot match from the pause menu.
- Arena backgrounds are calmer: trains, animals and other moving scenery take turns, and the sea moves more.
- Ships and other things at sea appear at different distances.
- The home screen shows the beach.
- MATCHPOINT appears in the pause before the serve and no longer covers the rally.
- Long notice titles are no longer cut off.

## Fixed
- If you leave an online match right after the deciding point, the played result counts.
- A purchase that is confirmed late no longer changes the outfits or colours in a running match.
- Holding a gamepad button on Resume no longer makes your wobble jump.
- A rematch uses your chosen gamepad again once it is back.
- Local Custom matches count with their own number of sets.
- Points from an online match that ends early count for your quests right away.
- Signing in works when you press Back while the code is checked.
- Security, performance and server optimisations.

## Stats
203 commits, 1087 files changed, +10566 −1650 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.32.0...v0.33.0

## v0.32.0 — 2026-12-19

Play on nine arenas in changing light, wear 42 new cosmetics, and find every replay in one clean list.

## New
- Nine arenas: Beach, City, Coral Cove, Jungle, Canyon, Moon Base, Snow Mountain, Stadium and Lantern Lake. A standard match picks one at random and keeps it for the whole match, and each new set opens in a different light. Under Custom Rules → Environment you choose the arena and one of six times of day yourself.
- Scenery reacts when you tap or click it: try the palm on Beach, the windows in City, the cactus in Canyon or the lighthouse in Coral Cove. New achievements count the arenas you have played and what you find there, and four more are hidden.
- Every Career opponent has a home court with its own light.
- The wardrobe has five new outfits and 42 new cosmetics. Categories now have two levels of chips, and selecting a set you do not own previews all of its parts on your wobble.
- In a local two-player match, each gamepad can claim a side. A gamepad that reconnects during a pause gets its side back.
- The room link and your invite link are also shown as a QR code.
- Bot versus bot matches can use Custom Rules.
- Display settings have a switch for screen shake.
- Eight more weekly event modes start on 28 December.

## Improved
- Replays show one clean row per match, and the row marks your own side, also in online and tournament matches. Before you share a replay, the game explains what the link shows and how long it works, and the link stays on screen to copy.
- The hint at the start of a match shows the controls of the input each player uses, and the help line is easier to read.
- A notice that can do something has its own button and an × that only closes it. Reward notices at the end of a match sit in their own row and no longer cover the result.
- When you give up a local match, you see the end screen with the rewards for what you played.
- If an online match ends early because a player leaves, the points played until then are still rewarded.
- The Online card shows your rank on Ranked, and signed-out players see the Friends tile on the main menu.
- Custom matches count for the points quests.
- Tournament setup tells you when a bracket is too small for the podium award.
- After a declined challenge you can ask the same friend again after 2 minutes.
- Santa and Elf moved to the Christmas tab, and the gingerbread items to Winter.
- Settings hide the key bindings behind a button, and the menus use one word for each thing.

## Fixed
- The point text and the set announcement fade as one picture, without visible layers.
- A cancelled touch in a two-player match no longer makes your wobble jump.
- Menu changes made while your account save loads are kept.
- A Career match no longer starts before your account session is ready.
- A purchase is equipped on the profile that bought it.
- Security, performance and server optimisations.

## Stats
343 commits, 1393 files changed, +22236 −2752 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.31.0...v0.32.0

## v0.31.0 — 2026-12-17

Pick the rules before you challenge a friend, and play a Moon that floats without sending lobs back at you.

## New
- Choose the match rules before you challenge a friend. Standard is preselected, and the friend sees the chosen rules in the challenge prompt.

## Improved
- Moon gravity is now ×0.7 (was ×0.55). The ball still floats, but a high lob no longer bounces off the far wall and lands in your own half. Saved Moon settings and running Moon quests carry over.
- The D-pad aims reactions the same way as the keyboard.
- The wardrobe hides the "earn gold" hint once you own an item with a price.
- If one saved replay is missing, the replay list keeps the others.
- If your own open challenge blocks a new one, the game says the challenge is unavailable. It no longer says the friend is busy.
- A bot match played while the match server cannot be reached counts for nothing, so your device and your account always show the same stats, achievements and quests.

## Fixed
- Escape closes the news card again after you have stepped through many posts.
- If you cancel a challenge at the moment your friend sends one, the friend's challenge shows as a normal prompt.
- Match setup no longer carries controls that could never appear.
- Security, performance and server optimisations.

## Stats
117 commits, 360 files changed, +6155 −3479 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.30.4...v0.31.0

## v0.30.4 — 2026-12-16

Challenge an online friend to a match, see MATCHPOINT on the court, and invite friends from an empty friends list.

## New
- An online friend now has a Challenge button in the friends list. The friend has 20 seconds to accept or decline. An accepted challenge starts an unranked match with standard rules.
- The court shows "MATCHPOINT" before a rally that can decide the match. Screen readers announce it too.
- An empty friends list shows your invite link and code, with Copy link and Share.

## Fixed
- After several quick reloads, a signed-in player keeps coins, items and friends. Before, they could be missing for up to a minute.
- If the game cannot read your coins and items from the server, it waits and tries again without a reload. It no longer falls back to old data stored on the device.
- Security, performance and server optimisations.

## Stats
38 commits, 108 files changed, +3477 −242 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.30.3...v0.30.4

## v0.30.3 — 2026-12-16

See which friends are online, keep a score against each friend, and stay signed in after a reload.

## New
- The friends list shows each friend as online, in a match or offline, and updates within seconds. The Friends tile on the home screen counts the friends who are online or in a match.
- A switch on the profile screen hides your status from your friends.
- Each friend row shows your score from online matches against that friend. The friend's profile shows the same score with the number of matches.
- A season or event tab in the wardrobe lists that season's sets first, then its single items.

## Improved
- If an online result cannot be saved for 10 minutes, the game stops trying and shows "Result not saved".
- Back (Escape, gamepad B, the X button) closes an open help tip, popup or dialog first, then leaves the screen.
- Out of season, the Sets tab shows a seasonal set only when you own all of its parts. Single parts you own stay in their item tabs.
- The wear quest counts any colour of the item it names.
- The privacy policy now describes the online status.

## Fixed
- A signed-in player stays signed in after a page reload, with coins and items. If the game cannot reach the server, it shows the offline mark and tries again.
- A reload on the Friends screen opens Friends again and no longer shows "destination unavailable".
- The old price on a discounted set card stays on one line.
- The wobble in a friend row stays inside its round frame.
- Security, performance and server optimisations.

## Stats
107 commits, 376 files changed, +6375 −1675 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.30.2...v0.30.3

## v0.30.2 — 2026-12-14

Friends, rarities that open with your level, and an updated privacy policy.

## New
- Friends: send a friend request from a player's profile or from the end screen of an online match. You can accept, decline or withdraw a request, and end a friendship at any time.
- A Friends tile on the home screen opens your friends list with the tabs Friends and Requests. A mark shows open requests.
- Profile visibility has a third choice, Friends. A switch in the profile settings turns friend requests off.
- Item rarities open with your level: Pebble from level 1, Shell from 10, Starfish from 20, Pearl from 30. Items you own stay yours, and seasonal items have no level gate.
- The wardrobe shows the rarities you have unlocked. A filter shows the locked ones.

## Improved
- A tournament match with two people on one device no longer allows tilt control.
- Keyboard and gamepad focus stays on the option you picked in match setup, settings, tournament setup and the online lobby.
- All outside links in the credits have the same look, with a link icon.
- The privacy policy now describes friends and the leaderboard that guests can see.

## Fixed
- Match setup opens correctly when you return from Settings.
- Security, performance and server optimisations.

## Stats
102 commits, 477 files changed, +7897 −2977 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.30.1...v0.30.2

## v0.30.1 — 2026-12-14

Fewer server requests from the menu, careers that count only verified wins, and fixes for sign-in and focus.

## New
- Invite friends from your own profile card.
- The Career quick play button opens the career screen.

## Improved
- Keyboard and gamepad focus now shows as a coloured border on the control itself.
- The local result board takes keyboard focus and shows a Tab ring.
- If the server cannot verify a bot match for a moment, you can still play. The match is marked as not verified and gives no reward. When the server asks you to wait, a notice says how long.
- Account forms keep what you typed when the server rejects it, and a failed link request says why.
- Device choices behave the same in every picker.
- The Frog and Giraffe set cards show their body pattern.
- The guest import note is translated.

## Fixed
- The menu no longer asks the server for achievements again and again. This had blocked match verification, so a win could go unrecorded.
- Account careers advance only after a win that the server verified.
- Gold and rewards are read again after an online match.
- A replay stays open under a profile that you opened from a player name.
- A replay name links to a profile only when the server confirmed it.
- Sign-in with a code now finishes correctly.
- Polish plural forms.
- Security, performance and server optimisations.

## Stats
102 commits, 524 files changed, +7041 −3220 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.30.0...v0.30.1

## v0.30.0 — 2026-12-12

Public profiles, sound and music, and one Back button on every screen.

## New
- Every account now has a public profile: your wobble in its current look, with name, country, level, rating, rank and numbers counted by the server. Names on the leaderboard and in new replays link to it.
- You choose Public or Private in the profile settings. A private profile shows visitors only your name, and you are not listed on the leaderboard.
- The profile button on the home screen opens your own profile card, with Edit profile, All my statistics and Share link.
- Sound: buttons, rewards and menu music, each with its own volume. A press skips the XP bar.
- The ball squashes on a hit, smashes shake the screen, and hits sound harder the faster they are.
- Guests can see the leaderboard.
- Waiting for an online match shows the elapsed time, a cancel button and ways to recover.

## Improved
- One Back control: the X at the top right, on every menu screen, the play screen, onboarding and the replay viewer.
- New items, seasonal offers and sets moved into the wardrobe.
- Wardrobe tiles have one size per category, scarves swing, and neck items reach the body outline.
- Level rewards follow a new schedule, and Pebble has more body choices.
- Onboarding offers the language choice and can resend the sign-in mail.
- The privacy pages describe public profiles, replay links and deletion.

## Fixed
- The ball no longer gets squeezed through the net post.
- Onboarding links, the dice and the Back keys work again.
- The leaderboard keeps its layout while it loads.
- Security, performance and server optimisations.

202 commits, 974 files changed, +13625 −5165 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.29.0...v0.30.0

## v0.29.0 — 2026-12-10

A bonus for your first win, reactions against bots and a smoother first visit.

- Your first win earns 100 extra gold, once per profile. Shop and wardrobe now say how to earn gold when an item is out of reach.
- Reactions are back in matches against bots. On phones the button sits top right under the menu, and the picker opens over the sky, away from your controls.
- On a phone held upright, the game suggests turning it sideways.

- New players: the first Play starts an easy match right away, the control hint stays until your first touch, and new profiles start without a preset flag or a pile of news and quest badges.
- The result screen shows points as the main score and keeps the confetti for wins.
- The first screen on desktop is tidier: one logo and a centred panel.
- Clearer onboarding text and quest names, bigger touch targets, and wardrobe tabs that wrap instead of getting cut off.
- The shop hides set categories you already own completely.
- A bot no longer walks away from its own serve.
- If the game cannot load at start, you see a readable error with a reload hint.

- Security, performance and server optimisations.

130 commits, 422 files changed, +4242 −2165 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.28.0...v0.29.0

## v0.28.0 — 2026-12-07

Faster start and better search results.

## New
- Search engines and link previews now get a short game description, a picture text and every language version of each page.
- wobble-beach.gg opens in English. Each language keeps its own address (/de/, /fr/ and so on).

## Improved
- The game starts faster because the first download is about 8% smaller. The match view, news, career and outfit parts now load when you open them.
- Only your chosen language loads at start.
- www addresses take you to the game in one step.

## Fixed
- Security, performance and server optimisations.

## Stats
51 commits, 314 files changed, +6605 −2844 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.27.0...v0.28.0

## v0.27.0 — 2026-12-06

Clearer shop, easier taps on phones, replays without the control bar.

### New

- Replays: hide the control bar to watch the whole court, and show it again with one press.
- Shop: a fully bought tab or set now says so, with an icon, and the countdown stays on season tabs. When the whole shop is bought, you see the same message.
- Shop: season tabs follow "Show owned items" like the New tab.

### Improved

- On phones and tablets, close buttons, help buttons, chips, switches, tabs and links react to taps in a larger area. Nothing looks different.
- Dialogs and match instructions use the same rounded font as the rest of the game.
- Panels close more quietly than they open. The tournament bracket fades at its scroll edges. Replay entries sit in separate rows.
- Numbers line up: ratings on the leaderboard, quest coins and the zoom value. Ratings and m:ss times look the same on every screen.
- Switches move more smoothly. Long texts in news and settings wrap more evenly.
- Account mails arrive in the language the game showed.

### Fixed

- Completed sets count once in the running stats.
- Expired quests no longer announce gold.
- If one save has progress and the other has none, the game keeps the one with progress without asking.
- Welcome messages wait until the fullscreen offer is closed.
- In landscape, the start buttons of the first screen stay in view.
- The Play icon stops bobbing when reduced motion is on.

## Stats
96 commits, 1340 files changed, +11173 −8828 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.26.0...v0.27.0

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
- The game starts faster: the first load is about 89 KB smaller, because screens and flags load on first use.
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
- Continent and country leaderboards open next to the global one. After you play ranked, you can change your country once in 30 days. Inactive players drop off the global board.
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
- **Quests.** The quests screen scales with the screen on desktop and reads well at every size.
- **Event popup.** The bot difficulty uses the same chips as the other settings.

### Fixed

- The bottom bar of the main menu is more compact on small and folded phones.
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

- **Result screen on the beach board.** It repeats the match stats, and "New round" is the first Tab stop.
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
- **Rating on the end screen.** After a ranked match the end screen shows the rating change, and "Ranked again" starts the next search.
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
- **One online save per account.** When device and account saves both hold progress and differ, a popup lets the player keep one; the other save is deleted everywhere. Equal saves, an empty side or an unchanged device save resolve on their own. Account snapshots are gone. A failed write, a reload or a second tab never loses a save, and the choice reopens until it is settled.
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

Emoji reactions, livelier bots, stats from the pause menu, a sign-in code in the login mail and an onboarding start screen, plus hardening of online play, accounts, server and deploy.

### New

- **Emoji reactions** in a match, picked from a radial menu, with a lockout that grows when spammed. (#869)
- **Livelier bots.** Bots wiggle, hop and react to points. (#870)
- **Stats and achievements from the pause menu.** Stats preview the running game; recent achievements come first. (#863, #864, #867)
- **Onboarding start screen** with the logo and a login choice. (#868)
- **Sign-in code.** The login mail carries a 6-digit code next to the link. (#874)
- **Effects volume** as its own setting. (#900)

### Changed

- Fonts are self-hosted; only the active language is loaded. (#907)
- A freed online seat is held for its player for 60 s, only while a match runs; in a lobby it frees at once. (#896, #920)
- A guest device the server no longer knows registers again in the same session, silently. (#921)
- Translated counts pick singular or plural forms. (#887)
- The host waits for a guest as long as the server keeps the idle room. (#888)
- Less rendering work per frame: skin, HUD fit, match status, canvas rect and blur were cut; static background layers are cached. (#904, #926)
- The reduced-motion system preference no longer changes the start defaults of ambient effects. (#922)

### Fixed

- A double-elimination loss counts once. (#885)
- Four client storage and sync bugs, tab scope, the sign-in link and the replay index. (#872, #902)
- Online link: ICE `disconnected` handling, relink from the settled side, cheaper prediction. (#901)
- Keyboard focus moves after non-pointer navigation; arrow keys include links. (#889)

### Accessibility

- Markup for menus, canvas, toast and noscript, better contrast, a visible focus ring and accessible names. An axe scan runs in the tests. (#875, #905)

### Security and server

- Anonymous quotas: unused devices expire, shared replays have a ceiling, idle signalling sockets are closed. Quick match can be limited to the deployed build ids (`SIGNAL_BUILD_IDS`). (#862, #896)
- Stricter auth budgets and login limits; `/preview` and `/ice` limits key on the IPv6 /64 and are lower. (#861, #886, #895)
- The edge enforces a Content-Security-Policy and bounds request size and upstream time. (#894, #927)
- Containers run read-only, non-root, without extra capabilities. Base images are pinned by digest, pnpm by hash. The API image is slimmer and carries version labels. (#825, #866, #897)
- New `/healthz` route, a request log without secrets, and a ping script for healthchecks.io. (#892, #924)
- Account poll and guest push are cheaper. Pool, shutdown and start-up paths are bounded. (#873, #898)

### Deploy notes

- Deploy client and server together. Migrations 010 to 012 only add columns, an index and a table.
- The web container listens on 8080 and no longer runs as root. Do not set `SITE_ADDRESS=:80` in `deploy/.env`.
- `deploy/migrate.sh` needs a running, healthy `db` and no longer starts or recreates it. It runs `node dist/migrate.mjs` in the API image. (#899, #925)
- `deploy/deploy.sh` deploys with health check and rollback. Run it before building images by hand, or it cannot tag rollback images. (#893)
- Copy the edge snippet by hand, validate the full Caddy config and reload. The enforced CSP allows the self-hosted fonts.

### Internal

- One gate command (`pnpm gate`) with a shared build and parallel steps, used by rota and by CI after each merge. PostgreSQL integration tests, a soak test for rooms and signalling, vitest 5, ESLint, coverage and supply-chain guards. (#899, #903, #906, #914, #923)
- MIT `LICENSE` and a licence check for shipped dependencies. (#908, #911)
- Refactors without behaviour change: wire contract as a package with a layer-order test, online service split, pause and account cloud state machines, storage upgrade decisions, navigation modules, fewer UI casts. (#912, #913, #915 to #918)

### Known issues

- One online test (`710 a dropped link reconnects`) fails in about one of three runs; tracked in #910.

## Stats
231 commits, 827 files changed, +14099 −2411 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.12.0...v0.13.0

## v0.12.0 — 2026-11-10

Sixteen cosmetics, four balls, eight colours, a compact wardrobe variant bar, a loading screen, a funny 404, and a security pass over login, rate limits and online play.

### New

- **Sixteen cosmetics.** Diving mask, heart glasses, star glasses, 3D glasses and ski goggles (eye line); tongue, lollipop and fangs (mouth); whistle, bow tie and gold medal (neck); swim ring, striped swimsuit, Hawaiian shirt, life vest and hero cape (body). Colour variants where the part has them. Mouth parts replace the expression mouth they would double. (#675, #676, #677)
- **Four balls:** coconut, pufferfish, disco ball and eight ball. (#674)
- **Eight colours:** Bordeaux, Peach, Sand, Mustard, Lime, Petrol, Lavender and Magenta. The colour grid is ordered as a hue gradient. (#673)
- **Variant bar.** An item's colour variants open in a bar at the wardrobe bottom for every slot, with one name, one gold balance and larger dots. Buy and wear stay in the bar when the first colour is already owned. (#671)
- **Loading screen** with the spinning main ball, and a **404** for unknown paths: a static server page, and an in-game not-found screen for unknown routes. (#669, #670)
- **Home screen.** Sixteen taglines under the logo; on desktop wider and centred. The desktop news heading shows the unread count as a raised badge. (#741, #740)

### Changed

- Head shape and hair are one exclusive wardrobe choice. The wardrobe opens on its first visible tab; Wardrobe is a PLAY-style text link on the home screen. (#667)
- The disconnected Gamepad chip shows a plain label and explains itself on click, one tip open at a time. (#738)
- The news overlay opens at the top, with a yellow Close at the bottom right and paging on the left. The home news icon is centred. (#659, #658)
- Profile Close returns to the overlay's opener in one press, also after tab switches. Close on Stats returns to where the overlay was opened. (#661)
- **Architecture.** OnlineMatch owns the online connection, SyncOutbox is its own module, online play shares the scenery seed, UI contracts are separate from device probes, behaviour moved out of `wire()` into per-area builders, and the switch and tab row are shared atoms. No behaviour change. (#592, #537, #533, #539, #538, #532, #679)

### Security

- **Login.** Login links are bound to the requesting browser (`__Secure-wobble_login` cookie). Login mails are capped per IP, per address and globally per hour and day. Duplicate `wobble_session` cookies are refused. (#702, #716, #703, #728, #727)
- **Rate limits** key on the trusted-proxy client address and on the IPv6 /64. `/preview` is rate-limited; `/signal` joins and quick-match listings are counted per IP. (#700, #718, #704, #729)
- **Online play.** The guest checks forfeit and AFK claims, and the host's rules in quick match and rematch, against its own state. A reconnect keeps the peer's pinned DTLS fingerprint. The lockstep tick window and sync resends are bounded. (#706, #726, #710, #712)
- **Server and edge.** Stats counters are escaped whole numbers (stored XSS). Percent-encoded and dot-segment paths no longer pass the cloud gate. Raw server errors are hidden, replay ids must be UUIDs, replays are capped at 3 hours of ticks. Room metrics older than 30 days are deleted. The edge sends `frame-ancestors`, `X-Frame-Options` and a report-only CSP. `TURN_SECRET` moved off the coturn command line into a config file; `.env` files stay out of the Docker build context. (#709, #705, #734, #724, #725, #707, #720, #721, #730, #732)
- `wbsignal` and STUN-only overrides work only in dev builds against loopback; the HTML escape helper encodes single quotes. The audit triage is in the docs. (#722, #723, #713)

### Fixed

- Selecting an owned colour in the wardrobe recolours the blob again. (#666)
- The switch check mark sits inside the knob, not above the toggle. (#668)
- A hidden menu no longer covers the match; the desktop wardrobe title shows again. (#651)

### Deploy notes

- Pull the repo on Eve before recreating the API container. The API takes `TRUST_PROXY` only as a list of proxy addresses or names and refuses `1` or `true` at start; the compose file sets `loopback,uniquelocal` (#718).
- Sync the Wobble Caddy snippet (frame headers, report-only CSP), validate the full configuration and reload Caddy. The web container's own Caddyfile keeps the edge `X-Forwarded-For` on the `/preview` hop.
- Recreate coturn (secret file) and web.

## Stats
217 commits, 598 files changed, +8455 −2115 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.11.0...v0.12.0

## v0.11.0 — 2026-11-09

Ten cosmetics, Random ball and colour in a reordered wardrobe, a home news panel, smoother ball motion, one input device per player, and a shared client-server contract package.

### New

- **Ten cosmetics.** Nerd glasses and Monocle (eye line), Lipstick lips and Big grin (mouth), Scarf and Bandana (neck), Space suit and Rock'n'roll jumpsuit (body), Pompadour hair and Cyclops eye. Colour variants where listed; 125 gold base, 90 per variant. (#569, #570, #571, #572, #573)
- **Random ball and colour.** Colour and Ball are the first wardrobe categories, colours sit in a compact swatch grid, and both get a Random tile. A Random pick rerolls after every match except bot vs bot, on a click on the menu ball or blob, and on leaving to the menu. Tournament colours still come from the bracket; Random ball applies there. Online opponents see the drawn value. (#584)
- **News panel.** The home screen shows the three newest posts; phones and short screens get a round icon with an unread badge instead. Articles open at `#/news/<id>`. A post counts as unread for seven days, per device, never synced. `pnpm news:draft` drafts a post from the newest CHANGELOG section and folds security, server and deploy bullets into one line. (#578)
- **One input device per player.** Each player picks exactly one device, WASD or Touch by default. The gamepad is listed but disabled until a pad connects. Saved multi-device lists migrate to one device; a desktop "auto" becomes Mouse. The vs-bot setup drops its input and player rows; device, name and colour come from the active profile. (#564, #563)
- **Smoother motion.** Ball, blobs and trail are blended between the 60 Hz sim ticks, so 120 Hz screens see no stepping; the ball trail fades with speed. The sim and its checksums are untouched. (#582)
- **Pause overview with every custom rule.** The pause screen lists each rule that differs from the default and shows the real speed label (Slow, Normal, Turbo, Hyper) instead of "Custom". Online shows the host's rules. (#549)
- **UI library.** `pnpm ui:library` serves a catalog of every screen state on a white sheet; `pnpm check:ui-library` and `pnpm test:ui-library` cover it. Contract tests in `pnpm check` fail when a screen gains a control the catalog does not map. (#567)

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

- Menu navigation rework (#453): settled design note in `docs/design/2026-11-08-menu-navigation-design-note.md`. Reward card variants (#581) in `docs/design/2026-11-08-reward-card.html`.

## Stats
212 commits, 752 files changed, +16677 −3104 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.10.0...v0.11.0

## v0.10.0 — 2026-11-08

Profile and account merge into one Spieler overlay with a Konto tab, stats get their own screen, every overlay closes with the same button.

### New

- **One player overlay.** Profile and account are two tabs, Profil and Konto, under the same pill header. Close works from either tab through one rule set. `/profile/account` is the tab's route; `/account` stays as an alias for e-mail links and bookmarks. Without an account service the tab row is hidden.
- **Konto tab rebuilt.** One identity line, one status line and at most one action per state, picked by a single selector. Pending confirmation comes first, then account status, then save status. Candidate cards appear only when there is a choice, backups are a sub-view with their own Back, and the guest-save link needs a session and a held guest save. The status line is a live region that announces only text changes.
- **Stats screen.** Stats and achievements leave the profile for their own screen with a yellow title and two chips. Close returns to where it was opened from; the profile with its pending edits stays open underneath.
- **Account state on the profile pill.** The pill shows a check when signed in and a dot when not; its accessible name carries the state. The duplicate dock button is gone; the account nudge bubble hangs above the pill on every layout.
- **Deletion as a link and a box.** Profile and account deletion share one pattern: a red text link that expands to a box with one sentence, Cancel and a countdown on the go button. Targets are 44 px high; the box opens by itself when a deletion e-mail link arrives.
- **Signed-in e-mail.** `GET /account` and `POST /account/confirm` return the account e-mail, so the Konto tab can show which account is signed in. A client meeting an older API mid-deploy treats the missing field as optional.
- **Copyable room link.** The online room link drops the `#/play/online` hash and sits in a read-only field with a copy button.

### Changed

- Only the button that leaves an overlay says "Close". Buttons stepping back inside an overlay keep "Back": Stats to profile, and Settings opened from the pause list. Closing the profile still saves and toasts when a field changed.
- The pause headline is yellow like other highlights, and the "Esc = Resume" hint is gone; Esc still resumes.
- Unhashed public files (og-image, favicons, touch icon) get `Cache-Control: max-age=86400, must-revalidate` on the edge Caddy. Reload the Caddy config on deploy.
- Removed i18n keys: the per-state `account.*` status texts and `account.save.*` labels of the old Konto overlay, the profile `save`, `saveClose`, `close` and `pick` keys, and `account.dock.*` (now `account.pill.*`).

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

- **Colour as a wardrobe cosmetic.** Red, Blue, Green, Yellow and Orange are free; the other 16 colours cost 75 to 300 gold. The wardrobe gets a Colour category with swatches, preview and buy. The profile editor loses its colour row, onboarding offers the free five, and bot, two-player and tournament pickers show only colours the profile owns. Existing profiles keep their colour through the migration.
- **Custom rules in bot matches.** The bot setup gets the Standard / Custom switch with the same rows as local two-player setup. Every Custom match awards XP and gold by the normal formula; the "Custom online pays 0" rule is gone. The gold extra per won set follows the points target (5 → 1, 10 → 3, 15 → 5, 21 → 8, 25 → 10), so a Turbo match pays 3 per set.
- **Wardrobe entry and coloured dock.** A "Garderobe" / "Wardrobe" row sits below the mode row. Dock icons and the settings cog carry palette colours on their white discs.
- **In-match toolbar.** In a match the menu button is an icon-only burger, an X while paused. The cog is hidden in a match; Settings sits in the pause list between Resume and End game.

### Changed

- **Cloud save routes move to `/v3`.** Old clients on `/v2/sync` and `/v2/account/saves` get 426 and keep their stored state; deploy the api container before web. Profile inventories are version 2 and carry colour ids.
- Short portrait phones get a lower main-menu stack, so the second row clears the tagline.

### Fixed

- The profile pill refreshes at once when the wardrobe equips a colour.
- The toolbar X is named for the visible screen, not one navigation late.

## Stats
18 commits, 481 files changed, +1447 −554 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.8.0...v0.9.0

## v0.8.0 — 2026-11-07

Online matches end idle players fairly, gold comes from points scored, the menu gains sound and polish.

### Online play

- Idle players get a warning after 15 s and lose the match after 30 s while play continues; the result settles at an agreed cutoff with the normal score hierarchy and is credited exactly once on both peers, also across a reconnect (`576785b`, `b836f82`, `5b54470`, `0f5d652`, `fb094ac`).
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
- Short landscapes keep setup controls in a usable scroll surface; sub-screen content follows its header (`777400a`, `e875c4f`); mobile reward cards stay clear of the painted match stats (`f3a6062`).
- The language survives history traversal (`f262b69`); the solo stick-jump help says the whole screen (`b1ce89a`); replay delete confirmation is styled and isolated (`8c7d313`).
- The link preview image is drawn with the game renderer and shows the Play-card wobbles (`48d033b`, `447955b`).

### Fixes

- WebKit no longer drops a click when a late account response re-renders a label: unchanged i18n text is not rewritten (`32ff80c`).
- Authenticated account transactions are centralized on the server (`fbc125b`).

### Tests

- Visual and online specs wait for painted geometry and frozen clocks, not sleeps; control-hint placement is pinned to the real control anchors; references renewed where the UI changed (`21d63e6`, `e34fc0c`, `183ef04`, `50354b4`, `2f9035d`).

## Stats
76 commits, 538 files changed, +5057 −673 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.7.0...v0.8.0

## v0.7.0 — 2026-11-06

Replays with playback, sharing and account storage, ball skins in the shop, a win-streak bonus and seasonal beach scenery.

### New

- Replays: finished bot, two-player, tournament and online matches are recorded. The replay menu shows the last 5 local recordings, tournaments with round and game number. Playback runs on the real court with play/pause, 5-second skips, fast forward and a timeline with coloured point marks. Replays can be deleted; an unplayable one shows a notice.
- Replays in the account and by link: signed-in players keep up to 20 replays in the account, on every device. Failed uploads retry later. "Share" creates a public link that expires after 30 days and plays without sign-in.
- Ball skins cost gold: the logo ball is free and default; every other ball costs 100 gold and then sits in the inventory. Each serve shows the serving player's ball, online too. Chosen balls are kept; the old random pick becomes the logo ball.
- Win streak: bot and online wins count as a streak. From the second win in a row, XP and gold rise from 1.2× to 2.0× at win 10. A loss resets the streak. The end cards show streak and bonus.
- Seasonal beach scenery: pumpkins at Halloween, Santa with reindeer, Easter bunny, snowman, fireworks and more guests, by the device date. Decoration only.
- Player labels: humans show flag and level, e.g. "🇩🇪 Name (Lv 4)"; bots show a robot and difficulty, e.g. "🤖 Name (Hard)". In the HUD, match setup and online lobby.
- New achievements: "Screensaver" for watching bot vs bot (10, 30 and 60 minutes) and "5 friends joined via your link".
- The account sits in the main-menu dock next to achievements. Guests from level 2 or with one finished match get a daily hint to secure progress with an account.
- Language URLs and real addresses: start pages under `/de/` and `/en/`. Screens, language switch and room codes are in the address bar; Back and Forward work. In a running match, Back first pauses and asks.
- Room links show a preview with the host's name in chat apps.
- Online connections that fail directly fall back to a TURN relay.

### Improved

- The pause shows an overview of the running match: both players, set format, speed and bot difficulty. Input mapping for paused participants stays reachable. If both online players pause, the auto-end counter stops.
- The last profile can be deleted; onboarding then starts. "Reset" in stats and achievements is gone.
- When the session loses its account, "You were signed out" shows and the game returns to the unchanged guest save. Expired or used login links show a clear error and offer a new link. An unchanged account switch on one device no longer conflicts on the other.
- Touch: with "Stick up" the joystick starts anywhere in the lower area; extra fingers no longer jump. Start hints sit above the fixed stick and jump button. With "Stick up" and fixed controls they show an upward swipe.
- Tilt sensitivity and recalibration are only in Settings, only when tilt is chosen. The jump choice (button or stick) sits right below the input device.
- The desktop HUD is more compact. Digits 1/2 at the names show only for equal colours.
- The game picker shows real wobbles, not silhouettes. Menu accents use the logo colours: headings yellow, selection blue, numbers white.
- Polish: visible focus, 44 px touch targets, shorter fades, tabular digits and softer toast exits.
- Bot vs bot keeps the saved player colour.
- A failed online connection sends an anonymous report without IP addresses.

### Operations and compatibility

- TURN relay (optional): in `deploy/.env` set `TURN_SECRET`, `TURN_URLS` and `TURN_EXTERNAL_IP`, start coturn with compose profile `turn`, open 3478/UDP, 3478/TCP and 49160–49200/UDP in the firewall and recreate `api`. Without these keys STUN runs as before. Steps: `docs/deploy.md`, section "TURN relay".
- Database: migration 008 creates the replay tables and runs at API start. Public replay links expire after 30 days; account deletion removes the account's replays.
- Ball skins: cloud save uses new v2 routes. Older clients and open tabs on the old build get 426 and must reload. Chosen balls are converted once into ownership and selection.
- Update frontend and API together, API first: it must run with the v2 save routes before the new client ships. After ball equipment is first saved, never roll the API back to an old save decoder. The online protocol changed (ball, country, level, pause state); both sides need the same build, so reload both browsers after the update. For room previews recreate the `web` and `api` containers; the edge Caddy is unchanged.
- New endpoints: `GET /api/ice`, `GET /api/preview`, replay routes under `/api/account/replays` and public share links, plus an anonymous connection report.
- Replays: new in this release; older versions have none. A replay counts as playable when re-simulation matches the stored checksum. The build id plays no part.

### Development

- The engine tests start Chromium without mDNS candidates and accept srflx pairs. This closes the two known failures (#329, #348).
- The account suite runs as its own command `pnpm test:accounts`. Test sequencing for shared collections, tournament draws and pause captures is deterministic.
- Pixel tests are corrected to the measured inventory; stale legacy and rollback paths are removed. New reference images have their own commits.

## Stats

273 commits, 679 files, +12,834 / −1,439 lines.

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.6.0...v0.7.0

## v0.6.0 — 2026-11-05

Settings always top right, touch controls with fixed joystick and jump button, the room link right after room creation, and much polish.

### New

- The settings cog sits top right on every screen: main menu, game picker, match and tournament setup, bracket, online room and in game. Back or Escape returns where you came from; drafts, room and tournament are kept. In a match it opens the pause first.
- Touch controls: by default the joystick is fixed bottom left, the jump button bottom right. Settings toggle "Fixed controls" and "Auto-hide". Existing profiles get the new defaults too; for the old floating controls, turn "Fixed controls" off and "Auto-hide" on. Local two-player games on a phone keep the floating sticks.
- After "Create room" the room link and share button are ready at once.

### Improved

- Set and match win announcements show only the name in the player colour, the rest white. Rally announcements are unchanged.
- A tournament needs at least three players.
- On "Pick your game" the group headings are white with an outline.
- The profile widget in stats and achievements sits on the window's top edge.
- The final tournament stats fit phone screens; the table scrolls inside its card.
- Idle account sync polls every 15 seconds instead of 1.5, waits the server-given time after "Too Many Requests" and backs off stepwise on errors. Local changes still upload at once, except during such a wait.
- A failed online connection logs an expandable diagnosis to the browser console: reason, role, duration, ICE states and candidate types, without IP addresses.

### Development

- The README is split into topic pages under `docs/`; `docs/README.md` says where new notes belong.
- The full check runs with parallel Playwright workers in about seven minutes instead of twenty. Coverage and image tolerance are unchanged. `PW_WORKERS` (1–4) sets the worker count; `PW_WORKERS=1` runs serially. Pixel-test diagnostic images now sit under `test-results/`.
- Known: two online tests (ICE connection type, rendered free flight) sometimes fail under load (#329, #348).

## Stats

55 commits, 339 files, +2,685 / −431 lines.

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.5.0...v0.6.0

## v0.5.0 — 2026-11-04

Best of 5, set diamonds in the player colours, interactive beach gimmicks and bots with their own names.

### New

- Best of 5 for regular matches, tournaments and online rooms. Five sets pay more gold than three; online matches then show the earned gold.
- Instead of the set row, diamonds above the score show the series, each in the set winner's colour. Badges at the names and a screen-reader announcement make the result readable without colour.
- Bots get random names and outfits, fixed for a match. The difficulty is shown, e.g. "🤖 Name (Hard)".
- The beach reacts: the cruise ship breaks and sinks, the kite line snaps where touched, sandcastles collapse on tap.
- New logo with a spinning ball. The logo ball is also a free game ball, default for new profiles. A random tagline per visit sits under the logo; the play menu has a cheeky subtitle.
- The language can be chosen at first start. Purist mode always has midday light.

### Improved

- The between-sets announcement names winner and set number and stays readable for four seconds at every speed.
- On phones the view recovers after rotating the device. The quick-match bar fits narrow screens. "Recalibrate tilt" moved from the game HUD to Settings.
- Local inputs are assigned sensibly; taken devices are locked. In the online room the mode choice sits above the rule fields; Custom matches give no XP and no gold.
- Belt and tutu reach the body outline, also when the figure deforms. The wardrobe is tidied on narrow landscape screens; keyboard symbols are readable.
- Bot vs bot has no bot colour choice; both get a random colour. The pause there shows "End game" instead of "Give up".

### Operations and compatibility

- The site runs at wobble-beach.gg. The old domain redirects; browser storage and cookies are not carried over. This needs `PUBLIC_ORIGIN` and the SMTP sender on the new domain, the sending domain verified at Resend, and a recreated API container. Done on Eve.
- Older multi-set replays run with the longer set pause and no longer match the original.
- Update frontend and API together. Online rules know Best of 5; older builds are rejected at connect. Reload both browsers after the update.
- The API starts via `tsx` instead of `pnpm start`.
- Known: bot vs bot overwrites the saved player colour of players without a profile (#328). Rotation on iOS Chrome is not yet confirmed on real devices (#294).

## Stats

144 commits, 453 files, +7,406 / −642 lines.

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.4.0...v0.5.0

## v0.4.0 — 2026-11-03

Accounts with shared saves, smoother online play and admin metrics.

### New

- Sign-in by e-mail link. Saves can be shared across devices; on conflict you pick the save explicitly. Account deletion also removes linked cloud backups.
- Admin menu with account, device, room and storage metrics. Measurement gaps are shown.
- Several inputs at once, saved choice per device and profile, and adjustable tilt sensitivity. In local two-player mode both players resolve input conflicts themselves.
- New head shape, expression-dependent eyes, gold chain, cape, dungarees and tutu. Neck and body parts have separate slots; catalog images show the full figure.

### Improved

- Online input feels smoother through bounded prediction and correction. Pauses and reconnects have matched deadlines; unclear disconnects stay unrated.
- Menu and credits no longer duplicate the version number. Online play is reachable from the start menu; the extended shop stays hidden for now. Dock icons are unified.
- Fixed: mobile pause controls, round touch stick, late tilt permissions and saving the language. Body parts follow the figure's deformation.

### Operations and compatibility

- Update frontend and API together. Online games need the same protocol version; reload both browsers after the update.
- Accounts need SMTP configuration and the same public origin for browser and API. Eve is set up for Resend via port 587 with mandatory STARTTLS.
- Database migrations run at API start. The separate durable deletion journal must be initialized before cloud and accounts are enabled; done on Eve. On database restores always keep the current journal.
- Admin rights are granted server-side. Historical accounts without a known creation date and times before room instrumentation are not shown as complete stats.

## Stats

126 commits, 544 files, +14,513 / −1,193 lines.

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.3.0...v0.4.0

## v0.3.0 — 2026-11-02

Online duel over WebRTC, cloud backup and English as a second language.

### Online duel
- Two players connect directly via WebRTC: a room with a 4-character code, or quick match. The host sets the rules; the guest sees them before the start.
- After 20 s of quick match without a partner, "Share link" and "Play against bot" appear; the search continues in the background.
- Pause and focus loss are mirrored; after 60 s the match ends unrated. A disconnect allows 10 s to reconnect. Rematch via the same code.
- Mismatched versions lead to "Reload page". A detected desync ends the match with a message.

### Cloud backup
- Progress is backed up per device on the server, no account needed. The server limits documents, size and devices.

### Language
- All texts go through a language layer; English is new and selectable in Settings.

### Game and UI
- Random time of day per set with sun position, shadows and night mode; bats and hedgehogs at night. The kite line ends at a small boat.
- Belt in the waist slot, shop grouped by slot.
- Shorter return into menus, menus respect reduced motion, small buttons have larger hit areas, hover no longer sticks on touch.
- Favicon, page title and Open Graph data.

### Tech and operations
- **Deploy changes:** `deploy/docker-compose.yml` now starts `web`, `api` and `db`. `web` and `api` listen on loopback behind the edge Caddy; the database is reachable only in the compose network. `POSTGRES_PASSWORD` is required in `deploy/.env`, and an old `SITE_ADDRESS=<domain>` must go or become `:80` (see `deploy/.env.example`). The edge Caddy routes `/api/*` to the API without the prefix (`deploy/caddy/wobble-beach.fun.caddy`).
- Cloud backup is active only in a client built with `API_ORIGIN`; otherwise it stays local. Limits and signalling are tunable via environment variables (`packages/server/src/config.ts`); defaults apply automatically.
- Saves are migrated on load: without a stored value the language follows the browser, stored countries become country codes, unknown ones become `DE`.
- The server creates new tables at start (`packages/server/migrations`).
- Asset pipeline for cosmetics: `pnpm asset:sheet <teil-id>` makes a contact sheet and fit check.

### Known limitations
- No TURN server: behind strict NATs, such as some mobile networks, the connection can fail.
- Online match: "Back" from Settings in the pause menu leads to the main menu, with no way back into the match (#225).

### Stats
165 commits, 413 files changed, +16183 −1181 lines

**Full changelog:** https://github.com/l4ci/wobble-beach/compare/v0.2.0...v0.3.0

## v0.2.0 — 2026-11-02

First tagged version: Wobble Beach as a TypeScript game with progression, a sync foundation and reworked controls.

### Game
- Ball base radius 28 instead of 24, blobs 5 % faster, jump impulse as in the original again (−14.2); 8 more ball styles and 12 more player colours from the newest legacy version.
- A held jump key rejumps after each landing; one whistle per point, the three-part final whistle only at set and game end.
- Gamepad as input source; touch setting "Touch jump" (default "Extra button", new "Stick up"); 2-player mode locked on phones without a second input device; auto-pause on focus loss.
- Beach reactions: seal snorts, sandcastle reacts to landings, point reactions fade after 85 frames.

### Progression and economy
- Gold and XP after every game, level in profile, HUD and as menu badge; level ring, profile header and reward card at game end.
- Inventory as a changing room with camera zoom, shop with gold purchases, item catalog with colour variants, new hair and mouth slots, six hats (bicorne, crown, pirate hat, bike helmet, soldier helmet, wizard hat).
- XP balance: first games pay more; best of 3 pays per set with a streak bonus.
- Purist mode (default off) hides skins, shop, inventory, XP, level and achievements locally; help tooltip in Settings.

### Profiles and storage
- Profile identity and stats live in separate stores (`bv.identities`, `bv.stats.<id>`); old saves migrate on first load, old keys stay untouched. Missing inventory and gold/XP values are filled with defaults.
- Sync foundation: server and shared workspace with sync protocol, Postgres DocStore with limits, `SyncingRepository` with outbox, backoff, last-write-wins, first seed and cross-tab safety. The shipped client still saves locally only; wiring comes with account linking (#10).

### Menu and UI
- Game-over overlay, pause label "Leave", overlay scrolling with a fixed header, touch hint hidden on the game-over screen.
- New credits (Arcade Volleyball 1987 as inspiration), menu texts "Local multiplayer" and "Local tournament", centred version line, credits link as a text link.

### Tech
- Pixel suite with own server and port, WebKit as second Playwright project, golden fixtures for bot matches, mechanics docs under `docs/mechanics` with a drift check (fails `pnpm check` on mismatch).
- Import direction and browser-free layers secured by architecture tests; sim typed with `noUncheckedIndexedAccess`.
- Static client deploy via Docker Compose and Caddy (`deploy/.env` from `deploy/.env.example`, `SITE_ADDRESS`); the server needs `DATABASE_URL` and creates its tables at start. `VERSION` is the source of the version number; release checklist in `.rota/RELEASE.md`.

### Stats
384 commits, 430 files changed, +27162 −31 lines

