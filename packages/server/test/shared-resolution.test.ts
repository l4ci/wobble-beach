/// <reference types="vite/client" />
import { realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import sharedUrl from '@wobble/shared?url';
import protocolUrl from '@wobble/shared/protocol?url';

const checkout = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
const serverRoot = join(checkout, 'packages/server');

/** Vite serves a file inside the project root as `/rel/path` and one outside it as `/@fs/abs/path`. */
const onDisk = (url: string): string =>
  realpathSync(url.startsWith('/@fs/') ? decodeURIComponent(url.slice(4)) : join(serverRoot, decodeURIComponent(url)));

// Worktrees share one node_modules, and its @wobble/shared link leads into one of them (#1220).
it.each([['@wobble/shared', sharedUrl], ['@wobble/shared/protocol', protocolUrl]])('%s resolves inside this checkout', (_name, url) => {
  expect(onDisk(url).startsWith(checkout + sep)).toBe(true);
});
