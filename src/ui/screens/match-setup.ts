import { dropdown, type DropdownOption } from '../components/dropdown';
import { ruleLabel } from '../components/rule-icons';
import { deviceSelectionChips, inputSelectionChips } from '../components/input-selection';
import type { DevicePorts, ProfileActions, SessionQuery, SessionView, UiActions } from '../context';
import type { ScreenDef, ScreenRouter } from '../router';
import { DIFF } from '../../config/difficulty';
import { DEUCE_MARGIN } from '../../config/constants';
import { CUSTOM_CHOICES as CC } from '../../config/rules';
import { COLORS } from '../../data/colors';
import { randomName } from '../../data/names';
import { canAssignInput, effectivePairing, inputConflict } from '../../profile/player-slots';
import { accessibleParticipantLabel, participantLabel, participantLines, type Participant, type ParticipantLines } from '../../profile/participant-label';
import { setupConflict, setupSides, setupView } from './match-setup-model';
import { $, esc, replay } from '../dom';
import { chips, type ChipOption } from '../components/chips';
import { ownedColors } from '../../profile/colors';
import { colorOptions } from '../components/color-options';
import { deviceOptions } from '../components/device-options';
import { renderSlot, flagOf } from '../components/slot';
import { participantMarkHtml, personIcon, diceIcon } from '../components/participant-mark';
import { t, type TextKey } from '../../i18n';
import { diffKey } from '../text-keys';
import { applyI18n } from '../i18n-dom';
import { closeButton } from '../components/close-button';
import { icon } from '../components/icon';
import { registry as marks } from '../../render/icons/mark-registry';
import { insertCard, type ScreenHandle } from './types';

const labeled = <T extends number | boolean>(values: readonly T[], labels: readonly (string | Pick<ChipOption<unknown>, 'label' | 'icon'>)[]) => {
  if (values.length !== labels.length) throw new Error(`labeled: ${values.length} Werte, ${labels.length} Beschriftungen`);
  return values.map((value, i) => {
    const label = labels[i];
    return { value, ...(typeof label === 'string' ? { label } : label) };
  });
};

/** The rule rows of the "Game" section: row id, control id, label key; custom rows show only in custom mode. Locked from the pause, each label carries the lock mark. */
const GAME_ROWS: readonly (readonly [row: string, chipsId: string, label: TextKey, custom?: true])[] = [
  ['r-rules', 'c-rules', 'menu.setup.rules'], ['r-sets', 'c-sets', 'menu.setup.sets'], ['r-speed', 'c-speed', 'menu.setup.speed'],
  ['r-cu-speed', 'cu-speed', 'menu.setup.speed', true], ['r-cu-sets', 'cu-sets', 'menu.setup.sets', true], ['r-cu-points', 'cu-points', 'menu.setup.points', true],
  ['r-cu-deuce', 'cu-deuce', 'menu.setup.lead', true], ['r-cu-grav', 'cu-grav', 'menu.setup.gravity', true], ['r-cu-ball', 'cu-ball', 'menu.setup.ballSize', true],
  ['r-cu-touch', 'cu-touch', 'menu.setup.touches', true], ['r-diff', 'c-diff', 'menu.setup.bot'],
];
const rowLabelId = (row: string): string => 'l-' + row.slice(2);
const mark = (id: 'mark:warning', cls = 'ic'): string => `<span class="${cls}" aria-hidden="true">${icon(id, marks)}</span>`;
const LOCK = `<span class="lockmark" aria-hidden="true">${icon('mark:lock', marks)}</span>`;

