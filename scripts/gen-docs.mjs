// Generates docs/mechanics/*.md from the config, data, profile and sim modules.
// `pnpm gen:docs` writes; `pnpm gen:docs --check` regenerates in memory and fails on any difference.
// Modules are loaded through Vite's SSR loader (a devDependency), so the TS sources run unbuilt.
import { createServer } from 'vite';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { itemImageFilename, itemImageMarkdownPath } from './item-image-paths.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'docs/mechanics');
const check = process.argv.includes('--check');

const server = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, entries: [] } });
let files;
let items;
try {
  const load = (p) => server.ssrLoadModule(`/src/${p}`);
  const { LANGS, loadLang, t } = await load('i18n/index.ts');   // the texts come from t(): load the tables first
  await Promise.all(LANGS.map(loadLang));
  const [C, D, R, E, A, I, X, B, LR, Y] = await Promise.all(['config/constants.ts', 'config/difficulty.ts', 'config/rules.ts', 'data/economy.ts', 'data/achievements.ts', 'data/items.ts', 'profile/economy.ts', 'data/balls.ts', 'data/level-rewards.ts', 'data/rarity.ts'].map(load));
  const K = await load('data/colors.ts');
  const CS = await load('data/cosmetic-sets.ts');
  const W = await server.ssrLoadModule('/packages/shared/src/weekly-event.ts');
  files = build({ C, D, R, E, A, I, X, B, LR, Y, K, CS, W, t });
  items = [...I.ITEMS, ...I.COLOR_ITEMS.filter(c => K.texturedColor(c.color)), ...B.BALL_ITEMS];
} finally {
  await server.close();
}

const stale = [];
if (check) {
  const missingImages = items.filter(item => !existsSync(resolve(root, 'docs/item-images', itemImageFilename(item.id))));
  for (const item of missingImages) console.error(`Item-Bild fehlt: ${item.id} (docs/item-images/${itemImageFilename(item.id)})`);
  const have = existsSync(outDir) ? readdirSync(outDir).filter((n) => n.endsWith('.md')) : [];
  for (const name of new Set([...Object.keys(files), ...have])) {
    const gen = files[name] ?? null;
    const cur = existsSync(join(outDir, name)) ? readFileSync(join(outDir, name), 'utf8') : null;
    if (gen === cur) continue;
    const g = (gen ?? '').split('\n'), c = (cur ?? '').split('\n');
    const i = g.findIndex((l, k) => l !== c[k]);
    const at = i === -1 ? Math.min(g.length, c.length) : i;
    stale.push(`${name} (line ${at + 1})\n  docs:      ${c[at] ?? '<missing>'}\n  generated: ${g[at] ?? '<missing>'}`);
  }
  if (stale.length) {
    console.error(`docs/mechanics out of date:\n${stale.join('\n')}\nRun \`pnpm gen:docs\` and commit the result.`);
  }
  if (stale.length || missingImages.length) process.exit(1);
  console.log(`docs/mechanics up to date (${Object.keys(files).length} files)`);
} else {
  mkdirSync(outDir, { recursive: true });
  for (const n of readdirSync(outDir)) if (n.endsWith('.md') && !(n in files)) rmSync(join(outDir, n));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(outDir, name), text);
  console.log(`wrote ${Object.keys(files).length} files to docs/mechanics`);
}

// ---------------------------------------------------------------------------

/** Pattern skins (#1273): empty until the first one exists. */
function patternSection(I, K) {
  const skins = I.COLOR_ITEMS.filter(c => K.PALETTES[c.color].pattern);
  if (!skins.length) return [];
  return [
    'Musterhäute zeichnen ein Muster auf den Körper; es verformt sich mit dem Körper und lässt das Gesicht frei. Farbeffekte aus zeigt die schlichte Grundfarbe. Saisonale Muster sind nur in ihrer Saison zu kaufen; Besitz und Ausrüstung bleiben erhalten.',
    table(['ID', 'Muster', 'Preis', 'Saison', 'Bild'], skins.map(it => [it.id, K.PALETTES[it.color].pattern, it.price, it.season ?? '–', `![${it.id}](${itemImageMarkdownPath(it.id)})`])),
  ];
}

