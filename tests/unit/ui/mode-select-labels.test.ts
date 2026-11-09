import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/styles/screens/mode-select.css', 'utf8');

/** Declarations of the rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const esc = selector.replace(/[.>]/g, '\\$&');
  return new RegExp(`${esc}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
}

describe('Pick your game group labels', () => {
  // Mode select is a card now (#609): the labels sit on the card surface, so they use ink text, not white.
  it('use ink text on the card surface without their own background', () => {
    const decl = rule('.group>.label');
    expect(decl).toMatch(/(^|;)\s*color\s*:\s*var\(--ink\)/);
    expect(decl).not.toMatch(/background\s*:/);
  });
});
