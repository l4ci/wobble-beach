import type { COSMETIC_ICON_IDS } from '../config/icon-ids';
import { icon } from './components/icon';
import { registry as marks } from '../render/icons/mark-registry';
import { RARITIES, rarityOf, type Rarity } from '../data/rarity';
import { t } from '../i18n';
import { rarityKey } from './text-keys';
import { GOLD_CSS } from '../render/gold';
import { patternOf } from '../render/patterns';
import { patternSwatchCss } from '../render/patterns/swatch';
import { COLORS, HAIR_BASE, PALETTES, type ColorName } from '../data/colors';
import type { Tint } from '../data/items';
import { esc } from './dom';
import { mountRichHelpTip, type RichHelpTip } from './components/help-tip';
import type { InventoryCategory } from './contracts/inventory';

/** Category tabs of the wardrobe and the shop, in display order; labels are `screens.inv.cat.<slot>`. */
export const CATEGORY_TABS: readonly { slot: InventoryCategory; ic: typeof COSMETIC_ICON_IDS[number] | 'achievement:ball' }[] = [
  { slot: 'color', ic: 'cosmetic:palette' },
  { slot: 'ball', ic: 'achievement:ball' },
  { slot: 'hair', ic: 'cosmetic:hair' },
  { slot: 'head-top', ic: 'cosmetic:cap' },
  { slot: 'eyes', ic: 'cosmetic:eyes' },
  { slot: 'eye-line', ic: 'cosmetic:glasses' },
  { slot: 'mouth', ic: 'cosmetic:mouth' },
  { slot: 'neck', ic: 'cosmetic:lei' },
  { slot: 'body', ic: 'cosmetic:body' },
];

/** Snowflake remains identifiable on small and dimmed locked swatches, beside plain White. */
const SNOW_SWATCH_ICON = encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><path d="M20 4v32M6.14 12l27.72 16M6.14 28l27.72-16M15 8l5 5 5-5M15 32l5-5 5 5M7 18l7-2-2-7M33 22l-7 2 2 7M12 31l2-7-7-2M28 9l-2 7 7 2" fill="none" stroke="#526879" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>');

/** CSS background of a colour swatch; gold and snow have their own material, patterns their own shapes. */
export const colorBackground = (name: ColorName): string => {
  if (PALETTES[name].material === 'gold') return GOLD_CSS;
  const pattern = patternOf(PALETTES[name]);
  if (pattern) return patternSwatchCss(pattern, PALETTES[name].base);
  if (PALETTES[name].material === 'snow') return `url('data:image/svg+xml,${SNOW_SWATCH_ICON}') center / 72% 72% no-repeat, linear-gradient(145deg, #ffffff, #d1e1e9)`;
  return COLORS[name][0];
};

