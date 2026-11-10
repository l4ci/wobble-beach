import type { ScreenDef, ScreenRouter } from '../router';
import { $, replay } from '../dom';
import { insertCard, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { t } from '../../i18n';
import { ballHtml, bindLogoSpin } from '../components/logo';
import { gameSounds } from '../../audio/game-sounds';
import { audioCtx } from '../../audio/context';

/** The 0 of 404 is the menu logo ball (same markup, CSS and spin), with its own ids so the logo keeps its own. */
const HTML = `<div id="m-notfound" class="cv" hidden>
      <div class="notfound">
        <p class="nf-code" aria-hidden="true">4${ballHtml('m-nf-ball', 'wb-nf')}4</p>
        <h3 data-i18n="screens.notFound.title"></h3>
        <p data-i18n="screens.notFound.text"></p>
      </div>
      <div class="actions"><button id="m-notfound-back" class="primary" data-i18n="screens.notFound.back"></button></div>
    </div>`;

export const NOT_FOUND_DEF: ScreenDef = { id: 'm-notfound', group: 'menu', primary: 'm-notfound-back' };

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface NotFoundPorts { router: Pick<ScreenRouter, 'show'> }

/** In-game "page not found": an unknown `#/…` route lands here; the button goes home like Shop's back button. */
export function mountNotFound(root: HTMLElement, ctx: NotFoundPorts): ScreenHandle {
  const el = insertCard(root, NOT_FOUND_DEF.id, HTML);
  function title(): void { if (!el.hidden) $('m-title').textContent = '404'; }
  $('m-notfound-back').addEventListener('click', () => { ctx.router.show('m-step1'); $('m-title').textContent = 'Wobble Beach'; replay($('m-step1'), true); });
  bindLogoSpin(el, () => gameSounds.hitSound(0, false), () => { audioCtx(); }, 'm-nf-ball');
  applyI18n(el);
  return { el, def: NOT_FOUND_DEF, render: title };
}
