import { t } from '../../i18n';
import type { OnlineView, UiContext } from '../context';
import type { ScreenHandle } from './types';
import { insertBefore } from './types';

/** What the player reads while the match is held by the other side or by the lost link; '' = nothing to say. */
export function pauseNote(mode: string, v: OnlineView): string {
  if (mode !== 'online') return '';
  if (v.phase === 'reconnecting') return t('online.pause.reconnecting', { n: v.reconnectLeft });
  if (v.phase === 'paused-remote' || (v.phase === 'paused-local' && v.pauseRemote)) {
    return t('online.pause.remote', { why: t(v.pauseRemote === 'focus' ? 'online.pause.focus' : 'online.pause.menu') });
  }
  return '';
}

const HTML = `<div id="online-pause" role="status" hidden></div>`;

/** A note over the canvas (no router screen: the input keeps running); text nodes only change when the text does. */
export function mountOnlinePause(ctx: UiContext): ScreenHandle {
  const el = insertBefore('help', 'online-pause', HTML);
  return {
    el, def: { id: 'online-pause', group: 'overlay' },
    render() {
      const text = pauseNote(ctx.session.mode, ctx.query.online);
      if (el.hidden === !!text) el.hidden = !text;
      if (el.textContent !== text) el.textContent = text;
    },
  };
}
