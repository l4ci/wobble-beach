import { screenDef } from './defs';
import { matchLengthLabel, ruleLabel } from '../components/rule-icons';
import { icon } from '../components/icon';
import type { ChipOption } from '../components/chips';
import type { MatchOverview, PadClaimPort, SessionQuery, SessionView, UiActions } from '../context';
import type { GameMode } from '../../config/rules';
import type { ScreenDef } from '../router';
import { $, esc } from '../dom';
import { botDifficultyName } from '../../profile/bot-label';
import { paletteFor } from '../../data/colors';
import { t } from '../../i18n';
import type { PadLossState } from '../../profile/player-slots';
import { applyI18n } from '../i18n-dom';
import { changedRuleRows, customSpeedKey } from '../components/custom-rule-rows';
import { boardHtml } from '../components/board';
import { insertScreen, type ScreenHandle } from './types';

const HTML = boardHtml({
  id: 'm-pause', titleKey: 'menu.pause.title', size: 'narrow',
  // The X is the pause's registered back button (config/screens.ts): Escape and pad B click it, it resumes.
  close: { id: 'p-close', labelKey: 'menu.pause.resume' },
  body: `<div class="pause-board">
        <p id="p-pads" class="pause-pads" role="status" hidden></p>
        <section id="p-overview" data-i18n-aria-label="menu.setup.players"></section>
        <div class="pause-list">
          <button class="btn" id="p-settings" type="button" data-i18n="menu.pause.settings"></button>
          <button class="btn" id="p-stats" type="button" data-i18n="menu.pause.stats"></button>
          <button class="btn" id="p-quests" type="button" data-i18n="quests.title"></button>
        </div>
      </div>`,
  foot: `<div class="left"><button id="p-main" class="danger" type="button"></button></div>
        <button id="p-resume" class="primary" type="button" data-i18n="menu.pause.resume"></button>`,
});

/** Spectators end the game; after a human match there is nothing left to give up. */
export function pauseMainLabel(phase: string, mode: GameMode): string {
  if (mode === 'bots') return t('menu.pause.endGame');
  return t(phase === 'over' ? 'menu.pause.leave' : 'menu.pause.giveUp');
}

export const PAUSE_DEF: ScreenDef = screenDef('m-pause');

export function overviewHtml(view: MatchOverview): string {
  const names = view.participants.map(p => `<div class="pause-participant"><strong style="--participant-color:${paletteFor(p.color).base}">${esc(p.name)}</strong>${p.difficulty === null ? '' : `<span class="pause-bot">${esc(t('menu.setup.bot'))} · ${esc(botDifficultyName(p.difficulty))}</span>`}</div>`);
  const sets = matchLengthLabel(view.maxSets);
  // Custom rules name their speed and factor; the standard presets read as on the setup chips ("Turbo · to 10", #2163).
  const fast = view.speedFactor !== 1;
  const speedKey = view.customRules ? customSpeedKey(view.speedFactor) ?? (fast ? 'menu.setup.speed.2' : 'menu.setup.speed.1') : fast ? 'menu.setup.speedTurbo' : 'menu.setup.speedNormal';
  const { label: speedLabel, icon: speedIcon } = ruleLabel(speedKey);
  const speed = view.customRules ? `${speedLabel} · ${view.speedFactor}×` : speedLabel;
  const row = (label: string, value: string, drawing?: ChipOption<unknown>['icon']) => `<div><dt>${esc(label)}</dt><dd>${drawing ? `<span class="inline-icon">${icon(drawing.id, drawing.registry)}</span> ` : ''}${esc(value)}</dd></div>`;
  return `<div class="pause-participants">${names[0]}<span class="pause-vs">vs</span>${names[1]}</div><dl class="pause-rules">${row(t('menu.setup.sets'), sets)}${row(t('menu.setup.speed'), speed, speedIcon)}${view.customRules ? changedRuleRows(view.customRules).map(r => row(r.label, r.value, r.icon)).join('') : ''}</dl>`;
}

/** #2573: one line per side that lost its pad in a local match, each in its own span. Empty when no side did. */
export function padLossHtml(lost: readonly [PadLossState | null, PadLossState | null]): string {
  return lost.map((state, side) => state === null ? '' : `<span data-state="${state}">${esc(t(`screens.padLost.${state}`, { side: t(side === 0 ? 'screens.padClaim.left' : 'screens.padClaim.right') }))}</span>`).join('');
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface PausePorts {
  padClaim: Pick<PadClaimPort, 'lost'>;
  actions: Pick<UiActions, 'online' | 'resumeGame' | 'showSettings' | 'showStats' | 'showQuests' | 'toMainMenu'>;
  query: Pick<SessionQuery, 'features' | 'matchOverview' | 'phase'>;
  session: Pick<SessionView, 'mode' | 'pausedFrom'>;
}

/** Mounts the pause as a narrow board on the game overlay host in #menu (#1204): own ribbon, the X (= resume), footer. */
export function mountPause(root: HTMLElement, ctx: PausePorts): ScreenHandle {
  const el = insertScreen(root, PAUSE_DEF.id, HTML);
  applyI18n(el); $('p-main').textContent = pauseMainLabel('play', ctx.session.mode);
  $('p-quests').addEventListener('click', () => { ctx.actions.showQuests('pause', $('p-quests')); });
  $('p-resume').addEventListener('click', ctx.actions.resumeGame);
  // The X is the registered back button (Escape and pad B click it, #1204); like every back button it owns its action.
  $('p-close').addEventListener('click', ctx.actions.resumeGame);
  $('p-settings').addEventListener('click', ctx.actions.showSettings);
  $('p-stats').addEventListener('click', () => ctx.actions.showStats('pause', 'stats'));
  $('p-main').addEventListener('click', () => {
    // Online, giving up tells the other side (`leave`) before the link goes.
    if (ctx.session.mode === 'online') ctx.actions.online.leave();
    ctx.actions.toMainMenu();
  });
  return {
    el, def: PAUSE_DEF,
    render() {
      // Purist mode hides achievements and stats wherever the main menu does.
      $('p-stats').hidden = !ctx.query.features.achievements;
      $('p-quests').hidden = !ctx.query.features.quests;
      $('p-main').textContent = pauseMainLabel(ctx.session.pausedFrom ?? ctx.query.phase, ctx.session.mode);
      $('p-overview').innerHTML = overviewHtml(ctx.query.matchOverview);
      const pads = padLossHtml(ctx.padClaim.lost());
      $('p-pads').innerHTML = pads; $('p-pads').hidden = pads === '';
    },
  };
}
