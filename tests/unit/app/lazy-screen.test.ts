import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLazyScreens, screenHost } from '../../../src/app/lazy-screen';
import type { ScreenId } from '../../../src/config/screens';
import type { ScreenDef } from '../../../src/ui/router';
import { stubDom } from '../../support/dom-stub';

interface LazyLike { el: HTMLElement; def: ScreenDef; render(): void; open(tab?: string): void; from(): string; onChange?: () => void }
const DEF: ScreenDef = { id: 'm-inventory', group: 'menu', primary: 'inv-back' };

function setup() {
  let visible: ScreenId | null = 'm-step1';
  const failures: (() => void)[] = [];
  const repeats: boolean[] = [];
  let texts = (): Promise<void> => Promise.resolve();
  const lazy = createLazyScreens({ visible: () => visible, failed: (retry, repeated) => { failures.push(retry); repeats.push(repeated); }, texts: () => texts(), mounted: () => {} });
  const opened: (string | undefined)[] = [];
  const el = { hidden: true } as HTMLElement;
  const real: LazyLike = { el, def: DEF, render: vi.fn(), open: tab => { opened.push(tab); el.hidden = false; }, from: () => 'menu' };
  let fail = false;
  const built = vi.fn(() => real);
  const mount = vi.fn(() => fail ? Promise.reject(new Error('chunk')) : Promise.resolve(built));
  const screen = lazy.screen<LazyLike>(DEF, mount, { from: () => 'none' });
  return { lazy, screen, real, mount, built, opened, failures, repeats, failNext: (on: boolean) => { fail = on; }, useTexts: (load: () => Promise<void>) => { texts = load; }, show: (id: ScreenId | null) => { visible = id; } };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

beforeEach(() => { stubDom(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('lazy screens (#1878)', () => {
  it('answers from idle values and fetches nothing until an action needs the screen', () => {
    const { screen, mount } = setup();
    expect(screen.handle.def).toBe(DEF);
    expect(screen.handle.el.hidden).toBe(true);
    expect(screen.handle.from()).toBe('none');
    screen.handle.render();
    expect(screenHost(screen.handle).hidden).toBe(true);
    expect(mount).not.toHaveBeenCalled();
  });

  it('runs a waiting action once the module arrived, then forwards every access', async () => {
    const { screen, mount, opened, real } = setup();
    screen.handle.open('sets');
    expect(opened).toEqual([]);
    await settle();
    expect(opened).toEqual(['sets']);
    expect(screen.handle.from()).toBe('menu');
    expect(screen.handle.el).toBe(real.el);
    expect(screenHost(screen.handle).hidden).toBe(false);
    screen.handle.open();
    expect(opened).toEqual(['sets', undefined]);
    expect(mount).toHaveBeenCalledTimes(1);
  });

  it('shows and hides a screen that has a host of its own through that host', async () => {
    const { lazy, real } = setup();
    const host = { hidden: true };
    const overlay = lazy.screen<LazyLike & { host: { hidden: boolean } }>({ id: 'tour', group: 'menu' }, () => Promise.resolve(() => ({ ...real, host })), { from: () => 'none', host: { hidden: true } });
    expect(screenHost(overlay.handle).hidden).toBe(true);
    await overlay.load();
    screenHost(overlay.handle).hidden = false;
    expect(host.hidden).toBe(false);
    expect(real.el.hidden).toBe(true);
    expect(screenHost(overlay.handle).hidden).toBe(false);
  });

  it('hands callbacks assigned before the mount to the mounted screen', async () => {
    const { screen, real } = setup();
    const onChange = () => {};
    screen.handle.onChange = onChange;
    expect(screen.handle.onChange).toBe(onChange);
    await screen.load();
    expect(real.onChange).toBe(onChange);
  });

  it('drops a waiting action when the player moved to another screen meanwhile', async () => {
    const { screen, opened, show } = setup();
    screen.handle.open();
    show('m-sub');
    await settle();
    expect(opened).toEqual([]);
  });

  it('lets the newest waiting action win', async () => {
    const { lazy, screen, opened } = setup();
    const credits = lazy.screen<LazyLike>({ id: 'm-credits', group: 'menu' }, () => new Promise(() => {}), { from: () => '' });
    screen.handle.open('first');
    credits.handle.open();
    await settle();
    expect(opened).toEqual([]);
  });

  it('reports a failed load with a retry that loads again and runs the action', async () => {
    const { screen, opened, failures, repeats, failNext, mount } = setup();
    failNext(true);
    screen.handle.open('sets');
    await settle();
    expect(opened).toEqual([]);
    expect(failures).toHaveLength(1);
    expect(repeats).toEqual([false]);
    failures[0]();
    await settle();
    expect(repeats).toEqual([false, true]);
    failNext(false);
    failures[0]();
    await settle();
    expect(opened).toEqual(['sets']);
    expect(mount).toHaveBeenCalledTimes(3);
  });

  it('runs `when` at once for a mounted or eager screen and after the load otherwise', async () => {
    const { lazy, screen } = setup();
    const runs: string[] = [];
    lazy.when('m-step1', () => runs.push('eager'));
    lazy.when('m-inventory', () => runs.push('lazy'));
    expect(runs).toEqual(['eager']);
    await settle();
    expect(runs).toEqual(['eager', 'lazy']);
    await screen.load();
    lazy.when('m-inventory', () => runs.push('mounted'));
    expect(runs).toEqual(['eager', 'lazy', 'mounted']);
  });

  it('preloads every screen in declaration order and leaves a failed one for its first open', async () => {
    const { lazy, mount, failNext, screen } = setup();
    const order: string[] = [];
    const credits = lazy.screen<LazyLike>({ id: 'm-credits', group: 'menu' }, async () => () => { order.push('credits'); return { el: { hidden: true } as HTMLElement, def: { id: 'm-credits', group: 'menu' }, render() {}, open() {}, from: () => '' }; }, { from: () => '' });
    failNext(true);
    await lazy.preload();
    expect(mount).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['credits']);
    expect(credits.handle.from()).toBe('');
    failNext(false);
    await screen.load();
    expect(mount).toHaveBeenCalledTimes(2);
  });

  it('leaves an on-open screen to its first open: warm and preload never fetch it (#2163)', async () => {
    const { lazy } = setup();
    const module = vi.fn(async () => () => ({ el: { hidden: true } as HTMLElement, def: { id: 'm-admin', group: 'menu' } as ScreenDef, render() {}, open() {}, from: () => '' }));
    const admin = lazy.screen<LazyLike>({ id: 'm-admin', group: 'menu' }, module, { from: () => '' }, { onOpen: true });
    lazy.warm();
    await lazy.preload();
    expect(module).not.toHaveBeenCalled();
    await admin.load();
    expect(module).toHaveBeenCalledOnce();
  });

  it('fetches every module at once without mounting, and mounts each once on its first open', async () => {
    const { lazy, screen, mount, built, opened } = setup();
    lazy.warm();
    lazy.warm();
    await settle();
    expect(mount).toHaveBeenCalledTimes(1);
    expect(built).not.toHaveBeenCalled();
    expect(screen.handle.from()).toBe('none');
    screen.handle.open('sets');
    await settle();
    expect(opened).toEqual(['sets']);
    expect(mount).toHaveBeenCalledTimes(1);
    expect(built).toHaveBeenCalledTimes(1);
  });

  describe('parts: content behind a hidden tab (#2089)', () => {
    it('fetches nothing until used, then runs the use once the module arrived and answers ready', async () => {
      const { lazy } = setup();
      const module = vi.fn(() => Promise.resolve({ name: 'bindings' }));
      const part = lazy.part(module);
      expect(module).not.toHaveBeenCalled();
      expect(part.ready()).toBeNull();
      const used: string[] = [];
      part.use(m => used.push(m.name));
      expect(used).toEqual([]);
      await settle();
      expect(used).toEqual(['bindings']);
      expect(part.ready()).toEqual({ name: 'bindings' });
      part.use(m => used.push(m.name + ' again'));
      expect(used).toEqual(['bindings', 'bindings again']);
      expect(module).toHaveBeenCalledTimes(1);
    });

    it('reports a failed fetch with the same retry as a screen', async () => {
      const { lazy, failures } = setup();
      let fail = true;
      const part = lazy.part(() => fail ? Promise.reject(new Error('chunk')) : Promise.resolve(1));
      const used: number[] = [];
      part.use(n => used.push(n));
      await settle();
      expect(failures).toHaveLength(1);
      fail = false;
      failures[0]();
      await settle();
      expect(used).toEqual([1]);
    });

    it('tells `arrived` once when the module first arrives, whatever fetched it', async () => {
      const { lazy } = setup();
      const arrived = vi.fn();
      const part = lazy.part(() => Promise.resolve('m'), arrived);
      lazy.warm();
      await settle();
      part.use(() => {});
      await lazy.preload();
      expect(arrived).toHaveBeenCalledExactlyOnceWith('m');
    });

    it('is fetched by warm and preload like a screen', async () => {
      const { lazy } = setup();
      const module = vi.fn(() => Promise.resolve('m'));
      const part = lazy.part(module);
      lazy.warm();
      await settle();
      expect(module).toHaveBeenCalledTimes(1);
      const other = lazy.part(() => Promise.resolve('o'));
      await lazy.preload();
      expect(part.ready()).toBe('m');
      expect(other.ready()).toBe('o');
    });
  });

  it('waits for the late texts too, and counts their failure as its own (#2951)', async () => {
    const { screen, opened, failures, useTexts } = setup();
    let release!: () => void;
    useTexts(() => Promise.reject(new Error('offline')));
    screen.handle.open('hats');
    await settle();
    expect(opened).toEqual([]);
    expect(failures).toHaveLength(1);
    useTexts(() => new Promise(resolve => { release = resolve; }));
    failures[0]();
    await settle();
    expect(opened).toEqual([]);
    release();
    await settle();
    expect(opened).toEqual(['hats']);
  });

  it('mounts one screen ahead of its first open, and leaves a failed one for that open', async () => {
    const { lazy, screen, built, failures, opened, failNext } = setup();
    failNext(true);
    await lazy.ready('m-inventory');
    expect([built.mock.calls.length, failures.length]).toEqual([0, 0]);
    failNext(false);
    await lazy.ready('m-inventory');
    screen.handle.open('hats');
    expect(opened).toEqual(['hats']);
    await lazy.ready('m-step1');
  });
});
