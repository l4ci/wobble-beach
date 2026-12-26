import { PLAYER_NAME_MAX } from '@wobble/shared/protocol';
import type { ResultFigure } from '../../render/skins/item-image';
import { $ } from '../dom';
import { beachPart, beachPicture } from './beach-picture';
import { diceIcon } from './participant-mark';

/** The fields of a profile beside its wobble: the editor and "New profile" (#2888). `p` prefixes every id. */
export const profileFormHtml = (p: string, note = ''): string => `<div class="pform">
      <div id="${p}-face"></div>
      <div class="pform-fields">
        <label for="${p}-name" data-i18n="screens.common.name"></label>
        <div class="pform-line"><input id="${p}-name" maxlength="${PLAYER_NAME_MAX}" autocomplete="nickname" spellcheck="false"><button class="btn pform-dice" id="${p}-rnd" type="button" data-i18n-title="screens.common.randomName" data-i18n-aria-label="screens.common.randomName">${diceIcon()}</button></div>
        <label for="${p}-country" data-i18n="screens.common.country"></label>
        <div class="pform-line"><select id="${p}-country"></select><span class="flag-preview" id="${p}-flag" aria-hidden="true"></span></div>
        ${note}
      </div>
    </div>`;

/** Draws the wobble beside the fields; the same look keeps its picture. */
export function mountProfileFace(p: string): (look: ResultFigure) => void {
  const paint = beachPart($(`${p}-face`)), html = beachPicture({ frame: 'tile', sky: 'online', figures: 1, className: 'pform-face' });
  return look => { paint(html, [look]); };
}
