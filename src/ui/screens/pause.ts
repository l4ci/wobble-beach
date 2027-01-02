import { screenDef } from './defs';
import { factorText, matchLengthLabel, presetSpeed, ruleChoice } from '../components/rule-names';
import { icon } from '../components/icon';
import type { ChipOption } from '../components/chips';
import type { MatchOverview, PadClaimPort, SessionQuery, SessionView, UiActions } from '../context';
import { CUSTOM_CHOICES, type GameMode } from '../../config/rules';
import type { ScreenDef } from '../router';
import { $, esc } from '../dom';
import { botDifficultyName } from '../../profile/bot-label';
import { paletteFor } from '../../data/colors';
import { t } from '../../i18n';
import type { PadLossState } from '../../profile/player-slots';
import { applyI18n } from '../i18n-dom';
import { changedRuleRows } from '../components/custom-rule-rows';
import { boardHtml } from '../components/board';
import { drawFigures } from '../components/figure-canvases';
import { bindGiveUpConfirm, giveUpConfirmHtml } from '../components/give-up-confirm';
import { insertScreen, type PreparedScreenHandle } from './types';

const HTML = boardHtml({
  id: 'm-pause', titleKey: 'menu.pause.title', size: 'narrow',
  // The X is the pause's registered back button (config/screens.ts): Escape and pad B click it, it resumes.
  close: { id: 'p-close', labelKey: 'menu.pause.resume' },
  body: `<div class="pause-board">
        <p id="p-pads" class="pause-pads" role="status" hidden></p>
        <section id="p-overview" data-i18n-aria-label="menu.setup.players"></section>
        <div class="pause-actions">
          <button id="p-resume" class="btn primary" type="button" data-i18n="menu.pause.resume"></button>
          <div class="pause-icons" id="p-list">
            <button class="btn" id="p-settings" type="button" data-i18n="menu.pause.settings" data-i18n-title="menu.pause.settings"></button>
            <button class="btn" id="p-stats" type="button" data-i18n="menu.pause.stats" data-i18n-title="menu.pause.stats"></button>
            <button class="btn" id="p-quests" type="button" data-i18n="quests.title" data-i18n-title="quests.title"></button>
          </div>
          <button id="p-main" class="pause-quiet" type="button"></button>
          <section id="p-who" class="pause-who" role="group" aria-labelledby="p-who-title" hidden>
            <h2 id="p-who-title" data-i18n="menu.pause.whoGivesUp"></h2>
            <div class="pause-list">
              <button class="btn" id="p-who-0" type="button"></button>
              <button class="btn" id="p-who-1" type="button"></button>
              <button class="btn" id="p-who-back" type="button" data-i18n="screens.common.back"></button>
            </div>
          </section>
          ${giveUpConfirmHtml('p-sure')}
        </div>
      </div>`,
});

/** Spectators end the game; after a human match there is nothing left to give up. */
export function pauseMainLabel(phase: string, mode: GameMode, linkUp = true): string {
  if (mode === 'bots') return t('menu.pause.endGame');
  if (mode === 'online') return t(givesUpOnline(phase, linkUp) ? 'menu.pause.giveUp' : 'menu.pause.leave');
  return t(phase === 'over' ? 'menu.pause.leave' : 'menu.pause.giveUp');
}

/** Whether the side action gives up the match (#2410): a local match with people in it that is not over; spectators and the result leave. */
export function givesUp(phase: string, mode: GameMode): boolean {
  return mode !== 'bots' && mode !== 'online' && phase !== 'over';
}

/** Whether the side action of an online pause gives up (#2412): the match is not over and the link is up; over, or with the link down (a give-up message would be lost), it leaves. */
export function givesUpOnline(phase: string, linkUp: boolean): boolean {
  return phase !== 'over' && linkUp;
}

export const PAUSE_DEF: ScreenDef = screenDef('m-pause');

