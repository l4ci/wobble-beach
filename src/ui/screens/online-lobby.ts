import { ruleLabel } from '../components/rule-icons';
import type { ScreenRegistry, UiActions } from '../context';
import type { AccountUi } from '../contracts/account';
import type { ScreenDef, ScreenRouter } from '../router';
import { CUSTOM_CHOICES as CC, CUSTOM_DEFAULT, type RuleInputs } from '../../config/rules';
import { DEUCE_MARGIN } from '../../config/constants';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../../config/net';
import { $, replay } from '../dom';
import { renderChipLabel, chips, type ChipOption } from '../components/chips';
import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { insertScreen, type ScreenHandle } from './types';

const HTML = `<div id="m-online" hidden>
    <button class="back btn" id="ol-back" data-i18n="menu.back"></button>
    <div class="screentitle head" data-i18n="online.title"></div>
    <div class="olwrap fly d1">
      <div class="olcol">
      <div class="olcard" id="ol-quick-card">
        <div class="label" data-i18n="online.quick.title"></div>
        <div class="olhint" data-i18n="online.quick.hint"></div>
        <button class="go" id="ol-quick" data-i18n="online.quick.go"></button>
      </div>
      <div class="olcard" id="ol-ranked-card">
        <div class="label" data-i18n="online.ranked.title"></div>
        <div class="olhint" data-i18n="online.ranked.hint"></div>
        <button class="go" id="ol-ranked" data-i18n="online.ranked.go"></button>
        <button class="btn" id="ol-leaderboard" type="button" data-i18n="online.ranked.leaderboard" hidden></button>
      </div>
      </div>
      <div class="olcol">
      <div class="olcard" id="ol-create-card">
        <div class="label" data-i18n="online.create.title"></div>
        <div class="row"><span class="rl" data-i18n="menu.setup.rules"></span><span class="chips" id="ol-rules"><button class="chip" type="button"></button><button class="chip" type="button"></button></span></div>
        <div class="row"><span class="rl" data-i18n="menu.setup.speed"></span><span class="chips" id="ol-speed"></span></div>
        <div class="row"><span class="rl" data-i18n="menu.setup.sets"></span><span class="chips" id="ol-sets"></span></div>
        <div id="ol-custom"></div>
        <button class="go" id="ol-create" data-i18n="online.create.go"></button>
      </div>
      <div class="olcard" id="ol-join-card">
        <div class="label" data-i18n="online.join.title"></div>
        <input id="ol-code" maxlength="${ROOM_CODE_LENGTH}" autocomplete="off" autocapitalize="characters" spellcheck="false" data-i18n-placeholder="online.join.codePlaceholder" data-i18n-aria-label="online.join.codeAria">
        <button class="go" id="ol-join" data-i18n="online.join.go" disabled></button>
      </div>
      </div>
    </div>
  </div>`;

export const ONLINE_LOBBY_DEF: ScreenDef = { id: 'm-online', group: 'menu', primary: 'ol-quick' };

/** Turns what was typed into a room code: upper case, only characters the server hands out, at most `ROOM_CODE_LENGTH`. */
export function normalizeCode(raw: string): string {
  return [...raw.toUpperCase()].filter(ch => ROOM_CODE_ALPHABET.includes(ch)).slice(0, ROOM_CODE_LENGTH).join('');
}
export const isCompleteCode = (code: string): boolean => code.length === ROOM_CODE_LENGTH && normalizeCode(code) === code;

const labeled = <T extends number | boolean>(values: readonly T[], labels: readonly (string | Pick<ChipOption<unknown>, 'label' | 'icon'>)[]) => values.map((value, i) => {
    const label = labels[i];
    return { value, ...(typeof label === 'string' ? { label } : label) };
  });

/** One Custom-rule row: its chips for the `current` value, writing the pick through `set` (typed per field, so no cast on the rules object). */
const pick = <T extends number | boolean>(options: readonly ChipOption<T>[], current: T, set: (v: T) => void) => (cs: HTMLElement): void => chips(cs, options, current, set);

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface OnlineLobbyPorts {
  router: Pick<ScreenRouter, 'show'>;
  actions: Pick<UiActions, 'online' | 'openLeaderboard'>;
  screens: Pick<ScreenRegistry, 'onlineStatus'>;
  /** `view.enabled`: the account API is configured; the leaderboard link shows only then. */
  account?: Pick<AccountUi, 'view'>;
}

