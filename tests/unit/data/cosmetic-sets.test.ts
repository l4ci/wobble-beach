import { expect, it } from 'vitest';
import { COSMETIC_SETS, SET_CATEGORIES, completeSets, cosmeticSetById, type CosmeticSet } from '../../../src/data/cosmetic-sets';
import { cosmeticById, itemById } from '../../../src/data/items';
import { priceOf } from '../../../src/data/rarity';
import { releaseOf } from '../../../src/data/releases';

/** Catalogue invariants also cover colours and balls, which have no wearable slot. */
function validSets(sets: readonly CosmeticSet[]): boolean {
  const ids = sets.flatMap(s => s.items);
  const partKeys = ids.map(id => itemById(id)?.part ?? id);
  return new Set(sets.map(s => s.id)).size === sets.length && new Set(partKeys).size === partKeys.length && sets.every(set => {
    const items = set.items.map(cosmeticById);
    const slots = items.map(i => i && ('slot' in i ? i.slot : i.kind));
    const seasons = items.map(i => i?.season).filter(Boolean);
    return items.every(i => i && i.price > 0 && !('level' in i && i.level !== undefined)) &&
      new Set(slots).size === slots.length && set.items.length >= 2 && new Set(seasons).size <= 1;
  });
}

it('every set has sold parts, one per slot or kind, from one season and in one set only', () => {
  expect(validSets(COSMETIC_SETS)).toBe(true);
});

it('rejects duplicate colours, balls, slots, free parts, level rewards, short sets and shared ids', () => {
  const set = (items: string[]): CosmeticSet => ({ id: 'test', category: 'style', items });
  for (const items of [
    ['color:Schneemann', 'color:Raureif'], ['ball:snowball', 'ball:beach'], ['cap', 'santahat'],
    ['color:Blau', 'santahat'], ['ball:logo', 'santahat'], ['cap:gold', 'santahat'], ['santahat'],
    ['nosuchpart', 'santahat'], ['santahat', 'mummybody'],
  ]) expect(validSets([set(items)]), items.join(', ')).toBe(false);
  expect(validSets([set(['color:Schneemann', 'ball:snowball']), { ...set(['color:Schneemann', 'scarf']), id: 'other' }])).toBe(false);
});

it('ships Santa and Elf from the Christmas items', () => {
  expect(cosmeticSetById('santa')?.items).toEqual(['santahat', 'santabeard', 'santaoutfit']);
  expect(cosmeticSetById('elf')?.items).toEqual(['elfhat', 'elfoutfit']);
});

it('counts complete sets only', () => {
  expect(completeSets(['santahat', 'santabeard'])).toBe(0);
  expect(completeSets(['santahat', 'santabeard', 'santaoutfit', 'elfhat'])).toBe(1);
  expect(completeSets(['santahat', 'santabeard', 'santaoutfit', 'elfhat', 'elfoutfit'])).toBe(2);
});

/** A set's wearable parts; its colour and ball are pinned on their own in MATCHING. */
const isColourOrBall = (id: string) => id.startsWith('color:') || id.startsWith('ball:');
const wearables = (id: string) => cosmeticSetById(id)?.items.filter(i => !isColourOrBall(i));

// #1884 put a colour and a ball into the Snowman set; #1944 adds the approved table (orchestrator relay round 33: rows A1 to
// A7 and B3). Every other set has neither, and the colour and ball come after the wearable parts.
const MATCHING: Readonly<Record<string, readonly string[]>> = {
  hawaii: ['ball:coconut'],
  leprechaun: ['color:Kleeblatt', 'ball:luckycoin'],
  easterbunny: ['color:Ostereier', 'ball:easteregg'],
  halloweenghost: ['ball:pumpkin'],
  snowman: ['color:Schneemann', 'ball:snowball'],
  gingerbread: ['color:Lebkuchen'],
  sandcastle: ['color:Sand', 'ball:beach'],
  frog: ['color:Frosch'],
  giraffe: ['color:Giraffe'],
  unicorn: ['color:Einhorn'],
  butterfly: ['color:Blumenwiese', 'ball:blossom'],
  beachholiday: ['color:Eistrio', 'ball:palm'],
  autumnwind: ['color:Herbstlaub', 'ball:leaf'],
  astronaut: ['ball:moon'],
  golfer: ['ball:golf'],
  soldier: ['color:Tarnfarbe'],
  robot: ['ball:robot'],
  dragon: ['ball:dragonegg'],
  alien: ['ball:saucer'],
  farmer: ['ball:haybale'],
  racingdriver: ['ball:tyre'],
  caveman: ['ball:fossil'],
  // #2938: four sets already on sale got a ball (issue decision, 2026-12-26).
  bee: ['ball:honeycomb'],
  cat: ['ball:yarn'],
  sunsetdj: ['ball:vinyl'],
};

