import { describe, expect, it, vi } from 'vitest';
import { createFullscreen } from '../../../src/app/fullscreen';
import { KvRepository } from '../../../src/storage/kv-repository';
import { defaultSettings } from '../../../src/storage/settings-codec';

function fixture(prefixed = false) {
  const events = new EventTarget();
  const root = {} as HTMLElement;
  const doc = Object.assign(events, {
    documentElement: root, fullscreenEnabled: !prefixed, fullscreenElement: null as Element | null,
    webkitFullscreenEnabled: prefixed, webkitFullscreenElement: null as Element | null,
    exitFullscreen: vi.fn(async () => { doc.fullscreenElement = null; events.dispatchEvent(new Event('fullscreenchange')); }),
    webkitExitFullscreen: vi.fn(() => { doc.webkitFullscreenElement = null; events.dispatchEvent(new Event('webkitfullscreenchange')); }),
  });
  const request = vi.fn(async () => { doc.fullscreenElement = root; events.dispatchEvent(new Event('fullscreenchange')); });
  const webkitRequest = vi.fn(() => { doc.webkitFullscreenElement = root; events.dispatchEvent(new Event('webkitfullscreenchange')); });
  Object.assign(root, prefixed ? { webkitRequestFullscreen: webkitRequest } : { requestFullscreen: request });
  const data = new Map<string, string>();
  let queue = Promise.resolve();
  const repo = new KvRepository({ get: key => data.get(key) ?? null, set: (key, value) => { data.set(key, value); }, remove: key => { data.delete(key); } }, () => 'id', run => {
    const result = queue.then(run); queue = result.then(() => {}, () => {}); return result;
  });
  const settings = defaultSettings();
  const full = createFullscreen({ document: doc as unknown as Document, settings, repository: repo });
  return { full, doc, root, request, webkitRequest, repo, settings };
}

describe('page fullscreen wrapper', () => {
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

  it('hides unsupported or policy-disabled fullscreen without attempting it', async () => {
    const f = fixture(); f.doc.fullscreenEnabled = false;
    expect(f.full.supported).toBe(false);
    expect(f.full.offerDue).toBe(false);
    expect(await f.full.setActive(true)).toBe(false);
    expect(f.request).not.toHaveBeenCalled();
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

  it('handles rejected and throwing requests, allowing a later explicit attempt', async () => {
    const f = fixture();
    f.request.mockRejectedValueOnce(new Error('permission denied'));
    expect(await f.full.setActive(true)).toBe(false);
    expect(f.full.active).toBe(false);
    f.request.mockImplementationOnce(() => { throw new Error('blocked'); });
    expect(await f.full.setActive(true)).toBe(false);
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
