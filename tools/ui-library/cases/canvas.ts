import { artworkGroup } from './registry';
import { extraAtRest } from '../../../src/config/arena-extras';
import { ARENAS } from '../../../src/config/arenas';
import { ACTOR_STATES, ARENA_SCREEN_STATES, ARENA_SCREENS, decl, DECORATED_WEEKS, EXTRA_POSES, EXTRA_STATES, REACTION_STATES, SEA_DISTANCE_STATES, VISITORS, WEEK_SCREENS } from './canvas.decl';
export { order } from './canvas.decl';
import type { ColorName } from '../../../src/data/colors';
import type { FixtureContext, LibraryCase, StateExpectation } from '../types';
import type { Daytime } from '../../../src/data/daytime';
import { HOLIDAY_IDS, type HolidayId } from '../../../src/config/sky';
import type { FaceKind } from '../../../src/game/faces';
import type { Decor, Scene } from '../../../src/render/draw';
import type { Gimmick } from '../../../src/fx/gimmicks';
import type { View } from '../../../src/render/view';
import type { BallState } from '../../../src/sim/types';
import { W, H } from '../../../src/config/constants';
import { createFxState } from '../../../src/fx/state';
import { PATTERN_IDS } from '../obligations';
import { showToolbar } from '../case-setup';
import { t } from '../../../src/i18n';

/** White specimen sheet over the page: canvas atoms are isolated and labelled, never placed inside a game scene. */
function sheet(title: string): HTMLElement {
  document.getElementById('menu')?.classList.add('hidden');
  const root = document.createElement('div');
  root.id = 'canvas-specimens';
  Object.assign(root.style, { position: 'fixed', inset: '0', zIndex: '50', overflow: 'auto', background: '#fff', color: '#1d2340', padding: '16px', font: '600 14px Fredoka, system-ui, sans-serif' });
  root.innerHTML = `<h2 style="margin:0 0 12px">${title}</h2><div class="grid" style="display:flex;flex-wrap:wrap;gap:16px"></div>`;
  document.body.append(root);
  return root.querySelector('.grid')!;
}
/** One labelled canvas whose CSS size equals its pixel size (DPR 1), so the render does not depend on the display. */
function figure(grid: HTMLElement, attr: string, id: string, width: number, height: number): { canvas: HTMLCanvasElement; paint: CanvasRenderingContext2D } {
  const box = document.createElement('figure'); box.style.margin = '0';
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  canvas.style.cssText = `position:static;inset:auto;width:${width}px;height:${height}px;display:block;border:1px solid #1d2340`;
  canvas.dataset[attr] = id; canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', `${attr}: ${id}`);
  const caption = document.createElement('figcaption'); caption.textContent = id;
  box.append(canvas, caption); grid.append(box);
  const paint = canvas.getContext('2d');
  if (!paint) throw new Error('2D canvas is unavailable');
  return { canvas, paint };
}
const drawn = (canvas: HTMLCanvasElement): void => { canvas.dataset.drawn = 'true'; };
/** A View covering the whole court at one fixed scale. */
const fullView = (scale: number): View => ({ s: scale, ox: 0, oy: 0, x0: 0, y0: 0, x1: W, y1: H, dpr: 1 });
const BACKDROP_FX = { gimmicks: false, clouds: false, sun: true, sea: true, shadows: true, particles: false, fps: false, screenShake: true } as const;
/** Empty production fx state of a frozen scene, without clouds or glitter. */
const sceneDecor = (sandTex: HTMLCanvasElement): Decor => ({ ...createFxState(), clouds: [], glitter: [], sandTex });
/** The resting ball a menu-phase figure gets; it looks at `look`, so the ball only fills the field. */
const RESTING_BALL: BallState = { x: 0, y: 0, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false };

/**
 * A settled production match on #c: drawFrame() with drawHUD() (score 8:6, best of 3, sets 1:1), the in-match toolbar and the
 * accessible score mirror. Shared by canvas-hud and the overlays that keep clear of the score (online-quick-bar, #1719).
 */
export async function mountMatchBackdrop(fixture: FixtureContext, ports?: import('../../../src/ui/context').UiContext): Promise<{ toolbar: ReturnType<typeof import('../../../src/ui/components/app-controls').mountAppControls>; sets: number; scene: Scene; line(bottom: number): void }> {
  const [{ drawFrame }, { createSandTexture }, { createHud }, { newMatchState }, { seededRng },
    { resize, view }, { resolveSkin, DEFAULT_SKIN_REF }, { BALL_STYLES }, { mountMatchStatus },
    { settingsFixture }] = await Promise.all([
    import('../../../src/render/draw'), import('../../../src/render/background'), import('../../../src/game/hud-state'),
    import('../../../src/sim/match'), import('../../../src/sim/rng'), import('../../../src/render/view'),
    import('../../../src/render/skins/registry'), import('../../../src/render/ball-styles'),
    import('../../../src/ui/components/match-status'), import('../fixtures'),
  ]);
  const ctx = ports ?? settingsFixture(fixture, 'default').ctx;
  // Same compact menu control as a running match.
  document.getElementById('menubtn')!.classList.add('in-match');
  const toolbar = showToolbar(ctx);
  document.getElementById('menu')!.classList.add('hidden');
  const target = document.getElementById('c');
  if (!(target instanceof HTMLCanvasElement)) throw new Error('Production scaffold is missing canvas #c');
  target.setAttribute('aria-label', 'Wobble Beach · fixture HUD');
  const paint = target.getContext('2d');
  if (!paint) throw new Error('2D canvas is unavailable');
  const match = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#82bfff']], ['Ada', 'Bo']);
  match.phase = 'play'; match.frame = 240; match.score = [8, 6]; match.sets = [1, 1]; match.setScores = [[15, 9], [11, 15]];
  const skin = resolveSkin(DEFAULT_SKIN_REF);
  const { drawHudLayer } = await import('../../../src/render/hud');   // the HUD comes with the game-view chunk in the app (#2088)
  const scene: import('../../../src/render/draw').Scene = {
    match, view, drawHud: drawHudLayer, hud: createHud(), names: ['Ada', 'Bo'], levels: [4, 7], countries: ['DE', 'GB'],
    showLevel: true, streak: undefined, rng: seededRng(490), trailIntensity: 0,
    rules: { mode: '2p', ballR: 28, sets: 3, twoHumans: true, levelName: '', level: 1, maxTouches: 3 },
    fx: { gimmicks: false, clouds: false, sun: true, sea: true, shadows: true, particles: false, fps: false, screenShake: true },
    decor: sceneDecor(createSandTexture(seededRng(490))),
    ballStyle: BALL_STYLES['ball:logo'], look: { x: 400, y: 250 }, faces: ['neutral', 'neutral'], skins: [skin, skin], daytime: 'noon',
  };
  mountMatchStatus(target, () => ({ identity: 1, active: true, maxSets: 3, score: match.score, sets: match.sets, setScores: match.setScores, names: scene.names, server: match.server, over: false, matchPoint: [] }));
  const render = () => { resize(target); scene.hudObstruction = toolbar.bounds(); drawFrame(paint, scene); };
  render();
  window.addEventListener('resize', render);
  // A native ResizeObserver delivers separately from fake clocks and may adjust toolbar bounds.
  const observer = new ResizeObserver(render); observer.observe(document.body);
  requestAnimationFrame(render);
  /** The lower edge of the performance overlay moves the score, as in the app (#3068). */
  const line = (bottom: number): void => { scene.hudLine = bottom; render(); };
  return { toolbar, sets: scene.rules.sets, scene, line };
}

const hudBase: LibraryCase[] = [{
  ...decl('canvas-hud'), title: 'Canvas · settled HUD / set diamonds / accessible mirror', group: 'Canvas',
  description: 'A settled production drawFrame() scene with drawHUD(), its drawSetDiamonds() row and mountMatchStatus() accessibility mirror. Score shake and announcement timers are absent. No simulation or network session runs.',
  sources: [
    { file: 'src/render/draw.ts', symbol: 'drawFrame' },
    { file: 'src/render/hud.ts', symbol: 'drawHUD' },
    { file: 'src/render/set-diamonds.ts', symbol: 'drawSetDiamonds' },
    { file: 'src/ui/components/match-status.ts', symbol: 'mountMatchStatus', selector: '[aria-live=polite]' },
  ],
  owners: ['gameplay'],
  capabilities: 'Frozen scene, seeded visual RNG, actual browser canvas and resize. No live match, sensors, or transport.',
  async mount(fixture) { await mountMatchBackdrop(fixture); },
}];

/** Match point (#2527): the production MATCHPOINT zoom over the settled match, at a desktop and a phone size. */
const MATCH_POINT_SIZES = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } } as const;
const canvasHudMatchPoint: LibraryCase = {
  ...decl('canvas-hud-match-point'), title: 'Canvas · match point announcement', group: 'Canvas',
  description: 'The MATCHPOINT zoom (#2527) from matchPointZoom(), shown by showZoom() over the settled match of canvas-hud at 14:10 in the deciding set. One frame per target size: desktop 1280×800 and phone 390×844. The zoom is frozen at its hold tick (ZOOM_HOLD_T), the settled size after entry and wobble; no timer advances.',
  sources: [
    { file: 'src/game/effects-bridge.ts', symbol: 'matchPointZoom' }, { file: 'src/game/hud-state.ts', symbol: 'showZoom' },
    { file: 'src/render/hud.ts', symbol: 'drawHUD', selector: 'zoomFx' }, { file: 'src/render/draw.ts', symbol: 'drawFrame' },
  ],
  owners: ['gameplay'],
  obligations: ['When the zoom shows (after the reason inside the point pause, or in place of the pre-serve text) and that it is gone before the ball is live is covered by unit tests.', 'The entry slap, wobble and fade over time are not shown; the state is the settled hold frame.'],
  capabilities: 'Real renderer, real resize and view on #c; no simulation runs and no timers advance.',
  viewports: MATCH_POINT_SIZES,
  expectations: Object.keys(MATCH_POINT_SIZES).map((state): StateExpectation => ({ state, selector: 'canvas#c[data-drawn="true"]', attribute: ['data-zoom', () => t('hud.matchPoint')] })),
  async mount(fixture) {
    const [{ scene }, { matchPointZoom }, { showZoom, ZOOM_HOLD_T }, { drawFrame }, { resize }] = await Promise.all([
      mountMatchBackdrop(fixture), import('../../../src/game/effects-bridge'), import('../../../src/game/hud-state'),
      import('../../../src/render/draw'), import('../../../src/render/view'),
    ]);
    scene.match.score = [14, 10];
    const zoom = matchPointZoom();
    showZoom(scene.hud, zoom.text, zoom.color);
    // t = 0 is the oversized, half-transparent entry; the hold tick is the settled look the player reads.
    scene.hud.zoomFx!.t = ZOOM_HOLD_T;
    const target = document.getElementById('c') as HTMLCanvasElement;
    // The backdrop's own render runs again on resize; this one makes the zoom visible in the settled frame.
    resize(target); drawFrame(target.getContext('2d')!, scene);
    target.dataset.zoom = zoom.text; drawn(target);
  },
};

