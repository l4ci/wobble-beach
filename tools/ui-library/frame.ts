import '../../src/styles/index.css';
import '../../src/styles/result.css';
import '../../src/styles/late-collection.css';
import '../../src/styles/late.css';
import 'virtual:ui-library-fonts.css';
import { mountScaffold } from './scaffold';
import { gateEmit } from './emit-gate';
import { isolateFixture } from './isolation';
import { verifyExpectations } from './verify';
import { contentHeight, installSheet, isolateState } from './sheet';
import type { FixtureEvent, FrameMessage, StateVerification } from './types';

const params = new URLSearchParams(location.search);
const generation = params.get('generation') ?? '';
/** `sheet=white` renders an atom alone on a white sheet; `state` limits the frame to one declared state of it. */
const whiteSheet = params.get('sheet') === 'white';
const cellState = params.get('state');
// WebKit throttles offscreen cells, including multi-viewport screen comparisons.
const frameClock = whiteSheet || cellState ? parent : window;
const afterFrame = () => new Promise<void>(resolve => frameClock.requestAnimationFrame(() => resolve()));
function send(message: FrameMessage): void { parent.postMessage(message, location.origin); }
const gate = gateEmit((event: FixtureEvent) => send({ channel: 'wb-ui-library', generation, type: 'event', event }));
const emit = gate.emit;
const failure = (error: unknown) => send({ channel: 'wb-ui-library', generation, type: 'error', error: String(error) });
window.addEventListener('error', event => failure(event.error ?? event.message));
window.addEventListener('unhandledrejection', event => failure(event.reason));
isolateFixture(emit);

