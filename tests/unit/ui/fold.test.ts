import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountFold } from '../../../src/ui/components/fold';
import { fakeDom } from './fake-dom';

afterEach(() => { vi.unstubAllGlobals(); });

describe('folded card (#3260)', () => {
  function mount() {
    const d = fakeDom({});
    d.get('x-body').hidden = true;
    const fold = mountFold('x', 'account.manage.sub'), head = d.get('x-head'), body = d.get('x-body');
    return { d, fold, head, body, press: () => (head as unknown as { click(): void }).click() };
  }
  it('opens and closes with its title line', () => {
    const f = mount();
    f.fold.render();
    expect(f.body.hidden).toBe(true);
    f.press();
    expect(f.body.hidden).toBe(false);
    expect(f.head.getAttribute('aria-expanded')).toBe('true');
    f.fold.render();   // a redraw keeps what the player chose
    expect(f.body.hidden).toBe(false);
  });
  it('stays open after a step that opened it ends', () => {
    const f = mount();
    f.fold.render({ due: true });
    f.fold.render({ due: false });
    expect(f.body.hidden).toBe(false);
  });
  it('says what a step inside reports only while it is closed', () => {
    const f = mount(), line = () => f.d.get('x-sub').textContent;
    f.fold.render();
    const usual = line();
    f.fold.render({ note: 'Schau in dein Postfach' });
    expect(line()).toBe('Schau in dein Postfach');
    f.press();
    expect(line()).toBe(usual);
  });
  it('opens by itself for a step under way, and the player may close it', () => {
    const f = mount();
    f.fold.render({ due: true });
    expect(f.body.hidden).toBe(false);
    f.press();
    f.fold.render({ due: true });
    expect(f.body.hidden).toBe(true);
    f.fold.reset();
    f.fold.render({ due: true });
    expect(f.body.hidden).toBe(false);
  });
  it('stands open without a title line', () => {
    const f = mount();
    f.fold.render({ bare: true });
    expect(f.head.hidden).toBe(true);
    expect(f.body.hidden).toBe(false);
  });
});