export function overviewHtml(view: MatchOverview): string {
  const names = view.participants.map(p => `<div class="pause-participant"><span class="pause-avatar" style="--participant-color:${paletteFor(p.color).base}" aria-hidden="true"><canvas></canvas></span><strong style="--participant-color:${paletteFor(p.color).base}">${esc(p.name)}</strong>${p.difficulty === null ? '' : `<span class="pause-bot">${esc(t('menu.setup.bot'))} · ${esc(botDifficultyName(p.difficulty))}</span>`}</div>`);
  const sets = matchLengthLabel(view.maxSets);
  // Custom rules name their speed and factor; the standard presets read as on the setup chips ("Turbo · to 10", #2163).
  const fast = view.speedFactor !== 1;
  // A factor the setup does not offer takes the word of its neighbour.
  const offered = (CUSTOM_CHOICES.speed as readonly number[]).includes(view.speedFactor) ? view.speedFactor : fast ? 1.25 : 1;
  const custom = view.customRules ? ruleChoice('speed', offered) : null;
  const preset = presetSpeed(fast), speedIcon = (custom ?? preset).icon;
  const speed = custom ? `${custom.short} · ${factorText(view.speedFactor)}` : preset.label;
  const row = (label: string, value: string, drawing?: ChipOption<unknown>['icon'], custom = false) => `<div${custom ? ' class="pause-custom"' : ''}><dt>${esc(label)}</dt><dd>${drawing ? `<span class="inline-icon">${icon(drawing.id, drawing.registry)}</span> ` : ''}${esc(value)}</dd></div>`;
  return `<div class="pause-participants">${names[0]}<span class="pause-score">${view.points[0]} : ${view.points[1]}${view.maxSets > 1 ? `<small>${esc(t('screens.go.setResults', { list: `${view.sets[0]}:${view.sets[1]}` }))}</small>` : ''}</span>${names[1]}</div><dl class="pause-rules">${row(t('menu.setup.sets'), sets)}${row(t('menu.setup.speed'), speed, speedIcon)}${view.customRules ? changedRuleRows(view.customRules).map(r => row(r.label, r.value, r.icon, true)).join('') : ''}</dl>`;
}

