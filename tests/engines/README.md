# Engine-Harness

`pnpm test:engines` baut die Sim wie für die Produktion und spielt sie in chromium und webkit ab:

- `determinism.spec.ts`: Golden-Input-Logs, Prüfsumme gleich dem Node-Replay.
- `lockstep.spec.ts`: zwei Runner im selben Dokument über zwei `BroadcastChannel`-Objekte gleichen Namens (Delay 3, 1000 Ticks, ein Tick alle 1/60 s). Die Prüfsummen müssen dem Node-Replay gleichen, die Wartezeit pro Tick darf den Delay nicht überschreiten.
- `webrtc.spec.ts` (nur chromium): Seite A (`__wbNetHost`) und Seite B (`__wbNetJoin`) in zwei Browser-Kontexten über einen echten Signaling-Server und einen DataChannel, 1000 Ticks, Delay 3. Scheitert die lokale Verbindung an mDNS, hilft für diese Spec `--disable-features=WebRtcHideLocalIpsWithMdns`.

Den Port setzt `PORT`, Standard ist 4175.

## Parallele Tests

Unabhängige Tests laufen standardmäßig mit zwei Workern, auch innerhalb von `online-app.spec.ts`.
`PW_WORKERS=1` schaltet für die Fehlersuche auf seriell; erlaubt sind Werte von 1 bis 4.
Prüfsummen, Browser-Projekte, Assertions und Timeouts bleiben bei jeder Workerzahl gleich.
Die Suites laufen weiterhin nacheinander, ohne zusätzliche Retries.

Der statische Server auf `PORT` wird innerhalb eines Laufs geteilt. `signaling.ts` startet für
jeden Online-/WebRTC-Test die echte Server-App mit Memory-Store und unveränderten Limits
im Testprozess. Ihr Port ist `SIGNAL_PORT + parallelIndex` (Standardbasis 3175).
Die Fixture wartet auf Start und Ende des Servers; Browser-Kontexte werden vorher geschlossen.
Frischer Zustand pro Test trennt sowohl die Quick-Match-Warteschlangen als auch das Limit von
20 Verbindungen pro Minute und IP. Ein dauerhafter Server pro Worker würde dieses Budget
zwischen schnell aufeinanderfolgenden Tests teilen.

Statischer Port und Signaling-Bereich dürfen sich nicht überschneiden. Sind `ROTA_PORT_BASE`
und `ROTA_PORT_BLOCK` gesetzt, müssen alle reservierten Ports in diesem Bereich liegen.
Beispiel für einen zugeteilten Block 20200–20299:

```sh
ROTA_PORT_BASE=20200 ROTA_PORT_BLOCK=100 PORT=20200 SIGNAL_PORT=20250 pnpm test:engines
```

CLI-Overrides der Workerzahl werden von der Fixture vor dem Binden ebenfalls geprüft.
`parallelIndex` bleibt bei einem Worker-Neustart gleich; der wachsende `workerIndex` wird
nicht zur Portvergabe verwendet. Parallele Aufrufe brauchen eigene Worktrees und Portblöcke.
Die Online-App-Tests benötigen weiterhin einen aktuellen App-Build (`pnpm build` oder
`pnpm check`); `pnpm test:engines` baut den separaten Sim-Harness.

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
