<a id="lizenzen"></a>
# Licences

<a id="eigener-code-und-eigene-assets"></a>
## Original code and assets

Original code/assets use MIT (`LICENSE`). Audio is synthesized at runtime (`src/audio/`); no audio files are bundled.

<a id="länderflaggen"></a>
## Country flags

The 33 country flags plus neutral flag come from [lipis/flag-icons](https://github.com/lipis/flag-icons/tree/ac7e0eb3259eb62aa6100c435607e2fe03896a97/flags/4x3), commit `ac7e0eb3259eb62aa6100c435607e2fe03896a97`, `flags/4x3/<code>.svg`. Unmodified SVG strings in `src/render/icons/flag-registry.ts` require no package dependency or runtime fetch. Separate DOM `<img>` Data-URIs and once-decoded Canvas-HUD images prevent SVG-ID collisions (`flag-icons-de`, `kr-a`, etc.).

MIT, Copyright (c) 2013 Panayiotis Lipiridis; full notice: `src/ui/components/FLAG-ICONS-LICENSE.txt`. Minification strips the module's `@license` comment, so `wobble-third-party-notices` in `vite.config.ts` ships `licenses/flag-icons.txt`, checked by `tests/deploy/third-party-notices.mjs` in `pnpm test:deploy`. Visible attribution is not required.

<a id="material-von-dritten-nicht-mit"></a>
## Third-party material (non-MIT)

Luckiest Guy uses Apache License 2.0; Fredoka uses SIL Open Font License 1.1. Both are self-hosted with licence texts since PR #907 (`index.html` preloads); see [font files and provenance](../src/styles/fonts/README.md). Copies in `tests/visual/fonts/` use the same licences.

## `legacy/`

Frozen; never edit. It references the same fonts without its own notice. MIT covers code; font licences remain as above.

<a id="abhängigkeiten"></a>
## Dependencies

`pnpm check:licences` (in `pnpm check`) reads `pnpm licenses list --prod --json`, rejecting licences outside `scripts/check-licences.mjs`: MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, CC0-1.0, BlueOak-1.0.0, Unlicense, Python-2.0, MIT-0. Current licences: MIT, ISC, Apache-2.0, BSD-3-Clause, MIT-0 (nodemailer).

The root invocation covers production dependencies, including transitives, of root, `packages/server`, `packages/shared`; no `-r` needed. The client bundles no third-party library; the server image bundles original code and loads `dependencies` at runtime. Development/test tools (e.g. `axe-core`, MPL-2.0) are excluded; MPL-2.0 is not allowlisted. Libraries Vite bundles into `dist/` must be `dependencies` to receive checks.
