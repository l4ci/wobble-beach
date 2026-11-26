<p align="center"><img src="docs/brand/logo.png" alt="Wobble Beach" width="373"></p>

# Wobble Beach

[![API Uptime](https://healthchecks.io/b/2/63da0e6e-aa79-4f83-851f-5a7648d79138.svg)](https://wobble-beach.gg)
[![Game Uptime](https://healthchecks.io/b/2/0087dbc6-b048-41c0-90fc-eb6799488726.svg)](https://wobble-beach.gg)
![Backup](https://healthchecks.io/b/2/a37be5a7-64b5-49db-973f-92e93cc5e297.svg)

Beach-Volleyball im Browser. Läuft als TypeScript/Vite-App. Entstanden aus einer Einzeldatei (`legacy/Wobble Beach.html`), die als Referenz für den visuellen Test erhalten bleibt.

Dieses Repo ist die Quelle für **[wobble-beach.gg](https://wobble-beach.gg)**. Gebaut wird es mit [rota](https://github.com/l4ci/rota): Backlog, Planung und Umsetzung laufen über rota-Skills und parallele Worker, der Zustand liegt in `.rota/`.

## Befehle

```
pnpm dev          # Vite Dev-Server
pnpm build        # Produktions-Build nach dist/
pnpm test         # Vitest (Unit-Tests)
pnpm test:visual  # Playwright: 23 Pixel-Szenarien (Legacy oder Referenzbilder) + Smoke-Spec
pnpm test:visual:refs  # Referenzbilder neu erzeugen (eigener Commit)
pnpm typecheck    # tsc --noEmit
pnpm check        # typecheck + test + build
pnpm gen:golden   # Golden-Fixtures neu erzeugen
pnpm asset:sheet <teil-id>  # Kompakter Kontaktbogen mit Qualitätsprüfung
```

## Inhaltsverzeichnis

- [Dokumentation und Hinweise für Beiträge](docs/README.md)
- [Menüs und Navigation](docs/menus.md)
- [Sprach-URLs, Screen-Routen und geteilte Links](docs/navigation.md)
- [Lokale Replays](docs/replays.md)
- [Steuerung und Neigung](docs/controls.md)
- [Match und Regeln](docs/match.md)
- [Online-Spielfluss und Pausen](docs/online.md)
- [Kosmetik und Stranddekoration](docs/cosmetics.md)
- [Optionale Spielerkonten](docs/accounts.md)
- [Tägliche und wöchentliche Quests](docs/quests.md)
- [Deploy](docs/deploy.md)
- [Kontobetrieb, Mailversand und Wiederherstellung](docs/account-operations.md)
- [Admin-Kennzahlen](docs/admin.md)
- [Entwicklung und Ordnerstruktur](docs/development.md)

## Lizenz

MIT, siehe [LICENSE](LICENSE). Schriften und anderes Material von Dritten behalten ihre eigenen Lizenzen: [docs/licences.md](docs/licences.md).

## Deploy

Die [Deploy-Anleitung](docs/deploy.md) beschreibt Aufbau und Updates auf Eve. Fehlgeschlagene Online-Verbindungsversuche erscheinen als einzelne JSON-Zeilen mit `event: "connect-failure"` im API-Log:

```sh
docker compose -f deploy/docker-compose.yml logs --since 1h api | rg '"event":"connect-failure"'
```

Die Berichte enthalten Fehlergrund, Rolle (`host`, `guest`, `quick`), Dauer in Millisekunden, erreichte ICE-/Gathering-Zustände, lokale und entfernte Kandidatentypen, Build-Hash und grobe Browserfamilie. Sie enthalten keine Adressen, Raumcodes, Konten- oder Gerätekennungen und keinen vollständigen User-Agent. Bei Fehlern im Handshake sind die ICE-Felder leer, weil der bereits geöffnete Link diese Historie nicht bereitstellt.

`POST /api/connect-failures` akzeptiert höchstens 1024 Byte und zehn Berichte pro Minute je API-Instanz. Die globale Quote speichert keine IP- oder Geräte-Schlüssel. Die Route beantwortet den CORS-Preflight und erlaubt jede Herkunft ohne Anmeldedaten, damit Berichte auch von einer anderen Origin ankommen. Ungültige Berichte werden verworfen; ein fehlgeschlagener Versand verändert die Anzeige für den Spieler nicht. Erfolgreiche Verbindungen, Spielstatistiken, Abbrüche durch den Spieler und Wiederverbindungen im laufenden Match werden nicht gemeldet. Jeder fehlgeschlagene automatische Quick-Pairing-Versuch kann einen eigenen Bericht erzeugen.
