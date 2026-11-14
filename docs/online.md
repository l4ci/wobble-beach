# Online

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

## Online-Spielfluss

Online-Matches puffern lokale Eingaben für 2–4 Spielticks. Fehlen kurz gegnerische Eingaben, werden Ball und Figuren gemeinsam bis zu acht Ticks vorhergesagt; danach wartet das Spiel. Bei Normaltempo sind das rund 33–67 ms Eingabepuffer und höchstens 133 ms Vorlauf. Eine verspätete Eingabe kann Positionen und Ballkontakte sichtbar korrigieren. Punkte, Effekte und Ergebnisse stammen ausschließlich aus bestätigten Eingaben; das Endergebnis wartet zusätzlich auf den Prüfsummenvergleich.

Mit `?wbdebug=1` liefert `__wbDebug.online.netStats()` RTT, Schwankungen, bestätigten und dargestellten Fortschritt, Wartephasen, Korrekturen und lokale Frame-Abstände. Ein großer Frame-Abstand belegt einen lokalen Aussetzer; fehlende gegnerische Eingaben allein beweisen keine Netzwerkursache. Die Diagnose ändert den ausgehandelten Puffer während des Matches nicht.

## Wöchentliches Event

Die Modusauswahl zeigt ein wöchentliches Event mit Namen, festen Regeln und verbleibender Zeit. Es wechselt weltweit am Montag um 00:00 UTC. Die aufgeklappte Karte nennt zusätzlich den Wechsel in der lokalen Zeitzone und bietet alle drei Bot-Stufen, eine eigene Online-Suche und Code-Räume. Gespeicherte Custom-Einstellungen und die gewöhnliche Bot-Schwierigkeit bleiben erhalten. Event-Matches verwenden die normalen Bot- beziehungsweise Online-Belohnungen; es gibt keinen zusätzlichen Event-Bonus.

Der versionierte Katalog enthält sechs Presets: Jupiter (Schwerkraft 1,4), Mond (0,55), kleinen Ball (0,7), großen Ball auf dem Mond (Schwerkraft 0,55, Ballgröße 1,6), kleinen Ball bei Tempo 0,75 und Jupiter bei Tempo 0,75. Alle Events spielen einen Satz bis 15, mit zwei Punkten Abstand und höchstens drei Kontakten. Eine deterministische Mischung verwendet jedes Preset einmal pro Sechs-Wochen-Block, ohne direkte Wiederholung an der Blockgrenze. Katalog, Wochenberechnung und Testvektoren liegen in `@wobble/shared`; eine veröffentlichte Katalogversion darf nicht nachträglich verändert werden.

Nach Matchende bleiben die reservierten Plätze eines Event-Raums bei einer Verbindungstrennung noch 60 Sekunden für Wiederverbindung und Ergebnisabgleich erhalten. Andere Spieler erhalten während dieser Reservierung „Raum voll“.

Die Event-Suche ist von der normalen Schnellsuche getrennt. Bei leerer Event-Warteschlange bietet sie Bot-Spiel oder einen ausdrücklichen Wechsel zur Standard-Schnellsuche an; sie wechselt niemals automatisch. Vor dem ersten Online-Angebot bestätigt der Server per `event-info` seine Unterstützung und die aktuelle Event-Beschreibung. Alte oder unerreichbare Server zeigen einen Fehler; Bot-Spiele bleiben verfügbar. Code-Räume übernehmen ihre Event-Regeln vom Server. Beide Peers prüfen im Handshake die Wochenkennung, Katalogversion, Eventkennung und sämtliche Spielregeln. Ein Event darf nie stillschweigend als normales Match beginnen.

Laufende Matches behalten ihre Regeln über den Wochenwechsel, auch bei Wiederverbindung. Vor dem Wechsel bereits verbundene Paare erhalten höchstens 45 Sekunden für den ersten Start. Der Host prüft dieses Zeitfenster vor dem Senden der Startnachricht; ein bereits zugelassener Gast folgt dieser Entscheidung auch dann, wenn die Nachricht erst nach Ablauf des Fensters ankommt. Alte offene Suchplätze verfallen; neue Spieler können einem abgelaufenen Event-Raum nicht mehr beitreten. Für ein neues Match nach dem Wechsel zeigt die Oberfläche die neuen Regeln und verlangt eine neue Bestätigung. Bei einem verbundenen Paar erneuert der Host die Raum-Beschreibung über `playlist`, bevor beide dem neuen Match zustimmen.

Quests behalten ihre Profil-Zeitzone. Die Schnittstelle `eventRulePredicates` liefert der Quest-Implementierung die abweichenden Werte für Tempo, Schwerkraft und Ballgröße. Eine Quest friert ihre Regeln bei Zuweisung ein; sie bleibt nach dem Event-Wechsel im gewöhnlichen Custom-Modus erfüllbar. Die Verknüpfung der Quest-Kandidaten wird separat in #1038 umgesetzt.

