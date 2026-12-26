import { createFxState } from '../../../src/fx/state';
import { expect, it } from 'vitest';
import { CUSTOM_DEFAULT, QUICK_RULES } from '../../../src/config/rules';
import { createAppState } from '../../../src/game/state';
import { applySettings, collectSettings } from '../../../src/game/settings-store';
import { matchConfig } from '../../../src/game/session';
import { decodeSettings, defaultSettings, encodeSettings } from '../../../src/storage/settings-codec';
import { pointFor } from '../../../src/sim/rules';
import type { SimEvent } from '../../../src/sim/events';
import { configFromRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';

it.each(['bot', 'tournament', '2p'] as const)('regular Bo5 survives saved settings into the actual %s config', mode => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  applySettings(app, decodeSettings(JSON.stringify({ mode, setsMode: 5 }), defaultSettings()), { muted: false, volume: 10, ambienceVolume: 10, uiVolume: 10, musicVolume: 10 });
  const saved = decodeSettings(encodeSettings(collectSettings(app, { muted: false, volume: 10, ambienceVolume: 10, uiVolume: 10, musicVolume: 10 })), defaultSettings());
  console.log(`MEASURE ${mode} saved regular Bo5=${saved.setsMode}, effective sets=${matchConfig(app).sets}`);
  expect(saved.setsMode).toBe(5);
  expect(app.session.custom.on).toBe(false);
  expect(matchConfig(app)).toMatchObject({ sets: 5, targetScore: 15, deuce: true });
});

it.each([[0, 0, 0], [0, 0, 1, 1, 0], [1, 1, 0, 0, 1]] as const)('regular Bo5 ends only at three wins: %j', (...winners) => {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.setsMode = 5;
  const cfg = matchConfig(app), m = app.session.match, events: SimEvent[] = [];
  for (const [index, winner] of winners.entries()) {
    m.score = winner === 0 ? [14, 0] : [0, 14]; m.phase = 'play';
    pointFor(m, winner, cfg, events, 'ground');
    expect(m.phase).toBe(index === winners.length - 1 ? 'over' : 'setend');
    expect(events.filter(e => e.kind === 'gameOver')).toHaveLength(index === winners.length - 1 ? 1 : 0);
  }
  console.log(`MEASURE regular Bo5: winner sets=${Math.max(...m.sets)}, completed rows=${m.setScores.length}`);
  expect(Math.max(...m.sets)).toBe(3);
  expect(m.setScores).toHaveLength(winners.length);
});

it('leaves Quick Match defaults and independent Custom Bo5 unchanged', () => {
  expect(QUICK_RULES).toEqual({ mode: 'online', turbo: false, setsMode: 1, custom: CUSTOM_DEFAULT });
  expect(configFromRules(QUICK_RULES)).toMatchObject({ sets: 1, targetScore: 15 });
  expect(configFromRules({ ...QUICK_RULES, custom: { ...CUSTOM_DEFAULT, on: true, sets: 5, points: 21 } })).toMatchObject({ sets: 5, targetScore: 21 });
});
