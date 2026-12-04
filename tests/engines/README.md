# Engine-Harness

`pnpm test:engines` baut die Sim wie für die Produktion und spielt sie in chromium und webkit ab:

- `determinism.spec.ts`: Golden-Input-Logs, Prüfsumme gleich dem Node-Replay.
- `conformance.spec.ts`: die Konformitäts-Fixtures der kanonischen Match-Grenze (#1078, `tests/fixtures/conformance/matches.json`): Endzustand, Prüfsumme, Belohnungen und Abrechnung gleich Node und der Aufnahme. Eine Fixture einer anderen `CANONICAL_VERSION` schlägt fehl. Neu aufnehmen: `UPDATE_CONFORMANCE=1 pnpm exec vitest run tests/unit/profile/canonical-match.test.ts`; unter unveränderter Version verweigert die Aufnahme ein geändertes Ergebnis.
- `lockstep.spec.ts`: zwei Runner im selben Dokument über zwei `BroadcastChannel`-Objekte gleichen Namens (Delay 3, 1000 Ticks, ein Tick alle 1/60 s). Die Prüfsummen müssen dem Node-Replay gleichen, die Wartezeit pro Tick darf den Delay nicht überschreiten.
- `match-chain.spec.ts`: zwei Runner wie `lockstep.spec.ts` (Delay 3, 1200 Ticks) über die Rally mit `-0`-Achsen und `-0`-Drags; jede Seite füttert die Digest-Kette des Match-Tickets (#1329, Entwurf 9.3) Stride für Stride aus ihren bestätigten Frames mit WebCrypto. Beide Seiten müssen dieselben 40 Glieder liefern wie `matchChain` des Servers in Node.
- `webrtc.spec.ts` (nur chromium): Seite A (`__wbNetHost`) und Seite B (`__wbNetJoin`) in zwei Browser-Kontexten über einen echten Signaling-Server und einen DataChannel, 1000 Ticks, Delay 3. Scheitert die lokale Verbindung an mDNS, hilft für diese Spec `--disable-features=WebRtcHideLocalIpsWithMdns`.
- `online-app.spec.ts` (nur chromium): die gebaute App in mehreren Browser-Kontexten über den echten Signaling-Server und WebRTC. Wie bei `webrtc.spec.ts` verhindert mDNS in WebKit die lokale Verbindung zwischen den Kontexten.

- `online-stalls.spec.ts` (nur chromium, Messung für #909, standardmäßig übersprungen): zwei Kontexte über einen echten DataChannel, 6000 Ticks, Stalls (Frames ohne Tick) und der längste Stall. Der Paketverlust ist echt: `lossy-udp.ts` leitet die UDP-Pakete zwischen den Seiten über einen lokalen Forwarder, der sie verwirft und um 50 ms verzögert. CDP `packetLoss` wirkt nicht auf DataChannels. WebKit scheidet aus: zwei WebKit-Kontexte verbinden sich nur über mDNS-Namen und finden sich nicht (auch `webrtc.spec` läuft deshalb nur in chromium). Aufruf: `WB_STALLS=1 WB_STALLS_LOSS=5 pnpm exec playwright test -c tests/engines/playwright.config.ts online-stalls --project chromium`; Verlust in Prozent (`WB_STALLS_LOSS`), Ticks (`WB_STALLS_TICKS`) und Latenz in ms (`WB_STALLS_LATENCY`, Standard 50) sind einstellbar.

Den statischen Port setzt `PORT`, ersatzweise `ROTA_PORT_BASE`; ohne beide ist der Standard 4175.

## Parallele Tests

Unabhängige Tests laufen standardmäßig mit vier Workern, auch innerhalb von `online-app.spec.ts`.
`PW_WORKERS=1` schaltet für die Fehlersuche auf seriell; erlaubt sind Werte von 1 bis 4.
Prüfsummen, Browser-Projekte, Assertions und Timeouts bleiben bei jeder Workerzahl gleich.
Die Suites laufen weiterhin nacheinander, ohne zusätzliche Retries.

Der statische Server auf `PORT` wird innerhalb eines Laufs geteilt. `signaling.ts` startet für
jeden Online-/WebRTC-Test die echte Server-App mit Memory-Store
im Testprozess. Ihr Port ist `SIGNAL_PORT + parallelIndex`. Ohne `SIGNAL_PORT` folgt die
Signaling-Basis direkt auf den statischen Port, wenn `PORT` oder `ROTA_PORT_BASE` gesetzt ist.
Ohne diese Variablen bleibt die Standardbasis 3175.
Die Fixture wartet auf Start und Ende des Servers; Browser-Kontexte werden vorher geschlossen.
Frischer Zustand pro Test trennt sowohl die Quick-Match-Warteschlangen als auch das Limit von
20 Verbindungen pro Minute und IP. Ein dauerhafter Server pro Worker würde dieses Budget
zwischen schnell aufeinanderfolgenden Tests teilen.

Für `POST /connect-failures` injiziert die Fixture über `AppDeps.connectFailures` eine
Diagnosegrenze von 10 Berichten pro Minute und Adresse, weil mehrere App-Kontexte dieselbe
Loopback-Adresse teilen. Der globale Deckel bleibt bei 10 pro Minute. In Produktion bleibt
die Grenze bei 2 pro Minute und Adresse: Auch ein einzelner Spieler erreicht mit dem dritten
falschen Raumcode innerhalb einer Minute eine 429 für den Diagnosebericht. Nur der Bericht
wird verworfen; der Spielfluss bleibt unverändert. Die Server-Unit-Tests prüfen die
Produktionsgrenze und den globalen Deckel weiterhin mit den Standardwerten.

Statischer Port und Signaling-Bereich dürfen sich nicht überschneiden. `ROTA_PORT_BASE`
setzt eine Untergrenze für alle reservierten Ports. Das optionale `ROTA_PORT_BLOCK` begrenzt
den Bereich zusätzlich auf `ROTA_PORT_BASE + ROTA_PORT_BLOCK - 1`; ohne Breite gilt als
Obergrenze nur das TCP-Portlimit 65535. Eine Breite benötigt immer eine Basis.
Beispiel für einen zugeteilten Block 20200–20299:

```sh
ROTA_PORT_BASE=20200 ROTA_PORT_BLOCK=100 PORT=20200 pnpm test:engines
```

`PORT=$ROTA_PORT_BASE pnpm test:engines` funktioniert auch ohne `SIGNAL_PORT` und ohne
`ROTA_PORT_BLOCK`. Eine explizite Signaling-Basis bleibt über `SIGNAL_PORT` wählbar.

CLI-Overrides der Workerzahl werden von der Fixture vor dem Binden ebenfalls geprüft.
`parallelIndex` bleibt bei einem Worker-Neustart gleich; der wachsende `workerIndex` wird
nicht zur Portvergabe verwendet. Parallele Aufrufe brauchen eigene Worktrees und Portblöcke.
Die Online-App-Tests benötigen aktuelle Test-Builds mit Debug-Hook (`pnpm build:test && pnpm build:cloud:test`,
oder vorher `pnpm test:visual`); `pnpm build` und `pnpm check` bauen ohne Hook (#1046). `pnpm test:engines` baut nur den separaten Sim-Harness.

## Fehler unter Last untersuchen

Ein isolierter Lauf mit `--repeat-each` ersetzt keinen vollständigen Lauf unter vergleichbarer Last.
Bei einem sporadischen Fehler die vollständige Ausgabe mit Assertion und Stack sowie die Trace behalten;
eine gefilterte Zusammenfassung mit Testname und Anzahl reicht für die Ursachenanalyse nicht aus (#1928).
`--trace=retain-on-failure` behält die Trace nur bei fehlgeschlagenen Tests.

Nach den aktuellen Debug-Builds und dem Bau des Sim-Harness kann ein zugewiesener Worker-Slot so einen
vollständigen Lauf aufzeichnen. Jeder Aufruf legt einen eigenen Ordner unter dem Slot-Temp-Verzeichnis an:

```sh
issue=1928 # durch die Nummer des untersuchten Issues ersetzen
diagnose_root="${TMPDIR:-$(rota git tmp-dir)}"
diagnose_dir="$(mktemp -d "$diagnose_root/engines-diagnose.XXXXXX")"
PORT="$ROTA_PORT_BASE" rota proof record "$issue" -- sh -c 'pnpm exec playwright test -c tests/engines/playwright.config.ts --reporter=line --trace=retain-on-failure > "$1/engines.log" 2>&1' sh "$diagnose_dir"
```

Das Verb wartet auf den Test-Lock und zeichnet den Exit-Code als Proof auf. Das Log liegt in
`$diagnose_dir/engines.log`, die Fehlerartefakte unter `test-results/engines`; der Reporter nennt zusätzlich
den aufbewahrten Ordner eines fehlgeschlagenen Laufs.
Vor dem nächsten Lauf die relevanten Artefakte sichern und Commit, Last und Ergebnis je Lauf festhalten.

## Lockstep von Hand in zwei Tabs

Der automatische Test läuft in einem Dokument. So läuft derselbe Harness über zwei echte Tabs:

```
pnpm exec vite build --config tests/engines/vite.config.ts
PORT=4175 node tests/visual/serve.mjs
```

Dann im selben Browser zwei Fenster nebeneinander öffnen:

- `http://localhost:4175/tests/visual/__out__/engines/index.html?side=0`
- `http://localhost:4175/tests/visual/__out__/engines/index.html?side=1`

Optional: `&delay=4&ticks=2000`, in beiden Fenstern gleich.

Die Tabs warten aufeinander, die Reihenfolge ist egal. Am Ende zeigen beide `tick 1000/1000`, dieselbe `checksum` und den Wert `replay`, der im Browser nachgerechnet wurde. Beide Werte müssen gleich sein. `desync at tick …` heißt: Die beiden Seiten sind auseinandergelaufen.

Zwei Fenster statt zwei Tabs in einem Fenster, weil der Browser Timer verdeckter Tabs drosselt. Das bremst den Lauf, ändert das Ergebnis aber nicht.
