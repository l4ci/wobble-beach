import { sameEventPlaylist, weeklyEventAt, type WeeklyEventDescriptor } from '@wobble/shared/protocol';
import { eventRuleInputs } from '../../config/weekly-event';
import type { OnlineView } from '../../config/online-view';
import type { ScreenRouter } from '../router';
import type { ScreenRegistry, SessionQuery, SessionView, UiActions } from '../context';
import { $, replay } from '../dom';
import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { onlineErrorText, ruleLabels } from './online-status';
import type { ScreenHandle } from './types';
import { insertBefore } from './types';
import { createAwardPresenter } from '../components/award-presenter';
import type { AccountUi } from '../contracts/account';

export interface OnlineEndModel {
  playlist?: WeeklyEventDescriptor; visible: boolean; note: string; rematchLabel: string; rematchDisabled: boolean;
  /** The room under the code is gone: the way on is a new one. */ newRoom: boolean;
  /** After a ranked match the rematch button reads Nochmal Ranked and starts a new ranked search (#1425). */ rankedAgain: boolean;
}

/** What the end screen reads of the account port: absent without the account service. */
export type OnlineEndAccount = Pick<AccountUi, 'ready'> & { readonly view: Pick<AccountUi['view'], 'enabled' | 'session'> };

/** A new ranked search can start: accounts on, the lookup settled, someone signed in. Otherwise Ranked would end in `failed('signin')`. */
export function canRankAgain(account: OnlineEndAccount | undefined): boolean {
  return !!account?.view.enabled && account.ready && !!account.view.session;
}

/** The agreed AFK end: who was away, who won with which score, or why nothing counts. */
function afkNote(v: OnlineView): string {
  const e = v.afkEnd!;
  if (e.kind === 'unscored') return t(e.reason === 'untouched' ? 'online.end.afk.untouched' : 'online.end.afk.tie');
  const head = e.winner === v.side ? t('online.end.afk.win') : t('online.end.afk.lose', { name: v.cosmetics[e.winner].name });
  return `${head} ${t('online.end.afk.score', { sets: `${e.sets[0]}:${e.sets[1]}`, score: `${e.score[0]}:${e.score[1]}` })}`;
}

/**
 * The end-of-match overlay of an online match: after our ask the button waits, after the other side left it is locked.
 * `rankedReady`: a new ranked search can start (`canRankAgain`); after a ranked match it turns the locked Rematch into Nochmal Ranked.
 */
export function endModel(mode: string, v: OnlineView, now?: number, rankedReady = false): OnlineEndModel {
  const model = ordinaryEndModel(mode, v, rankedReady);
  if (!v.playlist) return model;
  const expired = now !== undefined && now >= v.playlist.endsAt;
  const playlist = expired ? weeklyEventAt(now) : v.playlist;
  model.playlist = playlist;
  model.note = [model.note, t(playlist.nameKey), ...ruleLabels(eventRuleInputs(playlist, 'online'))].filter(Boolean).join(' · ');
  if (expired && !v.conn.rematch.mine) model.rematchLabel = t('event.playNew');
  return model;
}

function ordinaryEndModel(mode: string, v: OnlineView, rankedReady: boolean): OnlineEndModel {
  const { rematch, error } = v.conn;
  const visible = mode === 'online' && v.phase === 'ended';
  const departure = v.departureEnd;
  const departureNote = departure ? `${t(departure.winner === v.side ? 'online.end.departure.win' : 'online.end.departure.lose')} ${t('online.end.departure.score', { sets: `${departure.sets[0]}:${departure.sets[1]}`, score: `${departure.score[0]}:${departure.score[1]}` })}` : '';
  const note = departureNote || (v.afkEnd ? afkNote(v) : v.message || (error ? onlineErrorText(error) : ''));
  // A ranked match is one pairing: no rematch (and no new room either, that would leave the queue behind); the way out stays.
  // Where a ranked search can start, the locked Rematch becomes Nochmal Ranked: a new search on the server, never the same opponent.
  if (v.conn.ranked) {
    const rankedNote = [note, t('online.end.rankedNote')].filter(Boolean).join(' · ');
    if (rankedReady) return { visible, note: rankedNote, rematchLabel: t('online.end.rankedAgain'), rematchDisabled: false, newRoom: false, rankedAgain: true };
    return { visible, note: rankedNote, rematchLabel: t('online.end.rematch'), rematchDisabled: true, newRoom: false, rankedAgain: false };
  }
  if (!v.connectionAlive || error) return { visible, note, rematchLabel: t('online.end.rematch'), rematchDisabled: true, newRoom: true, rankedAgain: false };
  if (rematch.mine) return { visible, note, rematchLabel: t('online.end.waiting'), rematchDisabled: true, newRoom: false, rankedAgain: false };
  return { visible, note, rematchLabel: t('online.end.rematch'), rematchDisabled: false, newRoom: false, rankedAgain: false };
}

