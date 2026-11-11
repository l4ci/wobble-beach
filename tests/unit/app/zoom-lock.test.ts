import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachZoomLock } from '../../../src/app/zoom-lock';

function setup(hidden: boolean) {
  const classes = new Set<string>(hidden ? ['hidden'] : []);
  const menu = { classList: { contains: (n: string) => classes.has(n) } } as unknown as HTMLElement;
  const meta = { content: '' } as HTMLMetaElement;
  let notify: () => void = () => {};
  const disconnect = vi.fn();
  vi.stubGlobal('MutationObserver', class { constructor(cb: () => void) { notify = cb; } observe() {} disconnect = disconnect; });
  const detach = attachZoomLock(menu, meta);
  return { meta, detach, disconnect, set(h: boolean) { if (h) classes.add('hidden'); else classes.delete('hidden'); notify(); } };
}

afterEach(() => vi.unstubAllGlobals());

describe('zoom lock (#831)', () => {
  it('allows pinch zoom while a menu or card is open', () => {
    expect(setup(false).meta.content).toBe('width=device-width, initial-scale=1');
  });
  it('blocks zoom while the match canvas is the active surface and restores it when the menu returns', () => {
    const t = setup(true);
    expect(t.meta.content).toContain('user-scalable=no');
    t.set(false);
    expect(t.meta.content).not.toContain('user-scalable');
    t.set(true);
    expect(t.meta.content).toContain('maximum-scale=1');
  });
  it('stops observing on detach and tolerates a missing meta tag', () => {
    const t = setup(false);
    t.detach();
    expect(t.disconnect).toHaveBeenCalled();
    expect(attachZoomLock({} as HTMLElement, null)()).toBeUndefined();
  });
});
