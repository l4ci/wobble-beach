/** Four shop rarities. Prices and placement are a look-check proposal for #1106.
 * A weekly quest pays 100 or 150 gold: an entry item fits one reward, a Pearl takes saving.
 * Free/level rewards remain unsold; Gold retains its decided 1000-gold exception.
 */
export const RARITIES = {
  pebble: { price: 60 },
  shell: { price: 110 },
  starfish: { price: 200 },
  pearl: { price: 400 },
} as const;
export type Rarity = keyof typeof RARITIES;

/** Default tier of each part; explicit variant overrides below can move one colour independently. */
const PART_RARITY: Readonly<Record<string, Rarity>> = {
  plain: 'starfish', spiky: 'starfish',
  roundeyes: 'pebble', cateyes: 'pebble', buttoneyes: 'pebble', sleepyeyes: 'pebble', cyclops: 'shell',
  sunglasses: 'pebble', cap: 'pebble', headband: 'pebble',
  napoleon: 'starfish', crown: 'starfish', pirate: 'starfish', wizard: 'starfish',
  bikehelmet: 'shell', soldierhelmet: 'shell',
  shorthair: 'pebble', sidepart: 'pebble', curls: 'shell', mohawk: 'shell', longhair: 'shell', bun: 'pebble', pompadour: 'shell',
  walrus: 'pebble', handlebar: 'pebble', pencil: 'pebble', chevron: 'pebble', fumanchu: 'shell',
  lipstick: 'pebble', biggrin: 'pebble', tongue: 'pebble', lollipop: 'pebble', fangs: 'shell',
  whistle: 'pebble', bowtie: 'pebble', goldmedal: 'shell', lei: 'pebble', goldchain: 'shell',
  piratebelt: 'shell', tutu: 'starfish', overalls: 'shell', vampirecape: 'pearl', leatherbelt: 'pebble',
  nerdglasses: 'pebble', monocle: 'shell', divingmask: 'shell', heartglasses: 'shell', starglasses: 'shell', glasses3d: 'shell', skigoggles: 'shell',
  scarf: 'pebble', bandana: 'pebble', spacesuit: 'pearl', jumpsuit: 'pearl', swimring: 'shell',
  stripedswimsuit: 'shell', hawaiishirt: 'starfish', lifevest: 'shell', herocape: 'pearl',
  santahat: 'shell', santabeard: 'shell', santaoutfit: 'pearl', elfhat: 'shell', elfoutfit: 'pearl', antlers: 'shell', charcoaleyes: 'pebble', carrotnose: 'pebble',
  tophat: 'starfish',
  blacksuit: 'starfish',
  pipe: 'shell',
  knighthelmet: 'starfish',
  knightarmor: 'pearl',
  robinhoodhat: 'shell',
  robinhoodtunic: 'starfish',
  cowboyhat: 'shell',
  cowboyvest: 'shell',
  vikinghelmet: 'starfish',
  furvest: 'shell',
  divinghelmet: 'starfish',
  divingsuit: 'pearl',
  chefhat: 'shell',
  apron: 'shell',
  lifeguardswimsuit: 'shell',
  ninjasuit: 'starfish',
  deerstalker: 'shell',
  checkedcoat: 'starfish',
  nemes: 'starfish',
  goldcollar: 'shell',
  firehelmet: 'shell',
  firejacket: 'starfish',
  headmirror: 'pebble',
  whitecoat: 'shell',
  stethoscope: 'pebble',
  kabuto: 'starfish',
  samuraiarmor: 'pearl',
  mummywrap: 'shell',
  mummybody: 'starfish',
  aviatorcap: 'shell',
  whitescarf: 'pebble',
  laurelwreath: 'shell',
  toga: 'starfish',
  beeantennae: 'pebble',
  beebody: 'starfish',
  sombrero: 'shell',
  bobblebeanie: 'pebble',
  partyhat: 'pebble',
  propellercap: 'pebble',
  pineapplehat: 'shell',
  beret: 'pebble',
  gradcap: 'shell',
  visor: 'pebble',
  halo: 'starfish',
  devilhorns: 'pebble',
  flowercrown: 'shell',
  froghood: 'shell',
  catears: 'pebble',
  pandahood: 'shell',
  chickencomb: 'pebble',
  octopushat: 'starfish',
  crabclawhat: 'shell',
  giraffehorns: 'pebble',
  showercap: 'pebble',
  plungerhat: 'shell',
  afro: 'shell',
  pigtails: 'pebble',
  mullet: 'shell',
  dreadlocks: 'shell',
  ponytail: 'pebble',
  combover: 'pebble',
  lionmane: 'starfish',
  spikyhair: 'starfish',
  eyepatch: 'pebble',
  googlyeyes: 'pebble',
  noseglasses: 'shell',
  clownnose: 'pebble',
  plaster: 'pebble',
  freckles: 'pebble',
  snorkel: 'pebble',
  camera: 'shell',
  necktie: 'pebble',
  superherosuit: 'pearl',
  tracksuit: 'starfish',
  wetsuit: 'starfish',
  tailcoat: 'pearl',
  volleyballjersey: 'shell',
  glittertophat: 'shell',
  heartantennae: 'shell',
  leprechaunhat: 'shell',
};

