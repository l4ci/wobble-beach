import { describe, expect, it } from 'vitest';
import { buy, buyStatus, shopItems } from '../../../src/profile/shop';
import { createEconomyPort } from '../../../src/app/economy-port';
import { thresholdFor } from '../../../src/profile/level';
import { newProfileStats } from '../../../src/profile/model';
import { ITEMS, FREE_ITEMS, ITEM_SLOT_ORDER, itemById, itemInSeason, type Item } from '../../../src/data/items';
import { priceOf } from '../../../src/data/rarity';
import { withItem } from '../../../src/profile/inventory';
import { resolveSkin } from '../../../src/render/skins/registry';
import type { Profile } from '../../../src/config/types';
import { SEASON_IDS, type SeasonId } from '../../../src/data/seasons';
import { BALL_ITEMS, DEFAULT_BALL } from '../../../src/data/balls';
import { decodeProfiles, encodeProfiles } from '../../../src/storage/profile-codec';
import { normalizeCurrentCollection } from '../../../src/storage/account-protocol';
import { toDocs, fromDocs } from '../../../src/storage/sync-docs';
import { KEYS } from '../../../src/storage/keys';
import { equip, equipBall } from '../../../src/profile/inventory';

const profile = (inventory: string[] = [...FREE_ITEMS]): Profile => ({
  id: 'p1', name: 'T', color: 'Blau', device: 'auto', ball: DEFAULT_BALL, ballEquipmentVersion: 2, country: 'DE',
  skin: { id: 'bumps', parts: [] }, inventory,
});
const bodyItems = (seasons: readonly SeasonId[] = []) => shopItems(seasons).filter((item): item is Item => 'slot' in item);
const withGold = (gold: number) => ({ ...newProfileStats(), xp: thresholdFor(30), gold, goldEarned: gold });

describe('shopItems', () => {
  // The Vampire cape is a Halloween part (#1735): it sells and is bought in the Halloween window; the others sell all year.
  const halloween: readonly SeasonId[] = ['halloween'];
  it.each([
    ['vampirecape', [440, 440, 470]],
    ['overalls', [60, 60, 60]],
    ['tutu', [240, 260, 270]],
  ] as const)('sells and equips %s with two distinct color variants', (part, prices) => {
    const clothes = bodyItems(halloween).filter(i => i.part === part);
    expect(clothes.map(item => item.price)).toEqual(prices);
    expect(clothes.every(i => i.slot === 'body')).toBe(true);
    expect(new Set(clothes.filter(i => i.tint).map(i => i.tint!.fill)).size).toBeGreaterThanOrEqual(2);
    const p = profile(['bumps', 'lei', 'leatherbelt']), st = withGold(5000);
    p.skin.parts = ['lei', 'leatherbelt'];
    for (const item of clothes) {
      buy(p, st, item.id, halloween);
      p.skin = equip(p, item.id);
      expect(p.skin.parts).toEqual(['lei', item.id]);
      expect(resolveSkin(p.skin).parts.map(p => p.id)).toEqual(['lei', part]);
    }
  });
  it('sells round eyes in four named eye colors', () => {
    expect(bodyItems().filter(i => i.part === 'roundeyes').map(i => i.id)).toEqual([
      'roundeyes', 'roundeyes:blau', 'roundeyes:grün', 'roundeyes:braun', 'roundeyes:lila',
    ]);
  });
  it('sells eleven permanent eye styles, nine of them in blue, green, brown and purple', () => {
    const eyes = bodyItems().filter(i => i.slot === 'eyes');
    expect([...new Set(eyes.map(i => i.part))]).toEqual(['roundeyes', 'cateyes', 'buttoneyes', 'sleepyeyes', 'cyclops', 'googlyeyes', 'stareyes', 'hearteyes', 'pixeleyes', 'roboteyes', 'alieneyes']);
    for (const part of ['roundeyes', 'cateyes', 'buttoneyes', 'sleepyeyes', 'cyclops', 'googlyeyes', 'stareyes', 'hearteyes', 'pixeleyes']) {
      expect(eyes.filter(i => i.part === part).map(i => i.id)).toEqual([
        part, ...['blau', 'grün', 'braun', 'lila'].map(v => `${part}:${v}`),
      ]);
    }
  });
  it('buys and equips the five-spike head through the existing catalog', () => {
    expect(shopItems().find(i => i.id === 'spiky')).toMatchObject({ slot: 'headShape', price: 240 });
    const p = profile(), st = withGold(250);
    buy(p, st, 'spiky');
    expect(st.gold).toBe(10);
    expect(p.inventory).toContain('spiky');
    p.skin = withItem(p.skin, 'spiky');
    expect(resolveSkin(p.skin).headShape.id).toBe('spiky');
  });
  it.each([
    ['scallophead', 'stareyes:blau', 'cheekbolt:rosa', 'sailorcollar'],
    ['wavehead', 'hearteyes:grün', 'zincstripe:blau', 'sharktooth'],
    ['scallophead', 'pixeleyes:lila', 'sunsticker', 'beachpass'],
  ])('buys, wears and restores %s with %s across all four slots', (id, eyes, detail, neck) => {
    const p = profile(), st = withGold(5000);
    for (const part of [id, eyes, detail, neck]) {
      buy(p, st, part);
      p.skin = equip(p, part);
    }
    const restored = decodeProfiles(encodeProfiles([p]), p.id, () => 'unused').profiles[0];
    expect(restored.skin.id).toBe(id);
    expect(restored.skin.parts.slice().sort()).toEqual([eyes, detail, neck].sort());
    expect(resolveSkin(restored.skin).headShape.id).toBe(id);
  });
  it('lists every in-season item except the free ones', () => {
    expect(shopItems().map(i => i.id).sort()).toEqual([...ITEMS, ...BALL_ITEMS].filter(i => !FREE_ITEMS.includes(i.id) && !(itemById(i.id)?.level !== undefined) && itemInSeason(i, [])).map(i => i.id).sort());
    expect(shopItems().every(i => i.price > 0)).toBe(true);
  });
  it('groups items by slot in ITEM_SLOT_ORDER, keeping catalog order inside a slot', () => {
    const rank = (id: string) => ITEM_SLOT_ORDER.indexOf(itemById(id)!.slot);
    const ranks = bodyItems().map(i => rank(i.id));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    const eye = bodyItems().filter(i => i.slot === 'eye-line').map(i => i.id);
    expect(eye).toEqual(ITEMS.filter(i => i.slot === 'eye-line' && itemInSeason(i, [])).map(i => i.id));
  });
});

