/**
 * Cosmetic sets (#1282): existing items that belong together and sell as one offer. A set owns nothing of its own:
 * buying it buys the missing parts, so ownership, save and sync stay per item. "Cosmetic set" in code, because
 * "set" already means a volleyball set; the visible label is `screens.cosmeticSet.<id>`.
 */
/**
 * The categories of the Sets view (#1734), in their fixed display order. Holidays moves to the front while one of its sets is in
 * season (`setSections`); seasonal sets outside Holidays (Ski, Penguin, Halloween ghost, Mummy, Vampire) keep their theme and show a season mark.
 */
export const SET_CATEGORIES = ['beach', 'jobs', 'heroes', 'animals', 'spooky', 'sport', 'style', 'holidays'] as const;
export type SetCategory = typeof SET_CATEGORIES[number];

/** `category` is required: a set without one does not compile (#1734). */
export interface CosmeticSet { id: string; category: SetCategory; items: readonly string[] }

export const COSMETIC_SETS: readonly CosmeticSet[] = [
  { id: 'santa', category: 'holidays', items: ['santahat', 'santabeard', 'santaoutfit'] },
  { id: 'elf', category: 'holidays', items: ['elfhat', 'elfoutfit'] },
  // #1884/#1944: a set may end with one wobble colour and one ball that match its theme (Snowman, Gingerbread, Easter bunny,
  // Leprechaun, Halloween ghost, Hawaii, Sandcastle, Frog, Giraffe); a seasonal one only in a set of the same season. #2938 added
  // the balls of Bee, Cat, Sunset DJ and Leprechaun after these sets went on sale: an owner of the other parts completes the set with it.
  // #1686: sets from items already in the catalogue. Permanent first, then seasonal: a set with one seasonal part sells only in
  // that season, and holds seasonal parts of one season only. An item belongs to one set, in one colour: `cap:rot` is the red cap.
  { id: 'knight', category: 'heroes', items: ['knighthelmet', 'knightarmor'] },
  { id: 'robinhood', category: 'heroes', items: ['robinhoodhat', 'robinhoodtunic'] },
  { id: 'gentleman', category: 'style', items: ['tophat', 'blacksuit', 'bowtie'] },
  { id: 'cowboy', category: 'heroes', items: ['cowboyhat', 'cowboyvest'] },
  { id: 'viking', category: 'heroes', items: ['vikinghelmet', 'furvest'] },
  { id: 'olddiver', category: 'beach', items: ['divinghelmet', 'divingsuit'] },
  { id: 'chef', category: 'jobs', items: ['chefhat', 'apron'] },
  { id: 'lifeguard', category: 'jobs', items: ['cap:rot', 'lifeguardswimsuit', 'whistle'] },
  { id: 'ninja', category: 'heroes', items: ['headband', 'ninjasuit'] },
  { id: 'detective', category: 'jobs', items: ['deerstalker', 'checkedcoat', 'pipe'] },
  { id: 'pharaoh', category: 'heroes', items: ['nemes', 'goldcollar'] },
  { id: 'firefighter', category: 'jobs', items: ['firehelmet', 'firejacket'] },
  { id: 'doctor', category: 'jobs', items: ['headmirror', 'whitecoat', 'stethoscope'] },
  { id: 'samurai', category: 'heroes', items: ['kabuto', 'samuraiarmor'] },
  { id: 'mummy', category: 'spooky', items: ['mummywrap', 'mummybody'] },
  { id: 'pilot', category: 'jobs', items: ['aviatorcap', 'whitescarf'] },
  { id: 'roman', category: 'heroes', items: ['laurelwreath', 'toga'] },
  { id: 'bee', category: 'animals', items: ['beeantennae', 'beebody', 'ball:honeycomb'] },
  { id: 'pirate', category: 'heroes', items: ['pirate', 'eyepatch', 'piratebelt'] },
  { id: 'vampire', category: 'spooky', items: ['vampirecape', 'fangs'] },
  { id: 'snorkeller', category: 'beach', items: ['divingmask', 'snorkel', 'wetsuit'] },
  { id: 'hawaii', category: 'beach', items: ['pineapplehat', 'lei', 'hawaiishirt', 'ball:coconut'] },
  { id: 'champion', category: 'sport', items: ['visor', 'goldmedal', 'volleyballjersey'] },
  // #1742: the six sets of the #1686 scope comment, each item in its default colour.
  { id: 'ballerina', category: 'style', items: ['bun', 'tutu'] },
  { id: 'rockstar', category: 'style', items: ['pompadour', 'starglasses', 'jumpsuit'] },
  { id: 'nerd', category: 'style', items: ['combover', 'nerdglasses', 'necktie'] },
  { id: 'rapper', category: 'style', items: ['sunglasses', 'goldchain', 'tracksuit'] },
  { id: 'tourist', category: 'beach', items: ['camera', 'heartglasses', 'stripedswimsuit'] },
  // #1728: beach set from new items.
  { id: 'surfer', category: 'beach', items: ['surferhair', 'boardshorts', 'shellnecklace'] },
  { id: 'leprechaun', category: 'holidays', items: ['leprechaunhat', 'leprechaunsuit', 'color:Kleeblatt', 'ball:luckycoin'] },
  { id: 'easterbunny', category: 'holidays', items: ['bunnyears', 'bunnynose', 'eastereggcostume', 'color:Ostereier', 'ball:easteregg'] },
  { id: 'halloweenghost', category: 'spooky', items: ['witchhat', 'ghostsheet', 'ball:pumpkin'] },
  { id: 'snowman', category: 'holidays', items: ['carrotnose', 'charcoaleyes', 'bobblebeanie', 'color:Schneemann', 'ball:snowball'] },
  { id: 'gingerbread', category: 'holidays', items: ['icingoutfit', 'icingsmile', 'candyeyes', 'icingswirl', 'color:Lebkuchen'] },
  { id: 'ski', category: 'sport', items: ['earmuffs', 'skigoggles', 'skisuit'] },
  { id: 'penguin', category: 'animals', items: ['penguincostume', 'scarf'] },
  // #1729: beach sets of new items; permanent. Shark and Seagull are beach animals and sit in Animals (#1734 ruling).
  { id: 'shark', category: 'animals', items: ['sharkhood', 'sharkbody'] },
  // #1733: the Seagull beach set; a beach animal like the Shark (#1734 ruling).
  { id: 'seagull', category: 'animals', items: ['seagullhood', 'seagullbody'] },
  // #1732: the Sandcastle beach set.
  { id: 'sandcastle', category: 'beach', items: ['sandcastlehat', 'bucketspadebelt', 'color:Sand', 'ball:beach'] },
  // #1730: the Ice cream seller beach set; Beach, not Jobs (maintainer ruling on #1734).
  { id: 'icecream', category: 'beach', items: ['sellerhat', 'stripedapron', 'icecreamcone'] },
  // #1727: animal sets, the existing head in its default colour plus a new body of that colour; permanent.
  { id: 'frog', category: 'animals', items: ['froghood', 'frogbody', 'color:Frosch'] },
  { id: 'panda', category: 'animals', items: ['pandahood', 'pandabody'] },
  { id: 'cat', category: 'animals', items: ['catears', 'catbody', 'ball:yarn'] },
  { id: 'chicken', category: 'animals', items: ['chickencomb', 'chickenbody'] },
  { id: 'crab', category: 'animals', items: ['crabclawhat', 'crabbody'] },
  { id: 'octopus', category: 'animals', items: ['octopushat', 'octopusbody'] },
  { id: 'giraffe', category: 'animals', items: ['giraffehorns', 'giraffebody', 'color:Giraffe'] },
  { id: 'lion', category: 'animals', items: ['lionmane', 'lionbody'] },
  { id: 'rallyclub', category: 'sport', items: ['rallyband', 'sashjersey'] },
  { id: 'moonjelly', category: 'animals', items: ['jellyhood', 'jellyskirt'] },
  { id: 'referee', category: 'sport', items: ['signalwhistle', 'refereeshirt'] },
  { id: 'sunsetdj', category: 'style', items: ['headphones', 'equaliser', 'ball:vinyl'] },
  { id: 'harbourkeeper', category: 'beach', items: ['lighthouse', 'raincoat'] },
  // #2924, first group; permanent. The bodybuilder's lifting belt is drawn on the shirt, because both need the body slot.
  { id: 'unicorn', category: 'animals', items: ['unicornhorn', 'unicornmane', 'unicornbody', 'color:Einhorn'] },
  { id: 'bodybuilder', category: 'sport', items: ['sweatband', 'muscleshirt'] },
  { id: 'astronaut', category: 'jobs', items: ['glasshelmet', 'spacesuit', 'ball:moon'] },
  { id: 'jetpilot', category: 'jobs', items: ['jethelmet', 'oxygenmask', 'flightsuit'] },
  // #2924, second group; permanent. Vest and polo shirt, cape and sash, beard and moustache each share a slot, so each pair is one item.
  { id: 'golfer', category: 'sport', items: ['flatcap', 'argylevest', 'ball:golf'] },
  { id: 'maskedavenger', category: 'heroes', items: ['avengerhat', 'avengermask', 'avengercape'] },
  { id: 'musketeer', category: 'heroes', items: ['musketeerhat', 'musketeerbeard', 'musketeertabard'] },
  { id: 'soldier', category: 'jobs', items: ['soldierhelmet', 'camouniform', 'dogtags', 'color:Tarnfarbe'] },
  // #2924, third group; permanent. The wizard hat is the existing item.
  { id: 'robot', category: 'heroes', items: ['robothead', 'roboteyes', 'robotbody', 'ball:robot'] },
  { id: 'dinosaur', category: 'animals', items: ['dinohood', 'dinobody'] },
  { id: 'wizard', category: 'heroes', items: ['wizard', 'wizardbeard', 'wizardrobe'] },
  { id: 'flamingo', category: 'animals', items: ['flamingohood', 'flamingobody'] },
  // #2924, fourth group; permanent. The clown nose is the existing item. The builder's tool belt is drawn on the vest, because both need the
  // body slot. The farmer has an own hat, because the straw hat with flowers sells only at Midsummer.
  { id: 'dragon', category: 'animals', items: ['dragonhood', 'dragonflame', 'dragonbody', 'ball:dragonegg'] },
  { id: 'alien', category: 'heroes', items: ['alienantennae', 'alieneyes', 'aliensuit', 'ball:saucer'] },
  { id: 'clown', category: 'jobs', items: ['clownwig', 'clownnose', 'clownsuit'] },
  { id: 'farmer', category: 'jobs', items: ['farmerhat', 'farmerstraw', 'farmeroveralls', 'ball:haybale'] },
  { id: 'builder', category: 'jobs', items: ['hardhat', 'buildervest'] },
  // #2947: own hero sets; permanent. The superhero suit is the existing item. The hero cape shares the body slot with the suit, so it stays out.
  { id: 'classichero', category: 'heroes', items: ['eyemask', 'superherosuit'] },
  { id: 'moonowl', category: 'heroes', items: ['owlmask', 'feathercape'] },
  { id: 'beetlehero', category: 'heroes', items: ['beetlegoggles', 'wingcase'] },
  { id: 'badgerhero', category: 'heroes', items: ['badgermask', 'furcollar', 'knotscarf'] },
  { id: 'coloursquad', category: 'heroes', items: ['squadhelmet', 'squadsuit', 'squadscarf'] },
  // The walrus moustache is the existing item; the cowboy hat belongs to the cowboy set.
  { id: 'sheriff', category: 'heroes', items: ['sheriffhat', 'walrus', 'sheriffcoat'] },
  { id: 'bathtime', category: 'style', items: ['showercap', 'foambeard', 'duckring'] },
  { id: 'racingdriver', category: 'sport', items: ['racinghelmet', 'racingsuit', 'ball:tyre'] },
  // The champion's belt is part of the robe: both would need the body slot.
  { id: 'boxer', category: 'sport', items: ['headguard', 'boxerrobe'] },
  // An own white band, because the headband belongs to the ninja.
  { id: 'karate', category: 'sport', items: ['karateband', 'karatesuit'] },
  // Cape and trunks are one part: both would need the body slot.
  { id: 'wrestler', category: 'sport', items: ['wrestlermask', 'wrestleroutfit'] },
  { id: 'caveman', category: 'heroes', items: ['bonehair', 'cavebeard', 'cavefur', 'ball:fossil'] },
  { id: 'jester', category: 'style', items: ['jestercap', 'jestersuit'] },
  { id: 'merfolk', category: 'beach', items: ['shellcrown', 'merfolktail', 'pearlnecklace'] },
  // The sleep mask hangs round the neck, so the eyes stay free.
  { id: 'pyjamaparty', category: 'style', items: ['nightcap', 'sleepmask', 'pyjamas'] },
  { id: 'beekeeper', category: 'jobs', items: ['beekeeperhat', 'beekeepersuit'] },
  { id: 'butterfly', category: 'style', items: ['tuliphat', 'dandelion', 'butterflywings', 'color:Blumenwiese', 'ball:blossom'] },
  { id: 'beachholiday', category: 'beach', items: ['parasolhat', 'mirrorshades', 'melontrunks', 'color:Eistrio', 'ball:palm'] },
  { id: 'autumnwind', category: 'style', items: ['acornhat', 'cheekleaf', 'windponcho', 'color:Herbstlaub', 'ball:leaf'] },
];

/** A set costs the sum of its missing parts minus this share, rounded down to whole gold. */
export const SET_DISCOUNT_PERCENT = 20;

export const cosmeticSetById = (id: string): CosmeticSet | undefined => COSMETIC_SETS.find(s => s.id === id);

/** Balls that joined a set after it went on sale (#2938): the set needs them to be complete, the sets achievement does not. */
const ADDED_AFTER_SALE: ReadonlySet<string> = new Set(['ball:honeycomb', 'ball:yarn', 'ball:vinyl', 'ball:luckycoin']);

/** Number of sets the sets achievement counts: every part is in the inventory, except a ball the set got later. */
export const completeSets = (inventory: readonly string[], sets: readonly CosmeticSet[] = COSMETIC_SETS): number =>
  sets.filter(s => s.items.every(id => ADDED_AFTER_SALE.has(id) || inventory.includes(id))).length;
