import type { OnlineFailure, OnlineView, UiContext } from '../context';
import type { ScreenDef } from '../router';
import { effDeuce, effSets, effTarget, customOn, type RuleInputs } from '../../config/rules';
import { COLORS } from '../../data/colors';
import { $, esc, replay } from '../dom';
import { insertScreen, type ScreenHandle } from './types';

export const ONLINE_ERRORS: Record<OnlineFailure, string> = {
  'not-found': 'Raum nicht gefunden',
  'full': 'Raum ist voll',
  'no-direct': 'Keine direkte Verbindung möglich',
  'version': 'Andere Version – Seite neu laden',
  'closed': 'Der Gegner hat die Verbindung beendet',
  'room-gone': 'Raum nicht mehr da',
  'other': 'Verbindung fehlgeschlagen',
};

/** The host's rules as the read-only labels the guest sees. */
export function ruleLabels(r: RuleInputs): string[] {
  const sets = effSets(r) === 1 ? '1 Satz' : `Best of ${effSets(r)}`;
  if (!customOn(r)) return [r.turbo ? 'Turbo' : 'Normal', sets];
  const c = r.custom;
  return ['Eigener Modus', `Tempo ×${c.speed}`, sets, `bis ${effTarget(r)}`, effDeuce(r) ? 'mit Vorsprung' : 'ohne Vorsprung', `Schwerkraft ×${c.gravity}`, `Ball ×${c.ball}`, `Berührungen ${c.touches >= 99 ? '∞' : c.touches}`];
}

/** "Direkt im LAN" when the candidate pair is on the local network (`host`), otherwise "Über das Netz"; null while unknown. */
export function linkLabel(pairType: string | null): string | null {
  if (pairType === null || pairType === 'unknown') return null;
  return pairType === 'host' ? 'Direkt im LAN' : 'Über das Netz';
}

export interface StatusModel {
  kind: 'idle' | 'waiting' | 'connecting' | 'found' | 'failed';
  title: string;
  detail: string;
  /** Room code to hand out (host, while waiting or found). */
  code: string | null;
  players: { name: string; color: string }[];
  rules: string[];
  link: string | null;
  canStart: boolean;
  canReload: boolean;
}

export function statusModel(v: OnlineView): StatusModel {
  const { conn } = v, host = conn.role === 'host';
  const base: StatusModel = { kind: conn.phase, title: '', detail: '', code: null, players: [], rules: [], link: null, canStart: false, canReload: false };
  switch (conn.phase) {
    case 'failed': {
      const error = conn.error ?? 'other';
      return { ...base, title: ONLINE_ERRORS[error], canReload: error === 'version' };
    }
    case 'waiting':
      return { ...base, title: 'Warte auf Gegner', detail: conn.code ? 'Gib diesen Code weiter:' : 'Raum wird erstellt …', code: conn.code || null };
    case 'connecting':
      return { ...base, title: 'Verbinde …', detail: host ? '' : `Raum ${conn.code}` };
    case 'found':
      return {
        ...base, title: 'Match gefunden',
        detail: host ? '' : `Warte auf den Start durch ${v.cosmetics[0].name}`,
        code: host ? conn.code || null : null,
        players: v.cosmetics.map(c => ({ name: c.name, color: c.color })),
        rules: ruleLabels(v.rules), link: linkLabel(conn.pairType), canStart: host,
      };
    default:
      return base;
  }
}

const HTML = `<div id="m-online-status" hidden>
    <button class="back btn" id="os-back">← Zurück</button>
    <div class="screentitle head">Online</div>
    <div class="olwrap fly d1">
      <div class="olcard">
        <div class="ostitle" id="os-title" role="status"></div>
        <div class="osdetail" id="os-detail"></div>
        <div class="oscode" id="os-code" hidden></div>
        <div class="osplayers" id="os-players" hidden></div>
        <div class="osrules" id="os-rules" hidden></div>
        <div class="oslink" id="os-link" hidden></div>
        <button class="go" id="os-start" hidden>ANPFIFF!</button>
        <button class="go" id="os-reload" hidden>NEU LADEN</button>
      </div>
    </div>
  </div>`;

export const ONLINE_STATUS_DEF: ScreenDef = { id: 'm-online-status', group: 'menu', primary: 'os-back' };

/** Waiting, connecting, "Match gefunden" with both looks and the host's rules, and the errors. Reads `query.online`, writes nothing. */
export function mountOnlineStatus(root: HTMLElement, ctx: UiContext): ScreenHandle {
  const el = insertScreen(root, ONLINE_STATUS_DEF.id, HTML);
  const set = (id: string, text: string | null, html = false): void => {
    const n = $(id); n.hidden = !text;
    if (html) n.innerHTML = text ?? ''; else n.textContent = text ?? '';
  };
  function render(): void {
    const m = statusModel(ctx.query.online);
    set('os-title', m.title);
    set('os-detail', m.detail);
    set('os-code', m.code);
    set('os-players', m.players.length ? m.players.map((p, i) => `<span class="osp" style="color:${COLORS[p.color as keyof typeof COLORS]?.[0] ?? '#8e9aa8'}">${esc(p.name)}</span>${i === 0 ? ' <small>vs</small> ' : ''}`).join('') : null, true);
    set('os-rules', m.rules.length ? m.rules.map(r => `<span class="pill">${esc(r)}</span>`).join('') : null, true);
    set('os-link', m.link);
    $('os-start').hidden = !m.canStart;
    $('os-reload').hidden = !m.canReload;
  }
  $('os-start').addEventListener('click', () => ctx.actions.online.start());
  $('os-reload').addEventListener('click', () => location.reload());
  $('os-back').addEventListener('click', () => {
    ctx.actions.online.leave();
    ctx.router.show('m-online'); ctx.screens.onlineLobby.render(); replay($('m-online'));
  });
  return { el, def: ONLINE_STATUS_DEF, render };
}
