import { screenDef } from './defs';
import type { ScreenRegistry, UiActions } from '../context';
import type { SpectatorsUi } from '../components/spectator-choice';
import type { HomeReturn, ScreenDef, ScreenRouter } from '../router';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../config/rules';
import { mountRuleControls, ruleControlsHtml } from '../components/rule-controls';
import { resetButtonHtml } from '../components/custom-rule-controls';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../../config/net';
import { $ } from '../dom';
import { keepControlFocus } from '../components/chips';
import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { closeButton } from '../components/close-button';
import { sectionHeading } from '../components/setting-card';

const HTML = `<div id="m-online" class="cv menu-style" hidden>
    ${closeButton('ol-back', 'menu.back')}
    <div class="olcols">
      <div class="olcard" id="ol-create-card">
        ${sectionHeading('online.create.title')}
        ${ruleControlsHtml('ol-', 'olcu-')}
        <div class="ol-go" id="ol-go">${resetButtonHtml('olcu-')}<button class="btn primary" id="ol-create" data-i18n="online.create.go"></button></div>
        <button class="btn ol-team" id="ol-team" data-i18n="online.create.team"></button>
      </div>
      <div class="olcard" id="ol-join-card">
        ${sectionHeading('online.join.title')}
        <div class="ol-code-row"><input id="ol-code" maxlength="${ROOM_CODE_LENGTH}" autocomplete="off" autocapitalize="characters" spellcheck="false" data-i18n-placeholder="online.join.codePlaceholder" data-i18n-aria-label="online.join.codeAria">
        <button class="btn" id="ol-join" data-i18n="online.join.go" disabled></button></div>
      </div>
    </div>
  </div>`;

export const ONLINE_LOBBY_DEF: ScreenDef = screenDef('m-online');

/** Turns what was typed into a room code: upper case, only characters the server hands out, at most `ROOM_CODE_LENGTH`. */
export function normalizeCode(raw: string): string {
  return [...raw.toUpperCase()].filter(ch => ROOM_CODE_ALPHABET.includes(ch)).slice(0, ROOM_CODE_LENGTH).join('');
}
export const isCompleteCode = (code: string): boolean => code.length === ROOM_CODE_LENGTH && normalizeCode(code) === code;

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface OnlineLobbyPorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  actions: Pick<UiActions, 'online'>;
  screens: Pick<ScreenRegistry, 'onlineStatus'>;
  spectators?: Pick<SpectatorsUi, 'mountRow'>;
}

/** Lobby card in #cardwrap ("Online"): the host's rules block and the code field. The rule draft is local to the screen (D28). */
export function mountOnlineLobby(root: HTMLElement, ctx: OnlineLobbyPorts): ScreenHandle {
  const el = insertCard(root, ONLINE_LOBBY_DEF.id, HTML);
  applyI18n(el);
  const rules: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } };
  const code = $<HTMLInputElement>('ol-code'), join = $<HTMLButtonElement>('ol-join');
  const custom = rules.custom;

  const drawRules = mountRuleControls('ol-', 'olcu-', rules, render);
  const drawSpectators = ctx.spectators?.mountRow($('ol-go'), render);

  /** Picks rebuild the controls; keep keyboard/pad focus on the same control. */
  function render(): void { keepControlFocus(el, draw); }
  function draw(): void {
    if (!el.hidden) setCardTitle(t('online.title'));
    drawRules();
    drawSpectators?.(custom.on);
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
  // Two against two is played with a friend (#3248): the room opens at once, its level and places are chosen there.
  $('ol-team').addEventListener('click', () => {
    ctx.actions.online.hostTeam();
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
