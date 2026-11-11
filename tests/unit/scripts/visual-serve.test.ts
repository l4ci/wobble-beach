import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SERVER = resolve('tests/visual/serve.mjs');
const PORT = Number(process.env.ROTA_PORT_BASE ?? 4173) + 50;

function get(host: string, path: string): Promise<number> {
  return new Promise((ok, fail) => {
    request({ host, port: PORT, path, method: 'GET' }, (res) => { res.resume(); ok(res.statusCode ?? 0); })
      .on('error', fail).end();
  });
}

describe('visual harness static server', () => {
  let root = '';
  let child: ChildProcess;
  let banner = '';

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'visual-serve-'));
    writeFileSync(join(root, 'index.html'), '<p>ok</p>');
    writeFileSync(join(root, '.env'), 'SECRET=1');
    mkdirSync(join(root, '.git'));
    writeFileSync(join(root, '.git', 'config'), '[core]');
    mkdirSync(join(root, 'deploy'));
    writeFileSync(join(root, 'deploy', '.env'), 'SECRET=1');
    child = spawn(process.execPath, [SERVER], { cwd: root, env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise<void>((ok) => { child.stdout!.once('data', (d) => { banner = String(d); ok(); }); });
  });

  afterAll(() => { child.kill(); rmSync(root, { recursive: true, force: true }); });

  it('serves ordinary files on loopback', async () => {
    expect(await get('127.0.0.1', '/index.html')).toBe(200);
  });

  it.each(['/.env', '/.git/config', '/deploy/.env', '/%2e%67it/config'])('answers 404 for dotfile %s', async (path) => {
    expect(await get('127.0.0.1', path)).toBe(404);
  });

  it('binds the socket to loopback only', () => {
    // The address comes from server.address(), so this holds on hosts without an external interface too.
    expect(banner).toContain(`http://127.0.0.1:${PORT}`);
  });
});
