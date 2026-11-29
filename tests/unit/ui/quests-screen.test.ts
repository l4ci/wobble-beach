import { afterEach, expect, it, vi } from 'vitest';
import { fakeDom } from './fake-dom';
import { mountQuests, type QuestsPorts } from '../../../src/ui/screens/quests';
import type { QuestUi } from '../../../src/ui/contracts/quests';

function fixture() {
  const dom = fakeDom();
  const el = dom.get('m-quests-screen');
  el.hidden = true;
  el.querySelector = () => null;
  Object.assign(dom.get('quest-content'), { id: 'quest-content' });
  dom.get('m-title').textContent = 'Wobble Beach';
  const listeners: Parameters<QuestUi['subscribe']>[0][] = [];
  const view = vi.fn(() => ({ state: null, status: 'saved' as const, pendingReceiptIds: [] }));
  const subscribe = vi.fn((listener: Parameters<QuestUi['subscribe']>[0]) => {
    listeners.push(listener);
    return () => {};
  });
  const profile = { id: 'p1', name: 'Ada' };
  let sides = true;
  const title = vi.fn();
  const ctx = {
    session: { profile, profiles: [profile] },
    query: { features: { quests: true }, profileAt: () => sides ? profile : null },
    router: { show: () => { el.hidden = false; } }, home: { title },
    quests: { view, subscribe },
  } as unknown as QuestsPorts;
  const back = vi.fn();
  const handle = mountQuests(dom.root, ctx, back);
  const opener = { isConnected: true, focus: vi.fn() };
  return { noSides: () => { sides = false; }, dom, el, handle, opener, back, title, view, subscribe, update: () => listeners.forEach(listener => listener()) };
}
afterEach(() => vi.unstubAllGlobals());

it('reads the embedded quest view once when opening and once per live update', () => {
  const f = fixture();
  f.handle.open('menu', f.opener as unknown as HTMLElement);
  expect(f.subscribe).toHaveBeenCalledOnce();
  expect(f.view).toHaveBeenCalledOnce();
  f.view.mockClear();
  f.update();
  expect(f.view).toHaveBeenCalledOnce();
});

it('leave restores the home title and clears a stale opener without navigating back', () => {
  const f = fixture();
  f.handle.open('pause', f.opener as unknown as HTMLElement);
  expect(f.dom.get('m-title').textContent).toBe('Quests');
  expect(f.handle).toHaveProperty('leave', expect.any(Function));
  f.handle.leave();
  expect(f.title).toHaveBeenCalledOnce();
  // A later Close after an external route switch must not resurrect the old pause origin.
  f.el.hidden = false;
  f.handle.close();
  expect(f.back).not.toHaveBeenCalled();
  expect(f.opener.focus).not.toHaveBeenCalled();
});

it('falls back to the active profile when the match has no profile on either side', () => {
  const f = fixture();
  f.noSides();
  f.handle.open('pause', f.opener as unknown as HTMLElement);
  expect(f.view).toHaveBeenCalledWith('p1');
});
