import type { ChallengesUi, ChallengeView } from '../contracts/challenges';
import { dismissStack } from '../dismiss-stack';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../config/rules';
import { applyI18n } from '../i18n-dom';
import { keepControlFocus } from './chips';
import { choiceStrip } from './choice-strip';
import { mountRuleControls, ruleControlsHtml } from './rule-controls';
import { resetButtonHtml, showCustomRules } from './custom-rule-controls';
import { customRulePills, ruleChanges, rulePills } from './rule-pills';
import { t, type TextKey } from '../../i18n';

/** The service supplies eligibility, chosen rules, the server clock and menu-only visibility. */
export const CHALLENGE_MESSAGE: Record<Exclude<ChallengeView['state'], 'idle'>, TextKey> = {
  choosing: 'screens.challenge.choosing',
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

/** What a challenge in this state says; two against two has its own words for the offer and for "not possible". */
export function challengeMessage(view: ChallengeView, canTeam: boolean): string {
  if (view.state === 'idle') return '';
  const team = view.rules?.team && (view.state === 'incoming' || view.state === 'unavailable');
  // Only a server or game without two against two is sure to need a reload; any other refusal can have another cause.
  return t(team ? view.state === 'incoming' ? 'screens.challenge.incomingTeam' : canTeam ? 'screens.challenge.teamNotNow' : 'screens.challenge.teamUnavailable' : CHALLENGE_MESSAGE[view.state], { name: view.name });
}

/** Mount once under #menu. Countdown renders keep buttons mounted and never move the player's focus. */
export function mountFriendChallenge(root: HTMLElement, challenges: ChallengesUi, now: () => number = () => performance.now()): { render(): void; dispose(): void } {
  const host = document.createElement('div');
  host.id = 'friend-challenge'; host.className = 'modal-pop friend-challenge'; host.hidden = true;
  host.tabIndex = -1;
  host.setAttribute('role', 'dialog'); host.setAttribute('aria-modal', 'true');
  host.setAttribute('aria-labelledby', 'fc-title'); host.setAttribute('aria-describedby', 'fc-message fc-rules fc-unranked');
  host.innerHTML = `<section class="board narrow">
    <div class="ptitle"><h1 id="fc-title"></h1></div>
    <div class="board-body"><p id="fc-message" role="status" aria-live="polite"></p>
      <span class="sr-only" id="fc-format-label" data-i18n="screens.challenge.format"></span><div data-pad-rows><div id="fc-format"></div></div>
      <div id="fc-editor">${ruleControlsHtml('fc-rule-', 'fccu-')}</div>
      <div id="fc-rules" class="fc-rules rule-pills"></div><p id="fc-unranked"></p><p id="fc-countdown" aria-live="off"></p></div>
    <div class="actions board-foot">${resetButtonHtml('fccu-')}<button type="button" class="btn primary" id="fc-send"></button><button type="button" class="btn primary" id="fc-accept"></button>
      <button type="button" class="btn" id="fc-decline"></button><button type="button" class="btn" id="fc-cancel" data-foot-icon="cancel"></button>
      <button type="button" class="btn" id="fc-dismiss"></button></div></section>`;
  root.append(host);
  const q = <T extends HTMLElement = HTMLElement>(id: string): T => host.querySelector<T>(`#${id}`)!;
  const accept = q<HTMLButtonElement>('fc-accept'), decline = q<HTMLButtonElement>('fc-decline');
  const send = q<HTMLButtonElement>('fc-send');
  const draft: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } };
  const drawRules = mountRuleControls('fc-rule-', 'fccu-', draft, () => keepControlFocus(host, drawRules));
  applyI18n(q('fc-editor')); applyI18n(q('fc-format-label'));
  /** The chooser's pick (#3248): one against one with its rules, or two against two. */
  let team = false;
  let previousState: ChallengeView['state'] = 'idle', handoff = false, guardUntil = 0;
  const blockedKeys = new Set<string>();
  let guardTimer: ReturnType<typeof setTimeout> | null = null;
  function clearGuardTimer(): void {
    if (guardTimer !== null) clearTimeout(guardTimer);
    guardTimer = null;
  }
  const cancel = q<HTMLButtonElement>('fc-cancel'), dismiss = q<HTMLButtonElement>('fc-dismiss');
  let origin: HTMLElement | null = null, offStack: (() => void) | null = null, shown = false;
  const background = new Map<HTMLElement, boolean>();
  const write = (id: string, value: string): void => { const node = q(id); if (node.textContent !== value) node.textContent = value; };
  function hide(restoreFocus: boolean): void {
    clearGuardTimer();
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
      else if (state === 'waiting' || state === 'choosing') challenges.cancel();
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
  send.addEventListener('click', () => {
    if (challenges.view().state === 'choosing') act(() => team ? challenges.confirmTeam() : challenges.confirm({ ...draft, custom: { ...draft.custom } }));
  });
  accept.addEventListener('click', () => {
    if (challenges.view().state === 'incoming' && !accept.disabled && now() >= guardUntil) act(() => challenges.accept());
  });
  decline.addEventListener('click', () => act(() => challenges.decline()));
  cancel.addEventListener('click', () => act(() => challenges.cancel()));
  dismiss.addEventListener('click', () => act(() => challenges.dismiss()));
  host.addEventListener('keydown', event => {
    // Child dropdowns/tabs already own their arrows; unhandled arrows reach spatial menu navigation.
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    // Native button activation stays local; gameplay's global Enter/Space handler must not see it.
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); back(); return; }
    // A held chooser key must not activate the incoming prompt that replaced it.
    if (handoff && (event.key === 'Enter' || event.key === ' ')) {
      if (event.repeat || document.activeElement === q('fc-message') || (document.activeElement !== decline && now() < guardUntil)) { blockedKeys.add(event.key); event.preventDefault(); return; }
      blockedKeys.delete(event.key);
    }
    if (event.key !== 'Tab') return;
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('button, input, select, [tabindex="0"]')].filter(button => !button.disabled && button.tabIndex !== -1 && !button.closest('[hidden], [inert]'));
    const first = buttons[0], last = buttons[buttons.length - 1], active = document.activeElement;
    if (!first) { event.preventDefault(); host.focus(); return; }
    if (event.shiftKey ? active === first || !host.contains(active) : active === last || !host.contains(active)) {
      event.preventDefault(); (event.shiftKey ? last : first).focus();
    }
  });
  host.addEventListener('keyup', event => {
    if (blockedKeys.delete(event.key)) { event.preventDefault(); event.stopPropagation(); }
  });
  function render(): void {
    const view = challenges.view();
    const replacingOutgoing = (previousState === 'choosing' || previousState === 'sending') && view.state === 'incoming';
    if (view.state === 'choosing' && previousState !== 'choosing') {
      // mountRuleControls captures this custom object: reset its fields, never replace it.
      Object.assign(draft, { turbo: false, setsMode: 1 });
      Object.assign(draft.custom, CUSTOM_DEFAULT);
      team = false;
    }
    if (replacingOutgoing) {
      handoff = true; guardUntil = now() + 1000; blockedKeys.add('Enter'); blockedKeys.add(' ');
      clearGuardTimer();
      // Enable independently of the service's countdown-second boundary; frozen fixture clocks stay guarded.
      guardTimer = setTimeout(() => {
        guardTimer = null;
        const left = guardUntil - now();
        // Browser timer rounding can fire just early. One 1 ms correction avoids waiting for a countdown tick.
        if (left > 0 && left < 1) guardTimer = setTimeout(() => { guardTimer = null; render(); }, 1);
        else render();
      }, 1000);
    } else if (view.state !== 'incoming') {
      clearGuardTimer(); handoff = false; guardUntil = 0; blockedKeys.clear(); host.tabIndex = -1;
    }
    q('fc-message').tabIndex = handoff ? 0 : -1;
    previousState = view.state;
    host.dataset.state = view.state;
    // An invitation from a room is shown by that room's list (#3248).
    if (view.state === 'idle' || view.invited !== undefined) { hide(true); return; }
    write('fc-title', t('screens.challenge.title'));
    const pickTeam = view.state === 'choosing' && team;
    write('fc-message', pickTeam ? t('screens.challenge.choosingTeam', { name: view.name }) : challengeMessage(view, challenges.canTeam()));
    q('fc-format').hidden = view.state !== 'choosing';
    if (view.state === 'choosing') choiceStrip(q('fc-format'), [{ value: false, label: t('screens.challenge.single') }, { value: true, label: t('menu.mode.2v2') }], team, next => {
      team = next; keepControlFocus(host, render);
    }, 'fc-format-label');
    q('fc-editor').hidden = view.state !== 'choosing' || team;
    // A team invitation that cannot go out has no rules to show (#3248).
    const noRules = view.state === 'unavailable' && !!view.rules?.team;
    q('fc-rules').hidden = view.state === 'choosing' || noRules;
    q('fc-unranked').hidden = noRules;
    if (view.state === 'choosing' && !team) drawRules(); else showCustomRules('fccu-', false);
    const changes = view.rules ? (view.rules.custom.on ? customRulePills(view.rules.custom) : ruleChanges(view.rules)) : [];
    const ruleMarkup = rulePills(changes.length ? changes : [{ label: t('menu.setup.standard') }]);
    if (q('fc-rules').innerHTML !== ruleMarkup) q('fc-rules').innerHTML = ruleMarkup;
    write('fc-unranked', t('screens.challenge.unranked'));
    const counting = view.state === 'incoming' || view.state === 'waiting';
    q('fc-countdown').hidden = !counting;
    write('fc-countdown', t('screens.challenge.remaining', { n: Math.max(0, Math.ceil(view.seconds)) }));
    write('fc-send', t('screens.challenge.send'));
    send.hidden = view.state !== 'choosing';
    write('fc-accept', t('screens.friends.accept')); write('fc-decline', t('screens.friends.decline'));
    write('fc-cancel', t('screens.common.cancel')); cancel.title = t('screens.common.cancel'); write('fc-dismiss', t('screens.common.close'));
    accept.hidden = decline.hidden = view.state !== 'incoming';
    accept.disabled = view.seconds <= 0 || now() < guardUntil;
    cancel.hidden = view.state !== 'waiting' && view.state !== 'choosing';
    dismiss.hidden = view.state === 'incoming' || view.state === 'sending' || !cancel.hidden;
    const first = view.state === 'choosing' ? q('fc-rule-rules').querySelector<HTMLButtonElement>('button')! : handoff ? q('fc-message') : !decline.hidden ? (accept.disabled ? decline : accept) : !cancel.hidden ? cancel : view.state === 'sending' ? host : dismiss;
    if (replacingOutgoing) q('fc-message').focus();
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