/** 3, 2, 1 after a pause (#2966): each state stops the production countdown at one tick. */
const RESUME_STATES = {
  desktop: { size: { width: 1280, height: 800 }, ticks: 30, number: '3', still: false }, phone: { size: { width: 390, height: 844 }, ticks: 70, number: '2', still: false },
  'phone-landscape': { size: { width: 568, height: 320 }, ticks: 110, number: '1', still: false }, 'reduced-motion': { size: { width: 390, height: 844 }, ticks: 1, number: '3', still: true },
} as const;
const canvasHudResume: LibraryCase = {
  ...decl('canvas-hud-resume'), title: 'Canvas · countdown after a pause', group: 'Canvas',
  description: 'The numbers 3, 2, 1 before a paused match goes on (#2966), run by beginResume() and holdsLocal() over the still match of canvas-hud. Desktop 1280×800 at 3, phone 390×844 at 2, phone landscape 568×320 at 1. Reduced motion shows the first tick of 3, already at its full size.',
  sources: [
    { file: 'src/game/resume-countdown.ts', symbol: 'beginResume / holdsLocal' }, { file: 'src/render/hud.ts', symbol: 'drawHUD', selector: 'zoomFx' }, { file: 'src/render/draw.ts', symbol: 'drawFrame' },
  ],
  owners: ['gameplay'],
  obligations: ['The length, the sound, the pause during the countdown and the online side are covered by unit tests.', 'The zoom over time is not shown; each state is one tick.'],
  capabilities: 'Real countdown, renderer, resize and view on #c; no simulation runs and no timers advance.',
  viewports: Object.fromEntries(Object.entries(RESUME_STATES).map(([state, s]) => [state, s.size])),
  expectations: Object.entries(RESUME_STATES).map(([state, s]): StateExpectation => ({ state, selector: 'canvas#c[data-drawn="true"]', attribute: ['data-zoom', () => s.number] })),
  async mount(fixture) {
    const state = RESUME_STATES[(new URLSearchParams(location.search).get('state') ?? 'desktop') as keyof typeof RESUME_STATES];
    const [{ scene }, { beginResume, holdsLocal }, { createAppState }, { seededRng }, { drawFrame }, { resize }] = await Promise.all([
      mountMatchBackdrop(fixture), import('../../../src/game/resume-countdown'), import('../../../src/game/state'), import('../../../src/sim/rng'),
      import('../../../src/render/draw'), import('../../../src/render/view'),
    ]);
    const app = createAppState({ createFxState, rng: seededRng(490) });
    app.session.match.phase = 'play';
    beginResume(app);
    for (let i = 0; i < state.ticks; i++) holdsLocal(app, { countdownSound() {} }, state.still);
    scene.hud = app.session.hud;
    const target = document.getElementById('c') as HTMLCanvasElement;
    resize(target); drawFrame(target.getContext('2d')!, scene);
    target.dataset.zoom = app.session.hud.zoomFx!.text; drawn(target);
  },
};

// ---------------------------------------------------------------- Live HUD states
const hudMember = (state: string): StateExpectation => ({ state, selector: `canvas[data-hud="${state}"][data-drawn="true"]` });
const HUD_STATES = ['zoom-announcement', 'set-announcement', 'message', 'reason', 'streak-line', 'score-pulse', 'ball-above', 'ball-above-rotated', 'ball-above-score', 'ball-safe-area', 'ball-in-view', 'ball-left-edge', 'ball-right-edge', 'time-left', 'time-next-point', 'catch-up', 'speed-up', 'dark-player'] as const;
const canvasHudLive: LibraryCase = {
  ...decl('canvas-hud-live'), title: 'Canvas · HUD announcements, messages, ball indicator', group: 'Canvas',
  description: 'The HUD states that exist only on the canvas, one frozen real drawFrame()/drawHUD() per state on a white sheet: the zoom announcement, the set announcement, the centre message, the point reason, the bot streak line, the score pulse, the time left of a time limit (with the catch-up handicap under the leader, and the next-point line at a level score; the speed-up of a long rally) the dark player colours Schwarz and Navy in their readable text tint (names, score pulse, catch-up line and callout, #1838) and the off-screen ball preview inside a full white circle joined to a 35% caret whose tip touches the view edge, readable phone minimums, height below and a safe-area example. The indicator overlays the score at the top edge.',
  sources: [
    { file: 'src/render/hud.ts', symbol: 'drawHUD', selector: 'zoomFx / message / reason / streak' }, { file: 'src/game/hud-state.ts', symbol: 'showZoom / showReason / showScoreFx' },
    { file: 'src/render/draw.ts', symbol: 'drawFrame' },
  ],
  owners: ['gameplay'],
  obligations: ['The animation over time (tick, entrance easing, shake) is not frozen here; each state is one settled frame.', 'The HUD obstruction by the toolbar is shown by canvas-hud.'],
  capabilities: 'Real renderer with seeded decor; no simulation runs and no timers advance.',
  expectations: HUD_STATES.map(hudMember),
  async mount() {
    const [{ drawFrame }, { createSandTexture }, hudState, { newMatchState }, { seededRng }, { resolveSkin, DEFAULT_SKIN_REF }, { BALL_STYLES }] = await Promise.all([
      import('../../../src/render/draw'), import('../../../src/render/background'), import('../../../src/game/hud-state'), import('../../../src/sim/match'),
      import('../../../src/sim/rng'), import('../../../src/render/skins/registry'), import('../../../src/render/ball-styles'),
    ]);
    const { drawHudLayer } = await import('../../../src/render/hud');   // the HUD comes with the game-view chunk in the app (#2088)
    const grid = sheet('HUD states'), skin = resolveSkin(DEFAULT_SKIN_REF);
    const build = (state: (typeof HUD_STATES)[number]): Scene => {
      // Dark player colours (#1838): Schwarz and Navy text takes the readable tint; the set diamonds keep the raw colour.
      const match = newMatchState(state === 'dark-player' ? [['#2a2d3a', '#5c6070'], ['#1d3f8f', '#6f8fd8']] : [['#ff7a1a', '#ffb066'], ['#2f8cff', '#82bfff']], ['Ada', 'Bo']);
      match.phase = 'play'; match.frame = 240; match.score = [8, 6]; match.sets = [1, 0]; match.setScores = [[15, 9]];
      // Time limit and catch-up (#1695, #1696): 1:12 left with a leader; time over at a level score.
      if (state === 'time-left') match.clock = 48 * 60;
      if (state === 'time-next-point') { match.clock = 120 * 60; match.score = [7, 7]; }
      // Speed-up rally (#1697): the ball flies 40 % faster after nine touches.
      if (state === 'speed-up') match.stats.rally = 9;
      if (state === 'streak-line') match.phase = 'over';   // the end-of-match stats block carries the streak line
      if (state.startsWith('ball-')) {
        match.ball.x = state === 'ball-left-edge' ? 0 : state === 'ball-right-edge' ? W : state === 'ball-above-score' ? 360 : 200;
        match.ball.y = state === 'ball-in-view' ? 100 : -100;
        match.ball.ang = state === 'ball-above-rotated' ? 2.4 : 1.2;
      }
      const hud = hudState.createHud();
      if (state === 'zoom-announcement') hudState.showZoom(hud, 'MATCH POINT', '#ffd21f');
      if (state === 'set-announcement') hud.zoomFx = { text: '', color: '#2f8cff', t: 40, name: 'Bo', setAnnouncement: { name: 'Bo', setNumber: 2 } };
      if (state === 'message') { hud.message = 'Serve!'; hud.msgTimer = 60; }
      if (state === 'reason') hudState.showReason(hud, 'Ball im Aus');
      if (state === 'score-pulse') hudState.showScoreFx(hud, 0);
      if (state === 'dark-player') { hudState.showScoreFx(hud, 0); hudState.showZoom(hud, 'NICE!', '#2a2d3a'); }
      return {
        match, view: fullView(0.5), drawHud: drawHudLayer, hud, names: ['Ada', 'Bot'], levels: [4, null], countries: ['DE', null], showLevel: true,
        streak: state === 'streak-line' ? { cur: 3, best: 7 } : { cur: 0, best: 0 }, rng: seededRng(490), trailIntensity: 0,
        rules: { mode: 'bot', ballR: 28, sets: 3, twoHumans: false, levelName: 'Mittel', level: 1, maxTouches: 3,
          ...(state === 'time-left' || state === 'time-next-point' ? { timeLimit: 120 * 60 } : {}), ...(state === 'time-left' || state === 'catch-up' || state === 'dark-player' ? { catchUp: true } : {}), ...(state === 'speed-up' ? { speedUp: true } : {}) }, fx: { ...BACKDROP_FX },
        decor: sceneDecor(createSandTexture(seededRng(490))),
        hudSafeTop: state === 'ball-safe-area' ? 30 : 0,
        ballStyle: BALL_STYLES[state.startsWith('ball-') ? 'ball:present' : 'ball:logo'], look: { x: 400, y: 250 }, faces: ['neutral', 'neutral'], skins: [skin, skin], daytime: 'noon',
      };
    };
    for (const state of HUD_STATES) {
      const { canvas, paint } = figure(grid, 'hud', state, 400, 300);
      const view = fullView(0.5), scene = build(state); scene.view = view;
      drawFrame(paint, scene); drawn(canvas);
    }
  },
};

