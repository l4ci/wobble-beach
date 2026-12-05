<!-- Generiert von scripts/gen-docs.mjs (pnpm gen:docs). Nicht von Hand ändern. -->

# Wirtschaft

XP und Gold pro Spiel. Alle Beträge gelten vor dem Bot-Faktor; im Bot-Modus werden Gold und XP mit dem Faktor der Stufe multipliziert und gerundet. Bot-gegen-Bot zahlt nichts.

## XP

| Quelle | XP |
| --- | --- |
| je Punkt | 2 |
| je Schmetterball | 2 |
| je Spiel (Teilnahme) | 40 |
| Siegbonus | 40 |

Formel: `XP = Punkte · XP je Punkt + Schmetterbälle · XP je Schmetterball + XP je Spiel (+ Siegbonus bei Sieg)`, danach mal Bot-Faktor, gerundet.

Kurze Matches: Spielt ein Eigenes Match auf weniger als 15 Punkte je Satz (Standard-Turbo mit 10 Punkten zählt als volles Match), zahlt es den Spiel- und Siegbonus anteilig: Punktziel / 15, bei 5 Punkten also ein Drittel (13 statt 40 XP je Spiel, 13 statt 40 Siegbonus). Punkt- und Schmetterball-XP bleiben unverändert. Das Gold hängt schon von den Punkten ab und bleibt, wie es ist. Ein kurzes Match verändert die Siegesserie nicht: weder Sieg noch Niederlage.

Lokal zu zweit: Eine Seite, die im ganzen Match keine Eingabe gesendet hat, erhält weder XP noch Gold. Die andere Seite zahlt normal. Die Siegesserie gilt dort ohnehin nicht.

## Weekend Bonus

