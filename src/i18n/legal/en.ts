/**
 * Imprint and privacy policy, English translation (#1378). The German text in de.ts governs; the pages say so
 * (legalPageHtml in src/ui/legal/pages.ts). `pnpm gen:legal` renders public/imprint/ and public/privacy/ from this file; format:
 * src/ui/legal/render.ts. It follows the German text section by section. An open point would stand as `[PRÜFEN: …]`
 * (or `[Datum]`) in both texts; tests/unit/ui/legal/open-points.test.ts fails while any is left.
 * No imports: scripts/gen-legal.mjs loads this file directly in Node.
 */

export const PAGE_EN = { home: 'Back to the game', other: 'Deutsch', nav: 'Legal' };

export const IMPRINT_EN = `
# Imprint

## Information pursuant to § 5 DDG (German Digital Services Act)

Volker Otto
Glashütter Kirchenweg 25
22851 Norderstedt
Germany

## Contact

Phone: [+49 157 752 121 65](tel:+4915775212165)
E-mail: [admin@volkerotto.net](mailto:admin@volkerotto.net)

## Responsible for the content pursuant to § 18 (2) MStV (German Interstate Media Treaty)

Volker Otto, address as above

## Consumer dispute resolution

I am neither willing nor obliged to take part in dispute resolution proceedings before a consumer arbitration board.

## Liability for content

As a service provider I am responsible for my own content on these pages under general law, pursuant to § 7 (1) DDG. Under Articles 4 to 6 and 8 of Regulation (EU) 2022/2065 (Digital Services Act) I am not obliged to monitor third-party information transmitted or stored, or to search for circumstances that indicate illegal activity. Obligations to remove or block information under general law remain unaffected. Liability is only possible from the moment I become aware of a specific infringement. If I become aware of infringements, I will remove the content concerned immediately.

## Liability for links

This website contains links to external third-party websites whose content I cannot influence. The respective provider is responsible for that content. No infringements were apparent at the time of linking. If I become aware of infringements, I will remove the links immediately.

## Copyright

The game, its graphics, texts and sounds are subject to German copyright law. Reproduction, editing and distribution beyond the limits of copyright law require my written consent. Fonts: Luckiest Guy (Apache License 2.0) and Fredoka (SIL Open Font License 1.1), each under its open-source licence.
`;

