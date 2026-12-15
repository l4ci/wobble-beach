import { afterEach, describe, expect, it, vi } from 'vitest';
import { deviceSelectionChips, inputSelectionChips } from '../../../src/ui/components/input-selection';
import type { ChipOption } from '../../../src/ui/components/chips';
import type { Device } from '../../../src/config/types';
import { stubDocument } from './fake-dom';

/** Just the members the two pickers read: a host that holds buttons and buttons that keep one click handler. */
function button() {
  let click: (() => void) | null = null;
  return {
    className: '', title: '', textContent: '', disabled: false,
    setAttribute() {}, querySelector: () => null, prepend() {},
    addEventListener: (event: string, handler: () => void) => { if (event === 'click') click = handler; },
    click: () => click?.(),
  };
}
type Button = ReturnType<typeof button>;
function picker() {
  const buttons: Button[] = [];
  return {
    buttons, isConnected: true, closest: () => null,
    set innerHTML(_: string) { buttons.length = 0; },
    appendChild: (b: Button) => { buttons.push(b); },
    contains: (b: Button) => buttons.includes(b),
  };
}
type Picker = ReturnType<typeof picker>;

const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const options: ChipOption<Device>[] = [
  { value: 'gamepad', label: 'Gamepad' }, { value: 'touch', label: 'Touch' }, { value: 'tilt', label: 'Tilt' },
];

/** Both pickers behind one interface: render with a selection, see what they commit. */
function setup(kind: 'device' | 'input', selected: Device = 'touch') {
  const env = { gamepads: 1 };
  const requestTilt = vi.fn<() => Promise<boolean>>(async () => true);
  const ctx = {
    hasFine: false, hasCoarse: true, hasTilt: true, hasGamepadApi: true,
    deviceEnv: () => ({ gamepads: env.gamepads, coarseOnly: true, shortSide: 400 }),
    actions: { requestTilt }, query: { tiltDenied: false },
  };
  const el = picker();
  const committed: unknown[] = [];
  let current = true;
  const render = () => {
    if (kind === 'device') deviceSelectionChips(el as unknown as HTMLElement, ctx, options, selected, v => committed.push(v), () => current);
    else inputSelectionChips(el as unknown as HTMLElement, ctx, [selected as 'touch'], v => committed.push(v), () => current);
  };
  render();
  return { el, env, requestTilt, committed, render, leave: () => { current = false; } };
}
/** Both pickers list the same three chips in canonical order. */
const chip = (el: Picker, device: Device) => el.buttons[options.findIndex(o => o.value === device)];
/** The pickers create their buttons, and chip labels their icon, through `document`. */
const dom = () => stubDocument({
  createElement: (tag: string) => tag === 'button' ? button() : { className: '', innerHTML: '', setAttribute() {} },
  createTextNode: (text: string) => ({ textContent: text }),
});

afterEach(() => { vi.unstubAllGlobals(); });

describe.each(['device', 'input'] as const)('%s picker click guard', kind => {
  it('commits a plain choice while the picker is current', () => {
    dom();
    const { el, committed } = setup(kind);
    chip(el, 'gamepad').click();
    expect(committed).toHaveLength(1);
  });

  it('never commits a gamepad that disappeared between render and click', () => {
    dom();
    const { el, env, committed } = setup(kind);
    env.gamepads = 0;
    chip(el, 'gamepad').click();
    expect(committed).toEqual([]);
    expect(chip(el, 'gamepad').disabled).toBe(true);
  });

  it('asks no sensor permission and commits nothing once the picker is no longer current', async () => {
    dom();
    const { el, requestTilt, committed, leave } = setup(kind);
    leave();
    chip(el, 'tilt').click(); chip(el, 'gamepad').click();
    await flush();
    expect(requestTilt).not.toHaveBeenCalled();
    expect(committed).toEqual([]);
  });

  it('commits Tilt only after a grant, and keeps the previous choice on a refusal or a throw', async () => {
    dom();
    const granted = setup(kind);
    chip(granted.el, 'tilt').click();
    expect(granted.requestTilt).toHaveBeenCalledTimes(1);
    expect(granted.committed).toEqual([]);
    await flush();
    expect(granted.committed).toHaveLength(1);

    const refused = setup(kind);
    refused.requestTilt.mockResolvedValue(false);
    chip(refused.el, 'tilt').click();
    await flush();
    expect(refused.committed).toEqual([]);

    const thrown = setup(kind);
    thrown.requestTilt.mockImplementation(() => { throw new Error('no sensor'); });
    expect(() => chip(thrown.el, 'tilt').click()).not.toThrow();
    await flush();
    expect(thrown.committed).toEqual([]);
  });

  it('drops a grant that resolves after a newer render', async () => {
    dom();
    const { el, render, committed } = setup(kind);
    const tilt = chip(el, 'tilt');
    tilt.click();
    render();
    await flush();
    expect(committed).toEqual([]);
  });

  it('asks no permission again when Tilt is already the choice', async () => {
    dom();
    const { el, requestTilt } = setup(kind, 'tilt');
    chip(el, 'tilt').click();
    await flush();
    expect(requestTilt).not.toHaveBeenCalled();
  });
});
