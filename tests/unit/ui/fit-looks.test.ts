import { describe, expect, it } from 'vitest';
import { fitLooks } from '../../../src/ui/components/fit-looks';

const LOOKS = [[], ['snug'], ['snug', 'bare']];
/** A card whose overflow depends on the classes it wears: `over[n]` for `n` of them. */
function card(over: readonly number[]) {
  const worn = new Set<string>();
  const el = {
    classList: { toggle: (name: string, on: boolean) => { if (on) worn.add(name); else worn.delete(name); } },
    clientHeight: 500, get scrollHeight() { return 500 + over[worn.size]!; },
  };
  fitLooks(el as unknown as HTMLElement, LOOKS);
  return [...worn];
}

describe('fitLooks', () => {
  it('keeps the roomiest look that fits', () => {
    expect(card([0, 0, 0])).toEqual([]);
    expect(card([40, 0, 0])).toEqual(['snug']);
    expect(card([40, 8, 0])).toEqual(['snug', 'bare']);
  });
  it('keeps the roomiest look where every one scrolls far', () => {
    expect(card([300, 260, 180])).toEqual([]);
  });
  it('leaves a look that scrolls by a few pixels for one that scrolls far', () => {
    expect(card([9, 40, 30])).toEqual(['snug']);
  });
});
