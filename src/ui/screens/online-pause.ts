import { t } from '../../i18n';
import type { OnlineView, UiContext } from '../context';
import type { ScreenHandle } from './types';
import { insertBefore } from './types';

/** What the player reads while the match is held by the other side or by the lost link; '' = nothing to say. */
export function pauseNote(mode: string, v: OnlineView): string {
  if (mode !== 'online') return '';
  if (v.phase === 'reconnecting') return t('online.pause.reconnecting', { n: v.reconnectLeft });
  if (v.phase !== 'paused-local' && v.phase !== 'paused-remote') return '';
  const notes = [];
  if (v.phase === 'paused-local') notes.push(t('online.pause.local'));
  if (v.pauseRemote) notes.push(t('online.pause.remote', { why: t(v.pauseRemote === 'focus' ? 'online.pause.focus' : 'online.pause.menu') }));
  notes.push(t(v.pauseHeld ? 'online.pause.held' : 'online.pause.countdown', { n: v.pauseLeft }));
  notes.push(t('online.pause.remaining', { n: v.pauseBudgetLeft[v.side === 0 ? 0 : 1] }));
  return notes.join(' · ');
}

const HTML = `<div id="online-pause" hidden>
  <div id="op-note" role="status"></div>
  <button id="op-end" type="button" hidden></button>
</div>`;

/** A note over the canvas (no router screen: the input keeps running); text nodes only change when the text does. */
export function mountOnlinePause(ctx: UiContext): ScreenHandle {
  const el = insertBefore('help', 'online-pause', HTML);
  const note = el.querySelector<HTMLElement>('#op-note')!, end = el.querySelector<HTMLButtonElement>('#op-end')!;
  end.addEventListener('click', () => {
    if (ctx.session.mode === 'online' && ctx.query.online.phase === 'paused-remote' && ctx.query.online.canEndPause) ctx.actions.online.endPause();
  });
  return {
    el, def: { id: 'online-pause', group: 'overlay' },
    render() {
      const text = pauseNote(ctx.session.mode, ctx.query.online);
      if (el.hidden === !!text) el.hidden = !text;
      if (note.textContent !== text) note.textContent = text;
      const canEnd = !!text && ctx.query.online.phase === 'paused-remote' && ctx.query.online.canEndPause;
      end.hidden = !canEnd;
      end.disabled = !canEnd;
      const label = t('online.pause.end');
      if (end.textContent !== label) end.textContent = label;
    },
  };
}