describe('buyStatus', () => {
  it('buyable when gold covers the price (exactly too)', () => {
    expect(buyStatus(profile(), withGold(priceOf('cap')), 'cap')).toEqual({ kind: 'buyable' });
  });
  it('short reports the missing gold', () => {
    expect(buyStatus(profile(), withGold(priceOf('cap') - 20), 'cap')).toEqual({ kind: 'short', missing: 20 });
  });
  it('owned wins over gold', () => {
    expect(buyStatus(profile(['bumps', 'cap']), withGold(999), 'cap')).toEqual({ kind: 'owned' });
  });
});

describe('rarity purchase gates', () => {
  const atLevel = (level: number, gold = 5000) => ({ ...withGold(gold), xp: thresholdFor(level) });

  it.each([
    ['shell', 'cap:lila', 10],
    ['starfish', 'spiky', 20],
    ['pearl', 'pirate:lila', 30],
  ] as const)('%s item is locked below its gate and buyable exactly at it', (_rarity, id, gate) => {
    expect(buyStatus(profile(), atLevel(gate - 1), id)).toEqual({ kind: 'level', level: gate });
    expect(buyStatus(profile(), { ...withGold(5000), xp: thresholdFor(gate) - 1 }, id)).toEqual({ kind: 'level', level: gate });
    expect(buyStatus(profile(), atLevel(gate), id)).toEqual({ kind: 'buyable' });
  });

  it('pebble is buyable at the minimum player level of 1', () => {
    expect(buyStatus(profile(), atLevel(1), 'cap')).toEqual({ kind: 'buyable' });
  });
  it('level refusal precedes missing gold', () => {
    expect(buyStatus(profile(), atLevel(9, 0), 'cap:lila')).toEqual({ kind: 'level', level: 10 });
    expect(buyStatus(profile(), atLevel(10, 0), 'cap:lila')).toEqual({ kind: 'short', missing: priceOf('cap:lila') });
  });
  it('seasonal Pearl items are exempt in season and still unavailable out of season', () => {
    expect(buyStatus(profile(), atLevel(1), 'vampirecape', ['halloween'])).toEqual({ kind: 'buyable' });
    expect(buyStatus(profile(), atLevel(30), 'vampirecape')).toEqual({ kind: 'season', season: 'halloween' });
  });
  it('unrated Gold stays buyable and reward items stay reserved for their level', () => {
    expect(buyStatus(profile(), atLevel(1), 'color:Gold')).toEqual({ kind: 'buyable' });
    expect(buyStatus(profile(), atLevel(30), 'headband:gold')).toEqual({ kind: 'level', level: 5 });
  });
  it('owned Pearl items stay owned and wearable at level 1', () => {
    const p = profile([...FREE_ITEMS, 'pirate:lila']);
    expect(buyStatus(p, atLevel(1, 0), 'pirate:lila')).toEqual({ kind: 'owned' });
    expect(equip(p, 'pirate:lila').parts).toContain('pirate:lila');
  });
  it('local adapter refuses below the gate without writes, then charges the price at the gate', async () => {
    const p = profile(), st = atLevel(9), saved: string[] = [];
    const { port } = createEconomyPort({
      stats: () => st, saveProfile: () => { saved.push('profile'); }, saveStats: () => { saved.push('stats'); },
      claimQuest: async () => 0,
    });
    const inventory = [...p.inventory];
    expect(await port.buyItem(p, 'cap:lila')).toEqual({ kind: 'refused', status: { kind: 'level', level: 10 }, unlocks: [] });
    expect(p.inventory).toEqual(inventory);
    expect(st.gold).toBe(5000);
    expect(saved).toEqual([]);
    st.xp = thresholdFor(10);
    expect(p.inventory).toEqual(inventory);
    expect(await port.buyItem(p, 'cap:lila')).toMatchObject({ kind: 'bought' });
    expect(st.gold).toBe(5000 - priceOf('cap:lila'));
    expect(p.inventory).toContain('cap:lila');
    expect(saved).toEqual(['profile', 'stats']);
  });
});

