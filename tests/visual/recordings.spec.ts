import { clickTile } from '../support/play-panel';
import { expect, test, type Page } from '@playwright/test';
import { collectPageErrors } from '../support/page-errors';
import { seedPage } from './boot-page';
import { openPlay, settleHome } from './menu-entry';
import { PRESETS } from './presets';
import { waitForBuildBoot } from './wait-for-state';

declare global { interface Window { recordingFetches: boolean[] } }

/** Notes for each recording fetch whether the boot screen was gone. Once per page: a second script would count each fetch twice. */
async function watchFetches(page: Page): Promise<void> {
  await seedPage(page, { preset: PRESETS.playerGold });
  await page.emulateMedia({ reducedMotion: 'reduce' });   // else the menu ball never rests and cannot be clicked
  await page.addInitScript(() => {
    window.recordingFetches = [];
    const original = window.fetch;
    window.fetch = (input, init) => {
      if (/-\d(-[\w-]+)?\.mp3/.test(String(input))) window.recordingFetches.push(document.getElementById('boot-loading')?.classList.contains('done') ?? true);
      return original(input, init);
    };
  });
}
async function boot(page: Page, query: string): Promise<void> {
  await page.goto(`/dist/index.html${query}`);
  await settleHome(page);
}
const fetches = (page: Page): Promise<boolean[]> => page.evaluate(() => window.recordingFetches);

test('the sound recordings load after the boot screen, and only where a test asks for them (#2877) @desktop', async ({ page }) => {
  const errors = collectPageErrors(page);
  await watchFetches(page);
  await boot(page, '');
  expect(await fetches(page)).toEqual([]);
  await boot(page, '?wbsounds=1');
  await expect.poll(async () => (await fetches(page)).length).toBe(43);
  expect(await fetches(page)).not.toContain(false);
  expect(errors).toEqual([]);
});

