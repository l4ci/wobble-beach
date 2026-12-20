import { t } from '../../i18n';
import type { OpenMatchPorts } from '../contracts/open-match';
import { toast } from './toast';

/** Why a free bot, career or weekly event start is closed while a game is in progress (#2407). */
export const openMatchReason = (ports: Pick<OpenMatchPorts, 'view'> | undefined): string | null => ports?.view() ? t('screens.menu.openMatchBlocked') : null;

/** The limit on the card while the match can be continued (#2733). */
export function openMatchLimit(expiresAt: number, now: number): string {
  const left = Math.max(1, Math.ceil((expiresAt - now) / 60_000)), hours = Math.floor(left / 60), minutes = left % 60;
  return t('screens.menu.openMatchLimit', { time: hours ? t('screens.menu.openMatchHours', { hours, minutes }) : t('screens.menu.openMatchMinutes', { minutes }) });
}

/**
 * The store is full, so the running match was not written (#2733). The toast queue keeps it off the court: it shows on the pause
 * screen. `current` drops it when the refusal no longer holds (a later write succeeded or the match ended) and leaves one of several.
 */
export function toastOpenMatchNotStored(current: () => boolean): void {
  toast({ notice: 'mark:warning', title: t('screens.menu.openMatchNotStored'), sub: '', long: true, show: current });
}

/**
 * The "match in progress" notice (#2407) on the home and play screens: opponent, score, the time left to continue, and the
 * actions Continue and Give up (after a confirmation). Past the limit it says so and offers the result instead. It stays hidden
 * without an open match. Classes and data attributes only, so the home and the play screen can each mount one.
 */
export function mountOpenMatchNotice(container: HTMLElement, ports: OpenMatchPorts) {
  const el = document.createElement('section');
  el.className = 'open-match'; el.dataset.openMatch = ''; el.hidden = true;
  el.innerHTML = `<div class="om-text"><strong class="om-title" data-om-title></strong><span class="om-line" data-om-line></span><small class="om-time" data-om-time></small></div>
    <div class="om-actions"><button type="button" class="btn" data-om-continue></button><button type="button" class="btn danger" data-om-giveup></button></div>
    <div class="om-sure" data-om-sure hidden><p data-om-sure-text></p><div class="om-actions"><button type="button" class="btn" data-om-cancel></button><button type="button" class="btn danger" data-om-yes></button></div></div>`;
  container.prepend(el);
  const q = <T extends HTMLElement = HTMLElement>(selector: string): T => el.querySelector<T>(selector)!;
  const write = (selector: string, text: string): void => { const node = q(selector); if (node.textContent !== text) node.textContent = text; };
  let asking = false;
  function ask(on: boolean): void {
    asking = on;
    q('[data-om-sure]').hidden = !on;
    q('.om-text + .om-actions').toggleAttribute('hidden', on);
    if (on) q<HTMLButtonElement>('[data-om-cancel]').focus();
  }
  function render(): void {
    const view = ports.view();
    el.hidden = view === null;
    if (!view) { if (asking) ask(false); return; }
    const expired = view.state === 'expired';
    write('[data-om-title]', t('screens.menu.openMatchTitle'));
    write('[data-om-line]', t('screens.menu.openMatchScore', { name: view.opponent, sets: `${view.sets[0]}:${view.sets[1]}`, points: `${view.score[0]}:${view.score[1]}` }));
    write('[data-om-time]', expired ? t('screens.menu.openMatchExpired') : openMatchLimit(view.expiresAt, ports.now()));
    write('[data-om-continue]', t(expired ? 'screens.menu.openMatchResult' : 'menu.pause.resume'));
    write('[data-om-giveup]', t('menu.pause.giveUp'));
    q('[data-om-giveup]').hidden = expired;
    write('[data-om-sure-text]', t('screens.menu.openMatchSure'));
    write('[data-om-cancel]', t('screens.common.cancel')); write('[data-om-yes]', t('menu.pause.giveUp'));
  }
  q('[data-om-continue]').addEventListener('click', () => ports.continue());
  q('[data-om-giveup]').addEventListener('click', () => ask(true));
  q('[data-om-cancel]').addEventListener('click', () => { ask(false); q<HTMLButtonElement>('[data-om-giveup]').focus(); });
  q('[data-om-yes]').addEventListener('click', () => { ask(false); ports.giveUp(); });
  render();
  return { el, render, dispose() { el.remove(); } };
}
