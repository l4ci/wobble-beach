import { PLAYER_NAME_MAX } from '@wobble/shared/protocol';
import { decl } from './foundations.decl';
export { order } from './foundations.decl';
import type { FixtureContext, LibraryCase, SourceRef } from '../types';
import { specimen } from '../scaffold';
import { MODE_ICON_IDS, modeIcon } from '../../../src/ui/components/mode-icons';

const style = (file: string, selector: string): SourceRef => ({ file: `src/styles/${file}`, symbol: 'production stylesheet', selector });
const creditsSource: SourceRef = { file: 'src/ui/screens/credits.ts', symbol: 'mountCredits', selector: '.credits' };
const LATER = {
  menus: 'Class specimen only: the headings, labels and links as they sit in the menu, mode-select, setup and profile compositions are shown by the screen cases.',
  chrome: 'Class specimen only: pause, result and tournament titles, toolbar and in-game text appear in the chrome cases on their real backdrops.',
  accounts: 'Class specimen only: account, replay and online links, status text and notices appear in the account, replay and online cases.',
};

/** The real Credits screen is a contextual live crop (headings, paragraphs, anchors) rather than a copy of its markup. */
async function creditsCrop(fixture: FixtureContext): Promise<HTMLElement> {
  const [{ mountCredits }, { settingsFixture }] = await Promise.all([import('../../../src/ui/screens/credits'), import('../fixtures')]);
  const { ctx } = settingsFixture(fixture, 'default');
  const credits = mountCredits(fixture.card, ctx);
  credits.el.hidden = false;
  return credits.el;
}
const html = (root: HTMLElement, markup: string) => { const host = document.createElement('div'); host.innerHTML = markup; root.append(...host.children); };

const foundation = (family: string, rest: Omit<LibraryCase, 'id' | 'states' | 'group' | 'owners'> & { owners?: readonly string[] }): LibraryCase =>
  ({ ...decl(`foundation-${family}`), group: 'Foundations', owners: ['global'], presentation: 'atom', ...rest });

