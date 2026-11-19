import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Alias } from 'vite';

/**
 * Worktrees share one `node_modules`, so a package link or a cache folder in it can lead a run into another
 * checkout (#1220). Every Vite and Vitest config takes both from here, anchored to the checkout that holds this file.
 */
export const checkoutRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Vitest's module cache, inside the checkout (gitignored). The default sits in the shared `node_modules`. */
export const vitestCachePath = resolve(checkoutRoot, '.vitest-cache');

const sharedDir = resolve(checkoutRoot, 'packages/shared');
const sharedExports = (JSON.parse(readFileSync(resolve(sharedDir, 'package.json'), 'utf8')) as { exports: Record<string, string> }).exports;

/**
 * `@wobble/shared` and each subpath of its `exports` map, pointed at this checkout's sources instead of wherever the
 * `node_modules/@wobble/shared` link goes. The lookahead keeps a query such as `?url` working.
 */
export const sharedAliases: Alias[] = Object.entries(sharedExports).map(([subpath, file]) => ({
  find: new RegExp(`^@wobble/shared${subpath.slice(1)}(?=\\?|$)`),
  replacement: resolve(sharedDir, file),
}));
