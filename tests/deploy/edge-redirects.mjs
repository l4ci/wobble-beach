// Run by `pnpm test:deploy`; needs Caddy or Docker. Checks the edge snippet deploy/caddy/wobble-beach.fun.caddy (#2133).
// The snippet runs inside a stand-in for Eve's shared Caddyfile: free ports instead of 80/443, Caddy's local CA
// instead of ACME, storage in a temp dir. The stand-in is validated (`caddy validate`) before it starts.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest, createServer } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const snippet = resolve(process.env.EDGE_SNIPPET ?? 'deploy/caddy/wobble-beach.fun.caddy');
const freePort = () => new Promise(done => { const probe = createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => done(port)); }); });
const httpPort = await freePort();
const httpsPort = await freePort();
assert.notEqual(httpPort, httpsPort);
const native = spawnSync('caddy', ['version'], { stdio: 'ignore' }).status === 0;
if (!native && spawnSync('docker', ['info'], { stdio: 'ignore' }).status !== 0) {
  throw new Error('Caddy runtime unavailable. Install caddy or start Docker, then run node tests/deploy/edge-redirects.mjs.');
}

const dir = mkdtempSync(join(tmpdir(), 'wobble-edge-'));
const name = `wobble-edge-${process.pid}`;
const config = importPath => `{
	admin off
	http_port ${httpPort}
	https_port ${httpsPort}
	local_certs
	skip_install_trust
	storage file_system ${JSON.stringify(native ? join(dir, 'data') : '/data')}
}

import ${importPath}
`;

const urlOf = (host, path, tls) => `${tls ? 'https' : 'http'}://${host}${path}`;
/** One request without following redirects; `tls` sends SNI for the host. Never rejects: a socket or TLS error comes back as `error`. */
const get = (host, path, tls) => new Promise(done => {
  const options = { host: '127.0.0.1', port: tls ? httpsPort : httpPort, path, headers: { Host: host }, ...(tls ? { servername: host, rejectUnauthorized: false } : {}) };
  const req = (tls ? httpsRequest : httpRequest)(options, res => { res.resume(); res.on('end', () => done({ status: res.statusCode, location: res.headers.location })); });
  req.setTimeout(5000, () => req.destroy(new Error('no answer within 5 s')));
  req.on('error', error => done({ error }));
  req.end();
});
/** `get`, but a socket or TLS error fails as an assertion that names the URL. */
const answer = async (host, path, tls) => {
  const res = await get(host, path, tls);
  assert.equal(res.error, undefined, `${urlOf(host, path, tls)} fails: ${res.error?.message}`);
  return res;
};

