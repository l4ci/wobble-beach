import { afterEach, describe, expect, it, vi } from 'vitest';
import { insertCard } from '../../../src/ui/screens/types';
import { stubDocument } from './fake-dom';

function mount(html: string): string {
  let inserted = '';
  const root = { insertAdjacentHTML: (_where: string, h: string) => { inserted = h; } } as unknown as HTMLElement;
  stubDocument({ getElementById: () => ({}) });
  insertCard(root, 'x', html);
  return inserted;
}

afterEach(() => vi.unstubAllGlobals());

describe('card dialog markup (#839)', () => {
  it('makes every card a dialog named by the shared title', () => {
    expect(mount('<div id="m-credits" class="cv" hidden><button data-i18n-aria-label="a"></button></div>'))
      .toBe('<div role="dialog" aria-labelledby="m-title" id="m-credits" class="cv" hidden><button data-i18n-aria-label="a"></button></div>');
  });
  it('keeps an own label on a card whose title stays empty', () => {
    expect(mount('<div id="m-news" class="cv" hidden data-i18n-aria-label="menu.news.title"></div>'))
      .toBe('<div role="dialog" id="m-news" class="cv" hidden data-i18n-aria-label="menu.news.title"></div>');
  });
});
