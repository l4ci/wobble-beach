import { screenDef } from './defs';
import { t } from '../../i18n';
import type { OnlineView } from '../../config/online-view';
import type { SessionQuery, SessionView, UiActions } from '../context';
import type { ScreenHandle } from './types';
import { insertBefore } from './types';
import { boardHtml, setBoardTitle } from '../components/board';

const pausedPhase = (v: OnlineView): boolean => v.phase === 'paused-local' || v.phase === 'paused-remote';
const afkLeast = (v: OnlineView): number => Math.min(...v.afk.filter(a => a.warning).map(a => a.left), Infinity);
/** Paused with a warning showing: only the sooner of the two countdowns is shown, so the screen never ticks two clocks. */
const afkOwns = (v: OnlineView): boolean => pausedPhase(v) && afkLeast(v) !== Infinity && afkLeast(v) <=(v.pauseHeld ? Infinity : v.pauseLeft);

/** What the player reads while the match is held by the other side or by the lost link; '' = nothing to say. */
export function pauseNote(mode: string, v: OnlineView): string {
  if (mode !== 'online') return '';
  if (v.phase === 'reconnecting') return t('online.pause.reconnecting', { n: v.reconnectLeft });
  if (v.phase !== 'paused-local' && v.phase !== 'paused-remote') return '';
  const notes = [];
  if (v.phase === 'paused-local') notes.push(t('online.pause.local'));
  if (v.pauseRemote) notes.push(t('online.pause.remote', { why: t(v.pauseRemote === 'focus' ? 'online.pause.focus' : 'online.pause.menu') }));
  if (!afkOwns(v)) notes.push(t(v.pauseHeld ? 'online.pause.held' : 'online.pause.countdown', { n: v.pauseLeft }));
  notes.push(t('online.pause.remaining', { n: v.pauseBudgetLeft[v.side === 0 ? 0 : 1] }));
  return notes.join(' · ');
}

/**
 * Ribbon title of the online pause board (#1204 T8): the held state first, else the inactivity warning; '' = no board.
 * "Paused-local" shows under the player's own pause card, where the note keeps today's corner and the ribbon is hidden;
 * it takes the pause card's own title. No ribbon text names "you paused" or "both paused" (#1621).
 */
export function pauseTitle(mode: string, v: OnlineView): string {
  if (mode !== 'online') return '';
  if (v.phase === 'reconnecting') return t('online.pause.title.reconnecting');
  if (v.phase === 'paused-remote') return t('online.pause.title.remote');
  if (v.phase === 'paused-local') return t('menu.pause.title');
  return afkNotes(mode, v).length ? t('online.pause.title.afk') : '';
}

export interface AfkNote { self: boolean; text: string; count: string }
/** Inactivity warnings, yourself first. The text names the state without numbers, the count is shown apart (see `mountOnlinePause`). */
export function afkNotes(mode: string, v: OnlineView): AfkNote[] {
  if (mode !== 'online' || (v.phase !== 'playing' && !(pausedPhase(v) && afkOwns(v)))) return [];
  const sides = ([v.side === 1 ? 1 : 0, v.side === 1 ? 0 : 1] as const);
  return sides.flatMap(i => {
    const a = v.afk[i];
    if (!a.warning) return [];
    const self = i === (v.side === 1 ? 1 : 0);
    return [{ self, text: self ? t('online.afk.self') : t('online.afk.other', { name: v.cosmetics[i].name }), count: t('online.afk.count', { n: a.left }) }];
  });
}

/**
 * The beach board over the dim (#1204 T8): no X, the state in the ribbon, today's lines in the body, "end and win" in the
 * footer. While a menu card is open (the player's own pause, its settings) online.css keeps today's note beside the card.
 */
const HTML = boardHtml({
  id: 'online-pause', titleKey: 'online.pause.title.remote', size: 'narrow',
  body: `<div id="op-note" role="status"></div>
      <div id="op-afk" hidden>
        <span id="op-afk-text" role="status"></span>
        <span id="op-afk-count" aria-hidden="true"></span>
      </div>`,
  foot: '<button id="op-end" class="primary" type="button" hidden></button>',
});

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface OnlinePausePorts {
  actions: Pick<UiActions, 'online'>;
  query: Pick<SessionQuery, 'online'>;
  session: Pick<SessionView, 'mode'>;
}

/** A board over the canvas (no router screen: the input keeps running); text nodes only change when the text does. */
export function mountOnlinePause(ctx: OnlinePausePorts): ScreenHandle {
  const el = insertBefore('help', 'online-pause', HTML);
  const note = el.querySelector<HTMLElement>('#op-note')!, end = el.querySelector<HTMLButtonElement>('#op-end')!;
  const afk = el.querySelector<HTMLElement>('#op-afk')!, afkText = el.querySelector<HTMLElement>('#op-afk-text')!, afkCount = el.querySelector<HTMLElement>('#op-afk-count')!;
  end.addEventListener('click', () => {
    if (ctx.session.mode === 'online' && ctx.query.online.phase === 'paused-remote' && ctx.query.online.canEndPause) ctx.actions.online.endPause();
  });
  let title = '';
  return {
    el, def: screenDef('online-pause'),
    render() {
      const text = pauseNote(ctx.session.mode, ctx.query.online);
      // The live region holds only the words, so it speaks when a warning starts or ends; the ticking count is silent.
      const warn = afkNotes(ctx.session.mode, ctx.query.online);
      const spoken = warn.map(n => n.text).join(' '), count = warn.map(n => n.count).join(' · ');
      if (afk.hidden === !!warn.length) afk.hidden = !warn.length;
      if (afkText.textContent !== spoken) afkText.textContent = spoken;
      if (afkCount.textContent !== count) afkCount.textContent = count;
      const show = !!text || !!warn.length;
      if (el.hidden === show) el.hidden = !show;
      if (note.textContent !== text) note.textContent = text;
      const ribbon = pauseTitle(ctx.session.mode, ctx.query.online);
      if (ribbon && ribbon !== title) { title = ribbon; setBoardTitle(el, ribbon); }
      const canEnd = !!text && ctx.query.online.phase === 'paused-remote' && ctx.query.online.canEndPause;
      end.hidden = !canEnd;
      end.disabled = !canEnd;
      const label = t('online.pause.end');
      if (end.textContent !== label) end.textContent = label;
    },
  };
}
