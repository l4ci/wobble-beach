import { describe, expect, it } from 'vitest';
import { FRIEND_ERRORS } from '@wobble/shared/protocol';
import { friendActionHtml, friendActionState, friendRefusalText } from '../../../src/ui/components/friend-action';
import { t } from '../../../src/i18n';

describe('2326 friend action by relation', () => {
  it('none with canRequest adds; outgoing is sent; incoming accepts; friend shows the mark; self, guest and no requests show nothing', () => {
    expect(friendActionState('none', true)).toBe('add');
    expect(friendActionState('none', false)).toBe('none');
    expect(friendActionState('outgoing', false)).toBe('sent');
    expect(friendActionState('incoming', false)).toBe('accept');
    expect(friendActionState('friend', false)).toBe('friends');
    expect(friendActionState('self', false)).toBe('none');
    expect(friendActionState(undefined, undefined)).toBe('none');
    // A friends-only read of a guest names no relation and cannot request.
    expect(friendActionState(undefined, false)).toBe('none');
  });
  it('draws one button or the mark per state', () => {
    expect(friendActionHtml('add')).toBe(`<button class="btn fr-action" type="button" data-friend="add">${t('screens.friends.add')}</button>`);
    expect(friendActionHtml('sent')).toBe(`<button class="btn fr-action" type="button" data-friend="sent" disabled>${t('screens.friends.sent')}</button>`);
    expect(friendActionHtml('accept')).toBe(`<button class="btn primary fr-action" type="button" data-friend="accept">${t('screens.friends.accept')}</button>`);
    expect(friendActionHtml('friends')).toBe(`<span class="pill fr-mark">${t('screens.friends.mark')}</span>`);
    expect(friendActionHtml('none')).toBe('');
  });
  it('every refusal code and offline has its own text', () => {
    const texts = [...FRIEND_ERRORS, 'offline' as const].map(friendRefusalText);
    expect(texts.every(s => s.length > 0 && !s.startsWith('screens.'))).toBe(true);
    expect(friendRefusalText('cooldown')).toBe(t('screens.friends.refusal.cooldown'));
    expect(friendRefusalText('offline')).toBe(t('screens.friends.refusal.offline'));
  });
});
