import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';

/**
 * Doubles for external commands of a bash script, given as POSIX shell bodies. Written once per test file.
 * `bashEnv` goes into BASH_ENV: bash reads it at start and gets each double as a function, so a call
 * starts no new program. `bin` goes into PATH with the same doubles as files, for a call that
 * a function cannot serve (`timeout 5 docker ...`): it must never reach the real command.
 */
export function fakeCommands(bodies: Record<string, string>): { bin: string; bashEnv: string } {
  const bin = mkdtempSync(join(tmpdir(), `deploy-fakes${process.env.ROTA_DB_SUFFIX ?? ''}-`));
  afterAll(() => rmSync(bin, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(bodies)) writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const bashEnv = join(bin, 'fakes.bash');
  // The subshell keeps `exit` and variables of the double away from the script; the shell options
  // of the script (`set -euo pipefail`) do not apply inside, as in a separate program.
  writeFileSync(bashEnv, Object.entries(bodies).map(([name, body]) => `${name}() (\nset +eu; set +o pipefail\n${body}\n)\n`).join(''));
  return { bin, bashEnv };
}