test('recordings that fail to load leave the menu and its logo ball working, without an error (#2877) @desktop', async ({ page }) => {
  await page.route(/-\w+\.mp3$/, route => route.fulfill({ status: 404 }));
  const failures = collectPageErrors(page);
  await watchFetches(page);
  await boot(page, '?wbsounds=1');
  await expect.poll(async () => (await fetches(page)).length).toBeGreaterThanOrEqual(20);
  const ball = page.locator('#m-logo-ball');
  await ball.click();
  await expect.poll(() => ball.locator('.spin').evaluate(e => (e as HTMLElement).style.transform)).toMatch(/rotate\(/);
  await page.locator('#m-inv1').click();
  await expect(page.locator('#m-inventory')).toBeVisible();
  expect(failures).toEqual([]);
});

declare global { interface Window { heard: string[]; cuts: number } }
/** Page script: follows each recording from its file over the decoded buffer to the moment it starts (`heard`) or is stopped early (`cuts`). */
function listen(): void {
  window.heard = []; window.cuts = 0;
  const files = new WeakMap<object, string>(), { arrayBuffer } = Response.prototype, decode = BaseAudioContext.prototype.decodeAudioData, { start, stop } = AudioBufferSourceNode.prototype;
  Response.prototype.arrayBuffer = async function() { const bytes = await arrayBuffer.call(this); files.set(bytes, /([\w-]+)-\d(-[\w-]+)?\.mp3/.exec(this.url)?.[1] ?? ''); return bytes; };
  BaseAudioContext.prototype.decodeAudioData = async function(bytes: ArrayBuffer) { const name = files.get(bytes), buffer = await decode.call(this, bytes); if (name) files.set(buffer, name); return buffer; };
  AudioBufferSourceNode.prototype.start = function(...args) { const name = this.buffer && files.get(this.buffer); if (name) window.heard.push(name); start.apply(this, args); };
  AudioBufferSourceNode.prototype.stop = function(...args) { if (this.buffer && files.has(this.buffer)) window.cuts++; stop.apply(this, args); };
}
/** Opens the game with its recordings and waits until all files are there. */
async function openWithSounds(page: Page, timeout: number): Promise<void> {
  let loaded = 0;
  page.on('requestfinished', r => { if (/-\d(-[\w-]+)?\.mp3$/.test(r.url())) loaded++; });
  await page.goto('/dist/index.html?wbdebug=1&wbsounds=1&lang=en');
  await waitForBuildBoot(page, timeout);
  await expect.poll(() => loaded).toBe(43);
}
const CROWD = /^(cheer|ooh|aah|clap)/;

test('the crowd cheers a point, goes ooh at match point and stops in a pause (#2878) @desktop', async ({ page }, info) => {
  const errors = collectPageErrors(page);
  // The presets start muted.
  const loud = { ...PRESETS.twoPlayers, 'bv.settings': JSON.stringify({ ...JSON.parse(PRESETS.twoPlayers['bv.settings']), muted: false }) };
  await seedPage(page, { preset: loud, clock: 'deterministic' }, listen);
  await openWithSounds(page, info.timeout);
  await openPlay(page); await clickTile(page, '.modebtn[data-mode="2p"]'); await page.click('#m-play');
  // Nobody moves: the ball falls on one side, and the next point after 13:13 brings match point.
  const seen = await page.evaluate(() => {
    window.__wbDebug!.setScore([13, 13]);
    for (let n = 0; n < 6000 && !window.heard.includes('ooh'); n++) window.__tick(1);
    return window.heard;
  });
  expect(seen).toContain('tick'); expect(seen).toContain('whistle-short');
  const people = seen.filter(n => CROWD.test(n));
  expect(people[0]).toMatch(/^cheer-(small|big)$/);
  expect(people.slice(people.indexOf('ooh'))).toEqual(['ooh', ...Array(6).fill('clap')]);
  const before = await page.evaluate(() => window.cuts);
  await page.keyboard.press('Escape'); await page.evaluate(() => window.__tick(5));
  expect(await page.evaluate(() => window.cuts)).toBeGreaterThan(before);
  expect(errors).toEqual([]);
});

test('the attract match behind the first start plays its ball, but no crowd (#2878) @desktop', async ({ page }, info) => {
  await seedPage(page, { preset: {}, clock: 'deterministic' }, listen);
  await openWithSounds(page, info.timeout);
  await page.keyboard.press('Space');   // sound needs a first gesture
  const seen = await page.evaluate(() => {
    let points = 0;
    for (let n = 0, last = ''; n < 6000; n++) { window.__tick(1); const { phase } = window.__wbDebug!.session().match; if (phase !== last && phase === 'point') points++; last = phase; }
    return { attract: !!window.__wbDebug!.session().attract, points, heard: window.heard };
  });
  expect(seen.attract).toBe(true); expect(seen.points).toBeGreaterThan(0);
  expect(seen.heard).toContain('hit'); expect(seen.heard.filter(n => CROWD.test(n))).toEqual([]);
});

test('a match loads and loops only the background of its arena, and a pause ends it (#2880) @desktop', async ({ page }, info) => {
  const errors = collectPageErrors(page), beds: string[] = [];
  page.on('request', r => { const bed = /bed-(\w+?)-[\w-]+\.mp3$/.exec(r.url())?.[1]; if (bed) beds.push(bed); });
  const loud = { ...PRESETS.twoPlayers, 'bv.settings': JSON.stringify({ ...JSON.parse(PRESETS.twoPlayers['bv.settings']), muted: false }) };
  await seedPage(page, { preset: loud, clock: 'deterministic' }, () => {
    const loops = window as unknown as { loops: { playing: number; started: number } };
    loops.loops = { playing: 0, started: 0 };
    const { start, stop } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function(...args) { if (this.loop) { loops.loops.playing++; loops.loops.started++; } start.apply(this, args); };
    AudioBufferSourceNode.prototype.stop = function(...args) { if (this.loop) loops.loops.playing--; stop.apply(this, args); };
  });
  const loops = () => page.evaluate(() => (window as unknown as { loops: { playing: number; started: number } }).loops);
  await openWithSounds(page, info.timeout);
  expect(beds).toEqual([]);
  await openPlay(page); await clickTile(page, '.modebtn[data-mode="2p"]'); await page.click('#m-play');
  const arena = await page.evaluate(() => { window.__tick(5); return window.__wbDebug!.session().arena; });
  await expect.poll(loops).toEqual({ playing: 1, started: 1 });
  expect(beds).toEqual([arena]);
  await page.evaluate(() => window.__tick(300));
  expect(await loops()).toEqual({ playing: 1, started: 1 });   // one source, however long the match runs
  await page.keyboard.press('Escape'); await page.evaluate(() => window.__tick(5));
  expect((await loops()).playing).toBe(0);
  await page.keyboard.press('Escape'); await page.evaluate(() => window.__tick(5));
  await expect.poll(loops).toEqual({ playing: 1, started: 2 });
  expect(beds).toEqual([arena]);   // the kept file plays again without a second download
  expect(errors).toEqual([]);
});

test('a press in the menu plays its recording: a panel that opens and closes (#2879) @desktop', async ({ page }, info) => {
  const errors = collectPageErrors(page);
  const loud = { ...PRESETS.twoPlayers, 'bv.settings': JSON.stringify({ ...JSON.parse(PRESETS.twoPlayers['bv.settings']), muted: false }) };
  await seedPage(page, { preset: loud, clock: 'deterministic' }, listen);
  await openWithSounds(page, info.timeout);
  // The sounds of one press merge in a timer, which the frozen clock holds back.
  const heard = () => page.evaluate(() => { window.__tick(5); return window.heard; });
  await page.click('#m-inv1');
  await expect(page.locator('#m-inventory')).toBeVisible();
  await expect.poll(heard).toEqual(['cloth', 'tab']);   // the open sound; the tap of the same press is merged into it
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-inventory')).toBeHidden();
  await expect.poll(heard).toEqual(['cloth', 'tab', 'cloth', 'tab']);
  expect(errors).toEqual([]);
});
