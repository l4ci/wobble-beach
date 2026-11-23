import type { DevicePorts, SessionQuery, SessionView, UiActions } from '../context';
import type { HiddenHost, ScreenDef, ScreenRouter } from '../router';
import type { Match } from '../../tournament/model';
import { isEliminated, nextMatch as upcomingMatch, podium, relabel, roundName } from '../../tournament/bracket';
import { nextMatch, startRun } from '../../tournament/run';
import { mathRng } from '../../sim/rng';
import { COLORS } from '../../data/colors';
import { $, esc, replay } from '../dom';
import { menuBtn } from '../device';
import { flagOf } from '../components/slot';
import { personIcon } from '../components/participant-mark';
import { insertBefore, type ScreenHandle } from './types';
import { tourDeviceOptions } from '../tournament-devices';
import { effectivePairing, inputConflict } from '../../profile/player-slots';
import { deviceSelectionChips } from '../components/input-selection';
import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';

const HTML = `<div id="tour" class="hidden">
  <button class="back btn" id="t-abort"></button>
  <div class="vs head fly" id="t-title"></div>
  <div class="setup fly d1">
    <div id="t-podium"></div>
    <div id="t-next"></div>
    <div id="t-input-conflict" role="status" aria-live="polite"></div>
    <div id="t-bracket"></div>
    <div id="t-statsbox"></div>
  </div>
  <button class="go fly d2" id="t-go"></button>
</div>`;

/** Overlay (CSS class `hidden`, not the hidden attribute): app.js registers `host` with the router. */
export const TOURNAMENT_OVERLAY_DEF: ScreenDef = { id: 'tour', group: 'overlay', primary: 't-go' };

