import type { UiContext } from '../context';
import type { HiddenHost, ScreenDef } from '../router';
import type { Match } from '../../tournament/model';
import { isEliminated, nextMatch as upcomingMatch, podium, roundName } from '../../tournament/bracket';
import { nextMatch, startRun } from '../../tournament/run';
import { mathRng } from '../../sim/rng';
import { COLORS } from '../../data/colors';
import { $, esc, replay } from '../dom';
import { menuBtn } from '../context';
import { chips } from '../components/chips';
import { flagOf } from '../components/slot';
import { insertBefore, type ScreenHandle } from './types';
import { DEV_LABEL } from '../labels';
import { tourDeviceChoices } from '../tournament-devices';
import { effectivePairing } from '../../profile/player-slots';
import { onDevicePick } from '../components/device-options';

const HTML = `<div id="tour" class="hidden">
  <button class="back btn" id="t-abort">✕ Abbrechen</button>
  <div class="vs head fly" id="t-title"></div>
  <div class="setup fly d1">
    <div id="t-podium"></div>
    <div id="t-next"></div>
    <div id="t-bracket"></div>
    <div id="t-statsbox"></div>
  </div>
  <button class="go fly d2" id="t-go">SPIEL STARTEN</button>
</div>`;

/** Overlay (CSS class `hidden`, not the hidden attribute): app.js registers `host` with the router. */
export const TOURNAMENT_OVERLAY_DEF: ScreenDef = { id: 'tour', group: 'overlay', primary: 't-go' };

export interface TournamentOverlayHandle extends ScreenHandle {
  host: HiddenHost;
  /** Shows the overlay and renders the bracket (game-state reset happens in app.js beforehand). */
  show(): void;
}

