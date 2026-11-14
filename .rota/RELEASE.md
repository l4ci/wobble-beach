# Release Checklist

Jede `- [ ]`-Zeile ist ein Gate, das `/rota-release` vor dem Versionsschritt abfragt. `- [x]`-Zeilen werden übersprungen. `(manual)` am Ende heißt: auch unter `autonomy.level: auto` wird nachgefragt.

Quelle der Version ist `VERSION` im Repo-Root (`release.versionFile`). `rota release bump` schreibt nur diese Datei; alles andere steht hier.

## Bei jeder neuen Version aktualisieren

- [ ] `VERSION` trägt die neue Nummer (schreibt `rota release bump`; von Hand nur ohne rota)
- [ ] `package.json`, `packages/shared/package.json`, `packages/server/package.json`: `version` gleich `VERSION` (manual)
- [ ] `CHANGELOG.md` hat einen Abschnitt für die Version (schreibt `rota release changelog`)
- [ ] `src/data/news.ts` trägt den News-Post der Version: `pnpm news:draft --write`, `<Zusammenfassung>`/`<summary>` in beiden Überschriften ersetzen, `de`-Block übersetzen, Extract als ein Satz zur Version; beim ersten Release nach dem News-Panel auch das `date` von `hello-world` setzen; `tests/visual/news.spec.ts` und die Home-Refs folgen (`docs/release.md`). Gehört in den Release-Commit vor dem Tag. Formatregel (beide Sprachen, `tests/unit/data/news-format.test.ts` prüft sie): Überschrift `Version X.Y.Z: <kurze Zusammenfassung>` ohne Datum (das Datum ist das Feld `date`); Extract ein Satz; Abschnitte `## Neu`/`## Verbessert`/`## Behoben` (EN `## New`/`## Improved`/`## Fixed`) in dieser Reihenfolge, leere weglassen; letzter Behoben-Punkt ist die generische Sicherheits-/Server-Zeile; `de` vor `en`, `body` als Zeilenliste (manual)
- [ ] Merge-Gate der letzten PR war grün (`pnpm check && pnpm test:visual` liefen auf dem Release-Commit; nicht erneut laufen lassen)
- [ ] Git-Tag `vX.Y.Z` auf dem Release-Commit (`rota release push` schiebt Tag und Branch)
- [ ] GitHub-Release angelegt (`rota release publish`)
- [ ] Deploy auf eve: `docker compose` in `/srv/wobble-beach` neu bauen, damit `wobble-beach.gg` die neue Version zeigt (manual)
- [ ] Coturn-Relay geprüft, wenn der Deploy `deploy/docker-compose.yml` oder die TURN-Variablen in `deploy/.env` ändert: `--profile turn` starten und den Reichweitentest von einem Rechner außerhalb Eves ausführen (`docs/deploy.md`, TURN-Abschnitt, Schritte 3 und 5) (manual)

## Milestone

- [ ] Der vom Release-Schritt 3 gewählte Milestone ist wirklich fertig. M01 gilt erst als fertig, wenn alle drei Scheiben (Lockstep lokal, WebRTC/Signaling, Quick-Match/Export) gelandet sind; sonst `--milestone` nicht auf M01 zeigen lassen (manual)
