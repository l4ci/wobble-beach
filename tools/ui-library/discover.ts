import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { scanCandidates } from './scan.ts';
import type { Candidate } from './types';

/** Current-source roots the AST scan covers. Render, data and style roots join in later tasks. */
export const SOURCE_ROOTS = ['index.html', 'src/app/boot-error.ts', 'src/input/stick.ts', 'src/ui'] as const;

function* walk(root: string, path: string): Generator<string> {
  if (statSync(join(root, path)).isDirectory()) {
    for (const name of readdirSync(join(root, path)).sort()) yield* walk(root, `${path}/${name}`);
  } else if (/\.(ts|html)$/.test(path) && !path.endsWith('.d.ts')) yield path;
}

export function discover(root: string): Candidate[] {
  return SOURCE_ROOTS.flatMap(source => [...walk(root, source)].flatMap(file => scanCandidates(file, readFileSync(join(root, file), 'utf8'))));
}