it('gives the approved sets their matching colour and ball, after the wearable parts, and no other set either (#1944)', () => {
  const extras = Object.fromEntries(COSMETIC_SETS.map(s => [s.id, s.items.filter(isColourOrBall)]).filter(([, e]) => e.length));
  expect(extras).toEqual(MATCHING);
  for (const set of COSMETIC_SETS) {
    const firstExtra = set.items.findIndex(isColourOrBall);
    if (firstExtra >= 0) expect(set.items.slice(firstExtra).every(isColourOrBall), set.id).toBe(true);
  }
});

// #1686: the confirmed list (orchestrator decision on AC-1, round 29). A colour variant is its own item id (`cap:rot`), so a
// set entry names one colour (ruling 5) and only that colour is owned, priced and worn for the set (ruling 6).
const CONFIRMED: Readonly<Record<string, readonly string[]>> = {
  knight: ['knighthelmet', 'knightarmor'],
  robinhood: ['robinhoodhat', 'robinhoodtunic'],
  gentleman: ['tophat', 'blacksuit', 'bowtie'],
  cowboy: ['cowboyhat', 'cowboyvest'],
  viking: ['vikinghelmet', 'furvest'],
  olddiver: ['divinghelmet', 'divingsuit'],
  chef: ['chefhat', 'apron'],
  lifeguard: ['cap:rot', 'lifeguardswimsuit', 'whistle'],
  ninja: ['headband', 'ninjasuit'],
  detective: ['deerstalker', 'checkedcoat', 'pipe'],
  pharaoh: ['nemes', 'goldcollar'],
  firefighter: ['firehelmet', 'firejacket'],
  doctor: ['headmirror', 'whitecoat', 'stethoscope'],
  samurai: ['kabuto', 'samuraiarmor'],
  mummy: ['mummywrap', 'mummybody'],
  pilot: ['aviatorcap', 'whitescarf'],
  roman: ['laurelwreath', 'toga'],
  bee: ['beeantennae', 'beebody'],
  pirate: ['pirate', 'eyepatch', 'piratebelt'],
  vampire: ['vampirecape', 'fangs'],
  snorkeller: ['divingmask', 'snorkel', 'wetsuit'],
  hawaii: ['pineapplehat', 'lei', 'hawaiishirt'],
  champion: ['visor', 'goldmedal', 'volleyballjersey'],
  // #1742: the six sets of the #1686 scope comment; each item in its default colour.
  ballerina: ['bun', 'tutu'],
  rockstar: ['pompadour', 'starglasses', 'jumpsuit'],
  nerd: ['combover', 'nerdglasses', 'necktie'],
  rapper: ['sunglasses', 'goldchain', 'tracksuit'],
  tourist: ['camera', 'heartglasses', 'stripedswimsuit'],
  leprechaun: ['leprechaunhat', 'leprechaunsuit'],
  easterbunny: ['bunnyears', 'bunnynose', 'eastereggcostume'],
  halloweenghost: ['witchhat', 'ghostsheet'],
  snowman: ['carrotnose', 'charcoaleyes', 'bobblebeanie'],
  gingerbread: ['icingoutfit', 'icingsmile', 'candyeyes', 'icingswirl'],
  ski: ['earmuffs', 'skigoggles', 'skisuit'],
  penguin: ['penguincostume', 'scarf'],
};

// #1727: animal sets, each the existing head item in its default colour plus a new body of the same colour.
const ANIMALS: Readonly<Record<string, readonly [string, string]>> = {
  frog: ['froghood', 'frogbody'],
  panda: ['pandahood', 'pandabody'],
  cat: ['catears', 'catbody'],
  chicken: ['chickencomb', 'chickenbody'],
  crab: ['crabclawhat', 'crabbody'],
  octopus: ['octopushat', 'octopusbody'],
  giraffe: ['giraffehorns', 'giraffebody'],
  lion: ['lionmane', 'lionbody'],
};

