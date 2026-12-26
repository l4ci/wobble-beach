// The server for the phone test of live watching (#2895): the test build behind the production Caddyfile, the API with its data in memory, and one spectator in every running quick match.
// Run after `pnpm build:test`: node --import tsx test/watch-phone.ts   (from packages/server; needs `caddy`). Listens on 127.0.0.1 only; `tailscale serve` gives it HTTPS. Ends with Ctrl+C.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { WatchServerMsg } from '@wobble/shared';
import type { Viewer } from '../src/watch';
import { testApp } from './test-app';

const port = Number(process.env.PORT ?? 8791), root = fileURLToPath(new URL('../../..', import.meta.url));
const app = await testApp({ trustProxy: ['127.0.0.1'] });
await app.listen({ host: '127.0.0.1', port: port + 1 });
const caddy = spawn('caddy', ['run', '--config', '-', '--adapter', 'caddyfile'], {
  stdio: ['pipe', 'ignore', 'ignore'], env: { ...process.env, SITE_ADDRESS: `http://:${port}`, WEB_ROOT: `${root}/dist`, API_UPSTREAM: `127.0.0.1:${port + 1}` },
});
caddy.stdin!.end(readFileSync(`${root}/deploy/Caddyfile`, 'utf8').replace('{\n', '{\n\tadmin off\n\tdefault_bind 127.0.0.1\n'));
const seen = new Map<string, number>();
const time = () => new Date().toTimeString().slice(0, 8);
setInterval(() => {
  for (const id of app.watch.ids()) {
    if (seen.has(id)) continue;
    const viewer: Viewer = { buffered: 0, close() {}, send(raw) {
      const m = JSON.parse(raw) as WatchServerMsg;
      if (m.t === 'inputs') seen.set(id, m.from + m.n);
      if (m.t === 'end') { console.log(`${time()} match ${id.slice(0, 6)} ended (${m.reason}), stream ${seen.get(id) ? `ON, ${Math.round(seen.get(id)! / 60)} s of play` : 'OFF'}`); seen.set(id, -1); }
    } };
    if (app.watch.open(id, viewer) === 'ok') { seen.set(id, 0); console.log(`${time()} match ${id.slice(0, 6)} runs`); }
  }
}, 1000);
setInterval(() => { for (const [id, ticks] of seen) if (ticks >= 0) console.log(`${time()} match ${id.slice(0, 6)}: stream ${ticks ? `ON, ${Math.round(ticks / 60)} s of play` : 'OFF so far'}`); }, 30_000);
const stop = () => { caddy.kill(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
caddy.on('exit', code => { console.error(`caddy ended (${code})`); process.exit(1); });
console.log(`Open http://127.0.0.1:${port}/en/?wbdebug=1&wbwatch=on`);
