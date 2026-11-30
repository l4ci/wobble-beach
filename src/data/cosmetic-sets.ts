/**
 * Cosmetic sets (#1282): existing items that belong together and sell as one offer. A set owns nothing of its own:
 * buying it buys the missing parts, so ownership, save and sync stay per item. "Cosmetic set" in code, because
 * "set" already means a volleyball set; the visible label is `screens.cosmeticSet.<id>`.
 */
export interface CosmeticSet { id: string; items: readonly string[] }

export const COSMETIC_SETS: readonly CosmeticSet[] = [
  { id: 'santa', items: ['santahat', 'santabeard', 'santaoutfit'] },
  { id: 'elf', items: ['elfhat', 'elfoutfit'] },
  // #1686: sets from items already in the catalogue. Permanent first, then seasonal: a set with one seasonal part sells only in
  // that season, and holds seasonal parts of one season only. An item belongs to one set, in one colour: `cap:rot` is the red cap.
  { id: 'knight', items: ['knighthelmet', 'knightarmor'] },
  { id: 'robinhood', items: ['robinhoodhat', 'robinhoodtunic'] },
  { id: 'gentleman', items: ['tophat', 'blacksuit', 'bowtie'] },
  { id: 'cowboy', items: ['cowboyhat', 'cowboyvest'] },
  { id: 'viking', items: ['vikinghelmet', 'furvest'] },
  { id: 'olddiver', items: ['divinghelmet', 'divingsuit'] },
  { id: 'chef', items: ['chefhat', 'apron'] },
  { id: 'lifeguard', items: ['cap:rot', 'lifeguardswimsuit', 'whistle'] },
  { id: 'ninja', items: ['headband', 'ninjasuit'] },
  { id: 'detective', items: ['deerstalker', 'checkedcoat', 'pipe'] },
  { id: 'pharaoh', items: ['nemes', 'goldcollar'] },
  { id: 'firefighter', items: ['firehelmet', 'firejacket'] },
  { id: 'doctor', items: ['headmirror', 'whitecoat', 'stethoscope'] },
  { id: 'samurai', items: ['kabuto', 'samuraiarmor'] },
  { id: 'mummy', items: ['mummywrap', 'mummybody'] },
  { id: 'pilot', items: ['aviatorcap', 'whitescarf'] },
  { id: 'roman', items: ['laurelwreath', 'toga'] },
  { id: 'bee', items: ['beeantennae', 'beebody'] },
  { id: 'pirate', items: ['pirate', 'eyepatch', 'piratebelt'] },
  { id: 'vampire', items: ['vampirecape', 'fangs'] },
  { id: 'snorkeller', items: ['divingmask', 'snorkel', 'wetsuit'] },
  { id: 'hawaii', items: ['pineapplehat', 'lei', 'hawaiishirt'] },
  { id: 'champion', items: ['visor', 'goldmedal', 'volleyballjersey'] },
  // #1742: the six sets of the #1686 scope comment, each item in its default colour.
  { id: 'ballerina', items: ['bun', 'tutu'] },
  { id: 'rockstar', items: ['pompadour', 'starglasses', 'jumpsuit'] },
  { id: 'nerd', items: ['combover', 'nerdglasses', 'necktie'] },
  { id: 'rapper', items: ['sunglasses', 'goldchain', 'tracksuit'] },
  { id: 'tourist', items: ['camera', 'heartglasses', 'stripedswimsuit'] },
  // #1728: beach set from new items.
  { id: 'surfer', items: ['surferhair', 'boardshorts', 'shellnecklace'] },
  { id: 'leprechaun', items: ['leprechaunhat', 'leprechaunsuit'] },
  { id: 'easterbunny', items: ['bunnyears', 'bunnynose', 'eastereggcostume'] },
  { id: 'halloweenghost', items: ['witchhat', 'ghostsheet'] },
  { id: 'snowman', items: ['carrotnose', 'charcoaleyes', 'bobblebeanie'] },
  { id: 'ski', items: ['earmuffs', 'skigoggles', 'skisuit'] },
  { id: 'penguin', items: ['penguincostume', 'scarf'] },
  // #1729: beach sets of new items; permanent, the category "Beach" (#1734) groups them later.
  { id: 'shark', items: ['sharkhood', 'sharkbody'] },
  // #1733: the Seagull beach set.
  { id: 'seagull', items: ['seagullhood', 'seagullbody'] },
  // #1732: the Sandcastle beach set.
  { id: 'sandcastle', items: ['sandcastlehat', 'bucketspadebelt'] },
  // #1730: the Ice cream seller beach set.
  { id: 'icecream', items: ['sellerhat', 'stripedapron', 'icecreamcone'] },
  // #1727: animal sets, the existing head in its default colour plus a new body of that colour; permanent.
  { id: 'frog', items: ['froghood', 'frogbody'] },
  { id: 'panda', items: ['pandahood', 'pandabody'] },
  { id: 'cat', items: ['catears', 'catbody'] },
  { id: 'chicken', items: ['chickencomb', 'chickenbody'] },
  { id: 'crab', items: ['crabclawhat', 'crabbody'] },
  { id: 'octopus', items: ['octopushat', 'octopusbody'] },
  { id: 'giraffe', items: ['giraffehorns', 'giraffebody'] },
  { id: 'lion', items: ['lionmane', 'lionbody'] },
];

/** A set costs the sum of its missing parts minus this share, rounded down to whole gold. */
export const SET_DISCOUNT_PERCENT = 20;

export const cosmeticSetById = (id: string): CosmeticSet | undefined => COSMETIC_SETS.find(s => s.id === id);

/** Number of sets whose every part is in the inventory. */
export const completeSets = (inventory: readonly string[], sets: readonly CosmeticSet[] = COSMETIC_SETS): number =>
  sets.filter(s => s.items.every(id => inventory.includes(id))).length;