const HTML = `<div id="online-end" hidden>
    <div class="onote" id="oe-note" hidden></div>
    <div class="awards"></div>
    <div class="plist">
      <button class="fly d1" id="oe-rematch"></button>
      <button class="fly d2" id="oe-newroom" data-i18n="online.end.newRoom" hidden></button>
      <button class="fly d2 dim" id="oe-leave" data-i18n="online.end.leave"></button>
    </div>
  </div>`;

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface OnlineEndPorts {
  router: Pick<ScreenRouter, 'show'>;
  actions: Pick<UiActions, 'exitToMenu' | 'online'>;
  query: Pick<SessionQuery, 'features' | 'online'>;
  screens: Pick<ScreenRegistry, 'onlineStatus'>;
  session: Pick<SessionView, 'mode' | 'lastAwards'>;
  /** Whether a new ranked search can start (Nochmal Ranked); absent without the account service. */
  account?: OnlineEndAccount;
}

/** Overlay over the canvas like game over (no router screen: the input keeps running); asks for a rematch, searches ranked again or leaves. */
export function mountOnlineEnd(ctx: OnlineEndPorts): ScreenHandle {
  const el = insertBefore('help', 'online-end', HTML);
  applyI18n(el);
  const presentAwards = createAwardPresenter(el);
  const rematch = el.querySelector<HTMLButtonElement>('#oe-rematch')!, note = el.querySelector<HTMLElement>('#oe-note')!;
  const newRoom = el.querySelector<HTMLButtonElement>('#oe-newroom')!;
  let shownPlaylist: WeeklyEventDescriptor | null = null;
  let activationPlaylist: WeeklyEventDescriptor | null | undefined;
  for (const button of [rematch, newRoom]) {
    button.addEventListener('pointerdown', () => { activationPlaylist = shownPlaylist; });
    button.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') activationPlaylist = shownPlaylist; });
  }
  const model = () => endModel(ctx.session.mode, ctx.query.online, ctx.actions.online.eventNow?.(), canRankAgain(ctx.account));
  function confirmed(m: OnlineEndModel): boolean {
    const consent = activationPlaylist === undefined ? shownPlaylist : activationPlaylist;
    activationPlaylist = undefined;
    return m.playlist ? consent !== null && sameEventPlaylist(m.playlist, consent) : consent === null;
  }
  function render(): void {
    const m = model();
    if (el.hidden === m.visible) el.hidden = !m.visible;
    if (!m.visible) return;
    shownPlaylist = m.playlist ?? null;
    el.classList.toggle('event-end', !!m.playlist);
    presentAwards(ctx.session.lastAwards, ctx.query.features.progression);
    if (note.textContent !== m.note) { note.textContent = m.note; note.hidden = !m.note; }
    if (rematch.textContent !== m.rematchLabel) rematch.textContent = m.rematchLabel;
    if (rematch.disabled !== m.rematchDisabled) rematch.disabled = m.rematchDisabled;
    rematch.hidden = m.newRoom;
    if (newRoom.hidden === m.newRoom) newRoom.hidden = !m.newRoom;
    const roomLabel = t(m.playlist && ctx.query.online.playlist && m.playlist.weekId !== ctx.query.online.playlist.weekId ? 'event.playNew' : 'online.end.newRoom');
    if (newRoom.textContent !== roomLabel) newRoom.textContent = roomLabel;
  }
  const showStatus = (): void => { ctx.router.show('m-online-status'); ctx.screens.onlineStatus.render(); replay($('m-online-status')); };
  rematch.addEventListener('click', () => {
    const m = model();
    if (!confirmed(m)) { render(); return; }
    if (m.rankedAgain) { searchRankedAgain(); return; }
    if (!m.rematchDisabled) { if (m.playlist) ctx.actions.online.rematch(m.playlist); else ctx.actions.online.rematch(); }
  });
  /** Nochmal Ranked: leaves this pairing and starts a new ranked search, as the lobby's Ranked does. */
  function searchRankedAgain(): void {
    ctx.actions.online.leave(); ctx.actions.exitToMenu();
    ctx.actions.online.ranked();
    showStatus();
  }
  newRoom.addEventListener('click', () => {
    const m = model();
    if (!confirmed(m)) { render(); return; }
    const rules = m.playlist ? eventRuleInputs(m.playlist, 'online') : ctx.query.online.rules;
    ctx.actions.online.leave(); ctx.actions.exitToMenu();
    if (m.playlist) ctx.actions.online.host({ ...rules, custom: { ...rules.custom } }, m.playlist);
    else ctx.actions.online.host({ ...rules, custom: { ...rules.custom } });
    showStatus();
  });
  el.querySelector('#oe-leave')!.addEventListener('click', () => { ctx.actions.online.leave(); ctx.actions.exitToMenu(); });
  return {
    el, def: { id: 'online-end', group: 'overlay' },
    /** Per frame: visibility from mode and match phase; the text nodes only change when the text does. */
    render,
  };
}
