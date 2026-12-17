import { decl } from './qr-code.decl';
export { order } from './qr-code.decl';
import { t } from '../../../src/i18n';
import type { LibraryCase } from '../types';

/** A room link (37 bytes, version 3) and a link of 100 bytes (version 6) that a longer address would give. */
export const QR_LINKS = {
  'short-link': 'https://wobble-beach.gg/en/?room=K7MQ',
  'long-link': 'https://wobble-beach.gg/de/?room=K7MQ&from=friends&source=living-room-table&campaign=summer-beach-cup',
} as const;

const qrCodeCases: LibraryCase[] = [{
  ...decl('qr-code'), presentation: 'atom', cellHeight: 260, title: 'QR code · room link and invite link', group: 'Feedback', owners: ['qr-code'],
  description: 'The QR code of a link (#2586), as the online room board and the invite tab show it. Black modules on a white field with a four-module quiet zone, the same in every theme; the link is encoded in the browser and goes to no service. `short-link` is a room link, `long-link` a longer address with a bigger symbol.',
  sources: [{ file: 'src/ui/components/qr-code.ts', symbol: 'mountQrCode', selector: '.qr' }, { file: 'src/ui/components/qr-svg.ts', symbol: 'qrSvg' }, { file: 'src/ui/components/qr-encode.ts', symbol: 'encodeQr' }],
  capabilities: 'Production mountQrCode(), qrSvg() and encodeQr() over a fixed link. It proves the drawing and its text alternative, not a phone scan.',
  expectations: (['short-link', 'long-link'] as const).flatMap(state => [
    { state, selector: `.qr[data-qr-link="${QR_LINKS[state]}"] svg[role="img"]`, role: 'img', attribute: ['aria-label', () => t('online.qr.label')] as const },
    { state, selector: '.qr svg path[fill="#000"]' },
    { state, selector: '.qr svg rect[fill="#fff"]' },
  ]),
  async mount() {
    const { mountQrCode } = await import('../../../src/ui/components/qr-code');
    const state = new URLSearchParams(location.search).get('state') === 'long-link' ? 'long-link' : 'short-link';
    const host = document.createElement('div'); host.className = 'qr'; host.hidden = true;
    document.body.append(host);
    await mountQrCode(host).set(QR_LINKS[state]);
  },
}];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = qrCodeCases;