const VARIANT_RARITY: Readonly<Record<string, Rarity>> = {
  'cap:lila': 'shell',
  'headband:lila': 'shell',
  'sunglasses:weiß': 'shell',
  'roundeyes:lila': 'shell',
  'cateyes:lila': 'shell',
  'buttoneyes:lila': 'shell',
  'sleepyeyes:lila': 'shell',
  'bowtie:lila': 'shell',
  'lei:lila': 'shell',
  'lipstick:lila': 'shell',
  'longhair:rosa': 'starfish',
  'monocle:roségold': 'starfish',
  'goldchain:roségold': 'starfish',
  'pirate:lila': 'pearl',
  'wizard:gelb': 'pearl',
};

const COLOR_RARITY: Readonly<Record<string, Rarity>> = {
  Pink: 'pebble',
  Lila: 'pebble',
  Türkis: 'pebble',
  Hellblau: 'pebble',
  Mint: 'pebble',
  Rosa: 'pebble',
  Lavendel: 'pebble',
  Pfirsich: 'pebble',
  Sand: 'pebble',
  Koralle: 'shell',
  Dunkelgrün: 'shell',
  Oliv: 'shell',
  Navy: 'shell',
  Beere: 'shell',
  Braun: 'shell',
  Grau: 'shell',
  Limette: 'shell',
  Bordeaux: 'shell',
  Petrol: 'shell',
  Magenta: 'shell',
  Senf: 'shell',
  Weiß: 'starfish',
  Schwarz: 'starfish',
  Schneemann: 'starfish',
};

const BALL_RARITY: Readonly<Record<string, Rarity>> = {
  white: 'pebble', swirl: 'pebble', beach: 'pebble', panels: 'pebble', leather: 'pebble', football: 'pebble', basketball: 'pebble', tennis: 'pebble',
  sunset: 'shell', watermelon: 'shell', smiley: 'shell', donut: 'shell', coconut: 'shell', eight: 'shell', present: 'shell',
  rainbow: 'starfish', earth: 'starfish', pufferfish: 'starfish', disco: 'starfish',
  pizza: 'shell',
  eyeball: 'starfish',
  moon: 'shell',
};

/** Pure metadata lookup: no inventory migration or financial side effect. Unknown fixture IDs have no rarity. */
export function rarityOf(id: string): Rarity | null {
  if (id.endsWith(':gold')) return null;
  const [part, variant] = id.split(':');
  if (part === 'color') return COLOR_RARITY[variant!] ?? null;
  if (part === 'ball') return BALL_RARITY[variant!] ?? null;
  return VARIANT_RARITY[id] ?? PART_RARITY[part!] ?? null;
}

/** Catalogue metadata. Null rarity is reserved for unsold cosmetics and the Gold exception. */
export function rarityMetadata(id: string): { rarity?: Rarity; price: number } {
  const rarity = rarityOf(id);
  return rarity ? { rarity, price: RARITIES[rarity].price } : { price: id === 'color:Gold' ? 1000 : 0 };
}
