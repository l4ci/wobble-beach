import type { SessionView, UiActions } from '../context';
import type { ScreenDef, ScreenRouter } from '../router';
import { $, replay } from '../dom';
import { closeButton } from '../components/close-button';
import { insertCard, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { t } from '../../i18n';
import { linkIcon } from '../components/link-icon';

const HTML = `<div id="m-credits" class="cv" hidden>
      <div class="credits">
        <p class="big">Wobble Beach</p>
        <p data-i18n="screens.credits.tagline"></p>
        <h3 data-i18n="screens.credits.tributeTitle"></h3>
        <p id="m-credits-tribute"></p>
        <h3 data-i18n="screens.credits.devTitle"></h3>
        <p data-i18n-html="screens.credits.dev"></p>
      </div>
      ${closeButton('m-credits-back', 'screens.common.close')}
    </div>`;

export const CREDITS_DEF: ScreenDef = { id: 'm-credits', group: 'menu', primary: 'm-credits-back' };

export interface CreditsHandle extends ScreenHandle { open(): void }

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface CreditsPorts {
  router: Pick<ScreenRouter, 'show'>;
  actions: Pick<UiActions, 'secret'>;
  session: Pick<SessionView, 'profile' | 'stats'>;
}

export function mountCredits(root: HTMLElement, ctx: CreditsPorts): CreditsHandle {
  const el = insertCard(root, CREDITS_DEF.id, HTML);
  const s = ctx.session;
  // The tribute text holds `{arcade}` and `{blobby}` slots for the link icons, so it is filled here and on every render (language change).
  function tribute(): void {
    $('m-credits-tribute').innerHTML = t('screens.credits.tribute')
      .replace('{arcade}', linkIcon('https://dos.zone/arcade-volleyball-1987/', t('screens.credits.linkArcade')))
      .replace('{blobby}', linkIcon('https://blobbyvolley.de/', t('screens.credits.linkBlobby')));
  }
  function title(): void { tribute(); if (!el.hidden) $('m-title').textContent = t('screens.title.credits'); }
  function open(): void {
    ctx.router.show('m-credits'); title();
    if (s.profile && !((s.stats[s.profile.id] || {}).secret || {}).credits) ctx.actions.secret('credits');
  }
  $('m-credits-back').addEventListener('click', () => { ctx.router.show('m-step1'); $('m-title').textContent = 'Wobble Beach'; replay($('m-step1'), true); });
  applyI18n(el); tribute();
  return { el, def: CREDITS_DEF, render: title, open };
}
