import type { OnlineView } from '../../config/online-view';
import type { ScreenRouter } from '../router';
import type { ScreenRegistry, SessionQuery, SessionView, UiActions, UiContext } from '../context';
import { $, replay } from '../dom';
import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { onlineErrorText } from './online-status';
import type { ScreenHandle } from './types';
import { insertBefore } from './types';
import { createAwardPresenter } from '../components/award-presenter';

export interface OnlineEndModel { visible: boolean; note: string; rematchLabel: string; rematchDisabled: boolean; /** The room under the code is gone: the way on is a new one. */ newRoom: boolean; }

/** The agreed AFK end: who was away, who won with which score, or why nothing counts. */
function afkNote(v: OnlineView): string {
  const e = v.afkEnd!;
  if (e.kind === 'unscored') return t(e.reason === 'untouched' ? 'online.end.afk.untouched' : 'online.end.afk.tie');
  const head = e.winner === v.side ? t('online.end.afk.win') : t('online.end.afk.lose', { name: v.cosmetics[e.winner].name });
  return `${head} ${t('online.end.afk.score', { sets: `${e.sets[0]}:${e.sets[1]}`, score: `${e.score[0]}:${e.score[1]}` })}`;
}

/** The end-of-match overlay of an online match: after our ask the button waits, after the other side left it is locked. */
export function endModel(mode: string, v: OnlineView): OnlineEndModel {
  const { rematch, error } = v.conn;
  const visible = mode === 'online' && v.phase === 'ended';
  const note = v.afkEnd ? afkNote(v) : v.message || (error ? onlineErrorText(error) : '');
  if (!v.connectionAlive || error) return { visible, note, rematchLabel: t('online.end.rematch'), rematchDisabled: true, newRoom: true };
  if (rematch.mine) return { visible, note, rematchLabel: t('online.end.waiting'), rematchDisabled: true, newRoom: false};
  return { visible, note, rematchLabel: t('online.end.rematch'), rematchDisabled: false, newRoom: false};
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
}

/** Overlay over the canvas like game over (no router screen: the input keeps running); asks for a rematch or leaves. */
export function mountOnlineEnd(ctx: OnlineEndPorts): ScreenHandle {
  const el = insertBefore('help', 'online-end', HTML);
  applyI18n(el);
  const presentAwards = createAwardPresenter(el);
  const rematch = el.querySelector<HTMLButtonElement>('#oe-rematch')!, note = el.querySelector<HTMLElement>('#oe-note')!;
  const newRoom = el.querySelector<HTMLButtonElement>('#oe-newroom')!;
  rematch.addEventListener('click', () => {
    if (!endModel(ctx.session.mode, ctx.query.online).rematchDisabled) ctx.actions.online.rematch();
  });
  newRoom.addEventListener('click', () => {
    const rules = ctx.query.online.rules;
    ctx.actions.online.leave(); ctx.actions.exitToMenu();
    ctx.actions.online.host({ ...rules, custom: { ...rules.custom } });
    ctx.router.show('m-online-status'); ctx.screens.onlineStatus.render(); replay($('m-online-status'));
  });
  el.querySelector('#oe-leave')!.addEventListener('click', () => { ctx.actions.online.leave(); ctx.actions.exitToMenu(); });
  return {
    el, def: { id: 'online-end', group: 'overlay' },
    /** Per frame: visibility from mode and match phase; the text nodes only change when the text does. */
    render() {
      const m = endModel(ctx.session.mode, ctx.query.online);
      if (el.hidden === m.visible) el.hidden = !m.visible;
      if (!m.visible) return;
      presentAwards(ctx.session.lastAwards, ctx.query.features.progression);
      if (note.textContent !== m.note) { note.textContent = m.note; note.hidden = !m.note; }
      if (rematch.textContent !== m.rematchLabel) rematch.textContent = m.rematchLabel;
      if (rematch.disabled !== m.rematchDisabled) rematch.disabled = m.rematchDisabled;
      rematch.hidden = m.newRoom;
      if (newRoom.hidden === m.newRoom) newRoom.hidden = !m.newRoom;
    },
  };
}
