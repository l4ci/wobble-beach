import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmButtons, dangerLink, openConfirm, resetConfirmIdle, setupConfirm } from '../../../src/ui/components/confirm';
import { stubDocument } from './fake-dom';

function dom() {
  const nodes = new Map<string, ReturnType<typeof node>>();
  let focused = '';
  function node(id: string) {
    const listeners = new Map<string, () => void>();
    return { hidden: false, disabled: false, textContent: '',
      addEventListener: (name: string, fn: () => void) => listeners.set(name, fn),
      click: () => listeners.get('click')?.(),
      focus: () => { focused = id; } };
  }
  const get = (id: string) => { if (!nodes.has(id)) nodes.set(id, node(id)); return nodes.get(id)!; };
  stubDocument({ getElementById: get });
  return { get, focused: () => focused };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('confirm with a box', () => {
  it('mirrors the box with the trigger and counts down before go turns active', () => {
    const d = dom(); const onConfirm = vi.fn();
    setupConfirm('x', 'screens.profile.deleteGo', onConfirm, { box: 'x-box' });
    d.get('x-box').hidden = true;
    d.get('x').click();
    expect(d.get('x').hidden).toBe(true); expect(d.get('x-box').hidden, 'expected #x-box hidden false after click').toBe(false);
    expect(d.get('x-go').disabled).toBe(true); expect(d.get('x-go').textContent).toBe('Wirklich löschen (5)');
    d.get('x-go').click(); expect(onConfirm).not.toHaveBeenCalled();
    vi.advanceTimersByTime(4000); expect(d.get('x-go').disabled).toBe(true);
    vi.advanceTimersByTime(1000); expect(d.get('x-go').disabled).toBe(false); expect(d.get('x-go').textContent).toBe('Wirklich löschen');
    d.get('x-go').click();
    expect(onConfirm).toHaveBeenCalledOnce(); expect(d.get('x-box').hidden).toBe(true); expect(d.get('x').hidden).toBe(false);
  });
  it('enables go at once with countdown 0 and keeps its label', () => {
    const d = dom();
    setupConfirm('x', 'screens.profile.deleteGo', () => {}, { box: 'x-box', countdown: 0 });
    d.get('x-go').textContent = 'Mine';
    d.get('x').click();
    expect(d.get('x-go').disabled).toBe(false); expect(d.get('x-go').textContent).toBe('Mine');
  });
  it('collapses the box and stops the timer on reset', () => {
    const d = dom();
    setupConfirm('x', 'screens.profile.deleteGo', () => {}, { box: 'x-box' });
    d.get('x').click(); resetConfirmIdle('x');
    expect(d.get('x-box').hidden).toBe(true); expect(d.get('x').hidden).toBe(false); expect(d.get('x-go').disabled).toBe(true);
    vi.advanceTimersByTime(6000); expect(d.get('x-go').disabled).toBe(true);
  });
  it('moves focus to cancel on open and back to the trigger on cancel', () => {
    const d = dom();
    setupConfirm('x', 'screens.profile.deleteGo', () => {}, { box: 'x-box' });
    d.get('x').click(); expect(d.focused()).toBe('x-cancel');
    d.get('x-cancel').click(); expect(d.focused()).toBe('x');
  });
  it('opens from state through openConfirm', () => {
    const d = dom();
    setupConfirm('x', 'screens.profile.deleteGo', () => {}, { box: 'x-box', countdown: 0 });
    openConfirm('x');
    expect(d.get('x-box').hidden).toBe(false); expect(d.get('x-go').disabled).toBe(false);
  });
});

describe('confirm without options (replays)', () => {
  it('toggles cancel and go beside the trigger and keeps the 5 s countdown', () => {
    const d = dom(); const onConfirm = vi.fn();
    setupConfirm('r', 'screens.replays.deleteGo', onConfirm);
    d.get('r-cancel').hidden = true; d.get('r-go').hidden = true;
    d.get('r').click();
    expect(d.get('r').hidden).toBe(true); expect(d.get('r-cancel').hidden).toBe(false); expect(d.get('r-go').hidden).toBe(false);
    vi.advanceTimersByTime(5000); d.get('r-go').click();
    expect(onConfirm).toHaveBeenCalledOnce(); expect(d.get('r').hidden).toBe(false); expect(d.get('r-go').hidden).toBe(true);
  });
});

describe('confirmButtons', () => {
  it('renders the replay row markup: danger trigger, hidden cancel, hidden disabled go', () => {
    const html = confirmButtons('rp-del-0', 'screens.replays.delete', 'replay-delete');
    expect(html).toContain('<button id="rp-del-0" class="btn danger replay-delete">');
    expect(html).toContain('<button id="rp-del-0-cancel" class="btn" hidden>');
    expect(html).toContain('<button id="rp-del-0-go" class="btn danger" hidden disabled></button>');
    expect(confirmButtons('x', 'screens.replays.delete')).toContain('<button id="x" class="btn danger">');
  });
});

describe('dangerLink', () => {
  it('renders the link, the grouped box, the text and the cancel/go row', () => {
    const html = dangerLink('pf-del', 'screens.profile.delete', 'screens.profile.deleteGo', 'screens.profile.deleteGo');
    expect(html).toContain('<button class="dz" id="pf-del"');
    expect(html).toContain('id="pf-del-box" role="group"');
    for (const id of ['pf-del-text', 'pf-del-cancel', 'pf-del-go']) expect(html).toContain(`id="${id}"`);
  });
});
