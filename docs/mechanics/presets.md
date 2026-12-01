<!-- Generiert von scripts/gen-docs.mjs (pnpm gen:docs). Nicht von Hand ändern. -->

# Regel-Presets

Standardregeln, Turbo und Satzformate für Match, Turnier und Online-Raum. Der Eigene Modus bleibt separat wählbar.

## Presets

| Preset | Tempo-Faktor | Zielpunkte | Sätze | Verlängerung | Schwerkraft-Faktor | Ball-Radius | Berührungen |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Standard | 1 | 15 | 1 | ja | 1 | 28 | 3 |
| Turbo | 1.25 | 10 | 1 | ja | 1 | 28 | 3 |
| Sätze (Best of 3) | 1 | 15 | 3 | ja | 1 | 28 | 3 |
| Turbo + Best of 3 | 1.25 | 10 | 3 | ja | 1 | 28 | 3 |
| Sätze (Best of 5) | 1 | 15 | 5 | ja | 1 | 28 | 3 |
| Turbo + Best of 5 | 1.25 | 10 | 5 | ja | 1 | 28 | 3 |
| Eigener Modus (Defaults) | 1 | 15 | 1 | ja | 1 | 28 | 3 |

Verlängerung: Ein Satz endet erst bei 2 Punkten Abstand.

Best of 3 endet beim zweiten Satzsieg, Best of 5 beim dritten. Ein Satz bleibt die Voreinstellung, auch für Quick Match. Die reguläre Auswahl wird gerätweit gespeichert; der Eigene Modus behält seinen separaten Entwurf.

## Satzpause

Zwischen zwei Sätzen nennt die Ankündigung den Gewinner und die Nummer des abgeschlossenen Satzes. Nach 30 Eintritts-Ticks bleibt sie 4 aktive Sekunden ruhig lesbar, auch bei Turbo und eigenem Tempo. Danach beginnt der nächste Satz automatisch. Eine Pause oder eine Online-Wartephase hält die verbleibende Satzpause an. Der letzte Satz führt weiterhin zum Match-Ergebnis.

## Eigener Modus: Standardwerte und wählbare Werte

| Option | Standard | Wählbar |
| --- | --- | --- |
| Tempo-Faktor | 1 | 0.75, 1, 1.25, 1.5 |
| Sätze | 1 | 1, 3, 5 |
| Zielpunkte | 15 | 5, 10, 15, 21, 25 |
| Verlängerung (2 Punkte Abstand) | ja | ja, nein |
| Schwerkraft-Faktor | 1 | 1, 0.55, 1.4 |
| Ball-Größe (Faktor auf Radius) | 1 | 1, 1.6, 0.7 |
| Berührungen je Seite (99 = unbegrenzt) | 3 | 1, 2, 3, 99 |
| Netzhöhe (Faktor) | 1 | 1, 0.7, 1.3 |
| Sprungkraft Ball (Faktor auf das Tempo nach einem Kontakt; Wand und Netz geben nie Tempo dazu) | 1 | 1, 0.8, 1.2 |
| Wobble-Größe (Faktor) | 1 | 1, 0.75, 1.35 |
| Golden Point (ein Punkt entscheidet den Satz; Zielpunkte und Verlängerung entfallen) | nein | nein, ja |
| Zeitlimit je Satz in Sekunden (0 = keines) | 0 | 0, 60, 90, 120 |
| Aufholhilfe (Führende laufen je Punkt Vorsprung 5 % langsamer, höchstens 25 %) | nein | nein, ja |

Das Zeitlimit zählt Simulationsschritte, nur solange der Ball im Spiel ist. Nach Ablauf wird der laufende Ballwechsel zu Ende gespielt; dann gewinnt die führende Seite den Satz, bei Gleichstand der nächste Punkt.

Matches mit Golden Point oder Zeitlimit zählen als kurze Custom-Matches: keine Änderung der Siegesserie, kein Turnierpreis, anteilige Match-XP. Golden Point zahlt kein Satz-Extra; unter Zeitlimit richten sich Match-XP und Satz-Extra nach den erreichten Punkten.
