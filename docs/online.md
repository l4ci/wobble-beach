# Online

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

## Online-Spielfluss

Online-Matches puffern lokale Eingaben für 2–4 Spielticks. Fehlen kurz gegnerische Eingaben, werden Ball und Figuren gemeinsam bis zu acht Ticks vorhergesagt; danach wartet das Spiel. Bei Normaltempo sind das rund 33–67 ms Eingabepuffer und höchstens 133 ms Vorlauf. Eine verspätete Eingabe kann Positionen und Ballkontakte sichtbar korrigieren. Punkte, Effekte und Ergebnisse stammen ausschließlich aus bestätigten Eingaben; das Endergebnis wartet zusätzlich auf den Prüfsummenvergleich.

Mit `?wbdebug=1` liefert `__wbDebug.online.netStats()` RTT, Schwankungen, bestätigten und dargestellten Fortschritt, Wartephasen, Korrekturen und lokale Frame-Abstände. Ein großer Frame-Abstand belegt einen lokalen Aussetzer; fehlende gegnerische Eingaben allein beweisen keine Netzwerkursache. Die Diagnose ändert den ausgehandelten Puffer während des Matches nicht.

## Gemeinsame Szenerie

In einem Online-Match sehen beide Spieler dieselben Gimmicks zu denselben Spielticks unter demselben Himmel. Der Host schickt im Handshake (`hello`) seine Tageszeit (`daytime`) und seine aktiven Festzeiten (`seasons`); die Uhr des Hosts gilt für das ganze Match, der Gast zeigt sie bis zum Ende an und kehrt danach zur lokalen Uhr zurück. Ein `hello` ohne gültige Felder lehnt der Gast als `invalid` ab; eine Protokollversion ist dafür nicht nötig, weil der Handshake gemischte Builds ohnehin ablehnt.

Die Szenerie ist eine reine Funktion aus Seed und Match-Tick (`src/fx/scenery-plan.ts`). Der Szenerie-Seed folgt aus dem Match-Seed (`sceneryFrom`), im Handshake reist kein weiterer Zufallswert mit. Der Plan legt fest, welcher Gimmick-Typ wann erscheint, mit Richtung und allen Spawn-Parametern. Jedes Gerät berechnet ihn selbst; ein erneut berechneter Tick (Vorhersage, Rollback, Wiederverbindung) erzeugt nichts doppelt. Lokale Filter wirken erst beim Erscheinen und verändern den Plan nicht: ohne Meer-Effekt entfallen Wasser-Gimmicks, bei reduzierter Bewegung erscheint statt Feuerwerk und Glühwürmchen das einfache Motiv, ohne Gimmicks erscheint nichts, und nie erscheint ein zweiter Gimmick derselben Art.

Nicht synchronisiert werden Reaktionen (Tippen, Treffer, Platzen, Erschrecken) und Nebeneffekte wie Splashes, Burgeinstürze oder Partikel. Wolken und Konfetti bleiben lokal. Die Flugbahn eines Gimmicks kann zwischen Geräten um einige Pixel abweichen; nur Typ und Erscheinungstick sind gemeinsam. Lokale Matches, Bot- und Turnierspiele behalten die lokale Uhr und lokalen Zufall.

Das Eingabeprotokoll (`OnlineLog`, Version 2) enthält `daytime` und `seasons` des Hosts; ältere Protokolle (Version 1) bleiben lesbar. Ein daraus erzeugtes Replay-Dokument trägt sie als `scenery`. Die Abspielansicht zeigt derzeit keine Gimmicks. Die Prüfsumme der ersten 200 Planeinträge vergleicht `tests/engines/scenery.spec.ts` zwischen Chromium, WebKit und Node.

## Online-Pausen

Für Code-Räume und Quick-Match gilt pro Spieler ein Pausenkonto von 30 Sekunden über alle Sätze. Menüpause und Fokusverlust zählen gleich. Nach dem ersten Punkt darf der aktive Gegner ein verbrauchtes Konto mit einer Niederlage für den Pausierenden beenden. Nach 60 Sekunden durchgehender bestätigter Pause endet das Match automatisch. Laufen beide Pausen gleichzeitig ab, bleibt es ungewertet.

Solange bestätigt noch kein Punkt gefallen ist, endet die Wartezeit nach 15 Sekunden ohne Wertung. Eine unklare Verbindungsunterbrechung belastet kein Pausenkonto und zählt für niemanden; bei unklarem Punktstand bleibt das Wiederverbindungsfenster vorsichtshalber 60 Sekunden offen. Ein gewerteter Pausenabbruch verändert nur Spiele, Siege und Niederlagen, ohne zusätzliche XP, Gold oder Erfolge. Nach rechtzeitiger Rückkehr wird das Match fortgesetzt. Ein Rematch ist bei bestehender Verbindung möglich, sonst führt die Endanzeige zu einem neuen Raum.

## Online-Inaktivität (AFK)

Im laufenden Online-Match zählt pro Spieler die Zeit ohne bewusste Eingabe. Gezählt wird nur Zeit, in der Spiel und Eingaben wirklich fließen; Pausen, Verbindungsprobleme, ausbleibende Gegnereingaben, Ladehänger und Sprünge der Uhr zählen nicht. Bewegung, Sprung und neue Touch-Ziele setzen die Zeit zurück; Rauschen eines Sticks oder Neigungssensors nicht.

Eine Pause einer der beiden Seiten hält die Uhr an; eine bereits sichtbare Warnung bleibt bestehen und läuft nach der Pause mit der bisherigen Zeit weiter.

Nach 15 Sekunden zeigen beide Seiten eine Warnung mit stillem Countdown; das Spiel läuft weiter. Jede bewusste Eingabe nimmt die Warnung zurück. Nach weiteren 15 Sekunden (insgesamt 30) einigen sich beide Peers auf einen künftigen Abschlusstick, lesen dort den Stand und beenden das Match nur bei übereinstimmendem Ergebnis. Ein früherer Naturtreffer oder Pausenabbruch hat Vorrang.

Wertung: Es gewinnt, wer den besseren Stand hat (Sätze, dann offener Satz). Waren beide gleichzeitig inaktiv und der Stand ist gleich, oder ist noch kein Punkt gefallen, endet das Match ohne Ergebnis, Statistik und Belohnung. Bei einer Wertung zählen XP für beendete Sätze plus Punkte des offenen Satzes; Gold gibt es für beendete Sätze, mindestens 20 für den erklärten Sieger. Jede Auszahlung erfolgt genau einmal, auch nach Neuladen. Spiele, Siege und Niederlagen werden normal gezählt; ein Sieg setzt auch die Siegesserie fort, eine Niederlage setzt sie zurück. Verlassen oder ein Desync bricht eine laufende Abwicklung ab.