// ---------------------------------------------------------------- Daytime, season and face atoms
const DAYTIME_IDS: readonly Daytime[] = ['dawn', 'noon', 'afternoon', 'dusk', 'night', 'deepnight'];
const canvasArenas: LibraryCase = {
  ...decl('canvas-arenas'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Arenas and lighting', group: artworkGroup,
  description: 'Each arena at all six times of day. The stills include the local visitor and the court boundaries.',
  sources: [{ file: 'src/render/arenas/index.ts', symbol: 'drawArena' }],
  owners: ['backdrop'], obligations: [], capabilities: 'Production layers frozen at the start of a set.',
  expectations: decl('canvas-arenas').states.map(state=>({state,selector:`canvas[data-arena="${state}"][data-drawn="true"]`})),
  async mount(){
    const [{drawArena,forgetArena},{seededRng}]=await Promise.all([import('../../../src/render/arenas'),import('../../../src/sim/rng')]);
    const grid=sheet('Arenas'),owner=createFxState();
    for(const id of ARENAS)for(const daytime of DAYTIME_IDS){
      const {canvas,paint}=figure(grid,'arena',`${id}-${daytime}`,320,192);
      paint.setTransform(.32,0,0,.32,32,0);
      drawArena(paint,{id,owner,identity:0,reduced:false},{view:{...fullView(.32),ox:32,x0:-100,x1:900},fx:{...BACKDROP_FX,gimmicks:true,clouds:true},frame:0,sunFlash:0,flagFlapT:[0,0],clouds:[],glitter:[],gimmicks:[],actors:[],sandTex:canvas,rng:seededRng(490),daytime});
      drawn(canvas);
    }
    forgetArena(owner);
  },
};

const canvasArenaWeeks: LibraryCase = {
  ...decl('canvas-arena-weeks'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Arenas in a theme week', group: artworkGroup,
  description: 'Each theme week decorates one arena at its outer edges (#2950). The decoration is part of the cached picture and does not move. Purist and the switch for extras turn it off.',
  sources: [{ file: 'src/render/arenas/week-decor.ts', symbol: 'WEEK_DECOR' }],
  owners: ['backdrop'], obligations: [], capabilities: 'Production arena with the week pinned.',
  expectations: decl('canvas-arena-weeks').states.map(state=>({state,selector:`canvas[data-week="${state}"][data-drawn="true"]`})),
  async mount(){
    const [{drawArena,forgetArena},{seededRng},{WEEK_DECOR}]=await Promise.all([import('../../../src/render/arenas'),import('../../../src/sim/rng'),import('../../../src/render/arenas/week-decor')]);
    const grid=sheet('Theme weeks'),owner=createFxState();
    for(const week of DECORATED_WEEKS)for(const daytime of ['noon','dusk','night'] as const){
      const {canvas,paint}=figure(grid,'week',`${week}-${daytime}`,640,384);
      paint.setTransform(.64,0,0,.64,64,0);
      drawArena(paint,{id:WEEK_DECOR[week]!.arena,owner,identity:0,reduced:true,week},{view:{...fullView(.64),ox:64,x0:-100,x1:900},fx:{...BACKDROP_FX,gimmicks:true,clouds:true},frame:0,sunFlash:0,flagFlapT:[0,0],clouds:[],glitter:[],gimmicks:[],actors:[],sandTex:canvas,rng:seededRng(490),daytime});
      drawn(canvas);
    }
    for(const [w,h] of WEEK_SCREENS){
      const px=Math.min(1,640/w),s=Math.min(w/800,h/600)*px,ox=(w*px-800*s)/2,oy=(h*px-600*s)/2;
      const {canvas,paint}=figure(grid,'week',`weekSpace-${w}x${h}`,Math.round(w*px),Math.round(h*px));
      paint.setTransform(s,0,0,s,ox,oy);
      drawArena(paint,{id:'moon',owner,identity:0,reduced:true,week:'weekSpace'},{view:{s,ox,oy,dpr:1,x0:-ox/s,x1:800+ox/s,y0:-oy/s,y1:600+oy/s},fx:{...BACKDROP_FX,gimmicks:true,clouds:true},frame:0,sunFlash:0,flagFlapT:[0,0],clouds:[],glitter:[],gimmicks:[],actors:[],extra:extraAtRest('flower'),sandTex:canvas,rng:seededRng(490),daytime:'noon'});
      drawn(canvas);
    }
    forgetArena(owner);
  },
};

const canvasArenaEdges: LibraryCase = {
  ...decl('canvas-arena-edges'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Arena top and bottom edges', group: artworkGroup,
  description: 'Each arena on a tall screen, on the dark page behind the canvas. The sky goes up to the top edge of the screen. The ground below fades into the page, with no straight line where the art ends.',
  sources: [{ file: 'src/render/arenas/index.ts', symbol: 'drawArena' }],
  owners: ['backdrop'], obligations: [], capabilities: 'Production arena layers on a portrait view, drawn over the page colour.',
  expectations: [...ARENAS,'beach-wide'].map(state=>({state,selector:`canvas[data-arena-edge="${state}"][data-drawn="true"]`})),
  async mount(){
    const [{drawArena,forgetArena},{seededRng}]=await Promise.all([import('../../../src/render/arenas'),import('../../../src/sim/rng')]);
    const grid=sheet('Arena edges'),owner=createFxState();
    for(const id of ARENAS){
      const {canvas,paint}=figure(grid,'arenaEdge',id,180,400);
      canvas.style.background='#0b1a2a';
      const s=.3,vh=400/s,y0=(600-vh)/2;
      paint.setTransform(s,0,0,s,0,-y0*s);
      drawArena(paint,{id,owner,identity:0,reduced:false},{view:{s,ox:0,oy:-y0*s,x0:0,x1:180/s,y0,y1:y0+vh,dpr:1},fx:{...BACKDROP_FX,gimmicks:true,clouds:true},frame:0,sunFlash:0,flagFlapT:[0,0],clouds:[],glitter:[],gimmicks:[],actors:[],sandTex:canvas,rng:seededRng(490),daytime:'noon'});
      drawn(canvas);
    }
    // Art on a canvas over 1250 px wide is built at 1500 and painted through a scale: its edges must fade the same way.
    const {canvas,paint}=figure(grid,'arenaEdge','beach-wide',1300,780);
    canvas.style.background='#0b1a2a';canvas.style.width='650px';canvas.style.height='390px';
    const s=.65,vh=780/s,y0=(600-vh)/2;
    paint.setTransform(s,0,0,s,325,-y0*s);
    drawArena(paint,{id:'beach',owner,identity:1,reduced:false},{view:{s,ox:325,oy:-y0*s,x0:-500,x1:1500,y0,y1:y0+vh,dpr:1},fx:{...BACKDROP_FX,gimmicks:true,clouds:true},frame:0,sunFlash:0,flagFlapT:[0,0],clouds:[],glitter:[],gimmicks:[],actors:[],sandTex:canvas,rng:seededRng(490),daytime:'noon'});
    drawn(canvas);
    forgetArena(owner);
  },
};

const canvasArenaScreens: LibraryCase = {
  ...decl('canvas-arena-screens'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Arenas on a wide, an upright and a tall screen', group: artworkGroup,
  description: 'Each arena as a phone in landscape, an upright tablet and a tall upright phone show it, at a third of the size. Trees, roofs and mountains end inside the picture and the sky reaches the top edge.',
  sources: [{ file: 'src/render/arenas/index.ts', symbol: 'drawArena' }, { file: 'src/render/arenas/height.ts', symbol: 'artTop' }],
  owners: ['backdrop'], obligations: [], capabilities: 'Production arena layers in the letterbox fit of each screen.',
  expectations: ARENA_SCREEN_STATES.map(state=>({state,selector:`canvas[data-arena-screen="${state}"][data-drawn="true"]`})),
  async mount(){
    const [{drawArena,forgetArena},{seededRng}]=await Promise.all([import('../../../src/render/arenas'),import('../../../src/sim/rng')]);
    const grid=sheet('Arena screens'),owner=createFxState();
    for(const id of ARENAS)for(const [screen,[w,h]] of Object.entries(ARENA_SCREENS)){
      const vw=Math.round(w/3),vh=Math.round(h/3),s=Math.min(vw/W,vh/H),ox=(vw-W*s)/2,oy=(vh-H*s)/2;
      const {canvas,paint}=figure(grid,'arenaScreen',`${id}-${screen}`,vw,vh);
      canvas.style.background='#0b1a2a';
      paint.setTransform(s,0,0,s,ox,oy);
      drawArena(paint,{id,owner,identity:0,reduced:false},{view:{s,ox,oy,dpr:1,x0:-ox/s,x1:(vw-ox)/s,y0:-oy/s,y1:(vh-oy)/s},fx:{...BACKDROP_FX,gimmicks:true,clouds:true},frame:0,sunFlash:0,flagFlapT:[0,0],clouds:[],glitter:[],gimmicks:[],actors:[],sandTex:canvas,rng:seededRng(490),daytime:'noon'});
      drawn(canvas);
    }
    forgetArena(owner);
  },
};

const canvasArenaActors: LibraryCase = {
  ...decl('canvas-arena-actors'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Arena actors', group: artworkGroup,
  description: 'The train, rover, stadium wave, toucan, monkey, cable car, skier, hay bale chase and paper lanterns, each shown midway through its turn. In the game an actor takes a turn when the scenery plan gives it one and is absent in between.',
  sources: [{ file: 'src/render/arenas/index.ts', symbol: 'drawArena' }, { file: 'src/fx/arena-actors.ts', symbol: 'actorTurn' }],
  owners: ['backdrop'], obligations: [], capabilities: 'Production arena layers with the actor placed at the middle of its turn.',
  expectations: ACTOR_STATES.map(state=>({state,selector:`canvas[data-arena-actor="${state}"][data-drawn="true"]`})),
  async mount(){
    const [{drawArena,forgetArena},{seededRng},{ARENA_ACTORS,ACTOR_TICKS_PER_SECOND}]=await Promise.all([import('../../../src/render/arenas'),import('../../../src/sim/rng'),import('../../../src/config/arena-actors')]);
    const grid=sheet('Arena actors'),owner=createFxState();
    for(const id of ARENAS)for(const actor of ARENA_ACTORS[id]??[]){
      const {canvas,paint}=figure(grid,'arenaActor',`${id}-${actor.id}`,320,192);
      paint.setTransform(.32,0,0,.32,32,0);
      const t=Math.round(actor.seconds*ACTOR_TICKS_PER_SECOND*(actor.id==='lanterns'?.3:actor.id==='monkey'?.5:.5));
      drawArena(paint,{id,owner,identity:0,reduced:false},{view:{...fullView(.32),ox:32,x0:-100,x1:900},fx:{...BACKDROP_FX,gimmicks:true,clouds:true},frame:0,sunFlash:0,flagFlapT:[0,0],clouds:[],glitter:[],gimmicks:[],actors:[{id:actor.id,t}],sandTex:canvas,rng:seededRng(490),daytime:'noon'});
      drawn(canvas);
    }
    forgetArena(owner);
  },
};

const canvasArenaExtras: LibraryCase = {
  ...decl('canvas-arena-extras'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Arena extras', group: artworkGroup,
  description: 'The small figure of an arena in each of its poses, by day and by night. The city cat sleeps on the roof, wakes up by itself every two to three minutes and watches the ball. The moon flower grows with the points and opens at the end of the match. The prairie dogs come out by themselves and duck after a smash, the cuckoo calls the number of the set in the set break, and the chameleon takes the colour of the last scorer. All answer a tap.',
  sources: [{ file: 'src/render/arenas/extras.ts', symbol: 'extraPainter' }, { file: 'src/fx/arena-extras.ts', symbol: 'updateExtra' }],
  owners: ['backdrop'], obligations: [], capabilities: 'Production arena layers with the figure held in one pose.',
  expectations: EXTRA_STATES.map(state=>({state,selector:`canvas[data-arena-extra="${state}"][data-drawn="true"]`})),
  async mount(){
    const [{drawArena,forgetArena},{seededRng}]=await Promise.all([import('../../../src/render/arenas'),import('../../../src/sim/rng')]);
    const grid=sheet('Arena extras'),owner=createFxState();
    // The arenas change least often: each one is built once by day and once by night.
    for(const arena of ['city','moon','canyon','snow','jungle','lake','cove','stadium'] as const)for(const light of ['day','night'] as const)for(const {id,pose,at,state} of EXTRA_POSES.filter(p=>p.arena===arena)){
      const {canvas,paint}=figure(grid,'arenaExtra',`${id}-${pose}-${light}`,200,160),x0=-249,x1=1049,ox=100-(x0+at[0]*(x1-x0)/1000),oy=80-at[1];
      paint.setTransform(1,0,0,1,ox,oy);
      drawArena(paint,{id:arena,owner,identity:0,reduced:false},{view:{s:1,ox,oy,dpr:1,x0,x1,y0:0,y1:600},fx:{...BACKDROP_FX,gimmicks:true,clouds:true},frame:60,sunFlash:0,flagFlapT:[0,0],clouds:[],glitter:[],gimmicks:[],actors:[],extra:{...extraAtRest(id),...state},sandTex:canvas,rng:seededRng(490),daytime:light==='day'?'noon':'night'});
      drawn(canvas);
    }
    forgetArena(owner);
  },
};

const canvasVisitors: LibraryCase = {
  ...decl('canvas-visitors'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Arena visitors', group: artworkGroup,
  description: 'Every ambient, seasonal and nighttime visitor at its in-game pose.',
  sources: [{ file: 'src/render/arenas/visitors.ts', symbol: 'visitorPainter' }],
  owners: ['backdrop'], obligations: [], capabilities: 'Seeded production spawns, centred on each specimen.',
  expectations: VISITORS.map(state=>({state,selector:`canvas[data-visitor="${state}"][data-drawn="true"]`})),
  async mount(){
    const [{visitorPainter},{seededRng},{spawnGimmick}]=await Promise.all([import('../../../src/render/arenas/visitors'),import('../../../src/sim/rng'),import('../../../src/fx/gimmicks')]);
    const grid=sheet('Arena visitors');
    for(const id of VISITORS){
      const {canvas,paint}=figure(grid,'visitor',id,264,140),state=createFxState(),rng=seededRng(35);
      spawnGimmick(state,rng,{fx:{...BACKDROP_FX,gimmicks:true},view:fullView(1)},id);
      const g=state.gimmicks[0];
      g.x=132;g.y=90;g.t=id==='fish'?30:95;g.dir=1;
      paint.fillStyle='#98ccdf';paint.fillRect(0,0,264,140);
      visitorPainter(paint)(g,true);
      drawn(canvas);
    }
  },
};

const canvasSeaDistances: LibraryCase = {
  ...decl('canvas-sea-distances'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Sea gimmicks by distance', group: artworkGroup,
  description: 'Each gimmick of the water at its three distances, in every arena that shows it. A near one is larger, lower on the water and in front.',
  sources: [{ file: 'src/fx/sea-depth.ts', symbol: 'setDepth / seaSize' }, { file: 'src/render/arenas/index.ts', symbol: 'drawArena' }],
  owners: ['backdrop'], obligations: [], capabilities: 'Production spawns and arena layers with a fixed place across the view; no simulation.',
  expectations: SEA_DISTANCE_STATES.map(state=>({state,selector:`canvas[data-sea-distance="${state}"][data-drawn="true"]`})),
  async mount(){
    const [{drawArena,forgetArena},{seededRng},{GIMMICKS},{setDepth}]=await Promise.all([import('../../../src/render/arenas'),import('../../../src/sim/rng'),import('../../../src/fx/gimmicks/table'),import('../../../src/fx/sea-depth')]);
    const grid=sheet('Sea gimmicks · far, between and near'),owner=createFxState();
    const fx={...BACKDROP_FX,gimmicks:true,clouds:true},scale=.64,view={...fullView(scale),ox:100*scale,x0:-100,x1:900};
    for(const id of ARENAS)for(const type of VISITORS){
      const state=`${id}-${type}`;
      if(!SEA_DISTANCE_STATES.includes(state))continue;
      const {canvas,paint}=figure(grid,'seaDistance',state,640,180);
      paint.setTransform(scale,0,0,scale,view.ox,-250*scale);
      const gimmicks=([0,.5,1] as const).map((depth,i)=>{
        const spawn=GIMMICKS[type].spawn as (base:object,rng:ReturnType<typeof seededRng>,env:object)=>Gimmick;
        const g=spawn({type,dir:1,t:0,x:0,done:false},seededRng(35),{fx,view,arena:id});
        g.x=[270,430,620][i]!;g.t=type==='fish'?30:type==='whale'?130:115;
        setDepth(g,depth,id,view);
        return g;
      });
      drawArena(paint,{id,owner,identity:0,reduced:false},{view,fx,frame:0,sunFlash:0,flagFlapT:[0,0],clouds:[],glitter:[],gimmicks,actors:[],sandTex:canvas,rng:seededRng(490),daytime:'noon'});
      drawn(canvas);
    }
    forgetArena(owner);
  },
};

const canvasDaytimes: LibraryCase = {
  ...decl('canvas-daytimes'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · every daytime backdrop', group: 'Canvas',
  description: 'The six time-of-day backdrops (sky, sun or moon, stars, shadow vector, sea) drawn by the real drawBackground() with the matching daytimeLook(), one per daytime on a white sheet.',
  sources: [{ file: 'src/config/sky.ts', symbol: 'Daytime / DAYTIMES' }, { file: 'src/render/daytime.ts', symbol: 'daytimeLook' }, { file: 'src/render/background.ts', symbol: 'drawBackground' }],
  owners: ['backdrop'], obligations: ['Which daytime a set gets is a weighted random pick (pickDaytime) and is covered by unit tests.'],
  capabilities: 'Real background renderer with seeded decor; no clouds, gimmicks or motion.',
  expectations: DAYTIME_IDS.map((id): StateExpectation => ({ state: id, selector: `canvas[data-daytime="${id}"][data-drawn="true"]` })),
  async mount() {
    const [{ drawBackground, createSandTexture }, { seededRng }] = await Promise.all([import('../../../src/render/background'), import('../../../src/sim/rng')]);
    const grid = sheet('Daytimes'), sandTex = createSandTexture(seededRng(490)), scale = 0.4;
    for (const daytime of DAYTIME_IDS) {
      const { canvas, paint } = figure(grid, 'daytime', daytime, W * scale, H * scale);
      paint.setTransform(scale, 0, 0, scale, 0, 0);
      drawBackground(paint, { view: fullView(scale), fx: { ...BACKDROP_FX }, frame: 240, sunFlash: 0, flagFlapT: [0, 0], clouds: [], glitter: [], gimmicks: [], actors: [], sandTex, rng: seededRng(490), daytime });
      drawn(canvas);
    }
  },
};

const CRAB_VARIANTS = ['red', 'blue', 'purple', 'olive', 'gold'] as const;
const canvasCrabs: LibraryCase = {
  ...decl('canvas-crabs'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · crab colour variants', group: 'Canvas',
  description: 'Every crab colour at rest and scared, plus the unchanged New Year party crab. Uses the production sand renderer.',
  sources: [{ file: 'src/render/gimmicks/crab.ts', symbol: 'drawCrab' }],
  owners: ['backdrop'],
  capabilities: 'Canonical crab renderer at beach scale and enlarged for the look check.',
  expectations: [...CRAB_VARIANTS, 'scared', 'party'].map(state => ({ state, selector: `canvas[data-crab="${state}"][data-drawn="true"]` })),
  async mount() {
    const { drawCrab } = await import('../../../src/render/gimmicks/crab');
    const grid = sheet('Crabs · beach scale and 3× detail');
    for (const state of [...CRAB_VARIANTS, 'scared', 'party'] as const) {
      const { canvas, paint } = figure(grid, 'crab', state, 240, 150);
      paint.fillStyle = '#f4d58a'; paint.fillRect(0, 0, 240, 150);
      for (const [x, scale] of [[35, 1], [150, 3]]) {
        paint.save(); paint.translate(x, 105); paint.scale(scale, scale);
        const base = { x: 0, y: 0, dir: 1, t: 40, done: false, v: 1.5, scare: state === 'scared' ? 60 : 0 };
        drawCrab(paint, state === 'party' ? { ...base, type: 'partyCrab' } : { ...base, type: 'crab', variant: state === 'scared' ? 'blue' : state });
        paint.restore();
      }
      drawn(canvas);
    }
  },
};

const canvasJellyfish: LibraryCase = {
  ...decl('canvas-jellyfish'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · jellyfish by day and night', group: 'Canvas',
  description: 'The production jellyfish renderer at beach scale and 3× detail, in both lighting states and two bob phases.',
  sources: [{ file: 'src/render/gimmicks/jellyfish.ts', symbol: 'drawJellyfish' }],
  owners: ['backdrop'],
  capabilities: 'Canonical sea renderer with fixed spawn state and age; no simulation.',
  expectations: ['day', 'night'].map(state => ({ state, selector: `canvas[data-jellyfish="${state}"][data-drawn="true"]` })),
  async mount() {
    const { drawSeaGimmicks } = await import('../../../src/render/gimmicks');
    const grid = sheet('Jellyfish · beach scale and 3× detail');
    for (const night of [false, true]) {
      const { canvas, paint } = figure(grid, 'jellyfish', night ? 'night' : 'day', 240, 150);
      paint.fillStyle = night ? '#153355' : '#4e9bc1'; paint.fillRect(0, 0, 240, 150);
      for (const [x, scale, t] of [[35, 1, 120], [150, 3, 150]]) {
        paint.save(); paint.translate(x, 70); paint.scale(scale, scale);
        drawSeaGimmicks(paint, [{ type: 'jellyfish', x: 0, y: 0, dir: 1, t, v: .12, night, done: false }], false);
        paint.restore();
      }
      drawn(canvas);
    }
  },
};

const canvasOctopus: LibraryCase = {
  ...decl('canvas-octopus'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · waving octopus arm', group: 'Canvas',
  description: 'The production octopus arm rising, waving, sinking naturally and retreating after a tap. Beach scale and 3× detail.',
  sources: [{ file: 'src/render/gimmicks/octopus.ts', symbol: 'drawOctopus' }],
  owners: ['backdrop'],
  capabilities: 'Canonical sea renderer with fixed age and tap state; no simulation.',
  expectations: ['rising', 'waving', 'sinking', 'tapped'].map(state => ({ state, selector: `canvas[data-octopus="${state}"][data-drawn="true"]` })),
  async mount() {
    const { drawSeaGimmicks } = await import('../../../src/render/gimmicks');
    const grid = sheet('Octopus arm · beach scale and 3× detail');
    for (const [state, t] of [['rising', 30], ['waving', 120], ['sinking', 270], ['tapped', 120]] as const) {
      const { canvas, paint } = figure(grid, 'octopus', state, 240, 190);
      paint.fillStyle = '#cfeeff'; paint.fillRect(0, 0, 240, 190);
      paint.fillStyle = '#4e9bc1'; paint.fillRect(0, 160, 240, 30);
      for (const [x, scale] of [[35, 1], [150, 3]]) {
        paint.save(); paint.translate(x, 160); paint.scale(scale, scale);
        drawSeaGimmicks(paint, [{ type: 'octopus', x: 0, y: 0, dir: 1, t, done: false, ...(state === 'tapped' ? { sink: 12 } : {}) }], false);
        paint.restore();
      }
      drawn(canvas);
    }
  },
};

const canvasSeasons: LibraryCase = {
  ...decl('canvas-seasons'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · every festive season decoration', group: 'Canvas',
  description: 'Each season swaps one ambient gimmick for a festive one (fireworks, heart birds, rainbow, bunny, fireflies, pumpkins, Santa, snowman). The real spawnGimmick() picks it with the season active, and the real background renderer draws it, one per season on a white sheet.',
  sources: [{ file: 'src/config/sky.ts', symbol: 'HolidayId / HOLIDAY_IDS' }, { file: 'src/data/seasons.ts', symbol: 'activeSeasons' }, { file: 'src/fx/gimmicks.ts', symbol: 'SEASON_SWAP / spawnGimmick' }, { file: 'src/render/gimmicks.ts', symbol: 'drawSkyGimmicks / drawSeaGimmicks' }],
  owners: ['backdrop'], obligations: ['The calendar windows that activate each season (activeSeasons) are covered by unit tests; the app clock is not used here.'],
  capabilities: 'Real gimmick spawner and renderer with seeded randomness; the gimmick is placed mid-screen and not animated.',
  expectations: HOLIDAY_IDS.map((id): StateExpectation => ({ state: id, selector: `canvas[data-season="${id}"][data-drawn="true"][data-gimmick]` })),
  async mount() {
    const [{ drawBackground, createSandTexture }, { seededRng }, gimmicks, { isNight }, sand] = await Promise.all([
      import('../../../src/render/background'), import('../../../src/sim/rng'), import('../../../src/fx/gimmicks'), import('../../../src/data/daytime'), import('../../../src/render/gimmicks'),
      import('../../../src/render/old-visitors').then(m => m.loadOldVisitors()),   // drawBackground() shows no visitors before (#3046)
    ]);
    const grid = sheet('Seasons'), sandTex = createSandTexture(seededRng(490)), scale = 0.4;
    const night = (season: HolidayId): Daytime => (season === 'newYear' || season === 'midsummer' ? 'night' : 'noon');
    for (const season of HOLIDAY_IDS) {
      const wanted = new Set(Object.values(gimmicks.SEASON_SWAP[season])), daytime = night(season);
      const state = createFxState();
      // The first seed whose natural draw is this season's festive gimmick; the search is deterministic.
      for (let seed = 1; seed < 4000 && !state.gimmicks.length; seed++) {
        const trial = createFxState();
        gimmicks.spawnGimmick(trial, seededRng(seed), { fx: { gimmicks: true, sea: true, particles: false }, view: { x0: 0, x1: W, y0: 0 }, night: isNight(daytime), seasons: [season] });
        if (trial.gimmicks[0] && wanted.has(trial.gimmicks[0].type)) state.gimmicks.push(trial.gimmicks[0]);
      }
      const gimmick = state.gimmicks[0];
      if (!gimmick) throw new Error(`No natural spawn produced the ${season} gimmick`);
      gimmick.t = 300;   // mid-life: past every fade-in, before every fade-out
      if ('v' in gimmick) gimmick.x = W / 2;
      const { canvas, paint } = figure(grid, 'season', season, W * scale, H * scale);
      canvas.dataset.gimmick = gimmick.type;
      paint.setTransform(scale, 0, 0, scale, 0, 0);
      drawBackground(paint, { view: fullView(scale), fx: { ...BACKDROP_FX }, frame: 240, sunFlash: 0, flagFlapT: [0, 0], clouds: [], glitter: [], gimmicks: state.gimmicks, actors: [], sandTex, rng: seededRng(490), daytime });
      sand.drawSandGimmicks(paint, state.gimmicks, { frame: 240 });   // sand-layer decor is drawn by drawFrame, after the backdrop
      drawn(canvas);
    }
  },
};

// Beach decorations use the canonical renderers before they are wired into the game.
const BEACH_STATES = ['urchin', 'sand-dollar', 'hermit-walking', 'hermit-retracting', 'hermit-hidden', 'hermit-peeking', 'hermit-resumed', 'shells', 'clam-closed', 'clam-opening', 'clam-open', 'clam-pearl', 'clam-closing', 'starfish-resting', 'starfish-turning', 'starfish-settled', 'gimmicks-off'];
const canvasBeach: LibraryCase = {
  ...decl('canvas-beach'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · sand creatures and shells', group: 'Canvas',
  description: 'Still shells, rounded lavender urchins, sand dollars, a walking and hiding hermit crab, the clam opening with and without a pearl, and a slowly turning starfish with an arm wiggle at court scale. Uses the production sand renderer and seeded fx placement.',
  sources: [{ file: 'src/render/gimmicks/hermitCrab.ts', symbol: 'drawHermitCrab' }, { file: 'src/render/shells.ts', symbol: 'drawShells' }, { file: 'src/render/gimmicks/clam.ts', symbol: 'drawClam' }, { file: 'src/render/gimmicks/starfish.ts', symbol: 'drawStarfish' }],
  owners: ['backdrop'], capabilities: 'Canonical fx placement and canvas renderers, frozen reaction ticks.',
  expectations: BEACH_STATES.map(state => ({ state, selector: `canvas[data-beach="${state}"][data-drawn="true"]` })),
  async mount() {
    const [{ createShells }, { drawShells }, { drawSandGimmicks }, { seededRng }] = await Promise.all([
      import('../../../src/fx/shells'), import('../../../src/render/shells'), import('../../../src/render/gimmicks'), import('../../../src/sim/rng'),
    ]);
    const grid = sheet('Beach · shells, urchin, sand dollar and hermit crab · court scale');
    for (const state of BEACH_STATES) {
      const { canvas, paint } = figure(grid, 'beach', state, 300, 130);
      paint.fillStyle = '#ebc773'; paint.fillRect(0, 0, 300, 130);
      paint.translate(-250, -490);
      if (state === 'urchin' || state === 'sand-dollar') drawShells(paint, [{ x: 400, y: 565, shape: state === 'urchin' ? 'urchin' : 'sandDollar', color: '', size: .8, angle: .15 }]);
      else if (state.startsWith('hermit')) {
        const { drawHermitCrab } = await import('../../../src/render/gimmicks/hermitCrab');
        drawHermitCrab(paint, { type: 'hermitCrab', x: 400, y: 565, dir: state === 'hermit-resumed' ? -1 : 1, done: false, t: 100, v: .22,
          hiding: state === 'hermit-retracting' ? 6 : state === 'hermit-hidden' ? 40 : state === 'hermit-peeking' ? 140 : 0 });
      } else if (state === 'shells') drawShells(paint, createShells(seededRng(7), { x0: 260, x1: 540, y0: 0 }));
      else if (state.startsWith('starfish')) drawSandGimmicks(paint, [{ type: 'starfish', x: 400, y: 565, dir: 1, done: false, t: 100,
        angle: state === 'starfish-settled' ? Math.PI / 2 : 0, turn: state === 'starfish-turning' ? 41 : 0 }], { frame: 100 });
      else drawSandGimmicks(paint, [{ type: 'clam', x: 400, y: 565, dir: 1, done: false, t: 100,
        opening: state === 'clam-closed' ? 0 : state === 'clam-opening' ? 8 : state === 'clam-closing' ? 144 : 40, pearl: state === 'clam-pearl' }], { frame: 100, enabled: state !== 'gimmicks-off' });
      drawn(canvas);
    }
  },
};

const FACE_IDS: readonly FaceKind[] = ['neutral', 'jump', 'smash', 'lost', 'cheer'];
const canvasFaces: LibraryCase = {
  ...decl('canvas-faces'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · every face expression', group: 'Canvas',
  description: 'The five face expressions recorded per frame in replays (neutral, jump, smash, lost, cheer), drawn by the real drawBlob() and face renderer on the default skin, one per kind on a white sheet.',
  sources: [{ file: 'src/storage/replay-codec.ts', symbol: 'ReplayFace.kind' }, { file: 'src/game/faces.ts', symbol: 'FaceKind' }, { file: 'src/render/skins/face.ts', symbol: 'drawFace' }, { file: 'src/render/blob.ts', symbol: 'drawBlob' }],
  owners: ['blob'], obligations: ['Which expression a frame gets (priority and duration) is decided by game/faces and covered by unit tests.'],
  capabilities: 'Real blob renderer, default skin and an orange palette, looking at a static ball.',
  expectations: FACE_IDS.map((id): StateExpectation => ({ state: id, selector: `canvas[data-face="${id}"][data-drawn="true"]` })),
  async mount() {
    const [{ drawBlob }, { newMatchState }, { paletteFor }, { resolveSkin, DEFAULT_SKIN_REF }] = await Promise.all([
      import('../../../src/render/blob'), import('../../../src/sim/match'), import('../../../src/data/colors'), import('../../../src/render/skins/registry'),
    ]);
    const grid = sheet('Faces'), skin = resolveSkin(DEFAULT_SKIN_REF), zoom = 1.6;
    for (const face of FACE_IDS) {
      const match = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#82bfff']], ['Ada', 'Bo']);
      const blob = match.blobs[0], { canvas, paint } = figure(grid, 'face', face, 170, 190);
      paint.fillStyle = '#eaf4ff'; paint.fillRect(0, 0, 170, 190);
      paint.setTransform(zoom, 0, 0, zoom, 85 - zoom * blob.x, 165 - zoom * blob.y);
      drawBlob(paint, blob, 0, { shadow: null, frame: 240, phase: 'play', ball: { ...match.ball, x: blob.x + 120, y: blob.y - 60 }, look: { x: 400, y: 250 }, palette: paletteFor(blob.color), skin, face });
      drawn(canvas);
    }
  },
};

// Monocle fit is shown with the production renderer before it is used in game scenes.
const MONOCLE_FACES = ['default', 'roundeyes', 'cateyes', 'buttoneyes', 'sleepyeyes', 'cyclops'] as const;
const MONOCLE_STATES = MONOCLE_FACES.flatMap(eyes => [0, 1].map(idx => `${eyes}-${idx}`));
const canvasMonocle: LibraryCase = {
  ...decl('canvas-monocle'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · monocle fit across faces', group: 'Canvas',
  description: 'The real blob and monocle renderer on every eye family, both directions, three head shapes and varied body deformations. Includes an orange cyclops and red paired eyes with a belt.',
  sources: [{ file: 'src/render/skins/parts/monocle.ts', symbol: 'monocle' }, { file: 'src/render/blob.ts', symbol: 'drawBlob' }],
  owners: ['blob'],
  capabilities: 'Frozen production blobs, actual canvas, all monocle colours; no simulation or transport.',
  expectations: MONOCLE_STATES.map(state => ({ state, selector: `canvas[data-monocle="${state}"][data-drawn="true"]` })),
  async mount() {
    const [{ drawBlob }, { mkBlob }, { PALETTES }, { resolveSkin }, { SHEET_STATES }] = await Promise.all([
      import('../../../src/render/blob'), import('../../../src/sim/blob'), import('../../../src/data/colors'),
      import('../../../src/render/skins/registry'), import('../../../src/render/skins/sheet'),
    ]);
    const grid = sheet('Monocle · faces, head shapes and body deformations');
    for (const [i, eyes] of MONOCLE_FACES.entries()) for (const idx of [0, 1]) {
      const state = SHEET_STATES[i], palette = eyes === 'cyclops' ? PALETTES.Orange : PALETTES.Rot;
      const blob = mkBlob(0, palette.base, palette.shade, ''); blob.y = 0;
      Object.assign(blob.cos, state, { wobT: 0 });
      const { canvas, paint } = figure(grid, 'monocle', `${eyes}-${idx}`, 180, 200);
      paint.setTransform(1.5, 0, 0, 1.5, 90, 180);
      drawBlob(paint, blob, idx, { shadow: null, frame: 0, phase: 'menu', face: 'neutral', palette,
        look: { x: idx === 0 ? 100 : -100, y: -70 }, ball: RESTING_BALL,
        skin: resolveSkin({ id: ['bumps', 'plain', 'spiky'][i % 3],
          parts: [...(eyes === 'default' ? [] : [eyes]), ['monocle', 'monocle:silber', 'monocle:roségold'][i % 3], 'leatherbelt'] }) });
      drawn(canvas);
    }
  },
};

const GOLD_FACE_PARTS: Record<string, string> = { tongue: 'tongue:lila', fangs: 'fangs:grau', whistle: 'whistle', sunglasses: 'sunglasses', buttoneyes: 'buttoneyes', sleepyeyes: 'sleepyeyes' };
const GOLD_SURFACES = ['Gold', 'Gelb', 'Gold-purist', 'Gelb-purist', ...Object.keys(GOLD_FACE_PARTS).flatMap(face => [`Gold-face-${face}`, `Gelb-face-${face}`]), ...['headband', 'cap', 'wizard', 'crown'].flatMap(p => [`${p}:gold`, p === 'crown' ? p : `${p}:gelb`])];
const GOLD_STATES = GOLD_SURFACES.flatMap(state => [state, `${state}-small`]);
const canvasGold: LibraryCase = {
  ...decl('canvas-gold'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · gold and yellow', group: 'Canvas',
  description: 'Gold and yellow bodies and level items, drawn by the production match and wardrobe thumbnail renderers; plain colours in Purist mode. Each Gold / Yellow pair appears at phone and desktop scale, including dark tongue/fangs, whistle, sunglasses and alternate eyes for face readability.',
  sources: [{ file: 'src/render/blob.ts', symbol: 'drawBlob' }, { file: 'src/render/skins/thumbnail.ts', symbol: 'drawItemThumb' }],
  owners: ['blob'],
  capabilities: 'Actual canvas rendering, fixed geometry, no simulation or transport.',
  expectations: GOLD_STATES.map(state => ({ state, selector: `canvas[data-gold="${state}"][data-drawn="true"]` })),
  async mount() {
    const [{ drawBlob }, { drawItemThumb }, { mkBlob }, { PALETTES }, { resolveSkin }] = await Promise.all([
      import('../../../src/render/blob'), import('../../../src/render/skins/thumbnail'), import('../../../src/sim/blob'),
      import('../../../src/data/colors'), import('../../../src/render/skins/registry'),
    ]);
    const grid = sheet('Gold / yellow · large figures and small phone tiles');
    for (let pair = 0; pair < GOLD_SURFACES.length; pair += 2) {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;flex-wrap:wrap;gap:12px;align-items:end;width:100%';
      grid.append(row);
      for (const small of [false, true]) for (const surface of GOLD_SURFACES.slice(pair, pair + 2)) {
        const state = `${surface}${small ? '-small' : ''}`;
        const { canvas, paint } = figure(row, 'gold', state, small ? 72 : 144, small ? 96 : 192);
        if (surface.includes(':') || surface === 'crown') {
          paint.translate(small ? 4 : 8, small ? 20 : 40);
          drawItemThumb(paint, small ? 64 : 128, surface, PALETTES.Orange);
        } else {
          const palette = surface.startsWith('Gold') ? PALETTES.Gold : PALETTES.Gelb;
          const scale = small ? 0.7 : 1.6;
          paint.translate(canvas.width / 2, canvas.height - 8); paint.scale(scale, scale);
          const blob = mkBlob(0, palette.base, palette.shade, ''); blob.y = 0;
          const env = { shadow: null, frame: 0, phase: 'menu' as const, face: 'neutral' as const, palette,
            colorEffects: !surface.endsWith('purist'), look: { x: 200, y: -70 }, ball: RESTING_BALL,
            skin: resolveSkin({ id: 'bumps', parts: surface.includes('-face-') ? [GOLD_FACE_PARTS[surface.split('-face-')[1]]] : [] }) };
          drawBlob(paint, blob, 0, env);
        }
        drawn(canvas);
      }
    }
  },
};

const presentStates = ['mini', 'normal', 'huge'].flatMap(size => [0, 1, 2, 3].map(turn => `${size}-${turn}`));
const canvasPresentBall: LibraryCase = {
  ...decl('canvas-present-ball'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · present ball', group: 'Canvas',
  description: 'The ball is a round wrapped present with ribbon bands and a bow, drawn by the production renderer at every custom-rule size and four spin angles. Only the bow extends beyond the unchanged collision circle.',
  sources: [{ file: 'src/render/ball.ts', symbol: 'drawBall' }, { file: 'src/render/ball-styles.ts', symbol: 'BALL_STYLES' }],
  owners: ['ball'], capabilities: 'Real ball renderer, fixed ball positions and angles, no simulation.',
  expectations: presentStates.map(state => ({ state, selector: `canvas[data-present="${state}"][data-drawn="true"]` })),
  async mount() {
    const [{ drawBall }, { BALL_STYLES }, { BALL_R0 }, { CUSTOM_CHOICES }] = await Promise.all([
      import('../../../src/render/ball'), import('../../../src/render/ball-styles'),
      import('../../../src/config/constants'), import('../../../src/config/rules'),
    ]);
    const grid = sheet('Present · mini / normal / huge · four spin angles');
    const sizes = { mini: CUSTOM_CHOICES.ball[2], normal: CUSTOM_CHOICES.ball[0], huge: CUSTOM_CHOICES.ball[1] };
    const style = BALL_STYLES['ball:present'];
    for (const [size, factor] of Object.entries(sizes)) for (let turn = 0; turn < 4; turn++) {
      const { canvas, paint } = figure(grid, 'present', `${size}-${turn}`, 144, 144);
      drawBall(paint, { x: 72, y: 72, ang: turn * Math.PI / 2, vx: 0, vy: 0, lastHitBy: -1, grounded: false }, BALL_R0 * factor, null, style);
      drawn(canvas);
    }
  },
};

/** Balls at three sizes and four spin angles, each on a day and a night sky. */
async function ballsOnSkies(attribute: string, title: string, ids: readonly string[]): Promise<void> {
  const [{ drawBall }, { BALL_STYLES }, { BALL_R0 }, { isBallId }] = await Promise.all([import('../../../src/render/ball'), import('../../../src/render/ball-styles'), import('../../../src/config/constants'), import('../../../src/config/balls')]);
  const grid = sheet(`${title} · 28, 75 and 150 px · four spin angles`);
  for (const name of ids) for (const [size, px] of [['small', 28], ['match', 75], ['large', 150]] as const) for (let turn = 0; turn < 4; turn++) {
    const { canvas, paint } = figure(grid, attribute, `${name}-${size}-${turn}`, 330, 170), id = `ball:${name}`;
    if (!isBallId(id)) throw new Error(`Unknown ball ${id}`);
    for (const [x, sky] of [[0, '#8fd8f8'], [165, '#0d0f3d']] as const) {
      paint.fillStyle = sky; paint.fillRect(x, 0, 165, 170);
      paint.save(); paint.translate(x + 82.5, 85); paint.scale(px / 2 / BALL_R0, px / 2 / BALL_R0);
      drawBall(paint, { x: 0, y: 0, ang: turn * Math.PI / 2, vx: 0, vy: 0, lastHitBy: -1, grounded: false }, BALL_R0, null, BALL_STYLES[id]);
      paint.restore();
    }
    drawn(canvas);
  }
}

const canvasCometBalls: LibraryCase = {
  ...decl('canvas-comet-balls'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · balls of Space Week', group: 'Canvas',
  description: 'Comet and Ice Comet (#2950), drawn by the production renderer on a day sky and a night sky at four spin angles: small as on an upright phone (28 px), as in a match on a desktop (75 px), and large (150 px).',
  sources: [{ file: 'src/render/ball.ts', symbol: 'drawBall' }, { file: 'src/render/ball-art.ts', symbol: 'BALL_ART' }],
  owners: ['ball'], capabilities: 'Real ball renderer, fixed ball positions and angles, no simulation.',
  expectations: decl('canvas-comet-balls').states.map(state => ({ state, selector: `canvas[data-comet="${state}"][data-drawn="true"]` })),
  mount: () => ballsOnSkies('comet', 'Comet and Ice Comet', ['comet', 'icecomet']),
};

const canvasSeasonBalls: LibraryCase = {
  ...decl('canvas-season-balls'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · balls of spring, summer and autumn', group: 'Canvas',
  description: 'Cherry Blossom, Palm Island and Maple Leaf (#3143), drawn by the production renderer on a day sky and a night sky at four spin angles: small as on the home screen flag of a small phone (28 px), as in a match on a desktop (75 px), and large (150 px).',
  sources: [{ file: 'src/render/ball.ts', symbol: 'drawBall' }, { file: 'src/render/ball-art.ts', symbol: 'BALL_ART' }],
  owners: ['ball'], capabilities: 'Real ball renderer, fixed ball positions and angles, no simulation.',
  expectations: decl('canvas-season-balls').states.map(state => ({ state, selector: `canvas[data-season-ball="${state}"][data-drawn="true"]` })),
  mount: () => ballsOnSkies('seasonBall', 'Cherry Blossom, Palm Island and Maple Leaf', ['blossom', 'palm', 'leaf']),
};

/** Each item of a long season alone on Orange, then its set in its own colour. */
const SEASON_OUTFITS: Readonly<Record<string, { parts: readonly string[]; color?: ColorName }>> = {
  tuliphat: { parts: ['tuliphat'] }, butterflywings: { parts: ['butterflywings'] }, dandelion: { parts: ['dandelion'] },
  butterfly: { parts: ['tuliphat', 'dandelion', 'butterflywings'], color: 'Blumenwiese' },
  parasolhat: { parts: ['parasolhat'] }, mirrorshades: { parts: ['mirrorshades'] }, melontrunks: { parts: ['melontrunks'] },
  beachholiday: { parts: ['parasolhat', 'mirrorshades', 'melontrunks'], color: 'Eistrio' },
  acornhat: { parts: ['acornhat'] }, cheekleaf: { parts: ['cheekleaf'] }, windponcho: { parts: ['windponcho'] },
  autumnwind: { parts: ['acornhat', 'cheekleaf', 'windponcho'], color: 'Herbstlaub' },
};
const canvasSeasonOutfits: LibraryCase = {
  ...decl('canvas-season-outfits'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · items of spring, summer and autumn', group: 'Canvas',
  description: 'The items that are sold only in one long season (#3143), each alone and then as the set, from both sides. Small is the size in a match on a phone held sideways, large shows the drawing.',
  sources: [{ file: 'src/render/blob.ts', symbol: 'drawBlob' }, { file: 'src/render/skins/registry.ts', symbol: 'resolveSkin' }],
  owners: ['blob'], capabilities: 'Canonical renderer and item IDs; frozen geometry.',
  expectations: decl('canvas-season-outfits').states.map(state => ({ state, selector: `canvas[data-outfit="${state}"][data-drawn="true"]` })),
  async mount() {
    const [{ drawBlob }, { mkBlob }, { PALETTES }, { resolveSkin }] = await Promise.all([
      import('../../../src/render/blob'), import('../../../src/sim/blob'), import('../../../src/data/colors'), import('../../../src/render/skins/registry'),
    ]);
    const grid = sheet('Items of the long seasons · small and large · both sides');
    for (const [id, { parts, color = 'Orange' }] of Object.entries(SEASON_OUTFITS)) for (const [size, scale] of [['small', 0.5], ['large', 2]] as const) {
      const { canvas, paint } = figure(grid, 'outfit', `${id}-${size}`, 230 * scale, 150 * scale), palette = PALETTES[color];
      paint.scale(scale, scale);
      for (const idx of [0, 1]) {
        const blob = mkBlob(60 + idx * 110, palette.base, palette.shade, ''); blob.y = 142;
        drawBlob(paint, blob, idx, { shadow: null, frame: 0, phase: 'menu', face: 'neutral', palette, look: { x: 115, y: 70 }, ball: RESTING_BALL, skin: resolveSkin({ id: 'bumps', parts: [...parts] }) });
      }
      drawn(canvas);
    }
  },
};

const WINTER_LOOKS = ['santa', 'elf', 'antlers', 'beard-hair', 'snowman', 'snowman-purist', 'white', 'gingerbread', 'gingerbread-orange'] as const;
const canvasWinter: LibraryCase = {
  ...decl('canvas-winter'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · winter wardrobe', group: 'Canvas',
  description: 'Santa, elf and reindeer pieces plus the snowman material, coal eyes and carrot nose. Gingerbread icing and candy pieces on cookie and Orange show the Christmas set together. Side-facing, silhouette-fitted white Santa beard is costume fur independent of hair dye; the mouth opening leaves existing moustaches visible. Both directions, all head shapes, and a plain Purist snowman use production rendering.',
  sources: [{ file: 'src/render/blob.ts', symbol: 'drawBlob' }, { file: 'src/render/skins/registry.ts', symbol: 'resolveSkin' }],
  owners: ['blob'], capabilities: 'Canonical renderer and item IDs; frozen geometry.',
  expectations: WINTER_LOOKS.map(state => ({ state, selector: `canvas[data-winter="${state}"][data-drawn="true"]` })),
  async mount() {
    const [{ drawBlob }, { mkBlob }, { PALETTES }, { resolveSkin }] = await Promise.all([
      import('../../../src/render/blob'), import('../../../src/sim/blob'), import('../../../src/data/colors'), import('../../../src/render/skins/registry'),
    ]);
    const grid = sheet('Winter · costumes and snow / plain white comparison');
    const looks: Record<string, string[]> = {
      santa: ['santahat', 'santabeard', 'santaoutfit'], elf: ['elfhat', 'elfoutfit'], antlers: ['antlers'],
      'beard-hair': ['santabeard', 'shorthair:blau', 'handlebar:blond'], snowman: ['charcoaleyes', 'carrotnose'],
      'snowman-purist': ['charcoaleyes', 'carrotnose'], white: ['charcoaleyes', 'carrotnose'],
      gingerbread: ['icingoutfit', 'icingsmile', 'candyeyes', 'icingswirl'],
      'gingerbread-orange': ['icingoutfit', 'icingsmile', 'candyeyes', 'icingswirl'],
    };
    for (const state of WINTER_LOOKS) for (const [i, head] of ['bumps', 'plain', 'spiky'].entries()) for (const idx of [0, 1]) {
      const palette = state.startsWith('snowman') ? PALETTES.Schneemann : state === 'white' ? PALETTES.Weiß : state === 'gingerbread' ? PALETTES.Lebkuchen : PALETTES.Orange;
      const blob = mkBlob(0, palette.base, palette.shade, ''); blob.y = 0; blob.cos.wob = [0, 0.3, -0.28][i];
      const { canvas, paint } = figure(grid, 'winter', state, 160, 260);
      paint.translate(80, 244); paint.scale(1.45, 1.45);
      drawBlob(paint, blob, idx, { shadow: null, frame: 0, phase: 'menu', face: 'neutral', palette,
        colorEffects: !state.endsWith('purist'), look: { x: idx === 0 ? 150 : -150, y: -70 }, ball: RESTING_BALL,
        skin: resolveSkin({ id: head, parts: looks[state] }) });
      drawn(canvas);
    }
  },
};

/** Pattern skins (#1273): `reference` is plain Orange; then one state per pattern id, drawn with the colour that wears it. */
const PATTERN_STATES: readonly string[] = ['reference', ...PATTERN_IDS];
const canvasPatterns: LibraryCase = {
  ...decl('canvas-patterns'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · pattern skins', group: 'Canvas',
  description: 'Patterned body colours: each pattern on all three head shapes (rest, squash, stretch), both directions, then the Purist base. The pattern deforms with the body, follows the lean, mirrors per side and keeps the face clear; shade band, gloss and outline stay on top.',
  sources: [{ file: 'src/render/blob.ts', symbol: 'drawBlob' }, { file: 'src/render/patterns/draw.ts', symbol: 'drawPattern' }],
  owners: ['blob'], capabilities: 'Canonical renderer and colour IDs; frozen geometry.',
  expectations: PATTERN_STATES.map(state => ({ state, selector: `canvas[data-pattern="${state}"][data-drawn="true"]` })),
  async mount() {
    const [{ drawBlob }, { mkBlob }, { PALETTES }, { resolveSkin }] = await Promise.all([
      import('../../../src/render/blob'), import('../../../src/sim/blob'), import('../../../src/data/colors'), import('../../../src/render/skins/registry'),
    ]);
    const grid = sheet('Pattern skins · bumps / plain / spiky at rest, squash, stretch · both sides · Purist');
    for (const state of PATTERN_STATES) {
      const palette = state === 'reference' ? PALETTES.Orange : Object.values(PALETTES).find(p => (p.pattern as string | undefined) === state)!;
      const poses = [...['bumps', 'plain', 'spiky'].entries()].flatMap(([i, head]) => [0, 1].map(idx => ({ head, idx, wob: [0, 0.3, -0.28][i]!, effects: true })));
      for (const { head, idx, wob, effects } of [...poses, { head: 'bumps', idx: 0, wob: 0, effects: false }, { head: 'bumps', idx: 1, wob: 0, effects: false }]) {
        const blob = mkBlob(0, palette.base, palette.shade, ''); blob.y = 0; blob.cos.wob = wob;
        const { canvas, paint } = figure(grid, 'pattern', state, 160, 260);
        paint.translate(80, 244); paint.scale(1.45, 1.45);
        drawBlob(paint, blob, idx, { shadow: null, frame: 0, phase: 'menu', face: 'neutral', palette, colorEffects: effects,
          look: { x: idx === 0 ? 150 : -150, y: -70 }, ball: RESTING_BALL,
          skin: resolveSkin({ id: head, parts: [] }) });
        drawn(canvas);
      }
    }
  },
};

/** The set cards whose body patterns match the game (#2251, #2291, #2398). */
const canvasSetThumbnails: LibraryCase = {
  ...decl('canvas-set-thumbnails'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · patterned set thumbnails', group: 'Canvas',
  description: 'Leprechaun, Easter bunny, Gingerbread, Frog and Giraffe set thumbnails at their native 64px card size and at 128px for inspection. Each uses the production set renderer, including its body pattern, wearables and set ball.',
  sources: [{ file: 'src/render/skins/thumbnail.ts', symbol: 'drawSetThumb' }, { file: 'src/render/skins/figure.ts', symbol: 'drawFigure' }],
  owners: ['blob'], capabilities: 'Canonical set renderer and loadouts; neutral pose.',
  expectations: ['leprechaun', 'easterbunny', 'gingerbread', 'frog', 'giraffe'].map(state => ({ state, selector: `canvas[data-set="${state}"][data-drawn="true"]` })),
  async mount() {
    const [{ drawSetThumb }, { cosmeticSetById }, { PALETTES }, { loadSkinParts }, { setLoadoutIds }] = await Promise.all([
      import('../../../src/render/skins/thumbnail'), import('../../../src/data/cosmetic-sets'), import('../../../src/data/colors'),
      import('../../../src/render/skins/registry'), import('../../../src/profile/cosmetic-sets'),
    ]);
    const sets = ['leprechaun', 'easterbunny', 'gingerbread', 'frog', 'giraffe'].map(id => cosmeticSetById(id)!);
    await loadSkinParts(sets.map(set => ({ id: 'bumps', parts: setLoadoutIds(set).parts })));
    const grid = sheet('Set thumbnails · card size and detail');
    for (const set of sets) for (const size of [64, 128]) {
      const { canvas, paint } = figure(grid, 'set', `${set.id} · ${size}px`, size, size);
      canvas.dataset.set = set.id;
      drawSetThumb(paint, size, set.items, PALETTES.Orange);
      drawn(canvas);
    }
  },
};

const BEARD_PARTS = ['walrus', 'handlebar', 'pencil', 'chevron', 'fumanchu'] as const;
const BEARD_SIZES = ['beard-thumbnail', 'beard-court', 'beard-large'] as const;
async function mountBeards(parts: readonly string[], title: string) {
  const [{ drawBlob }, { drawItemThumb }, { mkBlob }, { PALETTES }, { resolveSkin }, { SHEET_STATES }] = await Promise.all([
    import('../../../src/render/blob'), import('../../../src/render/skins/thumbnail'), import('../../../src/sim/blob'),
    import('../../../src/data/colors'), import('../../../src/render/skins/registry'), import('../../../src/render/skins/sheet'),
  ]);
  const grid = sheet(title), palette = PALETTES.Orange;
  for (const part of parts) {
    const thumb = figure(grid, 'beard', `${part} · 64px wardrobe thumbnail`, 64, 64);
    thumb.canvas.dataset.beardSize = 'beard-thumbnail'; drawItemThumb(thumb.paint, 64, part, palette); drawn(thumb.canvas);
    for (const size of ['beard-court', 'beard-large'] as const) for (const [headIndex, head] of ['bumps', 'plain', 'spiky'].entries()) for (const [faceIndex, face] of FACE_IDS.entries()) for (const idx of [0, 1]) {
      const small = size === 'beard-court', zoom = small ? 0.55 : 1.5;
      const { canvas, paint } = figure(grid, 'beard', `${part} · ${size} · ${head} · ${face} · ${idx === 0 ? 'right' : 'left'}`, small ? 80 : 160, small ? 96 : 220);
      canvas.dataset.beardSize = size;
      const blob = mkBlob(0, palette.base, palette.shade, ''); blob.y = 0;
      Object.assign(blob.cos, SHEET_STATES[(headIndex + faceIndex + idx) % SHEET_STATES.length], { wobT: 0 });
      paint.translate(canvas.width / 2, canvas.height - 8); paint.scale(zoom, zoom);
      drawBlob(paint, blob, idx, { shadow: null, frame: 0, phase: 'menu', face, palette,
        look: { x: idx === 0 ? 100 : -100, y: -70 }, ball: RESTING_BALL,
        skin: resolveSkin({ id: head, parts: [part] }) });
      drawn(canvas);
    }
  }
}

const canvasSantaBeard: LibraryCase = {
  ...decl('canvas-santa-beard'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · full Santa beard', group: 'Canvas',
  description: 'The full white Santa beard in the real 64px wardrobe thumbnail and on court/large figures, across all heads, expressions and facings. The fur shifts and tilts with facing, remains inside the figure silhouette, and covers the lower face while leaving an expression opening.',
  sources: [{ file: 'src/render/skins/parts/santabeard.ts', symbol: 'santabeard' }, { file: 'src/render/blob.ts', symbol: 'drawBlob' }, { file: 'src/render/skins/thumbnail.ts', symbol: 'drawItemThumb' }],
  owners: ['blob'], capabilities: 'Canonical item thumbnail and blob renderers with frozen deformations.',
  expectations: BEARD_SIZES.map(state => ({ state, selector: `canvas[data-beard-size="${state}"][data-drawn="true"]` })),
  mount: () => mountBeards(['santabeard'], 'Santa beard · wardrobe, court and large preview'),
};

const canvasBeards: LibraryCase = {
  ...canvasSantaBeard,
  ...decl('canvas-beards'), title: 'Canvas · side-facing beards',
  description: 'All five moustaches shift and tilt toward the face direction and stay inside the actual figure silhouette. Canonical wardrobe thumbnails and court/large figures show every expression, head and facing.',
  sources: [{ file: 'src/render/skins/parts/mustache.ts', symbol: 'walrus' }, { file: 'src/render/blob.ts', symbol: 'drawBlob' }, { file: 'src/render/skins/thumbnail.ts', symbol: 'drawItemThumb' }],
  mount: () => mountBeards(BEARD_PARTS, 'Beards · wardrobe, court and large preview'),
};

const INTERPOLATION_STATES = ['previous', 'half-tick', 'current'] as const;
const canvasInterpolation: LibraryCase = {
  ...decl('canvas-interpolation'), title: 'Canvas · between fixed ticks', group: 'Canvas',
  description: 'Rotation, deformation, particles, confetti, puffs, ripples, waves and camera at the previous, half-tick and current presentation of one tick, using the canonical match interpolator and renderer. The sim stays at the current tick; the frozen-clock path uses current.',
  sources: [{ file: 'src/render/interpolate.ts', symbol: 'interpolateMatch' }, { file: 'src/render/draw.ts', symbol: 'drawFrame' }, { file: 'src/render/interpolate-decor.ts', symbol: 'createDecorInterpolator / createTickBlend' }],
  owners: ['gameplay'], capabilities: 'Fixed tick endpoints, seeded visual RNG and the real canvas renderer; no running loop or transport.',
  expectations: INTERPOLATION_STATES.map(state => ({ state, selector: `canvas[data-interpolation="${state}"][data-drawn="true"]` })),
  async mount() {
    const [{ drawFrame }, { createSandTexture }, { createHud }, { newMatchState }, { seededRng },
      { resolveSkin, DEFAULT_SKIN_REF }, { BALL_STYLES }, { interpolateMatch, snapshotPositions }, { createDecorInterpolator, createTickBlend }, { updateParticles }, { applyCamera, setFit, view }, { updateConfetti }, { createClouds, updateClouds }] = await Promise.all([
      import('../../../src/render/draw'), import('../../../src/render/background'), import('../../../src/game/hud-state'),
      import('../../../src/sim/match'), import('../../../src/sim/rng'), import('../../../src/render/skins/registry'),
      import('../../../src/render/ball-styles'), import('../../../src/render/interpolate'), import('../../../src/render/interpolate-decor'),
      import('../../../src/fx/particles'), import('../../../src/render/view'),
      import('../../../src/fx/confetti'), import('../../../src/fx/clouds'),
    ]);
    const grid = sheet('One tick · previous / halfway / current');
    const match = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#82bfff']], ['Ada', 'Bo']);
    match.phase = 'play'; match.frame = 240; match.ball.x = 280; match.ball.y = 220;
    match.blobs[0].cos.wob = -0.15;
    const previous = snapshotPositions(match);
    match.frame++; match.ball.x += 24; match.ball.ang += 0.8; match.blobs[0].cos.wob = 0.2;
    const skin = resolveSkin(DEFAULT_SKIN_REF);
    const { drawHudLayer } = await import('../../../src/render/hud');   // the HUD comes with the game-view chunk in the app (#2088)
    const scene: Scene = {
      match, view: fullView(0.5), drawHud: drawHudLayer, hud: createHud(), names: ['Ada', 'Bo'], levels: [null, null], countries: [null, null],
      showLevel: false, streak: undefined, rng: seededRng(490), trailIntensity: 0,
      rules: { mode: '2p', ballR: 28, sets: 1, twoHumans: true, levelName: '', level: 1, maxTouches: 3 },
      fx: { ...BACKDROP_FX },
      decor: sceneDecor(createSandTexture(seededRng(490))),
      ballStyle: BALL_STYLES['ball:logo'], look: { x: 400, y: 250 }, faces: ['neutral', 'neutral'], skins: [skin, skin], daytime: 'noon',
    };
    const fx = createFxState();
    fx.particles.push({ x: 360, y: 180, vx: 10, vy: -4, life: 15, color: '#ff7a1a' });
    fx.confetti.push({ x: 420, y: 180, vx: 10, vy: 0, rot: 0, vr: 0.8, w: 12, h: 6, color: '#e63946', life: 100 });
    fx.puffs.push({ x: 200, t: 8 }); fx.ripples.push({ x: 600, y: 470, t: 10 });
    scene.fx.clouds = true; scene.fx.particles = true;
    const decor = { ...scene.decor, ...fx, clouds: createClouds(seededRng(490)) }, decorBlend = createDecorInterpolator(decor);
    decorBlend.capture(); updateParticles(fx);
    updateConfetti(fx, seededRng(490), { particlesOn: false, phase: 'play', tickFrame: 241, zoomActive: false, view: scene.view, blobs: match.blobs, faces: [], celebrates: () => true });
    updateClouds(decor.clouds, seededRng(490), scene.view);
    const hud = scene.hud, shownHud = { ...hud };
    hud.scoreFx = { idx: 0, t: 10 };
    const scoreBlend = createTickBlend<NonNullable<Scene['hud']['scoreFx']>>(['t']);
    scoreBlend.capture(hud.scoreFx); hud.scoreFx.t--;
    const camera = { x: 400, y: 300, zoom: 1, ax: 0.5, ay: 0.5 };
    const cameraBlend = createTickBlend<typeof camera>(['x', 'y', 'zoom', 'ax', 'ay']);
    cameraBlend.capture(camera); camera.zoom = 1.04;
    for (const [i, state] of INTERPOLATION_STATES.entries()) {
      const { canvas, paint } = figure(grid, 'interpolation', state, 400, 300);
      const alpha = i / 2;
      scene.match = interpolateMatch(match, previous, alpha); scene.decor = decorBlend.view(alpha);
      shownHud.scoreFx = scoreBlend.view(hud.scoreFx, alpha); scene.hud = alpha === 1 ? hud : shownHud;
      setFit(400, 300, 1); applyCamera(cameraBlend.view(camera, alpha)); scene.view = view;
      drawFrame(paint, scene); drawn(canvas);
    }
  },
};

const canvasSmashShake: LibraryCase = {
  ...decl('canvas-smash-shake'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · smash shake', group: 'Canvas',
  description: 'Fixed-tick production court shake: normal hit, smash, reduced motion and recovered. The background stays covered and the HUD stays fixed.',
  sources: [{ file: 'src/render/draw.ts', symbol: 'drawFrame' }, { file: 'src/fx/impact-motion.ts', symbol: 'createImpactMotion' }],
  owners: ['gameplay'], capabilities: 'Canonical production scene with deterministic fixed-tick impact samples.',
  expectations: ['normal', 'smash', 'reduced-motion', 'recovered'].map(state => ({ state, selector: `canvas[data-shake="${state}"][data-drawn="true"]` })),
  async mount(fixture) {
    const { scene } = await mountMatchBackdrop(fixture);
    const [{ drawFrame }, { createImpactMotion }] = await Promise.all([import('../../../src/render/draw'), import('../../../src/fx/impact-motion')]);
    const grid = sheet('Smash · court shake / fixed HUD');
    for (const state of ['normal', 'smash', 'reduced-motion', 'recovered']) {
      const { canvas, paint } = figure(grid, 'shake', state, 320, 240);
      const m = scene.match, motion = createImpactMotion(); motion.reset(m);
      m.ball.vx = 24;
      motion.contact({ kind: 'hit', idx: 0, smash: state !== 'normal', x: m.ball.x, y: m.ball.y }, m, 200, 1);
      if (state === 'recovered') { m.frame += 10; motion.advance(m); }
      const offset = state === 'reduced-motion' ? { x: 0, y: 0 } : motion.shake();
      canvas.dataset.offsetX = String(offset.x); canvas.dataset.offsetY = String(offset.y);
      drawFrame(paint, { ...scene, view: fullView(.4), hudView: fullView(.4), impactShake: offset });
      drawn(canvas);
    }
  },
};

const canvasBallImpact: LibraryCase = {
  ...decl('canvas-ball-impact'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · ball contact', group: 'Canvas',
  description: 'Production ball renderer with area-preserving fixed-tick impact deformation, spin, skin overlay and shadow.',
  sources: [{ file: 'src/render/ball.ts', symbol: 'drawBall' }, { file: 'src/fx/impact-motion.ts', symbol: 'createImpactMotion' }],
  owners: ['ball'], capabilities: 'Fixed contact specimens using the actual effects holder and renderer.',
  expectations: ['round', 'player', 'ground', 'wall', 'net', 'recovered'].map(state => ({ state, selector: `canvas[data-impact="${state}"][data-drawn="true"]` })),
  async mount() {
    const [{ drawBall }, { BALL_STYLES }, { createImpactMotion }, { newMatchState }] = await Promise.all([
      import('../../../src/render/ball'), import('../../../src/render/ball-styles'), import('../../../src/fx/impact-motion'), import('../../../src/sim/match'),
    ]);
    const grid = sheet('Ball · contact direction / recovery');
    for (const state of ['round', 'player', 'ground', 'wall', 'net', 'recovered']) {
      const { canvas, paint } = figure(grid, 'impact', state, 144, 144);
      const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#82bfff']], ['Ada', 'Bo']);
      Object.assign(m.ball, { x: 72, y: 72, vx: 20, vy: 0, ang: .7 });
      const motion = createImpactMotion(); motion.reset(m);
      if (state !== 'round') {
        const e = state === 'player' ? { kind: 'hit' as const, idx: 0 as const, smash: false, x: 72, y: 72 }
          : state === 'wall' ? { kind: 'wall' as const } : state === 'net' ? { kind: 'net' as const }
          : { kind: 'point' as const, winner: 0 as const, reason: 'ground' as const, greedy: false, x: 72, y: 72 };
        motion.contact(e, m, 110, 1);
        if (state === 'recovered') { m.frame += 12; motion.advance(m); }
      }
      drawBall(paint, m.ball, 28, { sx: 1, sy: 1 }, BALL_STYLES['ball:present'], 110, motion.ball());
      drawn(canvas);
    }
  },
};

/** #2940: the game's bubble at three times its size on a transparent canvas, so a spec can measure where the ink lands. */
const canvasReactionBubbles: LibraryCase = {
  ...decl('canvas-reaction-bubbles'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · reaction bubbles', group: 'Canvas',
  description: "The speech bubble over a wobble for all six reactions, first with the emojis of this device, then with the text signs a device without colour emojis shows.",
  sources: [{ file: 'src/render/reaction-bubble.ts', symbol: 'drawReactionBubble' }, { file: 'src/render/reaction-glyph.ts', symbol: 'reactionGlyph' }, { file: 'src/config/reactions.ts', symbol: 'REACTION_EMOJI / REACTION_SIGNS' }],
  owners: ['blob'], capabilities: 'Production bubble renderer. The emojis look different on each system; on a system without them both rows show the signs.',
  expectations: REACTION_STATES.map(state => ({ state, selector: `canvas[data-reaction-bubble="${state}"][data-drawn="true"]` })),
  async mount() {
    const [{ drawReactionBubble }, { REACTION_IDS, REACTION_SIGNS }] = await Promise.all([
      import('../../../src/render/reaction-bubble'), import('../../../src/config/reactions'), document.fonts.load('22px "Luckiest Guy"'),
    ]);
    const grid = sheet('Reaction bubbles · emoji / text sign'), scale = 3;
    for (const kind of ['emoji', 'sign'] as const) for (const id of REACTION_IDS) {
      const { canvas, paint } = figure(grid, 'reactionBubble', `${kind}-${id}`, 168, 168);
      paint.scale(scale, scale);
      const at = { x: 28, y: 152 };   // the blob itself stands below the picture
      if (kind === 'emoji') drawReactionBubble(paint, at, { id, alpha: 1 });
      else drawReactionBubble(paint, at, { id, alpha: 1 }, 1, undefined, { text: REACTION_SIGNS[id], emoji: false });
      drawn(canvas);
    }
  },
};

/** Loose-part swing (#2302); each state steps the swing with [ticks, dx, dy] runs, dx multiplied by the blob's facing. */
const LOOSE_STATES = ['rest', 'run-forward', 'run-back', 'rise', 'fall', 'hit', 'settled'] as const;
/** Animal bodies whose tails, arms, wings, claws or raised tentacles swing (#2997), as 7 columns. */
const LOOSE_ANIMALS = ['catbody', 'lionbody', 'giraffebody', 'pandabody', 'beebody', 'crabbody', 'frogbody',
  'octopusbody', 'chickenbody', 'seagullbody', 'penguincostume', 'flamingobody', 'dinobody', 'unicornbody', 'dragonbody'] as const;
const ANIMAL_STATES = ['rest', 'run-forward', 'run-back', 'fall', 'hit'] as const;
const canvasLooseParts: LibraryCase = {
  ...decl('canvas-loose-parts'), presentation: 'atom', atomLayout: 'single-sheet', title: 'Canvas · loose parts swing', group: 'Canvas',
  description: 'The scarf tail swings with movement: real drawBlob() and swing spring, facing right and left. Rest has no swing; run forward and back, rise and fall are stepped fixed ticks; hit is 4 ticks after a ball hit to the front; settled is a run followed by 30 still ticks. The animals states show tails, arms, wings, claws and raised tentacles of all animal bodies, each facing right (upper row) and left (lower row).',
  sources: [{ file: 'src/render/skins/swing-spring.ts', symbol: 'stepSwing' }, { file: 'src/render/skins/parts/scarf.ts', symbol: 'scarf' }, { file: 'src/render/skins/swing.ts', symbol: 'tailSwing' }, { file: 'src/render/blob.ts', symbol: 'drawBlob' }],
  owners: ['blob'], capabilities: 'Frozen production blobs and fixed-tick swing samples; no simulation or transport.',
  expectations: [...LOOSE_STATES, ...ANIMAL_STATES.map(state => `animals-${state}`)].map(state => ({ state, selector: `canvas[data-loose="${state}"][data-drawn="true"]` })),
  async mount() {
    const [{ drawBlob }, { mkBlob }, { PALETTES }, { resolveSkin, DEFAULT_SKIN_REF }, { kickSwing, newSwing, stepSwing, swingAt }, { BLOB_SPEED, BLOB_JUMP }] = await Promise.all([
      import('../../../src/render/blob'), import('../../../src/sim/blob'), import('../../../src/data/colors'),
      import('../../../src/render/skins/registry'), import('../../../src/render/skins/swing-spring'), import('../../../src/config/constants'),
    ]);
    const steps: Record<typeof LOOSE_STATES[number], [number, number, number][]> = {
      rest: [], 'run-forward': [[12, BLOB_SPEED, 0]], 'run-back': [[12, -BLOB_SPEED, 0]],
      rise: [[4, 0, BLOB_JUMP]], fall: [[12, 0, 8]], hit: [[4, 0, 0]], settled: [[12, BLOB_SPEED, 0], [30, 0, 0]],
    };
    const palette = PALETTES.Orange;
    /** One figure with its feet at (x, y) after the state's ticks. */
    const pose = (paint: CanvasRenderingContext2D, state: typeof LOOSE_STATES[number], skin: ReturnType<typeof resolveSkin>, idx: 0 | 1, scale: number, x: number, y: number) => {
      const facing = idx === 0 ? 1 : -1;
      const s = newSwing();
      if (state === 'hit') kickSwing(s, facing);
      for (const [ticks, dx, dy] of steps[state]) for (let t = 0; t < ticks; t++) stepSwing(s, facing * dx, dy, facing);
      const blob = mkBlob(0, palette.base, palette.shade, ''); blob.y = 0;
      paint.setTransform(scale, 0, 0, scale, x, y);
      drawBlob(paint, blob, idx, { shadow: null, frame: 0, phase: 'menu', face: 'neutral', palette,
        look: { x: facing * 150, y: -70 }, ball: RESTING_BALL,
        skin, ...(state === 'rest' ? {} : { swing: swingAt(s, 1) }) });
    };
    const scarfGrid = sheet('Loose parts · scarf swing, facing right / left');
    const scarf = resolveSkin({ ...DEFAULT_SKIN_REF, parts: [...DEFAULT_SKIN_REF.parts, 'scarf'] });
    for (const state of LOOSE_STATES) {
      const { canvas, paint } = figure(scarfGrid, 'loose', state, 320, 220);
      for (const idx of [0, 1] as const) pose(paint, state, scarf, idx, 1.4, idx === 0 ? 90 : 230, 200);
      paint.setTransform(1, 0, 0, 1, 0, 0);
      drawn(canvas);
    }
    const animalGrid = sheet('Loose parts · animal bodies, facing right / left');
    const animals = LOOSE_ANIMALS.map(id => resolveSkin({ ...DEFAULT_SKIN_REF, parts: [...DEFAULT_SKIN_REF.parts, id] }));
    for (const state of ANIMAL_STATES) {
      const { canvas, paint } = figure(animalGrid, 'loose', `animals-${state}`, 840, 8 + 296 * Math.ceil(animals.length / 7));
      animals.forEach((skin, i) => {
        for (const idx of [0, 1] as const) pose(paint, state, skin, idx, 1.25, 60 + 120 * (i % 7), 138 + 148 * (2 * Math.floor(i / 7) + idx));
      });
      paint.setTransform(1, 0, 0, 1, 0, 0);
      drawn(canvas);
    }
  },
};

export const canvas: LibraryCase[] = [...hudBase, canvasCometBalls, canvasSeasonBalls, canvasSeasonOutfits, canvasSmashShake, canvasBallImpact, canvasReactionBubbles, canvasLooseParts, canvasHudLive, canvasHudMatchPoint, canvasHudResume, canvasInterpolation, canvasArenas, canvasArenaWeeks, canvasArenaEdges, canvasArenaScreens, canvasArenaActors, canvasArenaExtras, canvasVisitors, canvasSeaDistances, canvasDaytimes, canvasCrabs, canvasJellyfish, canvasOctopus, canvasSeasons, canvasBeach, canvasFaces, canvasMonocle, canvasGold, canvasPresentBall, canvasWinter, canvasPatterns, canvasSetThumbnails, canvasSantaBeard, canvasBeards];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = canvas;
