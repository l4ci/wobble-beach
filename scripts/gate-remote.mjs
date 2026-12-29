// The second machine of `pnpm gate --remote`: local settings, wake and pause, the way of the commit there, and the results back.
// Address, user and paths come from a settings file outside the repository (docs/development.md, "A second machine").
// The connection is one command that runs a bash script from stdin. The script, the commit (a git bundle) and the job go in on stdin,
// `@gate {...}` lines come back. Stdin stays open for the whole run: when this process ends, the other side stops too.
// Whatever goes wrong before a step has a complete result makes that step `lost`; the gate then runs it on this machine.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { parseRecord } from './gate-split.mjs';


/** The settings file: WB_GATE_REMOTE, else ~/.config/wobble-beach/gate-remote.json. */
export function settingsPath(env = process.env) {
  return env.WB_GATE_REMOTE || join(homedir(), '.config/wobble-beach/gate-remote.json');
}

/** `{ settings }`, or `{ reason }` when the file is missing or wrong. */
export function loadSettings(file) {
  if (!existsSync(file)) return { reason: `no settings file ${file}` };
  let settings;
  try { settings = JSON.parse(readFileSync(file, 'utf8')); } catch (error) { return { reason: `${file} is no JSON (${error.message})` }; }
  for (const key of ['name', 'run', 'directory']) {
    if (typeof settings[key] !== 'string' || !settings[key]) return { reason: `${file} has no "${key}"` };
  }
  return { settings: { port: 24300, lockWaitSeconds: 600, beatSeconds: 15, silenceSeconds: 90, maxMinutes: 90, ...settings } };
}

