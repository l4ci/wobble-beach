<!-- Generiert von scripts/gen-docs.mjs (pnpm gen:docs). Nicht von Hand ändern. -->

# Regel-Presets

Standardregeln, Turbo, Sätze und der Eigene Modus (nur Lokal Coop).

## Presets

| Preset | Tempo-Faktor | Zielpunkte | Sätze | Verlängerung | Schwerkraft-Faktor | Ball-Radius | Berührungen |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Standard | 1 | 15 | 1 | ja | 1 | 28 | 3 |
| Turbo | 1.25 | 10 | 1 | ja | 1 | 28 | 3 |
| Sätze (Best of 3) | 1 | 15 | 3 | ja | 1 | 28 | 3 |
| Turbo + Best of 3 | 1.25 | 10 | 3 | ja | 1 | 28 | 3 |
| Eigener Modus (Defaults) | 1 | 15 | 1 | ja | 1 | 28 | 3 |

Verlängerung: Ein Satz endet erst bei 2 Punkten Abstand.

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
