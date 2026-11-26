import { BALL_STYLES } from '../../../src/render/ball-styles';
import { createFxState } from '../../../src/fx/state';
import { afterEach, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { setLang } from '../../../src/i18n';
import { drawHUD, type HudScene } from '../../../src/render/hud';
import { view } from '../../../src/render/view';
import { seededRng } from '../../../src/sim/rng';
import { setHistory } from '../../../src/sim/set-history';

afterEach(() => setLang('de'));

// #298 (Best of 5) pinned that the HUD never shows a phantom sixth set. Since #286 the
// set progress is drawn as diamonds instead of the "SATZ n · SÄTZE a : b" line, so the
// same guarantee is asserted on the diamond slots: five slots, the fifth filled only once
// the deciding set is won, and no set label or extra slot beyond the series length.
it.each(['de', 'en'] as const)('shows exactly five set slots during play and at the completed Bo5 result (%s)', lang => {
  setLang(lang);
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const match = app.session.match;
  const fillText = vi.fn();
  const ctx = new Proxy({ font: '', fillText, measureText: () => ({ width: 20 }) }, {
    get: (target, key) => key in target ? target[key as keyof typeof target] : () => {},
  }) as unknown as CanvasRenderingContext2D;
  const scene: HudScene = { ballStyle: BALL_STYLES['ball:logo'],
    view, match, hud: app.session.hud, names: ['A', 'B'], levels: [null, null], countries: [null, null], showLevel: true, streak: undefined, rng: seededRng(1),
    rules: { mode: '2p', ballR: 28, sets: 5, twoHumans: true, levelName: '', level: 1 },
  };
  const four: [number, number][] = [[15, 9], [9, 15], [15, 11], [12, 15]];
  for (const phase of ['play', 'over'] as const) {
    match.phase = phase;
    match.sets = phase === 'play' ? [2, 2] : [3, 2];
    match.setScores = phase === 'play' ? four : [...four, [15, 13]];
    const slots = setHistory(scene.rules.sets, match.setScores);
    expect(slots).toHaveLength(5);
    expect(slots[4]).toBe(phase === 'play' ? null : 0);
    fillText.mockClear(); drawHUD(ctx, scene);
    const labels = fillText.mock.calls.map(call => String(call[0]));
    expect(labels.some(label => /(?:SET|SATZ) [0-9]/.test(label))).toBe(false);
  }
});
