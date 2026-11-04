import { afterEach, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { setLang } from '../../../src/i18n';
import { drawHUD, type HudScene } from '../../../src/render/hud';
import { view } from '../../../src/render/view';
import { seededRng } from '../../../src/sim/rng';

afterEach(() => setLang('de'));

it.each(['de', 'en'] as const)('shows the fifth set during play and at the completed Bo5 result (%s)', lang => {
  setLang(lang);
  const app = createAppState({ rng: seededRng(1), ballStyleCount: 6 });
  const match = app.session.match;
  const fillText = vi.fn();
  const ctx = new Proxy({ font: '', fillText, measureText: () => ({ width: 20 }) }, {
    get: (target, key) => key in target ? target[key as keyof typeof target] : () => {},
  }) as unknown as CanvasRenderingContext2D;
  const scene: HudScene = {
    view, match, hud: app.session.hud, names: ['A', 'B'], levels: [null, null], streak: undefined, rng: seededRng(1),
    rules: { mode: '2p', ballR: 28, sets: 5, twoHumans: true, levelName: '' },
  };
  for (const phase of ['play', 'over'] as const) {
    match.phase = phase; match.sets = phase === 'play' ? [2, 2] : [3, 2];
    fillText.mockClear(); drawHUD(ctx, scene);
    const labels = fillText.mock.calls.map(call => call[0]);
    expect(labels).toContain(lang === 'de' ? `SATZ 5 · SÄTZE ${match.sets[0]} : 2` : `SET 5 · SETS ${match.sets[0]} : 2`);
    expect(labels.some(label => /(?:SET|SATZ) 6/.test(label))).toBe(false);
  }
});
