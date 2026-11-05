import type { ReplayDoc } from '../../storage/replay-codec';
import type { UiContext } from '../context';
import type { ScreenDef } from '../router';
import { $, esc, replay } from '../dom';
import { applyI18n } from '../i18n-dom';
import { getLang, t, type TextKey } from '../../i18n';
import { insertCard, type ScreenHandle } from './types';

const HTML = `<div id="m-replays" class="cv" hidden>
  <p id="replays-notice" role="status" hidden data-i18n="screens.replays.refused"></p>
  <div id="replays-list" aria-live="polite"></div>
  <div class="actions"><button id="m-replays-back" class="primary" data-i18n="screens.common.back"></button></div>
</div>`;
export const REPLAYS_DEF: ScreenDef = { id: 'm-replays', group: 'menu', primary: 'm-replays-back' };
export interface ReplaysHandle extends ScreenHandle { open(): void }

/** Read-only summaries; copying before sorting keeps the store's order untouched. */
export function replayList(docs: readonly ReplayDoc[], canOpen = false): string {
  if (!docs.length) return `<p>${esc(t('screens.replays.empty'))}</p>`;
  const modeKeys: Record<ReplayDoc['rules']['mode'], TextKey> = {
    bot: 'menu.mode.bot', '2p': 'menu.mode.2p', bots: 'menu.mode.bots',
    tournament: 'menu.main.quickTour', online: 'menu.main.online',
  };
  return [...docs].sort((a, b) => b.createdAt - a.createdAt).map(doc => {
    const date = new Date(doc.createdAt);
    return `<article class="sect" style="overflow-wrap:anywhere">
      <p><time datetime="${date.toISOString()}">${esc(date.toLocaleString(getLang(), { dateStyle: 'medium', timeStyle: 'short' }))}</time> · ${esc(t(modeKeys[doc.rules.mode]))}${doc.tournament ? ` · ${esc(t('screens.replays.round', { round: doc.tournament.round, n: doc.tournament.matchIndex + 1 }))}` : ''}</p>
      <h3>${esc(doc.names[0])} · ${esc(doc.names[1])}</h3>
      <p>${esc(t('screens.replays.points', { score: doc.score.join(' : ') }))} · ${esc(t('screens.replays.sets', { score: doc.sets.join(' : ') }))}</p>
      ${canOpen ? `<button class="btn" data-replay-open="${esc(doc.id)}">${esc(t('screens.replayViewer.play'))}</button>` : ''}
    </article>`;
  }).join('');
}

export function mountReplays(root: HTMLElement, ctx: UiContext): ReplaysHandle {
  const el = insertCard(root, REPLAYS_DEF.id, HTML);
  function render(): void {
    applyI18n(el);
    if (!el.hidden) $('m-title').textContent = t('screens.title.replays');
    $('replays-notice').hidden = !ctx.replays.refused?.();
    $('replays-list').innerHTML = replayList(ctx.replays.list(), !!ctx.replays.open);
  }
  function open(): void {
    ctx.router.show(REPLAYS_DEF.id);
    render();
    $('m-title').textContent = t('screens.title.replays');
  }
  $('replays-list').addEventListener('click', e => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-replay-open]')?.dataset.replayOpen;
    const doc = ctx.replays.list().find(doc => doc.id === id);
    if (doc) ctx.replays.open?.(doc);
  });
  $('m-replays-back').addEventListener('click', () => {
    ctx.router.show('m-step1');
    $('m-title').textContent = 'Wobble Beach';
    replay($('m-step1'), true);
  });
  render();
  return { el, def: REPLAYS_DEF, render, open };
}
