import type { TouchEditorHandle } from './touch-editor';
import { SETTINGS_DEF } from './defs';
import { zoomPercent, type ZoomBarHandle } from './zoom-bar';
import type { FullscreenUi } from '../contracts/fullscreen';
import type { PerfEntryUi } from '../contracts/perf';
import { effectiveInputs, type InputDevice } from '../../profile/input-selection';
import type { Device } from '../../config/types';
import { inputSelectionChips } from '../components/input-selection';
import { deviceOptions } from '../components/device-options';
import { canAssignInput } from '../../profile/player-slots';
import { padClaimRow } from '../components/pad-claim';
import { toast } from '../components/toast';
import { mountTiltSensitivity } from '../components/tilt-sensitivity';
import { mountRangeNumber } from '../components/range-number';
import type { AdminUi } from '../contracts/admin';
import type { DevicePorts, ProfileActions, SessionQuery, SessionView, UiActions, UiContext } from '../context';
import type { SettingsReturnTarget } from '../settings-return';
import type { ScreenRouter } from '../router';
import { gameSounds } from '../../audio/game-sounds';
import type { FxFlags, PointSoundStyle, TouchJump } from '../../config/types';
import { audio, setAmbienceVolume, setMusicVolume, setMuted, setUiVolume, setVolume } from '../../audio/context';
import { crowdSample } from '../../audio/crowd';
import { uiSound } from '../../audio/ui-sounds';
import { MAX_VOLUME } from '../../config/constants';
import { $ } from '../dom';
import { mountHelpTip } from '../components/help-tip';
import { keepControlFocus } from '../components/chips';
import { choiceStrip } from '../components/choice-strip';
import { cardRow, tabHead, settingCard } from '../components/setting-card';
import { dropdown, type DropdownOption } from '../components/dropdown';
import { renderReactionHint } from '../components/reaction-hint';
import { visibleFeatures } from '../../profile/features';
import { toggleSwitch } from '../components/toggle-switch';
import { closeButton, closeLabel } from '../components/close-button';
import { tabRow } from '../components/tab-row';
import type { SettingsBindingsHandle } from './settings-bindings';
import type { SettingsAlertsHandle } from './settings-alerts';
import type { AlertsUi } from '../contracts/alerts';
import { insertCard, setCardTitle, type LazyPart, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { LANGS, getLang, isLang, langLabel, t, type TextKey } from '../../i18n';
import { fxFlagKey } from '../text-keys';
import { legalLinksHost, renderLegalLinks } from '../legal/links';

const inputsOnly = (ds: readonly Device[]): InputDevice[] => ds.filter((d): d is InputDevice => d !== 'auto');

/** `alerts` (#3210) is there only with an account server: without one no message can be sent. */
const TABS = ['general', 'input', 'display', 'sound', 'alerts'] as const;
export type SettingsTab = typeof TABS[number];
const TAB_LABEL: Record<SettingsTab, TextKey> = {
  general: 'screens.settings.general', input: 'screens.settings.device', display: 'screens.settings.display', sound: 'screens.settings.sound', alerts: 'screens.settings.alerts',
};
/** The signs above the five short names. */
const TAB_ICON: Record<SettingsTab, string> = {
  general: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2.4"/><circle cx="10" cy="17" r="2.4"/>',
  input: '<path d="M7 7h10a5 5 0 0 1 4.6 7l-1 2.4a2.4 2.4 0 0 1-4 .6L15 15H9l-1.6 2a2.4 2.4 0 0 1-4-.6L2.4 14A5 5 0 0 1 7 7zM8 9.5v4M6 11.5h4M16 11h.5"/>',
  display: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M9 21h6M12 17v4"/>',
  sound: '<path d="M4 9h4l5-4v14l-5-4H4zM17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11"/>',
  alerts: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
};
const tabIcon = (id: SettingsTab): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${TAB_ICON[id]}</svg>`;

const switchHost = (id: string): string => `<span class="swhost" id="${id}"></span>`;
const dropdownHost = (id: string): string => `<span class="ddhost" id="${id}"></span>`;
const note = (attrs: string): string => `<p class="row-note" ${attrs}></p>`;
const reactionRow = (suffix: string): string =>
  cardRow({ id: `r-react-hint${suffix}`, hidden: true, text: 'screens.settings.reactions', note: `<div class="row-note" id="c-react-hint${suffix}"></div>` });

const GENERAL = settingCard(
  cardRow({ text: 'screens.settings.language', nameId: 'l-lang', control: dropdownHost('c-lang') }),
  cardRow({ text: 'screens.settings.purist', nameId: 'l-purist', helpId: 'h-purist', control: switchHost('c-purist') }),
) + `<div class="settings-gap">${settingCard(
  cardRow({ id: 'r-feedback', text: 'feedback.entry', nameId: 'l-feedback', control: '<button id="settings-feedback" type="button" class="btn" aria-labelledby="l-feedback settings-feedback" data-i18n="feedback.write"></button>' }),
  cardRow({ id: 'r-credits', text: 'menu.main.credits', nameId: 'l-credits', control: '<button id="settings-credits" type="button" class="btn" aria-labelledby="l-credits settings-credits" data-i18n="screens.settings.view"></button>' }),
  cardRow({ text: 'screens.settings.version', control: '<span class="row-value" id="settings-version"></span>' }),
  cardRow({ id: 'r-admin', hidden: true, text: 'admin.title', nameId: 'l-admin', control: '<button id="settings-admin" type="button" class="btn" aria-labelledby="l-admin settings-admin" data-i18n="screens.settings.view"></button>' }),
)}</div>` + legalLinksHost('settings-legal');

const INPUT = settingCard(
  cardRow({ id: 'r-settings-device', text: 'screens.settings.device', nameId: 'l-devs', layout: 'below', control: '<span class="chips" id="c-devs" role="group" aria-labelledby="l-devs"></span>' }),
  `<div id="settings-player-inputs" hidden>${(['1', '2'] as const).map(n => cardRow({ nameId: `l-settings-dev${n}`, control: dropdownHost(`c-settings-dev${n}`) }) + reactionRow(n)).join('')}<p id="settings-player-pad-hint" class="row card-row row-note" data-i18n="screens.device.gamepad.hint" hidden></p></div>`,
  reactionRow(''),
  cardRow({ id: 'r-tj', text: 'screens.settings.touchJump', nameId: 'l-tj', layout: 'wraps', control: '<span id="c-tj"></span>' }),
  '<div id="settings-tilt"></div>',
  `<div id="settings-tilt-calibration" hidden>${cardRow({ text: 'screens.device.tilt', layout: 'wraps',
    note: note('id="settings-tilt-help" data-i18n="screens.settings.tiltCalibrationHelp"') + note('id="settings-tilt-permission" hidden data-i18n="screens.settings.tiltPermission"') + note('id="settings-tilt-status" role="status"'),
    control: '<button id="settings-tilt-calibrate" type="button" class="btn" aria-describedby="settings-tilt-help" data-i18n="screens.settings.tiltRecalibrate"></button>' })}</div>`,
  cardRow({ id: 'r-vib', text: 'screens.settings.haptics', nameId: 'l-vib', control: switchHost('c-vib') }),
  cardRow({ id: 'r-tf', text: 'screens.settings.touchFixed', nameId: 'l-tf', control: switchHost('c-tf') }),
  cardRow({ id: 'r-ta', text: 'screens.settings.touchAutoHide', nameId: 'l-ta', control: switchHost('c-ta') }),
  cardRow({ id: 'r-tc', hidden: true, text: 'screens.touchEditor.title', nameId: 'l-tc', layout: 'wraps',
    note: note('id="settings-arrange-note"'),
    control: '<button id="settings-arrange" type="button" class="btn" aria-labelledby="l-tc settings-arrange" aria-describedby="settings-arrange-note" aria-haspopup="dialog" data-i18n="screens.touchEditor.open"></button>' }),
  '<div class="row card-row" id="r-pad-claim" hidden></div>',
  cardRow({ id: 'r-bindings', text: 'screens.settings.bindings.title', control: '<button id="settings-bindings-toggle" type="button" class="btn" aria-expanded="false" aria-controls="settings-bindings" data-i18n="screens.settings.bindings.toggle"></button>' }),
) + '<div class="bind-panel" id="settings-bindings-warn" hidden></div><div id="settings-bindings" hidden></div>';

/** The graphics effects that the one question about the graphics turns on or off together (#3260). */
const GRAPHICS = ['clouds', 'sun', 'sea', 'shadows', 'particles'] as const satisfies readonly (keyof FxFlags)[];
type Graphics = 'full' | 'reduced' | 'custom';
/** What the stored effects say: all on, all off, or a mix of the player's own. */
const graphicsOf = (fx: FxFlags): Graphics => GRAPHICS.every(k => fx[k]) ? 'full' : GRAPHICS.some(k => fx[k]) ? 'custom' : 'reduced';

const DISPLAY = settingCard(
  cardRow({ text: 'screens.settings.graphics', nameId: 'l-graphics', layout: 'below', note: note('id="settings-graphics-note"'), control: '<span id="c-graphics"></span>' }),
  `<div id="settings-fx" hidden>${GRAPHICS.map(k => cardRow({ text: fxFlagKey(k), nameId: `l-fx-${k}`, control: switchHost(`c-fx-${k}`) })).join('')}</div>`,
) + `<div class="settings-gap">${settingCard(
  cardRow({ id: 'r-fullscreen', hidden: true, text: 'screens.settings.fullscreen', nameId: 'l-fullscreen', note: note('id="fullscreen-status" role="status" hidden'), control: switchHost('c-fullscreen') }),
  '<p id="fullscreen-home-hint" class="row card-row row-note" data-i18n="screens.fullscreen.homeHint" hidden></p>',
  cardRow({ text: 'screens.settings.fx.screenShake', nameId: 'l-shake', control: switchHost('c-shake') }),
  cardRow({ text: 'screens.settings.fx.gimmicks', nameId: 'l-gimmicks', control: switchHost('c-gimmicks') }),
  cardRow({ text: 'screens.settings.fx.fps', nameId: 'l-fps', control: switchHost('c-fps') }),
  cardRow({ id: 'settings-perf', hidden: true, text: 'perf.last.title', layout: 'wraps' }),
  cardRow({ id: 'r-zoom', text: 'screens.settings.zoom', nameId: 'l-zoom', layout: 'wraps',
    note: `<output class="row-note" id="settings-zoom-value" for="settings-zoom"></output>${note('id="settings-zoom-note" data-i18n="screens.settings.zoomNone" hidden')}`,
    control: '<button id="settings-zoom" type="button" class="btn" data-i18n="screens.settings.zoomSet" aria-haspopup="dialog" aria-describedby="settings-zoom-note"></button>' }),
)}</div>`;

const SOUND = settingCard(
  cardRow({ text: 'screens.settings.sound', nameId: 'l-sound', control: switchHost('c-sound') }),
  '<div class="volume-row" id="settings-volume-row"></div>',
  '<div id="settings-ambience-volume-row"></div>',
  '<div id="settings-music-volume-row"></div>',
  '<div id="settings-ui-volume-row"></div>',
  cardRow({ text: 'screens.settings.pointSound', nameId: 'l-point-sound', layout: 'wraps', control: '<span id="c-point-sound"></span>' }),
);

const PANEL: Record<SettingsTab, string> = { general: GENERAL, input: INPUT, display: DISPLAY, sound: SOUND, alerts: '<div id="settings-alerts"></div>' };

const html = (tabs: readonly SettingsTab[]): string => `<div id="m-settings" class="cv menu-style" hidden>
      ${tabHead('settings-tabs')}
      ${tabs.map(id => `<div class="sect" id="s-${id}" role="tabpanel" aria-labelledby="settings-tab-${id}"${id === 'general' ? '' : ' hidden'}>${PANEL[id]}</div>`).join('\n      ')}
      ${closeButton('m-settings-back', 'screens.common.close')}
    </div>`;

export { SETTINGS_DEF } from './defs';

export interface SettingsHandle extends ScreenHandle {
  show(from: SettingsReturnTarget): void;
  target(): SettingsReturnTarget | null;
  retarget(from: SettingsReturnTarget): void;
  clear(): void;
  /** Shows the named tab of the open card. */
  openTab(tab: SettingsTab): void;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface SettingsPorts extends DevicePorts, Pick<UiContext, 'bindingPad' | 'padClaim' | 'viewZoom'> {
  router: Pick<ScreenRouter, 'show'>;
  actions: Pick<UiActions, 'recalibrateTilt' | 'requestTilt' | 'openCredits' | 'openFeedback' | 'returnFromSettings' | 'saveBindings' | 'saveSettings' | 'secret' | 'setLanguage' | 'setPurist'>;
  profileActions: Pick<ProfileActions, 'setInputs'>;
  query: Pick<SessionQuery, 'features' | 'inputSelection' | 'matchOverview' | 'profileAt' | 'tiltDenied' | 'tiltReady' | 'twoHumans'>;
  session: SessionView;
  /** The admin entry lives here since the Lobby home (#1126); absent or not allowed hides it. */
  /** `alerts`: messages to a closed game (#3210); without an account server there is no Alerts tab. */
  cloud?: { admin: AdminUi; alerts?: AlertsUi } | null;
  fullscreen?: FullscreenUi;
  perf?: PerfEntryUi;
  /** Optional safe language-selection port for catalogues that preview future choices. */
  languageChoices?: { options: readonly DropdownOption<string>[]; value(): string; select(code: string): Promise<boolean> };
}

/** The Input tab's bindings panel, fetched when that tab first shows (#2089). */
export type SettingsBindingsModule = Pick<typeof import('./settings-bindings'), 'mountSettingsBindings'>;
/** The Alerts tab's panel, fetched when that tab first shows (#3210). */
export type SettingsAlertsModule = Pick<typeof import('./settings-alerts'), 'mountSettingsAlerts'>;

/**
 * `zoomBar` opens the zoom bar over the court (#1559); without it the zoom entry stays disabled.
 * `bindings` supplies the Input tab's key and pad bindings panel on that tab's first show; without it the panel stays empty.
 */
export function mountSettings(root: HTMLElement, ctx: SettingsPorts, zoomBar?: Pick<ZoomBarHandle, 'open'>, bindings?: LazyPart<SettingsBindingsModule>, alerts?: LazyPart<SettingsAlertsModule>, touchEditor?: Pick<TouchEditorHandle, 'open'>): SettingsHandle {
  const tabs: readonly SettingsTab[] = ctx.cloud?.alerts && alerts ? TABS : TABS.filter(id => id !== 'alerts');
  const el = insertCard(root, SETTINGS_DEF.id, html(tabs));
  const s = ctx.session, a = ctx.actions;
  let settingsFrom: SettingsReturnTarget | null = null;
  let focusOrigin: HTMLElement | null = null;
  let fullscreenFailed = false;
  let fullscreenPending = false;
  let tab: SettingsTab = 'general';
  let arrangeBlocked: Parameters<typeof t>[0] | null = null;
  /** The bindings panel (#2589): closed whenever Settings opens or is left; the button opens it in place. */
  let bindingsOpen = false;
  /** "Own choice" was picked for the graphics: the single effects stay open, also while they are all on or all off. */
  let ownGraphics = false;
  /**
   * The player's last mix of effects, so "Own choice" brings it back after "Full" or "Reduced". The stored settings hold only the
   * effects in force, so the mix lives as long as the app is open.
   */
  let ownMix: boolean[] | null = null;
  /**
   * Pad side claim (#2571) on the Input tab: the saved model name per side and the control that claims again. Hidden over
   * a match, where a pad keeps its side to the end. `claiming` turns false when the claim ends, also silently once the tab is gone.
   */
  let claiming = false, stopClaim: () => void = () => {};
  function endClaim(): void { claiming = false; stopClaim(); }
  function startClaim(): void {
    endClaim();
    editor?.cancel();   // one pad capture slot: a binding capture that waits ends here, with its cancel
    claiming = true;
    stopClaim = ctx.padClaim.claim(0, ([left, right]) => {
      claiming = false;
      if (left && right && left !== right) { s.padClaims = [left, right]; a.saveSettings(); }
      renderSettingsKeepingPlace();
    }, () => { claiming = false; renderSettingsKeepingPlace(); }, () => { if (claiming && (el.hidden || tab !== 'input')) claiming = false; return claiming; });
    renderSettingsKeepingPlace();
  }
  function renderPadClaim(): void {
    const pads = ctx.hasGamepadApi ? ctx.deviceEnv().gamepads : 0, saved = s.padClaims;
    const shown = ctx.hasGamepadApi && settingsFrom?.kind !== 'pause' && (pads > 0 || !!saved);
    $('r-pad-claim').hidden = !shown;
    if (!shown || pads < 2) endClaim();
    if (!shown) return;
    padClaimRow($('r-pad-claim'), { phase: claiming ? 'capture' : pads >= 2 ? 'idle' : 'disabled', sides: saved ?? [null, null] }, startClaim);
  }
  const sensitivity = mountTiltSensitivity($('settings-tilt'), ctx);
  const calibrate = $<HTMLButtonElement>('settings-tilt-calibrate');
  calibrate.addEventListener('click', () => {
    if (!ctx.hasTilt || !ctx.query.tiltReady) return;
    a.recalibrateTilt();
    $('settings-tilt-status').textContent = t('screens.settings.tiltCalibrated');
  });
  const volume = mountRangeNumber($('settings-volume-row'), { sliderId: 'settings-volume', labelId: 'l-volume', min: 0, max: MAX_VOLUME,
    onInput(value) { setVolume(value); a.saveSettings(); },
    onChange() { gameSounds.pointSound(s.pointSound); }, // releasing the slider previews the new level
  });
  // Same range and feel as the effects volume (#2880, #2315, #2299). The background volume previews a small cheer, the UI volume a tap; music previews itself (it plays in the menus).
  const ambienceVolume = mountRangeNumber($('settings-ambience-volume-row'), { sliderId: 'settings-ambience-volume', labelId: 'l-ambience-volume', min: 0, max: MAX_VOLUME,
    onInput(value) { setAmbienceVolume(value); a.saveSettings(); }, onChange() { crowdSample(); } });
  const musicVolume = mountRangeNumber($('settings-music-volume-row'), { sliderId: 'settings-music-volume', labelId: 'l-music-volume', min: 0, max: MAX_VOLUME,
    onInput(value) { setMusicVolume(value); a.saveSettings(); } });
  const uiVolume = mountRangeNumber($('settings-ui-volume-row'), { sliderId: 'settings-ui-volume', labelId: 'l-ui-volume', min: 0, max: MAX_VOLUME,
    onInput(value) { setUiVolume(value); a.saveSettings(); }, onChange() { uiSound('tap'); } });
  mountHelpTip($('h-purist'), { label: 'screens.settings.puristQuestion', text: 'screens.settings.puristHelp' });
  // Mounted on the Input tab's first draw, not here: it reads the pad state, and the app wires the input layer after the screens.
  let editor: SettingsBindingsHandle | null = null;
  const editBindings = (m: SettingsBindingsModule): SettingsBindingsHandle => editor ??= m.mountSettingsBindings($('settings-bindings'),
    { session: ctx.session, actions: ctx.actions, bindingPad: ctx.bindingPad, onCapture: () => { if (claiming) { endClaim(); renderPadClaim(); } } },
    () => !el.hidden && tab === 'input' && bindingsOpen, () => renderSettingsKeepingPlace());
  /** Opens or closes the bindings panel; closing ends a step in progress (capture, conflict, reset question). */
  function setBindingsOpen(open: boolean): void {
    bindingsOpen = open;
    if (!open) editor?.cancel();
    renderSettingsKeepingPlace();
  }
  /**
   * Draws the button and, once open, the bindings panel. The panel code comes on its first opening (the Input tab and the other panels never wait).
   * A failed save shows below the button while the panel is closed, so "Not saved" never hides behind it.
   */
  function renderBindings(): void {
    const toggle = $('settings-bindings-toggle'), warn = $('settings-bindings-warn');
    toggle.setAttribute('aria-expanded', String(bindingsOpen));
    $('settings-bindings').hidden = !bindingsOpen;
    const unsaved = !bindingsOpen && !!editor?.notSaved();
    warn.hidden = !unsaved;
    warn.replaceChildren();
    if (unsaved) for (const [cls, key] of [['bind-warn', 'screens.settings.bindings.notSaved'], ['bind-hint', 'screens.settings.bindings.notSaved.hint']] as const) {
      const p = document.createElement('p'); p.className = cls; p.textContent = t(key); warn.append(p);
    }
    if (tab !== 'input' || !bindings || !bindingsOpen) return;
    const ready = bindings.ready();
    if (ready) editBindings(ready).render();
    else bindings.use(m => { if (tab === 'input' && bindingsOpen) { editBindings(m); renderSettingsKeepingPlace(); } });
  }
  let alertsPanel: SettingsAlertsHandle | null = null;
  /** The device's state is read once each time the Alerts tab comes up; later changes redraw it. */
  let alertsRead = false;
  function renderAlerts(): void {
    if (tab !== 'alerts' || el.hidden || !ctx.cloud?.alerts || !alerts) { alertsRead = false; return; }
    if (!alertsRead) { alertsRead = true; ctx.cloud?.alerts.load(); }
    const draw = (m: SettingsAlertsModule): void => { (alertsPanel ??= m.mountSettingsAlerts($('settings-alerts'), ctx.cloud!.alerts!)).render(settingsFrom?.kind === 'screen'); };
    const ready = alerts.ready();
    if (ready) draw(ready);
    else alerts.use(m => { if (tab === 'alerts') { draw(m); renderSettingsKeepingPlace(); } });
  }
  ctx.cloud?.alerts?.subscribe(() => { if (!el.hidden && tab === 'alerts') renderSettingsKeepingPlace(); });
  // Leaving Settings, however it happens (Close, Escape, another screen), ends a capture.
  new MutationObserver(() => { if (el.hidden) editor?.cancel(); }).observe(el, { attributes: true, attributeFilter: ['hidden'] });

  /** #455 AC-3: stepping back to the pause list keeps "Back"; leaving the overlay says "Close". */
  function renderBackLabel(): void {
    const key = settingsFrom?.kind === 'pause' ? 'screens.common.back' : 'screens.common.close';
    const back = closeLabel($('m-settings-back'));
    back.setAttribute('data-i18n', key);
    back.textContent = t(key);
  }
  /** The nearest ancestor of the card (or the card) that scrolls. */
  function scroller(): HTMLElement {
    for (let n: HTMLElement | null = el; n; n = n.parentElement) if (n.scrollHeight > n.clientHeight && getComputedStyle(n).overflowY !== 'visible') return n;
    return el;
  }
  /** Redraws rebuild every control host: keep the scroll offset (also with nothing focused) and focus on the same control. */
  function renderSettingsKeepingPlace(): void {
    const box = scroller(), top = box.scrollTop;
    keepControlFocus(el, renderSettings);
    if (!el.hidden) box.scrollTop = top;
  }
  /** Shows the panel of the active tab and repaints the tab row; the controls keep their state across tab changes. */
  function renderTabs(): void {
    tabRow($('settings-tabs'), tabs.map(id => ({ id, label: t(TAB_LABEL[id]), icon: tabIcon(id), controls: 's-' + id, elId: 'settings-tab-' + id })), tab, id => { tab = id as SettingsTab; editor?.cancel(); renderTabs(); renderBindings(); renderAlerts(); });
    for (const id of tabs) $('s-' + id).hidden = id !== tab;
  }
  function renderSettings(): void {
    renderBackLabel();
    renderTabs();
    $('r-fullscreen').hidden = !ctx.fullscreen?.supported;
    $('fullscreen-home-hint').hidden = !ctx.fullscreen || ctx.fullscreen.supported || ctx.fullscreen.standalone;
    $('fullscreen-status').hidden = !fullscreenFailed || !ctx.fullscreen?.supported;
    $('fullscreen-status').textContent = fullscreenFailed ? t('screens.fullscreen.failed') : '';
    if (ctx.fullscreen?.supported) toggleSwitch($('c-fullscreen'), ctx.fullscreen.active, value => {
      fullscreenFailed = false;
      fullscreenPending = true;
      $('c-fullscreen').querySelector<HTMLButtonElement>('button')!.disabled = true;
      const settle = (ok: boolean): void => { fullscreenFailed = !ok; fullscreenPending = false; renderSettingsKeepingPlace(); };
      // The request runs directly in the click handler, while browser user activation is live.
      void ctx.fullscreen!.setActive(value).then(settle, () => settle(false));
    }, { labelledBy: 'l-fullscreen', disabled: fullscreenPending });
    if (!el.hidden) setCardTitle(t('screens.title.settings'));
    // English and native name, never translated (#1233); the selected entry is the effective language
    const languages = ctx.languageChoices ?? {
      options: LANGS.map(value => ({ value, label: langLabel(value) })), value: getLang,
      select: (code: string) => isLang(code) ? a.setLanguage(code) : Promise.resolve(false),
    };
    dropdown($('c-lang'), languages.options, languages.value(), code => { void languages.select(code).then(changed => { if (changed) a.secret('polyglot'); }); }, { labelledBy: 'l-lang' });   // the onboarding choice calls setLanguage too, but never counts
    // During a paused two-human match, edit the active slots rather than the global profile.
    const participants = settingsFrom?.kind === 'pause' && ctx.query.twoHumans();
    $('r-settings-device').hidden = participants;
    $('settings-player-inputs').hidden = !participants;
    const inputs = participants ? s.devs : effectiveInputs(ctx.query.inputSelection(), ctx, ctx.query.tiltDenied);
    const tiltSelected = inputs.includes('tilt');
    const reactions = visibleFeatures(s).reactions;
    renderReactionHint($('r-react-hint'), $('c-react-hint'), participants ? [] : inputsOnly(inputs), reactions, s.bindings);
    sensitivity.render(tiltSelected);
    renderBindings();
    renderAlerts();
    renderPadClaim();
    $('settings-tilt-calibration').hidden = !ctx.hasTilt || !tiltSelected;
    calibrate.disabled = !ctx.query.tiltReady;
    $('settings-tilt-permission').hidden = ctx.query.tiltReady;
    $('settings-tilt-status').textContent = '';
    $('settings-player-pad-hint').hidden = !participants || !deviceOptions(ctx, 0).some(o => o.tip);   // a list cannot explain its disabled gamepad on click
    if (participants) {
      const target = settingsFrom, mode = s.mode, match = s.tour.cur;
      const env = () => ({ ...ctx, gamepads: ctx.deviceEnv().gamepads, localCoop: true });   // participants: two people at this device
      for (const side of [0, 1] as const) {
        const profile = ctx.query.profileAt(side);
        renderReactionHint($('r-react-hint' + (side + 1)), $('c-react-hint' + (side + 1)), inputsOnly([s.devs[side]]), reactions, s.bindings);
        $('l-settings-dev' + (side + 1)).textContent = ctx.query.matchOverview.participants[side].name;
        const options = deviceOptions(ctx, side).map(o => ({ ...o, disabled: o.disabled || !canAssignInput(o.value, s.devs[1 - side], env()) }));
        dropdown($('c-settings-dev' + (side + 1)), options.map(({ value, label, icon, disabled }) => ({ value, label, icon, disabled })), s.devs[side], v => {
          // The list can stay open while the match, the player or the pads behind it change.
          const current = !el.hidden && settingsFrom === target && s.mode === mode && ctx.query.profileAt(side) === profile && (mode !== 'tournament' || s.tour.cur === match);
          if (!current || v === 'auto' || !canAssignInput(v, s.devs[1 - side], env())) return;
          s.devs[side] = v;
          if (mode === 'tournament' && match) (side === 0 ? match.a : match.b).device = v;
          a.saveSettings(); renderSettingsKeepingPlace();
        }, { labelledBy: 'l-settings-dev' + (side + 1) });
      }
    } else {
      const profile = s.profile;
      inputSelectionChips($('c-devs'), ctx, ctx.query.inputSelection(), v => { ctx.profileActions.setInputs(v); renderSettingsKeepingPlace(); }, () => s.profile === profile && !el.hidden);
    }
    $('settings-version').textContent = document.getElementById('version')?.textContent ?? '';
    $('r-admin').hidden = !ctx.cloud?.admin.view.allowed;
    renderLegalLinks($('settings-legal'));   // also over a match: the pages open in a new tab (#1378)
    for (const row of ['r-credits', 'r-feedback']) $(row).hidden = settingsFrom?.kind !== 'screen';   // over a match or tournament, leaving for them would abandon it
    toggleSwitch($('c-purist'), s.purist, v => { a.setPurist(v); renderSettingsKeepingPlace(); }, { labelledBy: 'l-purist' });   // the Gimmicks switch follows Purist
    toggleSwitch($('c-sound'), !audio.muted, v => { setMuted(!v); a.saveSettings(); renderSettingsKeepingPlace(); }, { labelledBy: 'l-sound' });   // on = not muted; mutes music and UI sounds too
    volume.render(audio.volume, t('screens.settings.volume'));
    ambienceVolume.render(audio.ambienceVolume, t('screens.settings.ambienceVolume'));
    musicVolume.render(audio.musicVolume, t('screens.settings.musicVolume'));
    uiVolume.render(audio.uiVolume, t('screens.settings.uiVolume'));
    choiceStrip<PointSoundStyle>($('c-point-sound'), [
      { value: 'whistle', label: t('screens.settings.pointSound.whistle') },
      { value: 'bell', label: t('screens.settings.pointSound.bell') },
      { value: 'bubup', label: t('screens.settings.pointSound.bubup') },
    ], s.pointSound, v => { s.pointSound = v; a.saveSettings(); gameSounds.pointSound(v); renderSettingsKeepingPlace(); }, 'l-point-sound');   // tapping plays the preview once
    $('r-vib').style.display = (navigator as Partial<Navigator>).vibrate ? '' : 'none';   // only where the browser can vibrate
    toggleSwitch($('c-vib'), s.vibration, v => { s.vibration = v; a.saveSettings(); renderSettingsKeepingPlace(); }, { labelledBy: 'l-vib' });
    $('r-tj').style.display = ctx.hasCoarse && inputs.includes('touch') ? '' : 'none';   // only on devices with touch and only when touch is chosen
    choiceStrip<TouchJump>($('c-tj'), [{ value: 'button', label: t('screens.settings.jump.button') }, { value: 'stick', label: t('screens.settings.jump.stick') }], s.touchJump, v => { s.touchJump = v; a.saveSettings(); renderSettingsKeepingPlace(); }, 'l-tj');
    for (const row of ['r-tf', 'r-ta']) $(row).style.display = ctx.hasCoarse ? '' : 'none';   // like r-tj: only on devices with touch
    // Own places apply to one person on touch with fixed controls and auto-hide off. Only a match can have two people:
    // on the other screens the mode of the last one still stands. The button stays pressable and says what is in the way.
    const blocked = participants ? 'screens.touchEditor.blocked.two' : !s.touchFixed ? 'screens.touchEditor.blocked.floating'
      : s.touchAutoHide ? 'screens.touchEditor.blocked.autoHide' : null;
    $('r-tc').hidden = !touchEditor || !ctx.hasCoarse || !inputs.includes('touch');
    arrangeBlocked = blocked;
    $('settings-arrange').setAttribute('aria-disabled', String(blocked !== null));
    $('settings-arrange-note').textContent = t(blocked ?? 'screens.touchEditor.note');
    toggleSwitch($('c-tf'), s.touchFixed, v => { s.touchFixed = v; a.saveSettings(); renderSettingsKeepingPlace(); }, { labelledBy: 'l-tf' });
    toggleSwitch($('c-ta'), s.touchAutoHide, v => { s.touchAutoHide = v; a.saveSettings(); renderSettingsKeepingPlace(); }, { labelledBy: 'l-ta' });
    const fx = s.fx;
    renderGraphics(fx);
    // Purist masks the stored choice; unlocking restores it without rewriting settings.
    const gimmicksLocked = !ctx.query.features.gimmicks;
    toggleSwitch($('c-gimmicks'), fx.gimmicks && !gimmicksLocked, value => {
      fx.gimmicks = value; a.saveSettings(); renderSettingsKeepingPlace();
    }, { labelledBy: 'l-gimmicks', disabled: gimmicksLocked });
    toggleSwitch($('c-fps'), fx.fps, value => {
      fx.fps = value; a.saveSettings(); renderSettingsKeepingPlace();
    }, { labelledBy: 'l-fps' });
    ctx.perf?.entry($('settings-perf'));
    toggleSwitch($('c-shake'), fx.screenShake, value => {
      fx.screenShake = value; a.saveSettings(); renderSettingsKeepingPlace();
    }, { labelledBy: 'l-shake' });
    renderZoom();
  }
  /** One question, three answers (#3260). Opening the tab writes nothing: the answer is read from the stored effects. */
  function renderGraphics(fx: FxFlags): void {
    const stored = graphicsOf(fx);
    if (stored === 'custom') ownMix = GRAPHICS.map(k => fx[k]);
    const shown: Graphics = ownGraphics ? 'custom' : stored;
    choiceStrip<Graphics>($('c-graphics'), [
      { value: 'full', label: t('screens.settings.graphics.full') },
      { value: 'reduced', label: t('screens.settings.graphics.reduced') },
      { value: 'custom', label: t('screens.settings.graphics.custom') },
    ], shown, value => {
      const now = graphicsOf(fx);
      const next = value !== 'custom' ? value !== now && GRAPHICS.map(() => value === 'full') : !ownGraphics && now !== 'custom' && ownMix;
      ownGraphics = value === 'custom';
      if (next) { GRAPHICS.forEach((k, i) => { fx[k] = next[i]; }); a.saveSettings(); }
      renderSettingsKeepingPlace();
    }, 'l-graphics');
    const line = $('settings-graphics-note');
    line.hidden = shown === 'custom';
    line.textContent = shown === 'custom' ? '' : t(`screens.settings.graphics.${shown}.note`);
    $('settings-fx').hidden = shown !== 'custom';
    for (const k of GRAPHICS) toggleSwitch($(`c-fx-${k}`), fx[k], value => { fx[k] = value; ownGraphics = true; a.saveSettings(); renderSettingsKeepingPlace(); }, { labelledBy: `l-fx-${k}` });
  }
  /** Zoom row (#1559): the shown court size in percent; no range in this window disables the entry with a note. */
  function renderZoom(): void {
    const zoom = ctx.viewZoom, floor = zoom ? zoom.floor() : 1;
    const label = zoomPercent(Math.max(floor, zoom?.stored() ?? 1)), out = $('settings-zoom-value');
    if (out.textContent !== label) out.textContent = label;
    $<HTMLButtonElement>('settings-zoom').disabled = !zoomBar || floor >= 1;
    $('settings-zoom-note').hidden = floor < 1;
  }
  function show(from: SettingsReturnTarget): void {
    settingsFrom = from;
    bindingsOpen = false; editor?.cancel();   // every opening starts with the panel closed, over a match too
    alertsRead = false;
    ownGraphics = false;
    alertsPanel?.fold();
    tab = from.kind === 'pause' && ctx.query.twoHumans() ? 'input' : 'general';   // a paused two-human match opens on the per-player devices
    focusOrigin = document.activeElement as HTMLElement | null;
    ctx.router.show('m-settings'); renderSettingsKeepingPlace();
    $('settings-tab-' + tab).focus();   // the selected tab, which is Input for a paused two-human match
  }
  function settingsBack(): void {
    const target = settingsFrom, origin = focusOrigin;
    if (!target) return;
    a.returnFromSettings(target);
    if (target.kind === 'pause' && !$('m-pause').hidden) $('p-resume').focus();
    else if (origin?.isConnected && origin !== document.body && origin.getClientRects().length) origin.focus();
    else document.getElementById('settings-button')?.focus();
  }
  ctx.fullscreen?.subscribe(() => { if (!el.hidden) renderSettingsKeepingPlace(); });
  applyI18n(el);
  $('m-settings-back').addEventListener('click', settingsBack);
  $('settings-bindings-toggle').addEventListener('click', () => setBindingsOpen(!bindingsOpen));
  $('settings-credits').addEventListener('click', () => a.openCredits());
  // A bug report names the screen under the settings: every report comes through them.
  $('settings-feedback').addEventListener('click', () => a.openFeedback(settingsFrom?.kind === 'screen' ? settingsFrom.screen : 'm-settings'));
  // The settings card closes so the court is visible; Save or Cancel brings it back on the same tab.
  $('settings-zoom').addEventListener('click', () => zoomBar?.open(() => ctx.router.show('m-zoom'), () => {
    ctx.router.show('m-settings'); renderSettingsKeepingPlace(); $('settings-zoom').focus();
  }));
  $('settings-arrange').addEventListener('click', () => {
    if (arrangeBlocked) { toast(t(arrangeBlocked)); return; }
    touchEditor?.open(() => ctx.router.show('m-touch'), () => {
      ctx.router.show('m-settings'); renderSettingsKeepingPlace(); $('settings-arrange').focus();
    });
  });
  $('settings-admin').addEventListener('click', () => { if (ctx.cloud?.admin.view.allowed) ctx.cloud?.admin.open(); });
  function openTab(next: SettingsTab): void {
    if (el.hidden || !tabs.includes(next)) return;
    tab = next; renderSettingsKeepingPlace(); $('settings-tab-' + tab).focus();
  }
  return { el, def: SETTINGS_DEF, render: renderSettingsKeepingPlace, show, openTab,
    target: () => settingsFrom,
    retarget: from => { settingsFrom = from; renderBackLabel(); },
    clear: () => { settingsFrom = null; focusOrigin = null; bindingsOpen = false; editor?.cancel(); renderBackLabel(); },
  };
}