describe('buy', () => {
  it('buys an eye color while preserving previously owned glasses', () => {
    const p = profile(['bumps', 'sunglasses']), st = withGold(200);
    buy(p, st, 'roundeyes:blau');
    expect(st.gold).toBe(180);
    expect(p.inventory).toEqual(['bumps', 'sunglasses', 'roundeyes:blau']);
  });
  it('buys the gold chain and metal variants, replaces the lei and keeps the belt', () => {
    const ids = ['goldchain', 'goldchain:silber', 'goldchain:roségold'];
    expect(bodyItems().filter(i => i.part === 'goldchain').map(i => i.id)).toEqual(ids);
    const p = profile(['bumps', 'lei', 'leatherbelt']);
    p.skin.parts = ['lei', 'leatherbelt'];
    const st = withGold(500);
    for (const id of ids) {
      buy(p, st, id);
      expect(buyStatus(p, st, id)).toEqual({ kind: 'owned' });
      p.skin = equip(p, id);
      expect(p.skin.parts).toEqual(['leatherbelt', id]);
      expect(itemById(id)!.slot).toBe('neck');
    }
    expect(st.gold).toBe(0);
    expect(p.inventory).toEqual(['bumps', 'lei', 'leatherbelt', ...ids]);
    expect(itemById('goldchain')!.price).toBe(110);
    expect(itemById('goldchain:silber')!.price).toBe(130);
    expect(itemById('goldchain:roségold')!.price).toBe(260);
  });
  it('deducts the price and adds the item to the inventory', () => {
    const p = profile(), st = withGold(priceOf('plain') + 10);
    buy(p, st, 'plain');
    expect(st.gold).toBe(10);
    expect(p.inventory).toEqual([...FREE_ITEMS, 'plain']);
  });
  it('throws and changes nothing when gold is short', () => {
    const p = profile(), st = withGold(59);
    expect(() => buy(p, st, 'cap')).toThrow();
    expect(st.gold).toBe(59);
    expect(p.inventory).toEqual([...FREE_ITEMS]);
  });
  it('throws when the item is already owned', () => {
    const p = profile(['bumps', 'cap']), st = withGold(500);
    expect(() => buy(p, st, 'cap')).toThrow();
    expect(st.gold).toBe(500);
  });
  it('throws for an unknown item', () => {
    expect(() => buy(profile(), withGold(500), 'nope')).toThrow();
  });
  it('charges 60 gold for the red cap', () => {
    const p = profile(), st = withGold(5000);
    buy(p, st, 'cap:rot');
    expect(st.gold).toBe(5000 - priceOf('cap:rot'));
  });
});

