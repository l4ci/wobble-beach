import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { drawBlob } from '../../../src/render/blob';
import { DEFAULT_SKIN_REF } from '../../../src/render/skins/registry';
import { createResultFigures } from '../../../src/ui/components/result-figures';
import type { SkinRef } from '../../../src/config/types';
import type { MatchOverview } from '../../../src/ui/context';

/** Part ids whose file is there; a load of any other part fails until `arrives` names it. */
const parts = vi.hoisted(() => ({ loaded: new Set<string>(), arrives: new Set<string>() }));
vi.mock('../../../src/render/blob', () => ({ drawBlob: vi.fn() }));
vi.mock('../../../src/render/skins/registry', async original => {
  const has = (refs: readonly SkinRef[]) => refs.every(ref => ref.parts.every(id => parts.loaded.has(id)));
  return {
    ...await original<object>(),
    skinPartsLoaded: has,
    loadSkinParts: (refs: readonly SkinRef[]) => {
      for (const id of refs.flatMap(ref => ref.parts)) if (parts.arrives.has(id)) parts.loaded.add(id);
      return has(refs) ? Promise.resolve() : Promise.reject(new Error('chunk failed'));
    },
    resolveSkin: (ref: SkinRef) => {
      if (!has([ref])) throw new Error('not loaded');
      return [ref.id, ...ref.parts].join('+');
    },
  };
});

const match = (left: string, right: string): MatchOverview => ({
  participants: [{ name: 'Lena', color: '#ff7a1a', difficulty: null, skin: { id: 'spiky', parts: [left] } }, { name: 'Tom', color: '#2f8cff', difficulty: null, skin: { id: 'spiky', parts: [right] } }],
  maxSets: 1, speedFactor: 1, custom: false, customRules: null, pointPlayed: true, points: [7, 5], sets: [0, 0],
});
const DEFAULT_LOOK = [DEFAULT_SKIN_REF.id, ...DEFAULT_SKIN_REF.parts].join('+');
const settle = () => new Promise(resolve => setImmediate(resolve));

function board() {
  const canvas = () => {
    const ctx = { clearRect: () => {}, scale: () => {} };
    return { dataset: {} as Record<string, string>, offsetHeight: 100, width: 0, height: 0, getContext: () => ctx, ctx };
  };
  const canvases = [canvas(), canvas()];
  const figures = createResultFigures({ querySelector: (sel: string) => sel === '.board-figures' ? { querySelectorAll: () => canvases } : null } as unknown as HTMLElement);
  /** The look each canvas shows now: the skin of its last draw. */
  const looks = () => canvases.map(c => vi.mocked(drawBlob).mock.calls.filter(call => (call[0] as unknown) === c.ctx).at(-1)?.[3].skin as unknown);
  return { figures, looks, ready: () => canvases.map(c => 'ready' in c.dataset) };
}

beforeEach(() => { vi.mocked(drawBlob).mockClear(); parts.loaded = new Set(['crown', 'cap']); parts.arrives.clear(); vi.stubGlobal('window', { devicePixelRatio: 1 }); });
afterEach(() => vi.unstubAllGlobals());

it('shows a side whose parts do not load in the default look, not blank and not in the last match\'s outfit', async () => {
  const b = board();
  b.figures(match('crown', 'cap'), 0, true); await settle();
  expect(b.looks()).toEqual(['spiky+crown', 'spiky+cap']);
  b.figures(match('crown', 'sombrero'), 0, true); await settle();
  expect(b.looks()).toEqual(['spiky+crown', DEFAULT_LOOK]);
  expect(b.ready()).toEqual([true, false]);
});
it('shows the outfit on the first frame after another load brought its parts', async () => {
  const b = board();
  b.figures(match('crown', 'sombrero'), 0, true); await settle();
  parts.loaded.add('sombrero');
  b.figures(match('crown', 'sombrero'), 0, true); await settle();
  expect(b.looks()).toEqual(['spiky+crown', 'spiky+sombrero']);
  expect(b.ready()).toEqual([true, true]);
});
it('shows the outfit when its own load ends, without another frame', async () => {
  parts.arrives.add('sombrero'); parts.loaded.delete('sombrero');
  const b = board();
  b.figures(match('crown', 'sombrero'), 0, true); await settle();
  expect(b.looks()).toEqual(['spiky+crown', 'spiky+sombrero']);
});
