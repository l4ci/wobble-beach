import { MATCH_SETUP_DEF } from './defs';
import { dropdown } from '../components/dropdown';
import { setsChoices } from '../components/rule-icons';
import { rulesChoices, speedChoices } from '../components/rule-controls';
import { cardRow, sectionHeading, settingCard } from '../components/setting-card';
import { foldHtml } from '../components/fold';
import { mountSummaryFold } from '../components/summary-fold';
import { rulesLine } from '../components/rules-line';
import { mountSetupCourt, setupCourtHtml } from '../components/setup-court';
import { deviceSelectionChips, inputSelectionChips } from '../components/input-selection';
import type { DevicePorts, ProfileActions, SessionQuery, SessionView, UiActions, UiContext } from '../context';
import type { HomeReturn, ScreenRouter } from '../router';
import { DIFF } from '../../config/difficulty';
import { defaultSkinRef } from '../../config/skin';
import { visibleFeatures } from '../../profile/features';
import { COLORS } from '../../data/colors';
import { randomName } from '../../data/names';
import { canAssignInput, effectivePairing, padFallback } from '../../profile/player-slots';
import { accessibleParticipantLabel, participantLabel, participantLines, type Participant, type ParticipantLines } from '../../profile/participant-label';
import { padClaimShown, prepareSetup, setupConflict, setupSides, setupView } from './match-setup-model';
import { padClaimRow } from '../components/pad-claim';
import { $, esc } from '../dom';
import { chips, keepControlFocus } from '../components/chips';
import { customRuleRowsHtml, LOCK_MARK, renderCustomRuleControls, resetButtonHtml, ruleStrip, showCustomRules } from '../components/custom-rule-controls';
import { ownedColors } from '../../profile/colors';
import { shownEconomy } from '../../profile/economy';
import type { EconomyPorts } from '../contracts/economy';
import { colorOptions } from '../components/color-options';
import { deviceOptions } from '../components/device-options';
import { renderSlot, flagOf } from '../components/slot';
import { participantMarkHtml, personIcon, diceIcon } from '../components/participant-mark';
import { PLAYER_NAME_MAX } from '@wobble/shared/protocol';
import { t, type TextKey } from '../../i18n';
import { diffKey } from '../text-keys';
import { applyI18n } from '../i18n-dom';
import { closeButton, closeLabel } from '../components/close-button';
import { icon } from '../components/icon';
import { registry as marks } from '../../render/icons/mark-registry';
import { insertCard, setCardTitle, type MatchSetupHandle } from './types';

/** The strips of the "Match" section: row id, control id, label key. Rules and bot level share the first card; Sets and Tempo are the card of the standard game, which the Custom rules (`custom-rule-controls`, prefix `cu-`) replace. Locked, each label carries the lock mark. */
const GAME_ROWS: readonly (readonly [row: string, controlId: string, label: TextKey])[] = [
  ['r-rules', 'c-rules', 'menu.setup.rules'], ['r-diff', 'c-diff', 'menu.setup.bot'], ['r-sets', 'c-sets', 'menu.setup.sets'], ['r-speed', 'c-speed', 'menu.setup.speed'],
];
const rowLabelId = (row: string): string => 'l-' + row.slice(2);
const gameRow = ([row, controlId]: (typeof GAME_ROWS)[number]): string => cardRow({ id: row, nameId: rowLabelId(row), layout: 'wraps', control: `<span id="${controlId}"></span>` });
const chipRow = (id: string, nameId: string, chipsId: string, cls = 'chips'): string => cardRow({ id, nameId, layout: 'below', control: `<span class="${cls}" id="${chipsId}"></span>` });
const mark = (id: 'mark:warning', cls = 'ic'): string => `<span class="${cls}" aria-hidden="true">${icon(id, marks)}</span>`;

