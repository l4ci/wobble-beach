import { ruleLabel } from '../components/rule-icons';
import { icon } from '../components/icon';
import type { ChipOption } from '../components/chips';
import type { MatchOverview, SessionQuery, SessionView, UiActions } from '../context';
import type { GameMode } from '../../config/rules';
import type { ScreenDef } from '../router';
import { $, esc } from '../dom';
import { botDifficultyName } from '../../profile/bot-label';
import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { changedRuleRows, customSpeedLabel, customSpeedKey } from '../components/custom-rule-rows';
import { insertScreen, type ScreenHandle } from './types';

const HTML = `<div id="m-pause" hidden>
    <div class="pausebg"></div>
    <div class="pausehead head fly" data-i18n="menu.pause.title"></div>
    <div class="pause-content">
    <section id="p-overview" data-i18n-aria-label="menu.setup.players"></section>
    <div class="plist">
      <button class="fly d1" id="p-resume" data-i18n="menu.pause.resume"></button>
      <button class="fly d2" id="p-settings" data-i18n="menu.pause.settings"></button>
      <button class="fly d3" id="p-stats" data-i18n="menu.pause.stats"></button>
      <button class="fly d4" id="p-quests" data-i18n="quests.title"></button>
      <button class="fly d4 dim" id="p-main"></button>
    </div>
    </div>
  </div>`;

/** Zuschauer beenden das Spiel; nach einem menschlichen Match gibt es nichts mehr aufzugeben. */
export function pauseMainLabel(phase: string, mode: GameMode): string {
  if (mode === 'bots') return t('menu.pause.endGame');
  return t(phase === 'over' ? 'menu.pause.leave' : 'menu.pause.giveUp');
}

export const PAUSE_DEF: ScreenDef = { id: 'm-pause', group: 'menu', primary: 'p-resume' };

export function overviewHtml(view: MatchOverview): string {
  const names = view.participants.map(p => `<div class="pause-participant"><strong style="--participant-color:${esc(p.color)}">${esc(p.name)}</strong>${p.difficulty === null ? '' : `<span class="pause-bot">${esc(t('menu.setup.bot'))} · ${esc(botDifficultyName(p.difficulty))}</span>`}</div>`);
  const sets = view.maxSets === 1 ? t('menu.setup.oneSet') : view.maxSets === 3 ? t('menu.setup.bo3') : view.maxSets === 5 ? t('menu.setup.bo5') : t('online.rule.bestOf', { n: view.maxSets });
  const speed = (view.customRules ? customSpeedLabel(view.speedFactor) : null) ?? t(view.speedFactor === 1 ? 'menu.setup.speed.1' : 'menu.setup.speed.2');
  const speedKey = (view.customRules ? customSpeedKey(view.speedFactor) : null) ?? (view.speedFactor === 1 ? 'menu.setup.speed.1' : 'menu.setup.speed.2');
  const row = (label: string, value: string, drawing?: ChipOption<unknown>['icon']) => `<div><dt>${esc(label)}</dt><dd>${drawing ? `<span class="inline-icon inline-icon-text">${icon(drawing.id, drawing.registry)}</span> ` : ''}${esc(value)}</dd></div>`;
  return `<div class="pause-participants">${names[0]}<span class="pause-vs">vs</span>${names[1]}</div><dl class="pause-rules">${row(t('menu.setup.sets'), sets)}${row(t('menu.setup.speed'), `${speed} · ${view.speedFactor}×`, ruleLabel(speedKey).icon)}${view.customRules ? changedRuleRows(view.customRules).map(r => row(r.label, r.value, r.icon)).join('') : ''}</dl>`;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface PausePorts {
  actions: Pick<UiActions, 'online' | 'resumeGame' | 'showSettings' | 'showStats' | 'showQuests' | 'toMainMenu'>;
  query: Pick<SessionQuery, 'features' | 'matchOverview' | 'phase'>;
  session: Pick<SessionView, 'mode' | 'pausedFrom'>;
}

export function mountPause(root: HTMLElement, ctx: PausePorts): ScreenHandle {
  const el = insertScreen(root, PAUSE_DEF.id, HTML);
  applyI18n(el); $('p-main').textContent = pauseMainLabel('play', ctx.session.mode);
  $('p-quests').addEventListener('click', () => { ctx.actions.showQuests('pause', $('p-quests')); });
  $('p-resume').addEventListener('click', ctx.actions.resumeGame);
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
    },
  };
}
