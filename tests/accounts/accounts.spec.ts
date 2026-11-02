import { test, expect, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { buildApp } from '../../packages/server/src/app';
import { memoryStore } from '../../packages/server/src/memory-store';
import { memoryAuthStore } from '../../packages/server/src/auth-store';
import { loadAuthPolicy } from '../../packages/server/src/auth-config';

const port = Number(process.env.PORT ?? 20400);
const origin = `http://localhost:${port}`;
const root = resolve('dist-cloud');
const mail: string[] = [];
let server: Server;
let guestStore: ReturnType<typeof memoryStore>;
let api: Awaited<ReturnType<typeof buildApp>>;

test.beforeAll(async () => {
  guestStore = memoryStore();
  api = await buildApp({
    store: guestStore, hashSecret: s => createHash('sha256').update(s).digest('hex'),
    newSecret: () => randomBytes(32).toString('base64url'),
    auth: { store: memoryAuthStore(), policy: { ...loadAuthPolicy({}), origin },
      mailer: { async sendLogin(_email, link) { mail.push(link); } } },
  });
  server = createServer(async (req, res) => {
    try {
      if (req.url?.startsWith('/api/')) {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const body = Buffer.concat(chunks);
        const reply = await api.inject({ method: req.method as 'GET' | 'POST', url: req.url.slice(4),
          headers: req.headers, ...(body.length ? { payload: body } : {}) });
        res.writeHead(reply.statusCode, reply.headers); res.end(reply.rawPayload); return;
      }
      const pathname = new URL(req.url ?? '/', origin).pathname;
      const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!file.startsWith(root + sep)) { res.writeHead(403); res.end(); return; }
      const content = await readFile(file);
      const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml' };
      res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' }); res.end(content);
    } catch { res.writeHead(500); res.end(); }
  });
  await new Promise<void>(done => server.listen(port, 'localhost', done));
});
test.afterAll(async () => {
  if (server) await new Promise<void>((done, reject) => server.close(e => e ? reject(e) : done()));
  await api?.close();
});

async function profile(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await page.locator('#ob-name').fill(name);
  await page.locator('#ob-go').click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('bv.identities'))).toContain(name);
}
async function account(page: Page): Promise<void> {
  await page.locator('#m-settings1').click();
  await page.locator('#m-settings-account').click();
}

test('223 email link signs in only the confirming browser and preserves the guest collection', async ({ browser }) => {
  const a = await browser.newContext({ locale: 'en-US' });
  const b = await browser.newContext({ locale: 'en-US' });
  try {
    const first = await a.newPage(); const second = await b.newPage();
    await profile(first, 'Local A');
    const before = await first.evaluate(() => localStorage.getItem('bv.identities'));
    await expect.poll(() => first.evaluate(() => localStorage.getItem('bv.sync.token'))).not.toBeNull();
    const deviceSecret = (await first.evaluate(() => localStorage.getItem('bv.sync.token')))!;
    const deviceId = (await guestStore.deviceBySecretHash(createHash('sha256').update(deviceSecret).digest('hex')))!;
    await expect.poll(async () => (await guestStore.since(deviceId, 0, 500)).docs.some(d => d.key.startsWith('profile:'))).toBe(true);
    const cloudBefore = (await guestStore.since(deviceId, 0, 500)).docs;

    await account(first);
    await first.locator('#account-email').fill('browser@example.test');
    await first.locator('#account-send').click();
    await expect(first.locator('#account-status')).toContainText('Check your email');
    await expect.poll(() => mail.length).toBe(1);
    // A scanner/navigation GET does not consume the token, nor authenticate either context.
    await b.request.get(mail[0]!);
    await second.goto(mail[0]!);
    await expect(second).not.toHaveURL(/account-token/);
    await expect(second.locator('#account-confirm')).toBeVisible();
    expect((await b.cookies()).some(c => c.name === 'wobble_session')).toBe(false);
    await second.locator('#account-confirm').click();
    await expect(second.locator('#account-identity')).toContainText('Signed in');
    const cookies = await b.cookies();
    expect(cookies.find(c => c.name === 'wobble_session')).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/api' });
    expect((await a.request.get(origin + '/api/account')).status()).toBe(401);
    expect(await first.evaluate(() => localStorage.getItem('bv.identities'))).toBe(before);
    // Request a fresh link and sign A into the same account; the original link cannot be replayed.
    await first.locator('#account-email').fill('browser@example.test');
    await first.locator('#account-send').click();
    await expect.poll(() => mail.length).toBe(2);
    await first.goto(mail[1]!);
    await first.locator('#account-confirm').click();
    await expect(first.locator('#account-identity')).toHaveText(await second.locator('#account-identity').textContent() ?? '');
    expect(await first.evaluate(() => localStorage.getItem('bv.identities'))).toBe(before);
    expect((await guestStore.since(deviceId, 0, 500)).docs).toEqual(cloudBefore);
    // A cookie-authenticated browser can still save its unlinked guest profile via bearer-only sync.
    await first.locator('#account-back').click();
    await first.locator('#m-settings-back').click();
    await first.locator('#m-profile1').click();
    await first.locator('#pf-name').fill('Still local');
    await expect.poll(async () => (await guestStore.since(deviceId, 0, 500)).docs
      .some(d => d.key.startsWith('profile:') && (d.body as { name?: string })?.name === 'Still local')).toBe(true);
    await second.reload();
    await expect(second.locator('#account-confirm')).toBeHidden();
    const replay = await a.request.post(origin + '/api/account/confirm', {
      headers: { Origin: origin, 'X-Wobble-Confirm': '1' }, data: { token: new URL(mail[0]!).hash.split('=')[1] },
    });
    expect(replay.status()).toBe(401);
  } finally { await a.close(); await b.close(); }
});
