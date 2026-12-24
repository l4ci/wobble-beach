import { readdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import productionConfig from '../../vite.config';

const here = dirname(fileURLToPath(import.meta.url));
const sizes = Object.fromEntries(readdirSync(resolve(here, 'sounds')).filter(f => f.endsWith('.mp3')).map(f => [f.slice(0, -4), statSync(resolve(here, 'sounds', f)).size]));
/** Builds the listening page on its own; the game's build never sees this folder. */
export default defineConfig({
  root: here, base: './', publicDir: false,
  define: { ...productionConfig.define, __SOUND_SIZES__: JSON.stringify(sizes) }, resolve: productionConfig.resolve,
  build: { target: 'es2022', outDir: resolve(here, 'dist'), emptyOutDir: true, assetsInlineLimit: 0, rollupOptions: { input: [resolve(here, 'index.html'), resolve(here, 'render.html')] } },
});