const HTML = `<div id="m-step2" class="cv" hidden>
    <div class="vsbar" id="m-vs"></div>
    <div class="sect" id="m-game">
      <div class="label" data-i18n="menu.setup.game"></div>
      <p class="hint" id="m-locked-hint" hidden></p>
      ${GAME_ROWS.map(([row, chipsId, , custom]) => `<div class="row${custom ? ' cu' : ''}" id="${row}"><span class="rl" id="${rowLabelId(row)}"></span><span class="${custom && chipsId !== 'cu-deuce' ? 'ddhost' : 'chips'}" id="${chipsId}"></span></div>`).join('\n      ')}
    </div>
    <div class="sect" id="m-names">
      <div class="label" data-i18n="menu.setup.players"></div>
      <div class="row" id="r-prof1"><span class="rl" id="l-prof1"></span><span class="pfchip" id="pf-chip1"></span><button class="chip" id="pf-edit1" data-i18n="screens.slot.edit"></button><button class="chip" id="pf-detach1" data-i18n="screens.slot.detach"></button></div>
      <div class="row prow" id="r-name1" hidden><span class="rl" id="l-name1"></span><input id="n-name1" aria-labelledby="l-name1" maxlength="18" spellcheck="false" data-i18n-placeholder="screens.common.name"><button class="chip" id="n-rnd1" data-i18n-title="screens.common.randomName" data-i18n-aria-label="screens.common.randomName">${diceIcon()}</button><span class="chips" id="pf-pick1"></span></div>
      <div class="row" id="r-prof2" hidden><span class="rl" id="l-prof2">P2</span><span class="pfchip" id="pf-chip2"></span><button class="chip" id="pf-edit2" data-i18n="screens.slot.edit"></button><button class="chip" id="pf-detach2" data-i18n="screens.slot.detach"></button></div>
      <div class="row prow" id="r-name2"><span class="rl" id="l-name2">P2</span><input id="n-name2" aria-labelledby="l-name2" maxlength="18" data-i18n-placeholder="screens.common.name"><button class="chip" id="n-rnd2" data-i18n-title="screens.common.randomName" data-i18n-aria-label="screens.common.randomName">${diceIcon()}</button><span class="chips" id="pf-pick2"></span></div>
    </div>
    <div class="slots" id="m-slots" hidden></div>
    <div class="sect" id="m-input">
      <div class="label" data-i18n="screens.common.input"></div>
      <div class="row"><span class="rl" id="l-dev1"></span><span class="chips" id="c-dev1"></span></div>
      <div class="row" id="r-dev2"><span class="rl">P2</span><span class="chips" id="c-dev2"></span></div>
    </div>
    <div class="sect">
      <div class="label" data-i18n="menu.setup.colors"></div>
      <div class="row"><span class="rl" id="l-col1"></span><span class="chips sw" id="c-col1"></span></div>
      <div class="row"><span class="rl" id="l-col2">Bot</span><span class="chips sw" id="c-col2"></span></div>
    </div>
    <p id="m-input-conflict" role="status" aria-live="polite" hidden></p>
    <div class="actions">
      <button id="m-main" hidden data-i18n="menu.setup.mainMenu"></button>
      <button id="m-resume" hidden data-i18n="menu.setup.continue"></button>
      <button class="primary big" id="m-play" aria-describedby="m-input-conflict"></button>
    </div>
    ${closeButton('m-back', 'menu.back')}
  </div>`;

export const MATCH_SETUP_DEF: ScreenDef = { id: 'm-step2', group: 'menu', primary: 'm-play' };

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface MatchSetupPorts extends DevicePorts {
  router: Pick<ScreenRouter, 'show'>;
  actions: Pick<UiActions, 'applyColors' | 'applyCoopProfiles' | 'requestTilt' | 'resumeGame' | 'saveSettings' | 'showProfile' | 'startMatch' | 'toMainMenu'>;
  profileActions: Pick<ProfileActions, 'setInputs'>;
  query: Pick<SessionQuery, 'blobColor' | 'botName' | 'inputSelection' | 'menuMode' | 'phase' | 'profileAt' | 'profileById' | 'tiltDenied' | 'twoHumans'>;
  session: SessionView;
}

