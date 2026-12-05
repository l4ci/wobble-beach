import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountShop, type ShopPorts } from '../../../src/ui/screens/shop';
import { featuredShop, shopGroups } from '../../../src/profile/shop';
import { COSMETIC_SETS } from '../../../src/data/cosmetic-sets';
import { activeSeasons } from '../../../src/data/seasons';
import { ACH, ownedCounts } from '../../../src/data/achievements';
import { newProfileStats } from '../../../src/profile/model';
import { achievementRow } from '../../../src/ui/components/achievement-row';
import { questLineRow } from '../../../src/ui/components/quests';
import type { QuestInstance } from '../../../src/config/quests';
import { t } from '../../../src/i18n';
import { stubDom } from '../../support/dom-stub';

// #1346 slice 4: a profile the server owns buys, claims and shows its numbers from the server; offline it asks for a connection.
vi.mock('../../../src/render/ball-styles', async importOriginal => ({ ...(await importOriginal<object>()), ballThumb: () => 'thumb' }));
afterEach(() => vi.unstubAllGlobals());
type Profile = NonNullable<ShopPorts['session']['profile']>;
type Mode = 'local' | 'live' | 'offline';

function mount(over: { mode?: Mode; busy?: boolean; localGold?: number; serverGold?: number; sets?: boolean } = {}, inFlight: { busy?: boolean } = over) {
  const d = stubDom(), profile = { id: 'p1', inventory: [] } as unknown as Profile, winter = activeSeasons(2026, 12, 1);
  const ctx: ShopPorts = {
    router: { show: vi.fn() }, home: { to: vi.fn() }, actions: { buyItem: vi.fn(() => true) }, session: { profile, stats: { p1: { gold: over.localGold ?? 1000 } as never }, showOwnedInShop: false },
    ...over.mode ? { economy: { shown: () => (over.mode === 'local' ? null : { gold: over.serverGold ?? 1000, xp: 0, pending: 0 }), mode: () => over.mode!, busy: () => inFlight.busy ?? false } } : {},
    ...over.sets ? { query: { itemSeasons: () => winter }, sets: { list: COSMETIC_SETS, buySet: vi.fn(() => false) } } : {},
  };
  return { d, ctx, screen: mountShop(d.root, ctx) };
}
const select = (m: ReturnType<typeof mount>, part: string) => m.d.get('shop-grid').fire('click', { target: { closest: () => ({ dataset: { part } }) } });
/** The first tile of the New tab (#1684: the shop has no category tabs). */
const firstNew = () => shopGroups(featuredShop().newest!.items, [])[0]!;
const footOf = (over: Parameters<typeof mount>[0]) => {
  const m = mount(over); m.screen.open(); select(m, firstNew().part);
  return { m, foot: m.d.get('shop-foot').innerHTML, status: m.d.get('shop-status').textContent };
};

describe('shop footer on a live profile', () => {
  it('local: the buy button reads as before and no live label shows', () => {
    const { foot } = footOf({ mode: 'local' });
    expect(foot).toContain(`>${t('screens.shop.buy')}<`);
    expect(foot).not.toContain('disabled');
  });
  it('live: buyable, enabled; the price check uses the server gold', () => {
    const { foot } = footOf({ mode: 'live', localGold: 5, serverGold: 1000 });
    expect(foot).toContain(`>${t('screens.shop.buy')}<`);
    const short = footOf({ mode: 'live', localGold: 5000, serverGold: 1 });
    expect(short.foot).toMatch(/disabled>Noch \d+ Gold</);
    expect(short.m.d.get('shop-gold').textContent).toBe('1');
  });
  it('offline: the buy button is disabled and asks for a connection, the status region says so', () => {
    const { foot, status } = footOf({ mode: 'offline' });
    expect(foot).toMatch(new RegExp(`id="shop-buy"[^>]*disabled>${t('screens.shop.needsConnection')}<`));
    expect(status).toContain(t('screens.shop.needsConnection'));
  });
  it('a purchase in flight: disabled, "Buying…"', () => {
    const { foot, status } = footOf({ mode: 'live', busy: true });
    expect(foot).toMatch(new RegExp(`id="shop-buy"[^>]*disabled>${t('screens.shop.buying')}<`));
    expect(status).toContain(t('screens.shop.buying'));
  });
  it('a pending purchase shows "Buying…" at once and re-renders when the answer comes', async () => {
    const inFlight = { busy: false }, m = mount({ mode: 'live' }, inFlight);
    let answer!: (v: boolean) => void;
    (m.ctx.actions.buyItem as ReturnType<typeof vi.fn>).mockImplementation(() => new Promise<boolean>(r => { answer = r; }));
    m.screen.open(); select(m, firstNew().part);
    const id = firstNew().items[0]!.id;
    inFlight.busy = true;
    m.d.get('shop-foot').fire('click', { target: { closest: () => ({ dataset: { buy: id } }) } });
    expect(m.d.get('shop-foot').innerHTML).toContain(t('screens.shop.buying'));
    inFlight.busy = false;
    answer(false);
    await Promise.resolve();
    expect(m.d.get('shop-foot').innerHTML).toContain(`>${t('screens.shop.buy')}<`);
  });
});

