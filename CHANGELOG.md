# Changelog

## v0.2.0 — 2026-11-02

Erste getaggte Version: Wobble Beach als TypeScript-Spiel mit Fortschrittssystem, Sync-Grundlage und überarbeiteter Steuerung.

### Spiel
- Ball-Basisradius 28 statt 24, Blobs 5 % schneller, Sprungimpuls wieder wie im Original (−14.2); 8 weitere Ballstile und 12 weitere Spielerfarben aus der neuesten Legacy-Fassung.
- Gehaltene Sprungtaste springt nach jeder Landung erneut; pro Punkt ein einzelner Pfiff, der dreiteilige Abpfiff nur bei Satz- und Spielende.
- Gamepad als Eingabequelle; Touch-Einstellung „Sprung per Touch“ (Standard „Extra-Taste“, neu „Stick nach oben“); 2-Spieler-Modus auf Telefonen ohne zweites Eingabegerät gesperrt; automatische Pause bei Fokusverlust.
- Reaktionen am Strand: Seehund-Schnauben, Sandburg reagiert auf Landungen, Punktreaktionen blenden nach 85 Frames aus.

### Fortschritt und Wirtschaft
- Gold und XP nach jedem Spiel, Level im Profil, im HUD und als Badge im Menü; Level-Ring, Profil-Kopfzeile und Belohnungskarte am Spielende.
- Inventar als Umkleide mit Kamerazoom, Shop mit Kauf gegen Gold, Item-Katalog mit Farbvarianten, neue Slots für Haar und Mund, sechs Hüte (Zweispitz, Krone, Piratenhut, Fahrradhelm, Soldatenhelm, Zauberhut).
- XP-Balance: erste Partien zahlen mehr, Best-of-3 zahlt pro Satz mit Serienbonus.
- Puristen-Modus (Standard aus) blendet Skins, Shop, Inventar, XP, Level und Erfolge lokal aus; Hilfe-Tooltip in den Einstellungen.

### Profile und Speicher
- Profil-Identität und Statistik liegen in getrennten Speichern (`bv.identities`, `bv.stats.<id>`); alte Speicherstände werden beim ersten Laden automatisch übernommen, die alten Schlüssel bleiben unverändert liegen. Fehlendes Inventar und fehlende Gold/XP-Werte werden mit Defaults ergänzt.
- Sync-Grundlage: Server- und Shared-Workspace mit Sync-Protokoll, Postgres-DocStore mit Limits, `SyncingRepository` mit Outbox, Backoff, Last-Write-Wins, Erst-Seed und Cross-Tab-Sicherheit. Der ausgelieferte Client speichert weiterhin nur lokal; die Verdrahtung kommt mit dem Account-Linking (#10).

### Menü und Oberfläche
- Game-Over-Overlay, Pause-Beschriftung „Verlassen“, Overlay-Scrolling mit fixiertem Kopf, Touch-Hinweis auf dem Game-Over-Screen ausgeblendet.
- Credits neu (Arcade Volleyball 1987 als Inspiration), Menütexte „Lokaler Multiplayer“ und „Lokales Turnier“, zentrierte Versionszeile, Credits-Link als Textlink.

### Technik
- Pixel-Suite mit eigenem Server und Port, WebKit als zweites Playwright-Projekt, Golden-Fixtures für Bot-Partien, Mechanik-Doku unter `docs/mechanics` mit Drift-Check (bricht `pnpm check` bei Abweichung).
- Import-Richtung und browserfreie Schichten durch Architektur-Tests gesichert; Sim typisiert mit `noUncheckedIndexedAccess`.
- Static-Deploy des Clients per Docker Compose und Caddy (`deploy/.env` aus `deploy/.env.example`, `SITE_ADDRESS`); Server braucht `DATABASE_URL` und legt seine Tabellen beim Start selbst an. `VERSION` ist die Quelle der Versionsnummer, Release-Checkliste in `.rota/RELEASE.md`.

### Stats
384 commits, 430 files changed, +27162 −31 lines

