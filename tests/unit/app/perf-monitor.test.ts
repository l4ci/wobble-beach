import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPerfMonitor, type PerfLink } from '../../../src/app/perf-monitor';
import { createPerfOverlay } from '../../../src/app/fps-overlay';
import { createAppState } from '../../../src/game/state';
import { decodePerfHistory, encodePerfHistory, type PerfHistory } from '../../../src/storage/perf-history';
import { KEYS } from '../../../src/storage/keys';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import type { LinkPath } from '../../../src/config/net';
import type { PerfView } from '../../../src/ui/screens/perf-overlay';

const OLD: PerfHistory = { length: 5000, waited: 0, samples: [], events: [], paths: [{ at: 0, kind: 'relay', transport: 'udp' }] };

function setup(stored: string | null = null) {
  const app = createAppState({ createFxState, rng: seededRng(1) }), S = app.session, store = new Map<string, string>();
  if (stored) store.set(KEYS.perfHistory, stored);
  const kv = { get: (k: string) => store.get(k) ?? null, set: (k: string, v: string) => { store.set(k, v); }, remove: vi.fn((k: string) => { store.delete(k); }) };
  const net = { rttMs: 40, jitterMs: 3, waitMs: 0, waiting: false, waitPhases: 0 };
  const netStats = vi.fn(() => net);
  let path: LinkPath = { kind: 'lan', transport: 'udp' }, silent = 0;
  const link: PerfLink = { linkPath: vi.fn(async () => path), silentMs: vi.fn(() => silent) };
  const views: (PerfView | null)[] = [], entries: { history: () => PerfHistory | null; close: ReturnType<typeof vi.fn> }[] = [];
  const lines: unknown[] = [];
  const ui = {
    mountPerfOverlay: (_: HTMLElement, line: unknown) => { lines.push(line); return { el: {} as HTMLElement, render: (v: PerfView | null) => { views.push(v); } }; },
    createPerfEntry: (_: HTMLElement, history: () => PerfHistory | null) => { const e = { history, close: vi.fn() }; entries.push(e); return { draw: () => {}, close: e.close }; },
  };
  let visible = true, corner = false;
  const ports = { app, kv, link: () => link, visible: () => visible, line: { corner: () => corner, limit: () => 300, moved: () => {} } };
  const make = () => createPerfMonitor(ports, ui, {} as HTMLElement);
  let now = 0;
  S.fx.fps = true;
  return {
    S, kv, store, lines, link, netStats, views, entries, ports, ui, make, net,
    set path(p: LinkPath) { path = p; }, set silent(ms: number) { silent = ms; }, set visible(v: boolean) { visible = v; }, set corner(v: boolean) { corner = v; },
    online(phase: typeof S.online.phase = 'playing') { S.mode = 'online'; S.match.phase = 'play'; S.online.phase = phase; S.online.runner = { netStats, ticks: 0 } as never; S.matchIdentity++; },
    async run(m: { frame(i: { fpsShown: number; frameMs: number; painted: boolean }, now: number): void }, ms: number) {
      for (const end = now + ms; now < end;) { now += 1000 / 60; m.frame({ fpsShown: 60, frameMs: 4, painted: true }, now); if (Math.round(now) % 500 < 17) await Promise.resolve(); }
      await new Promise(resolve => queueMicrotask(() => resolve(undefined)));
    },
  };
}

