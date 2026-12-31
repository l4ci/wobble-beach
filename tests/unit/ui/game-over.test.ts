import { afterEach, describe, expect, it } from 'vitest';
import { gameOverButtons, gameOverVisible } from '../../../src/ui/screens/game-over';
import { awardCards, barKeyframes, cardHtml, jumpOffset } from '../../../src/ui/components/award-presenter';
import { setLang } from '../../../src/i18n';
import { levelSegments } from '../../../src/profile/economy';
import { pauseMainLabel } from '../../../src/ui/screens/pause';

describe('gameOverButtons', () => {
  it.each(['bot', '2p'] as const)('%s: "Neue Runde" + "Verlassen"', mode => {
    expect(gameOverButtons(mode)).toEqual([
      { id: 'go-new', label: 'Neue Runde', primary: true },
      { id: 'go-exit', label: 'Verlassen', primary: false },
    ]);
  });
  it('tournament: only "Zum Spielplan", no Verlassen', () => {
    expect(gameOverButtons('tournament')).toEqual([{ id: 'go-plan', label: 'Zum Spielplan', primary: true }]);
  });
});

describe('gameOverVisible', () => {
  it('only after the match ends', () => {
    expect(gameOverVisible('over', 'bot')).toBe(true);
    expect(gameOverVisible('play', 'bot')).toBe(false);
    expect(gameOverVisible('paused', 'bot')).toBe(false);
    expect(gameOverVisible('menu', '2p')).toBe(false);
  });
  it('never for bot vs bot (it restarts by itself)', () => {
    expect(gameOverVisible('over', 'bots')).toBe(false);
    expect(gameOverVisible('over', 'online')).toBe(false);   // online-end
  });
});

describe('pauseMainLabel', () => {
  it.each(['bot', '2p', 'tournament', 'online'] as const)('%s: "Aufgeben" during play, "Verlassen" after the match ends', mode => {
    expect(pauseMainLabel('play', mode)).toBe('Aufgeben');
    expect(pauseMainLabel('paused', mode)).toBe('Aufgeben');
    expect(pauseMainLabel('over', mode)).toBe('Verlassen');
  });
});

describe('awardCards (#73 AC-5)', () => {
  const a = { name: 'Anna', xp: 250, gold: 20, xpBefore: 0, xpAfter: 250 };
  it('only sides with an award get a card', () => {
    expect(awardCards([a, null])).toEqual([a]);
    expect(awardCards([null, a])).toEqual([a]);
    expect(awardCards([a, { ...a, name: 'Ben' }])).toHaveLength(2);
    expect(awardCards([null, null])).toHaveLength(0);
  });
});

describe('cardHtml: slim reward block (#581)', () => {
  afterEach(() => setLang('de'));
  const base = { name: 'Anna', xp: 110, gold: 45, xpBefore: 0, xpAfter: 110, goldPoints: 15, goldSets: 5, goldGame: 10, goldFactor: 1.5 };
  const lines = (html: string) => html.match(/class="awline[^"]*"/g) ?? [];
  it.each(['de', 'en'] as const)('shows XP, gold and the level pill, no calculation text, in %s', lang => {
    setLang(lang);
    const html = cardHtml({ ...base, streakCount: 3, streakTenths: 12, streakExtraXp: 5, streakExtraGold: 6 }, levelSegments(110, 130));
    expect(html).toContain('+110 XP');
    expect(html).toContain(lang === 'de' ? '+45 Gold' : '+45 gold');
    expect(html).toMatch(/class="lvpill"[^]*class="xpbar"/);
    expect(html).toContain('role="group"');
    for (const gone of ['goldparts', 'streakbonus', 'streakm', 'xpline', 'Punkte', 'points', '×1.2', '× 1.5', 'Siegesbonus', 'Streak bonus', 'to go', 'noch']) expect(html, gone).not.toContain(gone);
  });
  it('shows the first-win bonus separately from match gold and career rewards', () => {
    setLang('en');
    const award = { ...base, firstWinGold: 100, careerGold: 20, careerName: 'Sunny' };
    const html = cardHtml(award, levelSegments(0, 110));
    expect(html).toContain('<div class="awline firstwingold">First win: +100 gold</div>');
    expect(html).toContain('First win over Sunny: +20 gold');
    expect(html).toContain('<span class="plus gold">+45 gold</span>');
    expect(cardHtml(base, levelSegments(0, 110))).not.toContain('firstwingold');
  });
  it('shows the streak line above the counts and none below the bar; none without a streak', () => {
    setLang('en');
    const html = cardHtml({ ...base, streakCount: 4 }, levelSegments(0, 30));
    expect(lines(html)).toEqual(['class="awline streak"']);
    expect(html).toContain('Streak ×4');
    expect(html).toContain('<svg ');
    expect(html).not.toContain('🔥');
    expect(html.indexOf('awline streak')).toBeLessThan(html.indexOf('awtotals'));
    expect(html.indexOf('awtotals')).toBeLessThan(html.indexOf('xpbar'));
    expect(lines(cardHtml(base, levelSegments(0, 30)))).toEqual([]);
  });
  it('a level-up with a streak shows the streak above the counts and "Level up!" below the bar', () => {
    setLang('en');
    const up = cardHtml({ ...base, xpBefore: 0, xpAfter: 5000, streakCount: 4 }, levelSegments(0, 5000));
    expect(lines(up)).toEqual(['class="awline streak"', 'class="awline levelup"']);
    expect(up.indexOf('awline streak')).toBeLessThan(up.indexOf('awtotals'));
    expect(up.indexOf('xpbar')).toBeLessThan(up.indexOf('awline levelup'));
    expect(up).toContain('Level up!');
    expect(up).toContain('Streak ×4');
  });
  it('reserves an invisible streak slot for a card without a streak only on request (two-card alignment)', () => {
    const slot = (html: string) => html.match(/class="awslot"/g) ?? [];
    expect(slot(cardHtml(base, levelSegments(0, 30), true))).toHaveLength(1);
    expect(cardHtml(base, levelSegments(0, 30), true)).toMatch(/class="awslot"[^>]*aria-hidden="true"[^]*awtotals/);
    expect(slot(cardHtml(base, levelSegments(0, 30)))).toHaveLength(0);
    expect(slot(cardHtml({ ...base, streakCount: 2 }, levelSegments(0, 30), true))).toHaveLength(0);
  });
  it('a level-up still shows "Level up!" in German', () => {
    setLang('de');
    expect(cardHtml({ ...base, xpAfter: 5000 }, levelSegments(0, 5000))).toContain('Level-Up!');
  });
});

