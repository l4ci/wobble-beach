/**
 * Imprint and privacy policy, English translation (#1378). The German text in de.ts governs; the pages say so
 * (legalPageHtml in src/ui/legal/pages.ts). `pnpm gen:legal` renders public/imprint/ and public/privacy/ from this file; format:
 * src/ui/legal/render.ts. Every open point of the German text has its `[PRÜFEN: …]` (or `[Datum]`) marker at the
 * same place here; tests/unit/ui/legal/open-points.test.ts fails while any is left.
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

[PRÜFEN: VAT identification number under § 27a UStG, if any. Without a VAT ID this entry is dropped.]

## Consumer dispute resolution

I am neither willing nor obliged to take part in dispute resolution proceedings before a consumer arbitration board.

## Liability for content

As a service provider I am responsible for my own content on these pages under general law, pursuant to § 7 (1) DDG. Under Articles 4 to 6 and 8 of Regulation (EU) 2022/2065 (Digital Services Act) I am not obliged to monitor third-party information transmitted or stored, or to search for circumstances that indicate illegal activity. Obligations to remove or block information under general law remain unaffected. Liability is only possible from the moment I become aware of a specific infringement. If I become aware of infringements, I will remove the content concerned immediately.

## Liability for links

This website contains links to external third-party websites whose content I cannot influence. The respective provider is responsible for that content. No infringements were apparent at the time of linking. If I become aware of infringements, I will remove the links immediately.

## Copyright

The game, its graphics, texts and sounds are subject to German copyright law. Reproduction, editing and distribution beyond the limits of copyright law require my written consent. Fonts: Luckiest Guy and Fredoka, each under its open-source licence [PRÜFEN: take the licence names from \`src/styles/fonts/\`].
`;

export const PRIVACY_EN = `
# Privacy policy

## 1. Controller

Volker Otto, Glashütter Kirchenweg 25, 22851 Norderstedt, Germany
E-mail: [admin@volkerotto.net](mailto:admin@volkerotto.net)

No data protection officer is appointed, because there is no legal obligation to do so.

## 2. Summary

Wobble Beach works without an account. There is no advertising, no tracking, no analytics services and no embedded third-party content. Fonts are hosted on my server. I process personal data only as far as running the game requires.

## 3. Visiting the website (hosting and server logs)

When you visit, your browser transmits technically necessary data: IP address, time, requested address, status code and information about the browser. The server needs this data to deliver the page, to fend off attacks and to limit abuse (request limits per IP address).

The request log of the game API contains the route pattern, status code and duration, but no addresses and no credentials. [PRÜFEN: Does the edge proxy (Caddy) keep access logs with IP addresses, and for how long? State the period here.]

Legal basis: Art. 6 (1) (f) GDPR. My legitimate interest is secure and stable operation.

Hosting: Hetzner Online GmbH, Industriestr. 25, 91710 Gunzenhausen, Germany. [PRÜFEN: server location.] A data processing agreement under Art. 28 GDPR is in place with Hetzner. [PRÜFEN: the agreement is concluded.]

## 4. Storage in your browser

The game keeps save state, profile, settings and replays in your browser storage (local storage). This data stays on your device as long as you do not connect an account. [PRÜFEN: docs/accounts.md:53 describes a cloud backup of a guest device (per-device saves on the server, packages/server/migrations/001_init.sql); check whether a device uploads data without an account.] You can delete it at any time in your browser settings.

When you sign in, the server sets a session cookie. Its only purpose is to keep you signed in. [PRÜFEN: The code sets two cookies: \`wobble_session\` (at most 30 days, 7 days without use) and, during sign-in, \`__Secure-wobble_login\` for the lifetime of the sign-in link (packages/server/src/routes/accounts.ts:81).]

Both are strictly necessary for the service you asked for (§ 25 (2) no. 2 TDDDG). Consent is therefore not required, and there is no cookie banner.

## 5. Account and sign-in by e-mail

An account is optional. If you create one, I store:

- your e-mail address,
- an internal account ID and the role of the account,
- metadata about sign-in links and sessions,
- the time of your last use and of the visit before it,
- the game data linked to the account (save state, collection, purchases with in-game currency, quests, ranking values). [PRÜFEN: There is no ranking table yet (M02); match results are stored.]

To sign in, I send you an e-mail with a link and a code. Both are valid for 15 minutes and only once. I use the e-mail address only for signing in and for messages about your account. There is no newsletter.

Legal basis: Art. 6 (1) (b) GDPR (user agreement for the account).

Sending e-mail: the sign-in e-mails are sent by Resend (Resend, Inc., USA [PRÜFEN: exact company name and address]) as a processor. Your e-mail address and the content of the sign-in e-mail are transferred to the USA. Basis of the transfer: [PRÜFEN: certification under the EU-U.S. Data Privacy Framework (Art. 45 GDPR) or standard contractual clauses (Art. 46 (2) (c) GDPR); state how long Resend keeps its sending logs].

## 6. Online matches

For online matches my server brokers the connection between the players. Where possible, the match itself runs directly between the two browsers (WebRTC). For technical reasons your opponent's device then learns your IP address. If a direct connection is not possible, the traffic goes through a relay server on my server; the opponent then only sees its address.

For ranked matches the server stores the result and a log of the inputs, to verify the result and to prevent cheating. [PRÜFEN: The tables store ticket, result, checksum and digests; the input log is re-simulated and has no column (packages/server/migrations/019_match_verification.sql, 020_match_endings.sql).]

Legal basis: Art. 6 (1) (b) GDPR; for preventing cheating Art. 6 (1) (f) GDPR.

## 7. Leaderboard and profile name

If you take part in ranked online duels, your profile name, your look in the game and your rating appear on the public leaderboard. Choose a name that does not identify you if you do not want to be recognised. In the profile settings you can [PRÜFEN: turn off visibility on the leaderboard, once M02 offers this; otherwise delete the sentence].

Legal basis: Art. 6 (1) (b) GDPR.

## 8. Shared replays

If you share a replay, you upload it to my server. Anyone with the link can watch it. It contains the profile names and the look of the players involved. [PRÜFEN: retention period of shared replays.]

## 9. Retention

- Account data: until you delete the account.
- Sign-in links and expired sessions: cleaned up technically after they expire.
- Server logs: [PRÜFEN: period, e.g. 14 days].
- Backups: [PRÜFEN: backup cycle and the period after which deleted accounts also disappear from backups].

## 10. Deleting your account

You can delete your account yourself in the game. You confirm the deletion through a fresh sign-in link. The account, all sessions, open sign-in links and the linked game data are deleted. [PRÜFEN: A shared replay stays available after account deletion until it expires after 30 days (docs/replays.md:35).] I keep a deletion log without plain data, so that a restored backup does not bring deleted accounts back. [PRÜFEN: The journal holds the account ID (UUID) in plain text and SHA-256 hashes of device secrets, no e-mail and no game data (packages/server/src/deletion-journal.ts:5).] [PRÜFEN: describe exactly what the deletion journal holds.]

## 11. Recipients

Your data goes only to the processors named above (hosting, e-mail sending). I do not sell data and do not pass it on for advertising.

## 12. Your rights

You have the right of access (Art. 15 GDPR), rectification (Art. 16), erasure (Art. 17), restriction of processing (Art. 18) and data portability (Art. 20).

**Objection (Art. 21 GDPR):** Where I process data on the basis of Art. 6 (1) (f) GDPR, you can object at any time on grounds relating to your particular situation.

To do so, write to [admin@volkerotto.net](mailto:admin@volkerotto.net).

You can also lodge a complaint with a supervisory authority (Art. 77 GDPR). The authority responsible for me is the Unabhängiges Landeszentrum für Datenschutz Schleswig-Holstein (ULD), Holstenstraße 98, 24103 Kiel, Germany.

## 13. Obligation to provide data

You do not have to provide any data to play. An account needs an e-mail address; without it I cannot create an account.

## 14. Children

[PRÜFEN: minimum age for accounts. Account processing is based on contract, not on consent, so Art. 8 GDPR does not apply directly. Contracts with minors, however, usually need the parents' consent. Suggestion: "You may create an account from the age of 16, below that only with your parents' consent. You can always play without an account."]

## 15. Automated decisions

There is no automated decision-making within the meaning of Art. 22 GDPR. [PRÜFEN: if an automatic exclusion from the leaderboard on suspicion of cheating comes, describe it here and name a way to get in touch.]

## 16. Changes

I adapt this policy when the game or the law changes. The version on this page applies. As of: [Datum].
`;
