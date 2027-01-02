import { decl } from './icon-ink-comparison.decl';
export { order } from './icon-ink-comparison.decl';
import type { LibraryCase } from '../types';
import { specimen } from '../scaffold';
import { chips, type ChipOption } from '../../../src/ui/components/chips';
import { deviceIcon, deviceLabel } from '../../../src/ui/components/device-icons';
import { ruleChoice } from '../../../src/ui/components/rule-names';
import { icon } from '../../../src/ui/components/icon';

const ICON_INK_SURFACES = ['selected-chip', 'control-hint', 'night-panel'] as const;
const ICON_INK_TREATMENTS = ['a', 'b', 'c'] as const;
export const ICON_INK_STATES = ICON_INK_SURFACES.flatMap(surface => ICON_INK_TREATMENTS.map(treatment => `${surface}-${treatment}`));
export const ICON_INK_IDS = ['device:mouse', 'device:keyboard', 'rule:rocket', 'achievement:deadball'] as const;

/** Deliberately fixture-owned: neither proposal changes the production SVG or CSS. */
export const iconInkComparison: LibraryCase = {
  ...decl('icon-ink-comparison'), title: 'Icon ink · A / B / C comparison', group: 'Controls',
  presentation: 'atom', atomLayout: 'single-sheet', fitContent: true, owners: ['icon-ink-comparison'],
  description: 'Approval pending: the same four approved drawings on a selected chip, control hint and night panel. A inherits ink; B makes white fills transparent; C adds light backing with dark ink.',
  sources: [
    { file: 'src/ui/components/chips.ts', symbol: 'chips' },
    { file: 'src/ui/components/device-icons.ts', symbol: 'deviceIcon / deviceLabel' },
    { file: 'src/ui/components/rule-names.ts', symbol: 'ruleChoice' },
    { file: 'src/ui/components/icon.ts', symbol: 'icon' },
  ],

  capabilities: 'Side-by-side visual comparison only; selected chips have safe no-op actions.',
  obligations: [
    'No treatment is approved for production. Paths, coloured fills, icon identities and game behaviour remain unchanged.',
    'Control hints reuse production .key styling and deviceLabel(); rocket and mini ball use the same icon adapter in fixture-only hint contexts.',
    'Night is the catalog proposal #20324f with light text, not an existing production panel theme.',
  ],
  expectations: ICON_INK_STATES.flatMap(state => ICON_INK_IDS.map(id => ({ state, selector: `[data-ink-state="${state}"] [data-icon="${id}"] svg` }))),
  async mount({ card }) {
    const root = specimen(card, 'Icon ink comparison'); root.classList.add('icon-ink-comparison');
    const style = document.createElement('style');
    style.textContent = `
      .icon-ink-comparison{font:14px/1.4 Fredoka,system-ui,sans-serif;color:var(--ink);max-width:1000px}
      .icon-ink-comparison .ink-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
      .icon-ink-comparison .ink-cell{padding:12px;border:1px solid #b9b8af;border-radius:8px;min-width:0}
      .icon-ink-comparison h2{font-size:16px;margin:0 0 12px}
      .icon-ink-comparison .ink-samples{display:flex;flex-direction:column;align-items:flex-start;gap:10px}
      .icon-ink-comparison [data-surface=control-hint]{background:#426b86;color:#fff;text-shadow:0 1px 3px rgba(0,0,0,.6)}
      .icon-ink-comparison [data-surface=night-panel]{background:#20324f;color:#fff7e0}
      .icon-ink-comparison .ink-label{display:inline-flex;align-items:center;gap:6px}
      .icon-ink-comparison [data-treatment=b] svg [fill="#fff"]{fill:transparent}
      .icon-ink-comparison [data-treatment=c] .inline-icon{color:var(--ink);background:var(--panel-light);border-radius:4px;box-shadow:0 0 0 4px var(--panel-light);text-shadow:none;margin-right:4px}
      .icon-ink-comparison [data-treatment=c] .chip>.inline-icon{margin-right:calc(.25em + 4px)}
      @media(max-width:600px){.icon-ink-comparison .ink-grid{grid-template-columns:1fr}}
    `;
    const note = document.createElement('p');
    note.textContent = 'A · inherited ink. B · inherited ink, white fills transparent (outline). C · light backing chip, dark ink. Mouse / keyboard / rocket / mini ball use their approved production drawings in every cell.';
    const grid = document.createElement('div'); grid.className = 'ink-grid'; root.append(style, note, grid);
    const options: ChipOption<string>[] = [
      { value: 'mouse', label: 'Mouse', icon: deviceIcon('mouse') },
      { value: 'keyboard', label: 'Keyboard', icon: deviceIcon('wasd') },
      { value: 'rocket', label: ruleChoice('speed', 1.5).short, icon: ruleChoice('speed', 1.5).icon },
      { value: 'mini', ...ruleChoice('ball', 0.7) },
    ];
    for (const surface of ICON_INK_SURFACES) for (const treatment of ICON_INK_TREATMENTS) {
      const cell = document.createElement('section'); cell.className = 'ink-cell';
      cell.dataset.inkState = `${surface}-${treatment}`; cell.dataset.surface = surface; cell.dataset.treatment = treatment;
      const title = document.createElement('h2'); title.textContent = `${surface} · ${treatment.toUpperCase()}`;
      const samples = document.createElement('div'); samples.className = 'ink-samples'; cell.append(title, samples); grid.append(cell);
      for (const option of options) {
        if (surface === 'selected-chip') {
          const host = document.createElement('div'); host.className = 'chips'; samples.append(host);
          chips(host, [option], option.value, () => {});
        } else {
          const label = document.createElement('div'); label.className = surface === 'control-hint' ? 'key' : 'ink-label';
          if (option.value === 'mouse' || option.value === 'keyboard') label.innerHTML = deviceLabel(option.value === 'mouse' ? 'mouse' : 'wasd', option.label);
          else {
            const drawing = document.createElement('span'); drawing.className = 'inline-icon';
            drawing.innerHTML = icon(option.icon!.id, option.icon!.registry);
            label.append(drawing, document.createTextNode(` ${option.label}`));
          }
          label.querySelector('.inline-icon')!.setAttribute('data-icon', option.icon!.id);
          samples.append(label);
        }
      }
    }
  },
};

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = [iconInkComparison];
