/** #2817: the finished tournament shows the placed players' wobbles on the podium, in the look their matches showed. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SkinRef } from '../../../src/config/types';
import { COLORS } from '../../../src/data/colors';
import { drawResultWobble } from '../../../src/render/skins/item-image';
import { seededRng } from '../../../src/sim/rng';
import { podium } from '../../../src/tournament/bracket';
import { newPlayerStats, newTournament } from '../../../src/tournament/model';
import { nextMatch, recordResult, startRun } from '../../../src/tournament/run';
import { mountTournamentOverlay, type TournamentOverlayPorts } from '../../../src/ui/screens/tournament-overlay';
import { fakeDom } from './fake-dom';

vi.mock('../../../src/ui/device', () => ({ menuBtn: { classList: { remove: () => {} } } }));
vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n: () => {} }));
vi.mock('../../../src/ui/components/input-selection', () => ({ deviceSelectionChips: () => {} }));
vi.mock('../../../src/audio/reward-sounds', () => ({ rewardSound: () => {} }));
vi.mock('../../../src/render/skins/item-image', () => ({ drawResultWobble: vi.fn() }));
/** Part ids whose file is there; a load brings the rest when `arrives` is set, else it fails. */
const parts = vi.hoisted(() => ({ missing: new Set<string>(), arrives: false }));
vi.mock('../../../src/render/skins/registry', () => {
  const has = (refs: readonly SkinRef[]) => refs.every(ref => ref.parts.every(id => !parts.missing.has(id)));
  return {
    skinPartsLoaded: has,
    loadSkinParts: () => { if (parts.arrives) parts.missing.clear(); return parts.arrives ? Promise.resolve() : Promise.reject(new Error('chunk failed')); },
  };
});
const draw = vi.mocked(drawResultWobble);
const settle = () => new Promise(resolve => setImmediate(resolve));

const NAMES = ['Ann', 'Ben', 'Cleo', 'Dan'], WEAR: Record<string, SkinRef> = {
  'p-Ann': { id: 'spiky', parts: ['crown'] }, 'p-Ben': { id: 'bumps', parts: ['cap'] }, 'p-Cleo': { id: 'spiky', parts: ['tophat'] },
};
/** A finished run of `count` players; Dan plays as a guest without a profile. */
function finished(count: number, skins = true) {
  const canvases: { dataset: Record<string, string>; offsetHeight: number }[] = [];
  const resized: (() => void)[] = [];
  vi.stubGlobal('window', { devicePixelRatio: 1 });
  vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { resized.push(cb); } observe() {} disconnect() {} });
  let html = '', built = 0;
  const dom = fakeDom({ extend: id => id !== 't-podium' ? {} : {
    get innerHTML() { return html; },
    /** A new podium starts the winner's hops again. */
    set innerHTML(value: string) { html = value; if (value) built++; },
    querySelectorAll(this: { innerHTML: string }) {
      const wanted = this.innerHTML.split('<canvas').length - 1;
      while (canvases.length < wanted) canvases.push({ dataset: {}, offsetHeight: 100 - 10 * canvases.length });
      return canvases.slice(0, wanted);
    },
  } });
  dom.get('t-abort-box').hidden = true;
  const tour = newTournament('single');
  tour.players = NAMES.slice(0, count).map((name, i) => ({ name, color: (['Orange', 'Blau', 'Rot', 'Pink'] as const)[i], device: i % 2 ? 'arrows' : 'wasd', profileId: name === 'Dan' ? null : `p-${name}`, stats: newPlayerStats() }));
  const play = () => { while (nextMatch(tour)) recordResult(tour, { winIdx: 0, score: [15, 9], points: [15, 9], sets: [1, 0], setsMode: 1, stats: { longest: 1, rally: 0, smashes: [0, 0], faults: [0, 0], touches: [0, 0] } } as unknown as Parameters<typeof recordResult>[1]); };
  startRun(tour, seededRng(1)); play();
  const ctx = {
    hasFine: true, hasCoarse: false, hasTilt: false, hasGamepadApi: false, padClaim: { fallback: () => null, state: () => ({ needed: false, sides: [null, null] }), claim: () => () => {} }, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }),
    router: { show: vi.fn(), hide: vi.fn() }, actions: {},
    query: { profileById: (id: string | null) => id ? { skin: WEAR[id] } : null, tiltDenied: false, features: { skins } }, session: { tour },
  } as unknown as TournamentOverlayPorts;
  const screen = mountTournamentOverlay(ctx);
  screen.show();
  const layout = () => resized.at(-1)?.();
  layout();
  const { first, second, third } = podium(tour);
  const rematch = () => { startRun(tour, seededRng(1)); screen.render(); play(); screen.render(); };
  return { html, canvases, layout, rematch, repaint: () => screen.render(), built: () => built, placed: [first, second, third].filter(p => p !== null).map(p => tour.players[p]) };
}

beforeEach(() => { draw.mockClear(); parts.missing.clear(); parts.arrives = false; });
afterEach(() => vi.unstubAllGlobals());

describe('tournament podium figures', () => {
  it('draws first, second and third in their match colour and outfit, the winner cheering', () => {
    const { placed } = finished(4);
    expect(placed).toHaveLength(3);
    expect(draw.mock.calls.map(c => c[1])).toEqual(placed.map((p, i) => ({
      skin: p.profileId ? WEAR[p.profileId] : { id: 'bumps', parts: [] }, fill: COLORS[p.color][0],
      face: i === 0 ? 'cheer' : 'neutral', side: i === 2 ? 1 : 0, colorEffects: true,
    })));
  });
  it('shows two steps when nobody came third', () => {
    const { html } = finished(2);
    expect(html.match(/class="pod p\d"/g)).toEqual(['class="pod p1"', 'class="pod p2"']);
    expect(draw).toHaveBeenCalledTimes(2);
  });
  it('shows the default look in Purist mode, as the court does', () => {
    finished(4, false);
    expect(draw.mock.calls.map(c => [c[1].skin, c[1].colorEffects])).toEqual(Array(3).fill([{ id: 'bumps', parts: [] }, false]));
  });
  it('keeps the podium on a repaint, so the winner hops once per finished run', () => {
    const run = finished(4);
    run.repaint(); run.repaint();
    expect(run.built()).toBe(1);
    run.rematch();
    expect(run.built()).toBe(2);
  });
  it('draws again at the new size when the layout changes', () => {
    const run = finished(2);
    expect(draw.mock.calls.map(c => c[2])).toEqual([100, 90]);
    run.canvases[0]!.offsetHeight = 60;
    run.layout();
    expect(draw.mock.calls.slice(2).map(c => c[2])).toEqual([60, 90]);
  });
  it('draws an outfit again when its parts arrive after the board', async () => {
    parts.missing.add('crown'); parts.arrives = true;
    const { canvases } = finished(2);
    await settle();
    expect(draw.mock.calls.filter(c => c[1].skin.parts[0] === 'crown')).toHaveLength(2);
    expect(canvases.every(c => 'ready' in c.dataset)).toBe(true);
  });
});
