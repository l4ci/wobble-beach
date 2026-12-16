import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Candidate } from './types';

/** Current-source roots the AST scan covers. Shared icon registries are scanned; other render and style roots are not. */
export const SOURCE_ROOTS = [
  'src/render/icons', 'index.html', 'src/app/boot-error.ts', 'src/input/stick.ts', 'src/ui',
  'src/data', 'src/config/balls.ts', 'src/config/online-view.ts', 'src/config/sky.ts', 'src/profile/input-selection.ts', 'src/storage/replay-codec.ts',
  'packages/shared/src/protocol/countries.ts',
] as const;

function* walk(root: string, path: string): Generator<string> {
  if (statSync(join(root, path)).isDirectory()) {
    for (const name of readdirSync(join(root, path)).sort()) yield* walk(root, `${path}/${name}`);
  } else if (/\.(ts|html)$/.test(path) && !path.endsWith('.d.ts')) yield path;
}

/** The scanner is injected: this module stays importable under the root tsconfig, while Node scripts need `.ts` specifiers. */
export function discover(root: string, scanCandidates: (file: string, text: string) => Candidate[]): Candidate[] {
  return SOURCE_ROOTS.flatMap(source => [...walk(root, source)].flatMap(file => {
    const candidates = scanCandidates(file, readFileSync(join(root, file), 'utf8'));
    // A text-only factory (or a new helper) must not disappear just because it has no scanned controls.
    if (/^src\/ui\/(screens|components)\//.test(file)) {
      candidates.unshift({ key: `${file}#ui-module`, kind: 'ui-module', file, label: 'screen/component module' });
    }
    return candidates;
  }));
}
