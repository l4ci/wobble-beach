import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nativeDialog } from '../../../src/ui/components/native-dialog';
import { stubDocument } from './fake-dom';
import { dismissStack } from '../../../src/ui/dismiss-stack';

type Listener = (event: { target: unknown; preventDefault(): void; stopPropagation(): void }) => void;

/** A dialog double: records listeners and attributes; `showModal`/`close` flip `open`. */
function fakeDialog() {
  const listeners = new Map<string, Listener[]>();
  const attributes = new Map<string, string>();
  const dialog = {
    open: false,
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    addEventListener: (name: string, fn: Listener) => listeners.set(name, [...(listeners.get(name) ?? []), fn]),
    showModal() { dialog.open = true; },
    close() { dialog.open = false; },
  };
  const fire = (name: string, target: unknown = dialog) => {
    const event = { target, prevented: false, stopped: false, preventDefault() { event.prevented = true; }, stopPropagation() { event.stopped = true; } };
    for (const fn of listeners.get(name) ?? []) fn(event);
    return event;
  };
  return { dialog, attributes, listeners, fire, el: dialog as unknown as HTMLDialogElement };
}

class FakeElement { focused = 0; options: unknown = undefined; isConnected = true; focus(options?: unknown) { this.focused++; this.options = options; } }

function setup(dimTap?: boolean) {
  vi.stubGlobal('HTMLElement', FakeElement);
  const origin = new FakeElement(), first = new FakeElement();
  stubDocument({ activeElement: origin });
  const fake = fakeDialog();
  const dismiss = vi.fn();
  const modal = nativeDialog(fake.el, { dismiss, dimTap });
  return { ...fake, origin, first, dismiss, modal, firstEl: first as unknown as HTMLElement };
}

// Dialogs other tests left open stay on the page's one Back stack: take them off.
afterEach(() => { vi.unstubAllGlobals(); while (dismissStack.back()); });

describe('nativeDialog', () => {
  it('sets closedby="any" so a backdrop tap is a light dismiss', () => {
    expect(setup().attributes.get('closedby')).toBe('any');
  });

  it('Escape and light dismiss reach dismiss and leave the dialog open for the owner to answer', () => {
    const { modal, fire, dismiss, dialog, firstEl } = setup();
    modal.show(firstEl);
    const cancel = fire('cancel');
    expect(cancel.prevented).toBe(true);
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(true);
  });

  it('keeps keys pressed inside from reaching the global controls', () => {
    expect(setup().fire('keydown').stopped).toBe(true);
  });

  it('Back (gamepad B, the X) reaches dismiss while the dialog is open, and passes on once it is closed (#2221)', () => {
    const { modal, dismiss, firstEl } = setup();
    modal.show(firstEl);
    expect(dismissStack.back()).toBe(true);
    expect(dismiss).toHaveBeenCalledTimes(1);
    modal.close();
    expect(dismissStack.back()).toBe(false);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('a close the dialog makes itself (form, light dismiss) also takes it off the Back stack', () => {
    const { modal, dismiss, firstEl, dialog, fire } = setup();
    modal.show(firstEl);
    dialog.close(); fire('close');
    expect(dismissStack.back()).toBe(false);
    expect(dismiss).not.toHaveBeenCalled();
  });

  it('a late close event after close() and a new show() keeps the new Back layer', () => {
    const { modal, dismiss, firstEl, fire } = setup();
    modal.show(firstEl);
    modal.close();
    modal.show(firstEl);
    fire('close');   // the event of the first close arrives a task later, with the dialog open again
    expect(dismissStack.back()).toBe(true);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('show focuses the given control and close gives the focus back to the opener without scrolling', () => {
    const { modal, origin, first, firstEl } = setup();
    modal.show(firstEl);
    expect(first.focused).toBe(1);
    modal.close();
    expect(origin.focused).toBe(1);
    expect(origin.options).toEqual({ preventScroll: true });
  });

  it('show on an open dialog focuses again but keeps the first opener', () => {
    const { modal, origin, first, firstEl } = setup();
    modal.show(firstEl);
    stubDocument({ activeElement: first });
    modal.show(firstEl);
    expect(first.focused).toBe(2);
    modal.close();
    expect(origin.focused).toBe(1);
  });

  it('close(false) leaves the focus alone; close on a closed dialog does nothing', () => {
    const { modal, origin, firstEl } = setup();
    modal.show(firstEl);
    modal.close(false);
    modal.close();
    expect(origin.focused).toBe(0);
  });

  it('with dimTap, a press and release both on the dim dismiss', () => {
    const { fire, dismiss, dialog } = setup(true);
    fire('pointerdown'); fire('pointerup'); fire('click');
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(false);
  });

  it('with dimTap, a drag between board and dim does not dismiss', () => {
    const { fire, dismiss } = setup(true);
    const board = {};
    fire('pointerdown', board); fire('pointerup'); fire('click');
    fire('pointerdown'); fire('pointerup', board); fire('click');
    expect(dismiss).not.toHaveBeenCalled();
  });

  it('without dimTap a click on the dialog box is not a dismiss', () => {
    const { listeners } = setup();
    expect(listeners.has('click')).toBe(false);
  });
});

// AC-1 (#1825): the three question dialogs open through this module; no copy of its handlers stays in them.
describe('dialog owners', () => {
  for (const name of ['fullscreen-offer', 'referral-offer', 'navigation-leave']) {
    it(`${name} uses nativeDialog and keeps no copy of its mechanics`, () => {
      const source = readFileSync(new URL(`../../../src/ui/components/${name}.ts`, import.meta.url), 'utf8');
      expect(source).toContain("from './native-dialog'");
      for (const copy of ['closedby', 'pressedOnDim', "'cancel'", "'keydown'", 'showModal', 'activeElement']) expect(source, copy).not.toContain(copy);
    });
  }
});