let caddy;
let caddyLog = '';
let dockerStarted = false;
const readLog = () => native ? caddyLog : spawnSync('docker', ['logs', name], { encoding: 'utf8' }).stderr ?? '';
const caddyErrors = () => readLog().split('\n').filter(l => /error/.test(l)).join('\n');
try {
  const file = join(dir, 'Caddyfile');
  // At its start Caddy cleans its storage and deletes empty certificate folders, also one it has just made for the certificate
  // it is about to write. That certificate then fails ("no such file or directory") and the next try comes too late (#2988).
  // A cleaning that has just happened is not repeated.
  const cleaned = join(dir, 'data', 'last_clean.json');
  mkdirSync(join(dir, 'data'));
  writeFileSync(cleaned, JSON.stringify({ tls: { timestamp: new Date().toISOString(), instance_id: name } }));
  if (native) {
    writeFileSync(file, config(JSON.stringify(snippet)));
    const env = { ...process.env, XDG_DATA_HOME: join(dir, 'xdg-data'), XDG_CONFIG_HOME: join(dir, 'xdg-config') };
    const validated = spawnSync('caddy', ['validate', '--config', file, '--adapter', 'caddyfile'], { env, encoding: 'utf8' });
    assert.equal(validated.status, 0, `caddy validate fails on the snippet:\n${validated.stderr}`);
    caddy = spawn('caddy', ['run', '--config', file, '--adapter', 'caddyfile'], { env, stdio: ['ignore', 'ignore', 'pipe'] });
    caddy.stderr.on('data', chunk => { caddyLog += chunk; });
  } else {
    writeFileSync(file, config('/etc/caddy/wobble-beach.fun.caddy'));
    const mounts = ['-v', `${file}:/etc/caddy/Caddyfile:ro`, '-v', `${snippet}:/etc/caddy/wobble-beach.fun.caddy:ro`];
    const validated = spawnSync('docker', ['run', '--rm', ...mounts, 'caddy:2-alpine', 'caddy', 'validate', '--config', '/etc/caddy/Caddyfile', '--adapter', 'caddyfile'], { encoding: 'utf8' });
    assert.equal(validated.status, 0, `caddy validate fails on the snippet:\n${validated.stderr}`);
    const result = spawnSync('docker', ['run', '--detach', '--rm', '--name', name,
      '-p', `127.0.0.1:${httpPort}:${httpPort}`, '-p', `127.0.0.1:${httpsPort}:${httpsPort}`, ...mounts, '-v', `${cleaned}:/data/last_clean.json`, 'caddy:2-alpine'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    dockerStarted = true;
  }
  console.log('PASS caddy validate accepts the edge snippet');

  // Caddy's local CA issues one certificate per name, asynchronously; until a name has one, its handshake ends in
  // TLS alert 80. So wait until every https host the test redirects answers, not just the first one (#2144).
  const redirected = ['www.wobble-beach.gg'];
  const readySeconds = 30;
  const waiting = new Map(redirected.map(host => [host, 'no attempt']));
  for (const deadline = Date.now() + readySeconds * 1000; waiting.size && Date.now() < deadline; await delay(100)) {
    for (const host of waiting.keys()) {
      const res = await get(host, '/', true);
      if (res.error) waiting.set(host, res.error.message); else waiting.delete(host);
    }
  }
  const errors = waiting.size ? caddyErrors() : '';
  assert.equal(waiting.size, 0, `Edge Caddy serves no certificate within ${readySeconds} s on port ${httpsPort} for:\n${
    [...waiting].map(([host, error]) => `${urlOf(host, '/', true)}: ${error}`).join('\n')}${errors ? `\nCaddy errors:\n${errors}` : ''}`);
  assert.doesNotMatch(readLog(), /"cleaning storage unit"/, 'Caddy cleans its storage while it writes the certificates: last_clean.json no longer stops it (#2988)');

  // AC-1: every http:// and https:// variant of the www name reaches the origin in one 301, path and query kept.
  const target = 'https://wobble-beach.gg/de/?room=K7QD';
  for (const host of redirected) {
    for (const tls of [false, true]) {
      const res = await answer(host, '/de/?room=K7QD', tls);
      const url = urlOf(host, '/de/?room=K7QD', tls);
      assert.equal(res.status, 301, `${url} answers 301 (one hop)`);
      assert.equal(res.location, target, `${url} redirects straight to the origin`);
    }
  }
  // The origin itself keeps Caddy's automatic http to https redirect.
  const apex = await answer('wobble-beach.gg', '/de/?room=K7QD', false);
  assert.equal(apex.status, 308, 'http://wobble-beach.gg keeps the automatic https redirect');
  assert.match(apex.location, /^https:\/\/wobble-beach\.gg(?::\d+)?\/de\/\?room=K7QD$/);
  console.log('PASS edge snippet: www.wobble-beach.gg redirects to https://wobble-beach.gg in one 301');
  // The retired domain has no site block (#2146): whatever the edge answers (no site, no certificate), it is no redirect to
  // the origin. Its certificate never comes, so this runs after the wait above has proved Caddy serves.
  const retired = ['wobble-beach.fun', 'www.wobble-beach.fun'];
  for (const host of retired) {
    for (const tls of [false, true]) {
      const res = await get(host, '/de/?room=K7QD', tls);
      const url = urlOf(host, '/de/?room=K7QD', tls);
      assert.ok(res.error || !(res.status === 301 && res.location?.startsWith('https://wobble-beach.gg')),
        `${url} must not redirect to the origin (answers ${res.status} to ${res.location})`);
    }
  }
  console.log('PASS edge snippet: the retired domain gets no redirect to https://wobble-beach.gg');
} finally {
  caddy?.kill('SIGTERM');
  if (dockerStarted) spawnSync('docker', ['stop', name], { stdio: 'ignore' });
  rmSync(dir, { recursive: true, force: true });
}
