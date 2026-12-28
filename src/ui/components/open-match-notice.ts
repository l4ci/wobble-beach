import { t } from '../../i18n';
import type { RunNow } from '../contracts/bonus-run';
import type { OnlineReturnView, OpenMatchPorts } from '../contracts/open-match';
import { bindGiveUpConfirm, giveUpConfirmHtml } from './give-up-confirm';
import { toast } from './toast';

const onlineOpen = (v: OnlineReturnView | null | undefined): boolean => !!v && v.state !== 'over';
/** Why a free bot, career or weekly event start is closed while a game is in progress (#2407). */
export const openMatchReason = (ports: Pick<OpenMatchPorts, 'view' | 'online'> | undefined): string | null => ports?.view() || onlineOpen(ports?.online?.()?.view()) ? t('screens.menu.openMatchBlocked') : null;

/** The same for the Bonus Run (#2976): its own open match does not close it. */
export const bonusRunReason = (ports: Pick<OpenMatchPorts, 'view' | 'online'> | undefined): string | null => ports?.view()?.run && !onlineOpen(ports.online?.()?.view()) ? null : openMatchReason(ports);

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
 * without an open match. An online match of a closed page (#2964) takes the same card: back into it or give it up while the other player
 * waits, then how it ended. Classes and data attributes only, so the home and the play screen can each mount one.
 */
export function mountOpenMatchNotice(container: HTMLElement, ports: OpenMatchPorts) {
  const el = document.createElement('section');
  el.className = 'open-match'; el.dataset.openMatch = ''; el.hidden = true;
  el.innerHTML = `<div class="om-text"><strong class="om-title" data-om-title></strong><span class="om-line" data-om-line></span><small class="om-time" data-om-time></small></div>
    <div class="om-actions"><button type="button" class="btn" data-om-continue></button><button type="button" class="btn danger" data-om-giveup></button></div>
    ${giveUpConfirmHtml()}`;
  container.prepend(el);
  const q = <T extends HTMLElement = HTMLElement>(selector: string): T => el.querySelector<T>(selector)!;
  const write = (selector: string, text: string): void => { const node = q(selector); if (node.textContent !== text) node.textContent = text; };
  /** Which match the open question is about. */
  let asking: 'online' | 'bot' | 'run' | null = null;
  /** A run between two matches; an open match comes before it, so there is never a second card. */
  const run = (): RunNow | null => online() || ports.view() ? null : ports.run?.view() ?? null;
  const online = (): OnlineReturnView | null => ports.online?.()?.view() ?? null;
  const sure = bindGiveUpConfirm(q('[data-om-sure]'), {
    cancel() { ask(false); q<HTMLButtonElement>('[data-om-giveup]').focus(); },
    confirm() { const which = asking; ask(false); if (which === 'online') ports.online!()!.dismiss(); else if (which === 'run') ports.run!.stop(); else ports.giveUp(); },
  });
  function ask(on: boolean): void {
    asking = !on ? null : online() ? 'online' : run() ? 'run' : 'bot';
    q('.om-text + .om-actions').toggleAttribute('hidden', on);
    sure.open(on);
  }
  function renderRun({ wins, step, choose }: RunNow): void {
    write('[data-om-title]', t('screens.menu.runTitle', { n: wins }));
    write('[data-om-line]', t(choose ? 'screens.menu.runChoose' : 'screens.menu.runDue', { n: step }));
    write('[data-om-time]', '');
    write('[data-om-continue]', t('menu.pause.resume')); write('[data-om-giveup]', t('screens.menu.runStop'));
    q<HTMLButtonElement>('[data-om-continue]').disabled = false;
    q('[data-om-giveup]').hidden = false;
    sure.render(t('screens.menu.runSure'), t('screens.menu.runStop'));
  }
  function render(): void {
    const away = online(), view = away ? null : ports.view(), shown = away ?? view, now = run();
    el.hidden = shown === null && now === null;
    el.toggleAttribute('data-run', now !== null);
    q('[data-om-continue]').classList.toggle('primary', !!away && away.state !== 'over');   // the wait is short: the way back stands out
    if (asking && (away ? away.state !== 'away' || asking !== 'online' : now ? asking !== 'run' : !view || asking !== 'bot')) ask(false);
    if (now) { renderRun(now); return; }
    if (!shown) return;
    write('[data-om-line]', t('screens.menu.openMatchScore', { name: shown.opponent, sets: `${shown.sets[0]}:${shown.sets[1]}`, points: `${shown.score[0]}:${shown.score[1]}` }));
    write('[data-om-giveup]', t('menu.pause.giveUp'));
    const go = q<HTMLButtonElement>('[data-om-continue]');
    go.disabled = away?.state === 'joining';
    if (away) {
      const { title, line, go: back, sure: warning } = away.texts;
      write('[data-om-title]', title); write('[data-om-time]', line); write('[data-om-continue]', back);
      q('[data-om-giveup]').hidden = away.state !== 'away';
      sure.render(warning);
      return;
    }
    if (!view) return;
    const expired = view.state === 'expired';
    write('[data-om-title]', view.run ? t('screens.menu.openRunTitle', { n: view.run }) : t('screens.menu.openMatchTitle'));
    write('[data-om-time]', expired ? t('screens.menu.openMatchExpired') : openMatchLimit(view.expiresAt, ports.now()));
    write('[data-om-continue]', t(expired ? 'screens.menu.openMatchResult' : 'menu.pause.resume'));
    q('[data-om-giveup]').hidden = expired;
    sure.render();
  }
  q('[data-om-continue]').addEventListener('click', () => { const v = online(); if (run()) ports.run!.go(); else if (!v) ports.continue(); else if (v.state === 'over') ports.online!()!.dismiss(); else ports.online!()!.go(); });
  q('[data-om-giveup]').addEventListener('click', () => ask(true));
  render();
  return { el, render, dispose() { el.remove(); } };
}
