import { afterEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { $, $opt, closestTarget } from '../../../src/ui/dom';
import { stubDocument } from './fake-dom';

afterEach(() => { vi.unstubAllGlobals(); });

describe('$', () => {
  it('returns the element with that id', () => {
    const el = { id: 'x' };
    stubDocument({ getElementById: (id: string) => id === 'x' ? el : null });
    expect($('x')).toBe(el);
  });

  it('throws and names the id when the element is missing', () => {
    stubDocument({ getElementById: () => null });
    expect(() => $('gone')).toThrow('Missing element #gone');
  });
});

describe('$opt', () => {
  it('gives null for a missing id and the element for a present one', () => {
    const el = { id: 'x' };
    stubDocument({ getElementById: (id: string) => id === 'x' ? el : null });
    expect($opt('x')).toBe(el);
    expect($opt('gone')).toBeNull();
  });
});

/** Every call site that must keep the old null tolerance of `$`. A new entry needs a reason; `$` itself throws. */
const NULLABLE_SITES = [
  "src/ui/keyboard-nav.ts: $opt('app-controls')",
  "src/ui/keyboard-nav.ts: $opt('app-controls')",
  // The search indicator (#1719) is mounted with the match screens; frames and screens without it keep their focus list.
  "src/ui/keyboard-nav.ts: $opt('online-quick-bar')",
  'src/ui/keyboard-nav.ts: $opt(id)',
  'src/ui/keyboard-nav.ts: $opt(p)',
  // The Sets purchase button lives in a conditional bar; a profile/economy refresh can remove the bar before focus is restored.
  "src/ui/screens/inventory.ts: $opt('inv-buy')",
  // The wardrobe's colour strip lives in the selected-item bar, which is empty while no item is selected (#1683).
  "src/ui/screens/inventory.ts: $opt('inv-vbar')",
  "src/ui/screens/inventory.ts: $opt('inv-vbar')",
  "src/ui/screens/inventory.ts: $opt('inv-vbar')",
  // A render that keeps the trial item gives focus back to the rebuilt Buy/Equip or Cancel button, which the render may have removed (PR #1745 review).
  'src/ui/screens/inventory.ts: $opt(barButton)',
];

describe('null-tolerant lookups', () => {
  it('are exactly the listed sites', () => {
    const found: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (path.endsWith('.ts') && !path.endsWith('ui/dom.ts')) {
          for (const m of readFileSync(path, 'utf8').matchAll(/\$opt(?:<\w+>)?\(([^)]*)\)/g)) found.push(`${path}: $opt(${m[1]})`);
        }
      }
    };
    walk('src');
    expect(found.sort()).toEqual([...NULLABLE_SITES].sort());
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
