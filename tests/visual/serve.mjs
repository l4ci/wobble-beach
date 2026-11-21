// Static file server for the visual harness: current working directory (the checkout under test) on loopback PORT (default 4173).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';

const ROOT = process.cwd();
const HOST = '127.0.0.1'; // loopback only: the root is the whole checkout
const PORT = Number(process.env.PORT ?? 4173);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const rel = normalize(decodeURIComponent(url.pathname));
    if (rel.split(sep).some((part) => part.startsWith('.'))) throw Object.assign(new Error('hidden'), { code: 'ENOENT' });
    let file = join(ROOT, rel);
    if (file !== ROOT && !file.startsWith(ROOT + sep)) throw Object.assign(new Error('forbidden'), { code: 'EACCES' });
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    let body = await readFile(file);
    // Test runs must make no sound (#987): the first script of every page silences the audio output.
    if (extname(file) === '.html') body = Buffer.from(String(body).replace(/<head[^>]*>/i, (m) => `${m}<script src="/tests/support/mute-audio.js"></script>`));
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch (err) {
    const code = err && err.code === 'EACCES' ? 403 : 404;
    res.writeHead(code, { 'Content-Type': 'text/plain' });
    res.end(String(code));
  }
});
// Log the address and port the socket really got, so a test can check the bind without a second network
// interface and can ask for PORT=0 (any free port) without colliding with a parallel run.
server.listen(PORT, HOST, () => {
  const { address, port } = server.address();
  console.log(`visual server on http://${address}:${port}`);
});