const COLLECTION: Record<string, string[]> = {
  rallyclub: ['rallyband', 'sashjersey'],
  moonjelly: ['jellyhood', 'jellyskirt'],
  referee: ['signalwhistle', 'refereeshirt'],
  sunsetdj: ['headphones', 'equaliser'],
  harbourkeeper: ['lighthouse', 'raincoat'],
};

// #2924, first group. The bodybuilder's lifting belt is part of the shirt: both need the body slot.
const COSTUMES: Record<string, string[]> = {
  unicorn: ['unicornhorn', 'unicornmane', 'unicornbody'],
  bodybuilder: ['sweatband', 'muscleshirt'],
  astronaut: ['glasshelmet', 'spacesuit'],
  jetpilot: ['jethelmet', 'oxygenmask', 'flightsuit'],
  // Second group. Vest and polo shirt, cape and sash, beard and moustache each need one slot, so each pair is one item.
  golfer: ['flatcap', 'argylevest'],
  maskedavenger: ['avengerhat', 'avengermask', 'avengercape'],
  musketeer: ['musketeerhat', 'musketeerbeard', 'musketeertabard'],
  soldier: ['soldierhelmet', 'camouniform', 'dogtags'],
  // Third group. The wizard hat is the existing item.
  robot: ['robothead', 'roboteyes', 'robotbody'],
  dinosaur: ['dinohood', 'dinobody'],
  wizard: ['wizard', 'wizardbeard', 'wizardrobe'],
  flamingo: ['flamingohood', 'flamingobody'],
  // Fourth group. The clown nose is the existing item.
  dragon: ['dragonhood', 'dragonflame', 'dragonbody'],
  alien: ['alienantennae', 'alieneyes', 'aliensuit'],
  clown: ['clownwig', 'clownnose', 'clownsuit'],
  farmer: ['farmerhat', 'farmerstraw', 'farmeroveralls'],
  builder: ['hardhat', 'buildervest'],
  // #2947: own heroes. The superhero suit is the existing item.
  classichero: ['eyemask', 'superherosuit'],
  moonowl: ['owlmask', 'feathercape'],
  beetlehero: ['beetlegoggles', 'wingcase'],
  badgerhero: ['badgermask', 'furcollar', 'knotscarf'],
  coloursquad: ['squadhelmet', 'squadsuit', 'squadscarf'],
  // The walrus moustache is the existing item.
  sheriff: ['sheriffhat', 'walrus', 'sheriffcoat'],
  // The shower cap is the existing item; the old swim ring stays as it is.
  bathtime: ['showercap', 'foambeard', 'duckring'],
  racingdriver: ['racinghelmet', 'racingsuit'],
  boxer: ['headguard', 'boxerrobe'],
  // The karate set has an own white band, because the headband belongs to the ninja.
  karate: ['karateband', 'karatesuit'],
  wrestler: ['wrestlermask', 'wrestleroutfit'],
  caveman: ['bonehair', 'cavebeard', 'cavefur'],
  jester: ['jestercap', 'jestersuit'],
  merfolk: ['shellcrown', 'merfolktail', 'pearlnecklace'],
  pyjamaparty: ['nightcap', 'sleepmask', 'pyjamas'],
  beekeeper: ['beekeeperhat', 'beekeepersuit'],
  butterfly: ['tuliphat', 'dandelion', 'butterflywings'],
  beachholiday: ['parasolhat', 'mirrorshades', 'melontrunks'],
  autumnwind: ['acornhat', 'cheekleaf', 'windponcho'],
};

it('preserves the established sets and appends the wardrobe additions and the costumes of #2924', () => {
  const order = Object.keys(CONFIRMED);
  order.splice(order.indexOf('tourist') + 1, 0, 'surfer'); // #1728: the Surfer beach set follows the #1742 sets
  expect(COSMETIC_SETS.map(s => s.id)).toEqual(['santa', 'elf', ...order, 'shark', 'seagull', 'sandcastle', 'icecream', ...Object.keys(ANIMALS), ...Object.keys(COLLECTION), ...Object.keys(COSTUMES)]);
  for (const [id, items] of Object.entries({ ...CONFIRMED, ...COLLECTION, ...COSTUMES })) expect(wearables(id), id).toEqual(items);
});

it('an item, in any colour, belongs to one set only (ruling 1)', () => {
  const parts = COSMETIC_SETS.flatMap(s => s.items.map(id => itemById(id)?.part ?? id));
  expect(parts.filter((p, i) => parts.indexOf(p) !== i)).toEqual([]);
});

