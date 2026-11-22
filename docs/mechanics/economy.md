<!-- Generiert von scripts/gen-docs.mjs (pnpm gen:docs). Nicht von Hand ändern. -->

# Wirtschaft

XP und Gold pro Spiel. Alle Beträge gelten vor dem Bot-Faktor; im Bot-Modus werden Gold und XP mit dem Faktor der Stufe multipliziert und gerundet. Bot-gegen-Bot zahlt nichts.

Online-Spiele im Eigenen Modus vergeben derzeit keine XP und kein Gold, auch im Rematch. Maßgeblich sind die vereinbarten Raumregeln für beide Spieler. Spielstatistiken, Erfolge sowie Punkt- und Satzwertung zählen weiterhin; Standard-Online-Spiele und Offline-Modi behalten ihre bisherigen Belohnungen.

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

Ein Standard-Sieg gegen den mittleren Bot (15 Punkte, 1 Satz, Matchsieg) zahlt 30 Gold vor Siegesserie. Die vier Seltenheiten haben je einen Preis, unabhängig davon, ob es ein Basisteil, eine Farbvariante, eine Körperfarbe oder ein Ball ist. Farbvarianten desselben Teils können verschiedene Stufen haben.

| Stufe | Preis | Standard-Siege |
| --- | --- | --- |
| Kiesel | 60 | 2.0 |
| Muschel | 110 | 3.7 |
| Seestern | 200 | 6.7 |
| Perle | 400 | 13.3 |
| Körperfarbe Gold (ohne Stufe) | 1000 | 33.3 |

Die metallische Körperfarbe Gold ist die Ausnahme von den vier Stufen; sie kostet mehr als jede andere Körperfarbe. Im Puristen-Modus bleiben die Grundfarben erhalten, Farbglanz und Metallreflexe werden ausgeblendet.

Bereits gekaufte Items bleiben besessen; Preisänderungen erstatten oder buchen nichts zurück. Einzelpreise stehen im Katalog unter Items.

Saisonale Items werden nur während ihrer Saison im Shop angeboten und verkauft. Der Hinweis (z. B. „Nur im Winter“) steht am Angebot; Winter läuft von Dezember bis Februar. Besitz und Ausrüstung bleiben ganzjährig erhalten. Saisonale Meilenstein-Items werden außerhalb ihrer Saison zurückgehalten und beim nächsten Spiel in der Saison nachgereicht; Level-Gold wird sofort ausgezahlt. Die Zufallsauswahl der Umkleide zieht nur besessene Bälle und Farben. Für Erwerb und Belohnungen zählt der lokale Kalender, unabhängig von Online-Kulisse oder Debug-Saison.

## Sets

Teile, die zusammengehören, gibt es im Shop-Tab „Sets“ auch als Set: Weihnachtsmann (Mütze, Bart, Anzug) und Weihnachtself (Mütze, Anzug). Das Set kostet die Summe der noch fehlenden Teile minus 20 %, auf ganzes Gold abgerundet; bereits besessene Teile senken den Preis. Der Kauf zieht den Set-Preis einmal ab und fügt alle fehlenden Teile hinzu, oder er ändert bei zu wenig Gold nichts. Einzelteile bleiben zum normalen Preis kaufbar. Ein Set wird nur angeboten, solange jedes Teil verkauft wird; Weihnachtsmann und Weihnachtself also nur im Winter. Komplette Sets zählen für den Erfolg „Komplette Kosmetik-Sets“.
