import type { SessionQuery, SessionView } from '../context';
import { ORIGIN_HOME, type HomeReturn, type ScreenRouter } from '../router';
import { $, esc } from '../dom';
import { closeButton } from '../components/close-button';
import { drawFigures } from '../components/figure-canvases';
import { insertCard, setCardTitle, type PreparedScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { t, type TextKey } from '../../i18n';
import { CAREER_OPPONENTS, type CareerOpponent } from '../../data/career';
import { careerRuleInputs, careerState, type CareerSlot } from '../../profile/career';
import { ruleChanges } from '../components/rule-pills';
import { CAREER_LOOK_COLOR, type CareerOrigin, type CareerPorts } from './career-model';
import { CAREER_DEF } from './defs';

/**
 * The career ladder (#1725) on the menu card (the beach board's menu host): four leagues of five opponents, each with its
 * wobble in its full outfit (larger for a boss and the next opponent, #2821), name, level and state; bosses are marked, the next opponent is highlighted with Play, a beaten one offers Play again.
 * The complete career shows a closing state. Purist hides the screen (`VisibleFeatures.career`); the route and the start port
 * refuse there too.
 */
const HTML = `<div id="m-career" class="cv menu-style" hidden>
      <div class="career" id="career-list"></div>
      ${closeButton('career-back', 'screens.common.close')}
    </div>`;

export { CAREER_DEF } from './defs';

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
function opponentHtml(o: CareerOpponent, state: CareerSlot, playable: boolean): string {
  // The rule pills' words (#1823), one unbroken span each: a narrow row wraps between rules, never inside one.
  const rules = ruleChanges(careerRuleInputs(o)).map(p => `<span>${esc(p.label)}</span>`).join(' · ');
  const play = playable && state !== 'locked'
    ? `<button type="button" class="btn${state === 'next' ? ' primary' : ''}" data-career="${o.id}">${t(state === 'next' ? 'screens.career.play' : 'screens.career.replay')}</button>` : '';
  return `<li class="career-opp" data-opponent="${o.id}" data-state="${state}"${o.boss ? ' data-boss' : ''}>`
    + `<canvas class="career-look" aria-hidden="true"></canvas>`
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

export function mountCareer(root: HTMLElement, ctx: CareerScreenPorts): PreparedScreenHandle & Pick<CareerPorts, 'open'> {
  const el = insertCard(root, CAREER_DEF.id, HTML), list = $('career-list'), s = ctx.session;
  let shown = '', figures: ResizeObserver | null = null, visible = false;
  // The home's Again opens the screen too, once the ladder is done (#3080); a direct address keeps the play screen, where its entry sits.
  let from: CareerOrigin = 'play';
  function render(): void {
    // Purist: the screen is never shown; a visible one (Purist switched on elsewhere) returns to the play screen.
    if (!ctx.query.features.career && !el.hidden) { ctx.home.to('m-sub'); return; }
    const p = s.profile, html = careerHtml(p ? s.stats[p.id]?.careerStep ?? 0 : 0, !!p && !!ctx.career);
    // An unchanged list keeps its nodes: a replaced button loses a click in progress (WebKit).
    if (html !== shown) {
      list.innerHTML = html; shown = html;
      figures?.disconnect();
      figures = drawFigures([...list.querySelectorAll('canvas')], CAREER_OPPONENTS.map(o => ({ skin: o.skin, fill: CAREER_LOOK_COLOR, face: 'neutral', side: 0, colorEffects: true })));
    }
    if (!el.hidden) setCardTitle(t('screens.career.title'));
    // Each showing, from an entry or its own address, starts at the next opponent, not on the beaten ones above it.
    if (!el.hidden && !visible) list.querySelector('[data-state="next"]')?.scrollIntoView({ block: 'center' });
    visible = !el.hidden;
  }
  list.addEventListener('click', e => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-career]')?.dataset.career;
    if (id) ctx.career?.start(id);
  });
  // Back without a history step returns to the screen that opened the career.
  $('career-back').addEventListener('click', () => ctx.home.to(ORIGIN_HOME[from]));
  applyI18n(el); render();
  return {
    el, def: CAREER_DEF, render,
    // Nothing renders the screen while it is hidden: each entry (address, Back, Forward) starts a new showing.
    prepare() { visible = false; },
    open: (origin = 'play') => {
      if (!ctx.query.features.career) return;
      from = origin;
      visible = false;
      ctx.router.show('m-career'); render();
    },
  };
}
