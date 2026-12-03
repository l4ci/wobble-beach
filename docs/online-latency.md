# Vorhersage bei hoher Latenz

[Online](online.md) · [Issue #1880](https://github.com/l4ci/wobble-beach/issues/1880)

## Wiederholen

```sh
pnpm exec vitest run tests/unit/net/latency.test.ts --reporter=verbose --silent=false
```

Jeder der fünf Läufe simuliert 60 Sekunden Netzwerkzeit mit zwei Produktions-Runnern bei 60 Hz. Der geordnete, zuverlässige Kanal aus `tests/unit/net/lossy-link.ts` liefert Nachrichten nach einer halben RTT aus; seine Uhr läuft in 1-ms-Schritten. Es gibt keinen Paketverlust und keine zusätzliche Zufallsschwankung. Beide Richtungen haben denselben Latenzverlauf. Der steigende Lauf beginnt bei 60 ms RTT, steigt zwischen Sekunde 20 und 40 linear auf 300 ms und bleibt dort bis zum Ende.

Der Eingabepuffer folgt unverändert `delayFor` für die anfängliche RTT: drei Ticks bei 60 ms, vier bei den übrigen konstanten Profilen. Der steigende Lauf behält seine drei Ticks. Fünf gleiche Handshake-Pings ergäben dieselbe Auswahl; der Handshake selbst ist nicht Teil der Messung. Die Vorhersagegrenze bleibt acht Ticks.

Die Figuren wechseln alle 45 Ticks die Richtung und springen alle 70 Ticks; die zweite Figur ist um 37 Ticks versetzt. Das ist dasselbe Steuerungsmuster wie in den Messungen zu #829 und #909. Normales Tempo, Online-Regeln, fünf Sätze und Sim-Seed 1 gelten für alle Läufe. Kein Lauf darf vorzeitig im Endzustand landen. Nach der Messung werden die letzten Eingaben bestätigt; beide Peers müssen am selben bestätigten Prüfpunkt dieselbe Prüfsumme haben. Der Nachlauf zählt nicht zu den Messwerten.

## Messgrößen

- **Korrekturen je Peer-Minute:** Mittelwert der beiden `netStats().corrections`-Zähler pro Minute Netzwerkzeit. Ein Runner-Aufruf zählt einmal, wenn sich zuvor vorhergesagte Eingaben ändern. Mehrere korrigierte Eingaben im selben Aufruf zählen gemeinsam; auch Änderungen ohne sichtbare Wirkung zählen.
- **Größte Korrektur:** Vor jeder Paketzustellung wird die zuletzt tatsächlich dargestellte Vorschau gespeichert. Nach dem Runner-Aufruf wird ihr Zustand am **gleichen Tick** mit den inzwischen bekannten Eingaben neu berechnet: entweder aus dem gerade bestätigten Zustand oder durch Nachspielen mit eigenem RNG. Gemessen wird der größte euklidische Abstand eines Ball- oder Figurenmittelpunkts in Spielkoordinaten (800 Pixel Spielfeldbreite). Normale Bewegung zwischen zwei Frames zählt nicht. War zuletzt keine Vorhersage dargestellt, zählt auch keine Korrekturdistanz. Kontrollen mit ruhenden Eingaben bei 300 ms und vollständig gepufferten Eingaben bei 120 ms müssen trotz laufender Physik null Korrekturdistanz liefern.
- **Stalls:** Summe beider Peers; eine Episode beginnt beim ersten erfolglosen Runner-Aufruf und endet beim nächsten erfolgreichen. Die längste Episode ist ihre Framezahl mal 1000/60 ms. Es gibt keine Pausen oder absichtlich angehaltenen Runner.

Die JSON-Zeilen mit Präfix `[#1880]` enthalten zusätzlich die einzelnen Peer-Zähler, RTT-Beobachtungen, Wartezeiten, die Vorhersagetiefe und den gemeinsamen Prüfpunkt.

## Ergebnisse vom 3. Dezember 2026

| RTT-Profil | Puffer in Ticks | Korrekturen je Peer-Minute | Größte Korrektur | Stalls beider Peers | Längster Stall |
| --- | ---: | ---: | ---: | ---: | ---: |
| 60 ms | 3 | 0 | 0 px | 0 | 0 ms |
| 120 ms | 4 | 0 | 0 px | 0 | 0 ms |
| 200 ms | 4 | 180 | 39,48 px | 0 | 0 ms |
| 300 ms | 4 | 180 | 84,66 px | 0 | 0 ms |
| 60 → 300 ms | 3 | 111 | 83,11 px | 0 | 0 ms |

Dieselben Messdateien wurden zusätzlich in einem separaten Checkout der Basis `1c6e671ca` ausgeführt. Die JSON-Messwerte der Basis und des Messbranches sind identisch; Produktionscode wurde nicht geändert. Alle Läufe bestätigen mindestens 3600 Ticks mit gleichen Prüfsummen. Der steigende Lauf enthält anfangs korrekturfreie Zeit; seine Rate ist deshalb nicht direkt mit einer ganzen Minute bei 300 ms vergleichbar.

## Entscheidung für #1880

Empfehlung des Workers: den festen Bereich von 2–4 Ticks vorerst behalten. Oberhalb von 120 ms reicht der Puffer in diesen Läufen nicht mehr aus, um jede Vorhersage zu vermeiden; bei 200 und 300 ms treten deutliche Korrekturen auf. Die acht Ticks Vorhersage verhindern aber in allen gemessenen Profilen Wartephasen. Die Aussage „zu wenig Puffer“ bezeichnet hier Korrekturen, keine gemessenen Freezes.

Die Zahlen allein belegen keinen Vorteil eines größeren oder während des Matches veränderten Puffers: dessen zusätzliche Eingabeverzögerung und Nutzen wurden nicht verglichen. Damit ist die in #829 verlangte Grundlage für eine inkompatible Änderung noch nicht erreicht. Ein späterer Änderungsvorschlag braucht ein eigenes Issue mit diesen Ausgangswerten sowie einem Vergleich von Korrekturdistanz, Wartephasen und Eingabeverzögerung. Ein adaptiver Puffer müsste zusätzlich einen von beiden Peers vereinbarten Wirksamkeitstick und die Log-Verifikation berücksichtigen. Diese Messung ändert weder Puffer noch Wire-Format oder DataChannel.

## Grenzen

Dies sind deterministische Modellmessungen, keine Browser- oder SCTP-Messungen. Sie isolieren Latenz und Eingabepuffer von lokalen Frame-Aussetzern, Paketverlust und Wiederholungsübertragungen. Sie messen keine Eingabe-bis-Bild-Latenz und bilden weder asymmetrische Wege noch mobile Burst-Schwankungen oder andere Spieltempi ab. Die größte Korrektur gilt für dieses Steuerungsmuster; sie ist keine allgemeine Obergrenze. Reale DataChannel-Messungen mit Paketverlust stehen auf [#909](https://github.com/l4ci/wobble-beach/issues/909).
