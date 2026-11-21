import type { CosmeticItem } from './items';

/**
 * Release in which each shop item first shipped (#1061); the shop's Featured view shows the newest one.
 * Keys: a part id (its colour variants inherit it), `color:<Name>` or a ball id. Colours and balls that appear
 * before they became items count from their first appearance. New items go into the entry of the next release.
 * Filled from the git tags and checked against CHANGELOG.md.
 */
export interface Release { version: string; added: readonly string[] }

export const RELEASES: readonly Release[] = [
  { version: '0.2.0', added: [
    'plain', 'sunglasses', 'cap', 'headband', 'napoleon', 'crown', 'pirate', 'bikehelmet', 'soldierhelmet', 'wizard', 'lei',
    ...(['Rot', 'Koralle', 'Orange', 'Braun', 'Gold', 'Gelb', 'Oliv', 'Grün', 'Dunkelgrün', 'Mint', 'Türkis', 'Hellblau', 'Blau', 'Navy', 'Lila', 'Beere', 'Pink', 'Rosa', 'Weiß', 'Grau', 'Schwarz'] as const).map(c => `color:${c}`),
  ] },
  { version: '0.3.0', added: ['piratebelt', 'leatherbelt', 'shorthair', 'sidepart', 'curls', 'mohawk', 'longhair', 'bun', 'walrus', 'handlebar', 'pencil', 'chevron', 'fumanchu'] },
  { version: '0.4.0', added: ['spiky', 'roundeyes', 'cateyes', 'buttoneyes', 'sleepyeyes', 'goldchain', 'tutu', 'overalls', 'vampirecape'] },
  { version: '0.7.0', added: ['ball:white', 'ball:swirl', 'ball:beach', 'ball:panels', 'ball:leather', 'ball:sunset', 'ball:football', 'ball:basketball', 'ball:tennis', 'ball:watermelon', 'ball:rainbow', 'ball:earth', 'ball:smiley', 'ball:donut'] },
  { version: '0.11.0', added: ['lipstick', 'biggrin', 'nerdglasses', 'monocle', 'scarf', 'bandana', 'spacesuit', 'jumpsuit', 'cyclops', 'pompadour'] },
  { version: '0.12.0', added: [
    'tongue', 'lollipop', 'fangs', 'whistle', 'bowtie', 'goldmedal', 'divingmask', 'heartglasses', 'starglasses', 'glasses3d', 'skigoggles',
    'swimring', 'stripedswimsuit', 'hawaiishirt', 'lifevest', 'herocape', 'ball:coconut', 'ball:pufferfish', 'ball:disco', 'ball:eight',
    ...(['Bordeaux', 'Pfirsich', 'Sand', 'Senf', 'Limette', 'Petrol', 'Lavendel', 'Magenta'] as const).map(c => `color:${c}`),
  ] },
  { version: '0.15.0', added: ['santahat', 'santabeard', 'santaoutfit', 'elfhat', 'elfoutfit', 'antlers', 'charcoaleyes', 'carrotnose', 'ball:present', 'color:Schneemann'] },
  { version: '0.17.0', added: [
    'tophat',
    'blacksuit',
    'pipe',
    'knighthelmet',
    'knightarmor',
    'robinhoodhat',
    'robinhoodtunic',
    'cowboyhat',
    'cowboyvest',
    'vikinghelmet',
    'furvest',
    'divinghelmet',
    'divingsuit',
    'chefhat',
    'apron',
    'lifeguardswimsuit',
    'ninjasuit',
    'deerstalker',
    'checkedcoat',
    'nemes',
    'goldcollar',
    'firehelmet',
    'firejacket',
    'headmirror',
    'whitecoat',
    'stethoscope',
    'kabuto',
    'samuraiarmor',
    'mummywrap',
    'mummybody',
    'aviatorcap',
    'whitescarf',
    'laurelwreath',
    'toga',
    'beeantennae',
    'beebody',
    'sombrero',
    'bobblebeanie',
    'partyhat',
    'propellercap',
    'pineapplehat',
    'beret',
    'gradcap',
    'visor',
    'halo',
    'devilhorns',
    'flowercrown',
    'froghood',
    'catears',
    'pandahood',
    'chickencomb',
    'octopushat',
    'crabclawhat',
    'giraffehorns',
    'showercap',
    'plungerhat',
    'afro',
    'pigtails',
    'mullet',
    'dreadlocks',
    'ponytail',
    'combover',
    'lionmane',
    'spikyhair',
    'eyepatch',
    'googlyeyes',
    'noseglasses',
    'clownnose',
    'plaster',
    'freckles',
    'snorkel',
    'camera',
    'necktie',
    'superherosuit',
    'tracksuit',
    'wetsuit',
    'tailcoat',
    'volleyballjersey',
    'ball:pizza',
    'ball:eyeball',
    'ball:moon',
    'glittertophat',
    'heartantennae',
    'leprechaunhat',
    'leprechaunsuit',
    'shamrockheadband',
    'bunnyears',
    'eastereggcostume',
    'chickeggshellhat',
    'bunnynose',
    'strawsunhat',
    'sunflowerhat',
    'pumpkinhead',
    'witchhat',
    'ghostsheet',
  ] },
];

const BY_KEY = new Map(RELEASES.flatMap(r => r.added.map(key => [key, r.version] as const)));

/** Release of an item: its own id first, then its part; undefined when no entry covers it. */
export const releaseOf = (item: CosmeticItem): string | undefined => BY_KEY.get(item.id) ?? ('part' in item ? BY_KEY.get(item.part) : undefined);

/** Numeric order of two `major.minor.patch` versions. */
export const compareRelease = (a: string, b: string): number => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  return (x[0]! - y[0]!) || (x[1]! - y[1]!) || (x[2]! - y[2]!);
};