it('a set holds seasonal parts of one season only, so a set is permanent or of one season (rulings 3 and 4)', () => {
  const seasonOf = (set: { items: readonly string[] }) => [...new Set(set.items.map(id => cosmeticById(id)!.season).filter(Boolean))];
  for (const set of COSMETIC_SETS) expect(seasonOf(set).length, set.id).toBeLessThanOrEqual(1);
  const seasonal = Object.fromEntries(COSMETIC_SETS.filter(s => seasonOf(s).length).map(s => [s.id, seasonOf(s)[0]]));
  expect(seasonal).toEqual({ santa: 'christmas', elf: 'christmas', leprechaun: 'stPatrick', easterbunny: 'easter', halloweenghost: 'halloween', snowman: 'winter', gingerbread: 'winter', ski: 'winter', penguin: 'winter', butterfly: 'spring', beachholiday: 'summer', autumnwind: 'autumn',
    mummy: 'halloween', vampire: 'halloween' });   // #1735: Mummy and Vampire get the Halloween season
});

// #1728: the Surfer beach set, three new permanent items, one per slot, each sold alone.
it('ships the Surfer set from three new permanent items', () => {
  expect(cosmeticSetById('surfer')?.items).toEqual(['surferhair', 'boardshorts', 'shellnecklace']);
  expect(['surferhair', 'boardshorts', 'shellnecklace'].map(id => itemById(id)?.slot)).toEqual(['hair', 'body', 'neck']);
  for (const id of ['surferhair', 'boardshorts', 'shellnecklace']) expect(itemById(id)?.season, id).toBeUndefined();
});

// #1729: the Shark beach set, two new items. Beach sets stay permanent (maintainer, #1734); each part sells alone too.
it('ships the permanent Shark set of a new hood and a new finned body', () => {
  expect(cosmeticSetById('shark')?.items).toEqual(['sharkhood', 'sharkbody']);
  expect(['sharkhood', 'sharkbody'].map(id => itemById(id)?.slot)).toEqual(['head-top', 'body']);
  expect(['sharkhood', 'sharkbody'].map(id => itemById(id)?.season)).toEqual([undefined, undefined]);
  expect(['sharkhood', 'sharkbody'].map(id => itemById(id)?.price)).toEqual(['sharkhood', 'sharkbody'].map(priceOf));
});

// #1734: one category per set; the type makes `category` required, so a set without one does not compile.
it('every set belongs to exactly one known category, and every category holds a set', () => {
  for (const set of COSMETIC_SETS) expect(SET_CATEGORIES, set.id).toContain(set.category);
  for (const category of SET_CATEGORIES) expect(COSMETIC_SETS.some(s => s.category === category), category).toBe(true);
  // @ts-expect-error a set without a category cannot be registered
  const missing: CosmeticSet = { id: 'x', items: ['santahat', 'elfhat'] };
  expect(missing.id).toBe('x');
});

it('holiday sets sit in Holidays; Ski and Penguin keep their theme (settled in round 29)', () => {
  const of = (id: string) => cosmeticSetById(id)?.category;
  expect(['santa', 'elf', 'snowman', 'leprechaun', 'easterbunny'].map(of)).toEqual(Array(5).fill('holidays'));
  expect([of('ski'), of('penguin'), of('shark'), of('seagull')]).toEqual(['sport', 'animals', 'animals', 'animals']);
  expect(['frog', 'panda', 'cat', 'chicken', 'crab', 'octopus', 'giraffe', 'lion'].map(of)).toEqual(Array(8).fill('animals'));
  expect(['surfer', 'sandcastle', 'icecream', 'snorkeller', 'hawaii', 'tourist', 'olddiver'].map(of)).toEqual(Array(7).fill('beach'));
});

// #1730: the Ice cream seller beach set, three new items, each in its only colour (#1686 ruling 5); permanent, each sells alone.
it('ships the permanent Ice cream seller set of a paper hat, a striped apron and a cone', () => {
  const ids = ['sellerhat', 'stripedapron', 'icecreamcone'];
  expect(cosmeticSetById('icecream')?.items).toEqual(ids);
  expect(ids.map(id => itemById(id)?.slot)).toEqual(['head-top', 'body', 'mouth']);
  expect(ids.map(id => itemById(id)?.season)).toEqual([undefined, undefined, undefined]);
  expect(ids.map(id => itemById(id)?.price)).toEqual(ids.map(priceOf));
});

