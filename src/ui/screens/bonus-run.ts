import { COLORS } from '../../data/colors';
import '../../styles/screens/bonus-run.css';
import { isRunCard, RUN_BONUSES, RUN_POINTS, runLevelOf, type RunBonusId, type RunCard, type RunChoice } from '../../config/run-bonuses';
import { RUN_CARD_PAY } from '../../data/economy';
import { onLangChange, t, type TextKey } from '../../i18n';
import { bonusPictureSvg, RUN_STEPS } from '../components/bonus-art';
import { closeButton } from '../components/close-button';
import { toast } from '../components/toast';
import { drawFigures } from '../components/figure-canvases';
import { bonusListHtml, bonusName, bonusText, cardName, cardText, groupLabel, marksHtml, payHtml, stripHtml } from '../components/run-marks';
import type { SessionQuery } from '../context';
import type { BonusRunCourse, BonusRunPorts, RunRivalView, RunView } from '../contracts/bonus-run';
import { esc, replay } from '../dom';
import { applyI18n } from '../i18n-dom';
import type { HomeReturn, ScreenRouter } from '../router';
import { diffKey } from '../text-keys';
import { BONUS_RUN_DEF } from './defs';
import { insertBefore, insertCard, setCardTitle, type ScreenHandle } from './types';
import { sectionHeading } from '../components/setting-card';

const HTML = `<div id="m-bonus-run" class="cv menu-style" hidden>
  <div class="br-body"></div>
  <div class="actions br-foot"><div class="br-yours"></div><button type="button" class="primary" id="br-go"></button></div>
  ${closeButton('br-back', 'screens.common.close')}
</div>`;
const STEP_TEXT: readonly TextKey[] = ['bonusRun.step1', 'bonusRun.step2', 'bonusRun.step3'];
const TITLE: Readonly<Record<RunView['kind'], TextKey>> = { start: 'bonusRun.title', cards: 'bonusRun.choose', due: 'bonusRun.title', result: 'bonusRun.over' };
/** The rivals of a long run: the last ones; the number above names them all. */
const SHOWN = 12;

const look = (cls = ''): string => `<canvas class="br-look${cls}" aria-hidden="true"></canvas>`;
const choiceHtml = (id: RunChoice, words: string, chosen: boolean): string =>
  `<button type="button" class="br-card" data-bonus="${id}" aria-pressed="${chosen}">${bonusPictureSvg(id)}<span class="br-words">${words}</span></button>`;
/** A gold or XP card (#3093): it has no levels, only its amount. */
const payCardHtml = (card: RunCard, chosen: boolean): string =>
  choiceHtml(card, `<span class="br-who card">${esc(t('bonusRun.card.next'))}</span><strong>${esc(cardName(card))}</strong><span>${esc(cardText(card))}</span>`, chosen);
