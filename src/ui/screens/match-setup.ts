import { deviceSelectionChips, inputSelectionChips } from '../components/input-selection';
import type { DevicePorts, ProfileActions, SessionQuery, SessionView, UiActions, UiContext } from '../context';
import type { ScreenDef, ScreenRouter } from '../router';
import { DIFF } from '../../config/difficulty';
import { DEUCE_MARGIN } from '../../config/constants';
import { CUSTOM_CHOICES as CC } from '../../config/rules';
import { COLORS } from '../../data/colors';
import { randomName } from '../../data/names';
import { canAssignInput, effectivePairing, inputConflict } from '../../profile/player-slots';
import { botDifficultyName } from '../../profile/bot-label';
import { accessibleParticipantLabel, participantLabel, showLocalIdentity, type Participant } from '../../profile/participant-label';
import { levelFor } from '../../profile/economy';
import { visibleFeatures } from '../../profile/features';
import type { Profile } from '../../config/types';
import { $, esc, replay } from '../dom';
import { chips } from '../components/chips';
import { ownedColors } from '../../profile/colors';
import { colorOptions } from '../components/color-options';
import { deviceOptions } from '../components/device-options';
import { renderSlot, flagOf } from '../components/slot';
import { t } from '../../i18n';
import type { TextKey } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { insertScreen, type ScreenHandle } from './types';

const labeled = <T extends number | boolean>(values: readonly T[], labels: readonly string[]) => {
  if (values.length !== labels.length) throw new Error(`labeled: ${values.length} Werte, ${labels.length} Beschriftungen`);
  return values.map((value, i) => ({ value, label: labels[i] }));
};

