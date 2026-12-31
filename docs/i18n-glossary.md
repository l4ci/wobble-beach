# Translation glossary and tone

Fixed terms of Wobble Beach, with the German source term and the English term that the game uses today. Every later language uses one fixed word per row and keeps it the same on every screen. If a language has no good word, keep the English term and say so in the pull request.

Per-string context (where a text shows, what kind of control it is, how long it may be) lives in `src/i18n/context/`. German is the source language; English is written for natural English and is not a word-for-word copy.

Length limits that have not been measured in the real layout are advisory. They are at least as long as the longer current German or English text; placeholder values have variable length and are checked in the later screen-fit pass. Do not shorten a natural translation solely to meet an unmeasured limit. Check both viewport sizes before treating a limit as a hard maximum.

## Fixed terms

| Concept | German | English | Notes |
| --- | --- | --- | --- |
| Game name | Wobble Beach | Wobble Beach | Never translated. |
| Start button on the main menu | SPIELEN | PLAY | Verb, upper case. The same word starts every match; see "One word per concept". |
| Solo mode group | Allein | Solo | Tab of the play panel. |
| Local mode group | Lokal | Local | Tab of the play panel. It names where you play; its tiles name how many play. |
| One against one on one device | 1 gegen 1 | 1v1 | Tooltip: "Two players, one device". |
| Two against two | 2 gegen 2 | 2v2 | Tiles in the tabs Solo, Local and Online. Tooltips: "You and three bots" in Solo, "Friends and bots, one device" in Local. |
| Bot match | Gegen Bot | Vs Bot | Human against a computer player. |
| Bot against bot | Bot vs Bot | Bot vs Bot | Watch only. |
| Bot levels | Leicht · Mittel · Schwer | Easy · Medium · Hard | Level names, also used in quests. |
| Tournament mode | Turnier | Tournament | |
| Single elimination | Single Elimination | Single Elimination | Loanword in German; keep the term. |
| Double elimination | Double Elimination | Double Elimination | Loanword in German; keep the term. |
| Online mode | Online | Online | |
| Quick match (online) | Quick-Match | Quick match | Matchmaking without a code. |
| Room (online) | Raum | Room | "Create room". |
| Rematch | Rematch | Rematch | Button after an online game. |
| Weekly event | Wochen-Event | Weekly event | Changes Monday 00:00 UTC. |
| Quest | Quest | Quest | Same word in both. Daily quests ("Today") and weekly quests ("This week"). |
| Gold | Gold | Gold | The soft currency. Always lower case in running English ("{n} gold"). |
| XP | XP | XP | Experience points. |
| Level | Level | Level | Player level; short form "Lv" / "LV". German never says "Stufe" for it. |
| Wardrobe | Umkleide | Wardrobe | Where cosmetics are bought and put on the figure. |
| Inventory | Umkleide | Wardrobe | Not a separate term: the owned-items screen is the Wardrobe. "Inventory" and "Inventar" no longer appear in the UI. |
| Cosmetic | Kosmetik | Cosmetic | An item that changes looks only. |
| Wardrobe tab: seasons | Saisons | Seasons | Level-1 wardrobe tab for the running seasons. Not the game's season names (Christmas, Winter). |
| Wardrobe tab: the character | Wobble | Wobble | Level-1 wardrobe tab for colour, hair, head and the other body categories. Never translated: it is the character's name. |
| Achievements | Erfolge | Achievements | Badges with tiers. |
| Replays | Replays | Replays | Saved matches to watch again. |
| Profile | Profil | Profile | |
| Stats | Statistik | Stats | |
| Settings | Einstellungen | Settings | |
| Credits | Credits | Credits | |
| News | News | News | Posts stay German and English. |
| Purist mode | Puristen-Modus | Purist mode | Classic look, no meta game. |
| Match | Match | Match | One contest between two sides. Full rule in "One word per concept" below. |
| Set | Satz | Set | Volleyball set (part of a best-of match), not a settings "set". |
| Best of 3 / Best of 5 | Best of 3 / Best of 5 | Best of 3 / Best of 5 | Keep the numerals. |
| Point | Punkt | Point | Score unit. |
| Serve | aufschlagen | Serve | Not in the current strings; reserved for a future volleyball-serve label. |
| Rally | Ballwechsel | Rally | Time the ball is in play. |
| Smash | Schmetterball | Smash | Hard spike. |
| Four-touch fault | Vierfach-Fehler | Four-touch fault | Fault on one touch beyond the configured limit (three by default). The German and English names refer to the default rule; custom rules can change or remove the limit. |
| Win streak | Serie | Streak | German "Beste Serie", English "Best streak" / "Wins in a row". |
| Shutout | Zu-null-Sieg | Shutout | A win without conceding a point. |
| Comeback | Comeback | Comeback | Won after a 5-point deficit. |
| Speed modes | Langsam · Normal · Turbo · Hyper | Slow · Normal · Turbo · Hyper | Names stay in Latin script; add a local word only if natural. |
| Gravity modes | Normal · Mond · Jupiter | Normal · Moon · Jupiter | |
| Ball size modes | Normal · Riesig · Mini | Normal · Huge · Mini | |
| House rules | Eigener Modus | Custom rules | Player-made rule set. German says "Eigener Modus", never "Custom-Regeln". English buttons and quest goals say "Custom" / "Custom mode". |
| Reaction | Reaktion | Reaction | Emoji sent in an online match. |
| Account | Konto | Account | Optional sign-in that syncs a profile. Say "sign in", never "log in". |
| Code from the email | Code aus der Mail | Code from the mail | 6 digits, sent by email, valid in this browser only. |

