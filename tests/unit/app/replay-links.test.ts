import { expect, it, vi } from 'vitest';
import { bindReplayLinks } from '../../../src/app/replay-links';
import type { ReplayDoc } from '../../../src/storage/replay-codec';

it('consumes on load and hashchange, opens verified docs, and sends gone links to the main menu', async () => {
  const page = { href: 'https://wobble-beach.gg/#replay=first' };
  const history = { replaceState: vi.fn((_state, _unused, url) => { page.href = new URL(url, page.href).href; }) };
  const target = new EventTarget();
  const doc = { id: 'doc' } as ReplayDoc;
  const openShared = vi.fn().mockResolvedValue(doc), open = vi.fn();
  const router = { show: vi.fn() }, notify = vi.fn(), prepare = vi.fn();
  const initial = bindReplayLinks({ page, history, events: target, openShared, open, prepare, router, notify });
  expect(page.href).toBe('https://wobble-beach.gg/');
  expect(openShared).not.toHaveBeenCalled(); // Boot opens the menu before the captured replay.
  expect(initial()).toBe(true);
  await vi.waitFor(() => expect(open).toHaveBeenCalledExactlyOnceWith(doc));
  page.href = 'https://wobble-beach.gg/#replay=second';
  target.dispatchEvent(new Event('hashchange'));
  await vi.waitFor(() => expect(openShared).toHaveBeenLastCalledWith('second'));
  expect(page.href).toBe('https://wobble-beach.gg/');
  openShared.mockResolvedValueOnce('gone');
  page.href = 'https://wobble-beach.gg/#replay=expired'; target.dispatchEvent(new Event('hashchange'));
  await vi.waitFor(() => expect(notify).toHaveBeenLastCalledWith('screens.replays.gone'));
  expect(router.show).toHaveBeenLastCalledWith('m-step1');
  const calls = openShared.mock.calls.length;
  page.href = 'https://wobble-beach.gg/#account-token=login'; target.dispatchEvent(new Event('hashchange'));
  expect(openShared).toHaveBeenCalledTimes(calls);
  expect(page.href).toContain('account-token=login');
});

it('ignores an older share response after a newer link arrives', async () => {
  const page = { href: 'https://wobble-beach.gg/' }, events = new EventTarget();
  let finish!: (doc: ReplayDoc) => void;
  const openShared = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce('gone');
  const open = vi.fn(), router = { show: vi.fn() }, notify = vi.fn();
  bindReplayLinks({ page, history: { replaceState: vi.fn() }, events, openShared, open, prepare: vi.fn(), router, notify });
  page.href += '#replay=old'; events.dispatchEvent(new Event('hashchange'));
  page.href = 'https://wobble-beach.gg/#replay=new'; events.dispatchEvent(new Event('hashchange'));
  await vi.waitFor(() => expect(notify).toHaveBeenLastCalledWith('screens.replays.gone'));
  finish({ id: 'old' } as ReplayDoc); await Promise.resolve();
  expect(open).not.toHaveBeenCalled();
});