/** Colour of the base dot: the default colour the part draws without a variant. */
const BASE_DOT: Record<string, string> = {
  santahat: '#dc3545',
  santabeard: '#fff8ee',
  santaoutfit: '#dc3545',
  elfhat: '#279655',
  elfoutfit: '#279655',
  antlers: '#a77545',
  charcoaleyes: '#282c31',
  carrotnose: '#f58a22',
  lipstick: '#d6213f',
  biggrin: '#d6213f',
  tongue: '#ff5a7a',
  lollipop: '#ff7ab8',
  fangs: '#ffffff',
  whistle: '#2a2d3a',
  bowtie: '#d9475f',
  goldmedal: '#f4c64e',
  spacesuit: '#f1f3f7',
  jumpsuit: '#f6f4ee',
  roundeyes: '#d9a400',
  cateyes: '#d9a400',
  buttoneyes: '#d9a400',
  sleepyeyes: '#d9a400',
  cyclops: '#d9a400',
  sunglasses: '#1b1b22',
  nerdglasses: '#1b1b22',
  monocle: '#d9a400',
  cap: '#2f8cff',
  headband: '#ff3b6b',
  napoleon: '#2a2d3a',
  crown: '#ffc83d',
  pirate: '#26262e',
  bikehelmet: '#3ddc84',
  soldierhelmet: '#6b7a2a',
  wizard: '#5b3fd0',
  lei: '#ff9f43',
  goldchain: '#f4c64e',
  piratebelt: '#d63a3a',
  leatherbelt: '#c58b4a',
  vampirecape: '#6e2449',
  overalls: '#397ba8',
  tutu: '#f4a3ca',
  shorthair: HAIR_BASE.fill,
  sidepart: HAIR_BASE.fill,
  curls: HAIR_BASE.fill,
  mohawk: HAIR_BASE.fill,
  longhair: HAIR_BASE.fill,
  bun: HAIR_BASE.fill,
  pompadour: HAIR_BASE.fill,
  walrus: HAIR_BASE.fill,
  handlebar: HAIR_BASE.fill,
  pencil: HAIR_BASE.fill,
  chevron: HAIR_BASE.fill,
  fumanchu: HAIR_BASE.fill,
  scarf: '#d9475f',
  bandana: '#2f8cff',
  swimring: '#f4d03f',
  stripedswimsuit: '#d94a4a',
  hawaiishirt: '#2f9bb5',
  lifevest: '#f08a24',
  herocape: '#d62f3f',
  divingmask: '#2f8cff',
  heartglasses: '#ff4d79',
  starglasses: '#ffc83d',
  glasses3d: '#e03a3a',
  skigoggles: '#e8452c',
  tophat: '#26262e',
  blacksuit: '#26262e',
  pipe: '#8a5428',
  knighthelmet: '#9aa5b1',
  knightarmor: '#9aa5b1',
  robinhoodhat: '#3f7a2e',
  robinhoodtunic: '#3f7a2e',
  cowboyhat: '#a8743f',
  cowboyvest: '#9c6534',
  vikinghelmet: '#9aa5b1',
  furvest: '#8a5a32',
  divinghelmet: '#c9963e',
  divingsuit: '#cdbb8e',
  chefhat: '#fbfaf6',
  apron: '#fbfaf6',
  lifeguardswimsuit: '#e0323c',
  ninjasuit: '#26232c',
  deerstalker: '#c9a46a',
  checkedcoat: '#c9a46a',
  nemes: '#2c4fa8',
  goldcollar: '#f4c64e',
  firehelmet: '#d6342c',
  firejacket: '#c9a24e',
  headmirror: '#9aa5b1',
  whitecoat: '#f7f8fa',
  stethoscope: '#2f3340',
  kabuto: '#2b2b33',
  samuraiarmor: '#2b2b33',
  mummywrap: '#efe6cf',
  mummybody: '#efe6cf',
  aviatorcap: '#8a5a2b',
  whitescarf: '#f7f4ec',
  laurelwreath: '#7fae3a',
  toga: '#f7f4ec',
  beeantennae: '#ffd21f',
  beebody: '#ffd21f',
  sombrero: '#e6c27a',
  bobblebeanie: '#3aa39a',
  partyhat: '#ff5a7a',
  propellercap: '#e8443a',
  pineapplehat: '#f2b632',
  beret: '#2a2630',
  gradcap: '#2a2630',
  visor: '#f4f1e8',
  halo: '#f4c64e',
  devilhorns: '#d8322f',
  flowercrown: '#ff8fc2',
  froghood: '#5cb34a',
  catears: '#2a2630',
  pandahood: '#f6f4ef',
  chickencomb: '#e0302c',
  octopushat: '#e8628a',
  crabclawhat: '#e2452f',
  giraffehorns: '#ecbf52',
  showercap: '#f7a8c8',
  plungerhat: '#d8322f',
  afro: HAIR_BASE.fill,
  pigtails: HAIR_BASE.fill,
  mullet: HAIR_BASE.fill,
  dreadlocks: HAIR_BASE.fill,
  ponytail: HAIR_BASE.fill,
  combover: HAIR_BASE.fill,
  lionmane: '#b9782a',
  spikyhair: HAIR_BASE.fill,
  eyepatch: '#1f1d22',
  googlyeyes: '#d9a400',
  noseglasses: '#f59aa2',
  clownnose: '#e8262e',
  plaster: '#e6b98a',
  freckles: '#8a3a14',
  snorkel: '#ffd23f',
  camera: '#2c2c33',
  necktie: '#2f4a8a',
  superherosuit: '#2a5bd7',
  tracksuit: '#d6303c',
  wetsuit: '#23262d',
  tailcoat: '#1b1b22',
  volleyballjersey: '#1d5fc4',
  glittertophat: '#3b2470',
  heartantennae: '#e8304f',
  leprechaunhat: '#2e9e48',
  leprechaunsuit: '#2e9e48',
  shamrockheadband: '#5cc94a',
  bunnyears: '#f4f1f4',
  eastereggcostume: '#fbe7a1',
  chickeggshellhat: '#ffd93b',
  bunnynose: '#f58fb4',
  strawsunhat: '#f0d48a',
  sunflowerhat: '#ffcb1f',
  pumpkinhead: '#f28a1e',
  witchhat: '#2f2a3d',
  ghostsheet: '#f7f6fb',
  neckbolts: '#a3acb6',
  batwings: '#3b3050',
  treestar: '#ffd23b',
  christmassweater: '#c8263a',
  earmuffs: '#f2f4f8',
  skisuit: '#2aa7d8',
  penguincostume: '#262a35',
};

