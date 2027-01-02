import { clickTile } from '../support/play-panel';
import { bootPage, seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { PRESETS } from './presets';
import { collectErrors } from '../support/page-errors';
import { pickLang } from './settings-lang';
import { openPlay } from './menu-entry';
import { expectBooted } from './wait-for-state';

test.use({ locale: 'de-DE' });

for (const mode of ['bot', 'bots'] as const) {
  test(`participant labels: ${mode} identity survives settings and language @desktop @mobile`, async ({ page }, info) => {
    const errors = collectErrors(page);
    await bootPage(page, { preset: PRESETS.player, clock: 'deterministic' });
    await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
    await page.evaluate(() => window.__tick(1));
    await openPlay(page);
    await clickTile(page, `.modebtn[data-mode="${mode}"]`);
    const looks = () => page.evaluate(() => window.__wbDebug!.botLooks());
    const initial = await looks();
    // The setup holds who plays; `skin` is the menu figure there (#3334) and becomes the players' at the start.
    const players = async () => (await looks()).map(({ name, storedSkin }) => ({ name, storedSkin }));
    const setup = await players();
    await page.evaluate(() => document.fonts.ready);
    const assertTitleFits = async () => {
      const geometry = await page.evaluate(() => {
        const title = document.querySelector('#m-vs')!.getBoundingClientRect(), options = document.querySelector('#m-step2 #m-game')!.getBoundingClientRect();
        // The name's own box: a long name is clipped with an ellipsis (#1441), and a text range would still report the full, hidden width.
        const ink = [...document.querySelectorAll('#m-vs .pl b')].map(el => el.getBoundingClientRect());
        return { titleBottom: title.bottom, optionsTop: options.top, left: Math.min(...ink.map(r => r.left)), right: Math.max(...ink.map(r => r.right)), width: innerWidth };
      });
      expect(geometry.titleBottom).toBeLessThanOrEqual(geometry.optionsTop - 4);
      expect(geometry.left).toBeGreaterThanOrEqual(0);
      expect(geometry.right).toBeLessThanOrEqual(geometry.width);
    };
    await assertTitleFits();
    if (info.project.name.includes('mobile')) {
      const portrait = page.viewportSize()!;
      await page.setViewportSize({ width: 844, height: 390 });
      await page.evaluate(() => window.__tick(1));
      await assertTitleFits();
      await page.setViewportSize(portrait);
      await page.evaluate(() => window.__tick(1));
    }
    expect(initial.filter(b => b.name !== null)).toHaveLength(mode === 'bots' ? 2 : 1);
    for (const bot of initial.filter(b => b.name !== null)) {
      await expect(page.locator('#m-vs .pl .pname b').filter({ hasText: bot.name! })).toHaveCount(1);   // name line; difficulty below (#1441)
      await expect(page.locator('#m-vs [data-icon="achievement:robot"] svg').first()).toBeVisible();
      expect(bot.storedSkin!.parts.length).toBeGreaterThanOrEqual(3);
    }
    await page.click('#settings-button');
    await page.locator('#c-purist .swt').click();
    await page.locator('#c-purist .swt').click();
    await page.click('#m-settings-back');
    expect(await players()).toEqual(setup);
    for (const difficulty of [0, 1, 2]) {
      await page.locator('#c-diff button').nth(difficulty).click();
      const label = ['Leicht', 'Mittel', 'Schwer'][difficulty];
      await expect(page.locator('#m-vs .pl:last-child .pn > small')).toHaveText(label);
      expect(await players()).toEqual(setup);
    }
    await page.click('#m-play');
    await page.evaluate(() => window.__tick(1));
    const playing = await looks();
    expect(await players()).toEqual(setup);
    for (const bot of playing.filter(b => b.name !== null)) expect(bot.skin).toEqual(bot.storedSkin);
    const painted = await page.evaluate(() => {
      const texts: string[] = [], original = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function(text, x, y, ...rest) { texts.push(text); return original.call(this, text, x, y, ...rest); };
      window.__wbDebug!.paintScene();
      CanvasRenderingContext2D.prototype.fillText = original;
      return texts;
    });
    // The HUD may wrap at spaces; verify both identity name tokens and localized difficulty were painted.
    const paintedText = painted.join(' ');
    for (const bot of initial.filter(b => b.name !== null)) {
      expect(paintedText).not.toContain('🤖');
      for (const token of bot.name!.split(' ')) expect(paintedText).toContain(token);
    }
    expect(paintedText).toContain('(Schwer)');
    await page.screenshot({ path: info.outputPath(`${mode}-hud.png`) });
    await page.keyboard.press('Escape');
    await expect(page.locator('#p-overview')).toContainText('Schwer');
    expect(await looks()).toEqual(playing);
    await page.click('#p-resume');
    await page.keyboard.press('Escape');
    await page.click('#p-settings');
    await page.locator('#c-purist .swt').click();
    for (const bot of (await looks()).filter(b => b.name !== null)) {
      expect(bot.skin).toEqual({ id: 'bumps', parts: [] });
      expect(bot.storedSkin).toEqual(initial.find(b => b.name === bot.name)!.storedSkin);
    }
    await pickLang(page, 'English');
    await page.locator('#c-purist .swt').click();
    expect(await looks()).toEqual(playing);
    await page.click('#m-settings-back');
    await expect(page.locator('#p-overview')).toContainText('Hard');
    for (const bot of initial.filter(b => b.name !== null)) await expect(page.locator('#p-overview')).toContainText(bot.name!);
    await page.click('#p-resume');
    expect(await looks()).toEqual(playing);
    expect(errors).toEqual([]);
  });
}

// #2950: in a theme week both bots wear a costume of the week, never the same one; career bots keep theirs.
const FAIRY = { unicorn: 'unicornbody', wizard: 'wizardrobe', dragon: 'dragonbody' };
const DRESSED = new Set(Object.values(FAIRY));
for (const [date, dressed] of [['2027-04-22', true], ['2027-04-18', false]] as const)
  test(`bots on ${date} ${dressed ? 'wear two different sets of the week' : 'look as always'} @desktop`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
    await seedPage(page, { preset: PRESETS.player });
    await page.goto('/dist/index.html?wbdebug=1');
    await expectBooted(page);
    await openPlay(page);
    await clickTile(page, '.modebtn[data-mode="bots"]');
    const costumes = (await page.evaluate(() => window.__wbDebug!.botLooks())).map(bot => bot.storedSkin!.parts.filter(id => DRESSED.has(id)));
    if (dressed) { expect(costumes.map(parts => parts.length)).toEqual([1, 1]); expect(costumes[0]).not.toEqual(costumes[1]); }
    else {
      const looks = await page.evaluate(() => window.__wbDebug!.botLooks());
      for (const bot of looks) expect(bot.storedSkin!.parts.length).toBeGreaterThanOrEqual(3);
    }
  });