export interface TournamentOverlayHandle extends ScreenHandle {
  host: HiddenHost;
  /** Shows the overlay and renders the bracket (game-state reset happens in app.js beforehand). */
  show(): void;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface TournamentOverlayPorts extends DevicePorts {
  router: Pick<ScreenRouter, 'show' | 'hide'>;
  actions: Pick<UiActions, 'leaveTournament' | 'newGame' | 'requestTilt' | 'saveSettings'>;
  query: Pick<SessionQuery, 'profileById' | 'tiltDenied'>;
  session: SessionView;
}

export function mountTournamentOverlay(ctx: TournamentOverlayPorts): TournamentOverlayHandle {
  const el = insertBefore('version', TOURNAMENT_OVERLAY_DEF.id, HTML);
  const s = ctx.session, tour = s.tour, a = ctx.actions;
  const host: HiddenHost = {
    get hidden() { return el.classList.contains('hidden'); },
    set hidden(v) { el.classList.toggle('hidden', v); },
  };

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
  function renderTournament(): void {
    relabel(tour);   // Rundennamen in der aktiven Sprache
    const R = tour.rounds.length, nm = upcomingMatch(tour);
    let html = '';
    tour.rounds.forEach((rd, r) => { html += `<div class="round"><h4>${roundName(r, R)}</h4>` + rd.map(m => matchHtml(m, m === nm)).join('') + '</div>'; });
    if (tour.third) html += `<div class="round"><h4>${t('menu.tour.thirdHead')}</h4>${matchHtml(tour.third, tour.third === nm)}</div>`;
    if (tour.format === 'double') {
      html += tour.gf.map((g, i) => `<div class="round"><h4>${t(i === 0 ? 'menu.tour.grandFinal' : 'menu.tour.deciderHead')}</h4>${matchHtml(g, g === nm)}</div>`).join('');
      html = `<div class="tlabel">${t('menu.tour.winnersBracket')}</div><div class="bracket">${html}</div><div class="tlabel">${t('menu.tour.losersBracket')}</div><div class="bracket">` +
        tour.lb.map((rd, r) => `<div class="round"><h4>${t('tour.round.n', { n: r + 1 })}</h4>` + rd.map(m => matchHtml(m, m === nm)).join('') + '</div>').join('') + '</div>';
      $('t-bracket').className = ''; $('t-bracket').innerHTML = html;
    } else { $('t-bracket').className = 'bracket'; $('t-bracket').innerHTML = html; }
    const out = tour.players.map((_p, i) => i).filter(i => isEliminated(tour, i));
    const played = tour.players.reduce((x, p) => x + p.stats.games, 0) / 2;
    $('t-podium').innerHTML = ''; $('t-statsbox').innerHTML = '';
    const go = $<HTMLButtonElement>('t-go'), abort = $<HTMLButtonElement>('t-abort');
    go.onclick = null; abort.onclick = null; go.disabled = true;
    $('t-input-conflict').textContent = '';
    if (tour.stage === 'done') {
      $('t-title').innerHTML = `${t('menu.tour.done')}<small>${t('menu.tour.doneSub', { n: tour.players.length, games: Math.round(played) })}</small>`;
      const { first, second, third } = podium(tour);
      const pod = (pid: number | null, place: number) => pid === null || pid === undefined ? '' : `<div class="pod p${place}"><div class="place">${place}.</div><div><i class="dot" style="background:${COLORS[tour.players[pid].color][0]}"></i>${esc(tour.players[pid].name)}</div></div>`;
      $('t-podium').innerHTML = `<div class="podium">${pod(second, 2)}${pod(first, 1)}${pod(third, 3)}</div>`;
      const rank = (p: (typeof tour.players)[number]) => p === tour.players[first!] ? 0 : p === tour.players[second!] ? 1 : (third !== null && p === tour.players[third]) ? 2 : 3;
      const rows = tour.players.map(p => p).sort((x, y) => rank(x) - rank(y) || y.stats.wins - x.stats.wins || y.stats.points - x.stats.points);
      $('t-statsbox').innerHTML = `<div class="tcard"><div class="tlabel">${t('menu.tour.stats')}</div><div class="statscroll"><table class="stats"><tr><th>${t('menu.tour.col.player')}</th><th>${t('menu.tour.col.games')}</th><th>${t('menu.tour.col.wins')}</th><th>${t('menu.tour.col.points')}</th><th>${t('menu.tour.col.touches')}</th><th>${t('menu.tour.col.smashes')}</th><th>${t('menu.tour.col.faults')}</th></tr>` +
        rows.map(p => `<tr><td><i class="dot" style="background:${COLORS[p.color][0]}"></i>${esc(p.name)}</td><td>${p.stats.games}</td><td>${p.stats.wins}</td><td>${p.stats.points}</td><td>${p.stats.touches}</td><td>${p.stats.smashes}</td><td>${p.stats.faults}</td></tr>`).join('') + '</table></div></div>';
      $('t-next').innerHTML = '';
      go.textContent = t('menu.tour.again'); go.title = t('menu.tour.againTitle'); go.disabled = false;
      go.onclick = () => { startRun(tour, mathRng); renderTournament(); replay($('tour')); };
      abort.textContent = t('menu.tour.toMenu'); abort.onclick = () => { ctx.router.hide('tour'); a.leaveTournament(); };
      return;
    }
    $('t-title').innerHTML = `${t('menu.tsetup.title')}<small>${t('menu.tour.nowSub', { label: nm ? esc(nm.label) : '', n: Math.round(played) + 1 })}</small>`;
    abort.textContent = t('menu.tour.abort'); abort.onclick = () => { ctx.router.hide('tour'); a.leaveTournament(); };
    if (tour.lastResult) {
      const lr = tour.lastResult;
      const elimTxt = t(isEliminated(tour, lr.loser) ? 'menu.tour.fate.out' : (tour.format === 'double' ? 'menu.tour.fate.losers' : 'menu.tour.fate.fourth'));
      $('t-next').innerHTML = `<div class="elims"><span class="elim">${t('menu.tour.last', { winner: esc(tour.players[lr.winner].name), score: esc(lr.m.score), loser: esc(tour.players[lr.loser].name), fate: elimTxt })}</span></div>`;
    } else $('t-next').innerHTML = '';
    if (out.length) $('t-next').innerHTML += `<div class="elims"><span class="elim">${t('menu.tour.eliminated', { names: out.map(pid => esc(tour.players[pid].name)).join(', ') })}</span></div>`;
    if (nm) {
      const side = (pid: number | null | undefined, idx: number) => {
        const p = tour.players[pid as number];
        const pr = ctx.query.profileById(p.profileId);
        return `<div class="mini"><div class="pfchip"><i class="dot" style="background:${COLORS[p.color][0]}"></i>${pr ? personIcon() + ' ' : ''}${esc(p.name)}${pr ? ' ' + flagOf(pr.country) : ''}</div><div class="sl">${t('menu.tour.inputSide', { side: t(idx === 0 ? 'menu.tour.left' : 'menu.tour.right') })}</div><div class="chips" id="t-dev-${idx}"></div></div>`;
      };
      $('t-next').innerHTML += `<div class="tcard"><div class="tlabel">${t('menu.tour.next', { label: esc(nm.label) })}</div><div class="vsrow">${side(nm.a, 0)}<div class="vsbig">VS</div>${side(nm.b, 1)}</div></div>`;
      const shown = effectivePairing(tour.players[nm.a as number].device, tour.players[nm.b as number].device, ctx.query.tiltDenied);
      [nm.a, nm.b].forEach((pid, idx) => {
        const p = tour.players[pid as number];
        deviceSelectionChips($('t-dev-' + idx), ctx, tourDeviceOptions(ctx, shown[idx]), shown[idx],
          v => { p.device = v; a.saveSettings(); renderTournament(); },
          () => !host.hidden && upcomingMatch(tour) === nm && tour.players[pid as number] === p);
      });
      const conflict = inputConflict(shown, { ...ctx, gamepads: ctx.deviceEnv().gamepads });
      $('t-input-conflict').textContent = conflict ? t(`screens.input.conflict.${conflict}`) : '';
      go.textContent = t('menu.tour.startGame'); go.title = ''; go.disabled = conflict !== null;
      go.onclick = () => {
        const current = effectivePairing(tour.players[nm.a as number].device, tour.players[nm.b as number].device, ctx.query.tiltDenied);
        if (inputConflict(current, { ...ctx, gamepads: ctx.deviceEnv().gamepads })) { renderTournament(); return; }
        nextMatch(tour); ctx.router.hide('tour'); menuBtn.classList.remove('hidden'); a.newGame(); };
    }
  }
  applyI18n(el);
  $('t-go').textContent = t('menu.tour.startGame'); $('t-abort').textContent = t('menu.tour.abort');
  function show(): void { ctx.router.show('tour'); renderTournament(); replay($('tour')); }
  return { el, def: TOURNAMENT_OVERLAY_DEF, host, render: renderTournament, show };
}
