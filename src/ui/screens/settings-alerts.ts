import type { PushSwitch } from '@wobble/shared/protocol';
import type { TextKey } from '../../i18n';
import type { AlertsState, AlertsUi } from '../contracts/alerts';
import { mountHelpTip } from '../components/help-tip';
import { foldHtml, mountFold } from '../components/fold';
import { cardRow, sectionHeading, settingCard } from '../components/setting-card';
import { toggleSwitch } from '../components/toggle-switch';
import { applyI18n } from '../i18n-dom';
import { $ } from '../dom';

/** Beside the built scripts' folder. Not relative to the page: its address gains the language (`/en/`) after the start. */
const SCRIPT = import.meta.url;
const ICON = import.meta.env.DEV ? '/apple-touch-icon.png' : new URL('../apple-touch-icon.png', SCRIPT).href;

type Row = readonly [PushSwitch, TextKey, TextKey];
/** The types of messages in the order of the tab, one folded group each (#3211, #3260): friends, tournaments, reminders. */
const FRIENDS: readonly Row[] = [
  ['invite', 'alerts.invite', 'alerts.invite.note'],
  ['ready', 'alerts.ready', 'alerts.ready.note'],
  ['friend', 'alerts.request', 'alerts.request.note'],
];
const TOURNAMENTS: readonly Row[] = [
  ['tournament', 'alerts.tournament.row', 'alerts.tournament.note'],
];
const REMINDERS: readonly Row[] = [
  ['quests', 'alerts.quests', 'alerts.quests.note'],
  ['season', 'alerts.season', 'alerts.season.note'],
  ['news', 'alerts.news', 'alerts.news.note'],
  ['playtest', 'alerts.playtest', 'alerts.playtest.note'],
];
const TYPES: readonly Row[] = [...FRIENDS, ...TOURNAMENTS, ...REMINDERS];
const GROUPS = [
  ['al-friends', 'alerts.friends', 'alerts.friends.sub', FRIENDS],
  ['al-tournaments', 'alerts.tournament', 'alerts.tournaments.sub', TOURNAMENTS],
  ['al-reminders', 'alerts.reminders', 'alerts.reminders.sub', REMINDERS],
] as const;
/** One line instead of the controls. */
const LINE: Partial<Record<AlertsState, TextKey>> = { 'in-app': 'alerts.inApp', unsupported: 'alerts.unsupported', unavailable: 'alerts.unavailable' };