export const foundations: LibraryCase[] = [
  foundation('headings', {
    title: 'Headings · page title, display head, section label, credits headings',
    description: 'Existing heading styles. The page title and class specimens use the production stylesheet; the Credits headings are a live crop of the real screen.',
    sources: [style('typography.css', '.head, .ptitle, .label'), creditsSource],

    capabilities: 'Production CSS; DOM only. Class specimens are not the owning compositions.',
    obligations: [LATER.menus, LATER.chrome],
    expectations: [
      { state: 'page-title', selector: '#library-specimen .ptitle' }, { state: 'display-head', selector: '#library-specimen .head' },
      { state: 'section-label', selector: '#library-specimen .label' }, { state: 'credits-live', selector: '#m-credits h3' },
    ],
    async mount(fixture) {
      const root = specimen(fixture.card, 'Wobble Beach');
      html(root, '<div class="ptitle"><span>Wobble Beach</span></div><div class="head">Wobble Beach</div><div class="label" data-i18n="menu.setup.game"></div>');
      await creditsCrop(fixture);
    },
  }),
  foundation('text', {
    title: 'Body and auxiliary text · row labels, paragraphs',
    description: 'Row labels (.rl) with the production row layout and the real Credits paragraphs.',
    sources: [style('controls.css', '.rl'), creditsSource],

    capabilities: 'Production CSS and i18n; DOM only.',
    obligations: [LATER.menus, LATER.accounts, 'Canvas text that copies DOM text is not exercised here.'],
    expectations: [{ state: 'row-label', selector: '#library-specimen .rl' }, { state: 'body-paragraph', selector: '#m-credits p' }],
    async mount(fixture) {
      const root = specimen(fixture.card, 'Text');
      html(root, '<div class="row"><span class="rl" data-i18n="screens.common.name"></span><span class="rl" data-i18n="screens.common.color"></span></div>');
      await creditsCrop(fixture);
    },
  }),
  foundation('links', {
    title: 'Links · external anchors in the Credits screen',
    description: 'Real anchors from the production Credits copy, with native keyboard focus. External navigation is denied by the fixture.',
    sources: [creditsSource, { file: 'src/i18n/lang/de/screens.ts', symbol: 'screens.credits.tribute' }],

    capabilities: 'Native focus (actual focus is asserted by the browser spec); external navigation is blocked by the frame adapter.',
    obligations: [LATER.accounts, 'Share and copy affordances and their clipboard outcomes are shown by the replay share cases; clipboard writes stay denied.'],
    expectations: [
      { state: 'external-anchor', selector: '#m-credits a[href]', role: 'link' },
      // Music credit (#2315): both names link where Pixabay's attribution points.
      { state: 'external-anchor', selector: '#m-credits #m-credits-music a[href="https://pixabay.com/users/velariomusic-54515099/"]', role: 'link', text: () => 'Marco Conti' },
      { state: 'external-anchor', selector: '#m-credits #m-credits-music a[href="https://pixabay.com/music/"]', role: 'link', text: () => 'Pixabay' },
      { state: 'keyboard-focus', selector: '#m-credits a[href]:not([tabindex="-1"])', role: 'link' },
    ],
    async mount(fixture) { specimen(fixture.card, 'Links'); await creditsCrop(fixture); },
  }),
  foundation('buttons', {
    title: 'Buttons · primary, chip, native-disabled, aria-disabled',
    description: 'Production button styles. A native-disabled button never fires; an aria-disabled button stays focusable and fires unless its handler guards, as in the menus.',
    sources: [style('controls.css', '.actions .primary / .chip / :disabled'), { file: 'src/ui/components/chips.ts', symbol: 'mkChip', selector: '.chip' }],

    capabilities: 'Native pointer and keyboard.',
    obligations: [LATER.menus, LATER.chrome, '`.locked` and aria-disabled menu buttons appear in the real menu cases (home-*).'],
    expectations: [
      { state: 'primary', selector: '.actions button.primary', role: 'button' }, { state: 'chip', selector: '#library-specimen .row .chip:not(:disabled):not([aria-disabled="true"])' },
      { state: 'native-disabled', selector: 'button:disabled' }, { state: 'aria-disabled', selector: 'button[aria-disabled="true"]', absent: 'button[aria-disabled="true"]:disabled' },
    ],
    async mount({ card, emit }) {
      const { mkChip } = await import('../../../src/ui/components/chips');
      const root = specimen(card, 'Buttons');
      const actions = document.createElement('div'); actions.className = 'actions';
      const primary = document.createElement('button'); primary.className = 'primary'; primary.textContent = 'Primary';
      primary.addEventListener('click', () => emit({ name: 'foundation.primary' })); actions.append(primary);
      const row = document.createElement('div'); row.className = 'row';
      const native = document.createElement('button'); native.className = 'chip'; native.disabled = true; native.textContent = 'Native disabled';
      const aria = document.createElement('button'); aria.className = 'chip'; aria.setAttribute('aria-disabled', 'true'); aria.textContent = 'Aria disabled';
      row.append(mkChip('Chip', () => emit({ name: 'foundation.chip' })), native, aria);
      root.append(actions, row);
    },
  }),
  foundation('tabs', {
    title: 'Tabs · settings tab chips',
    description: 'The production `.tabs .chip` styling still used by the settings tab row, with its on-toggle. The click toggle is fixture logic; the profile and stats tab rows are the tab-row atom.',
    sources: [style('controls.css', '.tabs .chip'), { file: 'src/ui/screens/settings.ts', symbol: 'setTab', selector: '#set-tabs' }],

    capabilities: 'Native pointer and keyboard on chips.',
    obligations: ['The profile and stats tab rows are the tab-row atom; their real screen handlers run in the profile and stats cases.'],
    expectations: [{ state: 'tab-on', selector: '.tabs .chip.on' }, { state: 'tab-off', selector: '.tabs .chip:not(.on)' }],
    async mount({ card }) {
      const { mkChip } = await import('../../../src/ui/components/chips');
      const root = specimen(card, 'Tabs');
      const tabs = document.createElement('div'); tabs.className = 'tabs'; root.append(tabs);
      const chipsOf: HTMLButtonElement[] = [];
      for (const label of ['Stats', 'Achievements']) {
        const chip = mkChip(label, () => chipsOf.forEach(c => c.classList.toggle('on', c === chip))); chipsOf.push(chip); tabs.append(chip);
      }
      chipsOf[0].classList.add('on');
    },
  }),
  foundation('icons', {
    title: 'Icons · settings cog, inherited ink on a dark surface, named mark',
    description: 'The production app-controls settings cog, the decorative lock mark taking the light text colour of a dark surface (currentColor), and the info mark with an accessible name. The shared drawings and popup variants appear in icon-set and feedback-toast.',
    sources: [{ file: 'src/ui/components/app-controls.ts', symbol: 'mountAppControls', selector: '#settings-button svg' }, { file: 'src/ui/components/icon.ts', symbol: 'icon', selector: 'svg[aria-hidden], svg[role="img"]' }],

    capabilities: 'Production factory and the shared icon adapter; DOM only.',
    obligations: ['Keyboard and avatar icons in input selection appear in the setup and settings cases.', 'The logo ball, touch-control and tilt HUD icons appear in the chrome cases.'],
    expectations: [
      { state: 'settings-cog', selector: '#settings-button svg' },
      { state: 'inherited-ink-dark', selector: '#library-specimen .ink-dark svg[aria-hidden="true"]' },
      { state: 'named-mark', selector: '#library-specimen svg[role="img"]', attribute: ['aria-label', 'Info'] },
    ],
    async mount(fixture) {
      const [{ mountAppControls }, { settingsFixture }, { icon }, { registry: marks }] = await Promise.all([
        import('../../../src/ui/components/app-controls'), import('../fixtures'), import('../../../src/ui/components/icon'), import('../../../src/render/icons/mark-registry'),
      ]);
      const root = specimen(fixture.card, 'Icons');
      html(root, `<div class="row"><span class="ink-dark" style="display:inline-flex;width:32px;height:32px;padding:4px;border-radius:8px;background:#20324f;color:#fff7e0">${icon('mark:lock', marks).replace('<svg ', '<svg width="24" height="24" ')}</span><span class="ink-named" style="display:inline-flex;width:32px;height:32px;padding:4px">${icon('mark:info', marks, { label: 'Info' })}</span></div>`);
      mountAppControls(document.body, settingsFixture(fixture, 'default').ctx).update({ visible: true });
    },
  }),
  foundation('mode-icons', {
    title: 'Mode icons · eight modes and the Custom rules marker at 48, 24, 20 and 16 px',
    description: 'The production line icons of the game modes (the mode cards use them): Vs Bot, Bot vs Bot, 2 Players, Tournament, Online, Ranked (trophy, #1888), Career (quick play row, #1839), weekly event and the Custom rules marker, on sand and on white.',
    sources: [{ file: 'src/ui/components/mode-icons.ts', symbol: 'modeIcon', selector: '.mode-icon' }, style('mode-icons.css', '.mode-icon')],

    capabilities: 'Production factory; DOM only. Size follows font-size, colour follows currentColor.',
    obligations: ['The mode cards show the mode icons in the play-screen mode-select case; the weekly event icon is on the weekly event card (weekly-event cases) and the quick play buttons show their mode icons (home-profile case); only the Custom rules icon has no screen yet and appears here only.'],
    expectations: MODE_ICON_IDS.map(id => ({ state: id, selector: `#library-specimen [data-mode-icon="${id}"] .mode-icon :is(path, rect, circle)` })),
    async mount({ card }) {
      const root = specimen(card, 'Mode icons');
      for (const bg of ['#f4e2b8', '#ffffff']) {
        const row = document.createElement('div');
        row.style.cssText = `display:flex;flex-wrap:wrap;gap:18px;align-items:center;padding:10px;color:#1d2340;background:${bg}`;
        for (const id of MODE_ICON_IDS) {
          const cell = document.createElement('span'); cell.dataset.modeIcon = id; cell.style.cssText = 'display:inline-flex;align-items:center;gap:6px';
          cell.innerHTML = [48, 24, 20, 16].map(px => `<span style="font-size:${px}px;line-height:1">${modeIcon(id)}</span>`).join('');
          row.append(cell);
        }
        root.append(row);
      }
    },
  }),
  foundation('fields', {
    title: 'Fields · text, range, disabled',
    description: 'Production input styling inside the #menu context: pill text input, tilt-sensitivity range track and a disabled input.',
    sources: [style('controls.css', '#menu input / .prow input / .tilt-sensitivity input[type=range]'), { file: 'src/ui/components/tilt-sensitivity.ts', symbol: 'mountTiltSensitivity' }],

    capabilities: 'Native input behavior.',
    obligations: ['Name, country and device fields appear in the setup and profile cases.', 'Email and room-code fields with native validation appear in the account and online cases.'],
    expectations: [
      { state: 'text-field', selector: '#library-specimen .prow input' }, { state: 'range-field', selector: '#library-specimen input[type="range"]' },
      { state: 'disabled-field', selector: '#library-specimen input:disabled' },
    ],
    async mount({ card }) {
      const root = specimen(card, 'Fields');
      html(root, `<div class="row prow"><span class="rl" data-i18n="screens.common.name"></span><input maxlength="${PLAYER_NAME_MAX}" spellcheck="false" placeholder="Ada"></div>
        <div class="row"><div class="tilt-sensitivity"><input type="range" min="1" max="10" value="5" aria-label="Range"></div></div>
        <div class="row prow"><input disabled value="Disabled" aria-label="Disabled"></div>`);
    },
  }),
  foundation('range-number', {
    title: 'Range and number · shared settings control',
    description: 'Production slider and number entry, kept together below the label on narrow viewports.',
    sources: [{ file: 'src/ui/components/range-number.ts', symbol: 'mountRangeNumber' }, style('controls.css', '.range-number')],

    capabilities: 'Native input and keyboard; edits emit fixture events without saving settings.',
    expectations: [
      { state: 'volume', selector: '#example-volume-row' }, { state: 'tilt', selector: '#example-tilt-row' },
      { state: 'locale-en', selector: '#example-volume-en-row', text: 'Effects volume' },
      { state: 'locale-en', selector: '#example-tilt-en-row', text: 'Tilt sensitivity' },
    ],
    async mount({ card, emit }) {
      const { mountRangeNumber } = await import('../../../src/ui/components/range-number');
      const { t, getLang, setLang, loadLang } = await import('../../../src/i18n');
      await loadLang('en');
      const root = specimen(card, 'Range and number');
      const originalLang = getLang();
      for (const suffix of ['', '-en']) {
        setLang(suffix ? 'en' : originalLang);
        for (const [id, key, min, fallback] of [['volume', 'screens.settings.volume', 0, 10], ['tilt', 'screens.settings.tiltSensitivity', 1, 5]] as const) {
          const row = document.createElement('div'); row.id = `example-${id}${suffix}-row`; root.append(row);
          const control = mountRangeNumber(row, { sliderId: `example-${id}${suffix}`, labelId: `example-${id}${suffix}-label`, min, max: 10, fallback,
            onInput: value => emit({ name: `range.${id}`, value }),
          });
          control.render(fallback, t(key));
        }
      }
      setLang(originalLang);
    },
  }),
  foundation('selection', {
    title: 'Selection · selected, unselected, locked group',
    description: 'Production chips() in a normal group and in a `.chips.locked` group: the locked group stays focusable (not native disabled) but never picks, by pointer, keyboard or pad.',
    sources: [{ file: 'src/ui/components/chips.ts', symbol: 'chips', selector: '.chip.on / .chips.locked' }],

    capabilities: 'Native pointer and keyboard; the locked group logs no pick.',
    obligations: ['Colour, ball, country and device selectors from their registries appear in the registry cases.'],
    expectations: [
      { state: 'selected', selector: '.chip.on' }, { state: 'unselected', selector: '.chip:not(.on)' }, { state: 'locked-group', selector: '.chips.locked' },
    ],
    async mount({ card, emit }) {
      const { chips } = await import('../../../src/ui/components/chips');
      const root = specimen(card, 'Selection');
      const options = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }];
      for (const locked of [false, true]) {
        const host = document.createElement('div'); host.className = 'chips'; root.append(host);
        let value = 'a';
        const render = (): void => chips(host, options, value, next => { value = next; emit({ name: `selection.${locked ? 'locked' : 'free'}`, value: next }); render(); }, locked);
        render();
      }
    },
  }),
  foundation('layout', {
    title: 'Layout · rows, actions bar, wrapping',
    description: 'Production `.row`, `.actions` and a deliberately wrapping chip row. Use the viewport selector for the existing narrow behavior.',
    sources: [style('base.css', '.cv / .actions'), style('controls.css', '.row / .chips')],

    capabilities: 'Production CSS at the selected viewport.',
    obligations: [LATER.menus, LATER.chrome, 'Scrolling cards, safe areas and landscape compositions are visible in the screen cases at the selected viewport.'],
    expectations: [{ state: 'row', selector: '#library-specimen .row' }, { state: 'actions-bar', selector: '#library-specimen .actions' }, { state: 'wrapping-row', selector: '#library-specimen .chips.wrap' }],
    async mount({ card }) {
      const { mkChip } = await import('../../../src/ui/components/chips');
      const root = specimen(card, 'Layout');
      html(root, '<div class="row"><span class="rl" data-i18n="screens.common.name"></span></div><div class="chips wrap"></div><div class="actions"><button class="primary" data-i18n="screens.common.back"></button></div>');
      const wrap = root.querySelector('.wrap')!;
      for (let i = 1; i <= 14; i++) wrap.append(mkChip(`Option ${i}`, () => {}));
    },
  }),
  foundation('motion', {
    title: 'Motion · animated and reduced-motion',
    description: 'Production chip presses and a real reaction wheel. Reaction-slot transitions follow `prefers-reduced-motion`. The frame records the active mode; use the browser emulation to compare. Entrance animations of full screens belong to their screens.',
    sources: [style('motion.css', '@media (prefers-reduced-motion: reduce)'), style('controls.css', '.chip:active transition'), { file: 'src/ui/components/reaction-wheel.ts', symbol: 'mountReactionWheel' }],

    capabilities: 'Actual browser media query; no changed motion rules.',
    obligations: [LATER.menus, 'Canvas motion and toast queues are not exercised here; the canvas cases draw settled frames.'],
    expectations: [{ state: 'animated', selector: '#library-specimen .chip' }, { state: 'reduced-motion', selector: 'html[data-motion]', also: '.reaction-slot' }],
    async mount({ card }) {
      const { mkChip } = await import('../../../src/ui/components/chips');
      const root = specimen(card, 'Motion');
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      document.documentElement.dataset.motion = reduced ? 'reduced' : 'animated';
      root.append(mkChip(reduced ? 'Reduced motion' : 'Press me (animated)', () => {}));
      const { mountReactionWheel } = await import('../../../src/ui/components/reaction-wheel');
      const wheel = mountReactionWheel(root, slot => root.dataset.reaction = String(slot));
      wheel.render({ open: true, slot: 0, waitMs: 0, x: 260, y: 150, touch: false, grid: false });
      root.style.minHeight = '250px';
    },
  }),
];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = foundations;