export function mountTournamentOverlay(ctx: UiContext): TournamentOverlayHandle {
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
      (m.score ? `<div style="text-align:right;font-size:12px;opacity:.7">${esc(m.score)}</div>` : '') + `</div>`;
  }
  function renderTournament(): void {
    const R = tour.rounds.length, nm = upcomingMatch(tour);
    let html = '';
    tour.rounds.forEach((rd, r) => { html += `<div class="round"><h4>${roundName(r, R)}</h4>` + rd.map(m => matchHtml(m, m === nm)).join('') + '</div>'; });
    if (tour.third) html += `<div class="round"><h4>Platz 3</h4>${matchHtml(tour.third, tour.third === nm)}</div>`;
    if (tour.format === 'double') {
      html += tour.gf.map((g, i) => `<div class="round"><h4>${i === 0 ? 'Grand Final' : 'Entscheidung'}</h4>${matchHtml(g, g === nm)}</div>`).join('');
      html = `<div class="tlabel">Gewinner-Bracket</div><div class="bracket">${html}</div><div class="tlabel">Verlierer-Bracket · zweite Chance</div><div class="bracket">` +
        tour.lb.map((rd, r) => `<div class="round"><h4>Runde ${r + 1}</h4>` + rd.map(m => matchHtml(m, m === nm)).join('') + '</div>').join('') + '</div>';
      $('t-bracket').className = ''; $('t-bracket').innerHTML = html;
    } else { $('t-bracket').className = 'bracket'; $('t-bracket').innerHTML = html; }
    const out = tour.players.map((_p, i) => i).filter(i => isEliminated(tour, i));
    const played = tour.players.reduce((x, p) => x + p.stats.games, 0) / 2;
    $('t-podium').innerHTML = ''; $('t-statsbox').innerHTML = '';
    const go = $('t-go') as HTMLButtonElement, abort = $('t-abort') as HTMLButtonElement;
    go.onclick = null; abort.onclick = null;
    if (tour.stage === 'done') {
      $('t-title').innerHTML = `Turnier beendet<small>${tour.players.length} Spieler · ${Math.round(played)} Spiele</small>`;
      const { first, second, third } = podium(tour);
      const pod = (pid: number | null, place: number) => pid === null || pid === undefined ? '' : `<div class="pod p${place}"><div class="place">${place}.</div><div><i class="dot" style="background:${COLORS[tour.players[pid].color][0]}"></i>${esc(tour.players[pid].name)}</div></div>`;
      $('t-podium').innerHTML = `<div class="podium">${pod(second, 2)}${pod(first, 1)}${pod(third, 3)}</div>`;
      const rank = (p: (typeof tour.players)[number]) => p === tour.players[first!] ? 0 : p === tour.players[second!] ? 1 : (third !== null && p === tour.players[third]) ? 2 : 3;
      const rows = tour.players.map(p => p).sort((x, y) => rank(x) - rank(y) || y.stats.wins - x.stats.wins || y.stats.points - x.stats.points);
      $('t-statsbox').innerHTML = `<div class="tcard"><div class="tlabel">Statistik</div><table class="stats"><tr><th>Spieler</th><th>Spiele</th><th>Siege</th><th>Punkte</th><th>Ballkontakte</th><th>Schmetterbälle</th><th>Vierfach-Fehler</th></tr>` +
        rows.map(p => `<tr><td><i class="dot" style="background:${COLORS[p.color][0]}"></i>${esc(p.name)}</td><td>${p.stats.games}</td><td>${p.stats.wins}</td><td>${p.stats.points}</td><td>${p.stats.touches}</td><td>${p.stats.smashes}</td><td>${p.stats.faults}</td></tr>`).join('') + '</table></div>';
      $('t-next').innerHTML = '';
      go.textContent = 'NEUES TURNIER'; go.title = 'Noch einmal mit denselben Spielern'; go.disabled = false;
      go.onclick = () => { startRun(tour, mathRng); renderTournament(); replay($('tour')); };
      abort.textContent = '← Hauptmenü'; abort.onclick = () => { ctx.router.hide('tour'); a.leaveTournament(); };
      return;
    }
    $('t-title').innerHTML = `Lokales Turnier<small>${nm ? esc(nm.label) : ''} · Spiel ${Math.round(played) + 1}</small>`;
    abort.textContent = '✕ Abbrechen'; abort.onclick = () => { ctx.router.hide('tour'); a.leaveTournament(); };
    if (tour.lastResult) {
      const lr = tour.lastResult;
      const elimTxt = isEliminated(tour, lr.loser) ? 'scheidet aus' : (tour.format === 'double' ? 'wechselt ins Verlierer-Bracket' : 'wird Vierter');
      $('t-next').innerHTML = `<div class="elims"><span class="elim">Letztes Spiel: <b>${esc(tour.players[lr.winner].name)}</b> gewinnt ${esc(lr.m.score)} – <b>${esc(tour.players[lr.loser].name)}</b> ${elimTxt}.</span></div>`;
    } else $('t-next').innerHTML = '';
    if (out.length) $('t-next').innerHTML += `<div class="elims"><span class="elim">Ausgeschieden: ${out.map(pid => esc(tour.players[pid].name)).join(', ')}</span></div>`;
    if (nm) {
      const side = (pid: number | null | undefined, idx: number) => {
        const p = tour.players[pid as number];
        const pr = ctx.query.profileById(p.profileId);
        return `<div class="mini"><div class="pfchip"><i class="dot" style="background:${COLORS[p.color][0]}"></i>${pr ? '👤 ' : ''}${esc(p.name)}${pr ? ' ' + flagOf(pr.country) : ''}</div><div class="sl">Eingabe · ${idx === 0 ? 'links' : 'rechts'}</div><div class="chips" id="t-dev-${idx}"></div></div>`;
      };
      $('t-next').innerHTML += `<div class="tcard"><div class="tlabel">Nächstes Spiel · ${esc(nm.label)}</div><div class="vsrow">${side(nm.a, 0)}<div class="vsbig">VS</div>${side(nm.b, 1)}</div></div>`;
      const shown = effectivePairing(tour.players[nm.a as number].device, tour.players[nm.b as number].device, ctx.query.tiltDenied);
      [nm.a, nm.b].forEach((pid, idx) => {
        const p = tour.players[pid as number];
        chips($('t-dev-' + idx), tourDeviceChoices(ctx).map(d => ({ value: d, label: DEV_LABEL[d] })), shown[idx], onDevicePick(ctx, v => { p.device = v; const o = tour.players[(idx === 0 ? nm.b : nm.a) as number]; if (v === 'tilt' && o.device === 'tilt') o.device = 'touch'; renderTournament(); }));
      });
      go.textContent = 'SPIEL STARTEN'; go.title = ''; go.disabled = false;
      go.onclick = () => { nextMatch(tour); ctx.router.hide('tour'); menuBtn.classList.remove('hidden'); a.newGame(); };
    }
  }
  function show(): void { ctx.router.show('tour'); renderTournament(); replay($('tour')); }
  return { el, def: TOURNAMENT_OVERLAY_DEF, host, render: renderTournament, show };
}
