import { afterEach, describe, expect, it, vi } from 'vitest';
import { choiceStrip } from '../../../src/ui/components/choice-strip';
import { visibilityChoice } from '../../../src/ui/components/visibility-choice';
import { t } from '../../../src/i18n';

vi.mock('../../../src/ui/components/choice-strip', () => ({ choiceStrip: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('2326 visibility choice', () => {
  it('offers Public, Friends and Private in this order', () => {
    vi.stubGlobal('document', { activeElement: null });
    const el = { querySelectorAll: () => [], classList: { toggle: vi.fn() } } as unknown as HTMLElement;
    visibilityChoice(el, 'friends', () => {}, 'label');
    const [, options, value] = vi.mocked(choiceStrip).mock.calls[0];
    expect(options).toEqual([
      { value: 'public', label: t('screens.profile.visibilityPublic') },
      { value: 'friends', label: t('screens.profile.visibilityFriends') },
      { value: 'private', label: t('screens.profile.visibilityPrivate') },
    ]);
    expect(value).toBe('friends');
  });
});
