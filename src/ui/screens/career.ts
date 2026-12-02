import type { SessionView } from '../context';
import type { HomeReturn, ScreenDef, ScreenRouter } from '../router';
import { $, esc } from '../dom';
import { closeButton } from '../components/close-button';
import { insertCard, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { t, type TextKey } from '../../i18n';
import { careerRuleLines, careerState, type CareerSlot } from '../../profile/career';

/**
 * The career ladder (#1725) as a plain list: four leagues of five opponents with the states beaten, next and locked; Play on
 * the next opponent and on a beaten one. The beach board, the play-screen entry and Purist follow in a later task.
 */
const HTML = `<div id="m-career" class="cv" hidden>
      <div class="career" id="career-list"></div>
      ${closeButton('career-back', 'screens.common.close')}
    </div>`;

export const CAREER_DEF: ScreenDef = { id: 'm-career', group: 'menu', primary: 'career-back' };

/** Starts a career match; the app checks the profile's progress again and refuses a locked opponent. */
export interface CareerPorts { start(opponentId: string): void }

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface CareerScreenPorts {
  home: Pick<HomeReturn, 'to'>;
  router: Pick<ScreenRouter, 'show'>;
  session: Pick<SessionView, 'profile' | 'stats'>;
  career?: CareerPorts;
}

const LEAGUE: Readonly<Record<string, TextKey>> = {
  rookie: 'screens.career.league.rookie', pro: 'screens.career.league.pro', star: 'screens.career.league.star', legend: 'screens.career.league.legend',
};
const STATE: Readonly<Record<CareerSlot, TextKey>> = {
  beaten: 'screens.career.state.beaten', next: 'screens.career.state.next', locked: 'screens.career.state.locked',
};
const LEVEL: readonly TextKey[] = ['menu.diff.0', 'menu.diff.1', 'menu.diff.2'];

export function careerHtml(step: number, playable: boolean): string {
  const view = careerState(step);
  const leagues = view.leagues.map(l => `<section class="career-league" data-league="${l.id}"><h3>${t(LEAGUE[l.id])}</h3><ol>${l.opponents.map(({ opponent: o, state }) => {
    const rules = careerRuleLines(o).map(r => esc(t(r.key, r.params))).join(' · ');
    const play = playable && state !== 'locked'
      ? `<button type="button" class="btn" data-career="${o.id}">${t(state === 'next' ? 'screens.career.play' : 'screens.career.replay')}</button>` : '';
    return `<li class="career-opp" data-opponent="${o.id}" data-state="${state}"><b>${esc(t(o.nameKey))}</b>`
      + `${o.boss ? ` <span class="career-boss">${t('screens.career.boss')}</span>` : ''} · ${t(LEVEL[o.level])} · ${t(STATE[state])}`
      + `${rules ? `<div class="career-rules">${rules}</div>` : ''}`
      + `${state === 'beaten' ? '' : `<div class="career-gold">${t('screens.career.firstWin', { n: o.firstWinGold })}</div>`}${play}</li>`;
  }).join('')}</ol></section>`).join('');
  const done = view.complete ? `<p class="career-done">${t('screens.career.complete')}</p>` : '';
  const note = playable ? '' : `<p class="career-note">${t('screens.career.noProfile')}</p>`;
  return `${note}${done}${leagues}`;
}

export function mountCareer(root: HTMLElement, ctx: CareerScreenPorts): ScreenHandle & { open(): void } {
  const el = insertCard(root, CAREER_DEF.id, HTML), list = $('career-list'), s = ctx.session;
  let shown = '';
  function render(): void {
    const p = s.profile, html = careerHtml(p ? s.stats[p.id]?.careerStep ?? 0 : 0, !!p && !!ctx.career);
    // An unchanged list keeps its nodes: a replaced button loses a click in progress (WebKit).
    if (html !== shown) { list.innerHTML = html; shown = html; }
    if (!el.hidden) $('m-title').textContent = t('screens.career.title');
  }
  list.addEventListener('click', e => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-career]')?.dataset.career;
    if (id) ctx.career?.start(id);
  });
  $('career-back').addEventListener('click', () => ctx.home.to('m-step1'));
  applyI18n(el); render();
  return { el, def: CAREER_DEF, render, open: () => { ctx.router.show('m-career'); render(); } };
}
