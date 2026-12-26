# Licences

## Original code and assets

Original code/assets use MIT (`LICENSE`). Most sound effects are synthesized at runtime (`src/audio/`). The bundled audio files are the sound recordings and the menu music below.

## Country flags

The 33 country flags plus neutral flag come from [lipis/flag-icons](https://github.com/lipis/flag-icons/tree/ac7e0eb3259eb62aa6100c435607e2fe03896a97/flags/4x3), commit `ac7e0eb3259eb62aa6100c435607e2fe03896a97`, `flags/4x3/<code>.svg`. Unmodified SVG strings in `src/render/icons/flag-registry.ts` require no package dependency or runtime fetch. Separate DOM `<img>` Data-URIs and once-decoded Canvas-HUD images prevent SVG-ID collisions (`flag-icons-de`, `kr-a`, etc.).

MIT, Copyright (c) 2013 Panayiotis Lipiridis; full notice: `src/ui/components/FLAG-ICONS-LICENSE.txt`. Minification strips the module's `@license` comment, so `wobble-third-party-notices` in `vite.config.ts` ships `licenses/flag-icons.txt`, checked by `tests/deploy/third-party-notices.mjs` in `pnpm test:deploy`. Visible attribution is not required.

## Third-party material (non-MIT)

Luckiest Guy uses Apache License 2.0; Fredoka uses SIL Open Font License 1.1. Both are self-hosted with licence texts since PR #907 (`index.html` preloads); see [font files and provenance](../src/styles/fonts/README.md). Copies in `tests/visual/fonts/` use the same licences.

## Sound recordings

`src/audio/sounds/**/*.mp3` are mixes of recordings by Versilian Studios LLC (Versilian Community Sample Library), Kenney (Impact Sounds, RPG Audio, Casino Audio, Interface Sounds), authors on Wikimedia Commons and the National Park Service (#2877, #2878, #2879, #2880). One recording needs a credit: `cheer-big-1.mp3` and `beds/bed-stadium.mp3` are cut and filtered from [Football Austria vs. Sweden](https://commons.wikimedia.org/wiki/File:WWS_FootballAustriavs.Sweden.ogg) by Work With Sounds / Torsten Nilsson, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The credits screen in the game names it (`src/ui/screens/credits.ts`); keep that line as long as one of the two files ships. The others are CC0 1.0 or public domain. Source, commit and licence of each pack: [`src/audio/sounds/README.md`](../src/audio/sounds/README.md), `credits.json` and `layers.json` beside it.

## Menu music

`src/audio/music/beach.mp3` is "Beach" by Marco Conti (velariomusic) from Pixabay, track 587540, under the [Pixabay Content License](https://pixabay.com/service/license-summary/). It is not MIT. The repo holds only the re-encoded file the game plays, never the original download, and nothing offers it as a download. The Credits screen names the author and Pixabay (#2315). Source, encoding and rules: [`src/audio/music/README.md`](../src/audio/music/README.md).

## `legacy/`

Frozen; never edit. It references the same fonts without its own notice. MIT covers code; font licences remain as above.

## Dependencies

`pnpm check:licences` (in `pnpm check`) reads `pnpm licenses list --prod --json`, rejecting licences outside `scripts/check-licences.mjs`: MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, CC0-1.0, BlueOak-1.0.0, Unlicense, Python-2.0, MIT-0. Current licences: MIT, ISC, BSD-3-Clause, MIT-0 (nodemailer).

The root invocation covers production dependencies, including transitives, of root, `packages/server`, `packages/shared`; no `-r` needed. The client bundles no third-party library; the server image bundles original code and loads `dependencies` at runtime. Development/test tools (e.g. `axe-core`, MPL-2.0) are excluded; MPL-2.0 is not allowlisted. Libraries Vite bundles into `dist/` must be `dependencies` to receive checks.
