import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = join(process.cwd(), 'scripts/check-int.mjs');

// Fake docker with one file per container and per volume. Like the real one, `rm -f` keeps the
// anonymous volume and only `rm -f -v` removes it. FAKE_KEEP_VOLUME makes the volume survive anyway.
const FAKE_DOCKER = `#!/bin/sh
case "$1" in
  run) touch "$STATE/containers/c" "$STATE/volumes/own" ;;
  port) echo '127.0.0.1:20499' ;;
  inspect) [ -e "$STATE/containers/c" ] && echo own ;;
  rm)
    rm -f "$STATE/containers/c"
    case " $* " in *" -v "*) [ -n "$FAKE_KEEP_VOLUME" ] || rm -f "$STATE/volumes/own" ;; esac ;;
  ps) ls "$STATE/containers" ;;
  volume) ls "$STATE/volumes" ;;
esac
exit 0
`;
// Fake suite: exits with FAKE_SUITE_EXIT, or hangs until a signal when that is "hang".
const FAKE_PNPM = `#!/bin/sh
touch "$STATE/suite-started"
[ "$FAKE_SUITE_EXIT" = hang ] && exec sleep 30
exit "$FAKE_SUITE_EXIT"
`;

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

interface Result { code: number | null; stderr: string; containers: string[]; volumes: string[] }

function start(extraEnv: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'check-int-'));
  dirs.push(dir);
  for (const sub of ['bin', 'containers', 'volumes']) mkdirSync(join(dir, sub));
  writeFileSync(join(dir, 'bin/docker'), FAKE_DOCKER, { mode: 0o755 });
  writeFileSync(join(dir, 'bin/pnpm'), FAKE_PNPM, { mode: 0o755 });
  writeFileSync(join(dir, 'volumes/foreign'), '');
  const env = { PATH: `${join(dir, 'bin')}:/usr/bin:/bin`, STATE: dir, ...extraEnv };
  let resolve!: (result: Result) => void;
  const done = new Promise<Result>((r) => { resolve = r; });
  const child = execFile(process.execPath, [SCRIPT], { env }, (_error, _stdout, stderr) => resolve({
    code: child.exitCode, stderr, containers: readdirSync(join(dir, 'containers')), volumes: readdirSync(join(dir, 'volumes')),
  }));
  return { child, done, suiteStarted: () => existsSync(join(dir, 'suite-started')) };
}

describe('check-int', () => {
  it.each([['green', '0', 0], ['red', '3', 3]])('leaves no container and no volume after a %s suite', async (_name, suiteExit, code) => {
    const result = await start({ FAKE_SUITE_EXIT: suiteExit }).done;
    expect(result).toMatchObject({ code, containers: [], volumes: ['foreign'] });
  });

  it.each([['SIGINT', 130], ['SIGTERM', 143]] as const)('leaves no container and no volume after %s', async (signal, code) => {
    const run = start({ FAKE_SUITE_EXIT: 'hang' });
    await expect.poll(run.suiteStarted, { timeout: 4000 }).toBe(true);
    run.child.kill(signal);
    expect(await run.done).toMatchObject({ code, containers: [], volumes: ['foreign'] });
  });

  it('fails a green suite with a message when its own volume is still there', async () => {
    const result = await start({ FAKE_SUITE_EXIT: '0', FAKE_KEEP_VOLUME: '1' }).done;
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('left behind: volume own');
  });
});
