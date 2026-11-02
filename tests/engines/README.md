# Engine-Harness

`pnpm test:engines` baut die Sim wie für die Produktion und spielt sie in chromium und webkit ab:

- `determinism.spec.ts`: Golden-Input-Logs, Prüfsumme gleich dem Node-Replay.
- `lockstep.spec.ts`: zwei Runner im selben Dokument über zwei `BroadcastChannel`-Objekte gleichen Namens (Delay 3, 1000 Ticks, ein Tick alle 1/60 s). Die Prüfsummen müssen dem Node-Replay gleichen, die Wartezeit pro Tick darf den Delay nicht überschreiten.
- `webrtc.spec.ts` (nur chromium): Seite A (`__wbNetHost`) und Seite B (`__wbNetJoin`) in zwei Browser-Kontexten über den Signaling-Server (`pnpm -F @wobble/server dev`, Port `SIGNAL_PORT`, Standard 3175) und einen DataChannel, 1000 Ticks, Delay 3. Scheitert die lokale Verbindung an mDNS, hilft für diese Spec `--disable-features=WebRtcHideLocalIpsWithMdns`.

Den Port setzt `PORT`, Standard ist 4175.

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
