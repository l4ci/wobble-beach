import { decl } from './registry.decl';
export { order } from './registry.decl';
import type { LibraryCase, StateExpectation } from '../types';
import { specimen } from '../scaffold';
import { ACHIEVEMENTS, BALLS, COLORS, COUNTRIES, DEVICES, HAIR_TINTS, ITEMS } from '../obligations';

/**
 * Registry selectors enumerate the LIVE registries, one specimen per member, never one component per
 * combination. Expectations are read from the same live registries (obligations.ts, #1986), so there is no list to
 * update: the check proves that every current member renders one specimen, and a member added to (or dropped from)
 * a registry changes the expected states here and in t3-contract.test.ts by itself.
 */
const NOTE = 'Rendered from the live registry; each member carries data-registry-member.';
const member = (state: string): StateExpectation => ({ state, selector: `[data-registry-member="${state}"]` });
const canvasMember = (state: string): StateExpectation => ({ state, selector: `[data-registry-member="${state}"] canvas` });
const meta = { group: 'Assets', owners: ['registry'], presentation: 'atom', atomLayout: 'single-sheet' } as const;
const tag = (element: Element | undefined, id: string): void => { element?.setAttribute('data-registry-member', id); };

export const registry: LibraryCase[] = [
  {
    ...meta, ...decl('registry-colors'), title: 'Body colors', fluidSize: true,
    description: 'Every body color and pattern alongside the production swatch used in setup, profile and tournament.',
    sources: [{ file: 'src/data/colors.ts', symbol: 'COLORS / PALETTES' }, { file: 'src/render/skins/item-image.ts', symbol: 'renderItemImage' }, { file: 'src/ui/components/chips.ts', symbol: 'chips' }],
    obligations: ['Random and taken colors are shown in chips-colors.'],
    capabilities: 'Production color chips and full character previews.', expectations: COLORS.map(canvasMember),
    async mount({ card }) {
      const { colorGallery } = await import('../asset-gallery');
      colorGallery(specimen(card, 'Body colors'));
    },
  },
  {
    ...meta, ...decl('registry-balls'), title: 'Balls', fluidSize: true,
    description: 'Every ball with its production thumbnail, including seasonal designs.',
    sources: [{ file: 'src/config/balls.ts', symbol: 'BALL_IDS' }, { file: 'src/data/balls.ts', symbol: 'BALL_ITEMS' }, { file: 'src/render/ball-styles.ts', symbol: 'ballThumb' }],
    capabilities: 'Production ball thumbnails.', expectations: BALLS.map(member),
    async mount({ card }) {
      const { ballGallery } = await import('../asset-gallery');
      ballGallery(specimen(card, 'Balls'));
    },
  },
  {
    ...meta, ...decl('registry-items'), title: 'Items and skins', fluidSize: true,
    description: 'Every wardrobe item, including tint variants, seasonal items and level rewards. Search by name, ID, rarity or season.',
    sources: [{ file: 'src/render/skins/item-image.ts', symbol: 'renderItemImage' }, { file: 'src/data/items.ts', symbol: 'ITEMS' }, { file: 'src/data/colors.ts', symbol: 'HAIR_TINTS / HAIR_BASE' }, { file: 'src/ui/item-label.ts', symbol: 'itemLabel' }],
    capabilities: 'The game draws each item on an idle orange character.',
    expectations: [
      ...ITEMS.map(canvasMember),
      { state: 'computed-producers', selector: '.asset-filters output', text: `${ITEMS.length} of ${ITEMS.length}` },
      ...['base', ...HAIR_TINTS].map((tint): StateExpectation => ({ state: `hair-tint:${tint}`, selector: `[data-registry-state="hair-tint:${tint}"]` })),
    ],
    async mount({ card }) {
      const { itemGallery } = await import('../asset-gallery');
      itemGallery(specimen(card, 'Items and skins'));
    },
  },
  {
    ...meta, ...decl('registry-sets'), title: 'Outfit sets', fluidSize: true,
    description: 'Every cosmetic set, including seasonal outfits. Search by a set name, ID or any item it contains.',
    sources: [{ file: 'src/data/cosmetic-sets.ts', symbol: 'COSMETIC_SETS' }, { file: 'src/render/skins/thumbnail.ts', symbol: 'drawSetThumb' }],
    capabilities: 'The wardrobe renderer draws each complete set with its matching body color and ball when present.',
    expectations: decl('registry-sets').states.map(canvasMember),
    async mount({ card }) {
      const { setGallery } = await import('../asset-gallery');
      setGallery(specimen(card, 'Outfit sets'));
    },
  },
  {
    ...meta, ...decl('registry-career'), title: 'Career skins', fluidSize: true,
    description: 'Every career opponent in their full outfit. Filter by league or search for a name or item.',
    sources: [{ file: 'src/data/career.ts', symbol: 'CAREER' }, { file: 'src/render/skins/item-image.ts', symbol: 'drawResultWobble' }],
    capabilities: 'Each opponent wears their match skin in the career preview color.',
    expectations: decl('registry-career').states.map(canvasMember),
    async mount({ card }) {
      const { careerGallery } = await import('../asset-gallery');
      await careerGallery(specimen(card, 'Career skins'));
    },
  },
  {
    ...meta, ...decl('registry-countries'), title: 'Countries and flags', description: `The production country select with every flag option. ${NOTE}`,
    sources: [{ file: 'src/data/countries.ts', symbol: 'COUNTRY_CODES' }, { file: 'src/ui/components/country-select.ts', symbol: 'renderCountrySelect' }],
     obligations: ['Country shown beside names in HUD and online lobby is a composition shown by the online and canvas cases.'], capabilities: 'Native select with plain country names; the drawn flag of the selected country previews beside it.', expectations: COUNTRIES.map(member),
    async mount({ card }) {
      const [{ renderCountrySelect, showFlagPreview }, { COUNTRY_CODES }] = await Promise.all([import('../../../src/ui/components/country-select'), import('../../../src/data/countries')]);
      const root = specimen(card, 'COUNTRY_CODES');
      const row = document.createElement('div'); row.className = 'row'; root.append(row);
      const select = document.createElement('select'); select.setAttribute('aria-label', 'Country'); row.append(select);
      const preview = document.createElement('span'); preview.className = 'flag-preview'; preview.setAttribute('aria-hidden', 'true'); row.append(preview);
      renderCountrySelect(select, 'DE', preview);
      select.addEventListener('change', () => showFlagPreview(preview, select.value));
      COUNTRY_CODES.forEach((code, i) => tag(select.options[i], code));
    },
  },
  {
    ...meta, ...decl('registry-achievements'), title: 'Achievements', description: `All ${ACHIEVEMENTS.length} achievement glyphs, including hidden achievements. The six new drawings come first, beside the existing ball and medal for comparison. ${NOTE}`,
    sources: [{ file: 'src/data/achievements.ts', symbol: 'ACH' }, { file: 'src/ui/components/achievement-icons.ts', symbol: 'achievementGlyph', selector: '.ach-glyph' }],
     obligations: ['Tiers, locked, hidden and progress states render in profile-achievements from stats.'], capabilities: 'Live ACH registry.', expectations: ACHIEVEMENTS.map(member),
    async mount({ card }) {
      const [{ ACH }, { achievementGlyph }] = await Promise.all([import('../../../src/data/achievements'), import('../../../src/ui/components/achievement-icons')]);
      const root = specimen(card, 'ACH');
      const grid = document.createElement('div'); grid.className = 'achlist';
      grid.style.gridTemplateColumns = 'repeat(auto-fit, minmax(180px, 1fr))'; root.append(grid);
      const proposal = ['turtle', 'post', 'deadball', 'zero', 'credits', 'polyglot', 'games', 'wins'];
      const ordered = [...proposal.map(id => ACH.find(ac => ac.id === id)!), ...ACH.filter(ac => !proposal.includes(ac.id))];
      for (const ac of ordered) {
        const cell = document.createElement('div'); cell.className = 'achr';
        const icon = document.createElement('span'); icon.className = 'aic'; icon.innerHTML = achievementGlyph(ac.id);
        const label = document.createElement('div'); label.className = 'ach-txt'; const name = document.createElement('b'); name.textContent = ac.name; label.append(name);
        cell.append(icon, label); tag(cell, ac.id); grid.append(cell);
      }
    },
  },
  {
    ...meta, ...decl('registry-devices'), title: 'Input devices', description: `Every input device in INPUT_ORDER as the production chip label. ${NOTE}`,
    sources: [{ file: 'src/profile/input-selection.ts', symbol: 'INPUT_ORDER' }, { file: 'src/ui/labels.ts', symbol: 'DEV_LABEL' }, { file: 'src/ui/components/device-icons.ts', symbol: 'deviceIcon' }],
     obligations: ['Availability per device (fine/coarse/tilt/gamepad) is shown by the setup, onboarding and settings cases.'], capabilities: 'Production chips() and labels.', expectations: DEVICES.map(member),
    async mount({ card }) {
      const [{ chips }, { INPUT_ORDER }, { DEV_LABEL }, { deviceIcon }] = await Promise.all([import('../../../src/ui/components/chips'), import('../../../src/profile/input-selection'), import('../../../src/ui/labels'), import('../../../src/ui/components/device-icons')]);
      const root = specimen(card, 'INPUT_ORDER');
      const host = document.createElement('div'); host.className = 'chips'; root.append(host);
      chips(host, INPUT_ORDER.map(device => ({ value: device, label: DEV_LABEL[device] ?? device, icon: deviceIcon(device) })), 'mouse', () => {});
      INPUT_ORDER.forEach((device, i) => tag(host.children[i], device));
    },
  },
];

/** Canonical group export consumed by manifest discovery. */
export const artworkGroup = meta.group;
export const catalogCases = registry;
