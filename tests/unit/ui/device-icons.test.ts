import { afterEach, describe, expect, it, vi } from 'vitest';
import { deviceIcon, deviceLabel } from '../../../src/ui/components/device-icons';
import { renderChipLabel } from '../../../src/ui/components/chips';
import { icon } from '../../../src/ui/components/icon';
import { registry } from '../../../src/render/icons/device-registry';
import { stubDocument } from './fake-dom';
import { profileDeviceOptions } from '../../../src/ui/components/device-options';

afterEach(() => vi.unstubAllGlobals());

describe('canonical device decorations', () => {
  it('shares the approved keyboard drawing and keeps auto undecorated', () => {
    expect(deviceIcon('wasd')).toEqual(deviceIcon('arrows'));
    expect(deviceIcon('wasd')?.registry).toBe(registry);
    expect(deviceIcon('auto')).toBeUndefined();
    expect(deviceLabel('wasd', 'WASD')).toContain(icon('device:keyboard', registry));
  });

  it('escapes literal labels in HTML legends and hides the redundant drawing', () => {
    const label = deviceLabel('mouse', '<img src=x onerror="attack()"> & Maus');
    expect(label).toContain('&lt;img');
    expect(label).toContain('&amp; Maus');
    expect(label).not.toContain('<img');
    expect(label).toContain('aria-hidden="true"');
    expect(label).not.toContain('role="img"');
  });

  it('renders chip text literally and limits innerHTML to the approved drawing', () => {
    const drawing = { className: '', innerHTML: '', setAttribute: vi.fn() };
    const prepend = vi.fn();
    stubDocument({ createElement: () => drawing, createTextNode: (value: string) => value });
    const button = { textContent: '', prepend };
    const label = '<img src=x onerror="attack()">';
    renderChipLabel(button as unknown as HTMLButtonElement, { label, icon: deviceIcon('touch') });
    expect(button.textContent).toBe(label);
    expect(drawing.setAttribute).toHaveBeenCalledWith('data-icon', 'device:touch');
    expect(drawing.innerHTML).toBe(icon('device:touch', registry));
    expect(drawing.innerHTML).not.toContain(label);
    expect(prepend).toHaveBeenCalledWith(drawing, ' ');
  });

  it('retains decoration for unavailable saved assignments and disconnected pads', () => {
    const options = profileDeviceOptions({ hasFine: false, hasCoarse: true, hasTilt: false, hasGamepadApi: true,
      deviceEnv: () => ({ gamepads: 0, coarseOnly: true, shortSide: 400 }) }, 'wasd');
    expect(options.find(o => o.value === 'wasd')?.icon?.id).toBe('device:keyboard');
    const pad = options.find(o => o.value === 'gamepad');
    expect(pad?.disabled).toBe(true);
    expect(pad?.icon?.id).toBe('device:gamepad');
    expect(pad?.tip).toBeTruthy();
  });
});
