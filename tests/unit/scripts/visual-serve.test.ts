import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SERVER = resolve('tests/visual/serve.mjs');

interface Started { child: ChildProcess; banner: string; port: number }

// Resolves on the banner line; rejects as soon as the child fails to spawn or exits, with its stderr.
function start(cwd: string, port: number): Promise<Started> {
  const child = spawn(process.execPath, [SERVER], { cwd, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  return new Promise((ok, fail) => {
    child.stderr!.on('data', (d) => { err += String(d); });
    child.stdout!.on('data', (d) => {
      out += String(d);
      const line = out.split('\n')[0];
      if (out.includes('\n')) ok({ child, banner: line, port: Number(/:(\d+)\s*$/.exec(line)?.[1] ?? 0) });
    });
    child.once('error', fail);
    child.once('exit', (code, signal) => fail(new Error(`serve.mjs exited (${code ?? signal}) before its banner:\n${err}`)));
  });
}

describe('visual harness static server', () => {
  let root = '';
  let server: Started;

  function get(host: string, path: string): Promise<number> {
    return new Promise((ok, fail) => {
      request({ host, port: server.port, path, method: 'GET' }, (res) => { res.resume(); ok(res.statusCode ?? 0); })
        .on('error', fail).end();
    });
  }

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'visual-serve-'));
    writeFileSync(join(root, 'index.html'), '<p>ok</p>');
    writeFileSync(join(root, '.env'), 'SECRET=1');
    mkdirSync(join(root, '.git'));
    writeFileSync(join(root, '.git', 'config'), '[core]');
    mkdirSync(join(root, 'deploy'));
    writeFileSync(join(root, 'deploy', '.env'), 'SECRET=1');
    // Port 0: the OS picks a free port, so a parallel run (another gate, a worktree's `pnpm test`) cannot collide (#1314).
    server = await start(root, 0);
  });

  afterAll(() => { server?.child.kill(); rmSync(root, { recursive: true, force: true }); });

  it('reports the port the OS assigned', () => {
    expect(server.port).toBeGreaterThan(0);
  });

  it('serves ordinary files on loopback', async () => {
    expect(await get('127.0.0.1', '/index.html')).toBe(200);
  });

  it.each(['/.env', '/.git/config', '/deploy/.env', '/%2e%67it/config'])('answers 404 for dotfile %s', async (path) => {
    expect(await get('127.0.0.1', path)).toBe(404);
  });

  it('binds the socket to loopback only', () => {
    // The address comes from server.address(), so this holds on hosts without an external interface too.
    expect(server.banner).toContain(`http://127.0.0.1:${server.port}`);
  });

  it('fails at once with the server error when its port is taken', async () => {
    const holder = createServer();
    await new Promise<void>((ok) => holder.listen(0, '127.0.0.1', ok));
    const taken = (holder.address() as AddressInfo).port;
    try {
      await expect(start(root, taken)).rejects.toThrow(/EADDRINUSE/);
    } finally {
      holder.close();
    }
  });
});