const stroke = (paths: string): string => `<svg class="al-ic" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
const STEPS: readonly (readonly [string, TextKey])[] = [
  [stroke('<path d="M8 9H6v12h12V9h-2M12 15V3M8 7l4-4 4 4"/>'), 'alerts.steps.share'],
  [stroke('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/>'), 'alerts.steps.add'],
  [`<img class="al-ic al-app" src="${ICON}" alt="">`, 'alerts.steps.open'],
];

const line = (id: string, key: TextKey, cls = 'al-fine'): string => `<p class="${cls}" id="${id}" data-i18n="${key}" hidden></p>`;
const signIn = (id: string): string => `<button class="btn primary al-signin" id="${id}" type="button" data-i18n="alerts.signIn"></button>`;
const switchRow = (name: string, text: TextKey, note: TextKey): string =>
  cardRow({ text, nameId: `l-al-${name}`, note: `<p class="row-note" data-i18n="${note}"></p>`, control: `<span class="swhost" id="c-al-${name}"></span>` });

const HTML = `<div id="al-steps" class="menu-card al-info" hidden>
    ${sectionHeading('alerts.steps.title', { level: 3 })}
    <ol class="al-steps">${STEPS.map(([icon, key], i) => `<li><span class="al-num">${i + 1}</span>${icon}<span class="al-step" data-i18n="${key}"></span></li>`).join('')}</ol>
    <p class="al-fine" data-i18n="alerts.codeHint"></p>
    <div id="al-steps-guest" class="al-guest" hidden><p data-i18n="alerts.stepsSignIn"></p>${signIn('al-steps-signin')}</div>
  </div>
  <div id="al-guest" class="menu-card al-info al-guest" hidden><p data-i18n="alerts.guest"></p>${signIn('al-signin')}<p class="al-fine" id="al-guest-code" data-i18n="alerts.codeHint" hidden></p></div>
  <div id="al-main">${settingCard(
    cardRow({ text: 'alerts.main', nameId: 'l-al-main', helpId: 'h-al-main', control: '<span class="swhost" id="c-al-main"></span>' }),
    '<div class="row card-row" id="al-blocked" hidden><div class="row-text"><span class="rl" data-i18n="alerts.blocked"></span><p class="row-note" data-i18n="alerts.blocked.ios"></p><p class="row-note" data-i18n="alerts.blocked.other"></p></div></div>',
  )}</div>
  ${line('al-line', 'alerts.unavailable', 'al-line')}
  ${line('al-tip', 'alerts.tip')}
  <p class="al-fine al-status" id="al-note" role="status"></p>
  <div id="al-choices"><div class="al-gap">${GROUPS.map(([id, title, sub, rows]) => foldHtml(id, title, sub, settingCard(...rows.map(([type, text, note]) => switchRow(type, text, note))))).join('')}</div>
    <div class="al-gap">${settingCard(switchRow('quiet', 'alerts.quiet', 'alerts.quiet.note'))}</div>
    <div class="al-center"><button class="btn" id="al-test" type="button" data-i18n="alerts.test"></button></div>
    <p class="al-fine" data-i18n="alerts.never"></p>
  </div>`;

export interface SettingsAlertsHandle {
  /** Closes the groups again: every opening of the settings starts with them folded. */
  fold(): void;
  /** `canSignIn`: not over a match or a tournament, leaving for the Account window would abandon it. */
  render(canSignIn: boolean): void;
}

/** The Alerts tab of the settings (#3210): what this device can do decides which parts show. */
export function mountSettingsAlerts(host: HTMLElement, ui: AlertsUi): SettingsAlertsHandle {
  host.innerHTML = HTML;
  mountHelpTip($('h-al-main'), { label: 'alerts.mainQuestion', text: 'alerts.mainHelp' });
  applyI18n(host);
  const folds = GROUPS.map(([id, , sub]) => mountFold(id, sub));
  for (const id of ['al-steps-signin', 'al-signin']) $(id).addEventListener('click', () => ui.signIn());
  $('al-test').addEventListener('click', () => ui.test());
  return {
    fold() { for (const f of folds) f.reset(); },
    render(canSignIn) {
      for (const f of folds) f.render();
      const v = ui.view(), s = v.state;
      const text = LINE[s];
      $('al-steps').hidden = s !== 'home-screen';
      $('al-steps-guest').hidden = !v.guest;
      $('al-guest').hidden = s !== 'guest';
      $('al-guest-code').hidden = !v.codeHint;
      for (const id of ['al-steps-signin', 'al-signin']) $(id).hidden = !canSignIn;
      $('al-line').hidden = !text;
      if (text) { $('al-line').setAttribute('data-i18n', text); applyI18n(host); }
      $('al-main').hidden = !(s === 'off' || s === 'on' || s === 'blocked' || s === 'loading');
      $('al-blocked').hidden = s !== 'blocked';
      $('al-tip').hidden = !v.tip;
      $('al-choices').hidden = !!text;
      const on = s === 'on';
      toggleSwitch($('c-al-main'), on, value => ui.setOn(value), { labelledBy: 'l-al-main', disabled: v.busy || !(s === 'on' || s === 'off') });
      for (const [type] of TYPES) toggleSwitch($(`c-al-${type}`), v.settings.types[type], value => ui.setType(type, value), { labelledBy: `l-al-${type}`, disabled: v.busy || !on });
      toggleSwitch($('c-al-quiet'), v.settings.quiet, value => ui.setQuiet(value), { labelledBy: 'l-al-quiet', disabled: v.busy || !on });
      $<HTMLButtonElement>('al-test').disabled = v.busy || !on;
      const note = $('al-note'), key: TextKey | null = v.note === 'tested' ? 'alerts.tested' : v.note === 'failed' ? 'alerts.failed' : v.note === 'dropped' ? 'alerts.dropped' : null;
      note.hidden = !key;
      if (key) { note.setAttribute('data-i18n', key); applyI18n(host); } else note.textContent = '';
    },
  };
}
