// Runs the PostgreSQL integration suite of packages/server against a throwaway container.
// Needs Docker. Without it the script fails with a message; it never skips the suite.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const IMAGE = 'postgres:16-alpine'; // same major version as deploy/docker-compose.yml
const name = `wobble-int-${randomBytes(4).toString('hex')}`;
const docker = (args) => spawnSync('docker', args, { encoding: 'utf8' });
const fail = (msg) => { console.error(`check:int: ${msg}`); process.exit(1); };

if (docker(['info']).status !== 0) {
  fail(`Docker is not available. The integration tests need a throwaway PostgreSQL (image ${IMAGE}). Start Docker, then run \`pnpm check:int\`.`);
}

const password = randomBytes(12).toString('hex');
const run = docker(['run', '-d', '--rm', '--name', name, '-e', 'POSTGRES_USER=wobble_test', '-e', `POSTGRES_PASSWORD=${password}`,
  '-e', 'POSTGRES_DB=wobble_test', '-p', '127.0.0.1::5432', IMAGE,
  // The database is thrown away after the run, so durable commits only cost time (about 3x on OrbStack).
  // Production keeps full durability: deploy/docker-compose.yml does not set these.
  '-c', 'fsync=off', '-c', 'synchronous_commit=off', '-c', 'full_page_writes=off']);
if (run.status !== 0) fail(`could not start ${IMAGE}: ${run.stderr.trim()}`);

let code = 1;
try {
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    // TCP on 127.0.0.1 only answers once the real server runs, not the init-time temporary one.
    ready = docker(['exec', name, 'psql', '-h', '127.0.0.1', '-U', 'wobble_test', '-d', 'wobble_test', '-c', 'select 1']).status === 0;
    if (!ready) spawnSync('sleep', ['1']);
  }
  if (!ready) throw new Error('PostgreSQL did not become ready in 60 seconds.');
  const port = docker(['port', name, '5432/tcp']).stdout.trim().split('\n')[0].split(':').pop();
  const res = spawnSync('pnpm', ['-F', '@wobble/server', 'test:int'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      DATABASE_URL: `postgres://wobble_test:${password}@127.0.0.1:${port}/wobble_test`,
      RESTORE_PG_CONTAINER: name,
      WB_INT_REQUIRE_RESTORE: '1', // the pg_dump restore tests must run, not skip
    },
  });
  code = res.status ?? 1;
} catch (e) {
  console.error(`check:int: ${e.message}`);
} finally {
  docker(['rm', '-f', name]);
}
process.exit(code);
