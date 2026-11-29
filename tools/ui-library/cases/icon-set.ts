import { decl } from './icon-set.decl';
export { order } from './icon-set.decl';
import type { LibraryCase } from '../types';
import { specimen } from '../scaffold';
import { ICON_SHEET_STATES } from '../obligations';
import { glyphs as devices, registry as deviceRegistry } from '../../../src/render/icons/device-registry';
import { glyphs as rules, registry as ruleRegistry } from '../../../src/render/icons/rule-registry';
import { glyphs as cosmetics, registry as cosmeticRegistry } from '../../../src/render/icons/cosmetic-registry';
import { glyphs as marks, registry as markRegistry } from '../../../src/render/icons/mark-registry';
import { glyphs as reactions, registry as reactionRegistry } from '../../../src/render/icons/reaction-registry';
import { glyphs as flags, registry as flagRegistry, FLAG_ICONS_LICENCE } from '../../../src/render/icons/flag-registry';
import { registry as achievementRegistry, GLYPH_OF } from '../../../src/render/icons/achievement-registry';
import { achievementGlyph } from '../../../src/ui/components/achievement-icons';
import { ACH } from '../../../src/data/achievements';
import { icon } from '../../../src/ui/components/icon';
import { COUNTRY_CODES, countryName } from '../../../src/data/countries';

const surfaces = ['sand', 'day', 'night'] as const;
const sizes = [16, 24, 32] as const;
const groups = [
  ['device', devices, deviceRegistry], ['rule', rules, ruleRegistry], ['cosmetic', cosmetics, cosmeticRegistry], ['mark', marks, markRegistry], ['reaction', reactions, reactionRegistry],
] as const;
// Source emoji belong to this comparison fixture, never to the drawing registries.
const emojiLabels: Record<string, Record<string, string>> = {
  "device": {
    "gamepad": "🎮",
    "mouse": "🖱",
    "keyboard": "⌨",
    "touch": "👆",
    "tilt": "📐"
  },
  "rule": {
    "custom": "🛠",
    "turtle": "🐢",
    "bolt": "⚡",
    "rocket": "🚀",
    "moon": "🌙",
    "planet": "🪐",
    "basketball": "🏀",
    "bubbles": "🫧"
  },
  "cosmetic": {
    "palette": "🎨",
    "ball": "🏐",
    "hair": "💇",
    "cap": "🧢",
    "eyes": "👀",
    "glasses": "🕶️",
    "mouth": "👄",
    "lei": "🌺",
    "body": "🥋"
  },
  "mark": {
    "info": "ℹ️",
    "lock": "🔒",
    "dice": "🎲",
    "person": "👤",
    "bot": "🤖",
    "star": "⭐",
    "speech": "💬",
    "fire": "🔥",
    "warning": "⚠️",
    "shopping": "🛍️",
    "left": "◀",
    "right": "▶",
    "fullscreen": "⛶"
  },
  "reaction": {
    "thumbs": "👍",
    "laugh": "😂",
    "handshake": "🤝",
    "sad": "😢",
    "wave": "👋",
    "target": "🎯"
  }
};
const achievementEmoji: Readonly<Record<string, string>> = {
  "games": "🏖",
  "wins": "🏅",
  "points": "🎯",
  "touches": "🖐",
  "smashes": "💥",
  "smashgame": "🌋",
  "rally": "🏐",
  "streak": "🔥",
  "bothard": "🤖",
  "shutouts": "🧹",
  "comebacks": "🔄",
  "turbo": "⚡",
  "bo3": "🥇",
  "clean": "🧊",
  "tours": "🏆",
  "reactions": "💬",
  "replays": "🎞",
  "onlinewins": "🌐",
  "goldearned": "💰",
  "wardrobe": "👒",
  "sets": "🧩",
  "invites": "🤝",
  "rematch": "🔁",
  "houserules": "📜",
  "newsreader": "📰",
  "sun": "🕶",
  "logoball": "🏐",
  "turtle": "🐢",
  "fish": "🐟",
  "post": "🪵",
  "deadball": "🫧",
  "owl": "🦉",
  "zero": "🫠",
  "credits": "🎬",
  "polyglot": "🗣",
  "time": "⏱",
  "screensaver": "📺"
};
const files = ['device', 'rule', 'cosmetic', 'mark', 'reaction', 'flag', 'achievement'];

