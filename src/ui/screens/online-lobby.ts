import { modifierKeys } from '../text-keys';
import { ruleLabel } from '../components/rule-icons';
import type { ScreenRegistry, UiActions } from '../context';
import type { HomeReturn, ScreenDef, ScreenRouter } from '../router';
import { CUSTOM_CHOICES as CC, CUSTOM_DEFAULT, type RuleInputs } from '../../config/rules';
import { switchOptions, timeOptions } from '../components/custom-rule-controls';
import { DEUCE_MARGIN } from '../../config/constants';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../../config/net';
import { $ } from '../dom';
import { renderChipLabel, chips, type ChipOption } from '../components/chips';
import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { insertCard, type ScreenHandle } from './types';
import { closeButton } from '../components/close-button';
import { dropdown } from '../components/dropdown';

const HTML = `<div id="m-online" class="cv" hidden>
    ${closeButton('ol-back', 'menu.back')}
    <div class="olcols">
      <div class="olcard" id="ol-create-card">
        <div class="label" data-i18n="online.create.title"></div>
        <div class="row"><span class="rl" data-i18n="menu.setup.rules"></span><span class="chips" id="ol-rules"><button class="chip" type="button"></button><button class="chip" type="button"></button></span></div>
        <div class="row"><span class="rl" data-i18n="menu.setup.speed"></span><span class="chips" id="ol-speed"></span></div>
        <div class="row"><span class="rl" data-i18n="menu.setup.sets"></span><span id="ol-sets"></span></div>
        <div id="ol-custom"></div>
        <button class="btn primary" id="ol-create" data-i18n="online.create.go"></button>
      </div>
      <div class="olcard" id="ol-join-card">
        <div class="label" data-i18n="online.join.title"></div>
        <div class="ol-code-row"><input id="ol-code" maxlength="${ROOM_CODE_LENGTH}" autocomplete="off" autocapitalize="characters" spellcheck="false" data-i18n-placeholder="online.join.codePlaceholder" data-i18n-aria-label="online.join.codeAria">
        <button class="btn" id="ol-join" data-i18n="online.join.go" disabled></button></div>
      </div>
    </div>
  </div>`;

export const ONLINE_LOBBY_DEF: ScreenDef = { id: 'm-online', group: 'menu', primary: 'ol-create' };

/** Turns what was typed into a room code: upper case, only characters the server hands out, at most `ROOM_CODE_LENGTH`. */
export function normalizeCode(raw: string): string {
  return [...raw.toUpperCase()].filter(ch => ROOM_CODE_ALPHABET.includes(ch)).slice(0, ROOM_CODE_LENGTH).join('');
}
export const isCompleteCode = (code: string): boolean => code.length === ROOM_CODE_LENGTH && normalizeCode(code) === code;

const labeled = <T extends number | boolean>(values: readonly T[], labels: readonly (string | Pick<ChipOption<unknown>, 'label' | 'icon'>)[]) => values.map((value, i) => {
    const label = labels[i];
    return { value, ...(typeof label === 'string' ? { label } : label) };
  });

/** Three or more choices use the shared dropdown; binary rules keep their chips. */
const pick = <T extends number | boolean>(options: readonly ChipOption<T>[], current: T, set: (v: T) => void) => (cs: HTMLElement, label: string): void => {
  if (options.length >= 3) dropdown(cs, options, current, set, { ariaLabel: label, preservePosition: true });
  else chips(cs, options, current, set, false, true);
};

/** The row of a rule that does not apply (#1694): one locked chip that says so. */
const notUsed = (cs: HTMLElement): void => { chips(cs, [{ value: true, label: t('menu.setup.notUsed') }], true, () => {}, true); };

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface OnlineLobbyPorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  actions: Pick<UiActions, 'online'>;
  screens: Pick<ScreenRegistry, 'onlineStatus'>;
}

