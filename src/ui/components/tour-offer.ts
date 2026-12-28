import type { TourInvitesUi } from '../contracts/tour-invites';
import { dismissStack } from '../dismiss-stack';
import { t } from '../../i18n';
import { tourRulePills } from './rule-pills';

/** A friend invites this player to a tournament room (#2892): the board of a friend challenge, mounted once under #menu. Back and Escape decline. */
export function mountTourOffer(root: HTMLElement, invites: Pick<TourInvitesUi, 'offer' | 'accept' | 'decline'>): { render(): void } {
  const host = document.createElement('div');
  host.id = 'tour-offer'; host.className = 'modal-pop friend-challenge'; host.hidden = true;
  host.setAttribute('role', 'dialog'); host.setAttribute('aria-modal', 'true');
  host.setAttribute('aria-labelledby', 'to-title'); host.setAttribute('aria-describedby', 'to-message to-places');
  host.innerHTML = `<section class="board narrow">
    <div class="ptitle"><h1 id="to-title"></h1></div>
    <div class="board-body"><p id="to-message"></p><div id="to-rules" class="fc-rules rule-pills"></div><p id="to-places"></p></div>
    <div class="actions board-foot"><button type="button" class="btn primary" id="to-accept"></button><button type="button" class="btn" id="to-decline"></button></div></section>`;
  root.append(host);
  const q = (id: string): HTMLElement => host.querySelector<HTMLElement>(`#${id}`)!;
  const accept = q('to-accept'), decline = q('to-decline');
  const background = new Map<HTMLElement, boolean>();
  let shown = false, origin: HTMLElement | null = null, offStack: (() => void) | null = null;
  const write = (id: string, value: string): void => { const node = q(id); if (node.textContent !== value) node.textContent = value; };
  function hide(): void {
    if (!shown) return;
    shown = false; host.hidden = true; offStack?.(); offStack = null;
    for (const [node, inert] of background) node.inert = inert;
    background.clear();
    if (origin?.isConnected && !origin.closest('[hidden], [inert]')) origin.focus({ preventScroll: true });
    origin = null;
  }
  function show(): void {
    if (shown) return;
    shown = true;
    origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    for (const node of [...root.children] as HTMLElement[]) if (node !== host) { background.set(node, node.inert); node.inert = true; }
    host.hidden = false;
    offStack = dismissStack.push({ close: () => { invites.decline(); render(); return true; } });
    accept.focus();
  }
  accept.addEventListener('click', () => { invites.accept(); render(); });
  decline.addEventListener('click', () => { invites.decline(); render(); });
  host.addEventListener('keydown', event => {
    // Arrows go on to the menu keyboard, which stays inside an open dialog; the game must not see the other keys.
    if (event.key.startsWith('Arrow')) return;
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); invites.decline(); render(); }
    if (event.key === 'Tab') { event.preventDefault(); (document.activeElement === accept ? decline : accept).focus(); }
  });
  function render(): void {
    const offer = invites.offer();
    if (!offer) { hide(); return; }
    write('to-title', t('cup.title'));
    write('to-message', t('cup.offer', { name: offer.name }));
    write('to-places', t('cup.filled', { n: offer.taken, m: offer.settings.places }));
    const rules = tourRulePills(offer.settings.rules);
    if (q('to-rules').innerHTML !== rules) q('to-rules').innerHTML = rules;
    write('to-accept', t('screens.friends.accept')); write('to-decline', t('screens.friends.decline'));
    show();
  }
  render();
  return { render };
}
