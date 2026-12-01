// Prints one esbuild --alias argument per line for every @wobble/shared export of the tree at argv[2].
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function sharedAliases(root) {
  const dir = resolve(root, 'packages/shared');
  const { exports } = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
  return Object.entries(exports).map(([key, file]) => {
    const name = key === '.' ? '@wobble/shared' : `@wobble/shared/${key.slice(2)}`;
    return `--alias:${name}=${resolve(dir, file)}`;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(sharedAliases(process.argv[2]).join('\n'));
}
