import { describe, expect, it } from 'vitest';
import { esc } from '../../../src/ui/dom';

describe('esc', () => {
  it('encodes all five HTML-special characters', () => {
    expect(esc(`& < > " '`)).toBe('&amp; &lt; &gt; &quot; &#39;');
  });
  it('leaves text without those characters unchanged', () => {
    expect(esc('Wobble Beach 42')).toBe('Wobble Beach 42');
  });
});
