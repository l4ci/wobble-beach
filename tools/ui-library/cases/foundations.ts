import { PLAYER_NAME_MAX } from '@wobble/shared/protocol';
import { decl } from './foundations.decl';
export { order } from './foundations.decl';
import type { FixtureContext, LibraryCase, SourceRef } from '../types';
import { specimen } from '../scaffold';
import { showToolbar } from '../case-setup';
import { MODE_ICON_IDS, modeIcon } from '../../../src/ui/components/mode-icons';
import { t } from '../../../src/i18n';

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
      { state: 'external-anchor', selector: '#m-credits a[href][target="_blank"]', role: 'link' },
      // Music credit (#2315): both names link where Pixabay's attribution points. Since #2405 each name is bold text
      // followed by a link icon; the icon anchor carries the accessible name with the new-tab hint.
      ...([
        ['Marco Conti', 'https://pixabay.com/users/velariomusic-54515099/', 'screens.credits.linkConti'],
        ['Pixabay', 'https://pixabay.com/music/', 'screens.credits.linkPixabay'],
      ] as const).flatMap(([name, href, label]) => [
        { state: 'external-anchor', selector: `#m-credits #m-credits-music b:has(+ a[href="${href}"])`, text: name },
        { state: 'external-anchor', selector: `#m-credits #m-credits-music a[href="${href}"][target="_blank"]`, role: 'link', attribute: ['aria-label', () => t(label)] as const },
      ]),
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
      const [{ settingsFixture }, { icon }, { registry: marks }] = await Promise.all([
        import('../fixtures'), import('../../../src/ui/components/icon'), import('../../../src/render/icons/mark-registry'),
      ]);
      const root = specimen(fixture.card, 'Icons');
      html(root, `<div class="row"><span class="ink-dark" style="display:inline-flex;width:32px;height:32px;padding:4px;border-radius:8px;background:#20324f;color:#fff7e0">${icon('mark:lock', marks).replace('<svg ', '<svg width="24" height="24" ')}</span><span class="ink-named" style="display:inline-flex;width:32px;height:32px;padding:4px">${icon('mark:info', marks, { label: 'Info' })}</span></div>`);
      showToolbar(settingsFixture(fixture, 'default').ctx);
    },
  }),
  foundation('mode-icons', {
    title: 'Mode icons · seven modes and the Custom rules marker at 48, 24, 20 and 16 px',
    description: 'The production line icons of the game modes (the play tiles show pictures instead, #2812): Vs Bot, Bot vs Bot, 2 Players, Tournament, Online, Career (quick play row, #1839), weekly event and the Custom rules marker, on sand and on white.',
    sources: [{ file: 'src/ui/components/mode-icons.ts', symbol: 'modeIcon', selector: '.mode-icon' }, style('mode-icons.css', '.mode-icon')],

    capabilities: 'Production factory; DOM only. Size follows font-size, colour follows currentColor.',
    obligations: ['The weekly event icon is on the weekly event card (weekly-event cases) and on the event button of the home screen (home-event), and the replay list and the quest help show the icons of their modes.'],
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
    title: 'Slider row · shared settings control',
    description: 'Production card row with the name on the left and the slider with its value on the right (#3074).',
    sources: [{ file: 'src/ui/components/range-number.ts', symbol: 'mountRangeNumber' }, style('controls.css', '.range-number')],

    capabilities: 'Native input and keyboard; edits emit fixture events without saving settings.',
    expectations: [
      { state: 'volume', selector: '#example-volume-row:has(output)' }, { state: 'tilt', selector: '#example-tilt-row:has(output)' },
      { state: 'locale-en', selector: '#example-volume-en-row:has(output)' }, { state: 'locale-en', selector: '#example-tilt-en-row:has(output)' },
      { state: 'locale-en', selector: '#example-volume-en-row label', text: 'Effects volume' },
      { state: 'locale-en', selector: '#example-tilt-en-row label', text: 'Tilt sensitivity' },
    ],
    async mount({ card, emit }) {
      const { mountRangeNumber } = await import('../../../src/ui/components/range-number');
      const { t, getLang, setLang, loadLang } = await import('../../../src/i18n');
      await loadLang('en');
      const root = specimen(card, 'Slider row');
      const sheet = document.createElement('div'); sheet.className = 'menu-card'; root.append(sheet);
      const originalLang = getLang();
      for (const suffix of ['', '-en']) {
        setLang(suffix ? 'en' : originalLang);
        for (const [id, key, min, fallback] of [['volume', 'screens.settings.volume', 0, 10], ['tilt', 'screens.settings.tiltSensitivity', 1, 5]] as const) {
          const row = document.createElement('div'); row.id = `example-${id}${suffix}-row`; sheet.append(row);
          const control = mountRangeNumber(row, { sliderId: `example-${id}${suffix}`, labelId: `example-${id}${suffix}-label`, min, max: 10,
            onInput: value => emit({ name: `range.${id}`, value }),
          });
          control.render(fallback, t(key));
        }
      }
      setLang(originalLang);
    },
  }),
  foundation('setting-card', {
    title: 'Card row · name, help, small text, control',
    description: 'The cream card of the menu style (#3074): 16 px corners, a line between rows, the name on the left with its help button, the control on the right. Rows: a switch, a dropdown with help, small text below the name, a joined strip that goes below the name when it does not fit, and buttons that always sit below the name.',
    sources: [{ file: 'src/ui/components/setting-card.ts', symbol: 'cardRow / settingCard', selector: '.menu-card .card-row' }, style('components/setting-card.css', '.menu-card / .card-row')],

    capabilities: 'Native pointer and keyboard; production switch, dropdown, strip and help tip.',
    obligations: ['The complete rows of a screen are visible in the settings cases.'],
    expectations: [
      { state: 'switch', selector: '.menu-card .card-row #sc-switch [role=switch]', role: 'switch' },
      { state: 'help', selector: '.menu-card .card-row.tipped .rl + #sc-help .helpbtn', role: 'button' },
      { state: 'small-text', selector: '.menu-card .card-row .row-name + .row-note', text: () => t('screens.settings.reactions.mouse') },
      { state: 'wide-control', selector: '.menu-card .card-row.wraps > #sc-strip.strip' },
      { state: 'below', selector: '.menu-card .card-row.below > #sc-chips .chip.on' },
    ],
    async mount({ card, emit }) {
      const [{ cardRow, settingCard }, { toggleSwitch }, { dropdown }, { choiceStrip }, { mountHelpTip }, { chips }, { applyI18n }] = await Promise.all([
        import('../../../src/ui/components/setting-card'), import('../../../src/ui/components/toggle-switch'), import('../../../src/ui/components/dropdown'),
        import('../../../src/ui/components/choice-strip'), import('../../../src/ui/components/help-tip'), import('../../../src/ui/components/chips'), import('../../../src/ui/i18n-dom'),
      ]);
      const root = specimen(card, 'Card row'); root.classList.add('menu-style');
      html(root, settingCard(
        cardRow({ text: 'screens.settings.haptics', nameId: 'sc-l-switch', control: '<span class="swhost" id="sc-switch"></span>' }),
        cardRow({ text: 'screens.settings.purist', nameId: 'sc-l-drop', helpId: 'sc-help', control: '<span class="ddhost" id="sc-drop"></span>' }),
        cardRow({ text: 'screens.settings.reactions', note: '<div class="row-note" data-i18n="screens.settings.reactions.mouse"></div>' }),
        cardRow({ text: 'screens.settings.pointSound', nameId: 'sc-l-strip', layout: 'wraps', control: '<span id="sc-strip"></span>' }),
        cardRow({ text: 'screens.settings.graphics', layout: 'below', control: '<span class="chips" id="sc-chips"></span>' }),
      ));
      applyI18n(root);
      const host = (id: string) => document.getElementById(id)!;
      const options = [{ value: 'a', label: t('screens.settings.pointSound.whistle') }, { value: 'b', label: t('screens.settings.pointSound.bell') }, { value: 'c', label: t('screens.settings.pointSound.bubup') }] as const;
      toggleSwitch(host('sc-switch'), true, value => emit({ name: 'card.switch', value }), { labelledBy: 'sc-l-switch' });
      dropdown(host('sc-drop'), options, 'a', value => emit({ name: 'card.dropdown', value }), { labelledBy: 'sc-l-drop' });
      mountHelpTip(host('sc-help'), { label: 'screens.settings.puristQuestion', text: 'screens.settings.puristHelp' });
      choiceStrip(host('sc-strip'), options, 'a', value => emit({ name: 'card.strip', value }), 'sc-l-strip');
      chips(host('sc-chips'), options, 'a', value => emit({ name: 'card.chips', value }));
    },
  }),
  foundation('choice-strip', {
    title: 'Joined strip · one choice of two or three',
    description: 'One choice of two or three options as one joined control, 40 px high, the chosen option blue (#3074). More than three options use a dropdown; on and off is always a switch.',
    sources: [{ file: 'src/ui/components/choice-strip.ts', symbol: 'choiceStrip', selector: '.strip' }, style('components/choice-strip.css', '.strip / .strip-opt')],

    capabilities: 'Native pointer and keyboard; a pick redraws the strip.',
    obligations: ['Settings → Sound and Settings → Input show the strip in its row.'],
    expectations: [
      { state: 'two', selector: '#strip-two .strip-opt:nth-child(2):last-child' }, { state: 'three', selector: '#strip-three .strip-opt:nth-child(3):last-child' },
      { state: 'chosen', selector: '#strip-three .strip-opt[aria-pressed=true]:first-child', role: 'button' },
      { state: 'keyboard-focus', selector: '#strip-focus .strip-opt.focus' },
    ],
    async mount({ card, emit }) {
      const { choiceStrip } = await import('../../../src/ui/components/choice-strip');
      const root = specimen(card, 'Joined strip'); root.classList.add('menu-style');
      const jump = [{ value: 'button', label: t('screens.settings.jump.button') }, { value: 'stick', label: t('screens.settings.jump.stick') }];
      const sound = [{ value: 'whistle', label: t('screens.settings.pointSound.whistle') }, { value: 'bell', label: t('screens.settings.pointSound.bell') }, { value: 'bubup', label: t('screens.settings.pointSound.bubup') }];
      for (const [id, options] of [['two', jump], ['three', sound], ['focus', sound]] as const) {
        html(root, `<div class="row"><span class="sr-only" id="strip-l-${id}">${id}</span><span id="strip-${id}"></span></div>`);
        let value = options[0].value;
        const host = document.getElementById(`strip-${id}`)!;
        const draw = (): void => choiceStrip(host, options, value, next => { value = next; emit({ name: `strip.${id}`, value: next }); draw(); }, `strip-l-${id}`);
        draw();
        if (id === 'focus') host.children[1].classList.add('focus');
      }
    },
  }),
  foundation('section-heading', {
    title: 'Section heading · plain dark comic text / help / long title',
    description: 'The heading above a card in the menu style (#3074): dark comic text without a pill and without a yellow outline.',
    sources: [{ file: 'src/ui/components/setting-card.ts', symbol: 'sectionHeading', selector: '.section-head' }, style('components/setting-card.css', '.section-head')],

    capabilities: 'Production CSS and i18n; DOM only.',
    expectations: [{ state: 'default', selector: '[data-state="default"] h2.section-head', text: () => t('screens.settings.display') },
      { state: 'help', selector: '[data-state="help"] .section-title .helpbtn' }, { state: 'long', selector: '[data-state="long"] .section-title > h3.section-head' }],
    async mount({ card }) {
      const [{ sectionHeading }, { applyI18n }, { mountHelpTip }] = await Promise.all([import('../../../src/ui/components/setting-card'), import('../../../src/ui/i18n-dom'), import('../../../src/ui/components/help-tip')]);
      const root = specimen(card, 'Section heading');
      html(root, `<div data-state="default">${sectionHeading('screens.settings.display')}</div>`
        + `<div data-state="help">${sectionHeading('screens.settings.display', { helpId: 'lib-section-help' })}</div>`
        + `<div data-state="long" style="width:260px">${sectionHeading('screens.settings.puristQuestion', { level: 3, helpId: 'lib-section-long' })}</div>`);
      applyI18n(root);
      for (const id of ['#lib-section-help', '#lib-section-long']) mountHelpTip(root.querySelector<HTMLElement>(id)!, { label: 'screens.settings.puristQuestion', text: 'screens.settings.puristHelp' });
    },
  }),
  foundation('foot-bar', {
    title: 'Footer · main button, side icons, side actions without a main button',
    description: 'The footer rule of every menu screen (#3253): the main button fills the free width, a side action marked data-foot-icon is a round icon button that keeps its words as name and title. Without a main button the words stay.',
    sources: [style('components/foot-bar.css', '[data-foot-icon]')],

    capabilities: 'Production CSS; DOM only.',
    expectations: [
      { state: 'main', selector: '[data-state="main"] .actions .primary' },
      { state: 'side', selector: '[data-state="side"] [data-foot-icon="exit"][title]' }, { state: 'side', selector: '[data-state="side"] [data-foot-icon="share"][title]' },
      { state: 'words', selector: '[data-state="words"] [data-foot-icon="exit"]' },
    ],
    async mount({ card }) {
      const root = specimen(card, 'Footer');
      const side = (icon: string, words: string) => `<button class="btn" type="button" data-foot-icon="${icon}" title="${words}">${words}</button>`;
      const main = `<button class="btn primary" type="button">${t('menu.main.play')}</button>`;
      const bar = (state: string, buttons: string) => `<div class="foot-bar" data-state="${state}" style="width:240px;max-width:100%"><div class="actions">${buttons}</div></div>`;
      html(root, bar('main', main) + bar('side', side('exit', t('screens.go.exit')) + side('share', t('screens.replays.shareTitle')) + main) + bar('words', side('exit', t('screens.go.exit'))));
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
