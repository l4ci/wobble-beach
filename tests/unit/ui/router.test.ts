import { describe, expect, it } from 'vitest';
import { ScreenRouter } from '../../../src/ui/router';

const fake = () => ({ hidden: true });

function build() {
  const r = new ScreenRouter();
  const el = { a: fake(), b: fake(), c: fake(), o: fake() };
  r.register({ id: 'a', group: 'menu', primary: 'a-go' }, el.a);
  r.register({ id: 'b', group: 'menu', back: 'a' }, el.b);
  r.register({ id: 'c', group: 'menu', back: () => (el.a.hidden ? 'b' : null) }, el.c);
  r.register({ id: 'o', group: 'overlay' }, el.o);
  return { r, el };
}

describe('ScreenRouter', () => {
  it('show hides siblings in same group only', () => {
    const { r, el } = build();
    el.a.hidden = false; el.o.hidden = false;
    r.show('b');
    expect([el.a.hidden, el.b.hidden, el.c.hidden]).toEqual([true, false, true]);
    expect(el.o.hidden).toBe(false);
  });

  it('visible returns the first non-hidden in registration order', () => {
    const { r, el } = build();
    expect(r.visible()).toBeNull();
    el.c.hidden = false; el.b.hidden = false;
    expect(r.visible()).toBe('b');
    el.a.hidden = false;
    expect(r.visible()).toBe('a');
  });

  it('visible honours registration precedence across groups (overlay registered first wins)', () => {
    const r = new ScreenRouter();
    // adapter mapping to a class flag, like #tour
    const cls = new Set<string>(['hidden']);
    const tour = { get hidden() { return cls.has('hidden'); }, set hidden(v: boolean) { if (v) cls.add('hidden'); else cls.delete('hidden'); } };
    const panel = fake();
    r.register({ id: 'tour', group: 'overlay' }, tour);
    r.register({ id: 'm-step1', group: 'menu' }, panel);
    panel.hidden = false; tour.hidden = false;
    expect(r.visible()).toBe('tour');
    r.hide('tour');
    expect(cls.has('hidden')).toBe(true);
    expect(r.visible()).toBe('m-step1');
  });

  it('hideAll(group) hides only that group, hideAll() hides everything', () => {
    const { r, el } = build();
    el.a.hidden = false; el.o.hidden = false;
    r.hideAll('menu');
    expect(el.a.hidden).toBe(true);
    expect(el.o.hidden).toBe(false);
    r.hideAll();
    expect(el.o.hidden).toBe(true);
  });

  it('backOf resolves string and function targets', () => {
    const { r, el } = build();
    expect(r.backOf('b')).toBe('a');
    expect(r.backOf('a')).toBeNull();
    expect(r.backOf('zzz')).toBeNull();
    expect(r.backOf('c')).toBe('b');
    el.a.hidden = false;
    expect(r.backOf('c')).toBeNull();
  });

  it('primaryOf returns the registered primary or null', () => {
    const { r } = build();
    expect(r.primaryOf('a')).toBe('a-go');
    expect(r.primaryOf('b')).toBeNull();
  });
});
