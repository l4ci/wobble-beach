import type { SessionView, UiActions } from '../context';
import type { HomeReturn, ScreenRouter } from '../router';
import { $ } from '../dom';
import { closeButton } from '../components/close-button';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { t } from '../../i18n';
import { linkIcon } from '../components/link-icon';
import { CREDITS_DEF } from './defs';

const HTML = `<div id="m-credits" class="cv menu-style" hidden>
      <div class="credits">
        <p class="big">Wobble Beach</p>
        <p data-i18n="screens.credits.tagline"></p>
        <h3 data-i18n="screens.credits.tributeTitle"></h3>
        <p id="m-credits-tribute"></p>
        <h3 data-i18n="screens.credits.devTitle"></h3>
        <p id="m-credits-dev"></p>
        <h3 data-i18n="screens.credits.musicTitle"></h3>
        <p id="m-credits-music"></p>
        <h3 data-i18n="screens.credits.soundsTitle"></h3>
        <p id="m-credits-sounds"></p>
      </div>
      ${closeButton('m-credits-back', 'screens.common.close')}
    </div>`;

export { CREDITS_DEF } from './defs';

/** An outside link in the credits (#2405): the bold name, then the link icon. `name` and `href` are fixed, trusted strings; `label` names the target. */
const creditLink = (name: string, href: string, label: string): string => `<b>${name}</b>${linkIcon(href, label)}`;

export interface CreditsHandle extends ScreenHandle { open(): void }

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface CreditsPorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  actions: Pick<UiActions, 'secret'>;
  session: Pick<SessionView, 'profile' | 'stats'>;
}

export function mountCredits(root: HTMLElement, ctx: CreditsPorts): CreditsHandle {
  const el = insertCard(root, CREDITS_DEF.id, HTML);
  const s = ctx.session;
  // The tribute, development, music and sound texts hold slots for the link icons, so they are filled here and on every render (language change).
  function tribute(): void {
    $('m-credits-tribute').innerHTML = t('screens.credits.tribute')
      .replace('{arcade}', linkIcon('https://dos.zone/arcade-volleyball-1987/', t('screens.credits.linkArcade')))
      .replace('{blobby}', linkIcon('https://blobbyvolley.de/', t('screens.credits.linkBlobby')));
  }
  function dev(): void {
    $('m-credits-dev').innerHTML = t('screens.credits.dev')
      .replace('{volker}', creditLink('Volker', 'https://volkerotto.net', t('screens.credits.linkVolker')))
      .replace('{rota}', creditLink('rota', 'https://github.com/l4ci/rota', t('screens.credits.linkRota')));
  }
  /** Music credit (#2315): the names stay untranslated and link where Pixabay's attribution points. */
  function music(): void {
    $('m-credits-music').innerHTML = t('screens.credits.music')
      .replace('{author}', creditLink('Marco Conti', 'https://pixabay.com/users/velariomusic-54515099/', t('screens.credits.linkConti')))
      .replace('{source}', creditLink('Pixabay', 'https://pixabay.com/music/', t('screens.credits.linkPixabay')));
  }
  /** The one recording whose licence asks for a credit (#2878, `audio/sounds/credits.json`): title, author, licence and the change. */
  function sounds(): void {
    $('m-credits-sounds').innerHTML = t('screens.credits.sounds')
      .replace('{work}', creditLink('Football Austria vs. Sweden', 'https://commons.wikimedia.org/wiki/File:WWS_FootballAustriavs.Sweden.ogg', t('screens.credits.linkCrowd')))
      .replace('{author}', 'Work With Sounds / Torsten Nilsson')
      .replace('{licence}', creditLink('CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/', t('screens.credits.linkCcBy')));
  }
  function fill(): void { tribute(); dev(); music(); sounds(); }
  function title(): void { fill(); if (!el.hidden) setCardTitle(t('screens.title.credits')); }
  function open(): void {
    ctx.router.show('m-credits'); title();
    if (s.profile && !((s.stats[s.profile.id] || {}).secret || {}).credits) ctx.actions.secret('credits');
  }
  $('m-credits-back').addEventListener('click', () => ctx.home.to('m-step1'));
  applyI18n(el); fill();
  return { el, def: CREDITS_DEF, render: title, open };
}
