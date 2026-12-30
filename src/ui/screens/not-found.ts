import { screenDef } from './defs';
import type { HomeReturn, ScreenDef } from '../router';
import { $ } from '../dom';
import { closeButton } from '../components/close-button';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { ballHtml, bindLogoSpin } from '../components/logo';
import { gameSounds } from '../../audio/game-sounds';
import { audioCtx } from '../../audio/context';

/** The 0 of 404 is the menu logo ball (same markup, CSS and spin), with its own ids so the logo keeps its own. */
const HTML = `<div id="m-notfound" class="cv menu-style" hidden>
      <div class="notfound">
        <p class="nf-code" aria-hidden="true">4${ballHtml('m-nf-ball', 'wb-nf')}4</p>
        <h3 data-i18n="screens.notFound.title"></h3>
        <p data-i18n="screens.notFound.text"></p>
      </div>
      ${closeButton('m-notfound-back', 'screens.notFound.back')}
    </div>`;

export const NOT_FOUND_DEF: ScreenDef = screenDef('m-notfound');

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface NotFoundPorts { home: Pick<HomeReturn, 'to'> }

/** In-game "page not found": an unknown `#/…` route lands here; the button returns directly to the home screen. */
export function mountNotFound(root: HTMLElement, ctx: NotFoundPorts): ScreenHandle {
  const el = insertCard(root, NOT_FOUND_DEF.id, HTML);
  function title(): void { if (!el.hidden) setCardTitle('404'); }
  $('m-notfound-back').addEventListener('click', () => ctx.home.to('m-step1'));
  bindLogoSpin(el, () => gameSounds.hitSound(0, false), () => { audioCtx(); }, 'm-nf-ball');
  applyI18n(el);
  return { el, def: NOT_FOUND_DEF, render: title };
}
