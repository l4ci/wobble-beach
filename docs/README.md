# Documentation

[Setup and commands](../README.md)

## Topics

- [Menus](menus.md)
- [Language URLs, routes and shared links](navigation.md)
- [Replays](replays.md)
- [Controls and tilt](controls.md)
- [Matches](match.md)
- [Online play](online.md)
- [Cosmetics](cosmetics.md)
- [Optional accounts](accounts.md)
- [Daily and weekly quests](quests.md)
- [Deployment](deploy.md)
- [Releases and news drafts](release.md)
- [Account operations, mail and recovery](account-operations.md)
- [Admin metrics](admin.md)
- [Development](development.md)
- [UI library](ui-library.md) with [artwork](ui-library.md#finding-artwork-and-audio) and [sounds](ui-library.md#sound-library)
- [Translation glossary](i18n-glossary.md)
- [Licences](licences.md)
- [Online latency](online-latency.md)
- [Frame pacing](frame-pacing.md)
- [Stats sync and claim gold](stats-sync.md)

## References

- Binding module rules: [AGENTS.md](../AGENTS.md), enforced by the [architecture test](../tests/unit/architecture/import-direction.test.ts)
- Generated mechanics (`pnpm gen:docs`): [mechanics/](mechanics/)
- Architecture and exceptions: [architecture.md](architecture.md)
- Design drafts: [design/](design/README.md)
- Open work: [GitHub issues](https://github.com/l4ci/wobble-beach/issues)

## Contributing behavior notes

Update the relevant topic, rather than the project README. Group related rules by subject, never issue or PR. Put code organization in [development](development.md), runbooks in [deployment](deploy.md) or [account operations](account-operations.md).

Link new topics here and in the [project README](../README.md); check relative links from the new path.

`docs/mechanics/` is generator-owned: change source values/rules, then run `pnpm gen:docs`. The generator owns every Markdown file there. Put handwritten explanations on topic pages.
