import { describe, expect, it, vi } from 'vitest';
import { createFullscreen } from '../../../src/app/fullscreen';
import { KvRepository } from '../../../src/storage/kv-repository';
import { defaultSettings } from '../../../src/storage/settings-codec';

function fixture(prefixed = false, displayMode = 'browser') {
  const offerContext = { url: 'https://beach.test/en/', onlineFlow: false };
  const events = new EventTarget();
  const root = {} as HTMLElement;
  const doc = Object.assign(events, {
    defaultView: { matchMedia: (query: string) => ({ matches: query === `(display-mode: ${displayMode})` }), navigator: { standalone: displayMode === 'ios-standalone' } },
    documentElement: root, fullscreenEnabled: !prefixed, fullscreenElement: null as Element | null,
    webkitFullscreenEnabled: prefixed, webkitFullscreenElement: null as Element | null,
    exitFullscreen: vi.fn(async () => { doc.fullscreenElement = null; events.dispatchEvent(new Event('fullscreenchange')); }),
    webkitExitFullscreen: vi.fn(() => { setTimeout(() => { doc.webkitFullscreenElement = null; events.dispatchEvent(new Event('webkitfullscreenchange')); }, 0); }),
  });
  const request = vi.fn(async () => { doc.fullscreenElement = root; events.dispatchEvent(new Event('fullscreenchange')); });
  const webkitRequest = vi.fn(() => { setTimeout(() => { doc.webkitFullscreenElement = root; events.dispatchEvent(new Event('webkitfullscreenchange')); }, 0); });
  Object.assign(root, prefixed ? { webkitRequestFullscreen: webkitRequest } : { requestFullscreen: request });
  const data = new Map<string, string>();
  let queue = Promise.resolve();
  const repo = new KvRepository({ get: key => data.get(key) ?? null, set: (key, value) => { data.set(key, value); }, remove: key => { data.delete(key); } }, () => 'id', run => {
    const result = queue.then(run); queue = result.then(() => {}, () => {}); return result;
  });
  const settings = defaultSettings();
  const full = createFullscreen({ document: doc as unknown as Document, settings, repository: repo, offerContext: () => offerContext });
  return { full, doc, root, request, webkitRequest, repo, settings, offerContext };
}

