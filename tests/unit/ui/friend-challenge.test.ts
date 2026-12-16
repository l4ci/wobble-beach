import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountFriendChallenge } from '../../../src/ui/components/friend-challenge';
import type { ChallengesUi, ChallengeView } from '../../../src/ui/contracts/challenges';
import { dismissStack } from '../../../src/ui/dismiss-stack';
import { t } from '../../../src/i18n';
import { stubDocument } from './fake-dom';

afterEach(() => vi.unstubAllGlobals());

/** DOM boundary double: controls are looked up by their markup ids and keep identity between renders. */
function dom() {
  let active: ElementDouble | null = null;
  class ElementDouble {
    id = ''; className = ''; hidden = false; disabled = false; inert = false; textContent = '';
    dataset: Record<string, string> = {}; children: ElementDouble[] = []; parent: ElementDouble | null = null;
    attrs = new Map<string, string>(); listeners = new Map<string, (event: KeyboardEvent) => void>();
    private markup = '';
    get innerHTML(): string { return this.markup; }
    set innerHTML(html: string) {
      this.markup = html; this.children = [];
      for (const match of html.matchAll(/id="([^"]+)"/g)) { const child = new ElementDouble(); child.id = match[1]; this.append(child); }
    }
    get isConnected(): boolean { return this === root || !!this.parent?.isConnected; }
    append(child: ElementDouble): void { this.children.push(child); child.parent = this; }
    querySelector(selector: string): ElementDouble | null {
      for (const child of this.children) { if (selector === `#${child.id}`) return child; const found = child.querySelector(selector); if (found) return found; }
      return null;
    }
    setAttribute(name: string, value: string): void { this.attrs.set(name, value); }
    addEventListener(name: string, fn: (event: KeyboardEvent) => void): void { this.listeners.set(name, fn); }
    contains(node: ElementDouble | null): boolean { return node === this || this.children.some(child => child.contains(node)); }
    closest(): ElementDouble | null { return this.hidden || this.inert ? this : this.parent?.closest() ?? null; }
    focus(): void { active = this; }
    remove(): void { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null; }
    fire(name: string, key = ''): void { this.listeners.get(name)?.({ key, stopPropagation() {}, preventDefault() {} } as KeyboardEvent); }
  }
  const root = new ElementDouble(), opener = new ElementDouble(), inertSibling = new ElementDouble();
  opener.id = 'opener'; root.append(opener); root.append(inertSibling); inertSibling.inert = true; opener.focus();
  vi.stubGlobal('HTMLElement', ElementDouble);
  stubDocument({ createElement: () => new ElementDouble(), getElementById: (id: string) => root.querySelector(`#${id}`), get activeElement() { return active; } });
  const q = (id: string): ElementDouble => root.querySelector(`#${id}`)!;
  return { root: root as unknown as HTMLElement, q, opener, inertSibling, active: () => active,
    replaceOpener: () => { const replacement = new ElementDouble(); replacement.id = opener.id; opener.remove(); root.append(replacement); return replacement; },
  };
}

function service(initial: ChallengeView['state'] = 'incoming') {
  const view: ChallengeView = { state: initial, name: '<Ada>', seconds: 20 };
  const settle = (state: ChallengeView['state']) => vi.fn(() => { view.state = state; });
  const port: ChallengesUi = { view: () => view, canChallenge: () => false, send: vi.fn(), accept: settle('accepted'), decline: settle('idle'), cancel: settle('idle'), dismiss: settle('idle') };
  return { port, view };
}

