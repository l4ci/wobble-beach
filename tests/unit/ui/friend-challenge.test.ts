import { afterEach, describe, expect, it, vi } from 'vitest';
import { challengeMessage, mountFriendChallenge } from '../../../src/ui/components/friend-challenge';
import type { ChallengesUi, ChallengeView } from '../../../src/ui/contracts/challenges';
import { dismissStack } from '../../../src/ui/dismiss-stack';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { t } from '../../../src/i18n';
import { stubDocument } from './fake-dom';

afterEach(() => vi.unstubAllGlobals());

/** DOM boundary double: controls are looked up by their markup ids and keep identity between renders. */
function dom() {
  let active: ElementDouble | null = null;
  class ElementDouble {
    tagName = 'DIV'; tabIndex = 0; style = {}; scrollTop = 0; scrollLeft = 0;
    classList = { toggle: (name: string, on: boolean) => { const names = new Set(this.className.split(' ')); if (on) names.add(name); else names.delete(name); this.className = [...names].join(' '); }, add: (...names: string[]) => { this.className += ' ' + names.join(' '); }, remove: () => {}, contains: (name: string) => this.className.split(' ').includes(name) };
    id = ''; className = ''; hidden = false; disabled = false; inert = false; textContent = '';
    dataset: Record<string, string> = {}; children: ElementDouble[] = []; parent: ElementDouble | null = null;
    attrs = new Map<string, string>(); listeners = new Map<string, (event: KeyboardEvent) => void>();
    private markup = '';
    get innerHTML(): string { return this.markup; }
    set innerHTML(html: string) {
      this.markup = html; for (const child of this.children) child.parent = null; this.children = [];
      const stack: ElementDouble[] = [this];
      for (const token of html.matchAll(/<\/?([\w-]+)([^>]*?)>/g)) {
        if (token[0].startsWith('</')) { if (stack.length > 1) stack.pop(); continue; }
        const child = new ElementDouble(); child.tagName = token[1].toUpperCase();
        for (const attr of token[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g)) child.setAttribute(attr[1], attr[2] ?? '');
        stack[stack.length - 1].append(child);
        if (!token[0].endsWith('/>') && !['INPUT', 'IMG', 'BR', 'HR', 'PATH'].includes(child.tagName)) stack.push(child);
      }
    }
    get parentElement(): ElementDouble | null { return this.parent; }
    get firstElementChild(): ElementDouble | null { return this.children[0] ?? null; }
    appendChild(child: ElementDouble): void { this.append(child); }
    prepend(...children: ElementDouble[]): void { for (const child of children.reverse()) { child.parent = this; this.children.unshift(child); } }

    get isConnected(): boolean { return this === root || !!this.parent?.isConnected; }
    append(...children: ElementDouble[]): void { for (const child of children) { this.children.push(child); child.parent = this; } }
    matches(selector: string): boolean {
      return selector.split(',').some(part => {
        part = part.trim();
        if (part === '[hidden]') return this.hidden;
        if (part === '[inert]') return this.inert;
        if (part === '[id]:not(button)') return !!this.id && this.tagName !== 'BUTTON';
        if (part.startsWith('#')) return part === `#${this.id}`;
        if (part.startsWith('.')) return this.classList.contains(part.slice(1));
        const attr = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(part);
        return attr ? this.attrs.has(attr[1]) && (attr[2] === undefined || this.attrs.get(attr[1]) === attr[2]) : part.toUpperCase() === this.tagName;
      });
    }
    querySelectorAll(selector: string): ElementDouble[] { return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]); }
    querySelector(selector: string): ElementDouble | null { return this.querySelectorAll(selector)[0] ?? null; }
    setAttribute(name: string, value: string): void {
      this.attrs.set(name, value);
      if (name === 'id') this.id = value; if (name === 'class') this.className = value;
      if (name === 'hidden') this.hidden = true;
      if (name.startsWith('data-')) this.dataset[name.slice(5)] = value;
    }
    getAttribute(name: string): string | null { return this.attrs.get(name) ?? null; }
    removeAttribute(name: string): void { this.attrs.delete(name); }
    addEventListener(name: string, fn: (event: KeyboardEvent) => void): void { this.listeners.set(name, fn); }
    contains(node: ElementDouble | null): boolean { return node === this || this.children.some(child => child.contains(node)); }
    closest(selector: string): ElementDouble | null { return this.matches(selector) ? this : this.parent?.closest(selector) ?? null; }
    focus(): void { active = this; }
    remove(): void { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null; }
    fire(name: string, key = ''): KeyboardEvent {
      const event = { key, code: key, stopPropagation: vi.fn(), preventDefault: vi.fn() } as unknown as KeyboardEvent;
      this.listeners.get(name)?.(event); return event;
    }
  }
  const root = new ElementDouble(), opener = new ElementDouble(), inertSibling = new ElementDouble();
  opener.id = 'opener'; root.append(opener); root.append(inertSibling); inertSibling.inert = true; opener.focus();
  vi.stubGlobal('HTMLElement', ElementDouble);
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  stubDocument({ createElement: (tag: string) => { const el = new ElementDouble(); el.tagName = tag.toUpperCase(); return el; }, createTextNode: () => new ElementDouble(), getElementById: (id: string) => root.querySelector(`#${id}`), get activeElement() { return active; } });
  const q = (id: string): ElementDouble => root.querySelector(`#${id}`)!;
  return { root: root as unknown as HTMLElement, q, opener, inertSibling, active: () => active,
    replaceOpener: () => { const replacement = new ElementDouble(); replacement.id = opener.id; opener.remove(); root.append(replacement); return replacement; },
  };
}

