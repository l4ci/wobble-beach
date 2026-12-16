import { afterEach, describe, expect, it, vi } from 'vitest';
import { ElementFake, fakeDom } from './fake-dom';

afterEach(() => { vi.unstubAllGlobals(); });

describe('2454 shared DOM doubles', () => {
  it('fails a lookup of an id the test declares absent, through every lookup path', () => {
    const dom = fakeDom({ absent: ['pf-reset', /^gone-/] });
    expect(() => dom.get('pf-reset')).toThrow('absent element looked up: #pf-reset');
    expect(() => document.getElementById('gone-1')).toThrow('absent element looked up: #gone-1');
    expect(() => dom.get('pf-name').querySelector('#gone-2')).toThrow('absent element looked up: #gone-2');
    expect(() => dom.root.insertAdjacentHTML('beforeend', '<i id="pf-reset"></i>')).toThrow('absent element looked up: #pf-reset');
  });

  it('creates any other node once, on first lookup or from inserted markup', () => {
    const dom = fakeDom({ absent: ['pf-reset'] });
    dom.root.insertAdjacentHTML('beforeend', '<b id="a"></b>');
    expect(dom.has('a')).toBe(true);
    expect(dom.has('b')).toBe(false);
    expect(document.getElementById('b')).toBe(dom.get('b'));
    expect(dom.html()).toBe('<b id="a"></b>');
  });

  it('keeps the last listener per event, or every listener with listenerList', () => {
    const calls: string[] = [];
    const last = fakeDom().get('x');
    last.addEventListener('click', () => calls.push('one'));
    last.addEventListener('click', () => calls.push('two'));
    last.click();
    const list = fakeDom({ listenerList: true }).get('x');
    list.addEventListener('click', () => calls.push('three'));
    list.addEventListener('click', () => calls.push('four'));
    list.fire('click');
    expect(calls).toEqual(['two', 'three', 'four']);
  });

  it('adds per-node members with extend and starts hidden on request', () => {
    const dom = fakeDom({ hidden: true, extend: id => ({ focused: 0, label: `node ${id ?? 'created'}` }) });
    expect(dom.get('x')).toMatchObject({ hidden: true, focused: 0, label: 'node x' });
    expect(document.createElement('div')).toMatchObject({ label: 'node created' });
  });

  it('ElementFake keeps a parent and child tree and blocks clicks while disabled', () => {
    const parent = new ElementFake(), child = new ElementFake();
    let clicks = 0;
    parent.append(child);
    child.addEventListener('click', () => clicks++);
    child.click();
    child.disabled = true;
    child.click();
    expect([child.parentElement, parent.descendants(), clicks]).toEqual([parent, [child], 1]);
  });
});