// #1733: the Seagull beach set, two new items. Beach sets stay permanent (maintainer, #1734); each part sells alone too.
it('ships the permanent Seagull set of a new hood and a new body', () => {
  expect(cosmeticSetById('seagull')?.items).toEqual(['seagullhood', 'seagullbody']);
  expect(['seagullhood', 'seagullbody'].map(id => itemById(id)?.slot)).toEqual(['head-top', 'body']);
  expect(['seagullhood', 'seagullbody'].map(id => itemById(id)?.season)).toEqual([undefined, undefined]);
  expect(['seagullhood', 'seagullbody'].map(id => itemById(id)?.price)).toEqual(['seagullhood', 'seagullbody'].map(priceOf));
});

// #1732: the Sandcastle beach set, two new items. Beach sets stay permanent (#1734); each part sells alone too.
it('ships the permanent Sandcastle set of a new sandcastle hat and a new bucket and spade belt', () => {
  const items = ['sandcastlehat', 'bucketspadebelt'];
  expect(wearables('sandcastle')).toEqual(items);
  expect(items.map(id => itemById(id)?.slot)).toEqual(['head-top', 'body']);
  expect(items.map(id => itemById(id)?.season)).toEqual([undefined, undefined]);
  expect(items.map(id => itemById(id)?.price)).toEqual(items.map(priceOf));
});

// #1727: one new permanent body per animal head; it sells alone at the price of the other costume bodies.
it('ships the eight permanent animal sets of an existing head and a new body', () => {
  for (const [id, [head, body]] of Object.entries(ANIMALS)) {
    expect(wearables(id), id).toEqual([head, body]);
    expect(itemById(body)?.slot, body).toBe('body');
    expect([itemById(head)?.season, itemById(body)?.season], id).toEqual([undefined, undefined]);
    expect(priceOf(body), body).toBe(priceOf('sharkbody'));
  }
});

// #2924: every part is permanent and sells alone too; nine new items (one a colour), the space suit and the moon ball are reused.
it('ships the golfer, masked avenger, musketeer and soldier sets in their categories, one item per slot', () => {
  expect(['golfer', 'maskedavenger', 'musketeer', 'soldier'].map(id => cosmeticSetById(id)?.category)).toEqual(['sport', 'heroes', 'heroes', 'jobs']);
  const slots = (id: string) => wearables(id)?.map(item => itemById(item)?.slot);
  expect(slots('golfer')).toEqual(['head-top', 'body']);
  expect(slots('maskedavenger')).toEqual(['head-top', 'eye-line', 'body']);
  expect(slots('musketeer')).toEqual(['head-top', 'mouth', 'body']);
  expect(slots('soldier')).toEqual(['head-top', 'body', 'neck']);
});

it('ships the robot, dinosaur, wizard and flamingo sets in their categories, one item per slot', () => {
  expect(['robot', 'dinosaur', 'wizard', 'flamingo'].map(id => cosmeticSetById(id)?.category)).toEqual(['heroes', 'animals', 'heroes', 'animals']);
  const slots = (id: string) => wearables(id)?.map(item => itemById(item)?.slot);
  expect(slots('robot')).toEqual(['head-top', 'eyes', 'body']);
  expect(slots('dinosaur')).toEqual(['head-top', 'body']);
  expect(slots('wizard')).toEqual(['head-top', 'mouth', 'body']);
  expect(slots('flamingo')).toEqual(['head-top', 'body']);
});

it('ships the dragon, alien, clown, farmer and builder sets all year in 0.38.0, one item per slot', () => {
  const ids = ['dragon', 'alien', 'clown', 'farmer', 'builder'];
  expect(ids.map(id => cosmeticSetById(id)?.category)).toEqual(['animals', 'heroes', 'jobs', 'jobs', 'jobs']);
  const slots = (id: string) => wearables(id)?.map(item => itemById(item)?.slot);
  expect(slots('dragon')).toEqual(['head-top', 'mouth', 'body']);
  expect(slots('alien')).toEqual(['head-top', 'eyes', 'body']);
  expect(slots('clown')).toEqual(['hair', 'eye-line', 'body']);
  expect(slots('farmer')).toEqual(['head-top', 'mouth', 'body']);
  expect(slots('builder')).toEqual(['head-top', 'body']);
  const records = ids.flatMap(id => wearables(id) ?? []).filter(id => id !== 'clownnose').map(id => cosmeticById(id));
  expect(records.map(item => [item && releaseOf(item), item?.season])).toEqual(records.map(() => ['0.38.0', undefined]));
});

