import { afterEach, expect, it, vi } from 'vitest';
import { screenMeta } from '../../../src/config/screens';
import { mountOnlineLobby, type OnlineLobbyPorts } from '../../../src/ui/screens/online-lobby';
import { elementDom } from './fake-dom';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));

afterEach(() => vi.unstubAllGlobals());

function mount(onShown = vi.fn()) {
  const { root, get, markup } = elementDom({ ids: ['m-title', 'm-sub'] });
  const show = vi.fn(), to = vi.fn();
  const handle = mountOnlineLobby(root, {
    router: { show, onShown }, home: { to }, actions: { online: { host: vi.fn(), join: vi.fn() } },
    screens: { onlineStatus: { open: vi.fn() } }, session: { profile: null, purist: false },
  } as unknown as OnlineLobbyPorts);
  return { handle, get, markup: markup(), show, to };
}

it('uses the registered back action for the board X and returns to Play', () => {
  const { get, markup, show, to } = mount();
  expect(markup).toContain(`id="${screenMeta('m-online').backButton}" class="pclose"`);
  expect(markup).toContain('class="cv menu-style"');
  expect(markup).not.toContain('class="back btn"');
  get(screenMeta('m-online').backButton!).click();
  expect(to).toHaveBeenCalledExactlyOnceWith('m-sub');
  expect(show).not.toHaveBeenCalled();
});

it('does not join on the Enter that commits an IME composition', () => {
  const { get } = mount();
  const code = get('ol-code'), join = get('ol-join');
  join.disabled = false;
  const click = vi.spyOn(join, 'click');
  code.listeners.get('keydown')!({ key: 'Enter', isComposing: true });
  expect(click).not.toHaveBeenCalled();
  code.listeners.get('keydown')!({ key: 'Enter', isComposing: false });
  expect(click).toHaveBeenCalledOnce();
});

it('opens "Enter code" for a link and starts the next visit from Home or Play on "Create room" (#3257)', () => {
  const onShown = vi.fn();
  const { handle, get } = mount(onShown);
  const shown = (id: string): void => { for (const [fn] of onShown.mock.calls) fn(id); handle.render(); };
  handle.showJoin();
  expect([get('ol-create-card').hidden, get('ol-join-card').hidden]).toEqual([true, false]);
  shown('m-online-status');
  shown('m-settings');
  expect(get('ol-join-card').hidden, 'back from a room or from Settings').toBe(false);
  shown('m-sub');
  expect([get('ol-create-card').hidden, get('ol-join-card').hidden]).toEqual([false, true]);
});