describe('2328 friend challenge dialog', () => {
  it('keeps Back and action focus through pending server acknowledgements', () => {
    const d = dom(), s = service('sending');
    s.port.cancel = vi.fn(() => { s.view.state = 'sending'; });
    s.port.dismiss = vi.fn();
    const handle = mountFriendChallenge(d.root, s.port);
    try {
      s.view.state = 'waiting'; handle.render();
      expect(d.active()?.id).toBe('fc-cancel');
      expect(dismissStack.back()).toBe(true);
      expect(d.active()?.id).toBe('friend-challenge');
      expect(dismissStack.back()).toBe(true);
      expect(s.port.cancel).toHaveBeenCalledOnce(); expect(s.port.dismiss).toHaveBeenCalledOnce();
      s.view.state = 'cancelled'; handle.render();
      expect(d.active()?.id).toBe('fc-dismiss');
    } finally { handle.dispose(); }
  });
  it('restores the same opener after the friends row was redrawn while the dialog was open', () => {
    const d = dom(), s = service(), handle = mountFriendChallenge(d.root, s.port);
    const replacement = d.replaceOpener();
    d.q('friend-challenge').fire('keydown', 'Escape');
    expect(d.active() === replacement).toBe(true);
    handle.dispose();
  });
  it('sending waits for acknowledgement with no buttons and Back dismisses rather than challenger Cancel', () => {
    const d = dom(), s = service('sending'), handle = mountFriendChallenge(d.root, s.port);
    for (const id of ['fc-accept', 'fc-decline', 'fc-cancel', 'fc-dismiss']) expect(d.q(id).hidden).toBe(true);
    expect(d.active()).toBe(d.q('friend-challenge'));
    d.q('friend-challenge').fire('keydown', 'Tab');
    expect(d.active()).toBe(d.q('friend-challenge'));
    d.q('friend-challenge').fire('keydown', 'Escape');
    expect(s.port.dismiss).toHaveBeenCalledOnce(); expect(s.port.cancel).not.toHaveBeenCalled();
    handle.dispose();
  });
  it('defaults to Accept, keeps its focus through countdown renders and shows Standard unranked rules', () => {
    const d = dom(), s = service(), handle = mountFriendChallenge(d.root, s.port);
    const accept = d.q('fc-accept'); expect(d.active()?.id).toBe('fc-accept');
    expect(d.q('friend-challenge').attrs.get('role')).toBe('dialog');
    expect(d.q('friend-challenge').attrs.get('aria-modal')).toBe('true');
    expect(d.q('fc-message').textContent).toBe(t('screens.challenge.incoming', { name: '<Ada>' }));
    expect(d.q('fc-rules').innerHTML).toContain(t('menu.setup.standard'));
    expect(d.q('fc-unranked').textContent).toBe(t('screens.challenge.unranked'));
    s.view.seconds = 2; handle.render();
    expect(d.q('fc-countdown').textContent).toBe(t('screens.challenge.remaining', { n: 2 }));
    expect(d.q('fc-accept')).toBe(accept); expect(d.active()).toBe(accept);
    accept.fire('click');
    expect(s.port.accept).toHaveBeenCalledOnce();
    expect(d.q('fc-dismiss').hidden).toBe(false); expect(d.active()).toBe(d.q('fc-dismiss'));
    handle.dispose();
  });
  it('Escape declines an incoming challenge, restores focus and preserves existing inert state', () => {
    const d = dom(), s = service(), handle = mountFriendChallenge(d.root, s.port);
    expect(d.opener.inert).toBe(true);
    d.q('friend-challenge').fire('keydown', 'Escape');
    expect(s.port.decline).toHaveBeenCalledOnce(); expect(s.port.cancel).not.toHaveBeenCalled();
    expect(d.q('friend-challenge').hidden).toBe(true); expect(d.active()).toBe(d.opener);
    expect(d.opener.inert).toBe(false); expect(d.inertSibling.inert).toBe(true);
    handle.dispose();
  });
  it('Cancel withdraws a waiting challenge and a zero-second prompt cannot be accepted', () => {
    const d = dom(), s = service('waiting'), handle = mountFriendChallenge(d.root, s.port);
    expect(d.q('fc-cancel').hidden).toBe(false); expect(d.q('fc-accept').hidden).toBe(true);
    d.q('fc-cancel').fire('click');
    expect(s.port.cancel).toHaveBeenCalledOnce(); expect(d.q('friend-challenge').hidden).toBe(true);
    s.view.state = 'incoming'; s.view.seconds = 0; handle.render();
    expect(d.q('fc-accept').disabled).toBe(true); d.q('fc-accept').fire('click');
    expect(s.port.accept).not.toHaveBeenCalled();
    handle.dispose();
  });
});
