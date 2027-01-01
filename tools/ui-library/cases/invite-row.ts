import { decl } from './invite-row.decl';
export { order } from './invite-row.decl';
import { t } from '../../../src/i18n';
import type { LibraryCase } from '../types';

const LINK = 'https://wobble-beach.gg/en/?room=K7MQ';

const inviteRowCases: LibraryCase[] = [{
  ...decl('invite-row'), presentation: 'atom', cellHeight: 110, title: 'Invite row · code, Copy, QR code, Share', group: 'Feedback', owners: ['invite-row'],
  description: 'The one row of an invitation (#3249), as the online rooms show it with their code and the Invite tab with the name of its link. There is no link field: a refused copy shows the link in a toast. The QR code opens from its button; Share shows only where the device can share.',
  sources: [{ file: 'src/ui/components/invite-row.ts', symbol: 'mountInviteRow', selector: '.invite-row' }],
  capabilities: 'Production mountInviteRow() over a fixed link. The share sheet is a stub: present in `code` and `link`, absent in `no-share`.',
  expectations: [
    { state: 'code', selector: '.invite-row .invite-code', text: 'K7MQ' },
    { state: 'code', selector: '.invite-row #cat-share:not([hidden])', attribute: ['aria-label', () => t('online.status.share')] },
    { state: 'link', selector: '.invite-row #cat-invite-label', text: () => t('referral.link') },
    { state: 'link', selector: '.invite-row #cat-copy:not([hidden])', attribute: ['aria-label', () => t('online.status.copy')] },
    { state: 'link', selector: '.invite-row #cat-qr-open:not([hidden])', attribute: ['aria-label', () => t('online.qr.title')] },
    { state: 'no-share', selector: '.invite-row #cat-share[hidden]' },
  ],
  async mount() {
    const { mountInviteRow } = await import('../../../src/ui/components/invite-row');
    const state = new URLSearchParams(location.search).get('state') ?? 'code';
    Object.defineProperty(navigator, 'share', { configurable: true, value: state === 'no-share' ? undefined : async () => {} });
    const host = document.createElement('div'), row = document.createElement('div');
    host.style.width = '320px'; host.append(row); document.body.append(host);
    const code = '<span data-i18n="online.invite.code"></span> <b class="invite-code">K7MQ</b>';
    mountInviteRow({ row, host, id: 'cat', shareTitle: 'online.status.shareTitle', link: () => LINK, label: state === 'link' ? '<span data-i18n="referral.link"></span>' : code }).update();
  },
}];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = inviteRowCases;