Terms of the German column are taken from `src/i18n/lang/de/`.

## One word per concept

Decided in #2308 (2026-12-17). Each row has one term per language. Use it on every screen, in every button, toast and help text. Buttons are upper case where they are today. Where a language needs a different grammatical form (case, plural), the stem stays the same.

| Concept | en | de | da | es | fr | it | pl | tr | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Start a match | PLAY | SPIELEN | SPIL | JUGAR | JOUER | GIOCA | GRAJ | OYNA | One word on every button that starts a match: home menu, last setup button, tournament overview, online bar. "KICK OFF!" and "START GAME" are gone. "START TOURNAMENT" starts a tournament, not a match, and stays. |
| Resume a paused match | RESUME | WEITER | FORTSÆT | CONTINUAR | REPRENDRE | RIPRENDI | WZNÓW | DEVAM | Same word on setup (from pause) and in the pause menu. |
| First-run invitation | Play now | Jetzt spielen | Spil nu | Jugar ahora | Jouer maintenant | Gioca ora | Zagraj teraz | Hemen oyna | Two words are intended. "Play now" on the first screen opens the name form and starts no match, so it is not PLAY. The name form button ("Let's go" / "Los geht's" / "Af sted" / "¡Vamos!" / "C’est parti" / "Si parte" / "Zaczynamy" / "Hadi başlayalım") confirms the name. The in-match serve shout (HUD) is a third thing and stays. |
| Sign in (verb) | Sign in | Anmelden | Log ind | Iniciar sesión | Se connecter | Accedi | Zaloguj się | Giriş yap | English never says "log in" or "login" as a verb. |
| Sign-in (noun) | sign-in | Anmeldung, Anmeldelink | login | acceso | connexion | accesso | logowanie | giriş | English noun is "sign-in" (for example "sign-in link"). The other languages keep the noun their file already used; it belongs to the same word family as the verb. |
| One match | match | Match | kamp | partido | match | partita | mecz | maç | One contest between two sides, from start to the end screen. Also tournament rounds ("Third-place match") and the pause menu ("End match"). German says "Match", not "Spiel", for one contest. |
| Matches as a count | games | Spiele | kampe | partidos | matchs | partite | mecze | maç | English and German use "games" / "Spiele" only in counts such as "{n} games" (stats, achievements, tournament table). Every other language uses its match word for the count. |
| The software | game | Spiel | spil | juego | jeu | gioco | gra | oyun | "game" also means the product: "Reload the game", "game version". That is a different concept from one match and keeps the word. German "Spielstand" (save) and "Spielfeld" (court) stay. |
| Computer opponent | bot | Bot | bot | bot | bot | bot | bot | bot | Never "computer" in player-facing text. |
| Ranked match | Ranked match | Ranked-Match | rangeret kamp | partido Ranked | match Ranked | partita Ranked | mecz rankingowy | dereceli maç | "duel" and its translations are gone. Sentences that name the contest use this term. The short mode name "Ranked" stays on the Online tile (no room for a second word, see online-tiles.spec.ts), on two more tight buttons (sign in for Ranked, Ranked again) and in the search status line. Danish "duel" still means a rally (see Danish). |
| Wardrobe | Wardrobe | Umkleide | Garderobe | Vestuario | Vestiaire | Guardaroba | Szatnia | Gardırop | The tile, its tooltip, its lock text and the screen title all say Wardrobe. |
| Player level | level | Level | level | nivel | niveau | livello | poziom | seviye | The level of a profile. "Stufe" (and Danish "niveau") stays where it means something else: a bot difficulty, an achievement tier, a career step, a zoom step. |
| Ranking table | ranking | Rangliste | rangliste | ranking | classement | classifica | ranking | sıralama | The home tile, the screen title and every text about it. German never says "Bestenliste". The English legal text still says "leaderboard". |
| Leave a match or a screen | Leave | Verlassen | Forlad | Salir | Quitter | Esci | Opuść | Çık | One word on every button that leaves, the game-over screen included. German and English never say "Exit". |

## Tone

German source: informal "du", short, dry and playful. Jokes are about gaming and nerd culture (the main menu taglines, the random player names). Buttons are verbs or short nouns. Error messages say what happened and what to do next, without blame. Quips and shouts are upper case and short.

English: natural game English for a casual browser game, informal and friendly. Short buttons, sentence case for sentences, title case for names of modes and screens. Use contractions in running text. Do not copy German word order or its jokes word for word; keep the joke's meaning and replace it when it does not carry over. Quips keep the same count and the same trigger as the German list.