/** #2573: one line per side that lost its pad in a local match, each in its own span. Empty when no side did. */
export function padLossHtml(lost: readonly [PadLossState | null, PadLossState | null]): string {
  return lost.map((state, side) => state === null ? '' : `<span data-state="${state}">${esc(t(`screens.padLost.${state}`, { side: t(side === 0 ? 'screens.padClaim.left' : 'screens.padClaim.right') }))}</span>`).join('');
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface PausePorts {
  padClaim: Pick<PadClaimPort, 'lost'>;
  actions: Pick<UiActions, 'online' | 'resumeGame' | 'giveUp' | 'showSettings' | 'showOwnProfile' | 'showQuests' | 'toMainMenu'>;
  query: Pick<SessionQuery, 'features' | 'matchOverview' | 'online' | 'phase'>;
  session: Pick<SessionView, 'mode' | 'pausedFrom'>;
}

/** Mounts the pause as a narrow board on the game overlay host in #menu (#1204): own ribbon, the X (= resume), Continue first. */
export function mountPause(root: HTMLElement, ctx: PausePorts): PreparedScreenHandle {
  const el = insertScreen(root, PAUSE_DEF.id, HTML);
  applyI18n(el); $('p-main').textContent = pauseMainLabel('play', ctx.session.mode, true);
  // The players are written only when something changed, so their drawn wobbles stay while the board renders again.
  let shownPlayers = '', figures: ResizeObserver | null = null;
  const renderPlayers = (): void => {
    const view = ctx.query.matchOverview, colorEffects = ctx.query.features.skins;
    const html = overviewHtml(view), looks = view.participants.map((p, i) => ({ skin: p.skin, fill: p.color, face: 'neutral' as const, side: i as 0 | 1, colorEffects }));
    const key = JSON.stringify([html, looks]);
    if (key === shownPlayers) return;
    shownPlayers = key; figures?.disconnect();
    $('p-overview').innerHTML = html;
    const canvases = [...$('p-overview').querySelectorAll?.('canvas') ?? []];
    figures = canvases.length ? drawFigures(canvases, looks) : null;
  };
  // A question takes the place of the list and closes with the pause: a tournament asks which of its two players gives up (#2410),
  // a match against a bot (free, career, weekly event) asks once whether to give up (#2734).
  let asking: 'who' | 'sure' | null = null;
  const sure = bindGiveUpConfirm($('p-sure'), { cancel: () => back(), confirm() { ask(null); ctx.actions.giveUp(); } });
  const ask = (question: 'who' | 'sure' | null): void => {
    asking = question;
    $('p-main').hidden = question !== null; $('p-list').hidden = question !== null;
    $('p-who').hidden = question !== 'who';
    sure.open(question === 'sure');
    if (question === 'who') $('p-who-0').focus();
  };
  const back = (): void => { ask(null); $('p-main').focus(); };
  const resume = (): void => { ask(null); ctx.actions.resumeGame(); };
  $('p-quests').addEventListener('click', () => { ctx.actions.showQuests('pause', $('p-quests')); });
  $('p-resume').addEventListener('click', resume);
  // The X is the registered back button (Escape and pad B click it, #1204); like every back button it owns its action.
  // While the question is open it steps back to the list, as Back does; otherwise it resumes the match.
  $('p-close').addEventListener('click', () => { if (asking) back(); else resume(); });
  $('p-settings').addEventListener('click', ctx.actions.showSettings);
  $('p-stats').addEventListener('click', () => ctx.actions.showOwnProfile('pause'));
  $('p-main').addEventListener('click', () => {
    const { mode } = ctx.session;
    // Online (#2412): a running match is given up, both sides get the online end screen and the link stays. After the result, with the
    // link down, or when the match is no longer live (the give-up reports false), there is only Leave.
    if (mode === 'online') {
      if (givesUpOnline(ctx.session.pausedFrom ?? ctx.query.phase, ctx.query.online.connectionAlive) && ctx.actions.online.giveUp()) return;
      ctx.actions.online.leave(); ctx.actions.toMainMenu();
      return;
    }
    if (!givesUp(ctx.session.pausedFrom ?? ctx.query.phase, mode) || !ctx.query.matchOverview.pointPlayed) { ctx.actions.toMainMenu(); return; }
    if (mode === 'tournament') ask('who'); else if (mode === 'bot' && !ctx.query.matchOverview.team) ask('sure'); else ctx.actions.giveUp();
  });
  for (const seat of [0, 1] as const) $(`p-who-${seat}`).addEventListener('click', () => { ask(null); ctx.actions.giveUp(seat); });
  $('p-who-back').addEventListener('click', back);
  return {
    el, def: PAUSE_DEF,
    // Every opening of the pause starts on the list: a resume that did not use the pause buttons (`startMatch`) leaves the question open.
    prepare() { ask(null); },
    render() {
      // Purist mode hides achievements and stats wherever the main menu does.
      $('p-stats').hidden = !ctx.query.features.achievements;
      $('p-quests').hidden = !ctx.query.features.quests;
      $('p-main').textContent = pauseMainLabel(ctx.session.pausedFrom ?? ctx.query.phase, ctx.session.mode, ctx.session.mode !== 'online' || ctx.query.online.connectionAlive);
      renderPlayers();
      ctx.query.matchOverview.participants.forEach((p, seat) => { $(`p-who-${seat}`).textContent = p.name; });
      $('p-who').hidden = asking !== 'who'; sure.render();
      const pads = padLossHtml(ctx.padClaim.lost());
      $('p-pads').innerHTML = pads; $('p-pads').hidden = pads === '';
    },
  };
}
