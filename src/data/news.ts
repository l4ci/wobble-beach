import { fallbackValue } from '../i18n/registry';
/** Static news and changelog posts (#509). Edited by commit; texts are Markdown-subset (rendered by `ui/markdown`). */
export interface NewsText { headline: string; extract: string; body: string }
export interface NewsEntry {
  /** Stable slug (`[a-z0-9-]`): the URL fragment `#/news/<id>` and the per-device read state key. */
  id: string;
  /** Day of the post, `YYYY-MM-DD` (UTC). */
  date: string;
  de: NewsText;
  en: NewsText;
}

/** Future UI languages use English posts until their own news exists. */
export function newsText(entry: { de: NewsText; en?: NewsText }, lang: string): NewsText {
  return fallbackValue(lang, code => (entry as Partial<Record<string, NewsText>>)[code])!;
}

/**
 * Append new posts at the end (oldest first). `pnpm news:draft --write` inserts before the marker.
 * Entries of the same day: the later-listed one counts as newer.
 */
export const NEWS: readonly NewsEntry[] = [
  {
    id: 'hello-world',
    date: '2026-11-09',
    de: {
      headline: 'Hallo Welt, hallo Strand',
      extract: 'Wobble Beach ist ein Beachvolleyball-Spiel mit wabbeligen Blobs, direkt im Browser. Hier steht, was es ist und warum es es gibt.',
      body: [
        'Willkommen am Strand!',
        '',
        '**Wobble Beach** ist ein Beachvolleyball-Spiel mit wabbeligen Blobs: zwei Blobs, ein Netz, ein Ball und ziemlich viel Wackeln. Es läuft direkt im Browser, ohne Download und ohne Anmeldung.',
        '',
        '## Warum es das gibt',
        '',
        'Weil ein guter Ballwechsel keine große Technik braucht. Das Spiel ist eine Verbeugung vor [Arcade Volleyball](https://dos.zone/arcade-volleyball-1987/) (DOS, 1987) und vor dem Klassiker Blobby Volley. Wobble Beach ist ein unabhängiges Projekt: Es verwendet weder Code noch Grafiken, Sounds oder Namen der Originale.',
        '',
        '## Was drinsteckt',
        '',
        '- Gegen einen Bot, einen Freund am selben Gerät, im Turnier oder online spielen',
        '- Den eigenen Blob in der Umkleide einkleiden: Hüte, Frisuren, Brillen und mehr',
        '- Ein Profil mit Statistiken und Erfolgen',
        '',
        'Neuigkeiten und Änderungen erscheinen ab jetzt hier. Viel Spaß, und bis gleich im Sand!',
      ].join('\n'),
    },
    en: {
      headline: 'Hello world, hello beach',
      extract: 'Wobble Beach is a beach volleyball game with wobbly blobs, right in your browser. Here is what it is and why it exists.',
      body: [
        'Welcome to the beach!',
        '',
        '**Wobble Beach** is a beach volleyball game with wobbly blobs: two blobs, one net, one ball and a lot of wobble. It runs right in your browser, with no download and no sign-up.',
        '',
        '## Why it exists',
        '',
        'Because a good rally does not need fancy tech. The game is a tip of the hat to [Arcade Volleyball](https://dos.zone/arcade-volleyball-1987/) (DOS, 1987) and to the classic Blobby Volley. Wobble Beach is an independent project: it uses no code, graphics, sounds or names from the originals.',
        '',
        '## What is inside',
        '',
        '- Play against a bot, a friend on the same device, in a tournament or online',
        '- Dress your blob in the wardrobe: hats, hair, glasses and more',
        '- A profile with stats and achievements',
        '',
        'News and changes will show up here from now on. Have fun, and see you on the sand!',
      ].join('\n'),
    },
  },
  {
    id: 'v0-11-0',
    date: '2026-11-09',
    de: {
      headline: 'Version 0.11.0: Neue Looks und Neuigkeiten',
      extract: 'Zehn neue Kleidungsstücke, Zufallsauswahl für Ball und Farbe und ein News-Panel auf dem Startbildschirm.',
      body: [
        '## Neu',
        '',
        '- Zehn neue Kleidungsstücke, darunter Nerd-Brille, Monokel, Schal, Raumanzug und Pompadour-Frisur',
        '- Zufällige Farbe und zufälliger Ball: Die Garderobe hat jeweils eine Zufalls-Kachel',
        '- Dieses News-Panel auf dem Startbildschirm',
        '- Flüssigere Bewegung von Ball und Blobs, auch auf 120-Hz-Bildschirmen',
        '- Jede Spielerin und jeder Spieler wählt genau ein Eingabegerät',
        '- Die Pause zeigt jede geänderte Regel',
        '',
        '## Verbessert',
        '',
        '- Kompaktere Belohnungskarte nach dem Spiel',
        '- Der Ball behält sein Aussehen bis zum nächsten Aufschlag',
        '- Ein vereinbarter Online-Aufgabe-Sieg zählt jetzt für die Siegesserie',
        '',
        '## Behoben',
        '',
        '- Mehrere kleine Fehler bei Turnier-Farben, Gold nach Turbo-Matches und fehlgeschlagenem Löschen eines Kontos',
        '- Sicherheit, Performance und Server-Optimierungen.',
      ].join('\n'),
    },
    en: {
      headline: 'Version 0.11.0: new looks and news',
      extract: 'Ten new cosmetics, a Random pick for ball and colour, and a news panel on the home screen.',
      body: [
        '## New',
        '',
        '- Ten new cosmetics, including nerd glasses, a monocle, a scarf, a space suit and a pompadour',
        '- Random colour and Random ball: the wardrobe has a Random tile for each',
        '- This news panel on the home screen',
        '- Smoother ball and blob motion, also on 120 Hz screens',
        '- Each player picks exactly one input device',
        '- The pause screen lists every rule you changed',
        '',
        '## Improved',
        '',
        '- A slimmer reward card after the match',
        '- The ball keeps its look until the next serve',
        '- An agreed online forfeit now counts toward the win streak',
        '',
        '## Fixed',
        '',
        '- A handful of small bugs in tournament colours, gold after Turbo matches and failed account deletion',
        '- Security, performance and server optimisations.',
      ].join('\n'),
    },
  },
  {
    id: 'v0-12-0',
    date: '2026-11-10',
    de: {
      headline: 'Version 0.12.0: Taucherbrille, Discokugel und acht neue Farben',
      extract: 'Sechzehn neue Kleidungsstücke, vier Bälle, acht Farben und eine kompakte Farbauswahl in der Garderobe.',
      body: [
        '## Neu',
        '',
        '- Sechzehn neue Kleidungsstücke, darunter Taucherbrille, Lolli, Trillerpfeife, Schwimmring und Heldenumhang',
        '- Vier neue Bälle: Kokosnuss, Kugelfisch, Discokugel und die schwarze Acht',
        '- Acht neue Farben, jetzt als Farbverlauf sortiert',
        '- Farbvarianten wählst du in einer Leiste unten in der Garderobe',
        '- Ein Ladebildschirm und eine lustige Seite für Adressen, die es nicht gibt',
        '- Mehr Sprüche unter dem Logo',
        '',
        '## Verbessert',
        '',
        '- Kopfform und Frisur sind eine gemeinsame Wahl in der Garderobe',
        '- Ohne verbundenes Gamepad erklärt der Gamepad-Knopf beim Klick, was fehlt',
        '- Die News öffnen oben, und Schließen führt in einem Schritt zurück',
        '',
        '## Behoben',
        '',
        '- Eine gekaufte Farbe färbt den Blob wieder sofort ein',
        '- Kleine Darstellungsfehler bei Schaltern und im Menü',
        '- Sicherheit, Performance und Server-Optimierungen.',
      ].join('\n'),
    },
    en: {
      headline: 'Version 0.12.0: diving masks, disco balls and eight new colours',
      extract: 'Sixteen new cosmetics, four balls, eight colours and a compact colour picker in the wardrobe.',
      body: [
        '## New',
        '',
        '- Sixteen new cosmetics, including a diving mask, a lollipop, a whistle, a swim ring and a hero cape',
        '- Four new balls: coconut, pufferfish, disco ball and eight ball',
        '- Eight new colours, now sorted as a colour gradient',
        '- Pick colour variants from a bar at the bottom of the wardrobe',
        '- A loading screen, and a funny page for addresses that do not exist',
        '- More taglines under the logo',
        '',
        '## Improved',
        '',
        '- Head shape and hair are one choice in the wardrobe',
        '- Without a connected gamepad, the Gamepad button explains what is missing when you click it',
        '- The news open at the top, and Close takes you back in one step',
        '',
        '## Fixed',
        '',
        '- An owned colour recolours your blob right away again',
        '- Small display bugs in switches and the menu',
        '- Security, performance and server optimisations.',
      ].join('\n'),
    },
  },
  {
    id: 'v0-13-0',
    date: '2026-11-11',
    de: {
      headline: 'Version 0.13.0: Emojis, lebhafte Bots und Statistik in der Pause',
      extract: 'Reagiere im Match mit Emojis, sieh dir Statistik und Erfolge in der Pause an und melde dich mit einem Code aus der Mail an.',
      body: [
        '## Neu',
        '',
        '- Emoji-Reaktionen im Match, über ein Ringmenü',
        '- Bots wackeln, hüpfen und reagieren auf Punkte',
        '- Statistik und Erfolge öffnest du jetzt auch aus dem Pausenmenü',
        '- Ein Startbildschirm für neue Spieler',
        '- Die Anmelde-Mail enthält einen 6-stelligen Code',
        '- Eigener Regler für die Lautstärke der Effekte',
        '',
        '## Verbessert',
        '',
        '- Fällt ein Mitspieler im Online-Match aus, bleibt sein Platz 60 Sekunden für ihn frei',
        '- Schriften laden schneller',
        '',
        '## Behoben',
        '',
        '- Eine Niederlage im Doppel-K.-o. zählt nur noch einmal',
        '- Fehler bei Spielständen, Anmeldung und Wiederholungen',
        '- Sicherheit, Performance und Server-Optimierungen.',
      ].join('\n'),
    },
    en: {
      headline: 'Version 0.13.0: emojis, lively bots and stats in the pause menu',
      extract: 'React with emojis in a match, open stats and achievements from the pause menu and sign in with a code from the mail.',
      body: [
        '## New',
        '',
        '- Emoji reactions in a match, from a radial menu',
        '- Bots wiggle, hop and react to points',
        '- Stats and achievements now also open from the pause menu',
        '- A start screen for new players',
        '- The login mail carries a 6-digit code',
        '- A separate volume setting for effects',
        '',
        '## Improved',
        '',
        '- If a player drops out of an online match, the seat stays free for them for 60 seconds',
        '- Fonts load faster',
        '',
        '## Fixed',
        '',
        '- A double-elimination loss counts only once',
        '- Bugs in saves, sign-in and replays',
        '- Security, performance and server optimisations.',
      ].join('\n'),
    },
  },
  {
    id: 'v0-14-0',
    date: '2026-11-13',
    de: {
      headline: 'Version 0.14.0: Gold für Level-ups, ein Online-Spielstand und zehn neue Erfolge',
      extract: 'Level-ups bringen jetzt Gold, Level 5, 10, 15 und 20 schalten Gold-Kosmetik frei, und jeder Account hat einen Online-Spielstand.',
      body: [
        '## Neu',
        '',
        '- Jedes Level-up bringt Gold; Level 5, 10, 15 und 20 schalten Stirnband, Kappe, Zauberhut und Krone in Gold frei',
        '- Das Profil zeigt deine nächste Belohnung',
        '- Ein Online-Spielstand pro Account: Haben Gerät und Account unterschiedlichen Fortschritt, wählst du, welchen du behältst',
        '- Zehn neue Erfolge, darunter Online-Siege, Garderoben-Sammler und ein versteckter',
        '- Die Version steht über dem Logo, und die Menü-Icons zeigen ihren Namen bei Hover und Fokus',
        '- Neuigkeiten zählen angemeldet die neuen Beiträge seit deinem letzten Besuch',
        '- Die Einstellungen erklären, wie du das Reaktionsrad öffnest',
        '- Vollere Trefferklänge, eine Gummiwand, ein Netz aus Maschen und kürzere Pfiffe',
        '- Der Bildschirm nach der Runde zeigt deine Siegesserie',
        '',
        '## Behoben',
        '',
        '- Garderoben-Sammler zählt jetzt auch Level-Belohnungen',
        '- Sicherheit, Performance und Server-Optimierungen.',
      ].join('\n'),
    },
    en: {
      headline: 'Version 0.14.0: gold for level-ups, one online save and ten new achievements',
      extract: 'Level-ups now pay gold, levels 5, 10, 15 and 20 unlock gold cosmetics, and each account keeps one online save.',
      body: [
        '## New',
        '',
        '- Every level-up pays gold; levels 5, 10, 15 and 20 unlock a gold headband, cap, wizard hat and crown',
        '- The profile shows your next reward',
        '- One online save per account: if your device and your account hold different progress, you choose which one to keep',
        '- Ten new achievements, including online wins, wardrobe collector and a hidden one',
        '- The version sits above the logo, and the menu icons show their name on hover and focus',
        '- News count new posts since your last visit when you are signed in',
        '- Settings explain how to open the reaction wheel',
        '- Fuller hit sounds, a rubber wall, a mesh net and shorter whistles',
        '- The post-round screen shows your win streak',
        '',
        '## Fixed',
        '',
        '- Collector achievements now count level rewards',
        '- Security, performance and server optimisations.',
      ].join('\n'),
    },
  },
  {
    id: 'v0-15-0',
    date: '2026-11-15',
    de: {
      headline: 'Version 0.15.0: Quests, Wochen-Events, Winter-Garderobe und der Shop ist zurück',
      extract: 'Tägliche und wöchentliche Quests, ein Event pro Woche, Wintersachen im Shop und Menüs, die du mit dem Gamepad bedienst.',
      body: [
        '## Neu',
        '',
        '- Tägliche und wöchentliche Quests bringen Gold',
        '- Jede Woche ein Event mit eigenen Regeln, gegen Bots und online',
        '- Winter-Garderobe: Weihnachts-Set, Schneemann-Set und ein Geschenk-Ball, nur im Winter zu kaufen',
        '- Der Shop ist zurück: mit den Kategorien der Garderobe und einer Startseite mit Neuem und Saisonalem',
        '- Menüs lassen sich mit dem Gamepad bedienen',
        '- Gold glänzt jetzt metallisch, und der Start erklärt das Spiel und lässt dich die Sprache wählen',
        '',
        '## Verbessert',
        '',
        '- Längere Matches bringen mehr, und wer ein laufendes Online-Match verlässt, verliert es',
        '- Die Garderobe passt besser auf den Bildschirm, und Bärte und Monokel sitzen richtig',
        '- Die Einstellungen behalten ihre Position, wenn du einen Schalter umlegst',
        '',
        '## Behoben',
        '',
        '- Die Credits haben den richtigen Hintergrund',
        '- Sicherheit, Performance und Server-Optimierungen.',
      ].join('\n'),
    },
    en: {
      headline: 'Version 0.15.0: quests, weekly events, a winter wardrobe and the shop is back',
      extract: 'Daily and weekly quests, an event every week, winter items in the shop and menus you can drive with a gamepad.',
      body: [
        '## New',
        '',
        '- Daily and weekly quests pay gold',
        '- An event every week with its own rules, against bots and online',
        '- Winter wardrobe: a Christmas set, a Snowman set and a present ball, on sale only in winter',
        '- The shop is back: with the wardrobe categories and a front page for new and seasonal items',
        '- Menus work with a gamepad',
        '- Gold has a metallic shine, and the start screen explains the game and lets you pick a language',
        '',
        '## Improved',
        '',
        '- Longer matches pay more, and leaving a running online match counts as a loss',
        '- The wardrobe fits the screen better, and beards and the monocle sit right',
        '- Settings keep their place when you toggle a switch',
        '',
        '## Fixed',
        '',
        '- The Credits screen has the right background',
        '- Security, performance and server optimisations.',
      ].join('\n'),
    },
  },
  {
    id: 'v0-16-0',
    date: '2026-11-19',
    de: {
      headline: 'Version 0.16.0: Sechs neue Sprachen, neuer Look und gezeichnete Icons',
      extract: 'Das Spiel spricht sechs weitere Sprachen, Hauptmenü und Menüs haben einen neuen Look, und gezeichnete Icons ersetzen die Emojis.',
      body: [
        '## Neu',
        '',
        '- Sechs neue Sprachen: Spanisch, Italienisch, Französisch, Polnisch, Türkisch und Dänisch. Die Sprache wählst du in den Einstellungen. Die Texte werden noch besser',
        '- Neuer Look: das Hauptmenü im Lobby-Layout, Menüs öffnen sich als Strandbrett-Panels',
        '- Gezeichnete Icons für Spielmodi, Regeln, Shop, Umkleide, Auszeichnungen und Popups',
        '- Wochen-Quests sind größere Ziele für die ganze Woche und bringen mehr Gold. Deine laufenden Wochen-Quests starten mit dieser Version neu',
        '- Schnellstart-Buttons im Hauptmenü für deinen letzten Modus, deinen Lieblingsmodus und das Wochen-Event',
        '- Strandleben: Krabben in neuen Farben, Muscheln im Sand, eine Venusmuschel und ein Einsiedlerkrebs zum Antippen',
        '- Einstellungen sind in Tabs sortiert',
        '',
        '## Verbessert',
        '',
        '- Spielbildschirm, Überschriften und Bedienelemente passen besser auf Handys',
        '- Popups sind kompakt und stapeln sich',
        '- Shop-Preise sind abwechslungsreicher',
        '- Panels schließen sich mit einem Tipp daneben',
        '',
        '## Behoben',
        '',
        '- Replays zeigen die Länderflaggen der Spieler',
        '- Sicherheit, Performance und Server-Optimierungen.',
      ].join('\n'),
    },
    en: {
      headline: 'Version 0.16.0: Six new languages, a new look and drawn icons',
      extract: 'The game speaks six more languages, the main menu and menus have a new look, and drawn icons replace the emoji.',
      body: [
        '## New',
        '',
        '- Six new languages: Spanish, Italian, French, Polish, Turkish and Danish. Pick yours in the settings. The wording may still improve',
        '- New look: a lobby layout for the main menu, and menus that open as beach-board panels',
        '- Drawn icons for game modes, rules, the shop, the wardrobe, awards and popups',
        '- Weekly quests are bigger goals for the whole week and pay more gold. Your current weekly quests start fresh with this version',
        '- Quick play buttons in the main menu for your last mode, your favourite mode and the weekly event',
        '- Beach life: crabs in new colours, shells on the sand, a clam and a hermit crab to tap',
        '- Settings are sorted into tabs',
        '',
        '## Improved',
        '',
        '- The play screen, headlines and controls fit phones better',
        '- Popups are compact and stack',
        '- Shop prices are more varied',
        '- Panels close with a tap outside them',
        '',
        '## Fixed',
        '',
        '- Replays show the players\' country flags',
        '- Security, performance and server optimisations.',
      ].join('\n'),
    },
  },
  {
    id: 'gold-moves-to-server',
    date: '2026-11-19',
    de: {
      headline: 'Gold und Belohnungen ziehen um',
      extract: 'Gold und Belohnungen ziehen bald auf den Server um. Melde dich an und synchronisiere dein Profil.',
      body: [
        'Gold und Belohnungen ziehen bald auf den Server um. Damit bleibt dein Fortschritt sicher und fair. Bis dahin ändert sich nichts. Melde dich an und synchronisiere dein Profil, damit nichts verloren geht.',
        '',
        'Wer als Gast spielt: Gold und Gegenstände aus dem Gastspiel werden nach der Umstellung nicht mehr in ein neues Konto übernommen, melde dich also vorher an. Den genauen Termin geben wir rechtzeitig bekannt.',
      ].join('\n'),
    },
    en: {
      headline: 'Gold and rewards are moving',
      extract: 'Gold and rewards will soon move to the server. Sign in and sync your profile.',
      body: [
        'Gold and rewards will soon move to the server. That keeps your progress safe and fair. Nothing changes until then. Sign in and sync your profile so that nothing gets lost.',
        '',
        'If you play as a guest: gold and items from guest play will not be carried over to a new account after the change, so sign in before it. We will announce the exact date in good time.',
      ].join('\n'),
    },
  },
  {
    id: 'v0-17-0',
    date: '2026-11-21',
    de: {
      headline: 'Version 0.17.0: Über hundert neue Kosmetik-Teile und gemusterte Skins',
      extract: 'Über hundert neue Kosmetik-Teile, 18 gemusterte Skins, ein Saison-Tab im Shop und ein ruhigerer Purist-Modus.',
      body: [
        '## Neu',
        '',
        '- 107 neue Kosmetik-Teile: Hüte, Frisuren, Outfits, Gesichter und acht neue Bälle, vom Ritterhelm bis zum Kürbisball',
        '- Saison-Teile gibt es im neuen Saison-Tab des Shops, solange sie kaufbar sind',
        '- 18 gemusterte Skins, von Zebra und Tiger bis Sonnenuntergang, je 200 Gold. Bots tragen sie auch',
        '- Ein Anziehen-Button in der Umkleide',
        '- Der Purist-Modus schaltet die Strand-Gimmicks ab und blendet Gold aus',
        '- Hinter dem Willkommens-Panel spielen zwei Bots am Strand',
        '- Quests zeigen einen laufenden Countdown bis zum Reset',
        '',
        '## Verbessert',
        '',
        '- Gold sieht überall gleich aus, und ein Tipp darauf im Hauptmenü öffnet den Shop',
        '- Panels haben einen zentrierten Schließen-Button, mehr Platz und klarere Tooltips',
        '- Das Profil ist aufgeräumt, und Erfolge lassen sich filtern',
        '- Die Credits stehen jetzt in den Einstellungen unter Über',
        '- Hüte und Haare folgen der Kopfform',
        '',
        '## Behoben',
        '',
        '- Pausierte Online-Matches zählen in deiner Statistik',
        '- Sicherheit, Performance und Server-Optimierungen.',
      ].join('\n'),
    },
    en: {
      headline: 'Version 0.17.0: Over a hundred new cosmetics and patterned skins',
      extract: 'More than a hundred new cosmetics, 18 patterned skins, a Seasonal shop tab and a calmer Purist mode.',
      body: [
        '## New',
        '',
        '- 107 new cosmetics: hats, hair, outfits, faces and eight new balls, from a knight helmet to a pumpkin ball',
        '- Seasonal pieces sit in a new Seasonal shop tab while you can buy them',
        '- 18 patterned skins, from zebra and tiger to sunset, 200 gold each. Bots wear them too',
        '- An Equip button in the wardrobe',
        '- Purist mode turns the beach gimmicks off and hides gold',
        '- Two bots play on the beach behind the welcome panel',
        '- Quests show a live countdown to their reset',
        '',
        '## Improved',
        '',
        '- Gold looks the same everywhere, and tapping it in the main menu opens the shop',
        '- Panels have a centred close button, more room and clearer tooltips',
        '- The profile is tidier, and achievements can be filtered',
        '- Credits moved to Settings, under About',
        '- Hats and hair follow the shape of the head',
        '',
        '## Fixed',
        '',
        '- Paused online matches count in your stats',
        '- Security, performance and server optimisations.',
      ].join('\n'),
    },
  },
  /* news:draft-insert */
];

