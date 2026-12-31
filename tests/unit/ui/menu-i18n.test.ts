import { afterEach, describe, expect, it } from 'vitest';
import { setLang, t } from '../../../src/i18n';
import { controlHelpText } from '../../../src/ui/mode-defaults';
import { inventoryTile } from '../../../src/ui/screens/main-menu';
import { pauseMainLabel } from '../../../src/ui/screens/pause';
import { twoPlayerLock } from '../../../src/ui/device-lock';
import { DEV_LABEL } from '../../../src/ui/labels';
import { buildBracket, relabel } from '../../../src/tournament/bracket';
import { newTournament } from '../../../src/tournament/model';
import { seededRng } from '../../../src/sim/rng';
import { DEFAULT_BINDINGS } from '../../../src/config/bindings';

afterEach(() => setLang('de'));

describe('menu texts follow the language', () => {
  it.each([
    ['de', 'Match beenden', 'Aufgeben'],
    ['en', 'End match', 'Give up'],
  ] as const)('%s: bot vs bot offers end game instead of give up', (lang, endGame, giveUp) => {
    setLang(lang);
    for (const phase of ['countdown', 'serve', 'play', 'point', 'paused', 'over']) {
      expect(pauseMainLabel(phase, 'bots')).toBe(endGame);
    }
    for (const mode of ['bot', '2p', 'tournament', 'online'] as const) {
      expect(pauseMainLabel('play', mode)).toBe(giveUp);
    }
  });
  it('pause, inventory tile, 2-player lock', () => {
    expect(pauseMainLabel('play', 'bot')).toBe('Aufgeben');
    expect(inventoryTile(null).title).toBe('Umkleide: erst ein Profil anlegen');
    setLang('en');
    expect(pauseMainLabel('play', 'bot')).toBe('Give up');
    expect(pauseMainLabel('over', 'bot')).toBe('Leave');
    expect(inventoryTile(null).title).toBe('Wardrobe: create a profile first');
    expect(twoPlayerLock({ coarseOnly: true, shortSide: 375, gamepads: 0 }).reason).toBe('Two players need a tablet, a keyboard or a controller');
  });
  it('names the ways to play on one device by where and how many (#3000)', () => {
    const names = () => [t('menu.mode.groupLocal'), t('menu.mode.2p'), t('menu.mode.2pSub'), t('menu.mode.2v2'), t('menu.mode.2v2Sub')];
    expect(names()).toEqual(['Lokal', '1 gegen 1', 'Zwei Spieler, ein Gerät', '2 gegen 2', 'Freunde und Bots, ein Gerät']);
    setLang('en');
    expect(names()).toEqual(['Local', '1v1', 'Two players, one device', '2v2', 'Friends and bots, one device']);
  });
  it('control help and device names', () => {
    const base = { mode: 'bot', two: false, touchJump: 'tap', devices: ['auto', null] as ['auto', null], tiltDenied: false, bindings: DEFAULT_BINDINGS };
    expect(controlHelpText({ ...base, mode: 'bots' }).touch).toBe('Bot gegen Bot – Menü-Button pausiert.');
    expect(DEV_LABEL.mouse).toBe('Maus');
    setLang('en');
    expect(controlHelpText({ ...base, mode: 'bots' }).touch).toBe('Bot vs bot – the Menu button pauses.');
    expect(DEV_LABEL.tilt).toBe('Tilt');
  });
  it('relabel resets game names in the active language', () => {
    const tour = newTournament();
    tour.format = 'single';
    for (let i = 0; i < 4; i++) tour.players.push({ name: 'P' + i, color: 'red', device: 'auto', profileId: null, stats: { games: 0, wins: 0, points: 0, touches: 0, smashes: 0, faults: 0 } } as never);
    buildBracket(tour, seededRng(1));
    expect(tour.rounds[1][0].label).toBe('Finale');
    setLang('en');
    relabel(tour);
    expect(tour.rounds[1][0].label).toBe('Final');
    expect(tour.third!.label).toBe('Third-place match');
  });
});
