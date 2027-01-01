import { afterEach, expect, it, vi } from 'vitest';
import { fakeDom } from './fake-dom';
import { mountQuests, type QuestsPorts } from '../../../src/ui/screens/quests';
import type { QuestEvent, QuestUi } from '../../../src/ui/contracts/quests';
import { refreshToasts, toast } from '../../../src/ui/components/toast';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn(), refreshToasts: vi.fn() }));

function fixture() {
  const dom = fakeDom();
  const el = dom.get('m-quests-screen');
  el.hidden = true;
  el.querySelector = () => null;
  Object.assign(dom.get('quest-content'), { id: 'quest-content' });
  dom.get('m-title').textContent = 'Wobble Beach';
  const listeners: Parameters<QuestUi['subscribe']>[0][] = [];
  const view = vi.fn(() => ({ state: null, status: 'saved' as const, pendingReceiptIds: [] }));
  const claim = vi.fn(() => Promise.resolve(5));
  const subscribe = vi.fn((listener: Parameters<QuestUi['subscribe']>[0]) => {
    listeners.push(listener);
    return () => {};
  });
  const profile = { id: 'p1', name: 'Ada', color: 'Orange', skin: { id: 'bumps', parts: [] } };
  let sides = true;
  const title = vi.fn(), to = vi.fn();
  const features = { quests: true };
  const ctx = {
    session: { profile, profiles: [profile] },
    query: { features, profileAt: () => sides ? profile : null },
    router: { show: () => { el.hidden = false; } }, home: { title, to },
    quests: { view, subscribe, claim },
  } as unknown as QuestsPorts;
  const back = vi.fn();
  const handle = mountQuests(dom.root, ctx, back);
  const opener = { isConnected: true, focus: vi.fn() };
  return { to, disableQuests: () => { features.quests = false; }, noSides: () => { sides = false; }, dom, el, handle, opener, back, title, view, subscribe, claim, update: () => listeners.forEach(listener => listener()), emit: (event: QuestEvent) => listeners.forEach(listener => listener(event)) };
}
afterEach(() => vi.unstubAllGlobals());

it('reads the quest view for the opening tab, the tab numbers and the list only', () => {
  const f = fixture();
  f.handle.open('menu', f.opener as unknown as HTMLElement);
  expect(f.subscribe).toHaveBeenCalledOnce();
  expect(f.view).toHaveBeenCalledTimes(3);
  f.view.mockClear();
  f.update();
  expect(f.view).toHaveBeenCalledTimes(2);
});

it('a route back focuses the last opener, or the entry when the opener took no focus', () => {
  const f = fixture(), entry = { focus: vi.fn() }, doc = document as unknown as { activeElement: unknown };
  f.handle.open('menu', f.opener as unknown as HTMLElement);
  f.handle.leave();
  f.opener.focus.mockImplementation(() => { doc.activeElement = f.opener; });
  f.handle.focusOpener(entry as unknown as HTMLElement);
  expect(entry.focus).not.toHaveBeenCalled();
  doc.activeElement = null; f.opener.focus.mockImplementation(() => {});   // hidden: the browser refuses the focus
  f.handle.focusOpener(entry as unknown as HTMLElement);
  expect(entry.focus).toHaveBeenCalledOnce();
});

it('leave restores the home title and clears a stale opener without navigating back', () => {
  const f = fixture();
  f.handle.open('pause', f.opener as unknown as HTMLElement);
  expect(f.dom.get('m-title').textContent).toBe('Ziele');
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

it('a quest toast shows the icon of that quest (#1715)', () => {
  const f = fixture();
  vi.mocked(toast).mockClear();
  f.emit({ kind: 'ready', profileId: 'p1', gold: 5, instanceIds: ['d-1'], typeIds: ['D09'] });
  f.emit({ kind: 'credit', profileId: 'p1', gold: 5, instanceIds: ['d-2'], typeIds: ['D02'] });
  expect(vi.mocked(toast).mock.calls.map(([msg]) => typeof msg === 'string' ? msg : 'gain' in msg ? msg.gain : msg.notice))
    .toEqual(['quest:wins', 'quest:points']);
});

it('the action of a finished-quest toast claims its gold; the paid toast only closes (#2162 AC-3, #2646)', async () => {
  const f = fixture();
  vi.mocked(toast).mockClear();
  f.emit({ kind: 'ready', profileId: 'p1', gold: 15, instanceIds: ['d-1', 'w-2'], typeIds: ['D09', 'W01'] });
  f.emit({ kind: 'credit', profileId: 'p1', gold: 5, instanceIds: ['d-3'], typeIds: ['D02'] });
  const [ready, credit] = vi.mocked(toast).mock.calls.map(([msg]) => msg as Exclude<typeof msg, string>);
  // Showing the toast claims nothing: the claim waits for the toast's own button.
  expect(f.claim).not.toHaveBeenCalled();
  expect(ready!.action?.label).toBeTruthy();
  ready!.action?.run();
  // One after the other (#3256): a second command of a profile would be refused as busy.
  await vi.waitFor(() => expect(f.claim.mock.calls).toEqual([['p1', 'd-1'], ['p1', 'w-2']]));
  expect(credit!.action).toBeUndefined();
});

// Metadata follows event semantics, rather than a quest's icon or translated gold amount.
it('groups quest gains by event kind and profile with their raw gold amounts (#2305)', () => {
  const f = fixture(); vi.mocked(toast).mockClear();
  f.emit({ kind: 'ready', profileId: 'p1', gold: 15, instanceIds: ['d-1'], typeIds: ['D09'] });
  f.emit({ kind: 'credit', profileId: 'p1', gold: 5, instanceIds: ['d-2'], typeIds: ['D02'] });
  const messages = vi.mocked(toast).mock.calls.map(([msg]) => msg);
  expect(messages).toMatchObject([{ merge: { kind: 'quest-ready:p1', amount: 15 } }, { merge: { kind: 'gold-credit:p1', amount: 5 } }]);
});

it('leaves other visible notices to the toast queue when quests are disabled (#2305)', () => {
  vi.mocked(refreshToasts).mockClear();
  const f = fixture(); vi.mocked(toast).mockClear();
  f.emit({ kind: 'credit', profileId: 'p1', gold: 5, instanceIds: ['d-1'], typeIds: ['D02'] });
  const message = vi.mocked(toast).mock.calls[0]![0];
  const title = typeof message === 'string' ? message : message.title;
  const stack = f.dom.get('toast');
  stack.textContent = `${title} · Connection lost`;
  stack.classList.add('show');
  f.disableQuests();
  f.handle.render();
  expect(stack.classList.contains('show')).toBe(true);
  expect(refreshToasts).toHaveBeenCalledOnce();
  expect(typeof message === 'string' ? true : message.show?.()).toBe(false);
});

it('"Play now" leaves Goals for the Play panel, and a paused match has no such button (#3255)', () => {
  const f = fixture(), play = f.dom.get('quest-play');
  f.handle.open('pause', f.opener as unknown as HTMLElement);
  expect(play.hidden).toBe(true);
  expect(f.dom.get('goals-foot').hidden).toBe(true);
  f.handle.leave();
  f.el.hidden = true;
  f.handle.open('menu', f.opener as unknown as HTMLElement);
  expect(play.hidden).toBe(false);
  play.fire('click');
  expect(f.to).toHaveBeenCalledWith('m-sub');
});
