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

## Gold

| Quelle | Gold |
| --- | --- |
| je gewonnenem Satz | 20 |
| Turniersieg (Platz 1) | 60 |
| Serienbonus (Anteil eines Einzelsieg-Golds, wenn mehr als ein Satz gewonnen wurde) | 0.5 |

## Bot-Faktoren

| Stufe | Faktor auf Gold und XP |
| --- | --- |
| Leicht | 0.5 |
| Mittel | 1 |
| Schwer | 1.5 |
