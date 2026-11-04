import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/styles/screens/mode-select.css', 'utf8');

/** Declarations of the rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const esc = selector.replace(/[.>]/g, '\\$&');
  return new RegExp(`${esc}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
}

describe('Pick your game group labels', () => {
  it('keep the white outlined .label look, not black text', () => {
    const decl = rule('.group>.label');
    expect(decl).not.toMatch(/(^|;)\s*color\s*:\s*var\(--ink\)/);
    expect(decl).not.toMatch(/background\s*:/);
  });
});