export const UNREAD_WINDOW_DAYS = 7;
const DAY_MS = 86_400_000;

/** Newest first; entries of the same day keep "later listed = newer". Pure copy. */
export function newestFirst(entries: readonly NewsEntry[]): NewsEntry[] {
  return entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) => (a.entry.date === b.entry.date ? b.index - a.index : a.entry.date < b.entry.date ? 1 : -1))
    .map(x => x.entry);
}

/** Posted within the last 7 whole days (UTC days) of `now` (epoch ms, injected: this module has no clock). */
const isRecent = (entry: NewsEntry, now: number): boolean => now - Date.parse(`${entry.date}T00:00:00Z`) < UNREAD_WINDOW_DAYS * DAY_MS;

/** Unopened entries since the previous visit's UTC day; without a previous visit, use the guest's 7-day window. */
export function unreadCount(entries: readonly NewsEntry[], read: readonly string[], now: number, previousVisit?: string): number {
  const seen = new Set(read);
  const since = previousVisit === undefined ? null : Math.floor(Date.parse(previousVisit) / DAY_MS) * DAY_MS;
  return entries.filter(e => !seen.has(e.id) && (since === null ? isRecent(e, now) : Date.parse(`${e.date}T00:00:00Z`) >= since)).length;
}

/** Date order: `prev` is the next older entry, `next` the next newer one; `null` at the ends or for an unknown id. */
export function neighbours(entries: readonly NewsEntry[], id: string): { prev: NewsEntry | null; next: NewsEntry | null } {
  const order = newestFirst(entries), i = order.findIndex(e => e.id === id);
  return i < 0 ? { prev: null, next: null } : { prev: order[i + 1] ?? null, next: order[i - 1] ?? null };
}

/** `/news/<id>` (the URL fragment `#/news/<id>`) → id, or `null` for every other shape. */
export function newsIdFromPath(path: string): string | null {
  const m = /^\/news\/([a-z0-9-]+)$/.exec(path);
  return m ? m[1] : null;
}