/** #2938: the permanent balls by price. */
const NEW_BALLS = {
  40: ['ball:lollipop', 'ball:stitched', 'ball:haybale'],
  110: ['ball:sushi', 'ball:dragonfruit', 'ball:bowling', 'ball:marble', 'ball:vinyl', 'ball:yarn', 'ball:turtle', 'ball:ladybird', 'ball:honeycomb', 'ball:tyre', 'ball:fossil'],
  220: ['ball:hedgehog', 'ball:galaxy', 'ball:ringedplanet', 'ball:saucer', 'ball:dragonegg'],
} as const;
const NEW_SEASON_BALLS = { 'ball:hearts': 'valentine', 'ball:fireworks': 'newYear', 'ball:luckycoin': 'stPatrick' } as const;

it('sells the balls of #2938 at the approved prices, three of them only in their season', () => {
  const priceIn = (id: string, seasons: readonly SeasonId[] = []) => shopItems(seasons).find(i => i.id === id)?.price;
  for (const [price, ids] of Object.entries(NEW_BALLS)) for (const id of ids) expect(priceIn(id), id).toBe(Number(price));
  for (const [id, season] of Object.entries(NEW_SEASON_BALLS)) {
    expect(priceIn(id, [season]), id).toBe(110);
    expect(SEASON_IDS.filter(s => priceIn(id, [s]) !== undefined), id).toEqual([season]);
    expect(priceIn(id), id).toBeUndefined();
  }
});

it('offers all forty-four permanent paid balls through the shared purchase catalogue', () => {
  const balls = shopItems().filter(i => i.id.startsWith('ball:'));
  expect(balls).toHaveLength(44);
  const paid = ['ball:white', 'ball:swirl', 'ball:beach', 'ball:panels', 'ball:leather', 'ball:football', 'ball:basketball', 'ball:tennis',
    'ball:sunset', 'ball:watermelon', 'ball:smiley', 'ball:donut', 'ball:coconut', 'ball:eight', 'ball:pizza', 'ball:moon',
    'ball:rainbow', 'ball:earth', 'ball:pufferfish', 'ball:disco', 'ball:eyeball', 'ball:citrus', 'ball:compass', 'ball:golf', 'ball:robot',
    ...Object.values(NEW_BALLS).flat()];
  expect(Object.fromEntries(balls.map(ball => [ball.id, ball.price]))).toEqual(Object.fromEntries(paid.map(id => [id, priceOf(id)])));
  expect(balls.some(i => i.id === 'ball:logo')).toBe(false);
});


it('purchases and equips a ball through reload and current account normalization exactly once', () => {
  const p = profile(), st = withGold(350);
  buy(p, st, 'ball:white');
  p.ball = equipBall(p, 'ball:white');
  expect(st.gold).toBe(310);
  expect(p.skin).toEqual({ id: 'bumps', parts: [] });
  const snapshot = structuredClone({ p, st });
  expect(() => buy(p, st, 'ball:white')).toThrow();
  expect(() => buy(p, { ...st, gold: 109 }, 'ball:donut')).toThrow();
  expect({ p, st }).toEqual(snapshot);
  const local = { [KEYS.identities]: encodeProfiles([p]), [KEYS.stats(p.id)]: JSON.stringify(st) };
  const cloud = normalizeCurrentCollection(toDocs(local, 1))!;
  expect(cloud).not.toBeNull();
  const restored = fromDocs(cloud);
  expect(decodeProfiles(restored[KEYS.identities], p.id, () => 'unused').profiles[0]).toEqual(p);
  expect(JSON.parse(restored[KEYS.stats(p.id)]).gold).toBe(310);
});
