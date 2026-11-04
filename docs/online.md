# Online

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

## Online-Spielfluss

Online-Matches puffern lokale Eingaben für 2–4 Spielticks. Fehlen kurz gegnerische Eingaben, werden Ball und Figuren gemeinsam bis zu acht Ticks vorhergesagt; danach wartet das Spiel. Bei Normaltempo sind das rund 33–67 ms Eingabepuffer und höchstens 133 ms Vorlauf. Eine verspätete Eingabe kann Positionen und Ballkontakte sichtbar korrigieren. Punkte, Effekte und Ergebnisse stammen ausschließlich aus bestätigten Eingaben; das Endergebnis wartet zusätzlich auf den Prüfsummenvergleich.

Mit `?wbdebug=1` liefert `__wbDebug.online.netStats()` RTT, Schwankungen, bestätigten und dargestellten Fortschritt, Wartephasen, Korrekturen und lokale Frame-Abstände. Ein großer Frame-Abstand belegt einen lokalen Aussetzer; fehlende gegnerische Eingaben allein beweisen keine Netzwerkursache. Die Diagnose ändert den ausgehandelten Puffer während des Matches nicht.

## Online-Pausen

Für Code-Räume und Quick-Match gilt pro Spieler ein Pausenkonto von 30 Sekunden über alle Sätze. Menüpause und Fokusverlust zählen gleich. Nach dem ersten Punkt darf der aktive Gegner ein verbrauchtes Konto mit einer Niederlage für den Pausierenden beenden. Nach 60 Sekunden durchgehender bestätigter Pause endet das Match automatisch. Laufen beide Pausen gleichzeitig ab, bleibt es ungewertet.

Solange bestätigt noch kein Punkt gefallen ist, endet die Wartezeit nach 15 Sekunden ohne Wertung. Eine unklare Verbindungsunterbrechung belastet kein Pausenkonto und zählt für niemanden; bei unklarem Punktstand bleibt das Wiederverbindungsfenster vorsichtshalber 60 Sekunden offen. Ein gewerteter Pausenabbruch verändert nur Spiele, Siege und Niederlagen, ohne zusätzliche XP, Gold oder Erfolge. Nach rechtzeitiger Rückkehr wird das Match fortgesetzt. Ein Rematch ist bei bestehender Verbindung möglich, sonst führt die Endanzeige zu einem neuen Raum.
