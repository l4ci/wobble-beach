import { afterEach, describe, expect, it } from 'vitest';
import { awardCards, barKeyframes, cardHtml, jumpOffset, gameOverButtons, gameOverVisible } from '../../../src/ui/screens/game-over';
import { setLang } from '../../../src/i18n';
import { levelSegments } from '../../../src/profile/economy';
import { pauseMainLabel } from '../../../src/ui/screens/pause';

describe('gameOverButtons', () => {
  it.each(['bot', '2p'] as const)('%s: Neue Runde + Exit', mode => {
    expect(gameOverButtons(mode)).toEqual([
      { id: 'go-new', label: 'Neue Runde', primary: true },
      { id: 'go-exit', label: 'Exit', primary: false },
    ]);
  });
  it('Turnier: nur Zum Spielplan, kein Exit', () => {
    expect(gameOverButtons('tournament')).toEqual([{ id: 'go-plan', label: 'Zum Spielplan', primary: true }]);
  });
});

describe('gameOverVisible', () => {
  it('nur nach Spielende', () => {
    expect(gameOverVisible('over', 'bot')).toBe(true);
    expect(gameOverVisible('play', 'bot')).toBe(false);
    expect(gameOverVisible('paused', 'bot')).toBe(false);
    expect(gameOverVisible('menu', '2p')).toBe(false);
  });
  it('nie bei Bot gegen Bot (startet selbst neu)', () => {
    expect(gameOverVisible('over', 'bots')).toBe(false);
    expect(gameOverVisible('over', 'online')).toBe(false);   // online-end
  });
});

describe('pauseMainLabel', () => {
  it.each(['bot', '2p', 'tournament', 'online'] as const)('%s: Aufgeben im laufenden Spiel, Verlassen nach Spielende', mode => {
    expect(pauseMainLabel('play', mode)).toBe('Aufgeben');
    expect(pauseMainLabel('paused', mode)).toBe('Aufgeben');
    expect(pauseMainLabel('over', mode)).toBe('Verlassen');
  });
});

describe('awardCards (#73 AC-5)', () => {
  const a = { name: 'Anna', xp: 250, gold: 20, xpBefore: 0, xpAfter: 250 };
  it('nur Seiten mit Award bekommen eine Karte', () => {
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
  it('shows one streak line when a streak is active and none otherwise', () => {
    setLang('en');
    expect(lines(cardHtml({ ...base, streakCount: 4 }, levelSegments(0, 30)))).toEqual(['class="awline streak"']);
    expect(cardHtml({ ...base, streakCount: 4 }, levelSegments(0, 30))).toContain('Streak ×4');
    expect(lines(cardHtml(base, levelSegments(0, 30)))).toEqual([]);
  });
  it('a level-up shows only "Level up!", also when a streak is active', () => {
    setLang('en');
    const up = cardHtml({ ...base, xpBefore: 0, xpAfter: 5000, streakCount: 4 }, levelSegments(0, 5000));
    expect(lines(up)).toEqual(['class="awline levelup"']);
    expect(up).toContain('Level up!');
    expect(up).not.toContain('Streak');
    setLang('de');
    expect(cardHtml({ ...base, xpAfter: 5000 }, levelSegments(0, 5000))).toContain('Level-Up!');
  });
});

const POP_SHARE = 320 / 1600;

describe('barKeyframes (#73 AC-3/AC-4)', () => {
  const widths = (kf: Keyframe[]) => kf.map(k => k.width);
  it('ohne Level-Up: von alt nach neu, ohne Sprung', () => {
    const kf = barKeyframes(levelSegments(100, 150));
    expect(kf).toHaveLength(2);
    expect(kf[0].width).toBe('0%');
    expect(parseFloat(kf[1].width as string)).toBeCloseTo(100 / 6, 5);
  });
  it('Level-Up: voll, Sprung auf 0, dann Rest; endet bei 80 %', () => {
    const kf = barKeyframes(levelSegments(90, 340));
    expect(widths(kf)).toEqual(['90%', '100%', '0%', '80%', '80%']);
    expect(kf[1].offset).toBe(kf[2].offset);
    expect(kf.at(-1)!.offset).toBe(1);
  });
  it('Zuwachs genau auf der Schwelle: Pop-Fenster hat volle Länge', () => {
    const segs = levelSegments(0, 100), j = jumpOffset(segs)!;
    expect(1 - j).toBeCloseTo(POP_SHARE, 10);
    expect(barKeyframes(segs).map(k => k.offset)).toEqual([0, j, j, j, 1]);
  });
  it('Mehrfach-Level-Up bleibt EINE Folge mit je einem Sprung pro Level', () => {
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
