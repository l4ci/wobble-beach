# Release Checklist

`/rota-release` asks every `- [ ]` line as a gate before the version step and skips `- [x]` lines. A trailing `(manual)` means it asks even under `autonomy.level: auto`.

The version source is `VERSION` in the repo root (`release.versionFile`). `rota release bump` writes only this file; everything else is listed here.

## Update for every new version

- [ ] `VERSION` holds the new number (written by `rota release bump`; by hand only without rota)
- [ ] `package.json`, `packages/shared/package.json`, `packages/server/package.json`: `version` equals `VERSION` (manual)
- [ ] `CHANGELOG.md` has a section for the version (written by `rota release changelog`)
- [ ] The version's news post exists (#2089 layout): `pnpm news:draft --write` adds its index line to `src/data/news.ts` and writes `src/data/news/<id>.de.json` and `<id>.en.json`; replace `<Zusammenfassung>`/`<summary>` in both headlines, translate the `de` file, one-sentence extract about the version; `tests/visual/news.spec.ts` and the home refs follow (`docs/release.md`). Belongs in the release commit before the tag. Format: `docs/release.md` "News post format" (both languages, checked by `tests/unit/data/news-format.test.ts`); then `pnpm build && node scripts/check-size-budget.mjs --dist dist` (manual)
- [ ] The last PR's merge gate was green (`pnpm check && pnpm test:visual` ran on the release commit; do not rerun)
- [ ] Git tag `vX.Y.Z` on the release commit (`rota release push` pushes tag and branch)
- [ ] GitHub release created (`rota release publish`)
- [ ] Deploy on eve: in `/srv/wobble-beach/repo`, run `deploy/deploy.sh` (rollback tag, pull, migration, health check; never build by hand first, see `docs/deploy.md`, Scripted deployment) so `wobble-beach.gg` shows the new version (manual)
- [ ] Coturn relay checked if the deploy changes `deploy/docker-compose.yml` or the TURN variables in `deploy/.env`: start `--profile turn` and run the reachability test from a machine outside eve (`docs/deploy.md`, TURN section, steps 3 and 5) (manual)

## Milestone

- [ ] The milestone chosen in release step 3 is really done. M01 counts as done only when all three slices (local lockstep, WebRTC/signaling, quick match/export) have landed; otherwise do not point `--milestone` at M01 (manual)
