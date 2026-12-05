# Entwicklung und Ordnerstruktur

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

## Ordnerstruktur

```
index.html                 <head>, <canvas>, Mount-Punkte, <script type="module">
src/main.ts                Einstiegspunkt, ruft app/ auf
src/config/                Konstanten, Schwierigkeit, Regeln
src/data/                  Farben, Namen, Sprüche, Länder, Erfolge
src/sim/                   deterministische Simulation (Blob, Ball, Kollision, Regeln, Match, Bot)
src/storage/               SaveRepository, localStorage, Memory, Codecs und reine Upgrade-Funktionen
src/tournament/            Turniermodell, Bracket, Records
src/profile/               Profilmodell, Erfolge, Statistik
src/audio/                 AudioContext, SFX
src/fx/                    Partikel, Konfetti, Wolken, Gimmicks
src/render/                Canvas-Rendering (View, Hintergrund, Netz, Blob, Ball, HUD, Text)
src/input/                 Tastatur, Zeiger, Touch-Sticks, Geräte
src/ui/                    Router, Tastaturnavigation, Komponenten, Screens
src/game/                  App-Zustand, Session, Loop, Effekt-Brücke
src/app/                   Verdrahtung und Bootstrap
src/styles/                CSS, aus dem Original geschnitten
tests/unit/                Vitest: Sim, Regeln, Bot, Storage, UI, Architektur
tests/visual/              Playwright: Pixel-Vergleich legacy vs. build, Smoke-Spec
tests/fixtures/            Golden-Fixtures und Skripte zu ihrer Erzeugung
legacy/                    Originaldatei (eingefroren, Referenz)
```

`storage/profile-codec.ts` delegiert die Equipment-Normalisierung und die Auswahl alter Profil-Upgrades an `storage/profile-upgrades.ts`: Besitz aus alten Skins, historische Ballauswahl und Farbfreigaben werden dort ohne Schreibzugriffe verarbeitet. Die Repositories behalten ihre Schreib- und Wiederholungslogik; der Sync schreibt Upgrades weiterhin über seinen abgesicherten Outbox-Pfad. Die Gerätezuordnung bleibt separat in `storage/input-migration.ts`.

Die [Stats-Sync-Architektur](stats-sync.md) beschreibt die deklarativen Feldregeln und die getrennte Gold-Abrechnung für zusammengeführte Gast-Erfolgsansprüche. Konten bleiben beim Server-Ledger.

`createAppState` erhält `rng` und `createFxState` als Abhängigkeiten. `src/app/host.ts` übergibt die Factory aus `src/fx/state.ts`; `game/` importiert keine Effektlogik. Die gemeinsamen Zustandsverträge liegen in `src/config/fx-state.ts` und `src/config/gimmick-state.ts`. Bestehende Typimporte aus `fx/` bleiben über Re-Exports gültig.

`src/config/online-result.ts` klassifiziert beendete Online-Matches für Ergebnis-Board und Belohnungsserie gemeinsam. Vorrang haben Abgang, AFK-Ergebnis und Pausenaufgabe; der Sieger auf dem Feld zählt nur mit dem Endgrund `over`. Nur dieses ausgespielte Ergebnis wiederholt Satzstand und Statistik im Board. Ein neuer `OnlineEndReason` muss in der vollständigen Fallunterscheidung eingeordnet werden, sonst schlägt die Typprüfung fehl.

## Größenbudget des ersten Ladens

`node scripts/check-size-budget.mjs` prüft einen vorhandenen Produktionsbuild in `dist/`; `--dist <Ordner>` wählt einen anderen Build. Das Gate führt den Check direkt nach seinem isolierten Produktionsbuild aus und baut dafür kein zweites Mal. Testbuilds mit `WB_DEBUG_HOOK=1` werden abgelehnt.

Der Build schreibt `.vite/first-load.json` aus demselben Importgraphen wie die HTML-Preloads. Geprüft wird ein erster Besuch ohne gespeicherte Einstellungen: jede Browser-Sprache am Root sowie jede Kombination aus Browser-Sprache und Sprach-URL. Die Liste enthält HTML, Einstieg, Bootstrap und Wiring mit statischen Importen, die beim Start geladenen Sprachtabellen einschließlich Fallbacks, CSS dieser Chunks und explizite HTML-Preloads. Der Check zählt außerdem alle lokalen CSS-Ressourcen als Obergrenze, einschließlich der Font-Subsets, die je nach angezeigten Zeichen geladen werden. Jede Datei zählt einmal, jede Sprachvariante einzeln; später dynamisch geladene Chunks zählen nicht. Er komprimiert jede Datei separat mit gzip Stufe 9 und vergleicht die Summe mit `gzipBytes` in `build/first-load-budget.json` (Byte, kein KiB).

Bei einer Überschreitung nennt der Check die betroffene Seite und alle Dateien mit ihren gzip-Größen. Ein bewusst höheres Budget braucht eine geprüfte Änderung von `gzipBytes` in derselben Budgetdatei und einen Commit; Referenzbilder werden dafür nicht erneuert.

## Zeichenrate und feste Ticks

