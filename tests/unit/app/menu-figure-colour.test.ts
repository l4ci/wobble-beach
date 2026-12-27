import { beforeEach, describe, expect, it } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import * as G from '../../../src/game/session';
import { COLORS, type ColorName } from '../../../src/data/colors';
import type { GameMode } from '../../../src/config/rules';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { createPersistence } from '../../../src/app/persistence';
import { createProfileService } from '../../../src/app/profile-service';
import { seededRng } from '../../../src/sim/rng';
import { thresholdFor } from '../../../src/profile/level';
import { economyPortOf } from './support/economy-port';
import { fakeProfileUi } from './support/profile-ui';

/** The real profile service over a real session in the menu phase. */
function menu(mode: GameMode) {
  const rng = seededRng(1);
  const app = createAppState({ createFxState, rng });
  let ids = 0;
  const repo = new MemoryRepository(() => 'p' + ++ids);
  const persistence = createPersistence({ app, repo, deviceRepo: repo });
  const service = createProfileService({
    host: { app, repo, applyColors: (reroll: boolean) => G.applyColors(app, reroll, rng), twoHumans: () => G.twoHumans(app) },
    persistence: { reportSave: persistence.reportSave, saveProfile: persistence.saveProfile, saveStatsOf: persistence.saveStatsOf },
    quests: { activateQuestProfile() {}, settleQuestMatch() {}, settleQuestGiveUp() {}, settleQuestDeparture() {}, quests: { claim: async () => 0 } },
    ui: fakeProfileUi(),
    economy: { ...economyPortOf({ S: app.session, persistence: { saveProfile: persistence.saveProfile, saveStatsOf: persistence.saveStatsOf }, claimQuest: async () => 0 }), careerGoldOnServer: () => false },
  });
  const S = app.session;
  S.mode = mode;
  const p = service.createProfile({ name: 'Ada', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof service.createProfile>[0]);
  p.inventory.push('color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'color:Raureif');
  S.stats[p.id]!.gold = 5000; S.stats[p.id]!.xp = thresholdFor(30);
  const start = () => expect(G.newGame(app, { rng, profileOf: i => service.profileAt(i) })).toBe(true);
  const leave = () => G.toMainMenu(app, { rng, openMenu() {} });
  /** What the menu canvas draws on side 0: body and highlight. */
  const figure = () => [S.match.blobs[0].color, S.match.blobs[0].light];
  return { app, S, p, service, rng, start, leave, figure };
}
const paint = (c: ColorName) => [COLORS[c][0], COLORS[c][1]];

describe.each<GameMode>(['bots', 'bot', '2p', 'online', 'tournament'])('menu figure with saved mode %s (#2965)', mode => {
  let m: ReturnType<typeof menu>;
  beforeEach(() => { m = menu(mode); });

  it('shows the colour of a new profile', () => { expect(m.figure()).toEqual(paint('Blau')); });

  it('keeps an equipped colour', () => {
    m.service.equipItem('color:Rot');
    expect(m.p.color).toBe('Rot');
    expect(m.figure()).toEqual(paint('Rot'));
  });

  it('shows the pick of Random, and a colour equipped after it', () => {
    m.service.equipRandom('color');
    expect(m.p.colorRandom).toBe(true);
    expect(m.figure()).toEqual(paint(m.p.color));
    m.service.rerollRandomPicks(['color']);
    expect(m.figure()).toEqual(paint(m.p.color));
    m.service.equipItem('color:Rot');
    expect(m.p.colorRandom).toBeUndefined();
    expect(m.figure()).toEqual(paint('Rot'));
  });

  it('shows a colour that is bought', async () => {
    await m.service.buyItem('color:Schneemann');
    expect(m.p.color).toBe('Schneemann');
    expect(m.figure()).toEqual(paint('Schneemann'));
  });

  it('shows the colour of an own outfit slot and of a set', () => {
    m.service.equipItem('color:Rot');
    m.service.saveOutfit(0);
    m.service.equipItem('color:Gelb');
    m.service.wearOutfit(0);
    expect(m.figure()).toEqual(paint('Rot'));
    m.p.inventory.push('color:Lebkuchen');
    m.service.equipSet('gingerbread');
    expect(m.p.color).toBe('Lebkuchen');
    expect(m.figure()).toEqual(paint('Lebkuchen'));
  });

  it('shows the colour of the profile that the player switches to', () => {
    const other = m.service.newProfile({ name: 'Bo', color: 'Gelb', country: 'DE' });
    expect(m.figure()).toEqual(paint('Gelb'));
    m.service.switchProfile(m.p.id);
    expect(m.figure()).toEqual(paint('Blau'));
    m.service.switchProfile(other.id);
    expect(m.figure()).toEqual(paint('Gelb'));
  });
});

describe('menu figure and the colours of the match sides (#2965)', () => {
  it('stays in the profile colour on the way to Bot vs Bot and back', () => {
    const m = menu('bot');
    m.service.equipItem('color:Rot');
    for (const mode of ['bots', '2p', 'bots', 'bot'] as const) {
      m.S.mode = mode; G.applyColors(m.app, true, m.rng);
      expect(m.figure(), mode).toEqual(paint('Rot'));
    }
  });

  it('a Bot vs Bot match starts with two different random colours; leaving it shows the profile colour again', () => {
    const m = menu('bots');
    m.service.equipItem('color:Rot');
    const picks = [m.S.playerColor, m.S.botColorChoice], seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      m.start();
      const [a, b] = m.S.match.blobs.map(x => x.color);
      expect(a).not.toBe(b);
      seen.add(a);
      m.leave();
      expect(m.figure()).toEqual(paint('Rot'));
    }
    expect(seen.size).toBeGreaterThan(5);
    expect([m.S.playerColor, m.S.botColorChoice]).toEqual(picks);
  });

  it('the attract match keeps its random colours; its end shows the profile colour', () => {
    const m = menu('bot');
    m.service.equipItem('color:Rot');
    const seen = new Set<string>();
    for (let i = 0; i < 10; i++) {
      G.startAttract(m.app, { rng: m.rng, profileOf: () => null });
      seen.add(m.S.match.blobs[0].color);
      G.stopAttract(m.app, m.rng);
      expect(m.figure()).toEqual(paint('Rot'));
    }
    expect(seen.size).toBeGreaterThan(3);
  });

  it('two local players: the figure keeps the active profile, the setup shows the colour picked for the seat', () => {
    const m = menu('2p');
    m.S.devs[0] = 'wasd'; m.S.devs[1] = 'arrows';
    m.S.playerColor = 'Grün'; m.S.botColorChoice = 'Blau';
    G.applyColors(m.app, false, m.rng);
    expect(m.figure()).toEqual(paint('Blau'));
    expect([G.sideColor(m.app, 0), G.sideColor(m.app, 1)]).toEqual([COLORS['Grün'][0], COLORS.Blau[0]]);
    expect(m.S.match.blobs[1].color).not.toBe(m.S.match.blobs[0].color);
    m.start();
    expect(m.S.match.blobs.map(b => b.color)).toEqual([COLORS['Grün'][0], COLORS.Blau[0]]);
  });

  it('without a profile the pick stays', () => {
    const m = menu('2p');
    m.S.profile = null; m.S.playerColor = 'Grün'; m.S.botColorChoice = 'Rot';
    G.applyColors(m.app, false, m.rng);
    expect(m.figure()).toEqual(paint('Grün'));
  });
});
