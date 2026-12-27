import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';

/**
 * Doubles for external commands of a bash script, given as the body of a shell function. Written once per test file.
 * A body ends with `return`, never `exit`, and holds under the script's `set -euo pipefail`: it runs in the
 * script's own shell.
 * `bashEnv` goes into BASH_ENV: bash reads it at start and gets each double as a function, so a call
 * starts no new program. `bin` goes into PATH with the same doubles as files, for a call that
 * a function cannot serve (`timeout 5 docker ...`): it must never reach the real command.
 */
export function fakeCommands(bodies: Record<string, string>): { bin: string; bashEnv: string } {
  const bin = mkdtempSync(join(tmpdir(), `deploy-fakes${process.env.ROTA_DB_SUFFIX ?? ''}-`));
  afterAll(() => rmSync(bin, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(bodies)) writeFileSync(join(bin, name), `#!/bin/sh\n${name}() {\n${body}\n}\n${name} "$@"\n`, { mode: 0o755 });
  const bashEnv = join(bin, 'fakes.bash');
  writeFileSync(bashEnv, Object.entries(bodies).map(([name, body]) => `${name}() {\n${body}\n}\n`).join(''));
  return { bin, bashEnv };
}