const quote = text => `'${String(text).replaceAll("'", `'\\''`)}'`;
/** A directory of the settings for bash; a leading ~ stays the home of the other machine. */
const remotePath = path => path.startsWith('~/') ? `"$HOME"/${quote(path.slice(2))}` : quote(path);

/** The bash script the second machine reads from stdin. `main` is parsed whole before it runs, so the bytes after it are its input. */
export function remoteScript({ directory, lockWaitSeconds, beatSeconds, bundleBytes, jobBytes, commit, tree }) {
  const take = 'node -e \'const f=require("fs"),[,o,n]=process.argv;let l=+n;const w=f.openSync(o,"w"),b=Buffer.alloc(65536);while(l>0){let r;try{r=f.readSync(0,b,0,Math.min(l,b.length))}catch(e){if(e.code==="EAGAIN")continue;throw e}if(!r)process.exit(1);f.writeSync(w,b,0,r);l-=r}\'';
  return `main() {
  say() { printf '@gate %s\\n' "$1"; }
  fail() { say "{\\"failed\\":\\"$1\\"}"; exit 1; }
  export CI=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0 WB_BROWSER_WORKERS=0
  unset DISPLAY WAYLAND_DISPLAY
  cd ${remotePath(directory)} || fail "its folder is missing"
  ( while sleep ${beatSeconds} > /dev/null 2>&1; do say '{"beat":true}' || exit; done ) < /dev/null 9>&- & beat=$!
  trap 'kill $beat 2>/dev/null' EXIT
  mkdir -p .git/gate-remote
  # The lock comes first: a second run must not replace the files of the one that holds it. Its bytes wait in the pipe.
  exec 9> .git/gate-remote/lock
  flock -w ${lockWaitSeconds} 9 || fail "another run holds its lock"
  ${take} .git/gate-remote/bundle ${bundleBytes} || fail "the commit did not arrive"
  ${take} .git/gate-remote/job.json ${jobBytes} || fail "the job did not arrive"
  ${bundleBytes ? 'git fetch -q .git/gate-remote/bundle HEAD < /dev/null || fail "it cannot read the commit"' : ':'}
  git checkout -q --detach --force ${commit} < /dev/null || fail "it cannot check out the commit"
  git clean -fdq -e node_modules < /dev/null
  [ "$(git rev-parse 'HEAD^{tree}')" = ${tree} ] && [ -z "$(git status --porcelain)" ] || fail "it has another tree"
  pnpm install --frozen-lockfile < /dev/null > .git/gate-remote/install.log 2>&1 || fail "pnpm install failed there"
  say '{"ready":"${tree}"}'
  # From here the worker gives the signs of life: a second writer could cut into its long result lines.
  kill $beat; wait $beat 2>/dev/null
  node scripts/gate-remote-worker.mjs .git/gate-remote/job.json ${beatSeconds}
}
main
`;
}

/** The full list of a suite: its last command (the Playwright run) with `--list`. Starts no browser. */
export function listTests(root, line, record) {
  return new Promise((resolve, reject) => {
    execFile('/bin/sh', ['-c', `${line} --list --add-reporter tests/support/ran-tests-reporter.mjs`], {
      cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, PATH: `${root}/node_modules/.bin:${process.env.PATH}`, WB_RAN_TESTS: record },
    }, (error, stdout, stderr) => {
      if (error) reject(new Error(`cannot list the tests of "${line}": ${/^.*Error.*$/m.exec(stderr + stdout)?.[0] ?? error.message}`));
      else resolve(parseRecord(readFileSync(record, 'utf8')).planned);
    }).stdin?.end();
  });
}

const command = (line, seconds) => new Promise(resolve => {
  execFile('/bin/sh', ['-c', line], { timeout: seconds * 1000, encoding: 'utf8' }, (error, stdout) => resolve({ ok: !error, stdout: stdout ?? '' })).stdin?.end();
});

/** The last commits the second machine has, newest first, so only the missing ones travel. Null when it does not answer. */
function askCommits(settings) {
  return new Promise(resolve => {
    const child = execFile('/bin/sh', ['-c', settings.run], { timeout: 60_000, encoding: 'utf8' }, (_error, stdout) => {
      const commits = [...(stdout ?? '').matchAll(/@has ([0-9a-f]{40,64})/g)].map(m => m[1]);
      resolve(commits.length ? commits : null);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(`cd ${remotePath(settings.directory)} && git log -200 --format='@has %H'\n`);
  });
}

function bundle(root, commit, known) {
  if (commit === known) return Buffer.alloc(0);
  const dir = mkdtempSync(join(tmpdir(), 'gate-remote-'));
  try {
    const file = join(dir, 'bundle');
    execFileSync('git', ['bundle', 'create', '-q', file, 'HEAD', `^${known}`], { cwd: root, stdio: 'pipe' });
    return readFileSync(file);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const unpack = text => text ? gunzipSync(Buffer.from(text, 'base64')).toString('utf8') : '';

/**
 * Starts the job (`{ builds, lanes: [[{ name, commands, env, list }]] }`) on the second machine. Returns at once:
 *   steps    a map of step name to a promise of `{ code, ms, log, record }`, or `{ lost: reason }`
 *   finish() starts no further step there; the running ones end
 *   ended    resolves after the connection is closed and the pause taken back
 */
export function startRemote({ settings, root, job, onEvent = () => {} }) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const settle = new Map(), steps = new Map();
  for (const step of job.lanes.flat()) steps.set(step.name, new Promise(resolve => settle.set(step.name, resolve)));
  const lose = reason => { for (const [name, resolve] of settle) { settle.delete(name); resolve({ lost: reason }); } };
  let child = null, finishing = false;
  const finish = () => {
    finishing = true;
    child?.stdin.write('finish\n');
  };

  async function run() {
    if (git('status', '--porcelain') !== '') throw new Error('this checkout has uncommitted files');
    const commit = git('rev-parse', 'HEAD'), tree = git('rev-parse', 'HEAD^{tree}');
    if (settings.wake && !(await command(settings.wake, 240)).ok) throw new Error('it does not wake up');
    let paused = false;
    try {
      if (settings.pause) {
        paused = (await command(settings.pause, 60)).ok;
        if (!paused) throw new Error('its sleep cannot be paused');
      }
      const commits = await askCommits(settings);
      if (!commits) throw new Error('it does not answer');
      // Its newest commit can be a scratch merge that is gone here.
      const known = commits.find(id => { try { git('cat-file', '-e', `${id}^{commit}`); return true; } catch { return false; } });
      if (!known) throw new Error('its clone shares no recent commit with this one');
      const bytes = bundle(root, commit, known), jobBytes = Buffer.from(JSON.stringify(job));
      if (finishing) throw new Error('the gate was already red');
      await talk({ commit, tree, bytes, jobBytes });
    } finally {
      if (paused && settings.resume) await command(settings.resume, 60);
    }
  }

  function talk({ commit, tree, bytes, jobBytes }) {
    return new Promise(resolve => {
      const script = remoteScript({ ...settings, commit, tree, bundleBytes: bytes.length, jobBytes: jobBytes.length });
      child = spawn('/bin/sh', ['-c', `exec ${settings.run}`], { stdio: ['pipe', 'pipe', 'pipe'] });
      let last = Date.now(), rest = '', errors = '', closed = false;
      const end = reason => {
        if (closed) return;
        closed = true;
        clearInterval(watch); clearTimeout(limit);
        lose(reason);
        child.stdin.end();
        const kill = setTimeout(() => child.kill('SIGKILL'), 10_000);
        child.once('exit', () => { clearTimeout(kill); resolve(); });
        if (child.exitCode !== null || child.signalCode !== null) { clearTimeout(kill); resolve(); }
      };
      const watch = setInterval(() => {
        if (Date.now() - last > settings.silenceSeconds * 1000) end(`no sign of life for ${settings.silenceSeconds} s`);
      }, 1000);
      const limit = setTimeout(() => end(`not done after ${settings.maxMinutes} minutes`), settings.maxMinutes * 60_000);

      const receive = message => {
        if (message.failed) { if (message.log) onEvent({ log: unpack(message.log) }); end(message.failed); return; }
        if (message.ready) onEvent({ ready: message.ready });
        if (message.started) onEvent({ started: message.started });
        if (message.done) end('it did not start this step');
        if (!message.step) return;
        const resolveStep = settle.get(message.step);
        if (!resolveStep) return;
        settle.delete(message.step);
        const log = unpack(message.log), record = unpack(message.record);
        if (message.tree !== tree || !message.clean) resolveStep({ lost: 'its files changed during the step', log });
        else if (!parseRecord(record).ended) resolveStep({ lost: `the step ended without a complete record (exit ${message.code})`, log });
        else resolveStep({ code: message.code, ms: message.ms, log, record });
      };
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', data => {
        last = Date.now();
        if (!data.includes('\n')) { rest += data; return; } // a long line comes in many pieces
        const lines = (rest + data).split('\n');
        rest = lines.pop();
        for (const line of lines) {
          const at = line.indexOf('@gate ');
          if (at < 0) continue;
          try { receive(JSON.parse(line.slice(at + 6).trim())); } catch (error) { end(`it sent a broken line (${error.message})`); }
        }
      });
      child.stderr.on('data', data => { errors = (errors + data).slice(-500); });
      child.stdin.on('error', () => {}); // the close handler tells why
      child.on('error', error => end(error.message));
      const gone = code => end(`the connection ended (exit ${code})${errors.trim() ? `: ${errors.trim().split('\n').at(-1)}` : ''}`);
      child.on('close', gone);
      child.on('exit', code => setTimeout(gone, 300, code)); // a process it left behind can hold the pipe open; the last lines get a moment to arrive
      child.stdin.write(script);
      child.stdin.write(bytes);
      child.stdin.write(jobBytes);
    });
  }

  const ended = run().catch(error => lose(error.message)).then(() => lose('it did not run'));
  return { steps, finish, ended };
}