/** Fill and rim of a part's colour swatch; gold variants use the gold material. */
export const swatchColors = (part: string, tint?: Tint): { bg: string; edge: string } =>
  ({ bg: tint?.material === 'gold' ? GOLD_CSS : tint?.fill ?? BASE_DOT[part] ?? '#ccc', edge: tint?.edge ?? '#143f85' });

/** One colour of a part, as a 44px swatch button (wardrobe variant bar #671, shop groups #1061); `note` is the small text under it. */
export interface VariantSwatch { part: string; id: string; tint?: Tint; on: boolean; dim: boolean; label: string; note?: string; locked?: boolean; disabled?: boolean }
export function variantSwatchHtml(w: VariantSwatch): string {
  const { bg, edge } = swatchColors(w.part, w.tint);
  return `<span class="vsw"><button class="inv-sw${w.on ? ' on' : ''}${w.dim ? ' dim' : ''}" data-part="${esc(w.part)}" data-id="${esc(w.id)}" style="--inv-swatch:${bg};border-color:${edge}" aria-pressed="${w.on}" aria-label="${esc(w.label)}"${w.disabled ? ' disabled' : ''}></button>` +
    (w.note ? `<small aria-hidden="true">${w.locked ? icon('mark:lock', marks) + ' ' : ''}${esc(w.note)}</small>` : '') + `</span>`;
}