const POP_SHARE = 320 / 1600;

describe('barKeyframes (#73 AC-3/AC-4)', () => {
  const widths = (kf: Keyframe[]) => kf.map(k => k.width);
  it('without level-up: from old to new, no jump', () => {
    const kf = barKeyframes(levelSegments(100, 150));
    expect(kf).toHaveLength(2);
    expect(kf[0].width).toBe('0%');
    expect(parseFloat(kf[1].width as string)).toBeCloseTo(100 / 6, 5);
  });
  it('level-up: full, jump to 0, then the rest; ends at 80 %', () => {
    const kf = barKeyframes(levelSegments(90, 340));
    expect(widths(kf)).toEqual(['90%', '100%', '0%', '80%', '80%']);
    expect(kf[1].offset).toBe(kf[2].offset);
    expect(kf.at(-1)!.offset).toBe(1);
  });
  it('gain exactly at the threshold: pop window has full length', () => {
    const segs = levelSegments(0, 100), j = jumpOffset(segs)!;
    expect(1 - j).toBeCloseTo(POP_SHARE, 10);
    expect(barKeyframes(segs).map(k => k.offset)).toEqual([0, j, j, j, 1]);
  });
  it('multi level-up stays ONE sequence with one jump per level', () => {
    const w = widths(barKeyframes(levelSegments(90, 1600)));
    expect(w.filter((x, i) => x === '100%' && w[i + 1] === '0%')).toHaveLength(4);
    expect(w.at(-1)).toBe('0%');
    const offs = barKeyframes(levelSegments(90, 1600)).map(k => k.offset!);
    expect(offs.every((o, i) => i === 0 || o >= offs[i - 1])).toBe(true);
    expect(offs.at(-1)).toBe(1);
    expect(offs.at(-2)!).toBeCloseTo(1 - POP_SHARE, 10);
    expect(offs[1]).toBeCloseTo(jumpOffset(levelSegments(90, 1600))!, 10);
  });
});


describe('Weekend Bonus award breakdown', () => {
  afterEach(() => setLang('de'));
  it.each([
    ['de', 'Wochenendbonus'], ['en', 'Weekend Bonus'], ['es', 'Bono de fin de semana'],
    ['it', 'Bonus del fine settimana'], ['pl', 'Bonus weekendowy'], ['fr', 'Bonus du week-end'],
    ['tr', 'Hafta sonu bonusu'], ['da', 'Weekendbonus'],
  ] as const)('names the already credited extra above the doubled totals in %s', (lang, title) => {
    setLang(lang);
    const award = { name: 'Ada', xp: 200, gold: 40, xpBefore: 0, xpAfter: 200, weekendExtraXp: 100, weekendExtraGold: 20 };
    const html = cardHtml(award, levelSegments(0, 200));
    expect(html).toContain(title);
    expect(html).toContain('+100 XP');
    expect(html).toContain('+20');
    expect(html.indexOf(title)).toBeLessThan(html.indexOf('awtotals'));
    expect(cardHtml({ ...award, weekendExtraXp: 0, weekendExtraGold: 0 }, levelSegments(0, 200))).not.toContain(title);
  });
});
