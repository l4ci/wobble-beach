import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../../../src/ui/markdown';

describe('renderMarkdown', () => {
  it('renders paragraphs, bold and italic', () => {
    expect(renderMarkdown('Hello **big** and *small* world\n\nSecond')).toBe('<p>Hello <strong>big</strong> and <em>small</em> world</p><p>Second</p>');
  });
  it('renders headings below the article headline', () => {
    expect(renderMarkdown('# One\n## Two\n### Three')).toBe('<h3>One</h3><h3>Two</h3><h4>Three</h4>');
  });
  it('renders unordered and ordered lists', () => {
    expect(renderMarkdown('- a\n- **b**\n\n1. x\n2. y')).toBe('<ul><li>a</li><li><strong>b</strong></li></ul><ol><li>x</li><li>y</li></ol>');
  });
  it('renders https links that open in a new tab without opener', () => {
    expect(renderMarkdown('[Site](https://example.com/a?b=1&c=2)')).toBe('<p><a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">Site</a></p>');
  });
  it('never emits raw HTML from the source', () => {
    const out = renderMarkdown('<script>alert(1)</script> <img src=x onerror=alert(1)> **<b>x</b>**');
    expect(out).not.toMatch(/<script|<img|<b>/);
    expect(out).toContain('&lt;script&gt;');
  });
  it('drops links with unsafe or relative targets but keeps the text', () => {
    for (const url of ['javascript:alert(1)', 'data:text/html,x', 'JaVaScRiPt:alert(1)', '/relative', '//evil.example']) {
      const out = renderMarkdown(`[click](${url})`);
      expect(out).not.toContain('<a');
      expect(out).not.toContain('href');
      expect(out).toContain('click');
    }
  });
  it('cannot break out of the href attribute', () => {
    const out = renderMarkdown('[x](https://e.com/"onmouseover="alert(1))');
    expect(out).not.toMatch(/"onmouseover=/);
    expect(out.match(/<a /g)?.length ?? 0).toBeLessThanOrEqual(1);
  });
  it('does not turn emphasis markers inside an address into markup', () => {
    const out = renderMarkdown('[x](https://e.com/*a*b**c**)');
    expect(out).not.toContain('<em>');
    expect(out).not.toContain('<strong>');
  });
  it('returns an empty string for blank input', () => {
    expect(renderMarkdown('  \n\n ')).toBe('');
  });
});
