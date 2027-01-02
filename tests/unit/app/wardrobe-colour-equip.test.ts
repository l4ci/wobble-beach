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

/** The real profile service behind the real Wardrobe screen: what a tap writes to the saved profile and to the worn figure. */
function wardrobe(inventory: string[]) {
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
  p.inventory.push(...inventory);
  S.stats[p.id]!.gold = 5000; S.stats[p.id]!.xp = thresholdFor(30);
  const { get } = fakeDom();
  vi.stubGlobal('CSS', { escape: (id: string) => id });
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('HTMLElement', class {});
  vi.stubGlobal('ResizeObserver', class { observe() {} });
  const ctx = fakePorts<InventoryPorts>({
    session: { get profile() { return S.profile; }, stats: S.stats },
    query: { blobColor: () => 'Orange', itemSeasons: () => ['winter'] }, router: { show() {} },
    actions: { focusMenuFigure() {}, buyItem: service.buyItem },
    profileActions: service.profileActions, sets: { list: COSMETIC_SETS, buySet: service.buySet, equipSet: service.equipSet, previewSet: service.previewSet },
  } as never);
  const screen = mountInventory(get('root') as unknown as HTMLElement, ctx);
  screen.show({ tab: 'seasonal:winter' });
  const target = (data: Record<string, string>) => ({ target: { closest: () => ({ dataset: data }) } });
  return { S, p, repo, screen, service,
    tapSet: (id: string, complete = false) => get('inv-grid').fire('click', target(complete ? { wearSet: id } : { buySet: id })),
    // Level 1 holds the groups (#2608); a Wobble category such as `color` sits in the second row under `wobble`.
    select: (id: string) => { get('inv-cats').fire('click', target({ chip: id })); },
    buy: () => get('inv-foot').fire('click', { target: { closest: (s: string) => s === 'button' ? { id: 'inv-buy', dataset: {} } : null } }),
    tap: (part: string) => get('inv-grid').fire('click', target({ part })),
    equip: () => get('inv-foot').fire('click', { target: { closest: (s: string) => s === 'button' ? { id: 'inv-buy', dataset: {} } : null } }) };
}

describe('equipping a colour after trying on a set', () => {
  const owned = ['bumps', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'color:Raureif'];

  it('a set that is only tried on: the equipped colour is saved and worn, the trial is over', async () => {
    const m = wardrobe(owned);
    m.tapSet('gingerbread');
    expect(m.screen.previewColor).toBe('Lebkuchen');
    m.tap('Raureif');
    m.equip();
    expect(m.p.color).toBe('Raureif');
    expect(m.screen.previewColor).toBeNull();
    expect(m.S.playerColor).toBe('Raureif'); expect(m.S.resolvedColor[0]).toBe('Raureif');
    expect(m.S.skins[0]).toEqual(m.p.skin);
    expect((await m.repo.loadProfiles()).profiles.find(q => q.id === m.p.id)?.color).toBe('Raureif');
  });

  it('an owned set that is worn: the equipped colour is saved', async () => {
    const m = wardrobe([...owned, ...COSMETIC_SETS.find(s => s.id === 'gingerbread')!.items]);
    m.tapSet('gingerbread', true);
    expect(m.screen.previewColor).toBe('Lebkuchen');
    m.equip();
    expect(m.p.color).toBe('Lebkuchen');
    m.tap('Raureif');
    m.equip();
    expect(m.p.color).toBe('Raureif');
    expect(m.screen.previewColor).toBeNull();
    expect((await m.repo.loadProfiles()).profiles.find(q => q.id === m.p.id)?.color).toBe('Raureif');
  });

  it('Sets tab trial, then the Colour tab: equipped colour saved', async () => {
    const m = wardrobe(owned);
    m.select('sets'); m.tapSet('gingerbread');
    m.select('color'); m.tap('Gelb'); m.equip();
    expect(m.p.color).toBe('Gelb');
    expect(m.screen.previewColor).toBeNull();
    expect(m.S.skins[0]).toEqual(m.p.skin);
  });

  it('set trial, then a locked colour bought in the step', async () => {
    const m = wardrobe(owned);
    m.tapSet('gingerbread');
    m.tap('Schneemann'); m.buy();
    await Promise.resolve();
    expect(m.p.inventory).toContain('color:Schneemann');
    expect(m.p.color).toBe('Schneemann');
    expect(m.screen.previewColor).toBeNull();
  });

  it('buy the set, then equip another colour', async () => {
    const m = wardrobe(owned);
    m.tapSet('gingerbread'); m.buy();
    await Promise.resolve();
    expect(m.p.inventory).toContain('color:Lebkuchen');
    m.tap('Raureif'); m.equip();
    expect(m.p.color).toBe('Raureif');
    expect(m.screen.previewColor).toBeNull();
  });
});