const HTML = `<div id="m-step2" hidden>
    <button class="back btn" id="m-back" data-i18n="menu.back"></button>
    <div class="setup-flow">
    <div class="vs head fly" id="m-vs"></div>
    <div class="setup fly d1">

      <div class="sect" id="m-game">
        <div class="label" data-i18n="menu.setup.game"></div>
        <div class="row" id="r-rules"><span class="rl" data-i18n="menu.setup.rules"></span><span class="chips" id="c-rules"></span></div>
        <div class="row" id="r-sets"><span class="rl" data-i18n="menu.setup.sets"></span><span class="chips" id="c-sets"></span></div>
        <div class="row" id="r-speed"><span class="rl" data-i18n="menu.setup.speed"></span><span class="chips" id="c-speed"></span></div>
        <div class="row cu" id="r-cu-speed"><span class="rl" data-i18n="menu.setup.speed"></span><span class="chips" id="cu-speed"></span></div>
        <div class="row cu" id="r-cu-sets"><span class="rl" data-i18n="menu.setup.sets"></span><span class="chips" id="cu-sets"></span></div>
        <div class="row cu" id="r-cu-points"><span class="rl" data-i18n="menu.setup.points"></span><span class="chips" id="cu-points"></span></div>
        <div class="row cu" id="r-cu-deuce"><span class="rl" data-i18n="menu.setup.lead"></span><span class="chips" id="cu-deuce"></span></div>
        <div class="row cu" id="r-cu-grav"><span class="rl" data-i18n="menu.setup.gravity"></span><span class="chips" id="cu-grav"></span></div>
        <div class="row cu" id="r-cu-ball"><span class="rl" data-i18n="menu.setup.ballSize"></span><span class="chips" id="cu-ball"></span></div>
        <div class="row cu" id="r-cu-touch"><span class="rl" data-i18n="menu.setup.touches"></span><span class="chips" id="cu-touch"></span></div>
        <div class="row" id="r-diff"><span class="rl" data-i18n="menu.setup.bot"></span><span class="chips" id="c-diff"></span></div>
      </div>
      <div class="sect" id="m-names">
        <div class="label" data-i18n="menu.setup.players"></div>
        <div class="row" id="r-prof1"><span class="rl" id="l-prof1"></span><span class="pfchip" id="pf-chip1"></span><button class="chip" id="pf-edit1" data-i18n="screens.slot.edit"></button><button class="chip" id="pf-detach1" data-i18n="screens.slot.detach"></button></div>
        <div class="row prow" id="r-name1" hidden><span class="rl" id="l-name1"></span><input id="n-name1" aria-labelledby="l-name1" maxlength="18" spellcheck="false" data-i18n-placeholder="screens.common.name"><button class="chip" id="n-rnd1" data-i18n-title="screens.common.randomName" data-i18n-aria-label="screens.common.randomName"><span aria-hidden="true">🎲</span></button><span class="chips" id="pf-pick1"></span></div>
        <div class="row" id="r-prof2" hidden><span class="rl" id="l-prof2">P2</span><span class="pfchip" id="pf-chip2"></span><button class="chip" id="pf-edit2" data-i18n="screens.slot.edit"></button><button class="chip" id="pf-detach2" data-i18n="screens.slot.detach"></button></div>
        <div class="row prow" id="r-name2"><span class="rl" id="l-name2">P2</span><input id="n-name2" aria-labelledby="l-name2" maxlength="18" data-i18n-placeholder="screens.common.name"><button class="chip" id="n-rnd2" data-i18n-title="screens.common.randomName" data-i18n-aria-label="screens.common.randomName"><span aria-hidden="true">🎲</span></button><span class="chips" id="pf-pick2"></span></div>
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
    </div>
    <button class="go fly d2" id="m-play" aria-describedby="m-input-conflict"></button>
    <button id="m-main" hidden data-i18n="menu.setup.mainMenu"></button>
    <button id="m-resume" hidden data-i18n="menu.setup.continue"></button>
    </div>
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

/** Match-Setup (also the in-game "Match-Setup" from the pause menu, where rule rows are locked). */
export function mountMatchSetup(root: HTMLElement, ctx: MatchSetupPorts): ScreenHandle {
  const el = insertScreen(root, MATCH_SETUP_DEF.id, HTML);
  const s = ctx.session, a = ctx.actions, hasFine = ctx.hasFine;
  const input = (id: string) => $(id) as HTMLInputElement;

  const inputEnv = () => ({ ...ctx, gamepads: ctx.deviceEnv().gamepads, localCoop: s.mode === '2p' });

  function renderStep2(): void {
    const two = ctx.query.twoHumans(), botsM = s.mode === 'bots', locked = ctx.query.menuMode === 'pause';
    const tn0 = s.mode === 'tournament' && s.tour.cur;
    if (two && !tn0) a.applyCoopProfiles();
    const difficultyName = botDifficultyName(s.level);
    const bot0 = botsM, bot1 = s.mode === 'bot' || botsM;
    $('m-vs').classList.toggle('bot-vs', bot0 || bot1);
    const raw0 = bot0 ? ctx.query.botName(0) : '';
    const raw1 = bot1 ? ctx.query.botName(1) : '';
    const human = (name: string, p: Profile | null): Participant => ({ kind: 'human', name, country: p ? p.country : null, level: p ? levelFor(s.stats[p.id]?.xp ?? 0) : null });
    const side0: Participant = tn0 ? human(tn0.a.name, ctx.query.profileById(tn0.a.profileId)) : bot0 ? { kind: 'bot', name: raw0, difficulty: s.level } : human((s.profile && s.mode === 'bot') ? s.profile.name : s.playerNames[0], ctx.query.profileAt(0));
    const side1: Participant = tn0 ? human(tn0.b.name, ctx.query.profileById(tn0.b.profileId)) : bot1 ? { kind: 'bot', name: raw1, difficulty: s.level } : human(s.playerNames[1], ctx.query.profileAt(1));
    const humans = [side0, side1].filter(p => p.kind === 'human');
    const policy = { showLevel: visibleFeatures(s).progression, showIdentity: showLocalIdentity(s.mode, humans.map(p => p.kind === 'human' && (p.level !== null))) };
    const n0 = participantLabel(side0, policy), n1 = participantLabel(side1, policy);
    const aria = (p: Participant): string => ` role="img" aria-label="${esc(accessibleParticipantLabel(p, policy))}"`;
    const aria0 = aria(side0), aria1 = aria(side1);
    const c0 = tn0 ? COLORS[tn0.a.color][0] : ctx.query.blobColor(0), c1 = tn0 ? COLORS[tn0.b.color][0] : ctx.query.blobColor(1);
    $('m-vs').innerHTML = `<i style="color:${c0}"${aria0}>${esc(n0)}</i> vs <em style="color:${c1}"${aria1}>${esc(n1)}</em><small>${t(locked ? 'menu.setup.headerPause' : 'menu.setup.header')}</small>`;
    $('m-play').textContent = t(locked ? 'menu.setup.resume' : 'menu.setup.kickoff');
    // Eigener Modus (Lokal Coop und Bot)
    const custom = s.custom;
    const cu = (two || s.mode === 'bot') && !tn0;
    $('r-rules').style.display = cu ? '' : 'none';
    chips($('c-rules'), [{ value: false, label: t('menu.setup.standard') }, { value: true, label: t('menu.setup.custom') }], custom.on, v => custom.on = v, locked);
    const cuOn = cu && custom.on;
    document.querySelectorAll<HTMLElement>('#m-step2 .row.cu').forEach(r => r.style.display = cuOn ? '' : 'none');
    $('r-sets').style.display = cuOn ? 'none' : ''; $('r-speed').style.display = cuOn ? 'none' : '';
    if (cuOn) {
      chips($('cu-speed'), labeled(CC.speed, [t('menu.setup.speed.0'), t('menu.setup.speed.1'), t('menu.setup.speed.2'), t('menu.setup.speed.3')]), custom.speed, v => custom.speed = v, locked);
      chips($('cu-sets'), labeled(CC.sets, [t('menu.setup.oneSet'), t('menu.setup.bo3'), t('menu.setup.bo5')]), custom.sets, v => custom.sets = v, locked);
      chips($('cu-points'), CC.points.map(n => ({ value: n, label: t('menu.setup.to', { n }) })), custom.points, v => custom.points = v, locked);
      chips($('cu-deuce'), labeled(CC.deuce, [t('menu.setup.lead.margin', { n: DEUCE_MARGIN }), t('menu.setup.lead.any')]), custom.deuce, v => custom.deuce = v, locked);
      chips($('cu-grav'), labeled(CC.gravity, [t('menu.setup.gravity.normal'), t('menu.setup.gravity.moon'), t('menu.setup.gravity.jupiter')]), custom.gravity, v => custom.gravity = v, locked);
      chips($('cu-ball'), labeled(CC.ball, [t('menu.setup.ball.normal'), t('menu.setup.ball.huge'), t('menu.setup.ball.mini')]), custom.ball, v => custom.ball = v, locked);
      chips($('cu-touch'), labeled(CC.touches, ['1', '2', '3', '∞']), custom.touches, v => custom.touches = v, locked);
    }
    chips($('c-sets'), [{ value: 1, label: t('menu.setup.oneSet') }, { value: 3, label: t('menu.setup.bo3') }, { value: 5, label: t('menu.setup.bo5') }], s.setsMode, v => s.setsMode = v, locked);
    chips($('c-speed'), [{ value: false, label: t('menu.setup.speedNormal') }, { value: true, label: t('menu.setup.speedTurbo') }], s.turbo, v => s.turbo = v, locked);
    $('r-diff').style.display = two ? 'none' : '';
    chips($('c-diff'), DIFF.map((_d, i) => ({ value: i, label: t(`menu.diff.${i}` as TextKey) })), s.level, v => s.level = v, locked);
    // Eingabe-Zeilen: nur im Turnier-Match (im Coop stecken sie in den Slots, vs Bot in den Profil-Einstellungen)
    const inputChoice = s.mode !== 'bot' && !botsM && (!two || !!(s.mode === 'tournament' && s.tour.cur));
    $('m-input').style.display = inputChoice ? '' : 'none';
    const tn = s.mode === 'tournament' && s.tour.cur;
    $('m-names').style.display = (s.mode === 'bot' || botsM || tn || two) ? 'none' : '';   // vs Bot: Gerät und Spieler kommen aus Profil/Einstellungen
    const coop = two && !tn;
    const pr = [s.mode === 'bot' ? s.profile : null, null];
    if (s.mode === 'bot' && s.profile) { s.playerNames[0] = s.profile.name; s.playerColor = s.profile.color; }   // Gerät nur beim Moduswechsel/Profiländerung übernehmen
    // Solo: eine Spieler-Zeile (Profil oder Name)
    const p0 = pr[0];
    $('r-prof1').hidden = coop || botsM || !p0; $('r-name1').hidden = coop || botsM || !!p0;
    $('r-prof2').hidden = true; $('r-name2').hidden = true;
    $('l-prof1').textContent = t('menu.player'); $('l-name1').textContent = t('menu.player');
    if (p0) $('pf-chip1').innerHTML = `<i class="dot" style="background:${COLORS[p0.color][0]}"></i>👤 ${esc(p0.name)} ${flagOf(p0.country)}`;
    $('pf-edit1').hidden = p0 !== s.profile; $('pf-detach1').hidden = true;
    if (document.activeElement !== $('n-name1')) input('n-name1').value = s.playerNames[0];
    chips($('pf-pick1'), [], null, () => {});
    // Lokal Coop: zwei Slots nebeneinander
    $('m-slots').hidden = !coop;
    const pool = ownedColors(ctx.session.profile);   // local rows offer only the host profile's colours
    if (coop) {
      const box = $('m-slots'); box.innerHTML = '';
      for (let i = 0; i < 2; i++) {
        const p = ctx.query.profileAt(i), side = i as 0 | 1;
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
          devOpts: deviceOptions(ctx, i), device: s.devs[i],
          onDevice: v => { if (canAssignInput(v, s.devs[1 - i], inputEnv())) s.devs[i] = v; }
        }));
      }
    }
    const useProf = !!pr[0], useProf1 = false;
    $('l-dev1').textContent = tn ? tn.a.name : two ? s.playerNames[0] : t('screens.common.input');
    $('r-dev2').querySelector('.rl')!.textContent = tn ? tn.b.name : s.playerNames[1];
    $('l-col1').textContent = two ? s.playerNames[0] : botsM ? n0 : t('menu.you');
    $('l-col2').textContent = two ? s.playerNames[1] : bot1 ? n1 : 'Bot';
    $('r-dev2').style.display = two ? '' : 'none';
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
    $('c-col1').parentElement!.style.display = (tn || useProf || botsM) ? 'none' : '';          // Zeile Spieler 1
    $('c-col2').parentElement!.style.display = (tn || s.mode === 'bot' || botsM || useProf1) ? 'none' : '';     // Zeile Spieler 2 / Bot
    $('c-col1').parentElement!.parentElement!.style.display = (tn || s.mode === 'bot' || botsM || two) ? 'none' : '';   // ganzer Farben-Abschnitt (Coop: in den Slots)
    $('m-step2').style.display = '';
    chips($('c-col1'), colorOptions(pool, s.botColorChoice), s.playerColor, v => { s.playerColor = v; a.applyColors(false); });
    chips($('c-col2'), colorOptions(pool, s.playerColor), s.botColorChoice, v => { s.botColorChoice = v; a.applyColors(false); });
    const conflict = two && (!locked || s.mode === '2p') ? inputConflict(s.devs, inputEnv()) : null;
    // Keep the explanation next to the controls inside the scrolling setup, including local slots.
    (coop ? $('m-slots') : $('m-input')).after($('m-input-conflict'));
    (coop ? $('m-slots') : $('m-input')).setAttribute('aria-describedby', 'm-input-conflict');
    $('m-input-conflict').hidden = !conflict;
    $('m-input-conflict').textContent = conflict ? t(`screens.input.conflict.${conflict}`) : '';
    ($('m-play') as HTMLButtonElement).disabled = !!conflict;
    ($('m-back') as HTMLElement).hidden = false; $('m-play').hidden = false;
  }

  $('m-back').addEventListener('click', () => { if (ctx.query.phase === 'paused') { ctx.router.show('m-pause'); replay($('m-pause'), true); } else { ctx.router.show('m-sub'); replay($('m-sub'), true); } });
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
