import { afterEach, describe, expect, it, vi } from 'vitest';
import { chips } from '../../../src/ui/components/chips';
import { colorOptions } from '../../../src/ui/components/color-options';
import { deviceSelectionChips } from '../../../src/ui/components/input-selection';
import { renderSlot } from '../../../src/ui/components/slot';
import { colorLabel } from '../../../src/data/colors';
import { t } from '../../../src/i18n';
import { ElementFake, elementDom } from './fake-dom';

afterEach(() => { vi.unstubAllGlobals(); });

const host = () => { elementDom(); return new ElementFake(); };
const dom = (el: ElementFake) => el as unknown as HTMLElement;
const pressed = (el: ElementFake) => el.children.map(b => b.getAttribute('aria-pressed'));

describe('2867 selected chip for screen readers', () => {
  it('marks the selected chip as pressed and every other chip as not pressed', () => {
    const el = host();
    chips(dom(el), [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C', disabled: true }], 'b', () => {});
    expect(pressed(el)).toEqual(['false', 'true', 'false']);
  });

  it('moves the state when the player picks another chip', () => {
    const el = host();
    let value = 1;
    const render = (): void => chips(dom(el), [{ value: 1, label: 'One' }, { value: 2, label: 'Two' }], value, v => { value = v; render(); });
    render();
    el.children[1].click();
    expect(pressed(el)).toEqual(['false', 'true']);
  });

  it('keeps the state in a locked row, which stays readable', () => {
    const el = host();
    chips(dom(el), [{ value: false, label: 'Off' }, { value: true, label: 'On' }], true, () => {}, true);
    expect(pressed(el)).toEqual(['false', 'true']);
  });

  it('gives the single-choice device picker the same state', () => {
    const el = host();
    deviceSelectionChips(dom(el), { deviceEnv: () => ({ gamepads: 0, coarseOnly: false, shortSide: 900 }), actions: { requestTilt: async () => false } },
      [{ value: 'wasd', label: 'WASD' }, { value: 'mouse', label: 'Mouse' }], 'mouse', () => {}, () => true);
    expect(pressed(el)).toEqual(['false', 'true']);
  });

  it('gives a row of actions no state: attaching a profile selects nothing', () => {
    elementDom();
    const slot = renderSlot({ label: 'P1', color: 'Rot', name: 'Anna', colors: [], profiles: [{ id: 'p', name: 'Ben' }],
      onDetach() {}, onName() {}, onRnd() {}, onColor() {}, onAttach() {}, onDevice() {} }) as unknown as ElementFake;
    const attach = slot.children.at(-1)!;
    expect(attach.children).toHaveLength(1);
    expect(pressed(attach)).toEqual([null]);
  });

  it('names each colour chip by its translated colour, also when the other player has it', () => {
    const el = host();
    chips(dom(el), colorOptions(['Rot', 'Blau'], 'Blau'), 'Rot', () => {});
    expect(el.children.map(b => b.textContent || b.title)).toEqual([t('screens.common.random'), colorLabel('Rot'), colorLabel('Blau') + t('menu.chip.taken')]);
    expect(pressed(el)).toEqual(['false', 'true', 'false']);
  });
});
