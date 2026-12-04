<!-- Generiert von scripts/gen-docs.mjs (pnpm gen:docs). Nicht von Hand ändern. -->

# Bewegung

Einheiten: Pixel und Simulationsschritte (60 pro Sekunde, bei Turbo und im Eigenen Modus mal Tempo-Faktor). Spielfeld 800 × 600, Boden bei y = 500.

## Spieler

Während des Start-Countdowns bleiben beide Wobbles an ihren Startpositionen. Gehaltene Eingaben wirken ab dem ersten Aufschlagschritt; ein inzwischen losgelassener Sprung wird nicht nachgeholt. Nach dem Countdown wartet der Ball wie nach einem Punkt 45 Simulationsschritte auf den Aufschlag. Eine Berührung kann ihn wie bei späteren Aufschlägen früher starten.

| Wert | Zahl |
| --- | --- |
| Lauftempo (px/Schritt) | 5.46 |
| Sprungimpuls (vy) | -14.2 |
| Schwerkraft | 0.62 |
| Schwerkraft bei gehaltener Sprungtaste | 0.42 |
| Radius unterer Kreis | 31 |
| Radius oberer Kreis | 23 |

## Ball

| Wert | Zahl |
| --- | --- |
| Radius | 28 |
| Schwerkraft | 0.28 |
| Schlagtempo (Grundwert nach Kontakt) | 13.2 |
| Maximale Fallgeschwindigkeit | 18 |
| Maximale Berührungen je Seite (Standard) | 3 |

## Netz

| Wert | Zahl |
| --- | --- |
| Mitte x | 400 |
| Breite | 14 |
| Oberkante y | 318 |