For each later language, follow the same model: second person singular informal where the language has one (es "tú", it "tu", pl "ty", fr "tu", tr "sen", da "du"), the same playful gaming register, upper-case short quips, one fixed word per glossary row, and no translation of the brand, of colour save ids or of technical codes.


### Spanish (es)

Informal **tú**, with short, direct buttons and playful gaming language. Use **partido** for a match and **jugada** for a rally; a **set** is one part of the match. Sports terms: **saque** (serve, reserved), **punto de partido** (match point), **falta** (fault), **toque** (touch), **remate** (smash). The default four-touch fault is **cuatro toques**; custom rules may change the touch limit. Currency is **oro**, the wardrobe is **Vestuario**, a quest is a **misión**, a tournament is a **torneo**, and an online room is a **sala**. Keep the brand, technical codes and saved colour ids unchanged. Short shouts stay upper case; jokes may be adapted to sound natural.

### Italian (it)

Informal **tu**, with concise verbs on buttons and a friendly, playful gaming voice. Use **partita** for a match, **scambio** for a rally and **set** for a volleyball set. Match length is **al meglio di 3 / 5**. Sports terms: **servizio** (serve, reserved), **match point** (match point), **fallo** (fault), **tocco** (touch), **schiacciata** (smash). The default four-touch fault is **fallo di 4 tocchi**; custom rules may change the touch limit. Currency is **oro**, the wardrobe is **Guardaroba**, a quest is a **missione**, a tournament is a **torneo**, and an online room is a **stanza**. Keep the brand, technical codes and saved colour ids unchanged. Short shouts stay upper case; adapt jokes instead of copying German word order.

### French (fr)

Informal **tu**, concise verbs on buttons and playful, familiar gaming language. Use **match**, **échange** (rally), **service** (serve, reserved), **set**, **balle de match**, **faute**, **touche** (ball contact) and **smash**. The default four-touch fault is **quatre touches**; custom rules can change the limit. Currency is **or**, the wardrobe is **Vestiaire**, a quest is a **quête**, a tournament is a **tournoi**, and an online room is a **salon**. Keep the brand, technical codes and saved colour ids unchanged. Shouts stay short and upper case; adapt jokes to French. The current formatter follows French `Intl.PluralRules`: zero uses the `one` slot too.

### Polish (pl)

Informal **ty**, usually implied by the verb, with direct buttons and a friendly gaming voice. Use **mecz**, **wymiana** (rally), **zagrywka** (serve, reserved), **set**, **piłka meczowa**, **błąd**, **odbicie** (ball contact) and **atak** (smash). The default four-touch fault is **cztery odbicia**; custom rules can change the limit. Currency is **złoto**, the wardrobe is **Szatnia**, a quest is a **zadanie**, a tournament is a **turniej**, and an online room is a **pokój**. Keep the brand, technical codes and saved colour ids unchanged. Shouts stay upper case; adapt puns instead of copying German word order.

Polish integer counts use `{n|one|few|many}`: `1` selects `one`, `2–4` and `22–24` select `few`, and `0`, `5–21` and `25` select `many`, following `Intl.PluralRules`. Fill every slot, even when two forms share a spelling (for example `dzień|dni|dni`). The third slot also handles any category other than `one` and `few`; these messages count whole items and do not provide fractional forms. Existing `{n|one|other}` messages in the other languages retain their two-form behaviour.

### Turkish (tr)

Informal **sen**, short imperative verbs on buttons and a playful gaming voice. Use **maç**, **ralli** (rally), **servis** (serve, reserved), **set**, **maç topu** (match point), **hata** (fault), **vuruş** (ball contact) and **smaç** (smash). The default four-touch fault is **dört vuruş**; custom rules can change the limit. Currency is **altın**, the wardrobe is **Gardırop**, a quest is a **görev**, a tournament is a **turnuva**, and an online room is an **oda**. Keep the brand, technical codes and saved colour ids unchanged. Shouts stay upper case; adapt puns instead of copying German word order.

Turkish puts no plural suffix after a number ("5 puan"). Suffixes follow vowel harmony, so a suffix after `{name}` or `{n}` would be wrong for some values. Reword so that no suffix attaches to a placeholder (for example "Oyuncu: {name}").

### Danish (da)

Informal **du**, direct buttons and a friendly, playful gaming voice. Use **kamp**, **duel** (rally), **serv** (serve, reserved), **sæt**, **matchbold**, **fejl** (fault), **berøring** (ball contact) and **smash**. The default four-touch fault is **4-berøringsfejl**; custom rules can change the limit. Currency is **guld**, the wardrobe is **Garderobe**, a quest is a **mission**, a tournament is a **turnering**, and an online room is a **rum**. Keep the brand, technical codes and saved colour ids unchanged. Danish compounds can get long: prefer the shorter natural word on buttons. Shouts stay upper case; adapt puns instead of copying German word order.
