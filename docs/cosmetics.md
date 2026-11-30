# Kosmetik und Stranddekoration

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

## Ball-Skins

Die Umkleide enthält die Kategorie **Bälle**. Der Wobble-Beach-Logo-Ball ist kostenlos und bei neuen Profilen ausgerüstet. Alle anderen vorhandenen Bälle haben einen eigenen Preis innerhalb ihres Seltenheitsbands, auch der weiße Ball. Es gibt keine Levelanforderung. Eine gesperrte Kachel öffnet die Kaufleiste; erst ein erfolgreicher Kauf erlaubt das Ausrüsten. Die markierte Kachel zeigt die gespeicherte Auswahl. Die Vorschau verändert weder Besitz noch Ausrüstung.

Im Hauptmenü liegt der ausgerüstete Ball auf dem Sand. In der Umkleide liegt er links neben der Figur; alle Kategorien zeigen dieselbe vollständige Szene. Auch noch nicht gekaufte Bälle lassen sich dort ansehen. „Nein“, ein Kategoriewechsel oder Zurück verwirft die Vorschau. Kaufen und Nein stehen am unteren Bildschirmrand, Zurück oben links.

Jedes Profil hat genau einen ausgerüsteten Ball. Die früheren Ballwähler im Profil und in der Matchvorbereitung sowie die Zufallsauswahl entfallen. Die Ballgröße in benutzerdefinierten Spielregeln bleibt eine separate Einstellung.

Beim Start eines Matches werden die Bälle beider Teilnehmer übernommen. Angezeigt wird der Ball des aufschlagenden Spielers; er wechselt mit dem Aufschlagrecht nach der Punktvergabe. Berührungen des Gegners ändern ihn nicht. Gäste und Bots ohne Profil verwenden den Logo-Ball. Online sehen beide Seiten dieselbe Zuordnung. Ball-Skins verändern weder Flugbahn noch Kollisionsgröße oder Spielregeln.

Beim Laden älterer Spielstände bleibt ein gültiger, ausdrücklich gewählter Ball erhalten und wird dem Inventar hinzugefügt. Der kostenlose Logo-Ball kommt immer dazu. Frühere Zufallsauswahl und ungültige Werte werden zum Logo-Ball, ohne weitere Bälle freizuschalten. Besitz und Ausrüstung werden mit dem Profil gespeichert; der Kaufpreis mit dessen Goldbestand.

## Shop

Der Shop-Knopf im Dock des Hauptmenüs öffnet den Shop. Er erscheint nur mit aktivem Profil und nicht im Puristen-Modus. Der Shop hat dieselben Kategorien wie die Umkleide, in derselben Reihenfolge und mit denselben Namen. Davor steht die Ansicht **Empfohlen**, mit der der Shop öffnet. Gekauft wird in Shop und Umkleide über dieselbe Aktion (`buyItem` → `buyStatus`/`buy`): Preis, Gold, Levelsperre und Saison gelten in beiden gleich. Ein gekauftes Teil ist sofort in der Umkleide anziehbar.

In jeder Ansicht steht je Teil eine Kachel. Hat das Teil Farbvarianten, zeigt die Kachel sie als Farbpunkte, wie die Umkleide (`variantSwatchHtml` in `src/ui/cosmetic-tiles.ts`). Ein Tipp auf einen Farbpunkt wählt die Farbe, die der Kaufknopf kauft. Besessene Farben bleiben gedimmt sichtbar und sind nicht wählbar. Sind alle angebotenen Farben eines Teils gekauft, fehlt das Teil im Shop; eine Farbe oder ein Ball ohne Varianten fehlt nach dem Kauf (`shopGroups` in `src/profile/shop.ts`).

**Empfohlen** zeigt bis zu zwei Abschnitte:

1. **Jetzt im Angebot**: alle saisonalen Items, deren Saison gerade läuft, mit ihrem Saisonhinweis. Außerhalb jeder Saison fehlt der Abschnitt.
2. **Neu in Version X**: die dauerhaften Items der neuesten Version, je Teil eine Kachel mit seinen Farbvarianten. „Neueste Version“ ist die höchste Version unter den dauerhaften Items, die der Shop gerade verkauft. Saisonale Items zählen hier nicht, sie stehen schon im ersten Abschnitt.

Die Version jedes Items steht in seinem Datensatz in `src/data/cosmetic-records.ts` (`release`); `src/data/releases.ts` leitet daraus die Versionsliste ab. Varianten erben die Version ihres Teils. Ein neues Item bekommt die nächste Version. `tests/unit/data/cosmetic-records.test.ts` schlägt fehl, wenn ein verkauftes Item keine bekannte Version hat; jede ID gibt es nur einmal.

## Bot-Identitäten

Bots tragen zufällige Namen und Outfits aus dem bestehenden Kosmetikkatalog. Setup und Spiel zeigen dieselbe Identität mit Roboterzeichen und übersetzter Schwierigkeit, etwa „🤖 Pixel Pirat (Schwer)“. Name und Outfit bleiben über Sätze, Pause und Sprachwechsel erhalten; ein neues Match oder der automatische Neustart bei Bots gegen Bots lost sie neu aus. Im Puristen-Modus erscheinen die Standardfiguren. Die Bot-Outfits verändern weder Besitz noch Spielstärke.

