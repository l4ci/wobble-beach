import { decl } from './referral-offer.decl';
export { order } from './referral-offer.decl';
import { t } from '../../../src/i18n';
import type { LibraryCase } from '../types';

const NAME = 'Sunny Spiker', GOLD = 200;

export const referralOfferCases: LibraryCase[] = [{
  ...decl('referral-offer'), presentation: 'atom', cellHeight: 360, title: 'Invitation · ask before storing', group: 'Feedback', owners: ['referral-offer'],
  description: 'Beach-board modal question for an invite link (#1806) with the inviter\'s leaderboard name or without one. Decline is the safe first focus; only Accept stores the code, Decline, Escape and an outside tap store nothing.',
  sources: [{ file: 'src/ui/components/referral-offer.ts', symbol: 'mountReferralOffer', selector: '#referral-offer' }],
  capabilities: 'Safe invitation fixture records the answer. No code is stored and nothing is sent.',
  expectations: [
    { state: 'named', selector: '#referral-offer[open] #referral-decline', also: '#referral-offer, #referral-offer *', focused: true, text: () => t('referral.offer.decline') },
    { state: 'named', selector: '#referral-offer[open] #referral-offer-body', text: () => t('referral.offer.body', { name: NAME, gold: GOLD }) },
    { state: 'named', selector: '#referral-accept', text: () => t('referral.offer.accept') },
    { state: 'nameless', selector: '#referral-offer[open] #referral-offer-body', text: () => t('referral.offer.bodyNameless', { gold: GOLD }), act: () => { document.dispatchEvent(new CustomEvent('fixture-referral-reset', { detail: 'nameless' })); } },
    { state: 'accepted', selector: '#referral-offer:not([open])', act: () => { document.dispatchEvent(new Event('fixture-referral-reset')); document.getElementById('referral-accept')!.click(); } },
    { state: 'accepted', selector: 'html[data-referral-answer="accepted"]' },
    { state: 'declined', selector: '#referral-offer:not([open])', act: () => { document.dispatchEvent(new Event('fixture-referral-reset')); document.getElementById('referral-decline')!.click(); } },
    { state: 'declined', selector: 'html[data-referral-answer="declined"]' },
  ],
  async mount(fixture) {
    const { mountReferralOffer } = await import('../../../src/ui/components/referral-offer');
    const state = new URLSearchParams(location.search).get('state') ?? 'named';
    let offer: { name: string | null; gold: number } | null = null;
    const answer = (value: 'pending' | 'accepted' | 'declined'): void => { document.documentElement.dataset.referralAnswer = value; };
    const dialog = mountReferralOffer(document.body, {
      get offer() { return offer; },
      accept() { offer = null; answer('accepted'); fixture.emit({ name: 'referral.accept' }); },
      decline() { offer = null; answer('declined'); fixture.emit({ name: 'referral.decline' }); },
      subscribe() { return () => {}; },
    });
    // Reset only fixture state so each direct state URL and each verifier act starts independently.
    const reset = (variant: string): void => {
      dialog.hide(); offer = { name: variant === 'nameless' ? null : NAME, gold: GOLD }; answer('pending'); dialog.open();
    };
    document.addEventListener('fixture-referral-reset', event => reset((event as CustomEvent<string>).detail ?? 'named'));
    reset(state);
  },
}];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = referralOfferCases;