## Gemeinsame Szenerie

In einem Online-Match sehen beide Spieler dieselben Gimmicks zu denselben Spielticks unter demselben Himmel. Der Host schickt im Handshake (`hello`) seine Tageszeit (`daytime`) und seine aktiven Festzeiten (`seasons`); die Uhr des Hosts gilt für das ganze Match, der Gast zeigt sie bis zum Ende an und kehrt danach zur lokalen Uhr zurück. Ein `hello` ohne gültige Felder lehnt der Gast als `invalid` ab; eine Protokollversion ist dafür nicht nötig, weil der Handshake gemischte Builds ohnehin ablehnt.

Die Szenerie ist eine reine Funktion aus Seed und Match-Tick (`src/fx/scenery-plan.ts`). Der Szenerie-Seed folgt aus dem Match-Seed (`sceneryFrom`), im Handshake reist kein weiterer Zufallswert mit. Der Plan legt fest, welcher Gimmick-Typ wann erscheint, mit Richtung und allen Spawn-Parametern. Jedes Gerät berechnet ihn selbst; ein erneut berechneter Tick (Vorhersage, Rollback, Wiederverbindung) erzeugt nichts doppelt. Lokale Filter wirken erst beim Erscheinen und verändern den Plan nicht: ohne Meer-Effekt entfallen Wasser-Gimmicks, bei reduzierter Bewegung erscheint statt Feuerwerk und Glühwürmchen das einfache Motiv, ohne Gimmicks erscheint nichts, und nie erscheint ein zweiter Gimmick derselben Art.

Nicht synchronisiert werden Reaktionen (Tippen, Treffer, Platzen, Erschrecken) und Nebeneffekte wie Splashes, Burgeinstürze oder Partikel. Wolken und Konfetti bleiben lokal. Die Flugbahn eines Gimmicks kann zwischen Geräten um einige Pixel abweichen; nur Typ und Erscheinungstick sind gemeinsam. Lokale Matches, Bot- und Turnierspiele behalten die lokale Uhr und lokalen Zufall.

Das Eingabeprotokoll (`OnlineLog`, Version 2) enthält `daytime` und `seasons` des Hosts; ältere Protokolle (Version 1) bleiben lesbar. Ein daraus erzeugtes Replay-Dokument trägt sie als `scenery`. Die Abspielansicht zeigt derzeit keine Gimmicks. Die Prüfsumme der ersten 200 Planeinträge vergleicht `tests/engines/scenery.spec.ts` zwischen Chromium, WebKit und Node.

## Online-Pausen

Für Code-Räume und Quick-Match gilt pro Spieler ein Pausenkonto von 30 Sekunden über alle Sätze. Menüpause und Fokusverlust zählen gleich. Nach dem ersten Punkt darf der aktive Gegner ein verbrauchtes Konto mit einer Niederlage für den Pausierenden beenden. Nach 60 Sekunden durchgehender bestätigter Pause endet das Match automatisch. Laufen beide Pausen gleichzeitig ab, bleibt es ungewertet.

Solange bestätigt noch kein Punkt gefallen ist, endet die Wartezeit nach 15 Sekunden ohne Wertung. Eine Verbindungsunterbrechung belastet kein Pausenkonto; das bestehende Wiederverbindungsfenster bleibt erhalten (bei unklarem Punktstand 60 Sekunden). Nach dessen Ablauf gilt die unten beschriebene Abbruchwertung. Ein gewerteter Pausenabbruch verändert nur Spiele, Siege und Niederlagen, ohne zusätzliche XP, Gold oder Erfolge. Nach rechtzeitiger Rückkehr wird das Match fortgesetzt. Ein Rematch ist bei bestehender Verbindung möglich, sonst führt die Endanzeige zu einem neuen Raum.

## Verlassen und Verbindungsabbruch

Nach mindestens einem bestätigten Punkt gilt das Verlassen als Niederlage. Das gilt für „Verlassen“, das Schließen oder Neuladen des Tabs und einen belegten Abgang vom Signalisierungsserver, der innerhalb des bestehenden Wiederverbindungsfensters nicht zurückkehrt. Fällt nur der P2P-Pfad aus, während beide Signalisierungsplätze belegt bleiben, zählt das Match für niemanden. Der verbleibende Spieler gewinnt beim aktuellen bestätigten Stand, auch wenn er hinten liegt. Die Endanzeige nennt den Abbruch und den Stand („Gegner hat verlassen: Sieg gewertet“ / „Opponent left: win awarded“).

Der Sieger erhält die normalen Online-XP für die tatsächlich gespielten Punkte und Schmetterbälle, den Spiel- und Siegbonus sowie Gold für gespielte Punkte, tatsächlich gewonnene Sätze und den Matchsieg. Es wird kein Satz und kein Punkt hinzugerechnet. Der Sieg setzt die Belohnungsserie fort. Der Verlassende erhält keine Belohnung; seine Serie wird zurückgesetzt. Die Ergebnisquittung und die Gutschrift werden gemeinsam gespeichert und verhindern eine zweite Auszahlung bei wiederholter Zustellung, auch nach Neuladen.

