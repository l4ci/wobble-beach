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
const meta = { group: 'Controls', owners: ['registry'], presentation: 'atom', atomLayout: 'single-sheet' } as const;
const html = (root: HTMLElement, markup: string): void => { const host = document.createElement('div'); host.innerHTML = markup; root.append(...host.children); };
const tag = (element: Element | undefined, id: string): void => { element?.setAttribute('data-registry-member', id); };
/** Swatches carry no text of their own, so each one is wrapped with a visible caption naming its registry id. */
function caption(element: Element | undefined, id: string): void {
  if (!element) return;
  const figure = document.createElement('figure'), label = document.createElement('figcaption');
  Object.assign(figure.style, { display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: '4px', margin: '4px' });
  Object.assign(label.style, { font: '600 12px Fredoka, system-ui, sans-serif', color: '#1d2340' });
  label.textContent = id;
  element.replaceWith(figure); figure.append(element, label);
}

export const registry: LibraryCase[] = [
  {
    ...meta, ...decl('registry-colors'), title: 'Registry · colours', description: `Every colour in COLORS as the production swatch chip used by setup, profile and tournament. ${NOTE}`,
    sources: [{ file: 'src/data/colors.ts', symbol: 'COLORS / PALETTES / ColorName' }, { file: 'src/ui/components/color-options.ts', symbol: 'colorOptions' }],
     obligations: ['Random and taken colour states are shown by chips-colors; per-context colour constraints belong to the setup cases.'],
    capabilities: 'Production chips() with the swatch colours from the registry.', expectations: COLORS.map(member),
    async mount({ card }) {
      const [{ chips }, { COLOR_NAMES, COLORS: LIVE, colorLabel }] = await Promise.all([import('../../../src/ui/components/chips'), import('../../../src/data/colors')]);
      const root = specimen(card, 'COLORS');
      const host = document.createElement('div'); host.className = 'chips sw'; root.append(host);
      chips(host, COLOR_NAMES.map(name => ({ value: name, label: '', color: LIVE[name][0], title: colorLabel(name) })), 'Orange', () => {});
      const swatches = [...host.children]; swatches.forEach((swatch, i) => { tag(swatch, COLOR_NAMES[i]); caption(swatch, COLOR_NAMES[i]); });
    },
  },
  {
    ...meta, ...decl('registry-balls'), title: 'Registry · balls', description: `Every ball id with its production thumbnail, including the present's round wrapped body and bow. ${NOTE}`,
    sources: [{ file: 'src/config/balls.ts', symbol: 'BALL_IDS' }, { file: 'src/data/balls.ts', symbol: 'BALL_ITEMS' }, { file: 'src/render/ball-styles.ts', symbol: 'ballThumb' }],
     obligations: ['The ball in play and the menu ball are canvas compositions and not part of this frame.'], capabilities: 'Production ball thumbnail renderer.', expectations: BALLS.map(member),
    async mount({ card }) {
      const [{ BALL_ITEMS }, { BALL_STYLES, ballThumb }, { itemLabel }] = await Promise.all([
        import('../../../src/data/balls'), import('../../../src/render/ball-styles'), import('../../../src/ui/item-label'),
      ]);
      const root = specimen(card, 'BALL_IDS');
      const host = document.createElement('div'); host.className = 'row'; host.style.flexWrap = 'wrap'; root.append(host);
      for (const ball of BALL_ITEMS) {
        const chip = document.createElement('span'); chip.className = 'chip'; chip.title = itemLabel(ball.id);
        const img = document.createElement('img'); img.width = img.height = 40; img.alt = itemLabel(ball.id); img.src = ballThumb(BALL_STYLES[ball.id]);
        chip.append(img); tag(chip, ball.id); host.append(chip); caption(chip, ball.id);
      }
    },
  },
  {
    ...meta, ...decl('registry-items'), title: 'Registry · wardrobe items and hair tints', group: 'Controls', owners: ['registry'],
    description: `Every ITEMS id (literal heads plus the flatMap/spread producers) and the hair tint variants. ${NOTE} Producers are listed as computed-producers because the AST cannot enumerate them.`,
    sources: [{ file: 'src/data/items.ts', symbol: 'ITEMS / FREE_ITEMS' }, { file: 'src/data/colors.ts', symbol: 'HAIR_TINTS / HAIR_BASE' }, { file: 'src/ui/item-label.ts', symbol: 'itemLabel' }],

    obligations: ['Item thumbnails use the skin renderer inside the wardrobe case; here each item is a labelled tile with its tint.'],
    capabilities: 'Live ITEMS registry and production labels.',
    expectations: [
      ...ITEMS.map(member),
      { state: 'computed-producers', selector: '[data-registry-state="computed-producers"]' },
      ...['base', ...HAIR_TINTS].map((tint): StateExpectation => ({ state: `hair-tint:${tint}`, selector: `[data-registry-state="hair-tint:${tint}"]` })),
    ],
    async mount({ card }) {
      const [{ ITEMS: LIVE_ITEMS }, { HAIR_BASE, HAIR_TINTS: LIVE_TINTS }, { itemLabel }] = await Promise.all([
        import('../../../src/data/items'), import('../../../src/data/colors'), import('../../../src/ui/item-label'),
      ]);
      const root = specimen(card, 'ITEMS');
      html(root, `<p data-registry-state="computed-producers">${LIVE_ITEMS.length} items from literal heads plus partItems()/flatMap producers.</p>`);
      const tints = document.createElement('div'); tints.className = 'row'; tints.style.flexWrap = 'wrap'; root.append(tints);
      for (const [name, tint] of [['base', HAIR_BASE], ...Object.entries(LIVE_TINTS)] as const) {
        const chip = document.createElement('span'); chip.className = 'chip'; chip.textContent = name; chip.style.cssText = `background:${tint.fill};border-color:${tint.edge}`;
        chip.setAttribute('data-registry-state', `hair-tint:${name}`); tints.append(chip);
      }
      const host = document.createElement('div'); host.className = 'row'; host.style.flexWrap = 'wrap'; root.append(host);
      for (const item of LIVE_ITEMS) {
        const chip = document.createElement('span'); chip.className = 'chip'; chip.textContent = `${item.slot} · ${itemLabel(item.id)}`;
        if (item.tint) chip.style.cssText = `background:${item.tint.fill};border-color:${item.tint.edge}`;
        tag(chip, item.id); host.append(chip);
      }
    },
  },
  {
    ...meta, ...decl('registry-countries'), title: 'Registry · countries', description: `The production country select with every flag option. ${NOTE}`,
    sources: [{ file: 'src/data/countries.ts', symbol: 'COUNTRY_CODES' }, { file: 'src/ui/screens/profile.ts', symbol: 'renderCountrySelect' }],
     obligations: ['Country shown beside names in HUD and online lobby is a composition shown by the online and canvas cases.'], capabilities: 'Native select with plain country names; the drawn flag of the selected country previews beside it.', expectations: COUNTRIES.map(member),
    async mount({ card }) {
      const [{ renderCountrySelect, showFlagPreview }, { COUNTRY_CODES }] = await Promise.all([import('../../../src/ui/screens/profile'), import('../../../src/data/countries')]);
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
    ...meta, ...decl('registry-achievements'), title: 'Registry · achievements', description: `All ${ACHIEVEMENTS.length} achievement glyphs, including hidden achievements. The six new drawings come first, beside the existing ball and medal for comparison. ${NOTE}`,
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
    ...meta, ...decl('registry-devices'), title: 'Registry · input devices', description: `Every input device in INPUT_ORDER as the production chip label. ${NOTE}`,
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
