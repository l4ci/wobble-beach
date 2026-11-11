import { afterEach, describe, expect, it, vi } from 'vitest';
import { $, closestTarget } from '../../../src/ui/dom';

afterEach(() => { vi.unstubAllGlobals(); });

describe('$', () => {
  it('returns the element with that id', () => {
    const el = { id: 'x' };
    vi.stubGlobal('document', { getElementById: (id: string) => id === 'x' ? el : null });
    expect($('x')).toBe(el);
  });

  it('throws and names the id when the element is missing', () => {
    vi.stubGlobal('document', { getElementById: () => null });
    expect(() => $('gone')).toThrow('Missing element #gone');
  });
});

describe('closestTarget', () => {
  it('asks the target for the nearest match', () => {
    const match = { id: 'hit' };
    const target = { closest: (selector: string) => selector === 'button' ? match : null };
    expect(closestTarget({ target } as unknown as Event, 'button')).toBe(match);
    expect(closestTarget({ target } as unknown as Event, 'a')).toBeNull();
  });

  it('gives null for a target without closest or without a target', () => {
    expect(closestTarget({ target: {} } as unknown as Event, 'button')).toBeNull();
    expect(closestTarget({ target: null } as unknown as Event, 'button')).toBeNull();
  });
});
