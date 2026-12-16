import type { ChallengesUi, ChallengeView } from '../contracts/challenges';
import { dismissStack } from '../dismiss-stack';
import { rulePills } from './rule-pills';
import { t, type TextKey } from '../../i18n';

/** Standard-rule tracer; the service supplies eligibility, the server clock and menu-only visibility. */
export const CHALLENGE_MESSAGE: Record<Exclude<ChallengeView['state'], 'idle'>, TextKey> = {
  sending: 'screens.challenge.sending',
  waiting: 'screens.challenge.waiting',
  incoming: 'screens.challenge.incoming',
  accepted: 'screens.challenge.accepted',
  declined: 'screens.challenge.declined',
  'no-answer': 'screens.challenge.noAnswer',
  offline: 'screens.challenge.offline',
  busy: 'screens.challenge.busy',
  cancelled: 'screens.challenge.cancelled',
  'rate-limited': 'screens.challenge.rateLimited',
  unavailable: 'screens.challenge.unavailable',
};

/** Mount once under #menu. Countdown renders keep buttons mounted and never move the player's focus. */
export function mountFriendChallenge(root: HTMLElement, challenges: ChallengesUi): { render(): void; dispose(): void } {
  const host = document.createElement('div');
  host.id = 'friend-challenge'; host.className = 'modal-pop friend-challenge'; host.hidden = true;
  host.tabIndex = -1;
  host.setAttribute('role', 'dialog'); host.setAttribute('aria-modal', 'true');
  host.setAttribute('aria-labelledby', 'fc-title'); host.setAttribute('aria-describedby', 'fc-message fc-rules fc-unranked');
  host.innerHTML = `<section class="board narrow">
    <div class="ptitle"><h1 id="fc-title"></h1></div>
    <div class="board-body"><p id="fc-message" role="status" aria-live="polite"></p>
      <div id="fc-rules" class="fc-rules"></div><p id="fc-unranked"></p><p id="fc-countdown" aria-live="off"></p></div>
    <div class="actions board-foot"><button type="button" class="btn primary" id="fc-accept"></button>
      <button type="button" class="btn" id="fc-decline"></button><button type="button" class="btn" id="fc-cancel"></button>
      <button type="button" class="btn" id="fc-dismiss"></button></div></section>`;
  root.append(host);
  const q = <T extends HTMLElement = HTMLElement>(id: string): T => host.querySelector<T>(`#${id}`)!;
  const accept = q<HTMLButtonElement>('fc-accept'), decline = q<HTMLButtonElement>('fc-decline');
  const cancel = q<HTMLButtonElement>('fc-cancel'), dismiss = q<HTMLButtonElement>('fc-dismiss');
  let origin: HTMLElement | null = null, offStack: (() => void) | null = null, shown = false;
  const background = new Map<HTMLElement, boolean>();
  const write = (id: string, value: string): void => { const node = q(id); if (node.textContent !== value) node.textContent = value; };
  function hide(restoreFocus: boolean): void {
    host.hidden = true;
    if (!shown) return;
    shown = false; offStack?.(); offStack = null;
    for (const [node, inert] of background) node.inert = inert;
    background.clear();
    let returnTo = origin;
    if (returnTo && !returnTo.isConnected) {
      const replacement = returnTo.id ? document.getElementById(returnTo.id) : null;
      returnTo = replacement && root.contains(replacement) ? replacement : null;
    }
    if (restoreFocus && returnTo?.isConnected && !returnTo.closest('[hidden], [inert]') && !(returnTo as HTMLButtonElement).disabled) returnTo.focus({ preventScroll: true });
    origin = null;
  }
  function act(action: () => void): void { action(); render(); }
  function back(): void {
    const state = challenges.view().state;
    act(() => {
      if (state === 'incoming') challenges.decline();
      else if (state === 'waiting') challenges.cancel();
      else challenges.dismiss();
    });
  }
  function ownDismiss(): void {
    offStack = dismissStack.push({ close: () => {
      offStack = null;
      back();
      // The stack pops before close runs; an acknowledgement may keep this dialog shown.
      if (shown) ownDismiss();
      return true;
    } });
  }
  accept.addEventListener('click', () => { if (!accept.disabled) act(() => challenges.accept()); });
  decline.addEventListener('click', () => act(() => challenges.decline()));
  cancel.addEventListener('click', () => act(() => challenges.cancel()));
  dismiss.addEventListener('click', () => act(() => challenges.dismiss()));
  host.addEventListener('keydown', event => {
    // Native button activation stays local; gameplay's global Enter/Space handler must not see it.
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); back(); return; }
    if (event.key !== 'Tab') return;
    const buttons = [accept, decline, cancel, dismiss].filter(button => !button.hidden && !button.disabled);
    const first = buttons[0], last = buttons[buttons.length - 1], active = document.activeElement;
    if (!first) { event.preventDefault(); host.focus(); return; }
    if (event.shiftKey ? active === first || !host.contains(active) : active === last || !host.contains(active)) {
      event.preventDefault(); (event.shiftKey ? last : first).focus();
    }
  });
  function render(): void {
    const view = challenges.view();
    host.dataset.state = view.state;
    if (view.state === 'idle') { hide(true); return; }
    write('fc-title', t('screens.challenge.title'));
    write('fc-message', t(CHALLENGE_MESSAGE[view.state], { name: view.name }));
    const ruleMarkup = rulePills([{ label: t('menu.setup.standard') }]);
    if (q('fc-rules').innerHTML !== ruleMarkup) q('fc-rules').innerHTML = ruleMarkup;
    write('fc-unranked', t('screens.challenge.unranked'));
    const counting = view.state === 'incoming' || view.state === 'waiting';
    q('fc-countdown').hidden = !counting;
    write('fc-countdown', t('screens.challenge.remaining', { n: Math.max(0, Math.ceil(view.seconds)) }));
    write('fc-accept', t('screens.friends.accept')); write('fc-decline', t('screens.friends.decline'));
    write('fc-cancel', t('screens.common.cancel')); write('fc-dismiss', t('screens.common.close'));
    accept.hidden = decline.hidden = view.state !== 'incoming';
    accept.disabled = view.seconds <= 0;
    cancel.hidden = view.state !== 'waiting';
    dismiss.hidden = view.state === 'incoming' || view.state === 'sending' || !cancel.hidden;
    const first = !decline.hidden ? (accept.disabled ? decline : accept) : !cancel.hidden ? cancel : view.state === 'sending' ? host : dismiss;
    if (!shown) {
      origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      for (const node of [...root.children] as HTMLElement[]) if (node !== host) { background.set(node, node.inert); node.inert = true; }
      host.hidden = false; shown = true;
      ownDismiss();
      first.focus();
    } else if (!host.contains(document.activeElement) || (document.activeElement as HTMLElement).hidden || (document.activeElement === host && first !== host)) first.focus();
  }
  render();
  return { render, dispose(): void { hide(false); host.remove(); } };
}
