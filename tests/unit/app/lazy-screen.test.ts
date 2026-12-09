import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLazyScreens, screenHost } from '../../../src/app/lazy-screen';
import type { ScreenId } from '../../../src/config/screens';
import type { ScreenDef } from '../../../src/ui/router';
import { stubDom } from '../../support/dom-stub';

interface ShopLike { el: HTMLElement; def: ScreenDef; render(): void; open(tab?: string): void; from(): string; onChange?: () => void }
const DEF: ScreenDef = { id: 'm-shop', group: 'menu', primary: 'shop-back' };

function setup() {
  let visible: ScreenId | null = 'm-step1';
  const failures: (() => void)[] = [];
  const repeats: boolean[] = [];
  const lazy = createLazyScreens({ visible: () => visible, failed: (retry, repeated) => { failures.push(retry); repeats.push(repeated); }, mounted: () => {} });
  const opened: (string | undefined)[] = [];
  const el = { hidden: true } as HTMLElement;
  const real: ShopLike = { el, def: DEF, render: vi.fn(), open: tab => { opened.push(tab); el.hidden = false; }, from: () => 'menu' };
  let fail = false;
  const built = vi.fn(() => real);
  const mount = vi.fn(() => fail ? Promise.reject(new Error('chunk')) : Promise.resolve(built));
  const shop = lazy.screen<ShopLike>(DEF, mount, { from: () => 'none' });
  return { lazy, shop, real, mount, built, opened, failures, repeats, failNext: (on: boolean) => { fail = on; }, show: (id: ScreenId | null) => { visible = id; } };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

beforeEach(() => { stubDom(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('lazy screens (#1878)', () => {
  it('answers from idle values and fetches nothing until an action needs the screen', () => {
    const { shop, mount } = setup();
    expect(shop.handle.def).toBe(DEF);
    expect(shop.handle.el.hidden).toBe(true);
    expect(shop.handle.from()).toBe('none');
    shop.handle.render();
    expect(screenHost(shop.handle).hidden).toBe(true);
    expect(mount).not.toHaveBeenCalled();
  });

  it('runs a waiting action once the module arrived, then forwards every access', async () => {
    const { shop, mount, opened, real } = setup();
    shop.handle.open('sets');
    expect(opened).toEqual([]);
    await settle();
    expect(opened).toEqual(['sets']);
    expect(shop.handle.from()).toBe('menu');
    expect(shop.handle.el).toBe(real.el);
    expect(screenHost(shop.handle).hidden).toBe(false);
    shop.handle.open();
    expect(opened).toEqual(['sets', undefined]);
    expect(mount).toHaveBeenCalledTimes(1);
  });

  it('hands callbacks assigned before the mount to the mounted screen', async () => {
    const { shop, real } = setup();
    const onChange = () => {};
    shop.handle.onChange = onChange;
    expect(shop.handle.onChange).toBe(onChange);
    await shop.load();
    expect(real.onChange).toBe(onChange);
  });

  it('drops a waiting action when the player moved to another screen meanwhile', async () => {
    const { shop, opened, show } = setup();
    shop.handle.open();
    show('m-sub');
    await settle();
    expect(opened).toEqual([]);
  });

  it('lets the newest waiting action win', async () => {
    const { lazy, shop, opened } = setup();
    const credits = lazy.screen<ShopLike>({ id: 'm-credits', group: 'menu' }, () => new Promise(() => {}), { from: () => '' });
    shop.handle.open('first');
    credits.handle.open();
    await settle();
    expect(opened).toEqual([]);
  });

  it('reports a failed load with a retry that loads again and runs the action', async () => {
    const { shop, opened, failures, repeats, failNext, mount } = setup();
    failNext(true);
    shop.handle.open('sets');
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
    const { lazy, shop } = setup();
    const runs: string[] = [];
    lazy.when('m-step1', () => runs.push('eager'));
    lazy.when('m-shop', () => runs.push('lazy'));
    expect(runs).toEqual(['eager']);
    await settle();
    expect(runs).toEqual(['eager', 'lazy']);
    await shop.load();
    lazy.when('m-shop', () => runs.push('mounted'));
    expect(runs).toEqual(['eager', 'lazy', 'mounted']);
  });

  it('preloads every screen in declaration order and leaves a failed one for its first open', async () => {
    const { lazy, mount, failNext, shop } = setup();
    const order: string[] = [];
    const credits = lazy.screen<ShopLike>({ id: 'm-credits', group: 'menu' }, async () => () => { order.push('credits'); return { el: { hidden: true } as HTMLElement, def: { id: 'm-credits', group: 'menu' }, render() {}, open() {}, from: () => '' }; }, { from: () => '' });
    failNext(true);
    await lazy.preload();
    expect(mount).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['credits']);
    expect(credits.handle.from()).toBe('');
    failNext(false);
    await shop.load();
    expect(mount).toHaveBeenCalledTimes(2);
  });

  it('leaves an on-open screen to its first open: warm and preload never fetch it (#2163)', async () => {
    const { lazy } = setup();
    const module = vi.fn(async () => () => ({ el: { hidden: true } as HTMLElement, def: { id: 'm-admin', group: 'menu' } as ScreenDef, render() {}, open() {}, from: () => '' }));
    const admin = lazy.screen<ShopLike>({ id: 'm-admin', group: 'menu' }, module, { from: () => '' }, { onOpen: true });
    lazy.warm();
    await lazy.preload();
    expect(module).not.toHaveBeenCalled();
    await admin.load();
    expect(module).toHaveBeenCalledOnce();
  });

  it('fetches every module at once without mounting, and mounts each once on its first open', async () => {
    const { lazy, shop, mount, built, opened } = setup();
    lazy.warm();
    lazy.warm();
    await settle();
    expect(mount).toHaveBeenCalledTimes(1);
    expect(built).not.toHaveBeenCalled();
    expect(shop.handle.from()).toBe('none');
    shop.handle.open('sets');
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
});