/** The four approved beach icons; the tier name remains available to assistive technology. */
const RARITY_ICONS: Record<Rarity, string> = {
  pebble: '<svg class="ri" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.8 10.4C1.6 7.6 4.5 5.6 8 5.6s6.4 2 6.2 4.8c-.1 1.8-2.800 2.800-6.200 2.800s-6.100-1-6.200-2.800z" fill="var(--rarity-edge)" stroke="#1d2340" stroke-width="1.500" stroke-linejoin="round"/><path d="M4.600 8.500h2.200" stroke="#1d2340" stroke-width="1.200" stroke-linecap="round" opacity=".55"/><circle cx="10.600" cy="9.900" r=".8" fill="#1d2340" opacity=".55"/></svg>',
  shell: '<svg class="ri" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.600c-3.500 0-5.800 2.700-5.800 6 0 1 .5 1.600 1.400 1.600h8.800c.9 0 1.400-.6 1.400-1.600 0-3.300-2.300-6-5.800-6z" fill="var(--rarity-edge)" stroke="#1d2340" stroke-width="1.500" stroke-linejoin="round"/><path d="M8 10V4.300M5.300 10l-.8-4.600M10.700 10l.8-4.600" stroke="#1d2340" stroke-width="1.100" stroke-linecap="round"/><path d="M6.200 10.200l-.7 3.100h5l-.7-3.100" fill="var(--rarity-edge)" stroke="#1d2340" stroke-width="1.400" stroke-linejoin="round"/></svg>',
  starfish: '<svg class="ri" viewBox="0 0 16 16" aria-hidden="true"><polygon points="8.00,1.70 9.82,6.09 14.56,6.47 10.95,9.56 12.06,14.18 8.00,11.70 3.94,14.18 5.05,9.56 1.44,6.47 6.18,6.09" fill="var(--rarity-edge)" stroke="#1d2340" stroke-width="1.500" stroke-linejoin="round"/><circle cx="8" cy="8.600" r=".8" fill="#1d2340" opacity=".55"/></svg>',
  pearl: '<svg class="ri" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.600" fill="var(--rarity-edge)" stroke="#1d2340" stroke-width="1.500"/><path d="M5.200 6.600A3.300 3.300 0 0 1 7.600 4.800" stroke="#fff" stroke-width="1.600" stroke-linecap="round" fill="none"/></svg>',
};
export function rarityAttributes(id: string): string {
  const rarity = rarityOf(id);
  return rarity ? ` data-rarity="${rarity}"` : '';
}
export function rarityLabel(id: string): string | null {
  const rarity = rarityOf(id);
  return rarity ? t(rarityKey(rarity)) : null;
}
function rarityPill(rarity: Rarity): string {
  const name = t(rarityKey(rarity));
  return `<span class="rarity-pill" data-rarity="${rarity}" role="img" aria-label="${esc(name)}" title="${esc(name)}">${RARITY_ICONS[rarity]}</span>`;
}
/** Canonical name row shared by shop and wardrobe, including owned and previewed variants. */
export function cosmeticNameHtml(name: string, id: string): string {
  const rarity = rarityOf(id);
  return `<span class="cosmetic-name"><b title="${esc(name)}">${esc(name)}</b>${rarity ? rarityPill(rarity) : ''}</span>`;
}
/** The rarity legend: the four tiers by icon and name, no prices (#1238). */
export function rarityHelpHtml(): string {
  return Object.keys(RARITIES).map(key => {
    const rarity = key as Rarity;
    return `<div class="rarity-help-row" data-rarity="${rarity}">${rarityPill(rarity)}<span>${esc(t(rarityKey(rarity)))}</span></div>`;
  }).join('');
}

/**
 * The rarity legend of an overlay header (#1238): "Rarity ?" in `host` opens it, and so does hover or a click on any item's badge in `grid`.
 * A badge click only opens the legend; it does not pick the tile. `render()` mounts it and re-mounts it after a language change.
 */
export function rarityLegend(host: HTMLElement, grid: HTMLElement): { render(): void } {
  let tip: RichHelpTip | null = null, mounted = '';
  const pill = (n: EventTarget | null): Element | null => n instanceof Element ? n.closest('.rarity-pill') : null;
  // Capture: the tile's own click handler and the tooltip's outside-click must not see this click.
  grid.addEventListener('click', ev => { if (tip && pill(ev.target)) { ev.stopPropagation(); ev.preventDefault(); tip.send('click'); } }, true);
  grid.addEventListener('mouseover', ev => { const p = pill(ev.target); if (tip && p && !p.contains(ev.relatedTarget as Node | null)) tip.send('hover-in'); });
  grid.addEventListener('mouseout', ev => { const p = pill(ev.target); if (tip && p && !p.contains(ev.relatedTarget as Node | null)) tip.send('hover-out'); });
  return {
    render() {
      const label = t('rarity.help'), caption = t('rarity.caption');
      if (mounted === label + caption) return;
      host.innerHTML = '';
      tip = mountRichHelpTip(host, { label, caption, html: rarityHelpHtml() });
      mounted = label + caption;
    },
  };
}
