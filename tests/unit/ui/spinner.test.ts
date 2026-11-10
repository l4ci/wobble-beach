import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nextMessageIndex } from '../../../src/ui/components/spinner';
import { de } from '../../../src/i18n/lang/de';
import { en } from '../../../src/i18n/lang/en';
import { BALL_PANELS } from '../../../src/ui/components/logo';

describe('nextMessageIndex', () => {
  it('never repeats the previous message', () => {
    for (let last = 0; last < 12; last++) {
      for (let k = 0; k < 24; k++) expect(nextMessageIndex(12, last, () => k / 24)).not.toBe(last);
    }
  });
  it('reaches every other index and stays in range', () => {
    const seen = new Set<number>();
    for (let k = 0; k < 11; k++) seen.add(nextMessageIndex(12, 5, () => (k + 0.5) / 11));
    expect([...seen].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11].sort((a, b) => a - b));
  });
  it('may pick any index when nothing was shown yet', () => {
    expect(nextMessageIndex(12, -1, () => 0)).toBe(0);
    expect(nextMessageIndex(12, -1, () => 0.999)).toBe(11);
  });
  it('copes with a single message', () => { expect(nextMessageIndex(1, 0, () => 0.5)).toBe(0); });
});

describe('loading messages', () => {
  it('have at least 10 entries per language, unique and non-empty', () => {
    for (const list of [de['loading.messages'], en['loading.messages']]) {
      expect(list.length).toBeGreaterThanOrEqual(10);
      expect(new Set(list).size).toBe(list.length);
      for (const m of list) expect(m.trim()).not.toBe('');
    }
  });
});

describe('boot loading markup in index.html', () => {
  const html = readFileSync('index.html', 'utf8');
  const boot = html.slice(html.indexOf('id="boot-loading"'), html.indexOf('</script>', html.indexOf('id="boot-loading"')));
  it('is plain markup before the module script', () => {
    expect(html.indexOf('id="boot-loading"')).toBeGreaterThan(-1);
    expect(html.indexOf('id="boot-loading"')).toBeLessThan(html.indexOf('type="module"'));
  });
  it('announces the message politely and hides the ball from screen readers', () => {
    expect(boot).toMatch(/role="status"[^>]*aria-live="polite"|aria-live="polite"[^>]*role="status"/);
    expect(boot).toMatch(/class="ws-ball"[^>]*aria-hidden="true"/);
  });
  it('carries the same ball as the logo', () => {
    const squash = (s: string): string => s.replace(/\s+/g, ' ').replace(/> </g, '><').trim();
    expect(squash(boot).replaceAll('wb-boot-clip', 'wb-logo-clip')).toContain(squash(BALL_PANELS));
  });
  it('carries the same message pools as the i18n tables', () => {
    expect(boot).toContain(JSON.stringify({ de: de['loading.messages'], en: en['loading.messages'] }));
  });
});