const HTML = `<div id="m-step2" class="cv menu-style" hidden>
    ${setupCourtHtml('m-court')}
    <div class="vsbar" id="m-vs"></div>
    <div class="sect" id="m-game">
      <p class="hint" id="m-locked-hint" hidden></p>
      ${settingCard(gameRow(GAME_ROWS[1]))}
      ${foldHtml('m-rules', 'menu.setup.rules', 'menu.setup.rules',
        settingCard(gameRow(GAME_ROWS[0])) + settingCard(...GAME_ROWS.slice(2).map(gameRow)) + customRuleRowsHtml('cu-'))}
    </div>
    <div class="sect" id="m-names">
      ${sectionHeading('menu.setup.players')}
      ${settingCard(
        cardRow({ id: 'r-prof1', nameId: 'l-prof1', layout: 'wraps', control: '<span class="who"><span class="pfchip" id="pf-chip1"></span><button type="button" class="btn" id="pf-edit1" data-i18n="screens.slot.edit"></button></span>' }),
        cardRow({ id: 'r-name1', hidden: true, nameId: 'l-name1', layout: 'wraps', control: `<span class="who"><input id="n-name1" aria-labelledby="l-name1" maxlength="${PLAYER_NAME_MAX}" autocomplete="nickname" spellcheck="false" data-i18n-placeholder="screens.common.name"><button type="button" class="btn" id="n-rnd1" data-i18n-title="screens.common.randomName" data-i18n-aria-label="screens.common.randomName">${diceIcon()}</button></span>` }),
      )}
    </div>
    <div class="slots" id="m-slots" hidden></div>
    <div class="row" id="m-pad-claim" hidden></div>
    <div class="sect" id="m-input">
      ${sectionHeading('screens.common.input')}
      ${settingCard(chipRow('r-dev1', 'l-dev1', 'c-dev1'), chipRow('r-dev2', 'l-dev2', 'c-dev2'))}
    </div>
    <div class="sect" id="m-colors">
      ${sectionHeading('menu.setup.colors')}
      ${settingCard(chipRow('r-col1', 'l-col1', 'c-col1', 'chips sw'), chipRow('r-col2', 'l-col2', 'c-col2', 'chips sw'))}
    </div>
    <p id="m-input-conflict" role="status" aria-live="polite" hidden></p>
    <div class="actions">${resetButtonHtml('cu-')}<button type="button" class="primary" id="m-play" aria-describedby="m-input-conflict"></button></div>
    ${closeButton('m-back', 'menu.back')}
  </div>`;

export { MATCH_SETUP_DEF } from './defs';

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface MatchSetupPorts extends DevicePorts, Pick<UiContext, 'padClaim'> {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  actions: Pick<UiActions, 'applyColors' | 'applyCoopProfiles' | 'requestTilt' | 'saveSettings' | 'showProfile' | 'startMatch'>;
  profileActions: Pick<ProfileActions, 'setInputs'>;
  query: Pick<SessionQuery, 'botName' | 'inputSelection' | 'menuMode' | 'phase' | 'profileAt' | 'profileById' | 'sideColor' | 'tiltDenied' | 'twoHumans'>;
  session: SessionView;
  /** The server's XP while a profile's economy is live (#1983): the plates show its level. */
  cloud?: { economy?: Pick<EconomyPorts, 'shown'> } | null;
}