function service(initial: ChallengeView['state'] = 'incoming') {
  const view: ChallengeView = { state: initial, name: '<Ada>', seconds: 20 };
  const settle = (state: ChallengeView['state']) => vi.fn(() => { view.state = state; });
  const port: ChallengesUi = { view: () => view, canChallenge: () => false, canTeam: () => false, canInvite: () => false, blocked: () => null, invite: vi.fn(), send: vi.fn(), confirm: vi.fn(), confirmTeam: vi.fn(), accept: settle('accepted'), decline: settle('idle'), cancel: settle('idle'), dismiss: settle('idle') };
  return { port, view };
}

describe('2328 friend challenge dialog', () => {
  it('T3 protects a crossed incoming offer that replaces a pending send', () => {
    let now = 0;
    const d = dom(), s = service('sending'), handle = mountFriendChallenge(d.root, s.port, () => now);
    try {
      s.view.state = 'incoming'; handle.render();
      expect(d.q('fc-accept').disabled).toBe(true);
      expect(d.active()?.id).toBe('fc-message');
      now = 999; handle.render(); d.q('fc-accept').fire('click');
      expect(s.port.accept).not.toHaveBeenCalled();
      now = 1000; handle.render(); d.q('fc-accept').fire('click');
      expect(s.port.accept).toHaveBeenCalledOnce();
    } finally { handle.dispose(); }
  });
  it('T3 corrects a sub-millisecond early guard timer without waiting for a countdown', () => {
    vi.useFakeTimers(); let now = 0;
    const d = dom(), s = service('choosing'), handle = mountFriendChallenge(d.root, s.port, () => now);
    try {
      s.view.state = 'incoming'; handle.render();
      now = 999.5; vi.advanceTimersByTime(1000);
      expect(d.q('fc-accept').disabled).toBe(true);
      now = 1000.5; vi.advanceTimersByTime(1);
      expect(d.q('fc-accept').disabled).toBe(false);
    } finally { handle.dispose(); vi.useRealTimers(); }
  });

  it('keeps replacement Accept visibly disabled at 999 ms and enables it at exactly 1000 ms', () => {
    let now = 1000;
    const d = dom(), s = service('choosing'), handle = mountFriendChallenge(d.root, s.port, () => now);
    try {
      s.view.state = 'incoming'; handle.render();
      expect(d.q('fc-accept').disabled).toBe(true);
      expect(d.q('fc-decline').disabled).toBe(false);
      expect(d.active()?.id).toBe('fc-message');
      now += 999; handle.render();
      expect(d.q('fc-accept').disabled).toBe(true);
      d.q('fc-accept').fire('click'); expect(s.port.accept).not.toHaveBeenCalled();
      now += 1; handle.render();
      expect(d.q('fc-accept').disabled).toBe(false);
      d.q('fc-accept').focus(); d.q('fc-accept').fire('click');
      expect(s.port.accept).toHaveBeenCalledOnce();
    } finally { handle.dispose(); }
  });
  it('automatically enables replacement Accept at 1000 ms without a service countdown render', () => {
    vi.useFakeTimers(); let now = 0;
    const d = dom(), s = service('choosing'), handle = mountFriendChallenge(d.root, s.port, () => now);
    try {
      s.view.state = 'incoming'; handle.render();
      now = 999; vi.advanceTimersByTime(999);
      expect(d.q('fc-accept').disabled).toBe(true);
      now = 1000; vi.advanceTimersByTime(1);
      expect(d.q('fc-accept').disabled).toBe(false);
    } finally { handle.dispose(); vi.useRealTimers(); }
  });
  it('allows immediate Decline while replacement Accept is locked', () => {
    const d = dom(), s = service('choosing'), handle = mountFriendChallenge(d.root, s.port, () => 0);
    try {
      s.view.state = 'incoming'; handle.render();
      expect(d.q('fc-accept').disabled).toBe(true);
      d.q('fc-decline').focus();
      expect(d.q('friend-challenge').fire('keydown', ' ').preventDefault).not.toHaveBeenCalled();
      expect(d.q('friend-challenge').fire('keyup', ' ').preventDefault).not.toHaveBeenCalled();
      d.q('fc-decline').fire('click');
      expect(s.port.decline).toHaveBeenCalledOnce(); expect(s.port.accept).not.toHaveBeenCalled();
    } finally { handle.dispose(); }
  });
  it('lets chooser arrows bubble to spatial menu navigation while trapping Tab', () => {
    const d = dom(), s = service('choosing'), handle = mountFriendChallenge(d.root, s.port);
    try {
      for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
        expect(d.q('friend-challenge').fire('keydown', key).stopPropagation).not.toHaveBeenCalled();
      }
      expect(d.q('friend-challenge').fire('keydown', 'Tab').stopPropagation).toHaveBeenCalledOnce();
    } finally { handle.dispose(); }
  });

  it('uses the canonical pill container for selected rules', () => {
    const d = dom(), s = service(), handle = mountFriendChallenge(d.root, s.port);
    try { expect(d.q('fc-rules').classList.contains('rule-pills')).toBe(true); }
    finally { handle.dispose(); }
  });

  it('opens a Standard rules chooser without confirming or sending anything', () => {
    const d = dom(), s = service('choosing'), handle = mountFriendChallenge(d.root, s.port);
    try {
      expect(d.q('fc-send')).not.toBeNull();
      expect(d.q('fc-editor').hidden).toBe(false);
      expect(s.port.confirm).not.toHaveBeenCalled();
      expect(s.port.send).not.toHaveBeenCalled();
    } finally { handle.dispose(); }
  });

  it('keeps both drafts local, confirms a snapshot, and starts the next chooser at Standard', () => {
    const d = dom(), s = service('choosing'), handle = mountFriendChallenge(d.root, s.port);
    s.port.confirm = vi.fn(rules => { s.view.rules = rules; s.view.state = 'waiting'; });
    try {
      d.q('fc-rule-speed').querySelectorAll('button')[1].fire('click');
      d.q('fc-rule-sets').querySelectorAll('button')[2].fire('click');
      d.q('fc-rule-rules').querySelectorAll('button')[1].fire('click');
      d.q('fccu-points').querySelectorAll('[role="option"]')[0].fire('click');
      d.q('fc-rule-rules').querySelectorAll('button')[0].fire('click');
      expect(d.q('fc-rule-speed').querySelectorAll('button')[1].getAttribute('aria-pressed')).toBe('true');
      d.q('fc-rule-rules').querySelectorAll('button')[1].fire('click');
      expect(s.port.confirm).not.toHaveBeenCalled();
      d.q('fc-send').fire('click');
      expect(s.port.confirm).toHaveBeenCalledOnce();
      const sent = s.view.rules!;
      expect(sent).toMatchObject({ turbo: true, setsMode: 5, custom: { on: true, points: 5 } });
      expect(d.q('fc-rules').innerHTML).toContain(t('menu.setup.to', { n: 5 }));
      s.view.state = 'idle'; handle.render(); s.view.state = 'choosing'; handle.render();
      expect(d.q('fc-rule-custom').hidden).toBe(true);
      d.q('fc-rule-rules').querySelectorAll('button')[1].fire('click');
      d.q('fc-send').fire('click');
      expect(s.view.rules).toEqual({ mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: true } });
      expect(sent.custom.points).toBe(5);
    } finally { handle.dispose(); }
  });
  it('blocks stale chooser Send and held confirm on replacement, then allows a deliberate incoming answer', () => {
    let now = 1000;
    const d = dom(), s = service('choosing'), handle = mountFriendChallenge(d.root, s.port, () => now);
    try {
      s.view.state = 'incoming'; handle.render();
      expect(d.active()?.id).toBe('fc-message');
      d.q('fc-send').fire('click'); d.q('fc-accept').fire('click');
      expect(s.port.confirm).not.toHaveBeenCalled(); expect(s.port.accept).not.toHaveBeenCalled();
      now += 1000; handle.render();
      expect(d.active()?.id).toBe('fc-message');
      d.q('fc-accept').focus(); d.q('fc-accept').fire('click');
      expect(s.port.accept).toHaveBeenCalledOnce();
    } finally { handle.dispose(); }
  });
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

describe('3248 a refused invitation to two against two', () => {
  const view = { state: 'unavailable', name: 'Ada', seconds: 0, rules: { mode: 'online', turbo: false, setsMode: 1, custom: {}, team: {} } } as unknown as ChallengeView;
  it('names a reload only where two against two is surely missing', () => {
    expect(challengeMessage(view, false)).toBe(t('screens.challenge.teamUnavailable', { name: 'Ada' }));
    expect(challengeMessage(view, true)).toBe(t('screens.challenge.teamNotNow', { name: 'Ada' }));
  });
});
