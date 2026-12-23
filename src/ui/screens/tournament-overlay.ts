import { screenDef } from './defs';
import type { DevicePorts, SessionQuery, SessionView, UiActions, UiContext } from '../context';
import type { HiddenHost, ScreenDef, ScreenRouter } from '../router';
import type { Match, TourPlayer } from '../../tournament/model';
import { isEliminated, nextMatch as upcomingMatch, podium, relabel, roundName } from '../../tournament/bracket';
import { nextMatch, restartRun } from '../../tournament/run';
import { mathRng } from '../../sim/rng';
import { COLORS } from '../../data/colors';
import { defaultSkinRef } from '../../config/skin';
import { $, esc, replay } from '../dom';
import { menuBtn } from '../device';
import { flagOf } from '../components/slot';
import { personIcon } from '../components/participant-mark';
import { createPodium } from '../components/podium';
import { insertBefore, type ScreenHandle } from './types';
import { localCoopDeviceOptions } from '../components/device-options';
import { effectivePairing, inputConflict, padFallback } from '../../profile/player-slots';
import { deviceSelectionChips } from '../components/input-selection';
import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { boardHtml, setBoardTitle } from '../components/board';
import { customRulePills, rulePills } from '../components/rule-pills';
import { openConfirm, resetConfirmIdle, wireConfirm } from '../components/confirm';
import { rewardSound } from '../../audio/reward-sounds';

// The bracket board (#1204 T7, mockup section E): wide board on the game overlay host, no X (no neutral "go back" exists).
// Abbrechen sits in the footer start, which comes first in the DOM, so the first Tab stop and the focus order stay as before
// (Abbrechen, the device chips, Spiel starten). In a running tournament Abbrechen asks first (#1203 choice 6).
const HTML = boardHtml({
  id: 'tour', titleKey: 'menu.tsetup.title', size: 'wide',
  footStart: `<button id="t-abort" type="button"></button>
      <div id="t-abort-box" role="group" aria-labelledby="t-abort-text" hidden>
        <p id="t-abort-text" role="alert" data-i18n="menu.tour.abortAsk"></p>
        <button id="t-abort-cancel" type="button" data-i18n="screens.common.back"></button>
        <button id="t-abort-go" class="danger big" type="button" disabled data-i18n="menu.tour.abortGo"></button>
      </div>`,
  body: `<p class="hint" id="t-sub"></p>
      <div class="rule-pills" id="t-rule-pills" hidden></div>
      <div id="t-podium"></div>
      <div id="t-next"></div>
      <div id="t-input-conflict" role="status" aria-live="polite"></div>
      <div id="t-statsbox"></div>
      <div id="t-bracket"></div>`,
  foot: `<button id="t-go" class="primary big" type="button"></button>`,
});

/** Overlay: the CSS class `hidden` is its state (app/menu.ts and the specs read it), the attribute follows; app.js registers `host` with the router. */
export const TOURNAMENT_OVERLAY_DEF: ScreenDef = screenDef('tour');