export const iconSet: LibraryCase = {
  ...decl('icon-set'), title: 'Icon set · approval contact sheet', group: 'Controls',
  presentation: 'atom', atomLayout: 'single-sheet', fitContent: true, owners: ['icon-set'],
  description: 'Approved inventory drawings beside their source emoji, at 16 / 24 / 32 CSS px on sand, day and night surfaces. This slice establishes shared adapters; screen integration remains in slices 2–5. Achievement drawings are reused.',
  sources: [...files.map(file => ({ file: `src/render/icons/${file}-registry.ts`, symbol: 'registry' })), { file: 'src/render/icons/glyph-drawing.ts', symbol: 'glyphDrawing' }, { file: 'src/ui/components/icon.ts', symbol: 'icon' }, { file: 'src/ui/components/achievement-icons.ts', symbol: 'achievementGlyph' }],

  capabilities: 'Atoms only; all sizes and surfaces side by side. Country flags retain their licensed identifying colours.',
  obligations: [
    'Drawings are approved in #1200. This slice establishes shared adapters; screen integration, interaction states and canvas usage remain in slices 2–5. Screen integration is demonstrated by the canonical setup/settings/onboarding/lobby/pause cases; this sheet compares artwork only.',
    'Flags: lipis/flag-icons, MIT, Copyright (c) 2013 Panayiotis Lipiridis. Source and full licence: docs/licences.md and src/ui/components/FLAG-ICONS-LICENSE.txt.',
    'Flags shown at 16×12, 24×18 and 32×24. Picker preview proposal: 24×18 px. HUD proposal: 16×12 px. These are review sizes, not game changes.',
    'Day uses the current panel fill/shade. There is no separate night panel token today; the night proposal (#20324f) retains its light backing. The original night-panel row records the 1.19:1 dark-ink baseline. The night-text and night-chip rows compare inherited light ink with the catalog-only backing alternative; comebacks/rematch use light strokes without redrawing.',
  ],
  expectations: ICON_SHEET_STATES.map(state => ({ state, selector: state.includes(':') ? `[data-glyph="${state}"]` : `[data-icon-state="${state}"]` })),
  async mount({ card }) {
    const root = specimen(card, 'Icon contact sheet'); root.className += ' icon-contact-sheet';
    const style = document.createElement('style');
    style.textContent = `
      .icon-contact-sheet{max-width:680px;font:14px/1.4 Fredoka,system-ui,sans-serif;color:var(--ink);overflow-x:auto}
      .icon-contact-sheet h2{font-size:20px;margin:24px 0 8px}
      .icon-contact-sheet .icon-row{display:grid;grid-template-columns:160px repeat(3,128px);gap:8px;margin:4px 0;min-width:568px}
      .icon-contact-sheet .icon-caption{display:flex;align-items:center;gap:8px;overflow-wrap:anywhere}
      .icon-contact-sheet .icon-surface{display:flex;align-items:center;justify-content:space-around;gap:8px;padding:8px;border-radius:8px}
      .icon-contact-sheet [data-surface=sand]{background:linear-gradient(#f4d58a,#d9a94f)}
      .icon-contact-sheet [data-surface=day]{background:linear-gradient(var(--panel-fill),var(--panel-shade))}
      .icon-contact-sheet [data-surface=night]{background:#20324f;color:#fff7e0}
      .icon-contact-sheet .glyph-sample{display:inline-flex;align-items:center;justify-content:center;flex:none;color:var(--ink)}
      .icon-contact-sheet [data-surface=night] .glyph-sample{background:var(--panel-light);border-radius:4px}
      .icon-contact-sheet svg{display:block;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
      .icon-contact-sheet img{display:block;box-shadow:0 0 0 1px #1d2340}
      .icon-contact-sheet .night-panel{display:flex;flex-wrap:wrap;gap:12px;padding:12px;border-radius:8px;background:#20324f}
      .icon-contact-sheet .night-text .glyph-sample{color:#fff7e0}
      .icon-contact-sheet .night-chip .glyph-sample{background:var(--panel-light);border-radius:4px}
      .icon-contact-sheet .icon-head{font-weight:700;text-align:center}
    `;
    root.append(style);
    const note = document.createElement('p');
    note.textContent = 'Review the 16px samples first. Columns: sand · day panel · night proposal. Each column: 16 / 24 / 32px. Flags: 16×12 / 24×18 / 32×24. The final row also shows unchanged 24px drawings without backing on the night proposal. Names and source emoji label every drawing.';
    root.append(note);
    let section = root;
    function heading(text: string, group: string): void {
      section = document.createElement('section'); section.dataset.iconGroup = group; root.append(section);
      const h = document.createElement('h2'); h.textContent = text; section.append(h);
    }
    function row(group: string, id: string, name: string, emoji: string, svg: string, flag = false): void {
      const row = document.createElement('div'); row.className = 'icon-row'; row.dataset.glyph = `${group}:${id}`;
      const caption = document.createElement('span'); caption.className = 'icon-caption'; caption.textContent = `${emoji} ${name}`; row.append(caption);
      for (const surface of surfaces) {
        const panel = document.createElement('div'); panel.className = 'icon-surface'; panel.dataset.surface = surface;
        for (const size of sizes) {
          const sample = document.createElement('span'); sample.className = 'glyph-sample'; sample.dataset.size = String(size);
          sample.dataset.iconState = flag ? `flags-${surface}-${size}` : `${surface}-${size}`;
          sample.title = `${name} · ${size}px · ${surface}`;
          if (flag) {
            sample.innerHTML = svg;
            const image = sample.querySelector('img')!; image.width = size; image.height = size * 3 / 4;
          } else {
            sample.innerHTML = svg;
            const drawing = sample.querySelector('svg')!; drawing.setAttribute('width', String(size)); drawing.setAttribute('height', String(size));
          }
          panel.append(sample);
        }
        row.append(panel);
      }
      section.append(row);
    }
    const header = document.createElement('div'); header.className = 'icon-row icon-head';
    for (const label of ['Name / replaces', 'Sand · 16 / 24 / 32', 'Day · 16 / 24 / 32', 'Night · 16 / 24 / 32']) { const el = document.createElement('span'); el.textContent = label; header.append(el); }
    root.append(header);
    for (const [group, glyphs, registry] of groups) {
      heading(group, group);
      for (const glyph of glyphs) row(group, glyph.id, glyph.id, emojiLabels[group]![glyph.id]!, icon(glyph.iconId, registry));
    }
    heading(`Achievements · existing canonical drawings (${ACH.length} entries)`, 'achievement');
    for (const ac of ACH) row('achievement', ac.id, ac.name, achievementEmoji[ac.id]!, achievementGlyph(ac.id));
    heading(`Flags · ${COUNTRY_CODES.length - 1} countries + neutral · HUD / picker preview`, 'flag');
    for (const flag of flags) {
      const name = `${flag.id} · ${countryName(flag.id)}`;
      row('flag', flag.id, name, flag.id, icon(flag.iconId, flagRegistry, { label: name }), true);
    }
    const licence = document.createElement('details'); licence.dataset.flagLicence = '';
    const summary = document.createElement('summary'); summary.textContent = 'flag-icons · MIT licence and attribution';
    const notice = document.createElement('pre'); notice.style.whiteSpace = 'pre-wrap'; notice.textContent = FLAG_ICONS_LICENCE;
    licence.append(summary, notice); section.append(licence);
    heading('Night panel · unchanged drawings without light backing', 'night-panel');
    const warning = document.createElement('p');
    warning.textContent = 'Legibility limitation: dark ink (#1d2340) against #20324f measures 1.19:1. The comebacks/rematch arrows have no coloured fill; their entire drawing loses separation. Coloured glyphs also lose dark details outside their fills. Drawings remain unchanged for review.';
    section.append(warning);
    const nightPanel = document.createElement('div'); nightPanel.className = 'night-panel'; nightPanel.dataset.iconState = 'night-panel';
    const nightSample = (id: string, drawing: string): void => {
      const sample = document.createElement('span'); sample.className = 'glyph-sample'; sample.dataset.nightGlyph = id; sample.title = `${id} · 24px · unbacked night panel`;
      sample.innerHTML = drawing;
      const svg = sample.querySelector('svg')!; svg.setAttribute('width', '24'); svg.setAttribute('height', '24');
      nightPanel.append(sample);
    };
    for (const [group, glyphs, registry] of groups) for (const glyph of glyphs) nightSample(`${group}:${glyph.id}`, icon(glyph.iconId, registry));
    for (const ac of ACH) nightSample(`achievement:${ac.id}`, achievementGlyph(ac.id));
    section.append(nightPanel);
    for (const [state, title] of [['night-text', 'Night panel · ink follows the text'], ['night-chip', 'Night panel · alternative light backing chip']] as const) {
      heading(title, state);
      const panel = document.createElement('div'); panel.className = `night-panel ${state}`; panel.dataset.iconState = state;
      const samples: [string, string][] = [];
      for (const [group, glyphs, registry] of groups) for (const glyph of glyphs) samples.push([`${group}:${glyph.id}`, icon(glyph.iconId, registry)]);
      for (const ac of ACH) samples.push([`achievement:${ac.id}`, icon(`achievement:${GLYPH_OF[ac.id]}`, achievementRegistry)]);
      for (const [id, drawing] of samples) {
        const sample = document.createElement('span'); sample.className = 'glyph-sample'; sample.dataset.nightGlyph = id;
        sample.title = `${id} · 24px · ${state}`; sample.innerHTML = drawing;
        const svg = sample.querySelector('svg')!; svg.setAttribute('width', '24'); svg.setAttribute('height', '24');
        panel.append(sample);
      }
      section.append(panel);
    }
  },
};

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = [iconSet];