Damit ein Tab-Schließen die alte Belohnungsserie nicht bewahrt, wird nach dem ersten bestätigten Punkt vorsorglich die zurückgesetzte Serie gespeichert. Die laufende Seite hält ihren vorherigen Wert im Speicher: Bei rechtzeitiger Wiederverbindung spielt sie weiter, beim gewerteten Ende verwendet sie ihn für die reguläre Abrechnung, bei einem ungewerteten Ende stellt sie ihn wieder her. Vor dem ersten Punkt zählt der Abbruch für niemanden. Ein Prüfsummen-Desync zählt weiterhin für niemanden und stellt die Serie wieder her. Wie andere Profiländerungen setzt die Speicherung einen funktionierenden Gerätespeicher voraus.

Ergebnisse bleiben lokal beim jeweiligen Profil; der Signalisierungsserver speichert keine Resultate. Eine Abbruchwertung braucht einen belegten Abgang: eine `leave`-Nachricht oder die Meldung `peer-left` des Signalisierungsservers. Nach Ablauf des Wiederverbindungsfensters erhält nur der noch angemeldete Spieler mit diesem Nachweis den Sieg; konnte der eigene Signalisierungsplatz nicht zurückkehren, wird lokal die Niederlage gewertet. Bleiben beide Signalisierungsplätze belegt und fällt nur der P2P-Pfad aus, endet das Match auf beiden Geräten ungewertet: keine Spiele, Siege, Niederlagen, Belohnung oder Änderung der Serie. Der vorläufige Serien-Reset wird dabei wiederhergestellt. Diese Regel ist keine serverseitig beglaubigte Rangliste.

## TURN-Relay und gemeinsame Adressen

Das Relay (TURN) steht nur Sitzen eines gepaarten Raums offen, sobald der Server das erste Signal des P2P-Handshakes (`ready`, Angebot oder Antwort) weiterleitet, spätestens nach 10 Sekunden Paarung. Der Client sendet beim Paaren zuerst ein inertes `ready` und fragt danach einmal an; eine bloße `turn`-Anfrage zählt nicht. Der Server gibt je Adresse höchstens vier neue Credentials pro Stunde aus, genug für Revanche oder späte Wiederverbindung. Alle Spieler hinter derselben öffentlichen Adresse (gemeinsame NAT, z. B. WLAN, Schule, Mobilfunk-CGNAT) teilen diese vier Ausgaben und zwei Relay-Allokationen; danach läuft ihre Verbindung ohne Relay (nur STUN), und auf harten Netzen kann sie scheitern. Betrieb: `docs/deploy.md`.

## Online-Inaktivität (AFK)

Im laufenden Online-Match zählt pro Spieler die Zeit ohne bewusste Eingabe. Gezählt wird nur Zeit, in der Spiel und Eingaben wirklich fließen; Pausen, Verbindungsprobleme, ausbleibende Gegnereingaben, Ladehänger und Sprünge der Uhr zählen nicht. Bewegung, Sprung und neue Touch-Ziele setzen die Zeit zurück; Rauschen eines Sticks oder Neigungssensors nicht.

Eine Pause einer der beiden Seiten hält die Uhr an; eine bereits sichtbare Warnung bleibt bestehen und läuft nach der Pause mit der bisherigen Zeit weiter.

Nach 15 Sekunden zeigen beide Seiten eine Warnung mit stillem Countdown; das Spiel läuft weiter. Jede bewusste Eingabe nimmt die Warnung zurück. Nach weiteren 15 Sekunden (insgesamt 30) einigen sich beide Peers auf einen künftigen Abschlusstick, lesen dort den Stand und beenden das Match nur bei übereinstimmendem Ergebnis. Ein früherer Naturtreffer oder Pausenabbruch hat Vorrang.

Wertung: Es gewinnt, wer den besseren Stand hat (Sätze, dann offener Satz). Waren beide gleichzeitig inaktiv und der Stand ist gleich, oder ist noch kein Punkt gefallen, endet das Match ohne Ergebnis, Statistik und Belohnung. Bei einer Wertung zählen XP für beendete Sätze plus Punkte des offenen Satzes; Gold gibt es für beendete Sätze, mindestens 20 für den erklärten Sieger. Jede Auszahlung erfolgt genau einmal, auch nach Neuladen. Spiele, Siege und Niederlagen werden normal gezählt; ein Sieg setzt auch die Siegesserie fort, eine Niederlage setzt sie zurück. Verlassen bricht eine noch nicht bestätigte AFK-Abwicklung ab und folgt der Abbruchwertung oben; ein Desync bleibt ungewertet.