## Stranddekoration

Ein Klick oder Tipp auf das Kreuzfahrtschiff lässt es auseinanderbrechen und sinken. Die Drachenschnur reißt an der berührten Stelle, der Drachen fliegt davon. Sandburgen fallen bei direkter Berührung oder einer Landung in der Nähe zusammen. Diese Dekoration verändert weder Spielphysik noch Punkte oder Belohnungen.

## Saisonale Strandgäste

Rund um ausgewählte Feste ersetzt die Stranddekoration gelegentlich ein gewohntes Motiv. Es gilt das lokale Datum des Geräts; beim Start und zwischen Sätzen wird der Kalender aktualisiert. Die Zeitfenster schließen beide Randtage ein und dauern mindestens 14 Tage. Dieselben Fenster gelten im Shop für saisonale Items und Sets (Mumie und Vampir gehören zu Halloween). Überlappen Feste, sind alle aktiv; tauschen zwei dasselbe Motiv, gewinnt das später begonnene.

| Anlass | Zeitraum | Motiv |
| --- | --- | --- |
| Neujahr | 26. Dezember–8. Januar | Fernes Feuerwerk und eine Krabbe mit Partyhut |
| Valentinstag | 1.–14. Februar | Vogelpaar mit Herzspur |
| St. Patrick’s Day | 4.–17. März | Regenbogen, Kleeblätter und dekorativer Goldtopf |
| Ostern | 14 Tage bis Ostermontag, westlicher Osterkalender | Vorbeilaufender Hase |
| Mittsommer | 14.–27. Juni, nachts | Glühwürmchen |
| Halloween | 18.–31. Oktober | Kürbisse und Fledermäuse |
| Weihnachten | 13.–26. Dezember | Weihnachtsmann im Schlitten mit Rentieren |
| Winter | Dezember–Februar, auch am Schalttag | Schneemann |

Alle Motive folgen dem Schalter für Gimmicks. Im Puristen-Modus sind alle Gimmicks aus und ihr Schalter in den Einstellungen gesperrt; die gespeicherte Wahl kehrt mit dem Modus zurück. Sie verändern weder Spielregeln noch Belohnungen und erscheinen höchstens zu zweit; überlappende Feste erhöhen die Spawn-Häufigkeit nicht. Bei aktivierter Systemeinstellung für reduzierte Bewegung bleiben statt Feuerwerk und Glühwürmchen die bisherigen Motive Rakete und Fledermäuse erhalten. Kürbisse und Schneemänner reagieren nicht auf Berührungen oder Landungen. Der Winterzeitraum gilt weltweit. In Online-Matches gilt der Himmel des Hosts (siehe [Gemeinsame Szenerie](online.md#gemeinsame-szenerie)), sodass Zeitzonen dort keinen Unterschied machen.

## Kontaktbogen und Qualitätsprüfung

`pnpm asset:sheet <teil-id> --out docs/asset-sheets/<teil-id>.png` zeigt Verformungen, Gegenrichtung, Kopfformen und Farbvarianten im PR-Streifen. Darunter stehen Rahmen-, Spiegel-, Farb- und Gesichtsmesswerte. Rahmenverletzungen, Spiegelabweichung ab 3 %, Farbänderung bis 30 % und Ruhe-Gesichtsüberdeckung über 2 % enden nach dem PNG-Schreiben mit Exit 1. Extrem-Gesichtsüberdeckung und Körperkontakt sind Warnungen. Details und Ausnahmen stehen im [Cosmetic-Skill](../.claude/skills/new-cosmetic/SKILL.md).

## Preisbänder und Farbleiter

Verkaufte Items kosten in Schritten von 10 Gold: Kiesel 20–80, Muschel 90–180, Seestern 200–380, Perle 400–700. Körperfarbe Gold bleibt die Ausnahme mit 1000 Gold. Lila kostet 700; Lavendel, Magenta und Beere liegen ebenfalls im Perlen-Band darunter. Schwarz und Weiß folgen vor dunklen und kräftigen Farben sowie Mustern; Grund- und Pastellfarben liegen unten. Fünf freie Körperfarben und Level-Belohnungen bleiben unverkauft.

Die [vollständige Farbleiter](mechanics/economy.md#shop-preise) nennt jede Körperfarbe und jeden Variantennamen mit seiner Stufe. Shop, Umkleide und Kaufleiste zeigen den Preis der ausgewählten Variante. `pnpm prices:table` vergleicht alle verkauften IDs mit den Preisen von Katalogversion 2 und nennt beide Gesamtsummen. Der Server verwendet Katalogversion 3; alte Kaufanfragen werden abgelehnt und das Spiel fordert zum Neuladen auf. Besitz und bereits gebuchte Goldbeträge ändern sich nicht. Beim Rollout kommt die API vor dem Webclient.