/** Match-Setup card in #cardwrap (also the in-game "Match-Setup" from the pause menu, where rule rows are locked). `root` is #cardwrap. */
export function mountMatchSetup(root: HTMLElement, ctx: MatchSetupPorts): MatchSetupHandle {
  const el = insertCard(root, MATCH_SETUP_DEF.id, HTML);
  const s = ctx.session, a = ctx.actions;
  const input = (id: string) => $<HTMLInputElement>(id);

  const saveAndRender = (): void => { a.saveSettings(); renderStep2(); };

  const inputEnv = () => ({ ...ctx, gamepads: ctx.deviceEnv().gamepads, localCoop: ctx.query.twoHumans() });

  const court = mountSetupCourt($('m-court'));
  // The rules stand folded behind one line that names them (#3257); the reset button belongs to the open rows.
  const rulesFold = mountSummaryFold('m-rules', 'menu.setup.rules', () => renderStep2());

  /**
   * Pad side claim (#2571): it starts only when a player activates its control; B ends it and the setup is idle again,
   * with Play blocked while a claim is needed. `claiming` turns false when the claim ends, also silently once the setup
   * is gone. A claim is saved by
   * model name with the setup's other choices; two pads of one model keep the saved claim, which could never apply to them.
   */
  let claiming = false, stopClaim: () => void = () => {};
  /** The devices the start plays on: a side whose saved pad is absent falls back (#2572), so it is no pad conflict. */
  const startDevices = () => padFallback([s.devs[0], s.devs[1]], ctx.padClaim.fallback(), inputEnv()).devices;
  const claimShown = (): boolean => padClaimShown({ mode: s.mode, paused: ctx.query.menuMode === 'pause', devices: s.devs, gamepads: ctx.deviceEnv().gamepads });
  function endClaim(): void { claiming = false; stopClaim(); }
  function startClaim(): void {
    endClaim();
    claiming = true;
    stopClaim = ctx.padClaim.claim(0, ([left, right]) => {
      claiming = false;
      if (left && right && left !== right) { s.padClaims = [left, right]; saveAndRender(); } else renderStep2();
    }, () => { claiming = false; renderStep2(); },
      () => { if (claiming && (el.hidden || ctx.query.phase !== 'menu')) claiming = false; return claiming; });
  }
  /** Entry step before the first render (#2217): the only session writes outside the control handlers. */
  const prepare = (): void => { rulesFold.reset(); prepareSetup(s, { twoHumans: ctx.query.twoHumans(), bracketMatch: s.mode === 'tournament' && !!s.tour.cur, applyCoopProfiles: () => a.applyCoopProfiles() }); };

  /** Picks and hardware changes rebuild the controls; keep keyboard/pad focus on the same control. Reads the session, never writes it. */
  function renderStep2(): void { keepControlFocus(el, drawStep2); }
  function drawStep2(): void {
    const two = ctx.query.twoHumans(), botsM = s.mode === 'bots', locked = ctx.query.menuMode === 'pause';
    const tn = s.mode === 'tournament' ? s.tour.cur : null;
    const bot1 = s.mode === 'bot' || botsM;
    const [side0, side1] = setupSides({
      mode: s.mode, level: s.level, bracket: tn, botName: side => ctx.query.botName(side), playerNames: [s.playerNames[0], s.playerNames[1]],
      profile: s.profile, profileAt: i => ctx.query.profileAt(i), profileById: ref => ctx.query.profileById(ref), xp: id => shownEconomy(ctx.cloud?.economy?.shown(id), s.stats[id]).xp,
    });
    // A bracket match of a Custom run plays by the run's copy of the rules (#1667): the setup shows that copy, locked, never Sets and Tempo from the settings.
    const runRules = tn && s.tour.rules.on ? s.tour.rules : null;
    const view = setupView({
      mode: s.mode, twoHumans: two, bracketMatch: !!tn, customOn: s.custom.on, runCustom: !!runRules, profile: s.profile,
      paused: locked, purist: s.purist, sides: [side0, side1],
      colors: tn ? ['', ''] : [ctx.query.sideColor(0), ctx.query.sideColor(1)],
      bracketColors: tn ? [COLORS[tn.a.color][0], COLORS[tn.b.color][0]] : null,
    });
    const { layout, policy } = view;
    $('m-vs').classList.toggle('bot-vs', view.botVs);
    const n0 = participantLabel(side0, policy), n1 = participantLabel(side1, policy);
    const aria = (p: Participant): string => ` role="img" aria-label="${esc(accessibleParticipantLabel(p, policy))}"`;
    const aria0 = aria(side0), aria1 = aria(side1);
    const [c0, c1] = view.colors;
    // Name line (mark + name, one line, ellipsis) and the level or difficulty on its own line below (#1441).
    const plate = (l: ParticipantLines, color: string, label: string): string => `<span class="pl"${label}><i class="dot" style="background:${color}"></i><span class="pn"><span class="pname">${participantMarkHtml(l.mark)}<b>${esc(l.name)}</b></span>${l.detail ? `<small>${esc(l.detail)}</small>` : ''}</span></span>`;
    $('m-vs').innerHTML = `${plate(participantLines(side0, policy), c0, aria0)}<span class="vsx" aria-hidden="true">vs</span>${plate(participantLines(side1, policy), c1, aria1)}`;
    if (!el.hidden) setCardTitle(t(view.headerKey));
    const skinsOn = visibleFeatures(s).skins;
    court.draw(s.mode === 'bot' || botsM ? 'solo' : 'local', ([0, 1] as const).map(i => {
      const bot = botsM || (s.mode === 'bot' && i === 1);
      const profile = tn ? ctx.query.profileById((i ? tn.b : tn.a).profileId) : s.mode === 'bot' && !i && s.profile ? s.profile : ctx.query.profileAt(i);
      const skin = skinsOn ? (bot ? s.botIdentities[i]?.skin : profile?.skin) : undefined;
      return { skin: skin ?? defaultSkinRef(), fill: view.colors[i], face: 'neutral', side: i, colorEffects: skinsOn };
    }));
    const rulesLocked = locked || !!runRules;
    for (const [row, , key] of GAME_ROWS) $(rowLabelId(row)).innerHTML = esc(t(key)) + (locked || (rulesLocked && row === 'r-rules') ? LOCK_MARK : '');
    $('m-locked-hint').hidden = !locked;
    $('m-locked-hint').textContent = locked ? t('menu.setup.lockedHint') : '';
    $('m-play').textContent = t(view.playKey);
    // The X goes back where it came from (its click handler below); its text is its accessible name.
    const backKey = ctx.query.phase === 'paused' ? 'menu.setup.backToPause' : 'menu.back';
    const backLabel = closeLabel($('m-back'));
    backLabel.setAttribute('data-i18n', backKey);
    backLabel.textContent = t(backKey);
    // Custom mode (local co-op and bot); in a tournament match the rules of the run, locked
    const custom = s.custom, rules = runRules ?? custom;
    const pick = <const T>(id: string, options: readonly { value: T; label: string }[], value: T, set: (v: T) => void, off = locked): void => { ruleStrip($('c-' + id), options, value, v => { set(v); saveAndRender(); }, 'l-' + id, off); };
    const cuOn = layout.customRows;
    $('r-rules').hidden = !layout.rulesSwitch; $('r-diff').hidden = !layout.botLevel;
    $('r-sets').hidden = $('r-speed').hidden = cuOn;
    pick('rules', rulesChoices(), rules.on, v => { custom.on = v; }, rulesLocked);
    pick('diff', DIFF.map((_d, i) => ({ value: i, label: t(diffKey(i)) })), s.level, v => { s.level = v; });
    pick('sets', setsChoices(), s.setsMode, v => { s.setsMode = v; });
    pick('speed', speedChoices(), s.turbo, v => { s.turbo = v; });
    showCustomRules('cu-', cuOn);
    if (cuOn) renderCustomRuleControls('cu-', rules, rulesLocked, saveAndRender);
    rulesFold.render(rulesLine({ turbo: s.turbo, setsMode: s.setsMode, custom: cuOn ? rules : { ...rules, on: false } }));
    if (!rulesFold.open()) $('reset-cu-').hidden = true;
    // Input rows: only in a tournament match (in co-op they sit in the slots, vs bot in the profile settings)
    $('m-input').style.display = layout.inputRows ? '' : 'none';
    $('m-names').style.display = layout.nameRows ? '' : 'none';   // vs bot: device and player come from profile/settings
    const coop = layout.coopSlots;
    // Solo: one player row (profile or name)
    const p0 = view.soloProfile;
    $('r-prof1').hidden = !layout.profileChip; $('r-name1').hidden = !layout.nameField;
    $('l-prof1').textContent = t('menu.player'); $('l-name1').textContent = t('menu.player');
    if (p0) $('pf-chip1').innerHTML = `<i class="dot" style="background:${COLORS[p0.color][0]}"></i>${personIcon()} ${esc(p0.name)} ${flagOf(p0.country)}`;
    $('pf-edit1').hidden = p0 !== s.profile;
    if (document.activeElement !== $('n-name1')) input('n-name1').value = s.playerNames[0];
    // Local co-op: two slots side by side
    $('m-slots').hidden = !coop;
    const pool = ownedColors(ctx.session.profile);   // local rows offer only the host profile's colours
    if (coop) {
      const box = $('m-slots'); box.innerHTML = '';
      for (let i = 0; i < 2; i++) {
        const p = ctx.query.profileAt(i);
        const devices = deviceOptions(ctx, i);
        const pickDevice = (v: typeof s.devs[number]): void => { if (canAssignInput(v, s.devs[1 - i], inputEnv())) s.devs[i] = v; saveAndRender(); };
        box.appendChild(renderSlot({
          label: t('menu.playerN', { n: i + 1 }), profile: p,
          onEdit: p === s.profile ? () => a.showProfile('step2') : null,
          onDetach: () => { s.coopProf[i] = null; s.playerNames[i] = randomName(Math.random); if (i) s.botColorChoice = 'random'; else s.playerColor = 'random'; a.applyColors(true); a.saveSettings(); renderStep2(); },
          name: s.playerNames[i], onName: v => { if (v) { s.playerNames[i] = v; a.saveSettings(); } }, onRnd: () => { s.playerNames[i] = randomName(Math.random); a.saveSettings(); renderStep2(); },
          colors: colorOptions(pool, i ? s.playerColor : s.botColorChoice), color: i ? s.botColorChoice : s.playerColor,
          onColor: v => { if (i) s.botColorChoice = v; else s.playerColor = v; a.applyColors(false); saveAndRender(); },
          profiles: s.profiles.filter(q => q.id !== s.coopProf[1 - i]),
          onAttach: v => {
            s.coopProf[i] = v; const q = ctx.query.profileById(v);
            s.devs[i] = ctx.query.inputSelection(q?.id ?? null)[0];
            [s.devs[0], s.devs[1]] = effectivePairing(s.devs[0], s.devs[1], ctx.query.tiltDenied, inputEnv());
            a.applyCoopProfiles(); a.applyColors(false); saveAndRender();
          },
          devOpts: devices, device: s.devs[i],
          onDevice: pickDevice,
          renderDevices: host => {
            host.id = 'm-slot-device-' + i;
            // Concrete local assignments stay single-choice; the profile's multi-input preference is separate.
            if (devices.length >= 3) dropdown(host, devices, s.devs[i], pickDevice, { ariaLabel: t('menu.playerN', { n: i + 1 }) + ': ' + t('screens.common.input') });
            else chips(host, devices, s.devs[i], pickDevice);
            host.querySelectorAll<HTMLElement>('[role=option]').forEach((row, index) => { if (devices[index].tip) row.title = devices[index].tip; });
          }
        }));
      }
    }
    $('l-dev1').textContent = tn ? tn.a.name : two ? s.playerNames[0] : t('screens.common.input');
    $('l-dev2').textContent = tn ? tn.b.name : s.playerNames[1];
    $('l-col1').textContent = two ? s.playerNames[0] : botsM ? n0.text : t('menu.you');
    $('l-col2').textContent = two ? s.playerNames[1] : bot1 ? n1.text : 'Bot';
    $('r-dev2').hidden = !layout.secondInput;
    const mode = s.mode;
    const concretePicker = (side: 0 | 1) => deviceSelectionChips($('c-dev' + (side + 1)), ctx, deviceOptions(ctx, side), s.devs[side], v => {
      s.devs[side] = v;
      if (tn) { tn.a.device = s.devs[0]; tn.b.device = s.devs[1]; }
      a.saveSettings(); renderStep2();
    }, () => !el.hidden && ctx.query.twoHumans() && s.mode === mode && (!tn || s.tour.cur === tn));
    if (!two) {
      const profile = s.profile;
      inputSelectionChips($('c-dev1'), ctx, ctx.query.inputSelection(), v => { ctx.profileActions.setInputs(v); renderStep2(); }, () => !el.hidden && s.profile === profile && !ctx.query.twoHumans());
    } else concretePicker(0);
    concretePicker(1);
    // Colours: prepare() takes the profile colour and the random solo bot colour; bot vs bot rolls at game start (applyColors).
    $('r-col1').hidden = !layout.colorRow1; $('r-col2').hidden = !layout.colorRow2;   // player 1; player 2 or the bot
    $('m-colors').hidden = !layout.colorSection;   // co-op: in the slots
    $('m-step2').style.display = '';
    chips($('c-col1'), colorOptions(pool, s.botColorChoice), s.playerColor, v => { s.playerColor = v; a.applyColors(false); saveAndRender(); });
    chips($('c-col2'), colorOptions(pool, s.playerColor), s.botColorChoice, v => { s.botColorChoice = v; a.applyColors(false); saveAndRender(); });
    const shown = claimShown(), claim = ctx.padClaim.state();
    if (!shown) endClaim();
    $('m-pad-claim').hidden = !shown;
    if (shown) padClaimRow($('m-pad-claim'), { phase: claiming ? 'capture' : 'idle', sides: claim.needed ? [null, null] : claim.sides }, () => { startClaim(); renderStep2(); });
    const conflict = setupConflict({ mode: s.mode, twoHumans: two, paused: locked, devices: startDevices(), environment: inputEnv(), padClaim: shown && claim.needed });
    // Keep the explanation next to the controls inside the scrolling setup, including local slots.
    (coop ? $('m-slots') : $('m-input')).after($('m-input-conflict'));
    (coop ? $('m-slots') : $('m-input')).setAttribute('aria-describedby', 'm-input-conflict');
    $('m-input-conflict').hidden = !conflict;
    $('m-input-conflict').innerHTML = conflict ? `${mark('mark:warning')}<span>${esc(t(conflict === 'pad-claim' && !claiming ? 'screens.input.conflict.pad-claim-idle' : `screens.input.conflict.${conflict}`))}</span>` : '';
    $<HTMLButtonElement>('m-play').disabled = !!conflict;
    $('m-back').hidden = false; $('m-play').hidden = false;
  }

  // The ribbon belongs to the open card: leaving clears it, as credits and shop do, so the pause or mode list never shows the setup title.
  $('m-back').addEventListener('click', () => ctx.home.to(ctx.query.phase === 'paused' ? 'm-pause' : 'm-sub'));
  /** Starts the match unless the controls of the two players conflict. */
  function start(): boolean {
    const paused = ctx.query.menuMode === 'pause';
    if (setupConflict({ mode: s.mode, twoHumans: ctx.query.twoHumans(), paused, devices: startDevices(), environment: inputEnv(), padClaim: claimShown() && ctx.padClaim.state().needed })) return false;
    a.startMatch();
    return true;
  }
  $('m-play').addEventListener('click', () => { if (!start()) renderStep2(); });
  $('pf-edit1').addEventListener('click', () => a.showProfile('step2'));
  $('n-name1').addEventListener('input', e => { s.playerNames[0] = (e.target as HTMLInputElement).value.trim() || s.playerNames[0]; a.saveSettings(); });
  $('n-name1').addEventListener('blur', () => { if (!input('n-name1').value.trim()) input('n-name1').value = s.playerNames[0]; });
  $('n-rnd1').addEventListener('click', () => { s.playerNames[0] = randomName(Math.random); input('n-name1').value = s.playerNames[0]; a.saveSettings(); renderStep2(); });

  applyI18n(el);
  const handle: MatchSetupHandle = { el, def: MATCH_SETUP_DEF, render: renderStep2, prepare, startNow: () => { prepare(); return start(); } };
  return handle;
}