export interface TournamentOverlayHandle extends ScreenHandle {
  host: HiddenHost;
  /** Shows the overlay and renders the bracket (game-state reset happens in app.js beforehand). */
  show(): void;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface TournamentOverlayPorts extends DevicePorts, Pick<UiContext, 'padClaim'> {
  router: Pick<ScreenRouter, 'show' | 'hide'>;
  actions: Pick<UiActions, 'leaveTournament' | 'newGame' | 'requestTilt' | 'saveSettings'>;
  query: Pick<SessionQuery, 'profileById' | 'tiltDenied' | 'features'>;
  session: SessionView;
}

export function mountTournamentOverlay(ctx: TournamentOverlayPorts): TournamentOverlayHandle {
  const el = insertBefore('version', TOURNAMENT_OVERLAY_DEF.id, HTML);
  const s = ctx.session, tour = s.tour, a = ctx.actions;
  const host: HiddenHost = {
    get hidden() { return el.classList.contains('hidden'); },
    set hidden(v) { el.classList.toggle('hidden', v); el.hidden = v; },
  };
  el.classList.add('hidden');
  const leave = (): void => { ctx.router.hide('tour'); a.leaveTournament(); };
  const asking = (): boolean => !$('t-abort-box').hidden;
  /** While the question is open, Spiel starten is gone from the footer and Enter cannot start the next game. */
  function syncAsk(): void {
    const go = $<HTMLButtonElement>('t-go');
    go.hidden = asking();
    if (asking()) go.disabled = true;
  }
  wireConfirm('t-abort', 'menu.tour.abortGo', leave, { box: 't-abort-box', onToggle: open => { if (open) syncAsk(); else renderTournament(); } });

  function pTag(pid: number | null | undefined, cls?: string): string {
    if (pid === null || pid === undefined) return `<span class="p tbd"><span>–</span></span>`;
    const p = tour.players[pid];
    return `<span class="p ${cls || ''}"><span><i class="dot" style="background:${COLORS[p.color][0]}"></i>${esc(p.name)}</span></span>`;
  }
  function matchHtml(m: Match, isNext: boolean): string {
    const cls = (pid: number | null | undefined) => (!m.done || m.winner === null) ? '' : (m.winner === pid ? 'win' : 'lose');
    return `<div class="match ${isNext ? 'next' : ''} ${m.done ? 'done' : ''}">${pTag(m.a, cls(m.a))}${pTag(m.b, cls(m.b))}` +
      (m.score ? `<div class="match-score">${esc(m.score)}</div>` : '') + `</div>`;
  }
  const showPodium = createPodium($('t-podium'));
  /** What a player wore in the matches (game/skins `localSkin`): the profile's outfit, the default look for a guest and in Purist mode. */
  const matchSkin = (p: TourPlayer) => (ctx.query.features.skins && ctx.query.profileById(p.profileId)?.skin) || defaultSkinRef();
  /** The finished run already played its tournament-win sound. */
  let cheered = false;
  function renderTournament(): void {
    relabel(tour);   // round names in the active language
    const R = tour.rounds.length, nm = upcomingMatch(tour);
    let html = '';
    tour.rounds.forEach((rd, r) => { html += `<div class="round"><h4>${roundName(r, R)}</h4>` + rd.map(m => matchHtml(m, m === nm)).join('') + '</div>'; });
    if (tour.third) html += `<div class="round"><h4>${t('menu.tour.thirdHead')}</h4>${matchHtml(tour.third, tour.third === nm)}</div>`;
    if (tour.format === 'double') {
      html += tour.gf.map((g, i) => `<div class="round"><h4>${t(i === 0 ? 'menu.tour.grandFinal' : 'menu.tour.deciderHead')}</h4>${matchHtml(g, g === nm)}</div>`).join('');
      html = `<div class="label">${t('menu.tour.winnersBracket')}</div><div class="bracket">${html}</div><div class="label">${t('menu.tour.losersBracket')}</div><div class="bracket">` +
        tour.lb.map((rd, r) => `<div class="round"><h4>${t('tour.round.n', { n: r + 1 })}</h4>` + rd.map(m => matchHtml(m, m === nm)).join('') + '</div>').join('') + '</div>';
    } else html = `<div class="label">${t('menu.tour.bracket')}</div><div class="bracket">${html}</div>`;
    $('t-bracket').innerHTML = html;
    // The rules this run plays by (#1667): the copy taken at its start, shown only for Custom.
    const rules = $('t-rule-pills');
    rules.hidden = !tour.rules.on;
    rules.innerHTML = tour.rules.on ? rulePills(customRulePills(tour.rules)) : '';
    const out = tour.players.map((_p, i) => i).filter(i => isEliminated(tour, i));
    const played = tour.players.reduce((x, p) => x + p.stats.games, 0) / 2;
    $('t-statsbox').innerHTML = '';
    const go = $<HTMLButtonElement>('t-go'), abort = $<HTMLButtonElement>('t-abort');
    go.onclick = null; abort.onclick = null; go.disabled = true; go.hidden = false;
    $('t-input-conflict').textContent = '';
    if (tour.stage !== 'done') cheered = false;
    else if (!cheered) { cheered = true; rewardSound('tournament'); }   // #2300: once per finished run, not per repaint
    if (tour.stage === 'done') {
      if (asking()) resetConfirmIdle('t-abort');
      setBoardTitle(el, t('menu.tour.done'));
      $('t-sub').textContent = t('menu.tour.doneSub', { n: tour.players.length, games: Math.round(played) });
      const { first, second, third } = podium(tour);
      const placed = [first, second, third].filter(pid => pid !== null).map(pid => tour.players[pid]);
      showPodium(placed.map(p => ({ name: p.name, fill: COLORS[p.color][0], skin: matchSkin(p) })), ctx.query.features.skins);
      const rank = (p: (typeof tour.players)[number]) => p === tour.players[first!] ? 0 : p === tour.players[second!] ? 1 : (third !== null && p === tour.players[third]) ? 2 : 3;
      const rows = tour.players.map(p => p).sort((x, y) => rank(x) - rank(y) || y.stats.wins - x.stats.wins || y.stats.points - x.stats.points);
      $('t-statsbox').innerHTML = `<div class="label">${t('menu.tour.stats')}</div><div class="statscroll"><table class="stats"><tr><th>${t('menu.tour.col.player')}</th><th>${t('menu.tour.col.games')}</th><th>${t('menu.tour.col.wins')}</th><th>${t('menu.tour.col.points')}</th><th>${t('menu.tour.col.touches')}</th><th>${t('menu.tour.col.smashes')}</th><th>${t('menu.tour.col.faults')}</th></tr>` +
        rows.map(p => `<tr><td><i class="dot" style="background:${COLORS[p.color][0]}"></i>${esc(p.name)}</td><td>${p.stats.games}</td><td>${p.stats.wins}</td><td>${p.stats.points}</td><td>${p.stats.touches}</td><td>${p.stats.smashes}</td><td>${p.stats.faults}</td></tr>`).join('') + '</table></div>';
      $('t-next').innerHTML = '';
      go.textContent = t('menu.tour.again'); go.title = t('menu.tour.againTitle'); go.disabled = false;
      go.onclick = () => { restartRun(tour, mathRng); renderTournament(); replay($('tour')); };
      abort.textContent = t('menu.tour.toMenu'); abort.onclick = leave;
      return;
    }
    showPodium([], false);
    setBoardTitle(el, t('menu.tsetup.title'));
    $('t-sub').textContent = t('menu.tour.nowSub', { label: nm ? nm.label : '', n: Math.round(played) + 1 });
    abort.textContent = t('menu.tour.abort'); abort.onclick = () => openConfirm('t-abort');
    if (tour.lastResult) {
      const lr = tour.lastResult;
      const elimTxt = t(isEliminated(tour, lr.loser) ? 'menu.tour.fate.out' : (tour.format === 'double' ? 'menu.tour.fate.losers' : 'menu.tour.fate.fourth'));
      $('t-next').innerHTML = `<p class="tnote">${t('menu.tour.last', { winner: esc(tour.players[lr.winner].name), score: esc(lr.m.score), loser: esc(tour.players[lr.loser].name), fate: elimTxt })}</p>`;
    } else $('t-next').innerHTML = '';
    if (out.length) $('t-next').innerHTML += `<p class="tnote">${t('menu.tour.eliminated', { names: out.map(pid => esc(tour.players[pid].name)).join(', ') })}</p>`;
    if (nm) {
      const side = (pid: number | null | undefined, idx: number) => {
        const p = tour.players[pid as number];
        const pr = ctx.query.profileById(p.profileId);
        return `<div class="mini"><div class="pl"><i class="dot" style="background:${COLORS[p.color][0]}"></i>${pr ? personIcon() : ''}<b>${esc(p.name)}</b>${pr ? ' ' + flagOf(pr.country) : ''}</div><div class="sl">${t('menu.tour.inputSide', { side: t(idx === 0 ? 'menu.tour.left' : 'menu.tour.right') })}</div><div class="chips" id="t-dev-${idx}"></div></div>`;
      };
      $('t-next').innerHTML += `<div class="label">${t('menu.tour.next', { label: esc(nm.label) })}</div><div class="vsrow">${side(nm.a, 0)}<div class="vsbig">VS</div>${side(nm.b, 1)}</div>`;
      const shown = effectivePairing(tour.players[nm.a as number].device, tour.players[nm.b as number].device, ctx.query.tiltDenied);
      [nm.a, nm.b].forEach((pid, idx) => {
        const p = tour.players[pid as number];
        deviceSelectionChips($('t-dev-' + idx), ctx, localCoopDeviceOptions(ctx, shown[idx]), shown[idx],
          v => { p.device = v; a.saveSettings(); renderTournament(); },
          () => !host.hidden && upcomingMatch(tour) === nm && tour.players[pid as number] === p);
      });
      // Every tournament match puts two people at this device: tilt on either side is the local co-op conflict.
      const inputEnv = () => ({ ...ctx, gamepads: ctx.deviceEnv().gamepads, localCoop: true });
      const conflict = inputConflict(padFallback(shown, ctx.padClaim.fallback(), inputEnv()).devices, inputEnv());
      $('t-input-conflict').textContent = conflict ? t(`screens.input.conflict.${conflict}`) : '';
      go.textContent = t('menu.tour.startGame'); go.title = ''; go.disabled = conflict !== null;
      go.onclick = () => {
        const current = effectivePairing(tour.players[nm.a as number].device, tour.players[nm.b as number].device, ctx.query.tiltDenied);
        if (inputConflict(padFallback(current, ctx.padClaim.fallback(), inputEnv()).devices, inputEnv())) { renderTournament(); return; }
        nextMatch(tour); ctx.router.hide('tour'); menuBtn.classList.remove('hidden'); a.newGame(); };
    }
    syncAsk();
  }
  applyI18n(el);
  $('t-go').textContent = t('menu.tour.startGame'); $('t-abort').textContent = t('menu.tour.abort');
  function show(): void { ctx.router.show('tour'); renderTournament(); replay($('tour')); }
  return { el, def: TOURNAMENT_OVERLAY_DEF, host, render: renderTournament, show };
}
