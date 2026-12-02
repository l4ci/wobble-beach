import { beforeEach, describe, expect, it } from 'vitest';
import { collectionSummary } from '../../../src/ui/components/collection-summary';
import { setLang } from '../../../src/i18n';

const stats = (id: string, body: unknown) => ({ key: `stats:${id}`, body, updatedAt: 1 });

describe('collectionSummary career step (#1725)', () => {
  beforeEach(() => setLang('en'));

  it('shows the highest step among the stats documents', () => {
    const text = collectionSummary({ collection: [stats('p1', { careerStep: 4 }), stats('p2', { careerStep: 9 })] });
    expect(text).toContain('career step 9/20');
  });

  it('shows step 0 when no stats document has one', () => {
    expect(collectionSummary({ collection: [stats('p1', { games: 2 })] })).toContain('career step 0/20');
  });

  it.each([
    ['a string', '7', 0],
    ['NaN', NaN, 0],
    ['Infinity', Infinity, 0],
    ['above the ladder', 99, 20],
    ['negative', -3, 0],
    ['fractional', 5.6, 6],
  ])('reads %s safely', (_name, value, shown) => {
    const text = collectionSummary({ collection: [stats('p1', { careerStep: value }), stats('p2', { careerStep: 2 })] });
    expect(text).toContain(`career step ${Math.max(shown, 2)}/20`);
  });
});
