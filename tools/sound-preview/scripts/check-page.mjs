// Opens the running page in Chromium and WebKit, presses every button and listens (four pages per browser at the same time): node check-page.mjs <url> <folder for screenshots> [chromium|webkit] [part,part]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit } from '@playwright/test';

const [url, out, only, parts] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
/** Measures what reaches the speaker: every node connected to a real context's output also feeds an analyser. */
const tap = () => {
  window.contexts = 0; window.peak = 0;
  const Native = window.AudioContext, connect = AudioNode.prototype.connect;
  window.AudioContext = class extends Native {
    constructor(...a) { super(...a); window.contexts++; this.meter = this.createAnalyser(); this.meter.fftSize = 32768; }
  };
  AudioNode.prototype.connect = function (to, ...rest) {
    const ctx = this.context;
    if (to === ctx.destination && ctx.meter) connect.call(this, ctx.meter);
    if (ctx.meter) window.listen = () => { const d = new Float32Array(32768); ctx.meter.getFloatTimeDomainData(d); return Math.max(...d.map(Math.abs)); };
    return connect.call(this, to, ...rest);
  };
};
const ALL = ['buttons0', 'buttons1', 'cards', 'beds'], PARTS = parts?.split(',') ?? ALL;
if (PARTS.some(p => !ALL.includes(p)) || (only && !['chromium', 'webkit'].includes(only))) throw new Error('unknown browser or part');
async function check(type, browser, part) {
  const start = Date.now(), page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const beds = []; page.on('request', r => { const m = /bed-([a-z]+)[^/]*\.mp3/.exec(r.url()); if (m) beds.push(m[1]); });
  const errors = [], fail = m => errors.push(m);
  page.on('pageerror', e => fail(String(e))); page.on('console', m => { if (m.type() === 'error') fail(m.text()); }); page.on('requestfailed', r => fail(r.url()));
  await page.addInitScript(tap); await page.goto(url);
  await page.waitForSelector('html[data-ready]', { timeout: 20000 });
  if (await page.evaluate(() => window.contexts) !== 0) fail('an audio context exists before the first click');
  if (await page.locator('.on').count()) fail('something plays before the first click');
  const heard = {};
  const buttons = await page.locator('button[data-play]:enabled').all();
  for (const b of buttons.filter((_, i) => part === `buttons${i % 2}`)) {
    const name = await b.getAttribute('data-play');
    await b.click(); await page.waitForTimeout(name === 'matchPoint.today' ? 3300 : name.startsWith('crowdRise') || /^(long|normal|matchPoint)\./.test(name) ? 1300 : 330);
    heard[name] = 20 * Math.log10(await page.evaluate(() => window.listen()) + 1e-9);
    if (heard[name] < -60) fail(`${name}: nothing heard (${heard[name].toFixed(0)} dB)`);
    if (heard[name] > -1) fail(`${name}: too loud (${heard[name].toFixed(1)} dB)`);
  }
  const loud = async (name, wait) => { await page.waitForTimeout(wait); heard[name] = 20 * Math.log10(await page.evaluate(() => window.listen()) + 1e-9); if (heard[name] < -60) fail(`${name}: nothing heard`); if (heard[name] > -1) fail(`${name}: too loud`); };
  const wanted = beds.filter(b => b !== 'jungle');
  if (wanted.length) fail(`loaded without a choice: ${wanted}`);
  if (part === 'cards') for (const card of await page.locator('[data-bed]').all()) {
    const arena = await card.getAttribute('data-bed');
    await card.click(); await loud(`card.${arena}`, 1300);
    if (!await page.locator(`input[value=${arena}]`).isChecked()) fail(`${arena}: the card does not choose the background`);
    if (beds.filter(b => b === arena).length !== 1) fail(`${arena}: loaded ${beds.filter(b => b === arena).length} times`);
    await card.click(); if (await page.locator('.on').count()) fail(`${arena}: the second press does not stop it`);
  }
  if (part === 'cards') for (const size of ['big', 'small']) {
    await page.locator(`input[value=${size}]`).check({ force: true });
    for (const id of ['long', 'point', 'matchPoint']) { await page.locator(`[data-try=${id}]`).click(); await loud(`try.${size}.${id}`, 1500); }
  }
  if (part === 'beds') for (const arena of ['off', 'beach', 'city', 'stadium', 'moon']) {
    await page.locator(`input[value=${arena}]`).check({ force: true }); const bed = page.getByRole('button', { name: 'Play background only' });
    if (arena === 'off') { if (!await bed.isDisabled()) fail('a background plays although it is off'); continue; }
    await bed.click(); await page.waitForTimeout(1500); const on = await page.evaluate(() => window.listen());
    await page.locator('#volume-bed').fill('0'); await page.waitForTimeout(900); const off = await page.evaluate(() => window.listen());
    await page.locator('#volume-bed').fill('60'); await bed.click(); await page.waitForTimeout(200);
    heard[`bed.${arena}`] = 20 * Math.log10(on + 1e-9);
    if (on < 0.001 || off > 0.0001) fail(`${arena}: background ${on} with volume, ${off} without`);
  }
  if (type === chromium && part === 'beds') {
    await page.locator('[data-play="long.new"]').click(); await page.waitForTimeout(6000); await page.screenshot({ path: join(out, 'top.png') });
    await page.locator('[data-play="long.new"]').click(); await page.screenshot({ path: join(out, 'full.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: join(out, 'phone.png') });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) fail('the page scrolls sideways on a phone');
  }
  console.log(type.name(), part, Object.keys(heard).length, 'sounds,', errors.length, 'errors,', Math.round((Date.now() - start) / 1000), 's');
  return { heard, errors: errors.map(e => `${part}: ${e}`) };
}
async function run(type) {
  const browser = await type.launch(type === chromium ? { args: ['--mute-audio'] } : {});
  const done = await Promise.all(PARTS.map(part => check(type, browser, part)));
  await browser.close();
  const values = done.flatMap(p => Object.values(p.heard)), errors = done.flatMap(p => p.errors);
  console.log(type.name(), values.length, 'sounds heard, quietest', Math.min(...values).toFixed(0), 'dB, loudest', Math.max(...values).toFixed(0), 'dB;', errors.length ? `FAILED: ${errors.join(' | ')}` : 'no errors');
  return errors.length;
}
const failures = await Promise.all([chromium, webkit].filter(t => !only || t.name() === only).map(run));
process.exit(failures.some(Boolean) ? 1 : 0);