function cardHtml(id: RunBonusId, picks: readonly RunBonusId[], chosen: boolean): string {
  const level = runLevelOf(picks, id) + 1;
  const dots = RUN_BONUSES[id].levels.map((_, i) => `<i class="${i < level - 1 ? 'on' : i === level - 1 ? 'new' : ''}"></i>`).join('');
  return choiceHtml(id, `${groupLabel(id)}<strong>${esc(bonusName(id))}</strong><span>${esc(bonusText(id, level))}</span><span class="br-dots" aria-hidden="true">${dots}</span>`, chosen);
}
function bodyHtml(v: RunView, chosen: RunChoice | null): string {
  switch (v.kind) {
    case 'start': return `<ol class="br-steps">${RUN_STEPS.map((svg, i) => `<li>${svg}<span>${esc(t(STEP_TEXT[i]!, { n: RUN_POINTS }))}</span></li>`).join('')}</ol>
      <div class="br-ladder" aria-hidden="true">${v.rivals.map((_, i) => look(i ? ' dark' : '')).join('')}<span>…</span></div>
      <div class="br-levels" aria-hidden="true">${[0, 1, 2].map(l => `<span>${esc(t(diffKey(l)))}</span>`).join('')}</div>
      <p class="br-lead">${esc(t('bonusRun.rule'))}</p>`;
    case 'cards': return `<p class="br-lead">${esc(t('bonusRun.lead', { name: v.beaten, score: v.score, next: v.next }))}</p><div class="br-cards">${v.offer.map(id => isRunCard(id) ? payCardHtml(id, id === chosen) : cardHtml(id, v.picks, id === chosen)).join('')}</div>`;
    case 'due': return `${look(' big')}<p class="br-lead">${esc(v.again ? t('bonusRun.againText', { name: v.next.name, score: v.again }) : t('bonusRun.due', { name: v.next.name }))}</p>${v.card ? `<p class="br-lead br-from">${esc(t('bonusRun.card.due'))} ${payHtml(RUN_CARD_PAY[v.card])}</p>` : ''}`;
    case 'result': return `<p class="br-wins"><b>${v.wins}</b> <span>${esc(t('bonusRun.wins'))}</span></p>
      ${v.xp || v.gold ? `<p class="br-pay"><span>${esc(t('screens.go.xp', { n: v.xp }))}</span> <span class="gold">${esc(t('screens.go.gold', { n: v.gold }))}</span></p>` : ''}
      ${v.cards.xp || v.cards.gold ? `<p class="br-lead br-from">${esc(t('bonusRun.card.sum'))} ${payHtml(v.cards)}</p>` : ''}
      <p class="br-lead br-stop">${v.end === 'stopped' ? '' : look()}<span>${esc(v.end === 'stopped' ? t('bonusRun.ended') : v.end === 'gaveUp' ? t('bonusRun.gaveUp', { name: v.last.name }) : t('bonusRun.stopped', { name: v.last.name, score: v.score }))}</span></p>
      ${v.beaten.length ? `<section class="br-panel">${sectionHeading({ html: esc(t('bonusRun.beat')) })}<div class="br-beaten" aria-hidden="true">${v.beaten.slice(-SHOWN).map(() => look()).join('')}</div></section>` : ''}
      ${v.picks.length ? `<section class="br-panel">${sectionHeading({ html: esc(t('bonusRun.bonuses')) })}${marksHtml(v.picks)}</section>` : ''}`;
  }
}
/** Who is on the canvases of a view, in their order. */
const shownRivals = (v: RunView): readonly RunRivalView[] => v.kind === 'start' ? v.rivals : v.kind === 'due' ? [v.next] : v.kind === 'result' ? [...(v.end === 'stopped' ? [] : [v.last]), ...v.beaten.slice(-SHOWN)] : [];
const goLabel = (v: RunView, chosen: RunChoice | null): string =>
  v.kind === 'start' ? t('bonusRun.start') : v.kind === 'result' ? t('bonusRun.newRun') : v.kind === 'due' ? t(v.open ? 'bonusRun.resume' : v.again ? 'bonusRun.playAgain' : 'bonusRun.fight')
    : chosen ? t('bonusRun.take', { name: isRunCard(chosen) ? cardName(chosen) : bonusName(chosen) }) : t('bonusRun.tap');

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface BonusRunScreenPorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  query: Pick<SessionQuery, 'features'>;
  bonusRun?: BonusRunPorts;
}

