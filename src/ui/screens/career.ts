import type { SessionQuery, SessionView } from '../context';
import type { HomeReturn, ScreenDef, ScreenRouter } from '../router';
import { $, esc } from '../dom';
import { closeButton } from '../components/close-button';
import { paintItemThumbs } from '../cosmetic-tiles';
import { insertCard, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { t, type TextKey } from '../../i18n';
import { COLORS } from '../../data/colors';
import { CAREER_OPPONENTS, type CareerOpponent } from '../../data/career';
import { careerRuleInputs, careerState, type CareerSlot } from '../../profile/career';
import { ruleChanges } from '../components/rule-pills';

/**
 * The career ladder (#1725) on the menu card (the beach board's menu host): four leagues of five opponents, each with its
 * look, name, level and state; bosses are marked, the next opponent is highlighted with Play, a beaten one offers Play again.
 * The complete career shows a closing state. Purist hides the screen (`VisibleFeatures.career`); the route and the start port
 * refuse there too.
 */
const HTML = `<div id="m-career" class="cv" hidden>
      <div class="career" id="career-list"></div>
      ${closeButton('career-back', 'screens.common.close')}
    </div>`;

export const CAREER_DEF: ScreenDef = { id: 'm-career', group: 'menu', primary: root => root.querySelector<HTMLElement>('[data-state="next"] button[data-career]') ?? root.querySelector<HTMLElement>('#career-back') };

/** Starts a career match (the app checks the profile's progress and Purist again and refuses) and opens the career screen. */
export interface CareerPorts { start(opponentId: string): void; open(): void }

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface CareerScreenPorts {
  home: Pick<HomeReturn, 'to'>;
  router: Pick<ScreenRouter, 'show'>;
  session: Pick<SessionView, 'profile' | 'stats'>;
  query: Pick<SessionQuery, 'features'>;
  career?: Pick<CareerPorts, 'start'>;
}

const LEAGUE: Readonly<Record<string, TextKey>> = {
  rookie: 'screens.career.league.rookie', pro: 'screens.career.league.pro', star: 'screens.career.league.star', legend: 'screens.career.league.legend',
};
const STATE: Readonly<Record<CareerSlot, TextKey>> = {
  beaten: 'screens.career.state.beaten', next: 'screens.career.state.next', locked: 'screens.career.state.locked',
};
const LEVEL: readonly TextKey[] = ['menu.diff.0', 'menu.diff.1', 'menu.diff.2'];
/** One fixed body colour for every opponent's look: the thumbs compare looks, not colours. */
export const CAREER_LOOK_COLOR = COLORS.Blau[0];

/** The item that stands for an opponent's look: its first part (head, eyes or hat first in the table). */
const lookOf = (o: CareerOpponent): string => o.skin.parts[0] ?? '';

function opponentHtml(o: CareerOpponent, state: CareerSlot, playable: boolean): string {
  // The rule pills' words (#1823), one unbroken span each: a narrow row wraps between rules, never inside one.
  const rules = ruleChanges(careerRuleInputs(o)).map(p => `<span>${esc(p.label)}</span>`).join(' · ');
  const play = playable && state !== 'locked'
    ? `<button type="button" class="btn${state === 'next' ? ' primary' : ''}" data-career="${o.id}">${t(state === 'next' ? 'screens.career.play' : 'screens.career.replay')}</button>` : '';
  return `<li class="career-opp" data-opponent="${o.id}" data-state="${state}"${o.boss ? ' data-boss' : ''}>`
    + `<canvas class="career-look" width="40" height="40" data-thumb="${esc(lookOf(o))}" aria-hidden="true"></canvas>`
    + `<div class="career-who"><b>${esc(t(o.nameKey))}</b>${o.boss ? ` <span class="career-boss">${t('screens.career.boss')}</span>` : ''}`
    + `<div class="career-meta">${t(LEVEL[o.level])} · <span class="career-state">${t(STATE[state])}</span></div>`
    + `${rules ? `<div class="career-rules">${rules}</div>` : ''}`
    + `${state === 'beaten' ? '' : `<div class="career-gold">${t('screens.career.firstWin', { n: o.firstWinGold })}</div>`}</div>${play}</li>`;
}

export function careerHtml(step: number, playable: boolean): string {
  const view = careerState(step);
  const leagues = view.leagues.map(l => {
    const done = l.opponents.every(o => o.state === 'beaten');
    return `<section class="career-league" data-league="${l.id}"${done ? ' data-done' : ''}><h3>${t(LEAGUE[l.id])}</h3>`
      + `<ol>${l.opponents.map(({ opponent, state }) => opponentHtml(opponent, state, playable)).join('')}</ol></section>`;
  }).join('');
  const done = view.complete ? `<div class="career-done" role="status">${t('screens.career.complete')}</div>` : '';
  const note = playable ? '' : `<p class="career-note">${t('screens.career.noProfile')}</p>`;
  return `${note}${done}${leagues}`;
}

/**
 * The play-screen entry (#1725): `name` is its short second line (the next opponent, or "complete"), `label` the spoken
 * form ("Next: Sunny"), and `thumb` the item of the art: that opponent's look (the last boss once the career is complete).
 */
export function careerEntry(step: number): { name: string; label: string; thumb: string } {
  const next = careerState(step).next;
  if (next) return { name: t(next.nameKey), label: t('screens.career.entryNext', { name: t(next.nameKey) }), thumb: lookOf(next) };
  const done = t('screens.career.entryDone');
  return { name: done, label: done, thumb: lookOf(CAREER_OPPONENTS[CAREER_OPPONENTS.length - 1]!) };
}

export function mountCareer(root: HTMLElement, ctx: CareerScreenPorts): ScreenHandle & { open(): void } {
  const el = insertCard(root, CAREER_DEF.id, HTML), list = $('career-list'), s = ctx.session;
  let shown = '';
  function render(): void {
    // Purist: the screen is never shown; a visible one (Purist switched on elsewhere) returns to the play screen.
    if (!ctx.query.features.career && !el.hidden) { ctx.home.to('m-sub'); return; }
    const p = s.profile, html = careerHtml(p ? s.stats[p.id]?.careerStep ?? 0 : 0, !!p && !!ctx.career);
    // An unchanged list keeps its nodes: a replaced button loses a click in progress (WebKit).
    if (html !== shown) { list.innerHTML = html; shown = html; paintItemThumbs(list, CAREER_LOOK_COLOR, 40); }
    if (!el.hidden) $('m-title').textContent = t('screens.career.title');
  }
  list.addEventListener('click', e => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-career]')?.dataset.career;
    if (id) ctx.career?.start(id);
  });
  // The entry sits on the play screen; Back without a history step returns there.
  $('career-back').addEventListener('click', () => ctx.home.to('m-sub'));
  applyI18n(el); render();
  return {
    el, def: CAREER_DEF, render,
    open: () => {
      if (!ctx.query.features.career) return;
      ctx.router.show('m-career'); render();
      // A later league opens on the next opponent, not on the beaten ones above it.
      list.querySelector('[data-state="next"]')?.scrollIntoView({ block: 'nearest' });
    },
  };
}