function table(head, rows) {
  const line = (r) => `| ${r.join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map((r) => line(r.map(String)))].join('\n');
}
function num(n) { return String(n); }
function yesNo(b) { return b ? 'ja' : 'nein'; }
function page(title, intro, ...parts) {
  return `<!-- Generiert von scripts/gen-docs.mjs (pnpm gen:docs). Nicht von Hand ändern. -->\n\n# ${title}\n\n${intro}\n\n${parts.join('\n\n')}\n`;
}

function build({ C, D, R, E, A, I, X, B, LR, Y, K, CS, W, t }) {
  const out = {};

  // --- Wirtschaft
  const bot = E.BOT_FACTOR;
  const lv = D.DIFF.map((d, i) => [d.name, bot[i]]);
  const boWin = 15 * E.GOLD_PER_POINT + E.SET_EXTRA + E.GAME_EXTRA;
  const rarityName = (it) => it.rarity ? t(`rarity.${it.rarity}`) : '–';
  out['economy.md'] = page(
    'Wirtschaft',
    'XP und Gold pro Spiel. Alle Beträge gelten vor dem Bot-Faktor; im Bot-Modus werden Gold und XP mit dem Faktor der Stufe multipliziert und gerundet. Bot-gegen-Bot zahlt nichts.',
    '## XP',
    table(['Quelle', 'XP'], [
      ['je Punkt', E.XP_PER_POINT],
      ['je Schmetterball', E.XP_PER_SMASH],
      ['je Spiel (Teilnahme)', E.XP_PER_GAME],
      ['Siegbonus', E.XP_WIN_BONUS],
    ]),
    'Formel: `XP = Punkte · XP je Punkt + Schmetterbälle · XP je Schmetterball + XP je Spiel (+ Siegbonus bei Sieg)`, danach mal Bot-Faktor, gerundet.',
    `Kurze Matches: Spielt ein Eigenes Match auf weniger als ${E.FULL_MATCH_POINTS} Punkte je Satz (Standard-Turbo mit 10 Punkten zählt als volles Match), zahlt es den Spiel- und Siegbonus anteilig: Punktziel / ${E.FULL_MATCH_POINTS}, bei 5 Punkten also ein Drittel (${Math.round(E.XP_PER_GAME / 3)} statt ${E.XP_PER_GAME} XP je Spiel, ${Math.round(E.XP_WIN_BONUS / 3)} statt ${E.XP_WIN_BONUS} Siegbonus). Punkt- und Schmetterball-XP bleiben unverändert. Das Gold hängt schon von den Punkten ab und bleibt, wie es ist. Ein kurzes Match verändert die Siegesserie nicht: weder Sieg noch Niederlage.`,
    'Lokal zu zweit: Eine Seite, die im ganzen Match keine Eingabe gesendet hat, erhält weder XP noch Gold. Die andere Seite zahlt normal. Die Siegesserie gilt dort ohnehin nicht.',
    '## Weekend Bonus',
    `Matches, die von Samstag 00:00 UTC bis Montag 00:00 UTC beginnen, zahlen das ${W.WEEKEND_BONUS_FACTOR}-Fache an Match-XP und Match-Gold, einschließlich Siegesserie. Der Faktor wird nach Bot-Faktor und Serie angewendet. Bei Kontomatches entscheidet die Ausstellungszeit des Server-Tickets, ohne Ticket die Gerätezeit in UTC beim Start. Der Faktor bleibt bis zum Ende des Matches erhalten. Quest-, Erfolgs-, Level-, Einladungs- und Turnierpodiumsgold bleiben einfach. Hauptmenü und Spielen-Seite zeigen den aktiven Bonus als kleinen, schrägen Aufkleber „Weekend ×${W.WEEKEND_BONUS_FACTOR}“; ein Tipp darauf öffnet ein Popup mit dem, was sich verdoppelt, den Tagen (Samstag und Sonntag, UTC) und dem laufenden Countdown (#1968). Die Ergebnisanzeige nennt den Mehrbetrag als „Weekend Bonus“. Purist verbirgt diese Anzeigen; die Buchung läuft weiter.`,
    '## Gold',
    table(['Quelle', 'Gold'], [
      ['je eigenem Punkt (pro Satz maximal 15, Turbo 10)', E.GOLD_PER_POINT],
      ['je gewonnenem Satz (beide Seiten)', E.SET_EXTRA],
      ['Matchsieg', E.GAME_EXTRA],
      ['Turniersieg (Platz 1)', E.GOLD_TOURNAMENT_WIN],
    ]),
    `Gold = eigene Punkte (je Satz bis zum Standardziel: 15, Turbo 10) × ${E.GOLD_PER_POINT} + ${E.SET_EXTRA} je gewonnenem Satz + ${E.GAME_EXTRA} bei Matchsieg, danach mal Bot-Faktor und gerundet. Auch die verlierende Seite erhält Punkte- und Satzgold. Ein regulärer Best-of-3-Sieg mit 15:0-Sätzen zahlt ${30 * E.GOLD_PER_POINT + 2 * E.SET_EXTRA + E.GAME_EXTRA} Gold, ein Best-of-5-Sieg mit 15:0-Sätzen ${45 * E.GOLD_PER_POINT + 3 * E.SET_EXTRA + E.GAME_EXTRA} Gold (jeweils vor dem Faktor). Die Ergebnisanzeige zeigt die Teile vor Faktor und Siegesserie sowie die gutgeschriebene Summe auch online.`,
    'Die Siegesserie multipliziert bei einem berechtigten Bot- oder Online-Sieg das gesamte Gold nach dem Bot-Faktor, einschließlich Punkte-, Satz- und Matchanteil. Niederlagen erhalten keinen Serienaufschlag und setzen die Siegesserie zurück. Berechtigt sind nur volle Matches mit mindestens 15 Punkten je Satz (Turbo mit 10 zählt als voll). Turnierspiele nutzen Faktor 1; Platz 1 erhält zusätzlich den festen Turniersieg-Betrag. Aufgeben vergibt weiterhin keine Belohnung. Bereits gespeichertes Gold bleibt erhalten.',
    '## Bot-Faktoren',
    table(['Stufe', 'Faktor auf Gold und XP'], lv),
    '## Shop-Preise',
    `Ein Standard-Sieg gegen den mittleren Bot (15 Punkte, 1 Satz, Matchsieg) zahlt ${boWin} Gold vor Siegesserie. Die vier Seltenheiten haben Preisbänder in Schritten von 10 Gold. Jedes Teil, jede Farbvariante, Körperfarbe und jeder Ball hat einen eigenen Preis innerhalb seiner Stufe. Farbvarianten desselben Teils können verschiedene Stufen haben.`,
    table(['Stufe', 'Preisband', 'Standard-Siege'], [
      ...Object.entries(Y.RARITIES).map(([id, { min, max }]) => [t(`rarity.${id}`), `${min}–${max}`, `${(min / boWin).toFixed(1)}–${(max / boWin).toFixed(1)}`]),
      ['Körperfarbe Gold (ohne Stufe)', I.cosmeticById('color:Gold').price, (I.cosmeticById('color:Gold').price / boWin).toFixed(1)],
    ]),
    'Augen, Mund und Augenlinie liegen niedrig im Preisband, Haare und Halsteile in der Mitte, Kopf- und Körperteile höher. Körperfarben und Bälle haben einen eigenen Grundschritt. Höhere Farbstufen erhöhen den Preis; eine Premiumfarbe kann durch ihre Katalog-Stufe in ein höheres Band fallen. Lila kostet fest 700 Gold, die übrigen violetten Körperfarben liegen im Perlen-Band darunter.',
    table(['Farbstufe (1 = teuerste)', 'Alle Farbnamen und Varianten'], [1, 2, 3, 4, 5].map(tier => [tier, Object.entries(Y.COLOR_TIER).filter(([, value]) => value === tier).map(([name]) => name).join(', ')])),
    '`base` bezeichnet Teile ohne benannte Farbvariante und Bälle. `gold` ist eine unverkaufte Level-Farbe; freie Farben und Level-Belohnungen werden durch die Leiter nicht verkäuflich.',
    'Die metallische Körperfarbe Gold ist die Ausnahme von den vier Stufen; sie kostet mehr als jede andere Körperfarbe. Im Puristen-Modus bleiben die Grundfarben erhalten, Farbglanz und Metallreflexe werden ausgeblendet.',
    'Bereits gekaufte Items bleiben besessen; Preisänderungen erstatten oder buchen nichts zurück. Einzelpreise stehen im Katalog unter Items.',
    'Saisonale Items werden nur während ihrer Saison im Shop angeboten und verkauft. Der Hinweis (z. B. „Nur im Winter“) steht am Angebot; Winter läuft von Dezember bis Februar, jede andere Saison mindestens 14 Tage (Fenster in [Saisonale Strandgäste](../cosmetics.md#saisonale-strandgäste)). Überlappen Saisons, sind die Angebote aller aktiven Saisons im Tab „Saisonal“, jedes mit seinem eigenen Ende. Besitz und Ausrüstung bleiben ganzjährig erhalten. Saisonale Meilenstein-Items werden außerhalb ihrer Saison zurückgehalten und beim nächsten Spiel in der Saison nachgereicht; Level-Gold wird sofort ausgezahlt. Die Zufallsauswahl der Umkleide zieht nur besessene Bälle und Farben. Für Erwerb und Belohnungen zählt der lokale Kalender, unabhängig von Online-Kulisse oder Debug-Saison.',
    '## Sets',
    `Teile, die zusammengehören, gibt es im Shop-Tab „Sets“ auch als Set: ${CS.COSMETIC_SETS.map(set => `${t(`screens.cosmeticSet.${set.id}`)} (${set.items.length} Teile)`).join(', ')}. Das Set kostet die Summe der noch fehlenden Teile minus ${CS.SET_DISCOUNT_PERCENT} %, auf ganzes Gold abgerundet; bereits besessene Teile senken den Preis. Der Kauf zieht den Set-Preis einmal ab und fügt alle fehlenden Teile hinzu, bei zu wenig Gold ändert er nichts. Einzelteile bleiben zum normalen Preis kaufbar. Ein Set wird nur angeboten, solange jedes Teil verkauft wird, ein saisonales Set also nur in seiner Saison (Mumie und Vampir zu Halloween). Komplette Sets zählen für den Erfolg „${t('ach.sets.name')}“.`,
  );

  // --- Level-Kurve
  const rows = [];
  for (let l = 1; l <= 20; l++) rows.push([l, X.thresholdFor(l), l === 1 ? '–' : X.thresholdFor(l) - X.thresholdFor(l - 1)]);
  out['levels.md'] = page(
    'Level-Kurve',
    `Level L beginnt bei \`${E.LEVEL_STEP} · (L − 1)²\` XP. Das Level wird aus den XP abgeleitet und nie gespeichert.`,
    table(['Level', 'Schwelle (XP)', 'XP seit vorigem Level'], rows),
    '## Level-Belohnungen',
    `Jedes erreichte Level zahlt \`${LR.LEVEL_GOLD} · Level\` Gold, einmalig. Der Zähler \`rewardLevel\` im Profil merkt das höchste bezahlte Level; ein Profil, das schon über Level 1 liegt, bekommt die bisher nicht bezahlten Level beim nächsten beendeten Spiel. Meilensteinlevel über 20 (30, 40, …) zahlen doppelt, bis es dafür Kosmetik gibt.`,
    table(['Level', 'Gold', 'Kosmetik'], [2, 3, 5, 10, 15, 20, 21, 30, 40].map((l) => [l, X.levelRewards(l - 1, l).gold, LR.MILESTONE_ITEMS[l] ? `${LR.MILESTONE_ITEMS[l]} ![${LR.MILESTONE_ITEMS[l]}](${itemImageMarkdownPath(LR.MILESTONE_ITEMS[l])})` : '–'])),
    'Diese Kosmetik gibt es nur über das Level; der Shop verkauft sie nie.',
  );

  // --- Erfolge
  const fmtVal = (a, v) => (a.fmt ? a.fmt(v) : num(v));
  const achRows = A.ACH.flatMap((a) => a.tiers.map(([th, title], i) => [i === 0 ? a.name : '', i === 0 ? yesNo(!!a.hidden) : '', i + 1, fmtVal(a, th), title]));
  out['achievements.md'] = page(
    'Erfolge',
    `${A.ACH.length} Erfolge mit Stufen. Jede Stufe hat eine Schwelle und einen Titel. Versteckte Erfolge erscheinen erst nach dem Freischalten.`,
    'Der Umkleide-Erfolg zählt nur dauerhaft verfügbare Kosmetik ohne Starter-Items. Saisonale oder Event-Items zählen weder zum Besitzfortschritt noch zur höchsten Schwelle; alle Stufen sind ohne saisonale Käufe erreichbar.',
    table(['Erfolg', 'Versteckt', 'Stufe', 'Schwelle', 'Titel'], achRows),
  );

  // --- Items
  const byPart = new Map();
  for (const it of I.ITEMS.filter((i) => i.level === undefined)) byPart.set(it.part, [...(byPart.get(it.part) ?? []), it]);
  const itemRows = [...byPart.values()].map((its) => {
    const base = its.find((i) => !i.tint);
    const variants = its.filter((i) => i.tint);
    const image = (it) => `![${it.id}](${itemImageMarkdownPath(it.id)})`;
    return [its[0].part, its[0].slot, base ? base.price : '–', base ? rarityName(base) : '–', base ? image(base) : '–', variants.length ? variants.map((v) => `${v.id.split(':')[1]} (${rarityName(v)}, ${v.price}) ${image(v)}`).join(', ') : '–', variants.length ? [...new Set(variants.map((v) => v.price))].join(', ') : '–'];
  });
  out['items.md'] = page(
    'Items',
    `Katalog des Shops. Kategorie ist der Slot am Blob; Varianten sind Farbvarianten desselben Teils. Preis 0 heißt: immer besessen, nie im Shop (${I.FREE_ITEMS.join(', ')}).`,
    'Die Bilder zeigen jedes Item einzeln auf einer orangen Figur in Ruhe, mit Blick nach rechts. Neu erzeugen: `pnpm asset:item` für den ganzen Katalog oder `pnpm asset:item <teil-id>` für ein Teil samt Varianten. Danach `pnpm gen:docs`; `pnpm gen:docs --check` prüft auch, ob alle Bilddateien vorhanden sind.',
    table(['Teil', 'Kategorie', 'Preis', 'Stufe', 'Bild', 'Varianten', 'Preis je Variante'], itemRows),
    '## Level-Belohnungen',
    'Nicht im Shop: Diese Teile gibt es nur beim Erreichen des Levels (siehe levels.md).',
    table(['ID', 'Level', 'Bild'], I.ITEMS.filter((i) => i.level !== undefined).map((it) => [it.id, it.level, `![${it.id}](${itemImageMarkdownPath(it.id)})`])),
    '## Körperfarben',
    'Schneemann hat eine eigene körnige Schneeoberfläche; Farbeffekte aus zeigt die schlichte Grundfarbe. Kauf nur im Winter, Besitz und Ausrüstung bleiben erhalten.',
    table(['ID', 'Preis', 'Saison', 'Bild'], [I.cosmeticById('color:Schneemann')].map(it => [it.id, it.price, it.season, `![${it.id}](${itemImageMarkdownPath(it.id)})`])),
    ...patternSection(I, K),
    '## Bälle',
    'Bälle sind separate Ausrüstung pro Profil. Renderer-Indizes bleiben für historische Spielstände und Replays erhalten. Käufe verwenden dieselben Gold- und Besitzregeln wie die Figuren-Items.',
    'Die Ballbilder verwenden den Spielrenderer. Einzelbild erzeugen: `pnpm asset:item ball:present` (oder eine andere Ball-ID). Saisonale Bälle werden nur in ihrer Saison verkauft; Besitz und Ausrüstung bleiben ganzjährig erhalten.',
    table(['ID', 'Preis', 'Stufe', 'Saison', 'Bild'], B.BALL_ITEMS.map(ball => [ball.id, ball.price, rarityName(ball), ball.season ?? '–', `![${ball.id}](${itemImageMarkdownPath(ball.id)})`])),
  );

  // --- Bewegung
  out['movement.md'] = page(
    'Bewegung',
    `Einheiten: Pixel und Simulationsschritte (${C.TICK_HZ} pro Sekunde, bei Turbo und im Eigenen Modus mal Tempo-Faktor). Spielfeld ${C.W} × ${C.H}, Boden bei y = ${C.GROUND}.`,
    '## Spieler',
    'Während des Start-Countdowns bleiben beide Wobbles an ihren Startpositionen. Gehaltene Eingaben wirken ab dem ersten Aufschlagschritt; ein inzwischen losgelassener Sprung wird nicht nachgeholt. Nach dem Countdown wartet der Ball wie nach einem Punkt 45 Simulationsschritte auf den Aufschlag. Eine Berührung kann ihn wie bei späteren Aufschlägen früher starten.',
    table(['Wert', 'Zahl'], [
      ['Lauftempo (px/Schritt)', C.BLOB_SPEED],
      ['Sprungimpuls (vy)', C.BLOB_JUMP],
      ['Schwerkraft', C.BLOB_G0],
      ['Schwerkraft bei gehaltener Sprungtaste', C.BLOB_G_HOLD0],
      ['Radius unterer Kreis', C.BLOB_R_LOW],
      ['Radius oberer Kreis', C.BLOB_R_UP],
    ]),
    '## Ball',
    table(['Wert', 'Zahl'], [
      ['Radius', C.BALL_R0],
      ['Schwerkraft', C.BALL_G0],
      ['Schlagtempo (Grundwert nach Kontakt)', C.HIT_SPEED],
      ['Maximale Fallgeschwindigkeit', C.MAX_FALL],
      ['Maximale Berührungen je Seite (Standard)', C.DEFAULT_MAX_TOUCHES],
    ]),
    '## Netz',
    table(['Wert', 'Zahl'], [['Mitte x', C.NET_X], ['Breite', C.NET_W], ['Oberkante y', C.NET_TOP]]),
  );

  // --- Bot-Stufen
  out['bots.md'] = page(
    'Bot-Stufen',
    'Reaktion: der Bot plant alle so viele Simulationsschritte neu (kleiner ist schneller). Fehler: Zielpunkt-Rauschen von ± so vielen Pixeln. Tempo: Anteil des Spieler-Lauftempos.',
    table(['Stufe', 'Reaktion', 'Fehler', 'Sprungwahrscheinlichkeit', 'Tempo', 'Lauftempo (px/Schritt)', 'Faktor Gold/XP'],
      D.DIFF.map((d, i) => [d.name, d.react, d.err, d.jumpP, d.speed, +(C.BLOB_SPEED * d.speed).toFixed(4), E.BOT_FACTOR[i]])),
  );

  // --- Presets
  const base = (o) => ({ mode: '2p', custom: R.CUSTOM_DEFAULT, turbo: false, setsMode: 1, ...o });
  const preset = (label, r) => [label, R.speedFactor(r), R.effTarget(r), R.effSets(r), yesNo(R.effDeuce(r)), R.gravK(r), R.effBallR(r), R.effMaxTouches(r)];
  const cd = R.CUSTOM_DEFAULT, cc = R.CUSTOM_CHOICES;
  out['presets.md'] = page(
    'Regel-Presets',
    'Standardregeln, Turbo und Satzformate für Match, Turnier und Online-Raum. Der Eigene Modus bleibt separat wählbar.',
    '## Presets',
    table(['Preset', 'Tempo-Faktor', 'Zielpunkte', 'Sätze', 'Verlängerung', 'Schwerkraft-Faktor', 'Ball-Radius', 'Berührungen'], [
      preset('Standard', base({})),
      preset('Turbo', base({ turbo: true })),
      preset('Sätze (Best of 3)', base({ setsMode: 3 })),
      preset('Turbo + Best of 3', base({ turbo: true, setsMode: 3 })),
      preset('Sätze (Best of 5)', base({ setsMode: 5 })),
      preset('Turbo + Best of 5', base({ turbo: true, setsMode: 5 })),
      preset('Eigener Modus (Defaults)', base({ custom: { ...cd, on: true } })),
    ]),
    `Verlängerung: Ein Satz endet erst bei ${C.DEUCE_MARGIN} Punkten Abstand.`,
    'Best of 3 endet beim zweiten Satzsieg, Best of 5 beim dritten. Ein Satz bleibt die Voreinstellung, auch für Quick Match. Die reguläre Auswahl wird gerätweit gespeichert; der Eigene Modus behält seinen separaten Entwurf.',
    '## Satzpause',
    `Zwischen zwei Sätzen nennt die Ankündigung den Gewinner und die Nummer des abgeschlossenen Satzes. Nach ${R.SET_BREAK_ENTRANCE_TICKS} Eintritts-Ticks bleibt sie ${R.SET_BREAK_READ_SECONDS} aktive Sekunden ruhig lesbar, auch bei Turbo und eigenem Tempo. Danach beginnt der nächste Satz automatisch. Eine Pause oder eine Online-Wartephase hält die verbleibende Satzpause an. Der letzte Satz führt weiterhin zum Match-Ergebnis.`,
    '## Eigener Modus: Standardwerte und wählbare Werte',
    table(['Option', 'Standard', 'Wählbar'], [
      ['Tempo-Faktor', cd.speed, cc.speed.join(', ')],
      ['Sätze', cd.sets, cc.sets.join(', ')],
      ['Zielpunkte', cd.points, cc.points.join(', ')],
      [`Verlängerung (${C.DEUCE_MARGIN} Punkte Abstand)`, yesNo(cd.deuce), cc.deuce.map(yesNo).join(', ')],
      ['Schwerkraft-Faktor', cd.gravity, cc.gravity.join(', ')],
      ['Ball-Größe (Faktor auf Radius)', cd.ball, cc.ball.join(', ')],
      [`Berührungen je Seite (${C.TOUCHES_UNLIMITED} = unbegrenzt)`, cd.touches, cc.touches.join(', ')],
      ['Netzhöhe (Faktor)', cd.net, cc.net.join(', ')],
      ['Sprungkraft Ball (Faktor auf das Tempo nach einem Kontakt; Wand und Netz geben nie Tempo dazu)', cd.bounce, cc.bounce.join(', ')],
      ['Wobble-Größe (Faktor)', cd.blob, cc.blob.join(', ')],
      ['Golden Point (ein Punkt entscheidet den Satz; Zielpunkte und Verlängerung entfallen)', yesNo(cd.golden), cc.golden.map(yesNo).join(', ')],
      ['Zeitlimit je Satz in Sekunden (0 = keines)', cd.time, cc.time.join(', ')],
      [`Aufholhilfe (Führende laufen je Punkt Vorsprung ${C.CATCHUP_STEP * 100} % langsamer, höchstens ${C.CATCHUP_MAX * 100} %)`, yesNo(cd.catchup), cc.catchup.map(yesNo).join(', ')],
      [`Rallye-Tempo (jede Berührung macht den Ball im Ballwechsel um ${C.RALLY_STEP * 100} % schneller, höchstens auf ${C.RALLY_MAX}-faches Tempo; zurück beim Aufschlag)`, yesNo(cd.speedup), cc.speedup.map(yesNo).join(', ')],
      ['Sprungkraft (Faktor auf die Absprunggeschwindigkeit beider Wobbles)', cd.jump, cc.jump.join(', ')],
    ]),
    'Das Zeitlimit zählt Simulationsschritte, nur solange der Ball im Spiel ist. Nach Ablauf wird der laufende Ballwechsel zu Ende gespielt; dann gewinnt die führende Seite den Satz, bei Gleichstand der nächste Punkt.',
    'Das Rallye-Tempo wirkt nur auf den Ball: Der Ball verlässt jeden Kontakt um 5 % schneller als beim vorigen Kontakt des Ballwechsels (Basis: der erste Kontakt), höchstens mit doppeltem Tempo, sodass er nie durch einen Wobble oder das Netz tunnelt. Der Zähler beginnt bei jedem Aufschlag neu; schnellere Treffer zählen nicht als Schmetterbälle. Die Sprungkraft skaliert die Absprunggeschwindigkeit beider Wobbles (0,75 = flacher Hopser, 1,25 = Mondsprung); ein Aufschlag und ein Block bleiben auch beim niedrigen Sprung möglich. Die Bots springen je nach Sprungkraft früher oder später.',
    'Matches mit Golden Point oder Zeitlimit zählen als kurze Custom-Matches: keine Änderung der Siegesserie, kein Turnierpreis, anteilige Match-XP. Golden Point zahlt kein Satz-Extra; unter Zeitlimit richten sich Match-XP und Satz-Extra nach den erreichten Punkten.',
  );
  return out;
}
