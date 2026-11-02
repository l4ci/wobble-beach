import type { OnlineView, UiContext } from '../context';
import { $, replay } from '../dom';
import { ONLINE_ERRORS } from './online-status';
import type { ScreenHandle } from './types';
import { insertBefore } from './types';

export interface OnlineEndModel { visible: boolean; note: string; rematchLabel: string; rematchDisabled: boolean; /** The room under the code is gone: the way on is a new one. */ newRoom: boolean }

/** The end-of-match overlay of an online match: after our ask the button waits, after the other side left it is locked. */
export function endModel(mode: string, v: OnlineView): OnlineEndModel {
  const { rematch, error } = v.conn;
  const visible = mode === 'online' && v.phase === 'ended';
  const note = error ? ONLINE_ERRORS[error] : v.message;
  if (error) return { visible, note, rematchLabel: 'Rematch', rematchDisabled: true, newRoom: error === 'room-gone' };
  if (rematch.mine) return { visible, note, rematchLabel: 'Warte auf Gegner …', rematchDisabled: true, newRoom: false };
  return { visible, note, rematchLabel: 'Rematch', rematchDisabled: false, newRoom: false };
}

const HTML = `<div id="online-end" hidden>
    <div class="onote" id="oe-note" hidden></div>
    <div class="plist">
      <button class="fly d1" id="oe-rematch">Rematch</button>
      <button class="fly d2" id="oe-newroom" hidden>Neuen Raum erstellen</button>
      <button class="fly d2 dim" id="oe-leave">Verlassen</button>
    </div>
  </div>`;

/** Overlay over the canvas like game over (no router screen: the input keeps running); asks for a rematch or leaves. */
export function mountOnlineEnd(ctx: UiContext): ScreenHandle {
  const el = insertBefore('help', 'online-end', HTML);
  const rematch = el.querySelector<HTMLButtonElement>('#oe-rematch')!, note = el.querySelector<HTMLElement>('#oe-note')!;
  const newRoom = el.querySelector<HTMLButtonElement>('#oe-newroom')!;
  rematch.addEventListener('click', () => ctx.actions.online.rematch());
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
      if (note.textContent !== m.note) { note.textContent = m.note; note.hidden = !m.note; }
      if (rematch.textContent !== m.rematchLabel) rematch.textContent = m.rematchLabel;
      if (rematch.disabled !== m.rematchDisabled) rematch.disabled = m.rematchDisabled;
      if (newRoom.hidden === m.newRoom) newRoom.hidden = !m.newRoom;
    },
  };
}