/** The Bonus Run (#2976): how it works, the choice after a win, the match that is due, the result; and the strip beside the court. */
export function mountBonusRun(root: HTMLElement, ctx: BonusRunScreenPorts): ScreenHandle & { open(): void; started(): void; interrupted(): void; left(): void; wentBack(to: number | null): void; waits(): void } {
  const el = insertCard(root, BONUS_RUN_DEF.id, HTML), course: BonusRunCourse | undefined = ctx.bonusRun?.course;
  const body = el.querySelector<HTMLElement>('.br-body')!, yours = el.querySelector<HTMLElement>('.br-yours')!, go = el.querySelector<HTMLButtonElement>('#br-go')!;
  const strip = insertBefore('help', 'run-strip', '<div id="run-strip" hidden></div>');
  let chosen: RunChoice | null = null, shown = '', figures: ResizeObserver | null = null;
  function render(): void {
    if (!course) return;
    const v = course.view();
    if (v.kind !== 'cards' || (chosen && !v.offer.includes(chosen))) chosen = null;
    applyI18n(el);
    if (!el.hidden) setCardTitle(t(v.kind === 'due' && v.again ? 'bonusRun.again' : v.kind === 'cards' && v.offer.every(isRunCard) ? 'bonusRun.card.choose' : TITLE[v.kind]));
    el.dataset.view = v.kind;
    const html = bodyHtml(v, null);
    if (html !== shown) {   // unchanged cards keep their nodes, so a choice does not redraw them
      body.innerHTML = html; shown = html;
      figures?.disconnect();
      const plain = { id: 'bumps', parts: [] };
      figures = drawFigures([...body.querySelectorAll('canvas')], shownRivals(v).map(r => ({ skin: ctx.query.features.skins ? r.skin : plain, fill: COLORS[r.color][0], face: 'neutral', side: 0, colorEffects: ctx.query.features.skins })));
    }
    for (const card of body.querySelectorAll<HTMLElement>('.br-card')) card.setAttribute('aria-pressed', String(card.dataset.bonus === chosen));
    yours.innerHTML = v.kind === 'start' || v.kind === 'result' ? (v.best ? `<span class="br-best">${esc(v.kind === 'result' && v.newBest ? `${t('bonusRun.newBest')}${v.before ? ` ${t('bonusRun.before', { n: v.before })}` : ''}` : t('bonusRun.best', { n: v.best }))}</span>` : '')
      : v.picks.length ? `<span>${esc(t('bonusRun.yours'))}</span>${marksHtml(v.picks)}` : '';
    go.textContent = goLabel(v, chosen);
    // Not `disabled`: the button keeps the focus of a keyboard or a pad and says what to do first.
    if (v.kind === 'cards' && !chosen) go.setAttribute('aria-disabled', 'true'); else go.removeAttribute('aria-disabled');
  }
  body.addEventListener('click', e => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-bonus]')?.dataset.bonus as RunChoice | undefined;
    if (id) { chosen = id; render(); }
  });
  // One press takes the card, another one starts the match: a held key and the second press of a double click do nothing.
  go.addEventListener('keydown', e => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault(); });
  go.addEventListener('click', e => {
    const kind = course?.view().kind;
    if (kind === 'due' && e.detail > 1) return;
    if (kind === 'cards') { if (chosen) course!.take(chosen); } else if (kind === 'due') course!.play(); else course?.start();
    render();   // the next rival after a choice; also a match whose code or outfits did not load leaves this card open
  });
  el.querySelector('#br-back')!.addEventListener('click', () => { ctx.home.to('m-sub'); });

  /** Beside the court and on the pause card while a match of the run is on. */
  function drawMatch(on: boolean): void {
    document.getElementById('p-run')?.remove();
    strip.hidden = !on;
    if (!on || !course) return;
    const { step, picks } = course.match();
    strip.innerHTML = stripHtml(step, picks);
    document.getElementById('p-overview')?.insertAdjacentHTML('afterend', `<div id="p-run">${bonusListHtml(step, picks)}</div>`);
  }
  onLangChange(() => { if (!strip.hidden) drawMatch(true); });
  const open = (): void => { chosen = null; ctx.router.show(BONUS_RUN_DEF.id); render(); replay(el); };
  return {
    el, def: BONUS_RUN_DEF, render, open,
    started() { drawMatch(true); },
    /** An online match took the place of the match of the run. */
    interrupted() { drawMatch(false); },
    /** Back from a match of the run: the cards, the match that is due or the result. */
    left() { drawMatch(false); open(); },
    /** The server has not confirmed the run up to here (#3118): it goes on from match `to`, or is over (null). */
    wentBack(to) { open(); if (to !== null) toast(t('bonusRun.back', { n: to })); },
    /** The next match needs a connection (#3118): the run stays at it, and the button tries again. */
    waits() { if (el.hidden) open(); else render(); if (course) toast(t('bonusRun.waits', { n: course.match().step })); },
  };
}
