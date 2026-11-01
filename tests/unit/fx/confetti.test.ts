import { describe, expect, it } from 'vitest';
import { updateConfetti } from '../../../src/fx/confetti';
import { createFxState } from '../../../src/fx/state';
import { mkBlob } from '../../../src/sim/blob';

function setup() {
  return {
    particlesOn: true, phase: 'over', tickFrame: 4, zoomActive: true,
    view: { x0: 0, x1: 800, y0: 0, y1: 450 },
    blobs: [mkBlob(200, '#orange', '#peach', 'A'), mkBlob(600, '#blue', '#sky', 'B')],
    faces: [{ kind: 'lost' }, { kind: 'cheer' }],
  };
}

describe('victory confetti', () => {
  it('uses the cheering host face to choose winner colours without a sim face', () => {
    const st = createFxState();
    updateConfetti(st, { next: () => 0.5 }, setup());
    expect(st.confetti).toHaveLength(1);
    expect(st.confetti[0]).toMatchObject({ color: '#sky', life: 400, y: -10 });
  });

  it.each([
    { particlesOn: false }, { phase: 'point' }, { tickFrame: 5 }, { zoomActive: false },
    { faces: [{ kind: 'neutral' }, { kind: 'lost' }] },
  ])('does not rain confetti when a prerequisite is missing: %j', overrides => {
    const st = createFxState();
    updateConfetti(st, { next: () => 0.5 }, { ...setup(), ...overrides });
    expect(st.confetti).toHaveLength(0);
  });
});
