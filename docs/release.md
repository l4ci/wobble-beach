# Release checklist

Releases run through `/rota-release`: version bump, `CHANGELOG.md` section, tag. The news post is a manual step in between.

1. Run `/rota-release` up to the point where the new `## vX.Y.Z — YYYY-MM-DD` section is in `CHANGELOG.md`. Do not commit or tag yet.
2. Run `pnpm news:draft`. It prints a TypeScript entry for the newest section and touches no files.
3. Check the draft. Security, server, API, deploy and database bullets collapse into one generic line ("Security, performance and server optimisations."). News never details security or server work. Edit the draft if a user-facing bullet got collapsed by a keyword (see `INTERNAL_KEYWORDS` in `scripts/news-draft-lib.mjs`).
4. Run `pnpm news:draft --write` to insert the entry before `/* news:draft-insert */` in `src/data/news.ts`, or paste it there by hand. The script refuses a duplicate id or a missing marker.
5. In `src/data/news.ts`, translate the `de` block and remove the `// TODO: translate` comment. Keep the post short: a few bullets and one sentence for the extract.
6. At the first release after the news panel lands, also set the `date` of the `hello-world` post in `src/data/news.ts` to that release date. Its 7-day unread window starts from that date.
7. Run `pnpm check`.
8. Commit `src/data/news.ts` together with the release commit, then tag.