Die Schleife in `src/game/loop.ts` trennt Canvas-Paints vom festen Tick-Takt. Die Auswahl im Bootstrap liest den aktuellen Zustand nach den Ticks. Entscheidung zu [#1879](https://github.com/l4ci/wobble-beach/issues/1879):

| Zustand | Zeichenrate | Grund |
| --- | --- | --- |
| Pausiertes Match, auch lokale und entfernte Online-Pause | 30 Hz | Wolken und Stranddekoration bewegen sich weiter; die volle Displayrate ist dafür unnötig. |
| Spielende, auch beendete Online-Sitzung | 30 Hz | Konfetti und Dekoration bleiben animiert. |
| Vollständig von einem undurchsichtigen Screen verdeckte Canvas | Szenen-Takt beibehalten, keine zusätzliche Verdeckungs-Erkennung | Aktuell gibt es diesen Zustand nicht: Menü-Karten und Spiel-Boards haben durchscheinende Scrims, auch das Turnier-Board. Sie dürfen nicht als vollständig verdeckt gelten. |
| Ruhendes Menü | Bestehende Kappung aus #827 beibehalten | Die sichtbare Strandfigur und Dekoration bleiben flüssig: 12 ms Mindestabstand, etwa 60 Hz bei 60/120-Hz-Displays und 72 Hz bei 144 Hz. |
| Laufendes Spiel, Wiederverbinden und Replay | Bestehenden Takt beibehalten | Diese Änderung senkt nur die Zeichenrate ruhender Match-Zustände. |

Die 30-Hz-Planung behält den Zeitrest zwischen Paints, damit sie auch auf 144-Hz-Displays im Mittel 30 Hz erreicht. Bei einem Taktwechsel wird sofort gezeichnet; Tick-Akkumulator und Interpolation werden nicht zurückgesetzt. Ticks (60 Hz mal Geschwindigkeitsfaktor), übrige Frame-Arbeit und `afterFrame` laufen weiter. Die eingefrorene Testuhr umgeht jede Paint-Kappung und zeichnet weiterhin jeden ihrer Ticks mit Alpha 1. Die Pixel-Referenzen bleiben unverändert. Eine Akkulaufzeit auf echten Geräten ist damit nicht gemessen.

## Soak-Test für Räume und Signalling

`pnpm -F @wobble/server soak` startet einen lokalen Server auf einem freien Loopback-Port (nie einen bereitgestellten) und treibt ihn mit echten WebSocket-Clients: saubere und abrupte Trennungen, Wiederverbinden mit Sitz-Token, Quick Match, verlassene Räume und ein Peer, der keine Pings beantwortet. Die Uhr des Servers ist eine Fake-Uhr (`signal: { now, idleMs, pingMs }`), damit Ablauf und Sitzreservierung (60 s) in Sekunden laufen. Er gehört nicht zu `pnpm check` und nicht zum Standard-Gate. Umgebung: `SOAK_SECONDS` (120), `SOAK_SLOTS` (100 parallele Slots; deutlich mehr erschöpft lokale Ports), `SOAK_HEAP_MB` (64).

Bestanden, wenn nach dem Ende der Last gilt: kein in der Last vergebener Code ist noch beitretbar (keine Raum- und keine Sitzreservierungs-Lecks); der Server zählt 0 Verbindungen; alle von der App gestarteten Intervalle sind nach `app.close()` gelöscht; der Heap wächst seit Ende der ersten Runde um höchstens `SOAK_HEAP_MB` (nur mit `--expose-gc`, das Skript setzt es); es gab keine unbehandelten Fehler und kein Szenario scheiterte. Sonst Exit-Code 1.

Die kurze, deterministische Variante `packages/server/test/signal-soak.test.ts` (wenige Sekunden, ohne Heap-Prüfung) läuft in der normalen Server-Testsuite.

## WebRTC-Engine-Test

`pnpm test:engines` prüft unter anderem zwei Browser-Kontexte über WebRTC gegen ein Node-Replay. Beide Peers müssen alle Ticks ohne Desync beenden und exakt die Node-Checksumme erreichen. Als ICE-Pair-Typen sind `host` und `srflx` erlaubt; andere Typen, einschließlich TURN (`relay`), schlagen mit dem erkannten Typ in der Fehlermeldung fehl.

Der Engine-Harness übergibt weiterhin eine eigene STUN-only-Liste an `connectPeer`; seine `host`-/`srflx`-Assertions bleiben unverändert. Die App verwendet ihre statische STUN-Liste. Das Pairing bleibt credential-frei; der Client sendet erst ein `ready`-Signal ohne RTC-Instanz und danach `turn`. Der Server muss dieses Signal an den belegten Gegensitz weitergeleitet haben, bevor er die frühe TURN-Ausgabe autorisiert. Ohne diesen Handshake-Start muss die Paarung mindestens zehn Sekunden bestehen. `/api/ice` liefert ausschließlich STUN. Initiale Verbindungen und Reconnects mit weniger als 150 Sekunden Restlaufzeit warten innerhalb ihrer Verbindungsfrist höchstens 2000 ms auf die korrelierte `turn`-Antwort; Signale bleiben währenddessen gepuffert. Bei leerem Credential-Pool, erreichtem Adressbudget oder einem vom Browser gemeldeten TURN-Quotenfehler 486 erscheint ein Hinweis und der Client verbindet weiter über STUN. TURN-Credentials werden nur vom Server erzeugt, nie als Client-Konstanten. Lokale Konfiguration und externe Reichweitentests stehen unter [TURN relay](deploy.md#turn-relay).

Der zusätzliche [lokale TURN-Browsernachweis](../tests/turn-local/README.md) verwendet einen isolierten Docker-coturn und die echten Signaling-/WebRTC-Module. Er erzwingt Relay-ICE, prüft Credentials erst nach dem Pairing und überträgt Ping/Pong über den DataChannel. Er gehört nicht zum normalen Cross-Engine-Lauf.
