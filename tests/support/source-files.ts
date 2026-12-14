import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** The client source root the architecture and i18n scans read. */
export const SRC = join(process.cwd(), 'src');

/** Every file under `dir` (recursive) whose path matches `match`; TypeScript sources by default. */
export function sourceFiles(dir: string, match: RegExp = /\.ts$/): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? sourceFiles(p, match) : match.test(p) ? [p] : [];
  });
}