// The page stays open over midnight: the next setup and the start read the date again.
for (const [name, before, after, dressed] of [
  ['start', '2027-04-18T23:59:00', '2027-04-19T00:01:00', true], ['end', '2027-04-25T23:59:00', '2027-04-26T00:01:00', false],
] as const) test(`bots follow the ${name} of a week in a game that stays open @desktop`, async ({ page }) => {
  await page.clock.setFixedTime(new Date(before));
  await seedPage(page, { preset: PRESETS.player });
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page);
  await page.clock.setFixedTime(new Date(after));
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="bots"]');
  const costumes = (await page.evaluate(() => window.__wbDebug!.botLooks())).map(bot => bot.storedSkin!.parts.filter(id => DRESSED.has(id)).length);
  if (dressed) expect(costumes).toEqual([1, 1]); else expect(costumes).not.toEqual([1, 1]);
});

// #2950: what a match is played in is what its replay records. The wiring passes the date on at the start and at the automatic rematch.
const recorded = (page: Page) => page.evaluate(() => { const s = window.__wbDebug!.session(); return s.record?.snapshot(s.match, 'play')?.scenery?.seasons ?? null; });
async function openBots(page: Page, date: string, mode: 'bot' | 'bots' = 'bots') {
  await page.clock.setFixedTime(new Date(date));
  await seedPage(page, { preset: PRESETS.player, once: { storage: 'session', key: 'week-seeded' } });   // a reload keeps the open match
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page);
  await openPlay(page);
  await clickTile(page, `.modebtn[data-mode="${mode}"]`);
}
test('a match records the week it is played in @desktop', async ({ page }) => {
  await openBots(page, '2027-04-22T12:00:00');
  await page.click('#m-play');
  await expect.poll(() => recorded(page)).toEqual(['weekFairy']);
});
test('a match in summer records no season: an older version refuses a replay with a name it does not know (#3143) @desktop', async ({ page }) => {
  await openBots(page, '2027-07-06T12:00:00');
  await page.click('#m-play');
  await expect.poll(() => recorded(page)).toEqual([]);
});
for (const [name, before, after, seasons] of [
  ['start', '2027-04-18T23:59:00', '2027-04-19T00:01:00', ['weekFairy']], ['end', '2027-04-25T23:59:00', '2027-04-26T00:01:00', []],
] as const) test(`Play and the automatic rematch follow the ${name} of a week @desktop`, async ({ page }) => {
  await openBots(page, before);
  await page.clock.setFixedTime(new Date(after));   // the setup is open already: only Play reads the date again
  await page.click('#m-play');
  await expect.poll(() => recorded(page)).toEqual(seasons);
  // Back to the day before, so that only the rematch can bring the change.
  await page.clock.setFixedTime(new Date(before));
  const identity = await page.evaluate(() => { const s = window.__wbDebug!.session(); s.match.phase = 'over'; s.match.autoRestart = 1; return s.matchIdentity; });
  await expect.poll(() => page.evaluate(() => window.__wbDebug!.session().matchIdentity)).toBeGreaterThan(identity);
  expect(await recorded(page)).toEqual(seasons.length ? [] : ['weekFairy']);
});
test('a match from the last evening of the week goes on in the week after a reload @desktop', async ({ page }) => {
  const seasons = () => page.evaluate(() => window.__wbDebug!.seasons!());
  await openBots(page, '2027-04-25T23:50:00', 'bot');
  await page.click('#m-play');
  await expect.poll(() => recorded(page)).toEqual(['weekFairy']);
  await page.locator('#menubtn').click();
  await expect(page.locator('#m-pause')).toBeVisible();
  await page.clock.setFixedTime(new Date('2027-04-26T00:10:00'));
  await page.reload();
  await expectBooted(page);
  expect(await seasons()).toEqual([]);
  await page.locator('#m-step1 [data-om-continue]').click();
  await expect(page.locator('#m-pause')).toBeVisible();
  expect(await seasons()).toEqual(['weekFairy']);
});