async function mount(): Promise<void> {
  const card = mountScaffold();
  const { installScrollFade } = await import('../../src/ui/components/scroll-fade');
  installScrollFade(document.getElementById('menu')!);
  const { installTextFit } = await import('../../src/ui/components/text-fit');
  installTextFit(document.getElementById('menu')!);
  if (whiteSheet) installSheet();
  document.getElementById('menubtn')?.addEventListener('click', () => emit({ name: 'fixture.menu-request' }));
  const [{ loadAdminTexts, loadLang, loadLateTexts, loadPlaytestTexts, loadTeamTexts, setLang }, { applyI18n }, { findCase }, { isCompleteLang, DEFAULT_LANG }] = await Promise.all([
    import('../../src/i18n'), import('../../src/ui/i18n-dom'), import('./manifest'), import('../../src/i18n/registry'),
  ]);
  const requestedLocale = params.get('locale');
  const locale = isCompleteLang(requestedLocale) ? requestedLocale : DEFAULT_LANG;
  // Skin parts load on demand in the game (#2091); every catalog case draws with all of them loaded, as test builds do.
  const skinParts = import('../../src/render/skins/registry').then(m => m.loadAllSkinParts());
  await loadLang(locale);
  await skinParts;
  setLang(locale);
  await Promise.all([loadLateTexts(), loadAdminTexts(), loadPlaytestTexts(), loadTeamTexts()]);   // a case mounts any screen at once
  document.documentElement.lang = locale; applyI18n(document);
  const selected = findCase(params.get('case'));
  if (!selected) throw new Error(`Unknown catalog case: ${params.get('case')}`);
  // A device's safe-area insets (#1556, sides #2933): the browser cannot fake env(), so the frame sets the raw tokens the safe-area tokens (and the menu's divided copies, #2584) are built from.
  const { insetBottom, insetSides, insetRight } = (cellState ? selected.viewports?.[cellState] : undefined) ?? {};
  const setInset = (edge: string, px?: number) => { if (px) document.documentElement.style.setProperty(`--safe-raw-${edge}`, `${px}px`); };
  setInset('bottom', insetBottom); setInset('left', insetSides); setInset('right', insetRight ?? insetSides);
  // The menu grows with the window in the game (#2584, app/viewport.ts); the frame publishes the same factor for its own size.
  const [{ uiScale }, { menuFactorWriter }] = await Promise.all([import('../../src/config/ui-scale'), import('../../src/app/viewport')]);
  const writeFactor = menuFactorWriter();
  const publishUiScale = () => {
    // Isolated atoms sit in cells of their own size and keep it; screens and compositions grow like the game's menu.
    const k = selected.presentation === 'atom' ? 1 : Math.round(uiScale(innerWidth, innerHeight) * 1000) / 1000;
    writeFactor(k, innerHeight);
  };
  publishUiScale(); window.addEventListener('resize', publishUiScale);
  // Canvas-only fonts are not necessarily requested by document.fonts.ready, so load explicitly.
  await Promise.all([document.fonts.load('16px Fredoka'), document.fonts.load('32px "Luckiest Guy"')]);
  if (selected.group !== 'Canvas' && !whiteSheet) {
    const [{ drawBackground, createSandTexture }, { resize, view }, { seededRng }] = await Promise.all([
      import('../../src/render/background'), import('../../src/render/view'), import('../../src/sim/rng'),
    ]);
    const canvas = document.getElementById('c');
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Production scaffold is missing canvas #c');
    const paint = canvas.getContext('2d');
    if (!paint) throw new Error('2D canvas is unavailable');
    const sandTex = createSandTexture(seededRng(490));
    const render = () => {
      resize(canvas);
      paint.setTransform(view.dpr * view.s, 0, 0, view.dpr * view.s, view.ox * view.dpr, view.oy * view.dpr);
      drawBackground(paint, { view, fx: { gimmicks: false, clouds: false, sun: true, sea: true, shadows: false, particles: false, fps: false, screenShake: true },
        frame: 240, sunFlash: 0, flagFlapT: [0, 0], clouds: [], glitter: [], gimmicks: [], actors: [], sandTex, rng: seededRng(490), daytime: (params.get('daytime') ?? selected.daytime) === 'night' ? 'night' : 'noon' });
    };
    render(); window.addEventListener('resize', render);
  }
  await selected.mount({ locale, card, emit });
  // The home logo block and bottom rows use the game's inner factor (`--home-k`, #2584): the same layout code settles it here, now and on every resize.
  const sceneCanvas = document.getElementById('c');
  if (selected.presentation !== 'atom' && !whiteSheet && sceneCanvas instanceof HTMLCanvasElement) {
    const [{ createMenuSceneLayout }, { menuZoom }] = await Promise.all([import('../../src/app/menu-scene-layout'), import('../../src/ui/zoom')]);
    const menu = document.getElementById('menu')!;
    const layout = createMenuSceneLayout(() => sceneCanvas, () => {}, () => menuZoom(menu));
    layout.settle(); window.addEventListener('resize', () => layout.settle());
  }
  // The tournament board is a sibling of #menu, just as in app/menu.ts.
  const tour = document.getElementById('tour');
  if (tour) installScrollFade(tour);
  applyI18n(document);
  await document.fonts.ready;
  // The panel's 200 ms open (#1116) jumps to its end state, so geometry is read from the settled box; "Open again" in the transition case replays it live.
  for (const panel of document.querySelectorAll('.cardwrap')) for (const a of panel.getAnimations()) a.finish();
  await afterFrame(); await afterFrame();
  const facts = `${innerWidth}×${innerHeight} CSS px · DPR ${devicePixelRatio} · actual fine=${matchMedia('(any-pointer:fine)').matches}, coarse=${matchMedia('(any-pointer:coarse)').matches}, hover=${matchMedia('(any-hover:hover)').matches} · locale=${locale}`;
  const accessibility = Array.from(document.querySelectorAll('[role=tooltip], [role=status], [id^=match-status-], [aria-label], [aria-describedby]'))
    .map(element => `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}: ${element.getAttribute('aria-label') ?? element.textContent ?? ''}${element.hasAttribute('hidden') ? ' [hidden]' : ''}`);
  // Each declared state is read back from the rendered DOM; a state without an expectation is reported, never passed.
  // `verify=off` keeps the pristine preview for spec-driven interaction (acts would otherwise change its state first).
  const verification: StateVerification[] = [];
  const checked = cellState ? [cellState] : selected.states;
  for (const state of params.get('verify') === 'off' ? [] : checked) {
    const own = (selected.expectations ?? []).filter(item => item.state === state);
    if (!own.length) { verification.push({ state, status: 'no-expectation', failures: [] }); continue; }
    for (const item of own) await gate.quietly(async () => item.act?.());
    let failures = verifyExpectations(document, own);
    // A drawing whose part files load late (the career opponent) is not there yet on a busy machine.
    for (const end = performance.now() + 2000; failures.length && performance.now() < end; failures = verifyExpectations(document, own)) await afterFrame();
    verification.push({ state, status: failures.length ? 'fail' : 'pass', failures });
  }
  // A state cell keeps only the elements its expectations read, so exactly that state shows.
  if (whiteSheet && cellState) isolateState(document, (selected.expectations ?? []).filter(item => item.state === cellState));
  await afterFrame();
  const height = contentHeight();
  send({ channel: 'wb-ui-library', generation, type: 'rendered', facts, accessibility, verification, height });
}
void mount().catch(failure);
