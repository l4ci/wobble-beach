# Sound preview (#2875)

A page that plays a new sound style next to today's sounds. It is a preview: the game does not import anything from here.

- `src/today.ts` calls the game's own sound functions with a stand-in clock and output, so "today" is never a copy.
- `src/recipes.ts` holds the new style: recordings plus small pitch bends and a synthetic "rubber" tone.
- `src/scenes.json` holds the event times. The match scenes are cut from bot matches of the real simulation (`scripts/record-scenes.ts`). The menu visit and the six equal hits are written by hand.
- `sounds/` holds the MP3 files, `src/layers.json` which recordings each one contains, `src/credits.json` their source, author and licence.
- `src/levels.json` holds one level correction per sound, `src/measured.json` the values that the page shows.

## Use

```
pnpm exec vite build -c tools/sound-preview/vite.config.ts
node tools/sound-preview/scripts/serve.mjs 20275        # http://127.0.0.1:20275/
node tools/sound-preview/scripts/check-page.mjs http://127.0.0.1:20275/ <folder for screenshots>
tools/sound-preview/scripts/all.sh <folder for WAV files> [--fit]   # build, render offline, measure; needs Python with numpy
```

`scripts/build-sounds.py <source folder> <output folder>` bakes the MP3 files (needs numpy and ffmpeg). The original recordings are not in the repo. `src/credits.json` names the page of each, and the commit for the packs on GitHub.
