import type { ReplayDoc, ReplayVerdict } from '../../storage/replay-codec';
import type { UiContext } from '../context';
import type { ScreenDef, ScreenRouter } from '../router';
import { $, esc, replay } from '../dom';
import { applyI18n } from '../i18n-dom';
import { getLang, t, type TextKey } from '../../i18n';
import { setupConfirm, resetConfirmIdle } from '../components/confirm';
import { toast } from '../components/toast';
import { insertCard, type ScreenHandle } from './types';

const HTML = `<div id="m-replays" class="cv" hidden>
  <p id="replays-notice" role="status" hidden data-i18n="screens.replays.refused"></p>
  <p id="replays-offline" role="status" hidden data-i18n="screens.replays.offline"></p>
  <div id="replays-list" aria-live="polite"></div>
  <div class="actions"><button id="m-replays-back" class="primary" data-i18n="screens.common.close"></button></div>
</div>`;
export const REPLAYS_DEF: ScreenDef = { id: 'm-replays', group: 'menu', primary: 'm-replays-back' };
export interface ReplaysHandle extends ScreenHandle { open(): void }

const newestFirst = (docs: readonly ReplayDoc[]): ReplayDoc[] => [...docs].sort((a, b) => b.createdAt - a.createdAt);
const delId = (i: number): string => `rp-del-${i}`;

/** Summaries with a Delete per entry; copying before sorting keeps the store's order untouched. */
export function replayList(docs: readonly ReplayDoc[], verdict: (doc: ReplayDoc) => ReplayVerdict = () => 'ok', canOpen = false, canShare = false): string {
  if (!docs.length) return `<p>${esc(t('screens.replays.empty'))}</p>`;
  const modeKeys: Record<ReplayDoc['rules']['mode'], TextKey> = {
    bot: 'menu.mode.bot', '2p': 'menu.mode.2p', bots: 'menu.mode.bots',
    tournament: 'menu.main.quickTour', online: 'menu.main.online',
  };
  return newestFirst(docs).map((doc, i) => {
    const date = new Date(doc.createdAt);
    const unplayable = verdict(doc) !== 'ok';
    const id = delId(i);
    return `<article class="sect"${unplayable ? ' data-unplayable' : ''} style="overflow-wrap:anywhere">
      <p><time datetime="${date.toISOString()}">${esc(date.toLocaleString(getLang(), { dateStyle: 'medium', timeStyle: 'short' }))}</time> · ${esc(t(modeKeys[doc.rules.mode]))}${doc.tournament ? ` · ${esc(t('screens.replays.round', { round: doc.tournament.round, n: doc.tournament.matchIndex + 1 }))}` : ''}</p>
      <h3>${esc(doc.names[0])} · ${esc(doc.names[1])}</h3>
      <p>${esc(t('screens.replays.points', { score: doc.score.join(' : ') }))} · ${esc(t('screens.replays.sets', { score: doc.sets.join(' : ') }))}</p>
      ${unplayable ? `<p role="status">${esc(t('screens.replays.unplayable'))}</p>` : ''}
      <div class="row replay-actions">
        ${canOpen ? `<button class="btn" data-replay-open="${esc(doc.id)}"${unplayable ? ' disabled' : ''}>${esc(t('screens.replayViewer.play'))}</button>` : ''}
        ${canShare ? `<button class="btn" data-replay-share="${esc(doc.id)}"${unplayable ? ' disabled' : ''}>${esc(t('screens.replays.share'))}</button>` : ''}
        <button id="${id}" class="btn danger replay-delete">${esc(t('screens.replays.delete'))}</button>
        <button id="${id}-cancel" class="btn" hidden>${esc(t('screens.common.cancel'))}</button>
        <button id="${id}-go" class="btn danger" hidden disabled></button>
      </div>
    </article>`;
  }).join('');
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface ReplaysPorts {
  router: Pick<ScreenRouter, 'show'>;
  replays: UiContext['replays'];
}

export function mountReplays(root: HTMLElement, ctx: ReplaysPorts): ReplaysHandle {
  const el = insertCard(root, REPLAYS_DEF.id, HTML);
  let shown: string[] = [];
  const sharing = new Set<string>();
  // Re-simulation is costly: a verdict stays valid while id and final checksum are unchanged.
  const verdicts = new Map<string, ReplayVerdict>();
  const verdictOf = (d: ReplayDoc): ReplayVerdict => {
    const key = `${d.id}:${d.finalChecksum}`;
    let v = verdicts.get(key);
    if (!v) { v = ctx.replays.verify(d); verdicts.set(key, v); }
    return v;
  };
  function render(): void {
    applyI18n(el);
    shown.forEach((_, i) => resetConfirmIdle(delId(i)));
    if (!el.hidden) $('m-title').textContent = t('screens.title.replays');
    $('replays-notice').hidden = !ctx.replays.refused?.();
    $('replays-offline').hidden = !(ctx.replays.signedIn?.() && ctx.replays.source?.() === 'local');
    const docs = newestFirst(ctx.replays.list());
    $('replays-list').innerHTML = replayList(docs, verdictOf, !!ctx.replays.open, !!ctx.replays.share);
    shown = docs.map(d => d.id);
    shown.forEach((id, i) => setupConfirm(delId(i), 'screens.replays.deleteGo', () => {
      const finish = (removed: boolean): void => { if (!removed) toast(t('screens.replays.deleteFailed')); render(); };
      const result = ctx.replays.remove(id);
      if (typeof result === 'boolean') finish(result);
      else void result.then(finish, () => finish(false));
    }));
  }
  function open(): void {
    ctx.router.show(REPLAYS_DEF.id);
    render();
    $('m-title').textContent = t('screens.title.replays');
    void ctx.replays.refresh?.().then(() => render());
  }
  async function share(id: string): Promise<void> {
    if (sharing.has(id) || !ctx.replays.share) return;
    sharing.add(id);
    try {
      const link = await ctx.replays.share(id);
      await navigator.clipboard.writeText(link);
      toast(t('screens.replays.shared'));
    } catch (error) {
      const status = error && typeof error === 'object' && 'status' in error ? error.status : null;
      toast(t(status === 413 ? 'screens.replays.tooLarge' : status === 429 ? 'screens.replays.tryLater' : 'screens.replays.shareFailed'));
    } finally { sharing.delete(id); }
  }
  $('replays-list').addEventListener('click', e => {
    const shareId = (e.target as HTMLElement).closest<HTMLElement>('[data-replay-share]')?.dataset.replayShare;
    if (shareId !== undefined) {
      const doc = ctx.replays.list().find(doc => doc.id === shareId);
      if (doc && verdictOf(doc) === 'ok') void share(shareId);
      return;
    }
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-replay-open]')?.dataset.replayOpen;
    const doc = ctx.replays.list().find(doc => doc.id === id);
    if (doc && verdictOf(doc) === 'ok') ctx.replays.open?.(doc);
  });
  $('m-replays-back').addEventListener('click', () => {
    ctx.router.show('m-step1');
    $('m-title').textContent = 'Wobble Beach';
    replay($('m-step1'), true);
  });
  render();
  return { el, def: REPLAYS_DEF, render, open };
}