it('ships the own hero and fun sets all year in 0.38.0, one item per slot (#2947)', () => {
  const ids = ['classichero', 'moonowl', 'beetlehero', 'badgerhero', 'coloursquad', 'sheriff', 'bathtime'];
  expect(ids.map(id => cosmeticSetById(id)?.category)).toEqual(ids.map(id => id === 'bathtime' ? 'style' : 'heroes'));
  const slots = (id: string) => wearables(id)?.map(item => itemById(item)?.slot);
  expect(slots('classichero')).toEqual(['eye-line', 'body']);
  expect(slots('moonowl')).toEqual(['head-top', 'body']);
  expect(slots('beetlehero')).toEqual(['head-top', 'body']);
  expect(slots('badgerhero')).toEqual(['head-top', 'body', 'neck']);
  expect(slots('coloursquad')).toEqual(['head-top', 'body', 'neck']);
  expect(slots('sheriff')).toEqual(['head-top', 'mouth', 'body']);
  expect(slots('bathtime')).toEqual(['head-top', 'mouth', 'body']);
  const records = ids.flatMap(id => wearables(id) ?? []).filter(id => !['superherosuit', 'walrus', 'showercap'].includes(id)).map(id => cosmeticById(id));
  expect(records.map(item => [item && releaseOf(item), item?.season])).toEqual(records.map(() => ['0.38.0', undefined]));
});

it('ships the racing driver, boxer, karate and wrestler sets all year in 0.38.0, one item per slot', () => {
  const ids = ['racingdriver', 'boxer', 'karate', 'wrestler'];
  expect(ids.map(id => cosmeticSetById(id)?.category)).toEqual(ids.map(() => 'sport'));
  for (const id of ids) expect(wearables(id)?.map(item => itemById(item)?.slot), id).toEqual(['head-top', 'body']);
  const records = ids.flatMap(id => wearables(id) ?? []).map(id => cosmeticById(id));
  expect(records.map(item => [item && releaseOf(item), item?.season])).toEqual(records.map(() => ['0.38.0', undefined]));
});

it('ships the caveman, jester, merfolk, pyjama party and beekeeper sets all year in 0.38.0, one item per slot', () => {
  const ids = ['caveman', 'jester', 'merfolk', 'pyjamaparty', 'beekeeper'];
  expect(ids.map(id => cosmeticSetById(id)?.category)).toEqual(['heroes', 'style', 'beach', 'style', 'jobs']);
  const slots = (id: string) => wearables(id)?.map(item => itemById(item)?.slot);
  expect(ids.map(slots)).toEqual([['hair', 'mouth', 'body'], ['head-top', 'body'], ['head-top', 'body', 'neck'], ['head-top', 'neck', 'body'], ['head-top', 'body']]);
  const records = ids.flatMap(id => wearables(id) ?? []).map(id => cosmeticById(id));
  expect(records.map(item => [item && releaseOf(item), item?.season])).toEqual(records.map(() => ['0.38.0', undefined]));
});

it('ships the unicorn, bodybuilder, astronaut and fighter pilot sets as permanent items, one per slot', () => {
  expect(['unicorn', 'bodybuilder', 'astronaut', 'jetpilot'].map(id => cosmeticSetById(id)?.category)).toEqual(['animals', 'sport', 'jobs', 'jobs']);
  const slots = (id: string) => wearables(id)?.map(item => itemById(item)?.slot);
  expect(slots('unicorn')).toEqual(['head-top', 'hair', 'body']);
  expect(slots('bodybuilder')).toEqual(['head-top', 'body']);
  expect(slots('astronaut')).toEqual(['head-top', 'body']);
  expect(slots('jetpilot')).toEqual(['head-top', 'mouth', 'body']);
  const limited: Readonly<Record<string, string>> = { butterfly: 'spring', beachholiday: 'summer', autumnwind: 'autumn' };   // #3143
  for (const set of Object.keys(COSTUMES)) for (const id of cosmeticSetById(set)!.items) {
    expect(cosmeticById(id)?.season, id).toBe(limited[set]);
    expect(cosmeticById(id)?.price, id).toBe(priceOf(id));
    expect(priceOf(id), id).toBeGreaterThan(0);
  }
});
