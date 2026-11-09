import type { SessionView, UiActions, UiContext } from '../context';
import type { ScreenDef, ScreenRouter } from '../router';
import { $, replay } from '../dom';
import { insertCard, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { menuHeader } from '../components/menu-header';

const HTML = `<div id="m-credits" class="cv" hidden>
      ${menuHeader({ backId: 'm-credits-back', titleId: 'm-credits-title', title: 'screens.title.credits' })}
      <div class="credits">
        <p class="big">Wobble Beach</p>
        <p data-i18n="screens.credits.tagline"></p>
        <h3 data-i18n="screens.credits.tributeTitle"></h3>
        <p data-i18n-html="screens.credits.tribute"></p>
        <h3 data-i18n="screens.credits.devTitle"></h3>
        <p data-i18n-html="screens.credits.dev"></p>
      </div>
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
  function open(): void {
    ctx.router.show('m-credits');
    if (s.profile && !((s.stats[s.profile.id] || {}).secret || {}).credits) ctx.actions.secret('credits');
  }
  $('m-credits-back').addEventListener('click', () => { ctx.router.show('m-step1'); replay($('m-step1'), true); });
  applyI18n(el);
  return { el, def: CREDITS_DEF, render: () => {}, open };
}