/** Lobby ("Online"): the host's rules block and the code field. The rule draft is local to the screen (D28). */
export function mountOnlineLobby(root: HTMLElement, ctx: OnlineLobbyPorts): ScreenHandle {
  const el = insertScreen(root, ONLINE_LOBBY_DEF.id, HTML);
  applyI18n(el);
  const rules: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } };
  const code = $<HTMLInputElement>('ol-code'), join = $<HTMLButtonElement>('ol-join');
  const custom = rules.custom;

  // Keep these controls mounted: rebuilding chips would remove keyboard focus.
  const modeButtons = [...$('ol-rules').querySelectorAll('button')];
  modeButtons.forEach((button, i) => button.addEventListener('click', () => {
    custom.on = i === 1;
    render();
  }));

  function render(): void {
    $('ol-leaderboard').hidden = !ctx.account?.view.enabled;
    modeButtons.forEach((button, i) => {
      const selected = custom.on === (i === 1);
      renderChipLabel(button, ruleLabel(i === 1 ? 'menu.setup.custom' : 'menu.setup.standard'));
      button.classList.toggle('on', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    chips($('ol-speed'), [{ value: false, label: t('menu.setup.speedNormal') }, { value: true, ...ruleLabel('menu.setup.speedTurbo') }], rules.turbo, v => { rules.turbo = v; });
    chips($('ol-sets'), [{ value: 1, label: t('menu.setup.oneSet') }, { value: 3, label: t('menu.setup.bo3') }, { value: 5, label: t('menu.setup.bo5') }], rules.setsMode, v => { rules.setsMode = v; });
    $('ol-speed').parentElement!.hidden = $('ol-sets').parentElement!.hidden = custom.on;
    const box = $('ol-custom');
    box.hidden = !custom.on;
    if (!custom.on) { box.replaceChildren(); return; }
    const rows: [string, (cs: HTMLElement) => void][] = [
      [t('menu.setup.speed'), pick(labeled(CC.speed, [ruleLabel('menu.setup.speed.0'), ruleLabel('menu.setup.speed.1'), ruleLabel('menu.setup.speed.2'), ruleLabel('menu.setup.speed.3')]), custom.speed, v => { custom.speed = v; })],
      [t('menu.setup.sets'), pick(labeled(CC.sets, [t('menu.setup.oneSet'), t('menu.setup.bo3'), t('menu.setup.bo5')]), custom.sets, v => { custom.sets = v; })],
      [t('menu.setup.points'), pick(CC.points.map(n => ({ value: n, label: t('menu.setup.to', { n }) })), custom.points, v => { custom.points = v; })],
      [t('menu.setup.lead'), pick(labeled(CC.deuce, [t('menu.setup.lead.margin', { n: DEUCE_MARGIN }), t('menu.setup.lead.any')]), custom.deuce, v => { custom.deuce = v; })],
      [t('menu.setup.gravity'), pick(labeled(CC.gravity, [ruleLabel('menu.setup.gravity.normal'), ruleLabel('menu.setup.gravity.moon'), ruleLabel('menu.setup.gravity.jupiter')]), custom.gravity, v => { custom.gravity = v; })],
      [t('menu.setup.ballSize'), pick(labeled(CC.ball, [ruleLabel('menu.setup.ball.normal'), ruleLabel('menu.setup.ball.huge'), ruleLabel('menu.setup.ball.mini')]), custom.ball, v => { custom.ball = v; })],
      [t('menu.setup.touches'), pick(labeled(CC.touches, ['1', '2', '3', '∞']), custom.touches, v => { custom.touches = v; })],
    ];
    box.replaceChildren();
    for (const [label, mountChips] of rows) {
      const row = document.createElement('div'); row.className = 'row';
      const rl = document.createElement('span'); rl.className = 'rl'; rl.textContent = label;
      const cs = document.createElement('span'); cs.className = 'chips';
      row.append(rl, cs); box.append(row);
      mountChips(cs);
    }
  }

  const sync = (): void => { code.value = normalizeCode(code.value); join.disabled = !isCompleteCode(code.value); };
  code.addEventListener('input', sync);
  code.addEventListener('keydown', e => { if (e.key === 'Enter' && !join.disabled) join.click(); });
  const showStatus = (): void => { ctx.router.show('m-online-status'); ctx.screens.onlineStatus.render(); replay($('m-online-status')); };
  $('ol-quick').addEventListener('click', () => {
    ctx.actions.online.quick();
    showStatus();
  });
  $('ol-ranked').addEventListener('click', () => {
    ctx.actions.online.ranked();
    showStatus();
  });
  $('ol-leaderboard').addEventListener('click', () => ctx.actions.openLeaderboard('lobby'));
  $('ol-create').addEventListener('click', () => {
    ctx.actions.online.host({ ...rules, custom: { ...custom } });
    showStatus();
  });
  join.addEventListener('click', () => {
    if (!isCompleteCode(code.value)) return;
    ctx.actions.online.join(code.value);
    showStatus();
  });
  $('ol-back').addEventListener('click', () => { ctx.router.show('m-sub'); replay($('m-sub'), true); });
  render();
  return { el, def: ONLINE_LOBBY_DEF, render: () => { render(); sync(); } };
}
