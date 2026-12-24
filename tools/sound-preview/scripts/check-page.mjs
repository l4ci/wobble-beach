// Opens the running page in Chromium and WebKit, presses every button and listens: node check-page.mjs <url> <folder for screenshots>
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit } from '@playwright/test';

const [url, out] = process.argv.slice(2);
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
async function run(type) {
  const browser = await type.launch(type === chromium ? { args: ['--mute-audio'] } : {}), page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const errors = [], fail = m => errors.push(m);
  page.on('pageerror', e => fail(String(e))); page.on('console', m => { if (m.type() === 'error') fail(m.text()); }); page.on('requestfailed', r => fail(r.url()));
  await page.addInitScript(tap); await page.goto(url);
  await page.waitForSelector('html[data-ready]', { timeout: 20000 });
  if (await page.evaluate(() => window.contexts) !== 0) fail('an audio context exists before the first click');
  if (await page.locator('.on').count()) fail('something plays before the first click');
  const heard = {};
  for (const b of await page.locator('button[data-play]:enabled').all()) {
    const name = await b.getAttribute('data-play');
    await b.click(); await page.waitForTimeout(name === 'matchPoint.today' ? 3300 : name.startsWith('crowdRise') || /^(long|normal|matchPoint)\./.test(name) ? 1300 : 330);
    heard[name] = 20 * Math.log10(await page.evaluate(() => window.listen()) + 1e-9);
    if (heard[name] < -60) fail(`${name}: nothing heard (${heard[name].toFixed(0)} dB)`);
    if (heard[name] > -1) fail(`${name}: too loud (${heard[name].toFixed(1)} dB)`);
  }
  for (const arena of ['beach', 'city', 'stadium']) {
    await page.locator(`input[value=${arena}]`).check({ force: true }); const bed = page.getByRole('button', { name: 'Play background only' });
    await bed.click(); await page.waitForTimeout(1500); const on = await page.evaluate(() => window.listen());
    await page.locator('#volume-bed').fill('0'); await page.waitForTimeout(900); const off = await page.evaluate(() => window.listen());
    await page.locator('#volume-bed').fill('60'); await bed.click(); await page.waitForTimeout(200);
    heard[`bed.${arena}`] = 20 * Math.log10(on + 1e-9);
    if (on < 0.001 || off > 0.0001) fail(`${arena}: background ${on} with volume, ${off} without`);
  }
  if (type === chromium) {
    await page.locator('[data-play="long.new"]').click(); await page.waitForTimeout(6000); await page.screenshot({ path: join(out, 'top.png') });
    await page.locator('[data-play="long.new"]').click(); await page.screenshot({ path: join(out, 'full.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: join(out, 'phone.png') });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) fail('the page scrolls sideways on a phone');
  }
  await browser.close();
  const values = Object.values(heard);
  console.log(type.name(), values.length, 'sounds heard, quietest', Math.min(...values).toFixed(0), 'dB, loudest', Math.max(...values).toFixed(0), 'dB;', errors.length ? `FAILED: ${errors.join(' | ')}` : 'no errors');
  return errors.length;
}
const failures = await Promise.all([run(chromium), run(webkit)]);
process.exit(failures.some(Boolean) ? 1 : 0);
