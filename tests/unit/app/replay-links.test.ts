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

function unified(page = { href: 'https://wobble-beach.gg/' }, prepare = vi.fn<() => void | boolean | Promise<void | boolean>>()) {
  const history = { state: { wbNav: { v: 1, index: 4 } }, replaceState: vi.fn((_state, _unused, url) => { page.href = new URL(url, page.href).href; }) };
  const openShared = vi.fn().mockResolvedValue({ id: 'shared' } as ReplayDoc);
  const open = vi.fn(), router = { show: vi.fn() }, notify = vi.fn();
  const start = bindReplayLinks({ page, history, events: new EventTarget(), openShared, open, prepare, router, notify });
  expect(start).toHaveProperty('intake');
  expect(start).toHaveProperty('cancel');
  const links = start as typeof start & { intake(): boolean; cancel(): void };
  return { page, history, links, openShared, open, prepare, router, notify };
}

it('URL navigation explicitly intakes replay fragments without installing a competing listener', async () => {
  const f = unified();
  expect(() => bindReplayLinks({ page: f.page, history: f.history, openShared: f.openShared, open: f.open, prepare: f.prepare, router: f.router, notify: f.notify })).not.toThrow();
  expect(f.links.intake()).toBe(false);
  f.page.href = 'https://wobble-beach.gg/en/?room=K7QD#replay=current';
  expect(f.links.intake()).toBe(true);
  expect(f.openShared).toHaveBeenCalledExactlyOnceWith('current');
  expect(f.page.href).toBe('https://wobble-beach.gg/en/?room=K7QD');
  expect(f.links.intake()).toBe(false);
  await Promise.resolve();
  expect(f.open).toHaveBeenCalledTimes(1);
});

it('URL navigation cancellation retains the captured initial replay until account precedence resolves', async () => {
  const f = unified({ href: 'https://wobble-beach.gg/#replay=initial' });
  f.links.cancel();
  expect(f.openShared).not.toHaveBeenCalled();
  expect(f.links()).toBe(true);
  expect(f.links()).toBe(false);
  await Promise.resolve();
  expect(f.openShared).toHaveBeenCalledExactlyOnceWith('initial');
  expect(f.open).toHaveBeenCalledTimes(1);
});

it('URL navigation cancellation suppresses a loaded replay and stale failures', async () => {
  for (const reject of [false, true]) {
    const f = unified(); let resolve!: (doc: ReplayDoc) => void, fail!: () => void;
    f.openShared.mockImplementationOnce(() => new Promise((yes, no) => { resolve = yes; fail = () => no(new Error('late')); }));
    f.page.href += '#replay=old'; f.links.intake(); f.links.cancel();
    if (reject) fail(); else resolve({ id: 'old' } as ReplayDoc);
    await Promise.resolve();
    expect(f.open).not.toHaveBeenCalled();
    expect(f.router.show).not.toHaveBeenCalled();
    expect(f.notify).not.toHaveBeenCalled();
  }
});

it('URL navigation awaits asynchronous preparation and aborts before fetching when declined or canceled', async () => {
  for (const outcome of ['accept', 'decline', 'cancel'] as const) {
    let finish!: (ready: boolean) => void;
    const prepare = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
    const f = unified(undefined, prepare);
    f.page.href += '#replay=prepared'; expect(f.links.intake()).toBe(true);
    expect(f.openShared).not.toHaveBeenCalled();
    if (outcome === 'cancel') f.links.cancel();
    finish(outcome !== 'decline'); await Promise.resolve(); await Promise.resolve();
    expect(f.openShared).toHaveBeenCalledTimes(outcome === 'accept' ? 1 : 0);
    expect(f.open).toHaveBeenCalledTimes(outcome === 'accept' ? 1 : 0);
  }
});

it('URL navigation honors synchronous preparation refusal without a fetch', () => {
  const f = unified(undefined, vi.fn(() => false));
  f.page.href += '#replay=declined'; expect(f.links.intake()).toBe(true);
  expect(f.openShared).not.toHaveBeenCalled();
});

it('URL navigation captures a combined account replay without fetching until the account return', async () => {
  const f = unified(); let finish!: (doc: ReplayDoc) => void;
  f.openShared.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  f.page.href += '#replay=old'; f.links.intake();
  expect(f.links).toHaveProperty('capture');
  const capture = (f.links as typeof f.links & { capture(): boolean }).capture;
  f.page.href = 'https://wobble-beach.gg/en/?room=K7QD#replay=retained&account-token=login';
  expect(capture()).toBe(true);
  expect(f.page.href).toBe('https://wobble-beach.gg/en/?room=K7QD#account-token=login');
  expect(capture()).toBe(false);
  expect(f.openShared).toHaveBeenCalledTimes(1);
  finish({ id: 'stale' } as ReplayDoc); await Promise.resolve();
  expect(f.open).not.toHaveBeenCalled();
  f.links.cancel(); // An account screen transition must retain the captured replay.
  expect(f.links()).toBe(true); await Promise.resolve();
  expect(f.openShared).toHaveBeenLastCalledWith('retained');
  expect(f.open).toHaveBeenCalledExactlyOnceWith({ id: 'shared' });
});

it('discards a captured token when an accepted screen destination supersedes it', () => {
  const page = { href: 'https://game.test/en/#replay=old-destination' };
  const openShared = vi.fn();
  const links = bindReplayLinks({ page, history: { replaceState: vi.fn() }, openShared,
    open: vi.fn(), prepare: vi.fn(), router: { show: vi.fn() }, notify: vi.fn() });
  links.cancel(true);
  expect(links()).toBe(false);
  expect(openShared).not.toHaveBeenCalled();
});
