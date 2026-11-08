import type { LibraryCase } from '../types';

export const canvas: LibraryCase[] = [{
  id: 'canvas-hud', title: 'Canvas · settled HUD / set diamonds / accessible mirror', group: 'Canvas',
  description: 'A settled production drawFrame() scene with drawHUD(), its drawSetDiamonds() row and mountMatchStatus() accessibility mirror. Score shake and announcement timers are absent. No simulation or network session runs.',
  sources: [
    { file: 'src/render/draw.ts', symbol: 'drawFrame' },
    { file: 'src/render/hud.ts', symbol: 'drawHUD' },
    { file: 'src/render/set-diamonds.ts', symbol: 'drawSetDiamonds' },
    { file: 'src/ui/components/match-status.ts', symbol: 'mountMatchStatus', selector: '[aria-live=polite]' },
  ],
  owners: ['gameplay'], states: ['settled-score', 'completed-and-unplayed-sets', 'accessibility-description'],
  capabilities: 'Frozen scene, seeded visual RNG, actual browser canvas and resize. No live match, sensors, or transport.',
  async mount(fixture) {
    const [{ drawFrame }, { createSandTexture }, { createHud }, { newMatchState }, { seededRng },
      { resize, view }, { resolveSkin, DEFAULT_SKIN_REF }, { BALL_STYLES }, { mountMatchStatus },
      { mountAppControls }, { settingsFixture }] = await Promise.all([
      import('../../../src/render/draw'), import('../../../src/render/background'), import('../../../src/game/hud-state'),
      import('../../../src/sim/match'), import('../../../src/sim/rng'), import('../../../src/render/view'),
      import('../../../src/render/skins/registry'), import('../../../src/render/ball-styles'),
      import('../../../src/ui/components/match-status'), import('../../../src/ui/components/app-controls'), import('../fixtures'),
    ]);
    const { ctx } = settingsFixture(fixture, 'default');
    const toolbar = mountAppControls(document.body, ctx); toolbar.update({ visible: true });
    document.getElementById('menu')!.classList.add('hidden');
    const target = document.getElementById('c');
    if (!(target instanceof HTMLCanvasElement)) throw new Error('Production scaffold is missing canvas #c');
    target.setAttribute('aria-label', 'Wobble Beach · fixture HUD');
    const paint = target.getContext('2d');
    if (!paint) throw new Error('2D canvas is unavailable');
    const match = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#82bfff']], ['Ada', 'Bo']);
    match.phase = 'play'; match.frame = 240; match.score = [8, 6]; match.sets = [1, 1]; match.setScores = [[15, 9], [11, 15]];
    const skin = resolveSkin(DEFAULT_SKIN_REF);
    const scene: import('../../../src/render/draw').Scene = {
      match, view, hud: createHud(), names: ['Ada', 'Bo'], levels: [4, 7], countries: ['DE', 'GB'],
      showLevel: true, streak: undefined, rng: seededRng(490), compactDesktop: false,
      rules: { mode: '2p', ballR: 28, sets: 3, twoHumans: true, levelName: '', level: 1, maxTouches: 3 },
      fx: { gimmicks: false, clouds: false, sun: true, sea: true, shadows: true, particles: false, fps: false },
      decor: { particles: [], confetti: [], puffs: [], ripples: [], flagFlapT: [0, 0], sunFlash: 0, gimmicks: [], clouds: [], glitter: [], sandTex: createSandTexture(seededRng(490)) },
      ballStyle: BALL_STYLES[14], look: { x: 400, y: 250 }, faces: ['neutral', 'neutral'], skins: [skin, skin], daytime: 'noon',
    };
    mountMatchStatus(target, () => ({ identity: 1, active: true, maxSets: 3, score: match.score, sets: match.sets, setScores: match.setScores, names: scene.names }));
    const render = () => { resize(target); scene.hudObstruction = toolbar.bounds(); drawFrame(paint, scene); };
    render();
    window.addEventListener('resize', render);
    // A native ResizeObserver delivers separately from fake clocks and may adjust toolbar bounds.
    const observer = new ResizeObserver(render); observer.observe(document.body);
    requestAnimationFrame(render);
  },
}];
