import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parsePushTap } from '../../../../src/app/push/tap';

type Handler = (event: unknown) => void;
const SCOPE = 'https://game.test/de/';

function worker(windows: { url: string; focus(): Promise<void>; postMessage(m: unknown): void }[] = []) {
  const handlers = new Map<string, Handler>(), shown: [string, NotificationOptions][] = [], openWindow = vi.fn();
  const self = {
    addEventListener: (type: string, fn: Handler) => { handlers.set(type, fn); },
    skipWaiting: () => {},
    registration: { scope: SCOPE, showNotification: async (title: string, options: NotificationOptions) => { shown.push([title, options]); } },
    clients: { claim: () => {}, matchAll: async () => windows, openWindow },
  };
  new Function('self', readFileSync(resolve(__dirname, '../../../../public/sw.js'), 'utf8'))(self);
  const fire = async (type: string, event: Record<string, unknown>): Promise<void> => {
    let done: Promise<unknown> = Promise.resolve();
    handlers.get(type)!({ ...event, waitUntil: (p: Promise<unknown>) => { done = p; } });
    await done;
  };
  const tap = (url: unknown): Promise<void> => fire('notificationclick', { notification: { close: () => {}, data: { url } } });
  return { handlers, shown, openWindow, fire, tap };
}
const page = (url: string) => ({ url, focus: vi.fn(async () => {}), postMessage: vi.fn() });

describe('public/sw.js', () => {
  it('keeps no files: no fetch handler', () => {
    expect([...worker().handlers.keys()].sort()).toEqual(['activate', 'install', 'notificationclick', 'push']);
  });
  it('shows every push', async () => {
    const t = worker();
    await t.fire('push', { data: { json: () => ({ title: 'Ben', body: 'joined', url: '/#push=ready' }) } });
    await t.fire('push', { data: { json: () => { throw new Error('not JSON'); } } });
    expect(t.shown[0]).toEqual(['Ben', { body: 'joined', icon: `${SCOPE}icon-192.png`, data: { url: '/#push=ready' } }]);
    expect(t.shown[1]![0]).toBe('Wobble Beach');
  });
  it('opens the game at a known path only, inside its scope', async () => {
    const t = worker();
    for (const url of ['/#push=invite', '/#push=tournament&room=abc', 'https://else.test/', '/admin', 42]) await t.tap(url);
    expect(t.openWindow.mock.calls.map(c => c[0])).toEqual([`${SCOPE}#push=invite`, `${SCOPE}#push=tournament&room=abc`, SCOPE, SCOPE, SCOPE]);
  });
  it('opens the places of the reminders (#3211)', async () => {
    const t = worker(), urls = ['goals', 'season', 'news', 'playtest'].map(to => `/#push=${to}`);
    for (const url of urls) await t.tap(url);
    expect(t.openWindow.mock.calls.map(c => c[0])).toEqual(urls.map(url => `${SCOPE}${url.slice(1)}`));
  });
  it('focuses an open game and passes the path on; other pages of the site do not count', async () => {
    const legal = page(`${SCOPE}privacy/`), game = page(`${SCOPE}#/play`);
    const t = worker([legal, game]);
    await t.tap('/#push=friends');
    expect(game.focus).toHaveBeenCalled();
    expect(game.postMessage).toHaveBeenCalledWith({ type: 'wb-push', url: '/#push=friends' });
    expect(legal.focus).not.toHaveBeenCalled();
    expect(t.openWindow).not.toHaveBeenCalled();
  });
  it('lets through the paths the game reads', () => {
    for (const path of ['#push=invite', '#push=ready', '#push=friends', '#push=goals', '#push=season', '#push=news', '#push=playtest', '#push=tournament&room=a-B_9']) expect(parsePushTap(path)).not.toBeNull();
  });
});
