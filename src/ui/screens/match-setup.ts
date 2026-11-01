import type { UiContext } from '../context';
import type { ScreenDef } from '../router';
import type { Device } from '../../storage/types';
import { DIFF } from '../../config/difficulty';
import { COLORS } from '../../data/colors';
import { randomName } from '../../data/names';
import { $, esc, replay } from '../dom';
import { chips } from '../components/chips';
import { ballOptions } from '../components/ball-options';
import { colorOptions } from '../components/color-options';
import { deviceOptions } from '../components/device-options';
import { renderSlot, flagOf } from '../components/slot';
import { insertScreen, type ScreenHandle } from './types';

const HTML = `<div id="m-step2" hidden>
    <button class="back btn" id="m-back">← Zurück</button>
    <button class="btn gear2" id="m-settings2" title="Einstellungen"><svg class="gear" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 2.5l1.6 2.6 3-.6 1 2.9 2.9 1-.6 3L22.5 12l-2.6 1.6.6 3-2.9 1-1 2.9-3-.6L12 21.5l-1.6-2.6-3 .6-1-2.9-2.9-1 .6-3L1.5 12l2.6-1.6-.6-3 2.9-1 1-2.9 3 .6z" fill="#ffd21f" stroke="#1d2340" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.2" fill="#fff" stroke="#1d2340" stroke-width="2"/></svg></button>
    <div class="vs head fly" id="m-vs"></div>
    <div class="setup fly d1">

      <div class="sect" id="m-game">
        <div class="label">Spiel</div>
        <div class="row" id="r-rules"><span class="rl">Regeln</span><span class="chips" id="c-rules"></span></div>
        <div class="row" id="r-sets"><span class="rl">Sätze</span><span class="chips" id="c-sets"></span></div>
        <div class="row" id="r-speed"><span class="rl">Tempo</span><span class="chips" id="c-speed"></span></div>
        <div class="row cu" id="r-cu-speed"><span class="rl">Tempo</span><span class="chips" id="cu-speed"></span></div>
        <div class="row cu" id="r-cu-sets"><span class="rl">Sätze</span><span class="chips" id="cu-sets"></span></div>
        <div class="row cu" id="r-cu-points"><span class="rl">Punkte</span><span class="chips" id="cu-points"></span></div>
        <div class="row cu" id="r-cu-deuce"><span class="rl">Vorsprung</span><span class="chips" id="cu-deuce"></span></div>
        <div class="row cu" id="r-cu-grav"><span class="rl">Schwerkraft</span><span class="chips" id="cu-grav"></span></div>
        <div class="row cu" id="r-cu-ball"><span class="rl">Ballgröße</span><span class="chips" id="cu-ball"></span></div>
        <div class="row cu" id="r-cu-touch"><span class="rl">Berührungen</span><span class="chips" id="cu-touch"></span></div>
        <div class="row"><span class="rl">Ball</span><span class="chips sw balls" id="c-ball"></span></div>
        <div class="row" id="r-diff"><span class="rl">Bot</span><span class="chips" id="c-diff"></span></div>
      </div>
      <div class="sect" id="m-names">
        <div class="label">Spieler</div>
        <div class="row" id="r-prof1"><span class="rl" id="l-prof1">Du</span><span class="pfchip" id="pf-chip1"></span><button class="chip" id="pf-edit1">Bearbeiten</button><button class="chip" id="pf-detach1">Profil lösen</button></div>
        <div class="row prow" id="r-name1" hidden><span class="rl" id="l-name1">P1</span><input id="n-name1" maxlength="18" spellcheck="false" placeholder="Name"><button class="chip" id="n-rnd1" title="Zufallsname">🎲</button><span class="chips" id="pf-pick1"></span></div>
        <div class="row" id="r-prof2" hidden><span class="rl" id="l-prof2">P2</span><span class="pfchip" id="pf-chip2"></span><button class="chip" id="pf-edit2">Bearbeiten</button><button class="chip" id="pf-detach2">Profil lösen</button></div>
        <div class="row prow" id="r-name2"><span class="rl" id="l-name2">P2</span><input id="n-name2" maxlength="18" placeholder="Name"><button class="chip" id="n-rnd2" title="Zufallsname">🎲</button><span class="chips" id="pf-pick2"></span></div>
      </div>
      <div class="slots" id="m-slots" hidden></div>
      <div class="sect" id="m-input">
        <div class="label">Eingabe</div>
        <div class="row"><span class="rl" id="l-dev1">Du</span><span class="chips" id="c-dev1"></span></div>
        <div class="row" id="r-dev2"><span class="rl">P2</span><span class="chips" id="c-dev2"></span></div>
      </div>
      <div class="sect">
        <div class="label">Farben</div>
        <div class="row"><span class="rl" id="l-col1">Du</span><span class="chips sw" id="c-col1"></span></div>
        <div class="row"><span class="rl" id="l-col2">Bot</span><span class="chips sw" id="c-col2"></span></div>
      </div>

    </div>
    <button class="go fly d2" id="m-play">ANPFIFF!</button>
    <button id="m-main" hidden>Hauptmenü</button>
    <button id="m-resume" hidden>Weiter</button>
  </div>`;

