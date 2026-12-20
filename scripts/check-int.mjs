// Runs the PostgreSQL integration suite of packages/server against a throwaway container.
// Needs Docker. Without it the script fails with a message; it never skips the suite.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { constants } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';

const IMAGE = 'postgres:16-alpine'; // same major version as deploy/docker-compose.yml
const name = `wobble-int-${randomBytes(4).toString('hex')}`;
const docker = (args) => spawnSync('docker', args, { encoding: 'utf8' });
const fail = (msg) => { console.error(`check:int: ${msg}`); process.exit(1); };

if (docker(['info']).status !== 0) {
  fail(`Docker is not available. The integration tests need a throwaway PostgreSQL (image ${IMAGE}). Start Docker, then run \`pnpm check:int\`.`);
}

// A signal only marks the run as aborted and stops the suite, so the clean-up below always runs.
let aborted;
let suite;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { aborted ??= signal; suite?.kill(signal); });

/** Removes the container with its anonymous data volume; returns what is still there. Looks only at what this run created. */
function cleanUp() {
  const volumes = docker(['inspect', '--format', '{{range .Mounts}}{{if eq .Type "volume"}}{{println .Name}}{{end}}{{end}}', name]).stdout.split('\n').filter(Boolean);
  docker(['rm', '-f', '-v', name]); // without -v a forced remove keeps the volume, in spite of --rm
  const left = (kind, args, own) => {
    const list = docker(args);
    if (list.status !== 0) return [`${kind} (could not check: ${list.stderr.trim()})`];
    const present = list.stdout.split('\n');
    return own.filter(id => present.includes(id)).map(id => `${kind} ${id}`);
  };
  return [...left('container', ['ps', '-a', '--format', '{{.Names}}'], [name]), ...left('volume', ['volume', 'ls', '-q'], volumes)];
}

let code = 1;
try {
  const password = randomBytes(12).toString('hex');
  const run = docker(['run', '-d', '--rm', '--name', name, '-e', 'POSTGRES_USER=wobble_test', '-e', `POSTGRES_PASSWORD=${password}`,
    '-e', 'POSTGRES_DB=wobble_test', '-p', '127.0.0.1::5432', IMAGE,
    // The database is thrown away after the run, so durable commits only cost time (about 3x on OrbStack).
    // Production keeps full durability: deploy/docker-compose.yml does not set these.
    '-c', 'fsync=off', '-c', 'synchronous_commit=off', '-c', 'full_page_writes=off']);
  if (run.status !== 0) throw new Error(`could not start ${IMAGE}: ${run.stderr.trim()}`);

  let ready = false;
  for (let i = 0; i < 60 && !ready && !aborted; i++) {
    // TCP on 127.0.0.1 only answers once the real server runs, not the init-time temporary one.
    ready = docker(['exec', name, 'psql', '-h', '127.0.0.1', '-U', 'wobble_test', '-d', 'wobble_test', '-c', 'select 1']).status === 0;
    await sleep(ready ? 0 : 1000); // also lets a pending signal arrive
  }
  if (!ready && !aborted) throw new Error('PostgreSQL did not become ready in 60 seconds.');
  if (!aborted) {
    const port = docker(['port', name, '5432/tcp']).stdout.trim().split('\n')[0].split(':').pop();
    code = await new Promise((resolve, reject) => {
      suite = spawn('pnpm', ['-F', '@wobble/server', 'test:int'], {
        stdio: 'inherit',
        env: {
          ...process.env,
          DATABASE_URL: `postgres://wobble_test:${password}@127.0.0.1:${port}/wobble_test`,
          RESTORE_PG_CONTAINER: name,
          WB_INT_REQUIRE_RESTORE: '1', // the pg_dump restore tests must run, not skip
        },
      });
      suite.on('error', reject);
      suite.on('close', status => resolve(status ?? 1));
    });
  }
} catch (e) {
  console.error(`check:int: ${e.message}`);
}
const leftovers = cleanUp();
if (leftovers.length) {
  console.error(`check:int: left behind: ${leftovers.join(', ')}`);
  code ||= 1;
}
process.exit(aborted ? 128 + constants.signals[aborted] : code);