/** Match-Setup card in #cardwrap (also the in-game "Match-Setup" from the pause menu, where rule rows are locked). `root` is #cardwrap. */
export function mountMatchSetup(root: HTMLElement, ctx: MatchSetupPorts): ScreenHandle {
  const el = insertCard(root, MATCH_SETUP_DEF.id, HTML);
  const s = ctx.session, a = ctx.actions;
  const input = (id: string) => $<HTMLInputElement>(id);

  const inputEnv = () => ({ ...ctx, gamepads: ctx.deviceEnv().gamepads, localCoop: s.mode === '2p' });

  function renderStep2(): void {
    // Picks and hardware changes rebuild the controls; keep keyboard/pad focus on the same setting.
    const focusHost = document.activeElement?.getAttribute('role') === 'combobox' ? document.activeElement.closest('.dd')?.parentElement?.id : null;
    const two = ctx.query.twoHumans(), botsM = s.mode === 'bots', locked = ctx.query.menuMode === 'pause';
    const tn = s.mode === 'tournament' ? s.tour.cur : null;
    if (two && !tn) a.applyCoopProfiles();
    const bot1 = s.mode === 'bot' || botsM;
    const [side0, side1] = setupSides({
      mode: s.mode, level: s.level, bracket: tn, botName: side => ctx.query.botName(side), playerNames: [s.playerNames[0], s.playerNames[1]],
      profile: s.profile, profileAt: i => ctx.query.profileAt(i), profileById: ref => ctx.query.profileById(ref), xp: id => s.stats[id]?.xp ?? 0,
    });
    const view = setupView({
      mode: s.mode, twoHumans: two, bracketMatch: !!tn, customOn: s.custom.on, profile: s.profile,
      paused: locked, purist: s.purist, sides: [side0, side1],
      colors: tn ? ['', ''] : [ctx.query.blobColor(0), ctx.query.blobColor(1)],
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
    if (!el.hidden) $('m-title').textContent = t(view.headerKey);
    for (const [row, , key] of GAME_ROWS) $(rowLabelId(row)).innerHTML = esc(t(key)) + (locked ? LOCK : '');
    $('m-locked-hint').hidden = !locked;
    $('m-locked-hint').textContent = locked ? t('menu.setup.lockedHint') : '';
    $('m-play').textContent = t(view.playKey);
    // The X goes back where it came from (its click handler below); its text is its accessible name.
    const backKey = ctx.query.phase === 'paused' ? 'menu.setup.backToPause' : 'menu.back';
    $('m-back').setAttribute('data-i18n', backKey);
    $('m-back').textContent = t(backKey);
    // Eigener Modus (Lokal Coop und Bot)
    const custom = s.custom;
    $('r-rules').style.display = layout.rulesSwitch ? '' : 'none';
    chips($('c-rules'), [{ value: false, label: t('menu.setup.standard') }, { value: true, ...ruleLabel('menu.setup.custom') }], custom.on, v => custom.on = v, locked);
    const cuOn = layout.customRows;
    document.querySelectorAll<HTMLElement>('#m-step2 .row.cu').forEach(r => r.style.display = cuOn ? '' : 'none');
    $('r-sets').style.display = cuOn ? 'none' : ''; $('r-speed').style.display = cuOn ? 'none' : '';
    const ruleDropdown = (id: string, options: readonly DropdownOption<number>[], value: number, set: (v: number) => void): void => {
      dropdown($(id), options, value, set, { labelledBy: 'l-' + id, disabled: locked });
    };
    if (cuOn) {
      ruleDropdown('cu-speed', labeled(CC.speed, [ruleLabel('menu.setup.speed.0'), ruleLabel('menu.setup.speed.1'), ruleLabel('menu.setup.speed.2'), ruleLabel('menu.setup.speed.3')]), custom.speed, v => custom.speed = v);
      ruleDropdown('cu-sets', labeled(CC.sets, [t('menu.setup.oneSet'), t('menu.setup.bo3'), t('menu.setup.bo5')]), custom.sets, v => custom.sets = v);
      ruleDropdown('cu-points', CC.points.map(n => ({ value: n, label: t('menu.setup.to', { n }) })), custom.points, v => custom.points = v);
      chips($('cu-deuce'), labeled(CC.deuce, [t('menu.setup.lead.margin', { n: DEUCE_MARGIN }), t('menu.setup.lead.any')]), custom.deuce, v => custom.deuce = v, locked);
      ruleDropdown('cu-grav', labeled(CC.gravity, [ruleLabel('menu.setup.gravity.normal'), ruleLabel('menu.setup.gravity.moon'), ruleLabel('menu.setup.gravity.jupiter')]), custom.gravity, v => custom.gravity = v);
      ruleDropdown('cu-ball', labeled(CC.ball, [ruleLabel('menu.setup.ball.normal'), ruleLabel('menu.setup.ball.huge'), ruleLabel('menu.setup.ball.mini')]), custom.ball, v => custom.ball = v);
      ruleDropdown('cu-touch', labeled(CC.touches, ['1', '2', '3', '∞']), custom.touches, v => custom.touches = v);
    }
    chips($('c-sets'), [{ value: 1, label: t('menu.setup.oneSet') }, { value: 3, label: t('menu.setup.bo3') }, { value: 5, label: t('menu.setup.bo5') }], s.setsMode, v => s.setsMode = v, locked);
    chips($('c-speed'), [{ value: false, label: t('menu.setup.speedNormal') }, { value: true, ...ruleLabel('menu.setup.speedTurbo') }], s.turbo, v => s.turbo = v, locked);
    $('r-diff').style.display = layout.botLevel ? '' : 'none';
    chips($('c-diff'), DIFF.map((_d, i) => ({ value: i, label: t(diffKey(i)) })), s.level, v => s.level = v, locked);
    // Eingabe-Zeilen: nur im Turnier-Match (im Coop stecken sie in den Slots, vs Bot in den Profil-Einstellungen)
    $('m-input').style.display = layout.inputRows ? '' : 'none';
    $('m-names').style.display = layout.nameRows ? '' : 'none';   // vs Bot: Gerät und Spieler kommen aus Profil/Einstellungen
    const coop = layout.coopSlots;
    if (s.mode === 'bot' && s.profile) { s.playerNames[0] = s.profile.name; s.playerColor = s.profile.color; }   // Gerät nur beim Moduswechsel/Profiländerung übernehmen
    // Solo: eine Spieler-Zeile (Profil oder Name)
    const p0 = view.soloProfile;
    $('r-prof1').hidden = !layout.profileChip; $('r-name1').hidden = !layout.nameField;
    $('r-prof2').hidden = true; $('r-name2').hidden = true;
    $('l-prof1').textContent = t('menu.player'); $('l-name1').textContent = t('menu.player');
    if (p0) $('pf-chip1').innerHTML = `<i class="dot" style="background:${COLORS[p0.color][0]}"></i>${personIcon()} ${esc(p0.name)} ${flagOf(p0.country)}`;
    $('pf-edit1').hidden = p0 !== s.profile; $('pf-detach1').hidden = true;
    if (document.activeElement !== $('n-name1')) input('n-name1').value = s.playerNames[0];
    chips($('pf-pick1'), [], null, () => {});
    // Lokal Coop: zwei Slots nebeneinander
    $('m-slots').hidden = !coop;
    const pool = ownedColors(ctx.session.profile);   // local rows offer only the host profile's colours
    if (coop) {
      const box = $('m-slots'); box.innerHTML = '';
      for (let i = 0; i < 2; i++) {
        const p = ctx.query.profileAt(i);
        const devices = deviceOptions(ctx, i);
        const pickDevice = (v: typeof s.devs[number]): void => { if (canAssignInput(v, s.devs[1 - i], inputEnv())) s.devs[i] = v; };
        box.appendChild(renderSlot({
          label: t('menu.playerN', { n: i + 1 }), profile: p,
          onEdit: p === s.profile ? () => a.showProfile('step2') : null,
          onDetach: () => { s.coopProf[i] = null; s.playerNames[i] = randomName(Math.random); if (i) s.botColorChoice = 'random'; else s.playerColor = 'random'; a.applyColors(true); a.saveSettings(); renderStep2(); },
          name: s.playerNames[i], onName: v => { if (v) { s.playerNames[i] = v; a.saveSettings(); } }, onRnd: () => { s.playerNames[i] = randomName(Math.random); a.saveSettings(); renderStep2(); },
          colors: colorOptions(pool, i ? s.playerColor : s.botColorChoice), color: i ? s.botColorChoice : s.playerColor,
          onColor: v => { if (i) s.botColorChoice = v; else s.playerColor = v; a.applyColors(false); },
          profiles: s.profiles.filter(q => q.id !== s.coopProf[1 - i]),
          onAttach: v => {
            s.coopProf[i] = v; const q = ctx.query.profileById(v);
            s.devs[i] = ctx.query.inputSelection(q?.id ?? null)[0];
            [s.devs[0], s.devs[1]] = effectivePairing(s.devs[0], s.devs[1], ctx.query.tiltDenied, inputEnv());
            a.applyCoopProfiles(); a.applyColors(false);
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
    $('r-dev2').querySelector('.rl')!.textContent = tn ? tn.b.name : s.playerNames[1];
    $('l-col1').textContent = two ? s.playerNames[0] : botsM ? n0.text : t('menu.you');
    $('l-col2').textContent = two ? s.playerNames[1] : bot1 ? n1.text : 'Bot';
    $('r-dev2').style.display = layout.secondInput ? '' : 'none';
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
    // Farben: Profilfarbe kommt aus dem Profil, der Solo-Bot ist immer zufällig.
    // Bot vs Bot würfelt beim Spielstart (applyColors) und lässt die gespeicherte Wahl unberührt.
    if (s.mode === 'bot') s.botColorChoice = 'random';
    $('c-col1').parentElement!.style.display = layout.colorRow1 ? '' : 'none';          // Zeile Spieler 1
    $('c-col2').parentElement!.style.display = layout.colorRow2 ? '' : 'none';     // Zeile Spieler 2 / Bot
    $('c-col1').parentElement!.parentElement!.style.display = layout.colorSection ? '' : 'none';   // ganzer Farben-Abschnitt (Coop: in den Slots)
    $('m-step2').style.display = '';
    chips($('c-col1'), colorOptions(pool, s.botColorChoice), s.playerColor, v => { s.playerColor = v; a.applyColors(false); });
    chips($('c-col2'), colorOptions(pool, s.playerColor), s.botColorChoice, v => { s.botColorChoice = v; a.applyColors(false); });
    const conflict = setupConflict({ mode: s.mode, twoHumans: two, paused: locked, devices: s.devs, environment: inputEnv() });
    // Keep the explanation next to the controls inside the scrolling setup, including local slots.
    (coop ? $('m-slots') : $('m-input')).after($('m-input-conflict'));
    (coop ? $('m-slots') : $('m-input')).setAttribute('aria-describedby', 'm-input-conflict');
    $('m-input-conflict').hidden = !conflict;
    $('m-input-conflict').innerHTML = conflict ? `${mark('mark:warning')}<span>${esc(t(`screens.input.conflict.${conflict}`))}</span>` : '';
    $<HTMLButtonElement>('m-play').disabled = !!conflict;
    $('m-back').hidden = false; $('m-play').hidden = false;
    if (focusHost && !el.hidden) document.getElementById(focusHost)?.querySelector<HTMLButtonElement>('[role=combobox]:not(:disabled)')?.focus();
  }

  // The ribbon belongs to the open card: leaving clears it, as credits and shop do, so the pause or mode list never shows the setup title.
  $('m-back').addEventListener('click', () => { $('m-title').textContent = 'Wobble Beach'; if (ctx.query.phase === 'paused') { ctx.router.show('m-pause'); replay($('m-pause'), true); } else { ctx.router.show('m-sub'); replay($('m-sub'), true); } });
  $('m-play').addEventListener('click', () => {
    if (s.mode === '2p' && inputConflict(s.devs, inputEnv())) { renderStep2(); return; }
    a.startMatch();
  });
  $('m-resume').addEventListener('click', () => a.resumeGame());
  $('m-main').addEventListener('click', () => a.toMainMenu());
  [1, 2].forEach(i => {
    $('pf-edit' + i).addEventListener('click', () => a.showProfile('step2'));
    $('pf-detach' + i).addEventListener('click', () => { s.coopProf[i - 1] = null; s.playerNames[i - 1] = randomName(Math.random); if (i === 2) s.botColorChoice = 'random'; else s.playerColor = 'random'; a.applyColors(true); a.saveSettings(); renderStep2(); });
  });
  [1, 2].forEach(i => {
    $('n-name' + i).addEventListener('input', e => { s.playerNames[i - 1] = (e.target as HTMLInputElement).value.trim() || s.playerNames[i - 1]; a.saveSettings(); });
    $('n-name' + i).addEventListener('blur', () => { if (!input('n-name' + i).value.trim()) input('n-name' + i).value = s.playerNames[i - 1]; });
    $('n-rnd' + i).addEventListener('click', () => { s.playerNames[i - 1] = randomName(Math.random); input('n-name' + i).value = s.playerNames[i - 1]; a.saveSettings(); renderStep2(); });
  });

  applyI18n(el);
  const handle: ScreenHandle = { el, def: MATCH_SETUP_DEF, render: renderStep2 };
  return handle;
}
