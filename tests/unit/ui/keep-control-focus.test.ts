import { afterEach, expect, it, vi } from 'vitest';
import { keepControlFocus } from '../../../src/ui/components/chips';

/** A tree double with the few selectors the focus rule uses. */
class El {
  children: El[] = []; parentElement: El | null = null;
  id = ''; className = ''; disabled = false; scrollTop = 0; scrollLeft = 0;
  get isConnected(): boolean { return !!doc.root?.contains(this); }
  constructor(readonly tagName: string, init: Partial<Pick<El, 'id' | 'className'>> = {}) { Object.assign(this, init); }
  add(...kids: El[]): this { for (const k of kids) { k.parentElement = this; this.children.push(k); } return this; }
  clear(): void { for (const k of this.children) k.parentElement = null; this.children = []; }
  all(): El[] { return this.children.flatMap(k => [k, ...k.all()]); }
  querySelectorAll(sel: string): El[] { expect(sel).toBe('button'); return this.all().filter(e => e.tagName === 'BUTTON'); }
  contains(n: El | null): boolean { return !!n && (n === this || this.all().includes(n)); }
  closest(sel: string): El | null {
    const hit = (e: El): boolean => sel === '[id]:not(button)' ? !!e.id && e.tagName !== 'BUTTON' : sel === '.slot' ? e.className.split(' ').includes('slot') : false;
    for (let e: El | null = this; e; e = e.parentElement) if (hit(e)) return e;
    return null;
  }
  focus(): void { doc.activeElement = this; }
}
const doc: { activeElement: El | null; root: El | null; getElementById(id: string): El | null } = {
  activeElement: null, root: null,
  getElementById(id) { return doc.root?.all().find(e => e.id === id) ?? null; },
};
const button = (): El => new El('BUTTON');
afterEach(() => { vi.unstubAllGlobals(); doc.activeElement = null; doc.root = null; });

function card(): El {
  const c = new El('DIV', { id: 'm-card' }); doc.root = new El('BODY').add(c);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('HTMLButtonElement', El);   // node has no DOM classes; the double stands in for a button check
  return c;
}

it('a row redraw puts focus back on the button at the same index', () => {
  const c = card(), row = new El('SPAN', { id: 'c-sets', className: 'chips' });
  c.add(row.add(button(), button(), button()));
  row.children[1]!.focus();
  keepControlFocus(c as unknown as HTMLElement, () => { row.clear(); row.add(button(), button(), button()); });
  expect(doc.activeElement).toBe(row.children[1]);
});

it('a Settings device row keeps the index when its own pick removes a chip', () => {
  // A saved device that is no longer available is listed (disabled) only while selected; picking another drops it.
  const c = card(), row = new El('SPAN', { id: 'c-settings-dev1', className: 'chips' });
  c.add(row.add(button(), button(), button()));
  row.children[1]!.focus();
  keepControlFocus(c as unknown as HTMLElement, () => { row.clear(); row.add(button(), button()); });
  expect(doc.activeElement).toBe(row.children[1]);
  expect(row.contains(doc.activeElement)).toBe(true);
});

it('a slot list whose button count changed leaves focus alone', () => {
  const c = card(), list = new El('DIV', { id: 't-players', className: 'slots' });
  const slot = (): El => new El('DIV', { className: 'slot' }).add(button(), button());
  c.add(list.add(slot(), slot()));
  const focused = list.children[1]!.children[0]!; focused.focus();
  keepControlFocus(c as unknown as HTMLElement, () => { list.clear(); list.add(slot(), slot(), slot()); });
  expect(doc.activeElement).toBe(focused);   // the old, detached button: nothing was refocused
});

it('a slot list with the same count keeps the index', () => {
  const c = card(), list = new El('DIV', { id: 'm-slots', className: 'slots' });
  const slot = (): El => new El('DIV', { className: 'slot' }).add(button(), button());
  c.add(list.add(slot(), slot()));
  list.children[1]!.children[1]!.focus();
  keepControlFocus(c as unknown as HTMLElement, () => { list.clear(); list.add(slot(), slot()); });
  expect(doc.activeElement).toBe(list.children[1]!.children[1]);
});

for (const [screen, start] of [['tournament setup', 't-start'], ['match setup', 'm-play']] as const) {
  it(`${screen}: a redraw that changes the button count before #${start} leaves focus on it`, () => {
    // A pad disconnect turns a slot's one dropdown button into two device chips; Start/Play is not redrawn, the Back X follows it.
    const c = card(), list = new El('DIV', { id: 'slots' }), go = new El('BUTTON', { id: start });
    const slot = (devices: number): El => new El('DIV', { className: 'slot' }).add(new El('DIV').add(...Array.from({ length: devices }, button)));
    c.add(button(), list.add(slot(1), slot(1)), new El('DIV', { className: 'actions' }).add(go), button());
    go.focus();
    keepControlFocus(c as unknown as HTMLElement, () => { list.clear(); list.add(slot(2), slot(2)); });
    expect(doc.activeElement).toBe(go);
  });
}

it('without a focused button the redraw only runs', () => {
  const c = card(); let runs = 0;
  keepControlFocus(c as unknown as HTMLElement, () => { runs++; });
  expect(runs).toBe(1);
  expect(doc.activeElement).toBeNull();
});
