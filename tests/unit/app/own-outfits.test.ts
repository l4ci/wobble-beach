import { cosmeticSetKey } from '../../../src/ui/text-keys';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import * as G from '../../../src/game/session';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { createPersistence } from '../../../src/app/persistence';
import { createProfileService } from '../../../src/app/profile-service';
import { seededRng } from '../../../src/sim/rng';
import { COSMETIC_SETS } from '../../../src/data/cosmetic-sets';
import { mountInventory, type InventoryPorts } from '../../../src/ui/screens/inventory';
import { thresholdFor } from '../../../src/profile/level';
import { fakeDom } from '../ui/fake-dom';
import { fakePorts } from '../ui/fake-ports';
import { economyPortOf } from './support/economy-port';
import { fakeProfileUi } from './support/profile-ui';

vi.mock('../../../src/render/ball-styles', async importOriginal => ({ ...(await importOriginal<object>()), ballThumb: () => 'thumb' }));
vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
afterEach(() => { vi.unstubAllGlobals(); });

import { t } from '../../../src/i18n';
/** The real profile service behind the real Wardrobe screen: what the outfit slots write to the profile and to the figure (#2687). */
function wardrobe(state: 'on' | 'signed-out' | 'off' = 'on') {
  const rng = seededRng(1);
  const app = createAppState({ createFxState, rng });
  const repo = new MemoryRepository(() => 'p1');
  const persistence = createPersistence({ app, repo, deviceRepo: repo });
  const service = createProfileService({
    host: { app, repo, applyColors: (reroll: boolean) => G.applyColors(app, reroll, rng), twoHumans: () => G.twoHumans(app) },
    persistence: { reportSave: persistence.reportSave, saveProfile: persistence.saveProfile, saveStatsOf: persistence.saveStatsOf },
    quests: { activateQuestProfile() {}, settleQuestMatch() {}, settleQuestGiveUp() {}, settleQuestDeparture() {}, quests: { claim: async () => 0 } },
    ui: fakeProfileUi(),
    economy: { ...economyPortOf({ S: app.session, persistence: { saveProfile: persistence.saveProfile, saveStatsOf: persistence.saveStatsOf }, claimQuest: async () => 0 }), careerGoldOnServer: () => false },
  });
  const S = app.session;
  const p = service.createProfile({ name: 'Ada', color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof service.createProfile>[0]);
  p.inventory.push('plain', 'cap', 'sunglasses', 'santahat', 'color:Raureif', 'color:Pink', 'ball:snowball');
  p.skin = { id: 'plain', parts: ['cap', 'sunglasses'] };
  S.stats[p.id]!.xp = thresholdFor(30);
  const { get } = fakeDom();
  vi.stubGlobal('CSS', { escape: (id: string) => id });
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('HTMLElement', class {});
  vi.stubGlobal('ResizeObserver', class { observe() {} });
  const signIn = vi.fn();
  const ctx = fakePorts<InventoryPorts>({
    session: { get profile() { return S.profile; }, stats: S.stats },
    query: { blobColor: () => 'Orange', itemSeasons: () => [] }, router: { show() {} },
    actions: { focusMenuFigure() {} },
    profileActions: service.profileActions, sets: { list: COSMETIC_SETS, buySet: service.buySet, equipSet: service.equipSet, previewSet: service.previewSet },
    outfits: { state: () => state, save: service.saveOutfit, wear: service.wearOutfit, preview: service.previewOutfit, signIn },
  } as never);
  const screen = mountInventory(get('root') as unknown as HTMLElement, ctx);
  screen.show({ tab: 'sets' });
  const grid = get('inv-grid'), foot = get('inv-foot');
  const onGrid = (data: Record<string, string>) => grid.fire('click', { target: { closest: () => ({ dataset: data }) } });
  const press = (id: string) => foot.fire('click', { target: { closest: (s: string) => s === 'button' ? { id, dataset: {} } : null } });
  return { S, p, repo, screen, service, signIn, grid, foot,
    slot: (i: number) => onGrid({ own: String(i) }), saveButton: () => onGrid({ ownSave: '' }), signInButton: () => onGrid({ ownSignin: '' }),
    set: (id: string) => onGrid({ wearSet: id }), primary: () => press('inv-buy'), cancel: () => press('inv-no'),
    saved: async () => (await repo.loadProfiles()).profiles[0]! };
}
const first = { skin: { id: 'plain', parts: ['cap', 'sunglasses'] }, color: 'Blau', ball: 'ball:logo' };
const other = { skin: { id: 'bumps', parts: ['santahat'] }, color: 'Pink', ball: 'ball:snowball' };

describe('own outfit sets in the Sets tab (#2687)', () => {
  it('one tap on an empty slot saves the worn outfit there', async () => {
    const m = wardrobe();
    expect(m.grid.innerHTML.match(/data-own="/g)).toHaveLength(5);
    m.slot(2);
    expect(m.p.outfits).toEqual([null, null, first]);
    expect((await m.saved()).outfits).toEqual([null, null, first]);
    expect(m.foot.hidden).toBe(true);
  });

  it('a tap on a used slot only previews it; Equip wears all of it at once, an empty place becomes empty', async () => {
    const m = wardrobe();
    m.p.outfits = [other as never]; m.p.colorRandom = m.p.ballRandom = true;
    m.screen.render();
    const save = vi.spyOn(m.repo, 'saveProfiles');
    m.slot(0);
    expect(m.S.skins[0]).toEqual(other.skin);
    expect([m.screen.previewColor, m.screen.previewBall]).toEqual(['Pink', 'ball:snowball']);
    expect(m.p).toMatchObject({ skin: first.skin, color: 'Blau', ball: 'ball:logo', colorRandom: true, ballRandom: true });
    expect(save).not.toHaveBeenCalled();
    expect(m.foot.innerHTML).toContain(t('screens.inv.equip'));
    m.primary();
    expect(m.p).toMatchObject(other);
    expect(m.p.colorRandom ?? m.p.ballRandom).toBeUndefined();
    expect(m.S.skins[0]).toEqual(other.skin);
    expect(m.S.playerColor).toBe('Pink');
    expect(save).toHaveBeenCalledTimes(1);
    expect(await m.saved()).toMatchObject(other);
    expect([m.screen.previewColor, m.foot.hidden]).toEqual([null, true]);
  });

  it('Cancel, a second tap and leaving the tab drop the preview', () => {
    const m = wardrobe();
    m.p.outfits = [other as never]; m.screen.render();
    for (const leave of [m.cancel, () => m.slot(0), () => m.screen.show({ tab: 'color' })]) {
      m.screen.show({ tab: 'sets' });
      m.slot(0);
      expect(m.S.skins[0]).toEqual(other.skin);
      leave();
      expect(m.S.skins[0]).toEqual(first.skin);
      expect(m.screen.previewBall).toBeNull();
      expect(m.p).toMatchObject(first);
    }
  });

  it('asks once before it replaces a used slot; Cancel keeps the slot', () => {
    const m = wardrobe();
    m.p.outfits = [other as never]; m.screen.render();
    m.saveButton();
    expect(m.foot.innerHTML).toContain(t('screens.inv.chooseSlot'));
    expect(m.foot.innerHTML).not.toContain('inv-buy"');   // nothing to confirm before a slot is chosen
    m.slot(0);
    expect(m.foot.innerHTML).toContain(t('screens.inv.replaceAsk', { n: 1 }));
    expect(m.p.outfits).toEqual([other]);
    m.cancel();
    expect([m.p.outfits, m.foot.hidden]).toEqual([[other], true]);
    m.saveButton(); m.slot(0); m.primary();
    expect(m.p.outfits).toEqual([first]);
    expect(m.foot.hidden).toBe(true);
  });

  it('a tap on an owned set only previews it, as Equip will wear it; Equip wears and saves it (#3321)', async () => {
    const m = wardrobe(), elf = COSMETIC_SETS.find(set => set.id === 'elf')!;
    m.p.inventory.push(...elf.items);
    m.screen.render();
    const save = vi.spyOn(m.repo, 'saveProfiles');
    m.set('elf');
    const tried = m.S.skins[0];
    expect(tried).not.toEqual(first.skin);
    expect(m.p).toMatchObject(first);
    expect(save).not.toHaveBeenCalled();
    expect(m.foot.innerHTML).toContain(t(cosmeticSetKey('elf')));
    expect(m.foot.innerHTML).toContain(t('screens.inv.equip'));
    m.primary();
    expect(m.p.skin).toEqual(tried);
    expect(m.S.skins[0]).toEqual(tried);
    expect(save).toHaveBeenCalledTimes(1);
    expect((await m.saved()).skin).toEqual(tried);
    expect(m.foot.innerHTML).toContain(t('screens.inv.equipped'));
    expect(m.grid.innerHTML).toMatch(/inv-set picked complete on" data-set="elf"/);
    m.set('elf');
    expect(m.foot.hidden).toBe(true);
    expect(m.S.skins[0]).toEqual(tried);
    // A worn set has nothing to try, also with an item the set does not cover.
    m.p.skin = { id: tried!.id, parts: [...tried!.parts, 'sunglasses'] };
    m.screen.render();
    const worn = m.S.skins[0];
    m.set('elf');
    expect(m.foot.innerHTML).toContain(t('screens.inv.equipped'));
    expect(m.S.skins[0]).toEqual(worn);
  });

  it('a second tap, another set, an own set, another tab and leaving drop the set preview', () => {
    const m = wardrobe(), elf = COSMETIC_SETS.find(set => set.id === 'elf')!;
    m.p.inventory.push(...elf.items);
    m.p.outfits = [other as never]; m.screen.render();
    const leaves = [() => m.set('elf'), () => m.set('chef'), () => m.slot(0), () => m.screen.show({ tab: 'color' }), () => m.screen.show({ tab: 'sets' })];
    for (const leave of leaves) {
      m.screen.show({ tab: 'sets' });
      m.set('elf');
      expect(m.S.skins[0]).not.toEqual(first.skin);
      const tried = m.S.skins[0];
      leave();
      expect(m.S.skins[0]).not.toEqual(tried);
      expect(m.p).toMatchObject(first);
    }
    m.screen.show({ tab: 'sets' });
    expect(m.S.skins[0]).toEqual(first.skin);
  });

  it('saves what is worn, never what is on trial', () => {
    const m = wardrobe();
    m.p.outfits = [other as never]; m.screen.render();
    m.slot(0); m.slot(1);
    expect(m.p.outfits).toEqual([other, first]);
    expect(m.S.skins[0]).toEqual(first.skin);
    m.slot(0); m.saveButton();
    expect(m.S.skins[0]).toEqual(first.skin);
    m.slot(3);
    expect(m.p.outfits).toEqual([other, first, null, first]);
  });

  it('saves the concrete colour and ball of a Random pick', () => {
    const m = wardrobe();
    m.p.colorRandom = m.p.ballRandom = true; m.p.color = 'Raureif'; m.p.ball = 'ball:snowball';
    m.slot(0);
    expect(m.p.outfits).toEqual([{ ...first, color: 'Raureif', ball: 'ball:snowball' }]);
    expect(m.p.colorRandom).toBe(true);
  });

  it('a built-in set ends the slot choice', () => {
    const m = wardrobe();
    m.saveButton(); m.set('santa');
    expect(m.foot.hidden).toBe(true);
    expect(m.p.outfits).toBeUndefined();
  });

  it('without an account it shows the way to sign in and saves nothing', () => {
    const m = wardrobe('signed-out');
    expect(m.grid.innerHTML).toContain(t('screens.inv.ownSignin', { n: 5 }));
    expect(m.grid.innerHTML).not.toContain('data-own="');
    m.slot(0); m.saveButton(); m.slot(0);
    expect(m.p.outfits).toBeUndefined();
    m.signInButton();
    expect(m.signIn).toHaveBeenCalledTimes(1);
    expect(wardrobe('off').grid.innerHTML).not.toContain(t('screens.inv.ownSets'));
  });
});
