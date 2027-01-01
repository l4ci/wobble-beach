import { t } from '../../i18n';
import { reactionButtonIcon } from '../components/reaction-hint';
import { insertBefore } from './types';

/** One arrow of the cross: its lit square and the triangle. */
const arm = (id: string, x: number, y: number, path: string): string =>
  `<g class="${id}"><rect x="${x}" y="${y}" width="48" height="48" rx="9"/><path transform="translate(${x + 11} ${y + 11}) scale(1.08)" d="${path}"/></g>`;
/** The cross of four arrows (#3247), drawn for the real control and the start hint. */
export const CROSS_ART = `<svg class="crossart" viewBox="0 0 156 156" aria-hidden="true"><path class="shape" d="M62 3h32a11 11 0 0 1 11 11v37h37a11 11 0 0 1 11 11v32a11 11 0 0 1-11 11h-37v37a11 11 0 0 1-11 11H62a11 11 0 0 1-11-11v-37H14a11 11 0 0 1-11-11V62a11 11 0 0 1 11-11h37V14A11 11 0 0 1 62 3z"/>${
  arm('u', 54, 5, 'M12 5l9 13H3z')}${arm('d', 54, 103, 'M12 19L3 6h18z')}${arm('l', 5, 54, 'M5 12L18 3v18z')}${arm('r', 103, 54, 'M19 12L6 21V3z')}</svg>`;
const HTML = () => `<div id="stick" class="stickbox"><div class="knob"></div>${CROSS_ART}</div>
<div id="stick2" class="stickbox"><div class="knob"></div></div>
<div id="jumpbtn" class="jumpbtn"></div>
<button id="react-btn" class="reactbtn" type="button" hidden aria-label="${t('reaction.button')}">${reactionButtonIcon()}</button>`;

/** Floating touch sticks. Must be mounted before `attachInput`, which looks `#stick`/`#stick2` up by id. */
export function mountTouchSticks(): void {
  insertBefore('version', 'stick', HTML());
}
