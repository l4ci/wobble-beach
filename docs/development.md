# Entwicklung und Ordnerstruktur

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

## Ordnerstruktur

```
index.html                 <head>, <canvas>, Mount-Punkte, <script type="module">
src/main.ts                Einstiegspunkt, ruft app/ auf
src/config/                Konstanten, Schwierigkeit, Regeln
src/data/                  Farben, Namen, Sprüche, Länder, Erfolge
src/sim/                   deterministische Simulation (Blob, Ball, Kollision, Regeln, Match, Bot)
src/storage/               SaveRepository, localStorage, Memory, Codecs (Migration und Normalisierung liegen in `*-codec.ts`, es gibt kein eigenes Migrationsmodul)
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

## WebRTC-Engine-Test

`pnpm test:engines` prüft unter anderem zwei Browser-Kontexte über WebRTC gegen ein Node-Replay. Beide Peers müssen alle Ticks ohne Desync beenden und exakt die Node-Checksumme erreichen. Als ICE-Pair-Typen sind `host` und `srflx` erlaubt; andere Typen, einschließlich TURN (`relay`), schlagen mit dem erkannten Typ in der Fehlermeldung fehl.

Der Engine-Harness übergibt weiterhin eine eigene STUN-only-Liste an `connectPeer`; seine `host`-/`srflx`-Assertions bleiben unverändert. Die App lädt vor jedem Online-Verbindungsversuch `/api/ice` (höchstens 2000 ms), mit statischem STUN-Fallback. TURN-Credentials werden nur von der API erzeugt, nie als Client-Konstanten. Lokale Konfiguration und externe Reichweitentests stehen unter [TURN relay](deploy.md#turn-relay).