describe('sets tab on a live profile (#1523)', () => {
  const setFoot = (mode: Mode, inFlight: { busy?: boolean } = {}) => {
    const m = mount({ mode, sets: true }, inFlight); m.screen.open('sets');
    m.d.get('shop-grid').fire('click', { target: { closest: () => ({ dataset: { part: 'set:elf' } }) } });
    return { m, foot: m.d.get('shop-foot').innerHTML, status: m.d.get('shop-status').textContent };
  };
  it.each(['local', 'live'] as const)('%s: the set can be bought', mode => {
    const { foot, status } = setFoot(mode);
    expect(foot).toMatch(new RegExp(`data-buy-set="elf">${t('screens.shop.buy')}<`));
    expect(status).not.toContain(t('screens.shop.needsConnection'));
  });
  it('offline: the set button is disabled and asks for a connection, the status says so', () => {
    const { foot, status } = setFoot('offline');
    expect(foot).toMatch(new RegExp(`data-buy-set="elf" disabled>${t('screens.shop.needsConnection')}<`));
    expect(status).toContain(t('screens.shop.needsConnection'));
  });
  it('a pending set purchase shows "Buying…" at once and re-renders when the answer comes', async () => {
    const inFlight = { busy: false }, { m } = setFoot('live', inFlight);
    let answer!: (v: boolean) => void;
    (m.ctx.sets!.buySet as ReturnType<typeof vi.fn>).mockImplementation(() => new Promise<boolean>(r => { answer = r; }));
    inFlight.busy = true;
    m.d.get('shop-foot').fire('click', { target: { closest: () => ({ dataset: { buySet: 'elf' } }) } });
    expect(m.d.get('shop-foot').innerHTML).toContain(t('screens.shop.buying'));
    inFlight.busy = false;
    answer(false);
    await Promise.resolve();
    expect(m.d.get('shop-foot').innerHTML).toMatch(new RegExp(`data-buy-set="elf">${t('screens.shop.buy')}<`));
  });
});

describe('claim buttons offline', () => {
  const ach = ACH.find(a => a.id === 'wins')!, owned = ownedCounts([]);
  const stats = { ...newProfileStats(), wins: 20 };
  it('an achievement claim is disabled and names the missing connection', () => {
    const html = achievementRow(ach, stats, owned, { gold: true, claim: true, offline: true });
    expect(html).toMatch(/<button type="button" class="ach-claim" data-claim="wins" disabled title="[^"]+"/);
    expect(html).toContain(t('screens.shop.needsConnection'));
  });
  it('online or local, it is enabled as before', () => {
    expect(achievementRow(ach, stats, owned, { gold: true, claim: true })).not.toContain('disabled');
    expect(achievementRow(ach, stats, owned, { gold: true, claim: true, offline: false })).not.toContain('disabled');
  });
  const quest = { id: 'p1:daily:2026-11-16:A', typeId: 'D02', target: 20, progress: 20, gold: 5, params: {}, distinct: [] } as unknown as QuestInstance;
  it('a quest claim is disabled offline and enabled otherwise', () => {
    expect(questLineRow(quest, [], 'clock', true)).toMatch(/data-quest-claim="[^"]+" disabled title="[^"]+"/);
    expect(questLineRow(quest, [])).not.toContain('disabled');
  });
});
