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
import { tabRow } from '../components/tab-row';
import { beachPart, beachPicture } from '../components/beach-picture';
import { defaultSkinRef } from '../../config/skin';
import { COLORS, DEFAULT_COLOR } from '../../data/colors';
import { visibleFeatures } from '../../profile/features';
import type { ResultFigure } from '../../render/skins/item-image';
import type { SessionView } from '../context';

const HTML = `<div id="m-online" class="cv menu-style" hidden>
    ${closeButton('ol-back', 'menu.back')}
    <div id="ol-tabs"></div>
    <div role="tabpanel" class="ol-panel" id="ol-create-card" aria-labelledby="ol-tab-create">
      <div class="ol-pic" id="ol-pic-create" aria-hidden="true"></div>
      ${ruleControlsHtml('ol-', 'olcu-')}
      <span id="ol-rows-end" hidden></span>
      <button class="btn ol-team" id="ol-team" data-i18n="online.create.team"></button>
    </div>
    <div role="tabpanel" class="ol-panel" id="ol-join-card" aria-labelledby="ol-tab-join" hidden>
      <div class="ol-pic" id="ol-pic-join" aria-hidden="true"></div>
      <p class="ol-lead" id="ol-lead" data-i18n="online.join.lead"></p>
      <div class="ol-code-row"><input id="ol-code" maxlength="${ROOM_CODE_LENGTH}" autocomplete="off" autocapitalize="characters" spellcheck="false" data-i18n-placeholder="online.join.codePlaceholder" data-i18n-aria-label="online.join.codeAria" aria-describedby="ol-lead">
      <button class="btn primary" id="ol-join" data-i18n="online.join.go" disabled></button></div>
    </div>
    <div class="actions ol-go" id="ol-go">${resetButtonHtml('olcu-')}<button class="btn primary" id="ol-create" data-i18n="online.create.go"></button></div>
  </div>`;

export const ONLINE_LOBBY_DEF: ScreenDef = screenDef('m-online');
const WAYS = ['create', 'join'] as const;
type Way = (typeof WAYS)[number];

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
  session: Pick<SessionView, 'profile' | 'purist'>;
}

/** Lobby card in #cardwrap ("Online"): the host's rules block, or the code field. The rule draft is local to the screen (D28). */
export function mountOnlineLobby(root: HTMLElement, ctx: OnlineLobbyPorts): ScreenHandle & { showJoin(): void } {
  const el = insertCard(root, ONLINE_LOBBY_DEF.id, HTML);
  applyI18n(el);
  const rules: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } };
  const code = $<HTMLInputElement>('ol-code'), join = $<HTMLButtonElement>('ol-join');
  const custom = rules.custom;

  const drawRules = mountRuleControls('ol-', 'olcu-', rules, render);
  const drawSpectators = ctx.spectators?.mountRow($('ol-rows-end'), render);
  // Two ways, one at a time (#3257). The tab is a choice of this visit and is stored nowhere.
  let tab: Way = 'create';
  const pictures = { create: beachPart($('ol-pic-create')), join: beachPart($('ol-pic-join')) };
  function drawWay(): void {
    tabRow($('ol-tabs'), WAYS.map(id => ({ id, label: t(`online.${id}.title`), elId: `ol-tab-${id}`, controls: `ol-${id}-card` })), tab, id => { tab = id as Way; render(); });
    $('ol-tabs').setAttribute('data-pad-tabs', '');
    for (const id of WAYS) $(`ol-${id}-card`).hidden = id !== tab;
    $('ol-go').hidden = tab !== 'create';
    if (el.hidden) return;
    const skins = visibleFeatures(ctx.session).skins, me = ctx.session.profile;
    const look: ResultFigure = { skin: (skins && me?.skin) || defaultSkinRef(), fill: COLORS[me?.color ?? DEFAULT_COLOR][0], face: 'neutral', side: 0, colorEffects: skins };
    pictures[tab](beachPicture({ frame: 'scene', sky: 'online', motif: tab === 'create' ? 'cup' : 'mailbox', figures: 1, className: 'ol-scene' }), [look]);
  }

  /** Picks rebuild the controls; keep keyboard/pad focus on the same control. */
  function render(): void { keepControlFocus(el, draw); }
  function draw(): void {
    if (!el.hidden) setCardTitle(t('online.title'));
    drawRules();
    drawSpectators?.(custom.on);
    drawWay();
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
  return { el, def: ONLINE_LOBBY_DEF, render: () => { render(); sync(); }, showJoin: () => { tab = 'join'; render(); } };
}