describe('performance monitor (#2967)', () => {
  it('shows only the frame values outside an online match and asks the link nothing', async () => {
    const t = setup(), m = t.make();
    await t.run(m, 3000);
    expect(t.views.at(-1)).toMatchObject({ fps: 60, frameMs: 4, link: { active: false } });
    expect(t.link.linkPath).not.toHaveBeenCalled(); expect(t.link.silentMs).not.toHaveBeenCalled();
    expect(t.store.size).toBe(0);
  });

  it('draws at most twice a second, reads the silence at most twice and the path at most every two seconds', async () => {
    const t = setup(), m = t.make(); t.online();
    await t.run(m, 10_000);
    expect(t.views.length).toBeLessThanOrEqual(21);
    expect(t.netStats.mock.calls.length).toBeLessThanOrEqual(20);   // one reading for the display and the history
    expect(t.views.at(-1)!.link).toMatchObject({ active: true, rttMs: 40, jitterMs: 3 });
    expect(vi.mocked(t.link.silentMs).mock.calls.length).toBeLessThanOrEqual(20);
    expect(vi.mocked(t.link.linkPath).mock.calls.length).toBeLessThanOrEqual(5);
  });

  it('follows the connection type while the match runs', async () => {
    const t = setup(), m = t.make(); t.online();
    await t.run(m, 3000);
    expect(t.views.at(-1)!.path).toEqual({ kind: 'lan', transport: 'udp' });
    t.path = { kind: 'relay', transport: 'tcp' };
    await t.run(m, 3000);
    expect(t.views.at(-1)!.path).toEqual({ kind: 'relay', transport: 'tcp' });
  });

  it('keeps the match on the device at its end, in place of the one before', async () => {
    const t = setup(encodePerfHistory(OLD)), m = t.make();
    expect(t.entries[0]!.history()).toEqual(OLD);
    t.online(); await t.run(m, 8000);
    t.S.online.phase = 'ended'; await t.run(m, 100);
    const kept = decodePerfHistory(t.store.get(KEYS.perfHistory)!)!;
    expect(Math.round(kept.length / 1000)).toBe(8);
    expect(kept.paths[0]).toMatchObject({ kind: 'lan' });
    expect(t.entries[0]!.history()).toEqual(kept);
  });

  it('starts over for a rematch and takes an open popup away', async () => {
    const t = setup(), m = t.make();
    t.online(); await t.run(m, 3000);
    t.online(); await t.run(m, 100);
    expect(t.store.has(KEYS.perfHistory)).toBe(true);
    expect(t.entries[0]!.close).toHaveBeenCalledTimes(2);
  });

  it('gives the line the place ports of the match, and draws a turned phone or a new screen at once', async () => {
    const t = setup(), m = t.make(); t.online();
    expect(t.lines).toEqual([t.ports.line]);
    await t.run(m, 600);
    const drawn = t.views.length;
    vi.stubGlobal('innerWidth', 844); await t.run(m, 17); vi.unstubAllGlobals();
    expect(t.views.length).toBe(drawn + 1);
    t.corner = true; await t.run(m, 17);
    expect(t.views.length).toBe(drawn + 2);
    t.visible = false; await t.run(m, 17);
    expect(t.views.at(-1)).toBeNull();
  });

  it('moves with a turned phone at once', async () => {
    const t = setup(), m = t.make();
    vi.stubGlobal('innerWidth', 390); await t.run(m, 600);
    const drawn = t.views.length;
    vi.stubGlobal('innerWidth', 844); await t.run(m, 17);
    vi.unstubAllGlobals();
    expect(t.views.length).toBe(drawn + 1);
  });

  it('hides at once on a screen with a back button', async () => {
    const t = setup(), m = t.make();
    await t.run(m, 600); t.visible = false; await t.run(m, 17);
    expect(t.views.at(-1)).toBeNull();
  });
});

describe('the switch', () => {
  beforeEach(() => { vi.stubGlobal('document', { body: {} }); });
  afterEach(() => { vi.unstubAllGlobals(); });
  const info = { fpsShown: 60, frameMs: 4, painted: true };

  it('loads and measures nothing while it is off, and clears what is on the device', () => {
    const t = setup(encodePerfHistory(OLD)); t.S.fx.fps = false; t.online();
    const load = vi.fn(), p = createPerfOverlay(t.ports, load);
    for (let i = 0; i < 200; i++) p.frame(info, i * 16);
    expect(load).not.toHaveBeenCalled(); expect(t.netStats).not.toHaveBeenCalled(); expect(t.link.silentMs).not.toHaveBeenCalled();
    expect(t.store.size).toBe(0); expect(t.kv.remove).toHaveBeenCalledTimes(1);
  });

  it('drops the history of a running and of the last match when it goes off', async () => {
    const t = setup(encodePerfHistory(OLD)), p = createPerfOverlay(t.ports, async () => t.make());
    p.frame(info, 0); await new Promise(r => setTimeout(r));
    t.online(); await t.run(p, 3000);
    t.S.fx.fps = false; await t.run(p, 100);
    expect(t.views.at(-1)).toBeNull(); expect(t.entries[0]!.history()).toBeNull(); expect(t.store.size).toBe(0);
    t.S.online.phase = 'ended'; t.S.fx.fps = true; await t.run(p, 100);
    expect(t.store.size).toBe(0);
  });

  it('runs on when site storage is blocked', () => {
    const t = setup(); t.S.fx.fps = false; t.kv.remove.mockImplementation(() => { throw new Error('blocked'); });
    expect(() => createPerfOverlay(t.ports, vi.fn()).frame(info, 0)).not.toThrow();
  });

  it('tries a failed load again later, not with every frame', async () => {
    const t = setup(), load = vi.fn(async () => { throw new Error('offline'); }), p = createPerfOverlay(t.ports, load);
    for (let i = 0; i < 5; i++) { p.frame(info, i * 16); await new Promise(r => setTimeout(r)); }
    expect(load).toHaveBeenCalledTimes(1);
    p.frame(info, 11_000);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
