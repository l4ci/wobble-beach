import { t } from '../../i18n';
import { reactionButtonIcon } from '../components/reaction-hint';
import { insertBefore } from './types';

const HTML = () => `<div id="stick" class="stickbox"><div class="knob"></div></div>
<div id="stick2" class="stickbox"><div class="knob"></div></div>
<div id="jumpbtn" class="jumpbtn"></div>
<button id="react-btn" class="reactbtn" type="button" hidden aria-label="${t('reaction.button')}">${reactionButtonIcon()}</button>`;

/** Floating touch sticks. Must be mounted before `attachInput`, which looks `#stick`/`#stick2` up by id. */
export function mountTouchSticks(): void {
  insertBefore('version', 'stick', HTML());
}
