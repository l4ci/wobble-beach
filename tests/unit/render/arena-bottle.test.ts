import { describe, expect, it } from 'vitest';
import { discoveries } from '../../../src/render/arenas/discoveries';
import { recordingCanvas } from '../fx/recording-canvas';

/** The bottle floats at about (287, 462) in the beach scene at time 0. */
function beach() {
  let spent = false;
  const canvas = recordingCanvas({ width: 1000, height: 600 });
  const extras = discoveries(canvas.ctx, 'beach', false, () => {}, { spent: () => spent, spend: () => { spent = true; } });
  return { extras, canvas, spent: () => spent };
}

describe('message bottle on the beach', () => {
  it('opens once: the first tap shows the message, the same spot does nothing afterwards', () => {
    const { extras, spent } = beach();
    extras.draw(0, true);
    expect(extras.interact(287, 462, 'water', true)).toBe(true);
    expect(spent()).toBe(true);
    extras.draw(10, true);   // the message is long over
    expect(extras.interact(287 + 24 * Math.sin(10 * 0.71), 462 + 2.7 * Math.sin(30), 'water', true)).toBe(false);
  });

  it('does not paint the bottle once it was opened', () => {
    const fresh = beach();
    fresh.extras.draw(0, true);
    const withBottle = fresh.canvas.calls.length;
    const used = beach();
    used.extras.draw(0, true);
    used.extras.interact(287, 462, 'water', true);
    const before = used.canvas.calls.length;
    used.extras.draw(20, true);   // message finished
    const after = used.canvas.calls.length - before;
    expect(withBottle).toBeGreaterThan(0);
    expect(after).toBe(0);
  });

  it('does not open without the sea', () => {
    const { extras, spent } = beach();
    extras.draw(0, false);
    expect(extras.interact(287, 462, 'water', false)).toBe(false);
    expect(spent()).toBe(false);
  });
});
