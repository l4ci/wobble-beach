import { expect, it } from 'vitest';
import { linkIcon } from '../../../src/ui/components/link-icon';

it('draws a decorative line icon in an anchor that opens a new tab safely', () => {
  const html = linkIcon('https://example.org/', 'Example "site" <new tab>');
  expect(html).toContain('href="https://example.org/"');
  expect(html).toContain('target="_blank"');
  expect(html).toContain('rel="noopener noreferrer"');
  expect(html).toContain('aria-label="Example &quot;site&quot; &lt;new tab>"');
  expect(html).toContain('aria-hidden="true"');
  expect(html).not.toMatch(/fill="(?!none)/);
});