/** Lobby card in #cardwrap ("Online"): the host's rules block and the code field. The rule draft is local to the screen (D28). */
export function mountOnlineLobby(root: HTMLElement, ctx: OnlineLobbyPorts): ScreenHandle {
  const el = insertCard(root, ONLINE_LOBBY_DEF.id, HTML);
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
    const focusHost = document.activeElement?.getAttribute('role') === 'combobox' ? document.activeElement.closest('.dd')?.parentElement?.id : null;
    if (!el.hidden) $('m-title').textContent = t('online.title');
    modeButtons.forEach((button, i) => {
      const selected = custom.on === (i === 1);
      renderChipLabel(button, ruleLabel(i === 1 ? 'menu.setup.custom' : 'menu.setup.standard'));
      button.classList.toggle('on', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    chips($('ol-speed'), [{ value: false, label: t('menu.setup.speedNormal') }, { value: true, ...ruleLabel('menu.setup.speedTurbo') }], rules.turbo, v => { rules.turbo = v; });
    dropdown($('ol-sets'), [{ value: 1, label: t('menu.setup.oneSet') }, { value: 3, label: t('menu.setup.bo3') }, { value: 5, label: t('menu.setup.bo5') }], rules.setsMode, v => { rules.setsMode = v; }, { ariaLabel: t('menu.setup.sets') });
    $('ol-speed').parentElement!.hidden = $('ol-sets').parentElement!.hidden = custom.on;
    const box = $('ol-custom');
    box.hidden = !custom.on;
    box.replaceChildren();
    if (custom.on) {
      const rows: [string, (cs: HTMLElement, label: string) => void][] = [
        [t('menu.setup.speed'), pick(labeled(CC.speed, [ruleLabel('menu.setup.speed.0'), ruleLabel('menu.setup.speed.1'), ruleLabel('menu.setup.speed.2'), ruleLabel('menu.setup.speed.3')]), custom.speed, v => { custom.speed = v; })],
        [t('menu.setup.sets'), pick(labeled(CC.sets, [t('menu.setup.oneSet'), t('menu.setup.bo3'), t('menu.setup.bo5')]), custom.sets, v => { custom.sets = v; })],
        // Golden point (#1694): points and lead do not apply.
        [t('menu.setup.points'), custom.golden ? notUsed : pick(CC.points.map(n => ({ value: n, label: t('menu.setup.to', { n }) })), custom.points, v => { custom.points = v; })],
        [t('menu.setup.lead'), custom.golden ? notUsed : pick(labeled(CC.deuce, [t('menu.setup.lead.margin', { n: DEUCE_MARGIN }), t('menu.setup.lead.any')]), custom.deuce, v => { custom.deuce = v; })],
        [t('menu.setup.gravity'), pick(labeled(CC.gravity, [ruleLabel('menu.setup.gravity.normal'), ruleLabel('menu.setup.gravity.moon'), ruleLabel('menu.setup.gravity.jupiter')]), custom.gravity, v => { custom.gravity = v; })],
        [t('menu.setup.ballSize'), pick(labeled(CC.ball, [ruleLabel('menu.setup.ball.normal'), ruleLabel('menu.setup.ball.huge'), ruleLabel('menu.setup.ball.mini')]), custom.ball, v => { custom.ball = v; })],
        [t('menu.setup.touches'), pick(labeled(CC.touches, ['1', '2', '3', '∞']), custom.touches, v => { custom.touches = v; })],
        [t('menu.setup.net'), pick(labeled(CC.net, modifierKeys('net').map(key => t(key))), custom.net, v => { custom.net = v; })],
        [t('menu.setup.bounce'), pick(labeled(CC.bounce, modifierKeys('bounce').map(key => t(key))), custom.bounce, v => { custom.bounce = v; })],
        [t('menu.setup.wobble'), pick(labeled(CC.blob, modifierKeys('wobble').map(key => t(key))), custom.blob, v => { custom.blob = v; })],
        [t('menu.setup.golden'), pick(switchOptions(), custom.golden, v => { custom.golden = v; })],
        [t('menu.setup.time'), pick(timeOptions(), custom.time, v => { custom.time = v; })],
        [t('menu.setup.catchup'), pick(switchOptions(), custom.catchup, v => { custom.catchup = v; })],
        [t('menu.setup.speedup'), pick(switchOptions(), custom.speedup, v => { custom.speedup = v; })],
        [t('menu.setup.jump'), pick(labeled(CC.jump, modifierKeys('jump').map(key => t(key))), custom.jump, v => { custom.jump = v; })],
      ];
      for (const [i, [label, mountChoice]] of rows.entries()) {
        const row = document.createElement('div'); row.className = 'row';
        const rl = document.createElement('span'); rl.className = 'rl'; rl.textContent = label;
        const cs = document.createElement('span'); cs.id = 'ol-custom-' + i; cs.className = 'ol-choice';
        row.append(rl, cs); box.append(row);
        mountChoice(cs, label);
      }
    }
    if (focusHost) $(focusHost).querySelector<HTMLElement>('[role=combobox]')?.focus({ preventScroll: true });
  }

  const sync = (): void => { code.value = normalizeCode(code.value); join.disabled = !isCompleteCode(code.value); };
  code.addEventListener('input', sync);
  code.addEventListener('keydown', e => {
    if (e.isComposing) return;   // This Enter commits an IME composition (#1784 F8).
    if (e.key === 'Enter' && !join.disabled) join.click();
  });
  const showStatus = (): void => ctx.screens.onlineStatus.open('lobby');
  $('ol-create').addEventListener('click', () => {
    ctx.actions.online.host({ ...rules, custom: { ...custom } });
    showStatus();
  });
  join.addEventListener('click', () => {
    if (!isCompleteCode(code.value)) return;
    ctx.actions.online.join(code.value);
    showStatus();
  });
  $('ol-back').addEventListener('click', () => ctx.home.to('m-sub'));
  render();
  return { el, def: ONLINE_LOBBY_DEF, render: () => { render(); sync(); } };
}