describe('page fullscreen wrapper', () => {
  it('defers the offer without consuming it until a new player started the first match (#2160)', () => {
    const f = fixture();
    Object.assign(f.offerContext, { firstMatch: true });
    expect(f.full.offerDue).toBe(false);
    f.full.shown();
    expect(f.settings.fullscreenOffered).toBeUndefined();
    Object.assign(f.offerContext, { firstMatch: false });
    expect(f.full.offerDue).toBe(true);
  });
  it.each([true, false])('defers the offer without consuming it during room URLs and their online flow (supported: %s)', async supported => {
    const f = fixture(); f.doc.fullscreenEnabled = supported;
    for (const url of ['https://beach.test/en/?room=ABCD', 'https://beach.test/en/?room=ABCD&invite=friend#/play/online']) {
      f.offerContext.url = url;
      expect(f.full.offerDue).toBe(false);
      f.full.shown(); // Even a stale caller cannot consume a deferred offer.
      expect(f.settings.fullscreenOffered).toBeUndefined();
    }
    f.offerContext.url = 'https://beach.test/en/';
    f.offerContext.onlineFlow = true;
    expect(f.full.offerDue).toBe(false);
    f.offerContext.onlineFlow = false;
    expect(f.full.offerDue).toBe(true);
    await f.repo.withWriteLock(async () => {});
    expect(await f.repo.loadSettings()).toBeNull();
    f.full.shown();
    expect(f.full.offerDue).toBe(false);
    expect(f.settings.fullscreenOffered).toBe(true);
  });

  it('never requests at construction and requests the whole document synchronously from the action', async () => {
    const f = fixture();
    expect(f.full.supported).toBe(true);
    expect(f.full.offerDue).toBe(true);
    expect(f.request).not.toHaveBeenCalled();
    const pending = f.full.setActive(true);
    expect(f.request).toHaveBeenCalledOnce(); // no async storage work may consume the click gesture
    expect(await pending).toBe(true);
    expect(f.full.active).toBe(true);
    expect(await f.full.setActive(false)).toBe(true);
    expect(f.doc.exitFullscreen).toHaveBeenCalledOnce();
    expect(f.full.active).toBe(false);
  });

  it('reads browser exits and removes subscriptions', async () => {
    const f = fixture(), changed = vi.fn();
    const unsubscribe = f.full.subscribe(changed);
    await f.full.setActive(true);
    changed.mockClear();
    f.doc.fullscreenElement = null;
    f.doc.dispatchEvent(new Event('fullscreenchange'));
    expect(f.full.active).toBe(false);
    expect(changed).toHaveBeenCalledOnce();
    unsubscribe(); changed.mockClear();
    f.doc.dispatchEvent(new Event('fullscreenchange'));
    expect(changed).not.toHaveBeenCalled();
  });

  it('leaves unsupported page fullscreen to the one-time hint without attempting the API', async () => {
    const f = fixture(); f.doc.fullscreenEnabled = false;
    expect(f.full.supported).toBe(false);
    expect(f.full.offerDue).toBe(true);
    expect(await f.full.setActive(true)).toBe(false);
    expect(f.request).not.toHaveBeenCalled();
  });

  it('remembers an unsupported browser hint with the same device marker', async () => {
    const f = fixture(); f.doc.fullscreenEnabled = false;
    f.full.shown();
    expect(f.full.offerDue).toBe(false);
    expect(f.settings.fullscreenOffered).toBe(true);
    await f.repo.withWriteLock(async () => {});
    expect(await f.repo.loadSettings()).toHaveProperty('fullscreenOffered', true);
  });

  it('supports prefixed page fullscreen without mistaking video-only support for page support', async () => {
    const f = fixture(true);
    expect(f.full.supported).toBe(true);
    expect(await f.full.setActive(true)).toBe(true);
    expect(f.webkitRequest).toHaveBeenCalledOnce();
    expect(f.full.active).toBe(true);
    expect(await f.full.setActive(false)).toBe(true);
    expect(f.doc.webkitExitFullscreen).toHaveBeenCalledOnce();
  });

  it('settles prefixed browser errors and thrown calls without leaving a pending wait', async () => {
    vi.useFakeTimers();
    try {
      const f = fixture(true);
      f.webkitRequest.mockImplementationOnce(() => { f.doc.dispatchEvent(new Event('webkitfullscreenerror')); });
      expect(await f.full.setActive(true)).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
      f.webkitRequest.mockImplementationOnce(() => { throw new Error('blocked'); });
      expect(await f.full.setActive(true)).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it('bounds a missing prefixed browser event and allows a later explicit request', async () => {
    vi.useFakeTimers();
    try {
      const f = fixture(true);
      f.webkitRequest.mockImplementationOnce(() => {});
      let settled = false;
      const pending = f.full.setActive(true).then(ok => { settled = true; return ok; });
      await vi.advanceTimersByTimeAsync(4_999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await pending).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
      const again = f.full.setActive(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(await again).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it('handles rejected and throwing requests, allowing a later explicit attempt', async () => {
    const f = fixture();
    f.request.mockRejectedValueOnce(new Error('permission denied'));
    expect(await f.full.setActive(true)).toBe(false);
    expect(f.full.active).toBe(false);
    f.request.mockImplementationOnce(() => { throw new Error('blocked'); });
    expect(await f.full.setActive(true)).toBe(false);
    expect(await f.full.setActive(true)).toBe(true);
  });

  it.each(['standalone', 'fullscreen', 'ios-standalone'])('suppresses the automatic offer in %s while retaining explicit fullscreen control', async displayMode => {
    const f = fixture(false, displayMode);
    expect(f.full.supported).toBe(true);
    expect(f.full.offerDue).toBe(false);
    expect(f.settings.fullscreenOffered).toBeUndefined(); // hiding the offer must not consume it for a later browser visit
    expect(await f.full.setActive(true)).toBe(true);
  });

  it('persists the one-time marker without overwriting saved settings or tournament players', async () => {
    const f = fixture();
    const stored = { ...defaultSettings(), mode: 'tournament' as const, level: 2, playerColor: 'Rot' as const };
    const players = [{ name: 'Saved', color: 'Blau' as const, device: 'arrows' as const, profileId: null }];
    await f.repo.saveSettings(stored, players);
    f.full.shown(); f.full.shown();
    expect(f.full.offerDue).toBe(false);
    expect(f.settings.fullscreenOffered).toBe(true);
    // Taking the same lock waits for the marker write queued by shown().
    await f.repo.withWriteLock(async () => {});
    expect(await f.repo.loadSettings()).toEqual({ ...stored, fullscreenOffered: true });
    expect(await f.repo.loadTourPlayers()).toEqual(players);
    const reloaded = createFullscreen({ document: f.doc as unknown as Document, settings: (await f.repo.loadSettings())!, repository: f.repo });
    expect(reloaded.offerDue).toBe(false);
  });
});
