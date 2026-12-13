import { afterEach, describe, expect, it, vi } from 'vitest';
import { chips } from '../../../src/ui/components/chips';
import { visibilityChoice } from '../../../src/ui/components/visibility-choice';
import { t } from '../../../src/i18n';

vi.mock('../../../src/ui/components/chips', () => ({ chips: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('2326 visibility choice', () => {
  it('offers Public, Friends and Private in this order', () => {
    vi.stubGlobal('document', { activeElement: null });
    const el = { querySelectorAll: () => [] } as unknown as HTMLElement;
    visibilityChoice(el, 'friends', () => {});
    const [, options, value] = vi.mocked(chips).mock.calls[0];
    expect(options).toEqual([
      { value: 'public', label: t('screens.profile.visibilityPublic') },
      { value: 'friends', label: t('screens.profile.visibilityFriends') },
      { value: 'private', label: t('screens.profile.visibilityPrivate') },
    ]);
    expect(value).toBe('friends');
  });
});
