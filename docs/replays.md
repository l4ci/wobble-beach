# Replays

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

## Aufzeichnungen

Im Hauptmenü öffnet das Film-Symbol zwischen Inventar und Erfolgen die Replays. Die Liste zeigt abgeschlossene Matches mit Datum, Modus, Namen und Endstand, neueste zuerst. Auch Turnierpartien und Bot gegen Bot werden einzeln aufgezeichnet. Turnierpartien tragen die Runde und eine Matchnummer; mehrere Partien derselben Runde bleiben so unterscheidbar. Pausen fügen keine Eingaben hinzu und werden bei der Wiedergabe übersprungen.

Auf dem Gerät bleiben bis zu fünf Matches erhalten; ein weiteres ersetzt den ältesten Eintrag. Eingaben (Maus, Touch, Neigung, Gamepad) werden beim Abtasten auf ein festes Raster gerundet (Mausposition auf ganze Pixel, Achsen auf 1/1024) und als kompakte Änderungen gespeichert. Ein Turnier-Match von etwa 10 Minuten (36 000 Ticks) belegt so auch bei Bewegung auf jedem Tick höchstens rund 0,85 MB, meist etwa die Hälfte; pro Replay sind 1 MB erlaubt. Nur eine Aufzeichnung darüber, ein knapper Gerätespeicher oder blockierter Speicher verhindert das Speichern. Dann zeigt die Replay-Liste einen Hinweis, bis das nächste Match gespeichert wurde. Wenn der Gerätespeicher knapp wird, werden ältere Replays früher entfernt oder die neue Aufzeichnung verworfen, damit Platz für Profil und Spielstand bleibt. Ein Fehler bei der Aufzeichnung unterbricht weder das Match noch die Verbuchung von Ergebnissen und Belohnungen.

Der Puristen-Modus blendet den Button aus; die Aufzeichnung läuft weiter. Zurück oder Escape führt ins Hauptmenü.

## Online-Duelle

Ein regulär beendetes Online-Duell wird auf beiden Geräten gespeichert, sobald die letzten Prüfsummen übereinstimmen. Beide Aufzeichnungen enthalten dieselben bestätigten Eingaben, Namen, Outfits und Ballauswahl. Aufgabe, Verbindungsabbruch, Verlassen oder eine abweichende Prüfsumme erzeugen kein Replay.
