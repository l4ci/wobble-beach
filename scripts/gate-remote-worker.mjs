// Runs on the second machine, inside the checkout of the tested commit: `node scripts/gate-remote-worker.mjs <job.json> <seconds between signs of life>`.
// Started by the script of scripts/gate-remote.mjs. It runs the job's builds, then its lanes side by side (the steps of a lane one
// after the other), and reports each step on stdout as a `@gate {...}` line. When stdin closes, the gate is gone: it stops all children.
import { execFileSync, spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = process.cwd();
const job = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const out = join(root, 'tests/visual/__out__/gate-remote');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const say = message => process.stdout.write(`@gate ${JSON.stringify(message)}\n`);
/** Ends the process once everything it said has left. */
const leave = code => process.stdout.write('', () => process.exit(code));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const pack = file => existsSync(file) ? gzipSync(readFileSync(file)).toString('base64') : '';

setInterval(() => say({ beat: true }), Number(process.argv[3]) * 1000);

const children = new Set();
let stopping = false, noMore = false;
function stop() {
  if (stopping) return;
  stopping = true;
  const groups = [...children].map(child => child.pid); // a browser can outlive the command that started it
  const kill = signal => { for (const pid of groups) { try { process.kill(-pid, signal); } catch { /* ended */ } } };
  const alive = () => groups.some(pid => { try { process.kill(-pid, 0); return true; } catch { return false; } });
  kill('SIGTERM');
  const deadline = Date.now() + 5000;
  setInterval(() => {
    if (alive() && Date.now() < deadline) return;
    kill('SIGKILL');
    process.exit(1);
  }, 100);
}
process.stdout.on('error', stop);
process.on('SIGTERM', stop);
process.on('SIGHUP', stop);
// "finish" starts no further step and lets the running ones end; the end of stdin stops everything.
process.stdin.on('data', data => { if (String(data).includes('finish')) noMore = true; });
process.stdin.on('end', stop);
process.stdin.on('error', stop);

/** Runs commands in order; resolves to the exit code of the first that fails, else 0. */
async function runAll(commands, env, logFile) {
  const log = createWriteStream(logFile);
  let code = 0;
  for (const command of commands) {
    if (stopping) { code = 1; break; }
    log.write(`\n$ ${command}\n`);
    code = await new Promise(resolve => {
      const child = spawn(command, { cwd: root, shell: true, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PATH: `${root}/node_modules/.bin:${process.env.PATH}`, ...env } });
      children.add(child);
      child.stdout.pipe(log, { end: false });
      child.stderr.pipe(log, { end: false });
      child.on('error', () => { children.delete(child); resolve(1); });
      child.on('close', result => { children.delete(child); resolve(result ?? 1); });
    });
    if (code !== 0) { log.write(`\nexit ${code}\n`); break; }
  }
  await new Promise(resolve => log.end(resolve));
  return code;
}

const buildLog = join(out, 'build.log');
const built = await runAll(job.builds, {}, buildLog);
if (built !== 0 && !stopping) {
  say({ failed: `the build ended with exit ${built}`, log: pack(buildLog) });
  leave(1);
} else if (!stopping) await Promise.all(job.lanes.map(async lane => {
  for (const step of lane) {
    if (stopping || noMore) return;
    const started = Date.now();
    const record = join(out, `${step.name}.jsonl`), log = join(out, `${step.name}.log`), list = join(out, `${step.name}.list`);
    writeFileSync(list, step.list);
    say({ started: step.name });
    const code = await runAll(step.commands, { ...step.env, WB_RAN_TESTS: record, WB_TEST_LIST: list }, log);
    if (stopping) return;
    say({ step: step.name, code, ms: Date.now() - started, tree: git('rev-parse', 'HEAD^{tree}'), clean: git('status', '--porcelain') === '', log: pack(log), record: pack(record) });
    if (code !== 0) noMore = true;
  }
}));
if (built === 0 && !stopping) { // stop() ends the process itself, after its last signal
  say({ done: true });
  leave(0);
}
