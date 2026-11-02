import type { OnlineFailure, OnlineView, UiContext } from '../context';
import type { ScreenDef } from '../router';
import { t } from '../../i18n';
import { effDeuce, effSets, effTarget, customOn, type RuleInputs } from '../../config/rules';
import { COLORS } from '../../data/colors';
import { $, esc, replay } from '../dom';
import { applyI18n } from '../i18n-dom';
import { insertScreen, type ScreenHandle } from './types';

/** What a failed connection says; follows the active language. */
export const onlineErrorText = (f: OnlineFailure): string => t(`online.err.${f}`);

/** The host's rules as the read-only labels the guest sees. */
export function ruleLabels(r: RuleInputs): string[] {
  const n = effSets(r), sets = n === 1 ? t('menu.setup.oneSet') : t('online.rule.bestOf', { n });
  if (!customOn(r)) return [t(r.turbo ? 'online.rule.turbo' : 'online.rule.normal'), sets];
  const c = r.custom;
  return [
    t('online.rule.custom'), t('online.rule.speed', { n: c.speed }), sets, t('menu.setup.to', { n: effTarget(r) }),
    t(effDeuce(r) ? 'online.rule.leadOn' : 'online.rule.leadOff'),
    t('online.rule.gravity', { n: c.gravity }), t('online.rule.ball', { n: c.ball }), t('online.rule.touches', { n: c.touches >= 99 ? '∞' : c.touches }),
  ];
}

/** "Direct on the LAN" when the candidate pair is on the local network (`host`), otherwise "Over the internet"; null while unknown. */
export function linkLabel(pairType: string | null): string | null {
  if (pairType === null || pairType === 'unknown') return null;
  return t(pairType === 'host' ? 'online.link.lan' : 'online.link.net');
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
      return { ...base, title: onlineErrorText(error), canReload: error === 'version' };
    }
    case 'waiting':
      if (conn.quick) return { ...base, title: t('online.status.searching') };
      return { ...base, title: t('online.status.waiting'), detail: t(conn.code ? 'online.status.shareCode' : 'online.status.creating'), code: conn.code || null };
    case 'connecting':
      return { ...base, title: t('online.status.connecting'), detail: host || conn.quick ? '' : t('online.status.room', { code: conn.code }) };
    case 'found':
      return {
        ...base, title: t('online.status.found'),
        detail: host || conn.quick ? '' : t('online.status.waitStart', { name: v.cosmetics[0].name }),
        code: host && !conn.quick ? conn.code || null : null,
        players: v.cosmetics.map(c => ({ name: c.name, color: c.color })),
        rules: ruleLabels(v.rules), link: linkLabel(conn.pairType), canStart: host && !conn.quick,
      };
    default:
      return base;
  }
}

const HTML = `<div id="m-online-status" hidden>
    <button class="back btn" id="os-back" data-i18n="menu.back"></button>
    <div class="screentitle head" data-i18n="online.title"></div>
    <div class="olwrap fly d1">
      <div class="olcard">
        <div class="ostitle" id="os-title" role="status"></div>
        <div class="osdetail" id="os-detail"></div>
        <div class="oscode" id="os-code" hidden></div>
        <div class="osplayers" id="os-players" hidden></div>
        <div class="osrules" id="os-rules" hidden></div>
        <div class="oslink" id="os-link" hidden></div>
        <button class="go" id="os-start" data-i18n="menu.setup.kickoff" hidden></button>
        <button class="go" id="os-reload" data-i18n="online.status.reload" hidden></button>
      </div>
    </div>
  </div>`;

export const ONLINE_STATUS_DEF: ScreenDef = { id: 'm-online-status', group: 'menu', primary: 'os-back' };

/** Waiting, connecting, "Match found" with both looks and the host's rules, and the errors. Reads `query.online`, writes nothing. */
export function mountOnlineStatus(root: HTMLElement, ctx: UiContext): ScreenHandle {
  const el = insertScreen(root, ONLINE_STATUS_DEF.id, HTML);
  applyI18n(el);
  const set = (id: string, text: string | null, html = false): void => {
    const n = $(id); n.hidden = !text;
    if (html) n.innerHTML = text ?? ''; else n.textContent = text ?? '';
  };
  function render(): void {
    const m = statusModel(ctx.query.online);
    set('os-title', m.title);
    set('os-detail', m.detail);
    set('os-code', m.code);
    set('os-players', m.players.length ? m.players.map((p, i) => `<span class="osp" style="color:${COLORS[p.color as keyof typeof COLORS]?.[0] ?? '#8e9aa8'}">${esc(p.name)}</span>${i === 0 ? ` <small>${esc(t('online.status.vs'))}</small> ` : ''}`).join('') : null, true);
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