Matches, die von Samstag 00:00 UTC bis Montag 00:00 UTC beginnen, zahlen das 2-Fache an Match-XP und Match-Gold, einschließlich Siegesserie. Der Faktor wird nach Bot-Faktor und Serie angewendet. Bei Kontomatches entscheidet die Ausstellungszeit des Server-Tickets, ohne Ticket die Gerätezeit in UTC beim Start. Der Faktor bleibt bis zum Ende des Matches erhalten. Quest-, Erfolgs-, Level-, Einladungs- und Turnierpodiumsgold bleiben einfach. Hauptmenü und Spielen-Seite zeigen den aktiven Bonus als kleinen, schrägen Aufkleber „Weekend ×2“; ein Tipp darauf öffnet ein Popup mit dem, was sich verdoppelt, den Tagen (Samstag und Sonntag, UTC) und dem laufenden Countdown (#1968). Die Ergebnisanzeige nennt den Mehrbetrag als „Weekend Bonus“. Purist verbirgt diese Anzeigen; die Buchung läuft weiter.

## Gold

| Quelle | Gold |
| --- | --- |
| je eigenem Punkt (pro Satz maximal 15, Turbo 10) | 1 |
| je gewonnenem Satz (beide Seiten) | 5 |
| Matchsieg | 10 |
| Turniersieg (Platz 1) | 60 |

Gold = eigene Punkte (je Satz bis zum Standardziel: 15, Turbo 10) × 1 + 5 je gewonnenem Satz + 10 bei Matchsieg, danach mal Bot-Faktor und gerundet. Auch die verlierende Seite erhält Punkte- und Satzgold. Ein regulärer Best-of-3-Sieg mit 15:0-Sätzen zahlt 50 Gold, ein Best-of-5-Sieg mit 15:0-Sätzen 70 Gold (jeweils vor dem Faktor). Die Ergebnisanzeige zeigt die Teile vor Faktor und Siegesserie sowie die gutgeschriebene Summe auch online.

Die Siegesserie multipliziert bei einem berechtigten Bot- oder Online-Sieg das gesamte Gold nach dem Bot-Faktor, einschließlich Punkte-, Satz- und Matchanteil. Niederlagen erhalten keinen Serienaufschlag und setzen die Siegesserie zurück. Berechtigt sind nur volle Matches mit mindestens 15 Punkten je Satz (Turbo mit 10 zählt als voll). Turnierspiele nutzen Faktor 1; Platz 1 erhält zusätzlich den festen Turniersieg-Betrag. Aufgeben vergibt weiterhin keine Belohnung. Bereits gespeichertes Gold bleibt erhalten.

## Bot-Faktoren

| Stufe | Faktor auf Gold und XP |
| --- | --- |
| Leicht | 0.5 |
| Mittel | 1 |
| Schwer | 1.5 |

## Shop-Preise

Ein Standard-Sieg gegen den mittleren Bot (15 Punkte, 1 Satz, Matchsieg) zahlt 30 Gold vor Siegesserie. Die vier Seltenheiten haben Preisbänder in Schritten von 10 Gold. Jedes Teil, jede Farbvariante, Körperfarbe und jeder Ball hat einen eigenen Preis innerhalb seiner Stufe. Farbvarianten desselben Teils können verschiedene Stufen haben.

| Stufe | Preisband | Standard-Siege |
| --- | --- | --- |
| Kiesel | 20–80 | 0.7–2.7 |
| Muschel | 90–180 | 3.0–6.0 |
| Seestern | 200–380 | 6.7–12.7 |
| Perle | 400–700 | 13.3–23.3 |
| Körperfarbe Gold (ohne Stufe) | 1000 | 33.3 |

Augen, Mund und Augenlinie liegen niedrig im Preisband, Haare und Halsteile in der Mitte, Kopf- und Körperteile höher. Körperfarben und Bälle haben einen eigenen Grundschritt. Höhere Farbstufen erhöhen den Preis; eine Premiumfarbe kann durch ihre Katalog-Stufe in ein höheres Band fallen. Lila kostet fest 700 Gold, die übrigen violetten Körperfarben liegen im Perlen-Band darunter.

| Farbstufe (1 = teuerste) | Alle Farbnamen und Varianten |
| --- | --- |
| 1 | Gold, gold, roségold |
| 2 | Lila, Lavendel, Magenta, Beere, lila |
| 3 | Schwarz, Weiß, schwarz, weiß, silber |
| 4 | Bordeaux, Senf, Oliv, Limette, Dunkelgrün, Petrol, Navy, Pink, Schneemann, Sonnenuntergang, Tarnfarbe, Zebra, Leopard, Pastellregenbogen, Giraffe, Kuh, Tiger, Dalmatiner, Frosch, Konfetti, Herzen, Kleeblatt, Ostereier, Skelett, Zombie, Lebkuchen, Raureif |
| 5 | Rot, Koralle, Pfirsich, Orange, Braun, Sand, Gelb, Grün, Mint, Türkis, Hellblau, Blau, Rosa, Grau, base, blau, blond, braun, gelb, grau, grün, rosa, rot |

`base` bezeichnet Teile ohne benannte Farbvariante und Bälle. `gold` ist eine unverkaufte Level-Farbe; freie Farben und Level-Belohnungen werden durch die Leiter nicht verkäuflich.

Die metallische Körperfarbe Gold ist die Ausnahme von den vier Stufen; sie kostet mehr als jede andere Körperfarbe. Im Puristen-Modus bleiben die Grundfarben erhalten, Farbglanz und Metallreflexe werden ausgeblendet.

Bereits gekaufte Items bleiben besessen; Preisänderungen erstatten oder buchen nichts zurück. Einzelpreise stehen im Katalog unter Items.

Saisonale Items werden nur während ihrer Saison im Shop angeboten und verkauft. Der Hinweis (z. B. „Nur im Winter“) steht am Angebot; Winter läuft von Dezember bis Februar, jede andere Saison mindestens 14 Tage (Fenster in [Saisonale Strandgäste](../cosmetics.md#saisonale-strandgäste)). Überlappen Saisons, sind die Angebote aller aktiven Saisons im Tab „Saisonal“, jedes mit seinem eigenen Ende. Besitz und Ausrüstung bleiben ganzjährig erhalten. Saisonale Meilenstein-Items werden außerhalb ihrer Saison zurückgehalten und beim nächsten Spiel in der Saison nachgereicht; Level-Gold wird sofort ausgezahlt. Die Zufallsauswahl der Umkleide zieht nur besessene Bälle und Farben. Für Erwerb und Belohnungen zählt der lokale Kalender, unabhängig von Online-Kulisse oder Debug-Saison.

## Sets

Teile, die zusammengehören, gibt es im Shop-Tab „Sets“ auch als Set: Weihnachtsmann (3 Teile), Weihnachtself (2 Teile), Ritter (2 Teile), Robin Hood (2 Teile), Gentleman (3 Teile), Cowboy (2 Teile), Wikinger (2 Teile), Tiefseetaucher (2 Teile), Koch (2 Teile), Rettungsschwimmer (3 Teile), Ninja (2 Teile), Detektiv (3 Teile), Pharao (2 Teile), Feuerwehrmann (2 Teile), Doktor (3 Teile), Samurai (2 Teile), Mumie (2 Teile), Pilot (2 Teile), Römer (2 Teile), Biene (2 Teile), Pirat (3 Teile), Vampir (2 Teile), Schnorchler (3 Teile), Hawaii (4 Teile), Champion (3 Teile), Ballerina (2 Teile), Rockstar (3 Teile), Nerd (3 Teile), Rapper (3 Teile), Tourist (3 Teile), Surfer (3 Teile), Kobold (3 Teile), Osterhase (5 Teile), Halloween-Geist (3 Teile), Schneemann (5 Teile), Lebkuchen (5 Teile), Skifahrer (3 Teile), Pinguin (2 Teile), Hai (2 Teile), Möwe (2 Teile), Sandburg (4 Teile), Eisverkäufer (3 Teile), Frosch (3 Teile), Panda (2 Teile), Katze (2 Teile), Huhn (2 Teile), Krabbe (2 Teile), Krake (2 Teile), Giraffe (3 Teile), Löwe (2 Teile). Das Set kostet die Summe der noch fehlenden Teile minus 20 %, auf ganzes Gold abgerundet; bereits besessene Teile senken den Preis. Der Kauf zieht den Set-Preis einmal ab und fügt alle fehlenden Teile hinzu, bei zu wenig Gold ändert er nichts. Einzelteile bleiben zum normalen Preis kaufbar. Ein Set wird nur angeboten, solange jedes Teil verkauft wird, ein saisonales Set also nur in seiner Saison (Mumie und Vampir zu Halloween). Komplette Sets zählen für den Erfolg „Komplette Kosmetik-Sets“.