export const PRIVACY_EN = `
# Privacy policy

## 1. Controller

Volker Otto, Glashütter Kirchenweg 25, 22851 Norderstedt, Germany
E-mail: [admin@volkerotto.net](mailto:admin@volkerotto.net)

No data protection officer is appointed, because there is no legal obligation to do so.

## 2. Summary

Wobble Beach works without an account. Even without an account the server keeps a copy of your profile, linked to a random device key (section 4). There is no advertising, no tracking across other websites, no third-party analytics services and no embedded third-party content. I count visits myself on my own server (section 3). Fonts are hosted on my server. I process personal data only as far as running the game requires.

## 3. Visiting the website (hosting and server logs)

When you visit, your browser transmits technically necessary data: IP address, time, requested address, status code and information about the browser. The server needs this data to deliver the page, to fend off attacks and to limit abuse (request limits per IP address).

The request log of the game API contains the route pattern, status code, duration, the version of the game and, if you are signed in, a shortened ID of your session, but no addresses and no credentials. If an online connection fails, the log records the reason, the browser and technical details of the connection attempt, also without addresses. The website writes no access log. The server uses the IP address only in memory, to limit requests. In normal operation the application logs contain no addresses. Only if an error occurs can the web server record the IP address, the time and the requested address. All logs are overwritten continuously.

Legal basis: Art. 6 (1) (f) GDPR. My legitimate interest is secure and stable operation.

Visit count: to see how the game is used, my server counts the visits itself. When the page loads, the game creates a random number. It stays only in the memory of the page and is gone when you close or reload the page; the game uses neither cookies nor browser storage for it. With this number the server stores: the start and the last activity of the visit, the name of the website you came from (without the exact address, and only if your browser sends it), the path of the page you opened (without anything after “?” or “#”), which kind of match you start and finish, and whether an account is activated for the first time during this visit. It stores no IP address, browser, device or account with it. After 90 days the server deletes these entries. Only daily totals, for example the number of visits per referring website, stay with no expiry. Legal basis: Art. 6 (1) (f) GDPR. My legitimate interest is to improve the game.

Hosting: Hetzner Online GmbH, Industriestr. 25, 91710 Gunzenhausen, Germany. Server location: Helsinki, Finland. A data processing agreement under Art. 28 GDPR is in place with Hetzner.

## 4. Storage in your browser

The game keeps save state, profile, settings and replays in your browser storage (local storage). It also keeps other things there that it needs to work, for example the device key and, if you are signed in, a copy of your account data. Some things the browser keeps only while the tab is open (session storage). So that a running online match can be taken up again, it also stores a certificate (IndexedDB). You can delete all of this at any time in your browser settings.

Even without an account the server keeps a copy of your profile (name, flag, inventory) and of your statistics and streaks. For this your device holds a random secret device key. The server stores only a hash value of it. No e-mail address is attached to the copy. It contains your real name only if you entered it as your profile name. It serves to restore your progress and to keep online matches fair. The server also stores when the copy was created and when your device last contacted it. If the device belongs to no account and does not contact the server for 30 days, the server deletes the copy. Legal basis: Art. 6 (1) (f) GDPR. If you clear your browser storage, the link to this copy is cut.

Invite links ("Invite friends"): if you open an invite link, the game uses the invite code to ask the server for the name of the person who invited you (the name of their leaderboard profile) and the amount of gold of the reward; the server does not store the code for this. The game then asks you whether you accept the invitation. Only if you accept does it keep the invite code with the time in your browser storage (local storage). If you decline, do not answer, are signed in, your device already belongs to an account or your device already holds an invite code, the game stores nothing and discards the code. After your yes, your device sends the code to the server as soon as it is online; the server keeps it with the copy of your device and uses it for at most 30 days, and the game deletes its local copy. If you open an account within that time, the server links your new account to the account that invited you and deletes the code from the device. In their list of invitations, the person who invited you sees the name of your leaderboard profile (without the player number), the day of the invitation, how many of your matches count towards the reward and whether the gold was paid. They do not see your e-mail address or your account ID. Anyone who opens your invite link sees the name of your leaderboard profile in that question, unless your profile is set to “Friends” or “Private” or your account is being deleted. The link serves to book the gold for the invitation to both accounts. If you delete your account, your name disappears from the inviting person's list; if they delete their account, the link is deleted.

When you sign in, the server sets two cookies. During sign-in a sign-in cookie lasts as long as the sign-in link. After that a session cookie keeps you signed in, for at most 30 days and 7 days without use. The cookies serve only to sign you in and keep you signed in.

Browser storage and cookies are strictly necessary for the service you asked for (§ 25 (2) no. 2 TDDDG). Consent is therefore not required, and there is no cookie banner.

## 5. Account and sign-in by e-mail

An account is optional. If you create one, I store:

- your e-mail address,
- an internal account ID and the role of the account,
- a randomly assigned player number that stays the same when you change your name,
- metadata about sign-in links and sessions,
- the time of your registration, of your last use and of the visit before it,
- the save state synced with the account and your collection,
- per profile, the in-game currency on the server: balance, bookings, purchases with in-game currency and the state of your quests and achievements,
- your match results and your rating,
- your invite code and, if you came through an invite link or invited others, the link between the accounts with the time of the invitation and of the payout (section 4),
- your friendships and friend requests with their times (section 7),
- feedback and bug reports you send with the account (section 10).

This data is deleted with the account; the player number is kept without a link to the account (section 12).

To sign in, I send you an e-mail with a link and a code. Both are valid for 15 minutes and only once. I use the e-mail address only for signing in and for messages about your account. There is no newsletter. The server deletes expired links, codes and sessions within about an hour. If you request a link for a new account and do not use it, it deletes your e-mail address in the same way.

If you turn on notifications, we store with your account the address of your device at the push service, two keys, your choices, language, time zone, and when it was saved and last used. For reminders we also store when your device last got one, and for which season, version or playtest. For the quest reminder we look at your quest progress. The message travels encrypted through the push service of your browser (Google, Mozilla, Apple or Microsoft). We delete this data when you sign out, delete your account, another account signs in on the device, or the address no longer works.

Legal basis: Art. 6 (1) (b) GDPR (user agreement for the account).

Sending e-mail: the sign-in e-mails are sent by Resend (Plus Five Five, Inc., 2261 Market Street #5039, San Francisco, CA 94114, USA) as a processor. Your e-mail address and the content of the sign-in e-mail are transferred to the USA. Basis of the transfer: the certification under the EU-U.S. Data Privacy Framework (Art. 45 GDPR) and, in addition, standard contractual clauses (Art. 46 (2) (c) GDPR). Resend stores the sending data for the term of the contract and deletes it within 90 days after its end.

## 6. Online matches

For online matches my server brokers the connection between the players. Where possible, the match itself runs directly between the two browsers (WebRTC). For technical reasons your opponent's device then learns your IP address. If a direct connection is not possible, the traffic goes through a relay server; the opponent then only sees its address.

To set up the connection and for the relay I use Cloudflare (Cloudflare, Inc., 101 Townsend St., San Francisco, CA 94107, USA) as a processor. This applies to every online match, even if it then runs directly: at the start of the match and after an interruption, your browser asks a Cloudflare server at which address it can be reached on the internet. Cloudflare receives your IP address, the port and the time. While the connection is being set up, Cloudflare can also learn the addresses at which your opponent can be reached, in every online match. If the match runs through the relay, Cloudflare also receives the duration and the amount of data, and it forwards the match data. That data is encrypted between the two browsers; Cloudflare cannot read it. Cloudflare does not receive your name, your account or your e-mail address in the process.

Legal basis: Art. 6 (1) (f) GDPR. My legitimate interest is that online matches connect reliably, also between different networks. The data processing agreement under Art. 28 GDPR is part of Cloudflare's terms of service. Cloudflare runs servers worldwide; data may be transferred to the USA. Basis of the transfer: the certification under the EU-U.S. Data Privacy Framework (Art. 45 GDPR). If this certification lapses, standard contractual clauses apply (Art. 46 (2) (c) GDPR). Cloudflare does not state a fixed retention period for this connection data; for details, see [Cloudflare's privacy policy](https://www.cloudflare.com/privacypolicy/).

If Cloudflare's relay is not available or its monthly amount of data is used up, my own server takes over the relay for new connections. Cloudflare still receives the data named above while a connection is being set up. If I move both tasks to my own server, Cloudflare receives no data.

To see how often online connections succeed, my server keeps daily totals of connection results (failure reason, whether the connection ran directly or through a relay, and a rough time range) for 30 days. These totals are not stored together with any address, account, device or room.

At the start of the match your game sends your opponent's device the name, flag, level and look of your profile. If you are signed in and play with the profile of your leaderboard entry, it also sends the public ID of your profile (section 7). Your opponent's replay then links your name to your public profile. This also applies if your profile is set to “Private”: the public ID is sent all the same.

Others can watch public online matches (quick match, ranked and weekly event) with a delay of a few seconds, also without an account. For this both devices send my server the profile name, flag and look of both players, the settings of the match and whether you are signed in. One of the devices also sends the score. As soon as somebody watches, the control inputs are sent too. The server holds this data only in memory and deletes it a few minutes after the match. Spectators see neither your IP address nor your account. Private matches can be watched only by friends of one of the two players, and only if the host has not switched this off. Matches of a tournament with friends can be watched only by the players of that tournament. If you are signed in and hide your online status, your matches cannot be watched.

Tournaments with friends: whoever opens or enters a tournament room sends the profile name, flag and look to my server. Everyone in the room sees this information, the bracket and the results. A public room also appears in a list that anyone can open, with the profile name, flag and look of the host, the rules and the number of places and players. A private room appears there only for friends of the host. The server holds it only in memory and deletes it at the latest ten minutes after the end of the tournament. For that time it also uses the IP address, to limit rooms and to enforce bans from a room. Your browser remembers the room until you close the tab. To check a result, the server can request the log of your inputs. It does not store it afterwards. If you invite a friend, my server passes your invitation with the rules and the number of places and players to that friend and does not store it. In memory it only keeps when you sent invitations for one minute, and that a friend declined for two minutes. This way nobody gets flooded with invitations.

For ranked matches your game sends the server the log of your inputs. The server replays the match with it, to verify the result and to prevent cheating. After the check it does not keep the log. It stores the result with checksum and check values, your opponent's account and profile, interim states of the match, the points scored during play, the equipment worn, quests claimed and the times.

Legal basis: Art. 6 (1) (b) GDPR; for preventing cheating Art. 6 (1) (f) GDPR.

For online matches between two accounts, the server counts how the matches end. It keeps counters per account and per pair of accounts: how often the two have played each other, how the matches ended (normally or suspiciously, for example because a player left the match or did not send a complete input log) and how many suspicious ranked results count against each of the two. The counters serve to detect arranged or manipulated results, so that ratings stay fair (section 17). The counters of an account are deleted with the account, the counters of a pair as soon as either of the two accounts is deleted. Legal basis: Art. 6 (1) (f) GDPR. My legitimate interest is a fair rating without cheating.

## 7. Leaderboard, profile name and public profile

From your first ranked match, your account has a rating under the Elo system. It changes only through ranked online duels whose result the server has verified (section 6). For each ranked online duel the server stores your rating before and after the match, or that your rating did not change. The end screen uses this to show you the change. Only your account reads these entries; they are deleted with the account.

Ranked duels come in two modes, Classic and Turbo. For each ranked duel the server also stores the mode. In each mode in which you have played a ranked duel, your account has its own rating and its own rank. What this section says about the rating and the leaderboard applies to each mode separately. Your setting “Public”, “Friends” or “Private” applies to both.

If you are signed in, the server stores an entry for the leaderboard: name and flag of the profile you choose for it in the profile settings, otherwise of your active profile. If you are among the first 100, anyone who opens the leaderboard, also without an account, sees your rank, this name, this flag, your rating, the number of your ranked matches and whether your rating is still provisional. If you are among the first three of one of the leaderboards (overall, continent or country), it also shows the look of your profile there (head shape, parts and colour), as your public profile does. You always see your own entry with your rank there, also outside the first 100. The leaderboard does not show your e-mail address or your account ID. Choose a name that does not identify you if you do not want to be recognised.

Your entry comes with a public profile. It has its own address with a random public ID (wobble-beach.gg/#/p/…). The ID is not derived from your account or your profile. Anyone who knows the address can view the profile, also without an account. The leaderboard and replays (section 8) link your name there. The public profile shows the name and flag of your entry, your level, your rating and whether it is still provisional, your rank on the leaderboard and the look of your profile (head shape, parts, colour and ball; only what your profile owns). It also shows numbers the server keeps itself: matches, win rate, best streak, online wins, smashes and play time. They are made up of the state the server recorded when your account was switched over, plus the matches it has verified since. Statistics your game counts itself are not shown on the public profile. Nor does it show your e-mail address, your account ID or your profile ID.

In the profile settings and on the leaderboard you set your profile to “Public”, “Friends” or “Private”. If it is private, your entry does not appear on the leaderboard, and the address of your public profile answers like an unknown address: visitors see “not found”. Signed-in players can then find you only through the player search, by entering your whole name together with your player number (Name#1234). If it is set to “Friends”, your entry does not appear on the leaderboard either. Your public profile is then seen only by you and your friends, when they are signed in. Everyone else sees at the address only the name of your entry, that the profile is visible to friends only and, if they are signed in, whether they can send you a friend request. Your rating keeps counting; you see it and the number of your matches, but no rank. If you had hidden yourself from the leaderboard before this change, your profile is private, otherwise public. The address shows a change within 30 seconds. Rating, entry and public profile are deleted with the account.

Only confirmed administrators can read the accounts list. Alongside the internal account ID, last use and number of linked devices, it shows the name published for your leaderboard entry, its random public ID and whether it is hidden. A visible name links to the public profile. A hidden name has a hidden mark and no link; administrators cannot open a private profile through this list either. Names from profiles never published to the leaderboard are not included. The list returns no e-mail addresses, device IDs or save data. Accounts pending deletion are excluded.

The leaderboard lists only accounts whose last ranked online duel is at most 30 days old; a duel that did not change the rating counts too. If it is older, your entry does not appear and does not count towards other players' ranks. Your rating is kept, and after your next ranked duel you are on the leaderboard again. For this the server uses the times of your ranked duels.

Besides the global leaderboard there are leaderboards for continents and countries. The server assigns you to a country and a continent by the flag of your entry; without a flag you belong to no region. A country or continent leaderboard exists only while more than 25 accounts there are listed under the rules above. If you are signed in, you see only the leaderboards of your own region. If you open the leaderboard without an account, the game sends the flag of the profile in your browser, and you see the leaderboards of that country and its continent; the server does not store this flag. Whoever sees a country or continent leaderboard sees there your rank within the region and the same details as on the global leaderboard. Private and inactive accounts do not appear there either. Before your first ranked duel you can change the flag of your entry at any time; after it, only once in 30 days. For this the server stores the time of your last change.

Friends: if you are signed in and your entry has a name, you can send other players a friend request. For this the game gives the server the public ID of their profile. The server stores each request with sender, receiver and time. If the receiver accepts, the server stores the friendship of the two accounts with the time and deletes the request. If you withdraw a request, it is deleted. If the receiver declines, the server stores the decline with its time; for 30 days the sender then cannot send them a new request. Within about one hour after these 30 days end, the server deletes the decline; earlier if the two become friends or either of the two accounts is deleted. Either of the two can end a friendship at any time; the server then deletes it.

Player search: signed-in players can search for others by name or player number to send them a friend request. You are found only if your entry has a name and “Allow friend requests” is on. A name finds public profiles only; a player number also finds profiles set to “Friends”. A private profile is found only by someone who enters the whole name and the player number together. Your friends, and players with whom a request is open, always find you. The search shows the public ID, name and flag of your entry, your level, the look of your profile, and whether you are friends or a request is open. It does not show your player number. The game sends the text that was typed to the server; the server does not store it and writes it to no log.

In your friends list and in requests you see of the other person the public ID, name and flag of their entry, their level and the look of their profile. They see the same details of you. This also applies if a profile is set to “Friends” or “Private”. They do not see your e-mail address or your account ID.

In the profile settings you switch “Allow friend requests” on or off; at the start the switch is on. If it is off, nobody can send you a request, and the sender gets the same answer as for an unknown ID. Existing friendships stay, and requests that are already open you can still accept. The server stores the switch and the visibility of your profile with your entry. Friendships and requests are deleted with the account (section 12).

Online status: while you are signed in, your entry has a name and the game is open and visible, the game keeps a connection to the server. Over it, your friends see whether you are online and whether you are in a match, also in matches on your device, such as against bots, in the career or in a tournament. They do not see the mode, the opponent or the score. Nobody else sees your status: not players whose request is open or was declined, and no public address returns it. Over the same connection the game learns when your friends or requests change. For the connection the game first fetches a single-use key, which the server holds in memory for at most 60 seconds. The server holds your status only in memory, while you are connected and for 15 seconds after your last connection closed, so that a reload does not show you as offline. It stores no history of your online times.

In the profile settings you switch “Show my status to friends” on or off; at the start the switch is on. If it is off, all your friends see you as offline. The server stores this switch with your entry; it is deleted with the account (section 12).

Legal basis: Art. 6 (1) (b) GDPR.

## 8. Shared replays

If you share a replay, you upload it to my server. Anyone with the link can watch it. The link is not tied to an account. It contains the profile names and the look of the players involved. The server stores it for 30 days, then it is deleted.

Newly recorded replays also contain the public ID of each player who plays signed in with the profile of their leaderboard entry (section 7). Their name then links to their public profile. If the profile is private or the account deleted, the link shows “not found”. This also applies to private profiles: the replay stores the public ID, but its link shows “not found”. If you later set your profile to “Public”, older replays lead to your profile too. The ID cannot be removed afterwards from other players' replays. A replay contains no e-mail address, no account ID and no profile ID.

If you are signed in, the server also stores up to 20 replays in your account. They are deleted with the account.

## 9. Playtest: your opinion on new moves

In the playtest you can try new moves and rate them. This is voluntary. When you tap "Send", my server stores:

- your thumb (up or down) for each move,
- your comment, if you write one (at most 300 characters),
- the type of device (keyboard or mouse, touch or gamepad),
- whether you played against the bot or online,
- which setting of the moves you rated (a number; the settings are the same for all players),
- a random number and the time of the last change.

The game creates the number in your browser storage (local storage), only for this rating. With it each device counts once per setting, and you can change your vote. I do not store your name, account or IP address with it. The server uses the IP address only in memory, to limit requests. Please do not write personal details in the comment.

The server deletes each rating 90 days after its last change. You can delete it earlier yourself: take back all thumbs, clear the comment and tap "Send". This deletes your ratings for all settings. If you clear your browser storage, I can no longer match the ratings to your device.

Legal basis: Art. 6 (1) (f) GDPR. My legitimate interest is to improve new moves with the opinion of the players.

## 10. Feedback and bug reports

You can rate the game, write feedback or report a bug, also without an account. This is voluntary. When you open the form, it only asks the server whether it accepts messages right now. The game sends none of your entries before you tap "Send".

For a rating or feedback, my server stores:

- your rating from 1 to 5, if you give one,
- your text, if you write one (at most 1,000 characters),
- the time, rounded down to the full hour for an anonymous message,
- your account, but only if you are signed in and choose your name instead of "Anonymous".

"Anonymous" is preselected. The game then sends neither your sign-in nor your device key, and I store no account, device, name, IP address or match number with it.

A bug report has no anonymous choice. If you are signed in, the server stores it with your account. If you play without an account, it stores the report without one, but the technical data and the replay with the player names are part of it in both cases. A bug report consists of:

- your text (at most 1,000 characters) and the time, rounded down to the full hour without an account,
- technical data: game version, browser and operating system, type of device, screen size, language and the screen in the game you came from,
- an unchanged copy of the replay of your last finished match, if one is stored on your device. It contains the names and the look of all players in that match, the inputs and, for signed-in players, the public ID (section 8).

The form shows you the technical data and the match before you send. Please do not write personal details in the text.

Only confirmed administrators read the messages and play the replays. For a message sent with an account they see the internal account ID and the name of your leaderboard entry. The server uses the IP address only in memory, to limit requests. For these messages too, the request log contains the route pattern, status code and duration (section 3), but never your text and no addresses.

The server deletes messages and replays after 180 days. If space runs short, it deletes the oldest replays earlier. Messages sent with an account are deleted with the account, together with their replays. I cannot match anonymous ratings and anonymous feedback to anyone, so I cannot find them on request either.

A bug report without an account is different: the replay shows which player you were, with the name. If you were signed in during that match, it also holds your public ID. You can be recognised by this, even if you are no longer signed in when you send the report. Such a report is not tied to your account. It therefore stays stored after you delete your account, for 180 days at most. If you want it deleted earlier, write to me and give the name and the approximate time of the match.

If another player reported a match you played together, your name stays in that replay until their report is deleted, after 180 days at the latest.

Legal basis: Art. 6 (1) (f) GDPR. My legitimate interest is to improve the game and to find and fix bugs.

## 11. Retention

- Account data: until you delete the account.
- Data for notifications: until you sign out, delete your account, another account signs in on the device, or the address no longer works.
- Copy of your profile without an account: until your device has not contacted the server for 30 days.
- Sign-in links and codes (valid for 15 minutes) and sessions (at most 30 days, 7 days without use): the server deletes them within about an hour after they expire.
- Visit count: 90 days; daily totals with no expiry.
- Daily totals of connection results: 30 days.
- Shared replays: 30 days.
- Declined friend requests: 30 days.
- Playtest ratings: 90 days after the last change.
- Feedback and bug reports with their replays: 180 days; those sent with an account no longer than the account exists.
- Deletion log, hash values of revoked device keys and player numbers of deleted accounts: no expiry (section 12).
- Server logs: there is no access log. The logs (section 3) are limited in size and overwritten continuously; they have no fixed period.
- Backups: every day the server backs up the database and the deletion log. These backups are kept on the server and, encrypted, in a second storage place, and are deleted after 14 days. Before an update it also backs up the database; these backups are deleted after 14 days too. The host keeps daily backups of the server for 7 days. The deletion log (section 12) makes sure that a restored backup does not bring a deleted account back.

## 12. Deleting your account

You can delete your account yourself in the game. You confirm the deletion through a fresh sign-in link. The account, all sessions, open sign-in links and the linked game data are deleted. The replays in your account and the messages you sent with the account (section 10) are deleted with it. A shared link is not tied to an account. It stays available until its 30 days end, also after account deletion. On request I remove it earlier. I keep a deletion log, so that a restored backup does not bring deleted accounts back. It holds the internal account ID and hash values of the device keys, no e-mail address and no game data. In addition, the database keeps the hash values of revoked device keys with no expiry, so that a deleted device cannot come back. They too contain no e-mail address and no game data.

Your leaderboard entry and your public profile are deleted with the account, including its public ID and the published look. Your friendships and all friend requests from you and to you are deleted too; you disappear from the other players' friends lists. The profile's address then shows “not found”, within 30 seconds. Other players' replays and shared replays may still contain the public ID; their link then shows “not found” as well.

After deletion, the bare player number stays in the database with no expiry, linked to nothing: no account or other data, so that it is not issued again.

## 13. Recipients

Your data goes only to the processors named above (hosting, e-mail sending, connection for online matches), if you turn on notifications, to the push service of your browser (Google, Mozilla, Apple or Microsoft) and, as described in sections 6 to 8, to other players and visitors of public profiles. I do not sell data and do not pass it on for advertising.

## 14. Your rights

You have the right of access (Art. 15 GDPR), rectification (Art. 16), erasure (Art. 17), restriction of processing (Art. 18) and data portability (Art. 20).

**Objection (Art. 21 GDPR):** Where I process data on the basis of Art. 6 (1) (f) GDPR, you can object at any time on grounds relating to your particular situation.

To do so, write to [admin@volkerotto.net](mailto:admin@volkerotto.net).

You can also lodge a complaint with a supervisory authority (Art. 77 GDPR). The authority responsible for me is the Unabhängiges Landeszentrum für Datenschutz Schleswig-Holstein (ULD), Holstenstraße 98, 24103 Kiel, Germany.

## 15. Obligation to provide data

You do not have to provide any data to play. An account needs an e-mail address; without it I cannot create an account.

## 16. Children

Wobble Beach is not aimed at children under 16. If you are younger, ask your parents before you create an account. You can always play without an account.

## 17. Automated decisions

A fixed rule decides, without human review of the individual case, whether a ranked result changes your rating. It is based on the counters from section 6. If many suspicious results count against an account in its ranked matches against the same opponent, and they make up a large share of those matches, the account counts as suspicious for that pair. If it wins a ranked match against that opponent, the rating of neither player changes. The rule does not block any account and restricts nothing else. If you think such a decision is wrong, write to [admin@volkerotto.net](mailto:admin@volkerotto.net). It is not a decision with legal or similarly significant effect within the meaning of Art. 22 GDPR.

## 18. Changes

I adapt this policy when the game or the law changes. The version on this page applies. As of: 31 December 2026.
`;
