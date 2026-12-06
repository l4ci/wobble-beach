# Replays

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

## Aufzeichnungen

Im Hauptmenü öffnet das Film-Symbol zwischen Inventar und Erfolgen die Replays. Die Liste zeigt abgeschlossene Matches mit Datum, Modus, Namen und Endstand, neueste zuerst. Auch Turnierpartien und Bot gegen Bot werden einzeln aufgezeichnet. Turnierpartien tragen die Runde und eine Matchnummer; mehrere Partien derselben Runde bleiben so unterscheidbar. Pausen fügen keine Eingaben hinzu und werden bei der Wiedergabe übersprungen.

Auf dem Gerät bleiben bis zu fünf Matches erhalten; ein weiteres ersetzt den ältesten Eintrag. Eingaben (Maus, Touch, Neigung, Gamepad) werden beim Abtasten auf ein festes Raster gerundet (Mausposition auf ganze Pixel, Achsen auf 1/1024) und als kompakte Änderungen gespeichert. Ein Turnier-Match von etwa 10 Minuten (36 000 Ticks) belegt so auch bei Bewegung auf jedem Tick höchstens rund 0,85 MB, meist etwa die Hälfte; pro Replay sind 1 MB erlaubt. Nur eine Aufzeichnung darüber, ein knapper Gerätespeicher oder blockierter Speicher verhindert das Speichern. Dann zeigt die Replay-Liste einen Hinweis, bis das nächste Match gespeichert wurde. Wenn der Gerätespeicher knapp wird, werden ältere Replays früher entfernt oder die neue Aufzeichnung verworfen, damit Platz für Profil und Spielstand bleibt. Ein Fehler bei der Aufzeichnung unterbricht weder das Match noch die Verbuchung von Ergebnissen und Belohnungen.

Der Puristen-Modus blendet den Button aus; die Aufzeichnung läuft weiter. Zurück oder Escape führt ins Hauptmenü.

## Online-Duelle

Ein regulär beendetes Online-Duell wird auf beiden Geräten gespeichert, sobald die letzten Prüfsummen übereinstimmen. Beide Aufzeichnungen enthalten dieselben bestätigten Eingaben, Namen, Outfits und Ballauswahl. Aufgabe, Verbindungsabbruch, Verlassen oder eine abweichende Prüfsumme erzeugen kein Replay.

## Ansehen und löschen

**Abspielen** öffnet das Match mit Spielfeld, Figuren und Ergebnisanzeige. Die Zeitleiste springt zur gewählten Stelle und markiert erzielte Punkte. Die Tasten für Rückwärts und Vorwärts springen jeweils fünf Sekunden; gedrückt halten spult fortlaufend. Leertaste pausiert oder startet, Pfeiltasten springen, Pos1 und Ende wechseln zum Anfang oder Ende. Replays verändern keine Statistiken, Serien, XP oder Erfolge.

Mit **Steuerung ausblenden** oder **H** verschwindet die Leiste. Nur das kleine Film-Symbol unten rechts bleibt; es zeigt die Steuerung per Touch, Maus, Enter oder Gamepad wieder an. **H** blendet sie ebenfalls wieder ein. Wiedergabe und Tastatursteuerung laufen unverändert weiter. Beim nächsten Öffnen ist die Leiste wieder sichtbar.

Vor der Wiedergabe simuliert der Client das Match erneut und vergleicht die abschließende Prüfsumme. Ein abweichendes oder beschädigtes Replay erscheint als **Nicht abspielbar** und bleibt löschbar. Eine andere Build-Version allein verhindert die Wiedergabe nicht.

Die Änderung am Start-Countdown erhält die bisherige Wiedergabe: Ältere Aufzeichnungen spielen weiterhin mit Bewegung während des Countdowns und dem damaligen ersten Aufschlag. Neue Aufzeichnungen speichern ihre Simulationsversion und spielen mit stillstehenden Wobbles während des Countdowns.

**Löschen** verlangt eine Bestätigung. Bei Kontoreplays wird die Serverkopie entfernt; scheitert das, bleibt der Eintrag sichtbar.

## Kontoreplays

Ein angemeldetes Konto hält bis zu 20 Replays. Fehlgeschlagene Konto-Uploads bleiben lokal erhalten und werden beim nächsten Matchende oder Listenaufruf erneut versucht; bis dahin können sie das normale Geräte-Limit überschreiten. Ohne erreichbaren Kontodienst zeigt die Liste die lokalen Einträge mit einem Offline-Hinweis. Nach dem Abmelden erscheint wieder die lokale Liste. Siehe auch [Konto und Replay-API](accounts.md#replay-api).

## Teilen

**Teilen** an einem abspielbaren Listeneintrag erstellt eine eigene öffentliche Kopie und legt `https://wobble-beach.gg/#replay=<shareId>` in die Zwischenablage. Dafür muss der Cloud-Dienst eingerichtet und ein Geräteschlüssel vorhanden sein. Die Meldung bestätigt das Kopieren. Größere Dokumente als 512 KiB JSON werden mit **Zu groß zum Teilen** abgelehnt. Nach zehn Share-Requests pro Gerät und Stunde folgt **Bitte versuche es später erneut**. Bei einem Netzwerk- oder Zwischenablagefehler erscheint eine Fehlermeldung.

Jeder mit dem Link kann die Kopie ohne Anmeldung ansehen. Der Browser entfernt das Token aus der Adresszeile, lädt und prüft das Replay und startet den Viewer. Das funktioniert auch beim Öffnen eines Links im bereits laufenden Spiel. Unbekannte, abgelaufene oder nicht mehr verifizierbare Links melden **Replay nicht mehr verfügbar** und führen ins Hauptmenü.

Eine Freigabe läuft 30 Tage nach ihrer Erstellung ab. Das Löschen des Geräte- oder Kontoreplays und eine Kontolöschung entfernen die geteilte Kopie nicht vorzeitig. Namen und Aussehen des aufgezeichneten Matches sind Teil der öffentlichen Kopie.