export const MATCH_SETUP_DEF: ScreenDef = { id: 'm-step2', group: 'menu', primary: 'm-play' };

/** Match-Setup (also the in-game "Match-Setup" from the pause menu, where rule rows are locked). */
export function mountMatchSetup(root: HTMLElement, ctx: UiContext): ScreenHandle {
  const el = insertScreen(root, MATCH_SETUP_DEF.id, HTML);
  const s = ctx.session, a = ctx.actions, hasFine = ctx.hasFine;
  const input = (id: string) => $(id) as HTMLInputElement;

  function renderStep2(): void {
    const two = s.twoHumans(), botsM = s.mode === 'bots', locked = s.menuMode === 'pause';
    const tn0 = s.mode === 'tournament' && s.tour.cur;
    if (two && !tn0) a.applyCoopProfiles();
    const n0 = tn0 ? tn0.a.name : (s.mode === 'bots' ? 'Bot 1' : (s.profile && s.mode === 'bot') ? s.profile.name : s.playerNames[0]);
    const n1 = tn0 ? tn0.b.name : s.mode === 'bot' ? 'Bot' : s.mode === 'bots' ? 'Bot 2' : s.playerNames[1];
    const c0 = tn0 ? COLORS[tn0.a.color][0] : s.blobColor(0), c1 = tn0 ? COLORS[tn0.b.color][0] : s.blobColor(1);
    $('m-vs').innerHTML = `<i style="color:${c0}">${esc(n0)}</i> vs <em style="color:${c1}">${esc(n1)}</em><small>${locked ? 'MATCH-SETUP · PAUSE' : 'MATCH-SETUP'}</small>`;
    $('m-play').textContent = locked ? 'WEITER' : 'ANPFIFF!';
    // Eigener Modus (nur Lokal Coop)
    const custom = s.custom;
    const cu = two && !tn0;
    $('r-rules').style.display = cu ? '' : 'none';
    chips($('c-rules'), [{ value: false, label: 'Standard' }, { value: true, label: '🛠 Eigener Modus' }], custom.on, v => custom.on = v, locked);
    const cuOn = cu && custom.on;
    document.querySelectorAll<HTMLElement>('#m-step2 .row.cu').forEach(r => r.style.display = cuOn ? '' : 'none');
    $('r-sets').style.display = cuOn ? 'none' : ''; $('r-speed').style.display = cuOn ? 'none' : '';
    if (cuOn) {
      chips($('cu-speed'), [{ value: 0.75, label: '🐢 Langsam' }, { value: 1, label: 'Normal' }, { value: 1.25, label: '⚡ Turbo' }, { value: 1.5, label: '🚀 Hyper' }], custom.speed, v => custom.speed = v, locked);
      chips($('cu-sets'), [{ value: 1, label: '1 Satz' }, { value: 3, label: 'Best of 3' }, { value: 5, label: 'Best of 5' }], custom.sets, v => custom.sets = v, locked);
      chips($('cu-points'), [5, 10, 15, 21, 25].map(n => ({ value: n, label: 'bis ' + n })), custom.points, v => custom.points = v, locked);
      chips($('cu-deuce'), [{ value: true, label: '2 Punkte Abstand' }, { value: false, label: 'Egal' }], custom.deuce, v => custom.deuce = v, locked);
      chips($('cu-grav'), [{ value: 1, label: 'Normal' }, { value: 0.55, label: '🌙 Mond' }, { value: 1.4, label: '🪐 Jupiter' }], custom.gravity, v => custom.gravity = v, locked);
      chips($('cu-ball'), [{ value: 1, label: 'Normal' }, { value: 1.6, label: '🏀 Riesig' }, { value: 0.7, label: '🫧 Mini' }], custom.ball, v => custom.ball = v, locked);
      chips($('cu-touch'), [{ value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' }, { value: 99, label: '∞' }], custom.touches, v => custom.touches = v, locked);
    }
    chips($('c-sets'), [{ value: 1, label: '1 Satz' }, { value: 3, label: 'Best of 3' }], s.setsMode, v => s.setSetsMode(v), locked);
    chips($('c-speed'), [{ value: false, label: 'Normal · bis 15' }, { value: true, label: '⚡ Turbo · bis 10' }], s.turbo, v => s.setTurbo(v), locked);
    chips($('c-ball'), ballOptions(ctx), s.ballChoice, a.applyBallChoice);   // auch im laufenden Spiel änderbar
    $('r-diff').style.display = two ? 'none' : '';
    chips($('c-diff'), DIFF.map((d, i) => ({ value: i, label: d.name })), s.level, v => s.setLevel(v), locked);
    // Eingabe-Zeilen: nur im Turnier-Match (im Coop stecken sie in den Slots, im Singleplayer in den Einstellungen)
    const inputChoice = two && hasFine && !!(s.mode === 'tournament' && s.tour.cur);
    $('m-input').style.display = inputChoice ? '' : 'none';
    const tn = s.mode === 'tournament' && s.tour.cur;
    $('m-names').style.display = (botsM || tn || two) ? 'none' : '';
    const coop = two && !tn;
    const pr = [s.mode === 'bot' ? s.profile : null, null];
    if (s.mode === 'bot' && s.profile) { s.playerNames[0] = s.profile.name; s.setPlayerColor(s.profile.color); }   // Gerät nur beim Moduswechsel/Profiländerung übernehmen
    // Solo: eine Spieler-Zeile (Profil oder Name)
    const p0 = pr[0];
    $('r-prof1').hidden = coop || botsM || !p0; $('r-name1').hidden = coop || botsM || !!p0;
    $('r-prof2').hidden = true; $('r-name2').hidden = true;
    $('l-prof1').textContent = 'Spieler'; $('l-name1').textContent = 'Spieler';
    if (p0) $('pf-chip1').innerHTML = `<i class="dot" style="background:${COLORS[p0.color][0]}"></i>👤 ${esc(p0.name)} ${flagOf(p0.country)}`;
    $('pf-edit1').hidden = p0 !== s.profile; $('pf-detach1').hidden = true;
    if (document.activeElement !== $('n-name1')) input('n-name1').value = s.playerNames[0];
    chips($('pf-pick1'), [], null, () => {});
    // Lokal Coop: zwei Slots nebeneinander
    $('m-slots').hidden = !coop;
    if (coop) {
      const box = $('m-slots'); box.innerHTML = '';
      for (let i = 0; i < 2; i++) {
        const p = s.profileAt(i);
        box.appendChild(renderSlot(ctx, {
          label: 'Spieler ' + (i + 1), profile: p,
          onEdit: p === s.profile ? () => a.showProfile('step2') : null,
          onDetach: () => { s.coopProf[i] = null; s.playerNames[i] = randomName(Math.random); if (i) s.setBotColorChoice('random'); else s.setPlayerColor('random'); a.applyColors(true); a.saveSettings(); renderStep2(); },
          name: s.playerNames[i], onName: v => { if (v) { s.playerNames[i] = v; a.saveSettings(); } }, onRnd: () => { s.playerNames[i] = randomName(Math.random); a.saveSettings(); renderStep2(); },
          colors: colorOptions(ctx, i ? s.playerColor : s.botColorChoice), color: i ? s.botColorChoice : s.playerColor,
          onColor: v => { if (i) s.setBotColorChoice(v as 'random'); else s.setPlayerColor(v as 'random'); a.applyColors(false); },
          profiles: s.profiles.filter(q => q.id !== s.coopProf[1 - i]),
          onAttach: v => {
            s.coopProf[i] = v; const q = s.profileById(v);
            if (q && (hasFine || q.device === 'touch' || q.device === 'auto')) s.devs[i] = q.device === 'auto' ? (hasFine ? (i === 0 ? 'wasd' : 'arrows') : 'touch') : q.device;
            if (s.devs[0] === s.devs[1] && s.devs[0] !== 'touch') s.devs[1 - i] = s.devs[i] === 'arrows' ? 'wasd' : 'arrows';
            a.applyCoopProfiles(); a.applyColors(false);
          },
          devOpts: hasFine ? deviceOptions(ctx, i) : undefined, device: s.devs[i],
          onDevice: v => { s.devs[i] = v as Device; if (s.devs[1 - i] === v && v !== 'touch') s.devs[1 - i] = v === 'arrows' ? 'wasd' : 'arrows'; }
        }));
      }
    }
    const useProf = !!pr[0], useProf1 = false;
    $('l-dev1').textContent = tn ? tn.a.name : two ? s.playerNames[0] : 'Eingabe';
    $('r-dev2').querySelector('.rl')!.textContent = tn ? tn.b.name : s.playerNames[1];
    $('l-col1').textContent = two ? s.playerNames[0] : botsM ? 'Bot 1' : 'Du';
    $('l-col2').textContent = two ? s.playerNames[1] : botsM ? 'Bot 2' : 'Bot';
    $('r-dev2').style.display = two ? '' : 'none';
    chips($('c-dev1'), deviceOptions(ctx, 0), s.devs[0], v => { s.devs[0] = v; if (two && s.devs[1] === v && v !== 'touch') s.devs[1] = v === 'arrows' ? 'wasd' : 'arrows'; if (tn) { s.tour.cur!.a.device = s.devs[0]; s.tour.cur!.b.device = s.devs[1]; } });
    chips($('c-dev2'), deviceOptions(ctx, 1), s.devs[1], v => { s.devs[1] = v; if (s.devs[0] === v && v !== 'touch') s.devs[0] = v === 'arrows' ? 'wasd' : 'arrows'; if (tn) { s.tour.cur!.a.device = s.devs[0]; s.tour.cur!.b.device = s.devs[1]; } });
    // Farben: Profilfarbe kommt aus dem Profil, Bots sind immer zufällig
    if (s.mode === 'bot' || botsM) s.setBotColorChoice('random');
    $('c-col1').parentElement!.style.display = (tn || useProf || botsM) ? 'none' : '';          // Zeile Spieler 1
    $('c-col2').parentElement!.style.display = (tn || s.mode === 'bot' || useProf1) ? 'none' : '';     // Zeile Spieler 2 / Bot
    $('c-col1').parentElement!.parentElement!.style.display = (tn || s.mode === 'bot' || two) ? 'none' : '';   // ganzer Farben-Abschnitt (Coop: in den Slots)
    $('m-step2').style.display = '';
    chips($('c-col1'), colorOptions(ctx, s.botColorChoice), s.playerColor, v => { s.setPlayerColor(v); a.applyColors(false); });
    chips($('c-col2'), colorOptions(ctx, s.playerColor), s.botColorChoice, v => { s.setBotColorChoice(v); a.applyColors(false); });
    ($('m-back') as HTMLElement).hidden = false; $('m-play').hidden = false;
  }

  $('m-back').addEventListener('click', () => { if (s.phase === 'paused') { ctx.router.show('m-pause'); replay($('m-pause')); } else ctx.router.show('m-sub'); });
  $('m-settings2').addEventListener('click', () => a.showSettings('step2'));
  $('m-play').addEventListener('click', () => a.startMatch());
  $('m-resume').addEventListener('click', () => a.resumeGame());
  $('m-main').addEventListener('click', () => a.toMainMenu());
  [1, 2].forEach(i => {
    $('pf-edit' + i).addEventListener('click', () => a.showProfile('step2'));
    $('pf-detach' + i).addEventListener('click', () => { s.coopProf[i - 1] = null; s.playerNames[i - 1] = randomName(Math.random); if (i === 2) s.setBotColorChoice('random'); else s.setPlayerColor('random'); a.applyColors(true); a.saveSettings(); renderStep2(); });
  });
  [1, 2].forEach(i => {
    $('n-name' + i).addEventListener('input', e => { s.playerNames[i - 1] = (e.target as HTMLInputElement).value.trim() || s.playerNames[i - 1]; a.saveSettings(); });
    $('n-name' + i).addEventListener('blur', () => { if (!input('n-name' + i).value.trim()) input('n-name' + i).value = s.playerNames[i - 1]; });
    $('n-rnd' + i).addEventListener('click', () => { s.playerNames[i - 1] = randomName(Math.random); input('n-name' + i).value = s.playerNames[i - 1]; a.saveSettings(); renderStep2(); });
  });

  const handle: ScreenHandle = { el, def: MATCH_SETUP_DEF, render: renderStep2 };
  ctx.screens.matchSetup = handle;
  return handle;
}
