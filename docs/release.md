# Release checklist

Releases run through `/rota-release`: version bump, `CHANGELOG.md` section, tag. The news post is a manual step in between.

1. Run `/rota-release` up to the point where the new `## vX.Y.Z — YYYY-MM-DD` section is in `CHANGELOG.md`. Do not commit or tag yet.
2. Run `pnpm news:draft`. It prints the post's index line and its two text files for the newest section and touches no files.
3. Check the draft. Security, server, API, deploy and database bullets collapse into one generic line ("Security, performance and server optimisations."). A release without such work gets no such line. News never details security or server work. Edit the draft if a user-facing bullet got collapsed by a keyword (see `INTERNAL_KEYWORDS` in `scripts/news-draft-lib.mjs`).
4. Run `pnpm news:draft --write`. It inserts the index line before `/* news:draft-insert */` in `src/data/news.ts` and writes `src/data/news/<id>.de.json` and `<id>.en.json`. The script refuses a duplicate id, an existing text file or a missing marker.
5. In both text files, replace the placeholder in the headline (`<summary>` in the English file, `<Zusammenfassung>` in the German one). Translate `<id>.de.json` (the draft copies the English bullets) and remove the `// TODO: translate` comment from the index line. Keep the post short: a few bullets and one sentence for the extract. Follow the format below. The game fetches a text file only when its post is shown, in the page language (#2089); `tests/unit/data/news.test.ts` fails when the index lists a language without its file.
6. Run `pnpm check`.
7. A release that contains a new `EVENT_SWITCH_MS` (`packages/shared/src/weekly-event.ts`) must be live before that Monday 00:00 UTC. Later, the event changes in the middle of a week and quest boards already drawn for that week stop reading. If the release slips past it, move the constant to a later Monday first (one line, with the pins in `tests/unit/config/weekly-event-modes.test.ts`).
8. Commit `src/data/news.ts` and the two text files together with the release commit, then tag.

## News post format

Every version post (not `hello-world`) follows one format, in both languages. `tests/unit/data/news-format.test.ts` checks it.

- Headline: `Version X.Y.Z: <short summary of what is new>`. No date in the headline; the date is the entry's `date` field. No trailing dot.
- Extract: one sentence.
- Body: sections `## New`, `## Improved`, `## Fixed` in this order (DE: `## Neu`, `## Verbessert`, `## Behoben`). Leave out an empty section.
- Only a release that has security, performance or server work gets the line "Security, performance and server optimisations." (DE: "Sicherheit, Performance und Server-Optimierungen."), as the last Fixed bullet. Without such work, leave it out. The same holds for `CHANGELOG.md` and the GitHub release. Never detail security or server work there.
- Source layout: `de` before `en`; `body` is a list of lines joined with `'\n'`.
