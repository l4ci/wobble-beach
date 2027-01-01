import { afterEach, describe, expect, it, vi } from 'vitest';
import { SPINNER_INTERVAL_MS } from '../../../src/ui/components/spinner';
import { setLang } from '../../../src/i18n';
import { spectatorChoice } from '../../../src/ui/components/spectator-choice';
import { HOST_WAIT_MS, failureOf, signalUrlFor } from '../../../src/app/online-service';
import { RANKED, TEAM_ROOM, UNRATED } from '../../../src/config/match-policy';
import { SIGNAL_IDLE_MS } from '../../../packages/shared/src/protocol';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { HandshakeError } from '../../../src/net/handshake';
import { ConnectError, EventConnectError } from '../../../src/net/webrtc';
import { QuickNobody } from '../../../src/app/online/quick-match';
import type { OnlineFailure, OnlineView } from '../../../src/config/online-view';
import { endModel, mountOnlineEnd } from '../../../src/ui/screens/online-end';
import { mountOnlinePause, pauseNote } from '../../../src/ui/screens/online-pause';
import { isCompleteCode, normalizeCode } from '../../../src/ui/screens/online-lobby';
import { linkLabel, mountOnlineStatus, roomFromSearch, roomLink, ruleLabels, statusModel, type OnlineStatusPorts } from '../../../src/ui/screens/online-status';
import type { RatingRead } from '../../../src/ui/contracts/online';
import { FakeDoc } from './play-screen-dom';
import { stubDocument } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { OnlineEndPorts } from '../../../src/ui/screens/online-end';
import type { OnlinePausePorts } from '../../../src/ui/screens/online-pause';

// The board loads its invite row on first use: each test waits for it, so a late row never draws without a document.
await import('../../../src/ui/components/invite-row');

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
// The real timer logic on a stub host: the tree DOM does not draw the ball's SVG.
vi.mock('../../../src/ui/components/spinner', async orig => {
  const real = await orig<typeof import('../../../src/ui/components/spinner')>();
  const host = { innerHTML: '', querySelector: () => ({ replaceChildren() {} }) } as unknown as HTMLElement;
  return { ...real, mountSpinner: (_: HTMLElement, rand?: () => number, live?: () => boolean) => real.mountSpinner(host, rand, live) };
});

const view = (over: Partial<OnlineView['conn']> = {}, rest: Partial<OnlineView> = {}): OnlineView => ({
  reach: 'ok', side: 0, rules: { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } },
  cosmetics: [{ name: 'Ann', color: 'Orange', country: 'DE', level: 4 }, { name: 'Ben', color: 'Blau', country: 'XX', level: null }], phase: 'idle', pauseRemote: null, reconnectLeft: 0, pauseLeft: 60, pauseHeld: false, pauseBudgetLeft: [30, 30], canEndPause: false, connectionAlive: true, message: '', afk: [{ warning: false, left: 0 }, { warning: false, left: 0 }],
  conn: { phase: 'idle', role: null, code: '', error: null, pairType: null, rematch: { mine: false }, quick: false, alternatives: false, background: false, acceptLeft: null, policy: UNRATED, searchSince: 0, ...over },
  ...rest,
});

describe('T3 private reservation status', () => {
  it('3248 lets the host of a reserved room for two against two start', () => {
    const found = (role: 'host' | 'guest') => view({ phase: 'found', role, code: 'ABCD', privateRoom: true, policy: TEAM_ROOM });
    expect(statusModel(found('host'), true)).toMatchObject({ canStart: true, code: null, canShare: false });
    expect(statusModel(found('guest'), true)).toMatchObject({ canStart: false });
  });

  it.each(['waiting', 'connecting', 'found'] as const)('never exposes a private code or room controls while %s', phase => {
    for (const role of ['host', 'guest'] as const) {
      const privateView = view({ phase, role, code: 'ABCD' });
      Object.assign(privateView.conn, { privateRoom: true });
      const model = statusModel(privateView, true);
      expect(model.code).toBeNull();
      expect(model.detail).not.toContain('ABCD');
      if (phase === 'found' && role === 'guest') expect(model.detail).toBe('');
      expect(model).toMatchObject({ canStart: false, canShare: false, showLink: false });
    }
  });
});

describe('who may watch (#2895)', () => {
  const { pills } = spectatorChoice({ none: () => false, choose() {} }), rules = [{ label: 'bis 21' }];
  const labels = (phase: 'found' | 'waiting', spectators?: OnlineView['spectators']) => pills(view({ phase, role: 'guest', code: 'ABCD' }, { spectators }), rules).map(p => p.label);
  it('is the last pill of a found match, and only when the host was asked', () => {
    expect(labels('found', 'none')).toEqual(['bis 21', 'Zuschauer: Keine']);
    expect(labels('found', 'friends')).toEqual(['bis 21', 'Zuschauer: Freunde']);
    expect(labels('found')).toEqual(['bis 21']);
    expect(labels('waiting', 'none')).toEqual(['bis 21']);
  });
});

describe('statusModel: Ranked (#1330)', () => {
  const waiting = (since: number) => view({ phase: 'waiting', quick: true, policy: RANKED, searchSince: since });
  it('waits with the elapsed m:ss and offers Quick match only from 30 s, never by itself', () => {
    const early = statusModel(waiting(1000), true, 1000 + 29_999);
    expect(early.title).toBe('Suche einen Ranked-Gegner …');
    expect(early.detail).toBe('0:29');
    expect(early.canQuickInstead).toBe(false);
    expect(statusModel(waiting(1000), true, 1000 + 30_000).canQuickInstead).toBe(true);
    expect(statusModel(waiting(0), true, 65_000).detail).toBe('1:05');
    expect(statusModel(waiting(0), true, 65_000)).toMatchObject({ canBot: false, canShare: false });
  });
  it('2926 offers the other mode only while somebody waits there and this search still waits', () => {
    const search = (rankedMode: 'classic' | 'turbo' | null, over: Partial<OnlineView['conn']> = {}) => statusModel(view({ phase: 'waiting', quick: true, policy: RANKED, rankedMode, otherWaits: true, searchSince: 0, ...over }), true, 14_000).switchTo;
    expect([search('turbo'), search('classic')]).toEqual(['classic', 'turbo']);
    expect(search('turbo', { otherWaits: false })).toBeNull();
    expect(search(null)).toBeNull();
    expect(search('turbo', { phase: 'connecting' })).toBeNull();
    expect(search('turbo', { phase: 'failed', error: 'other' })).toBeNull();
  });
  it('an ordinary quick search never offers it', () => {
    expect(statusModel(view({ phase: 'waiting', quick: true }), true, 99_000).canQuickInstead).toBe(false);
  });
  it('signed out: asks to sign in, with the sign-in way', () => {
    const m = statusModel(view({ phase: 'failed', error: 'signin' }), true);
    expect(m.title).toBe('Für Ranked musst du angemeldet sein');
    expect(m.canSignIn).toBe(true);
  });
  it('a failed Ranked says so and offers no sign-in', () => {
    const m = statusModel(view({ phase: 'failed', error: 'ranked', quick: true, policy: RANKED }), true);
    expect(m.title).toBe('Ranked konnte nicht starten. Versuche es erneut.');
    expect(m.canSignIn).toBe(false);
  });
});

describe('endModel: Ranked (#1330)', () => {
  it('offers no rematch and says so; an ordinary match still does', () => {
    const ended = (ranked: boolean) => endModel('online', view({ policy: ranked ? RANKED : UNRATED }, { phase: 'ended' }));
    expect(ended(true)).toMatchObject({ rematchDisabled: true, newRoom: false, note: 'Ranked: keine Revanche möglich.' });
    expect(ended(false).rematchDisabled).toBe(false);
  });
});

describe('endModel: "Nochmal Ranked" (#1425)', () => {
  const ranked = (rest: Partial<OnlineView> = {}, conn: Partial<OnlineView['conn']> = {}) => view({ policy: RANKED, quick: true, ...conn }, { phase: 'ended', connectionAlive: true, ...rest });
  it('where a ranked search can start, Nochmal Ranked takes the place of the locked Rematch and the no-rematch note goes', () => {
    expect(endModel('online', ranked(), undefined, true)).toMatchObject({ rankedAgain: true, rematchLabel: 'Nochmal Ranked', rematchDisabled: false, newRoom: false, note: '' });
    expect(endModel('online', ranked({ message: 'X' }), undefined, true).note).toBe('X');
  });
  it('offers it after a lost link too: the search goes to the server, not to the old opponent', () => {
    expect(endModel('online', ranked({ connectionAlive: false }, { error: 'closed' }), undefined, true)).toMatchObject({ rankedAgain: true, rematchDisabled: false, newRoom: false });
  });
  it('where it cannot start, the screen stays as before: Rematch locked, no new room', () => {
    expect(endModel('online', ranked(), undefined, false)).toMatchObject({ rankedAgain: false, rematchLabel: 'Rematch', rematchDisabled: true, newRoom: false, note: 'Ranked: keine Revanche möglich.' });
    expect(endModel('online', ranked())).toMatchObject({ rankedAgain: false, rematchDisabled: true, note: 'Ranked: keine Revanche möglich.' });
    expect(endModel('online', ranked({ message: 'X' }), undefined, false).note).toBe('X · Ranked: keine Revanche möglich.');
  });
  it('an unranked match is unchanged: Rematch as today, whether or not ranked could start', () => {
    for (const ready of [true, false]) {
      expect(endModel('online', view({}, { phase: 'ended', connectionAlive: true }), undefined, ready)).toMatchObject({ rankedAgain: false, rematchLabel: 'Rematch', rematchDisabled: false, newRoom: false });
      expect(endModel('online', view({}, { phase: 'ended', connectionAlive: false }), undefined, ready)).toMatchObject({ rankedAgain: false, rematchDisabled: true, newRoom: true });
    }
  });
  it('speaks the language of the screen', () => {
    try { setLang('en'); expect(endModel('online', ranked(), undefined, true).rematchLabel).toBe('Ranked again'); } finally { setLang('de'); }
  });
});

describe('mountOnlineEnd: "Nochmal Ranked" (#1425)', () => {
  afterEach(async () => { await vi.dynamicImportSettled(); vi.unstubAllGlobals(); });
  const SESSION = { accountId: 'a', isAdmin: false, csrfToken: 'x' };
  function mount(account: { enabled?: boolean; ready?: boolean; signedIn: boolean }, reach: OnlineView['reach'] = 'ok', rankedMode: 'classic' | 'turbo' | null = null) {
    const searched: unknown[] = [];
    const listeners: Record<string, Record<string, () => void>> = {};
    const button = (id: string) => ({ hidden: false, disabled: false, textContent: '', addEventListener: (type: string, fn: () => void) => { (listeners[id] ??= {})[type] = fn; } });
    const rematch = button('rematch');
    const nodes: Record<string, unknown> = { '#oe-rematch': rematch, '#oe-mode': { hidden: true, textContent: '' }, '#oe-leave': button('leave'), '#oe-note': button('note'), '#oe-newroom': button('newroom'), '#oe-friend-row': { hidden: true }, '#oe-friend': { hidden: false, disabled: false, textContent: '', addEventListener() {} }, '#oe-friend-note': { textContent: '' }, '#oe-rating': { hidden: true, dataset: {}, innerHTML: '' }, '.awards': { replaceChildren: vi.fn() } };
    const element = { hidden: true, classList: { toggle: vi.fn() }, querySelectorAll: () => [], querySelector: (selector: string) => nodes[selector] };
    stubDocument({ activeElement: null, addEventListener() {}, getElementById: (id: string) => id === 'help' ? { insertAdjacentHTML() {} } : element });
    const calls: string[] = [];
    const note = (name: string) => () => { calls.push(name); };
    const ctx = fakePorts<OnlineEndPorts>({
      session: { mode: 'online', lastAwards: [null, null] },
      query: { features: { progression: true }, online: view({ policy: RANKED, quick: true, rankedMode }, { phase: 'ended', connectionAlive: true, reach }) },
      actions: { exitToMenu: note('exitToMenu'), online: { rematch: note('rematch'), ranked: (mode?: string) => { calls.push('ranked'); searched.push(mode); }, leave: note('leave'), host: note('host') } },
      router: { show: (id: string) => { calls.push(`show:${id}`); } },
      screens: { onlineStatus: { open: (how: string) => { calls.push(`status.open:${how}`); } } },
      cloud: {
        account: { ready: account.ready ?? true, view: { enabled: account.enabled ?? true, session: account.signedIn ? SESSION : null } },
        friendOffer: { publicId: () => null, send: async () => ({ ok: false, error: 'offline' }) }, friends: { view: () => ({ status: 'off', reply: null, pending: [] }) },
      },
    });
    mountOnlineEnd(ctx).render();
    return { rematch, click: () => listeners.rematch.click(), calls, searched };
  }
  it('signed in, server reachable: Nochmal Ranked starts a new ranked search, never a rematch', () => {
    const { rematch, click, calls } = mount({ signedIn: true });
    expect(rematch).toMatchObject({ textContent: 'Nochmal Ranked', disabled: false, hidden: false });
    click();
    expect(calls).toEqual(['leave', 'exitToMenu', 'ranked', 'status.open:again']);
  });
  it.each([['classic', 'Nochmal Classic'], ['turbo', 'Nochmal Turbo'], [null, 'Nochmal Ranked']] as const)('after a match in %s it searches in the same mode (#2926)', (mode, label) => {
    const { rematch, click, searched } = mount({ signedIn: true }, 'ok', mode);
    expect(rematch.textContent).toBe(label);
    click();
    expect(searched).toEqual([mode ?? undefined]);
  });
  it.each([
    ['signed out', { signedIn: false }, 'ok'],
    ['account lookup not settled', { signedIn: true, ready: false }, 'ok'],
    ['accounts off', { signedIn: true, enabled: false }, 'ok'],
    ['server unreachable', { signedIn: true }, 'unreachable'],
    ['browser offline', { signedIn: true }, 'offline'],
  ] as const)('%s: the locked Rematch of today, and a click does nothing', (_name, account, reach) => {
    const { rematch, click, calls } = mount(account, reach);
    expect(rematch).toMatchObject({ textContent: 'Rematch', disabled: true });
    click();
    expect(calls).toEqual([]);
  });
});

describe('statusModel', () => {
  it('shows the shared spinner only while the handshake connects', () => {
    for (const phase of ['idle', 'waiting', 'found', 'failed'] as const) expect(statusModel(view({ phase }), true).busy).toBe(false);
    expect(statusModel(view({ phase: 'connecting', role: 'host' }), true).busy).toBe(true);
    expect(statusModel(view({ phase: 'connecting', role: 'guest', code: 'ABCD' }), true).busy).toBe(true);
  });
  it('labels each peer with their own claimed country and level, host first', () => {
    const m = statusModel(view({ phase: 'found', role: 'guest' }), true);
    expect(m.players.map(p => p.label)).toEqual([{ mark: { kind: 'flag', code: 'DE' }, text: 'Ann (Lv 4)' }, { mark: { kind: 'flag', code: 'XX' }, text: 'Ben (Lv —)' }]);
    expect(m.players[0]!.spoken).toBe('Ann, Land: Deutschland, Level 4');
  });
  it('Purist hides the levels but keeps the flags', () => {
    const m = statusModel(view({ phase: 'found', role: 'guest' }), false);
    expect(m.players.map(p => p.label)).toEqual([{ mark: { kind: 'flag', code: 'DE' }, text: 'Ann' }, { mark: { kind: 'flag', code: 'XX' }, text: 'Ben' }]);
  });
  it('shows the agreed regular Best of 5 to a read-only guest; Normal speed is the default and gets no pill (#1623 AC-5)', () => {
    const online = view({ phase: 'found', role: 'guest' });
    const model = statusModel({ ...online, rules: { ...online.rules, turbo: false, setsMode: 5 } }, true);
    expect(model.rules.map(r => r.label)).toEqual(['Best of 5']);
    expect(model.canStart).toBe(false);
  });
  it('waits with the code', () => {
    const m = statusModel(view({ phase: 'waiting', role: 'host', code: 'K7QD' }), true);
    expect([m.title, m.code, m.canStart]).toEqual(['Warte auf Gegner', 'K7QD', false]);
  });
  it('shows the room link and share right away while a created room waits (issue 316)', () => {
    expect(statusModel(view({ phase: 'waiting', role: 'host', code: 'K7QD' }), true)).toMatchObject({ canShare: true, showLink: true });
    expect(statusModel(view({ phase: 'waiting', role: 'host', code: '' }), true)).toMatchObject({ canShare: false, showLink: false });
  });
  it('finds a match: both names and colours, the host rules as labels, start for the host only', () => {
    const host = statusModel(view({ phase: 'found', role: 'host', code: 'K7QD', pairType: 'host' }), true);
    expect(host.title).toBe('Match gefunden');
    expect(host.players.map(p => [p.name, p.color])).toEqual([['Ann', 'Orange'], ['Ben', 'Blau']]);
    expect(host.rules.map(r => r.label)).toEqual(['Turbo', 'Best of 3']);
    expect([host.link, host.canStart]).toEqual(['Direkt im LAN', true]);
    const guest = statusModel(view({ phase: 'found', role: 'guest', pairType: 'srflx' }), true);
    expect([guest.link, guest.canStart, guest.detail]).toEqual(['Über das Netz', false, 'Warte auf den Start durch Ann']);
  });
  it.each<[OnlineFailure, string]>([
    ['not-found', 'Raum nicht gefunden'],
    ['full', 'Raum ist voll'],
    ['no-direct', 'Keine direkte Verbindung möglich'],
    ['room-expired', 'Raum abgelaufen – erstelle einen neuen'],
    ['version', 'Andere Version – Seite neu laden'],
    ['unreachable', 'Server nicht erreichbar'],
  ])('shows %s as "%s"', (error, text) => {
    const m = statusModel(view({ phase: 'failed', error }), true);
    expect([m.title, m.canReload, m.canRetry]).toEqual([text, error === 'version', error === 'unreachable' || error === 'no-direct']);
  });
});

describe('failureOf', () => {
  it('shows a room the server dropped as expired, not as a connection failure', () => {
    expect(failureOf(new ConnectError('room-expired'))).toBe('room-expired');
  });
  it('never lets a host wait longer than the server keeps a lone host\'s room', () => {
    expect(HOST_WAIT_MS).toBeLessThanOrEqual(SIGNAL_IDLE_MS);
  });
  it('maps a connect timeout and an ICE failure to "no direct connection"', () => {
    expect(failureOf(new ConnectError('timeout'))).toBe('no-direct');
    expect(failureOf(new ConnectError('ice-failed'))).toBe('no-direct');
    expect(failureOf(new ConnectError('peer-left'))).toBe('no-direct');   // also what a changed peer fingerprint throws on reconnect
  });
  it('maps a signalling server that closed or cannot be reached to "unreachable", apart from no-direct', () => {
    expect(failureOf(new ConnectError('signaling-closed'))).toBe('unreachable');
  });
  it('keeps the room errors apart', () => {
    expect(failureOf(new ConnectError('not-found'))).toBe('not-found');
    expect(failureOf(new ConnectError('full'))).toBe('full');
  });
  it('keeps the quick-match, event and queue causes apart', () => {
    expect(failureOf(new ConnectError('queue-full'))).toBe('queue-full');
    expect(failureOf(new QuickNobody())).toBe('nobody');
    expect(failureOf(new EventConnectError('event-expired'))).toBe('event-expired');
    expect(failureOf(new EventConnectError('event-unavailable'))).toBe('event-unavailable');
  });
  it('maps a version reject of the handshake, from either side', () => {
    expect(failureOf(new HandshakeError('version'))).toBe('version');
    expect(failureOf(new HandshakeError('closed'))).toBe('closed');
    expect(failureOf(new HandshakeError('invalid'))).toBe('other');
    expect(failureOf(new Error('x'))).toBe('other');
  });
});

describe('labels and codes', () => {
  it('names the custom rules', () => {
    const r = { mode: 'online' as const, turbo: false, setsMode: 1 as const, custom: { ...CUSTOM_DEFAULT, on: true, sets: 3 as const, points: 21 } };
    expect(ruleLabels(r).slice(0, 4)).toEqual(['Eigener Modus', 'Tempo: Normal\u00a0(1×)', 'Best of 3', 'bis 21']);
  });
  it('tells a LAN pair from the rest, and says nothing while unknown', () => {
    expect([linkLabel('host'), linkLabel('relay'), linkLabel('unknown'), linkLabel(null)]).toEqual(['Direkt im LAN', 'Über das Netz', null, null]);
  });
  it('keeps only code characters, upper case, four of them', () => {
    expect(normalizeCode('zz-zz9')).toBe('ZZZZ');
    expect(normalizeCode('a0o1i')).toBe('A');   // 0, O, 1, I are not in the alphabet
    expect(isCompleteCode('ZZZZ')).toBe(true);
    expect(isCompleteCode('ZZZ')).toBe(false);
  });
  it('derives the signaling url from the page', () => {
    expect(signalUrlFor({ protocol: 'https:', host: 'wobble-beach.gg' })).toBe('wss://wobble-beach.gg/api/signal');
    expect(signalUrlFor({ protocol: 'http:', host: '192.168.1.5:5173' })).toBe('ws://192.168.1.5:5173/api/signal');
  });
});

describe('endModel', () => {
  it('shows only after an online match', () => {
    expect(endModel('online', view({}, { phase: 'ended' })).visible).toBe(true);
    expect(endModel('online', view({}, { phase: 'playing' })).visible).toBe(false);
    expect(endModel('bot', view({}, { phase: 'ended' })).visible).toBe(false);
  });
  it('follows our rematch ask and locks when the other side is gone', () => {
    const at = (c: Partial<OnlineView['conn']>) => endModel('online', view(c, { phase: 'ended' }));
    expect(at({}).rematchDisabled).toBe(false);
    expect(at({ rematch: { mine: true } })).toMatchObject({ rematchDisabled: true, rematchLabel: 'Warte auf Gegner …' });
    expect(at({ error: 'closed' })).toMatchObject({ rematchDisabled: true, note: 'Der Gegner hat die Verbindung beendet' });
  });
});

describe('endModel after an abort', () => {
  it('a rematch that fails offers a new one and locks the rematch', () => {
    const m = endModel('online', view({ error: 'room-expired' }, { phase: 'ended' }));
    expect(m).toMatchObject({ rematchDisabled: true, newRoom: true, note: 'Raum abgelaufen – erstelle einen neuen' });
    expect(endModel('online', view({}, { phase: 'ended' })).newRoom).toBe(false);
  });
});

describe('pauseNote', () => {
  const at = (rest: Partial<OnlineView>, mode = 'online') => pauseNote(mode, view({}, rest));
  it('222 pause countdown and disconnected end', () => {
    const local = view({}, { phase: 'paused-local', pauseLeft: 42, pauseBudgetLeft: [12, 25] });
    expect(pauseNote('online', local)).toContain('42 s');
    expect(pauseNote('online', local)).toContain('12 s');
    const remote = view({}, { phase: 'paused-remote', pauseRemote: 'menu', side: 1, pauseLeft: 30, pauseBudgetLeft: [0, 17] });
    expect(pauseNote('online', remote)).toContain('30 s');
    expect(pauseNote('online', remote)).toContain('17 s');
    const ended = view({ error: 'closed' }, { phase: 'ended', message: 'Ann gewinnt wegen Zeitüberschreitung.', connectionAlive: false });
    expect(endModel('online', ended)).toMatchObject({ newRoom: true, rematchDisabled: true, note: ended.message });
    expect(endModel('online', view({}, { phase: 'ended', connectionAlive: false }))).toMatchObject({ newRoom: true, rematchDisabled: true });
  });
  it('347 the note says the countdown is on hold while both are paused', () => {
    const held = view({}, { phase: 'paused-local', pauseRemote: 'menu', pauseHeld: true, pauseLeft: 42 });
    expect(pauseNote('online', held)).toContain('Automatisches Ende pausiert, solange beide pausieren (42 s)');
    expect(pauseNote('online', held)).not.toContain('Automatisches Ende in');
    expect(pauseNote('online', { ...held, pauseHeld: false })).toContain('Automatisches Ende in 42 s');
  });
  it('222 pause end action rechecks live eligibility', () => {
    let online = view({}, { phase: 'paused-remote', pauseRemote: 'menu', canEndPause: true });
    const endPause = vi.fn();
    let click: () => void = () => {};
    const note = { textContent: '' };
    const button = { hidden: true, disabled: true, textContent: '', addEventListener: (_: string, handler: () => void) => { click = handler; } };
    const afkEl = { hidden: true, textContent: '' };
    const title = { textContent: '', removeAttribute() {} };   // the board ribbon (#1621)
    const element = { hidden: true, querySelector: (selector: string) => selector === '#op-note' ? note : selector === '#op-end' ? button : selector.endsWith('h1') ? title : afkEl };
    stubDocument({ activeElement: null, addEventListener() {}, getElementById: (id: string) => id === 'help' ? { insertAdjacentHTML() {} } : element });
    try {
      const ctx = fakePorts<OnlinePausePorts>({ session: { mode: 'online' }, query: { get online() { return online; } }, actions: { online: { endPause } } });
      const screen = mountOnlinePause(ctx);
      screen.render();
      expect([element.hidden, button.hidden, button.disabled]).toEqual([false, false, false]);
      click();
      expect(endPause).toHaveBeenCalledTimes(1);
      online = { ...online, canEndPause: false };
      click();
      expect(endPause).toHaveBeenCalledTimes(1);
      screen.render();
      expect([button.hidden, button.disabled]).toEqual([true, true]);
      online = { ...online, phase: 'paused-local', canEndPause: true };
      screen.render();
      click();
      expect(button.hidden).toBe(true);
      expect(endPause).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });
  it('967 the overlay shows the reconnect note while the link is lost and hides it after the relink', () => {
    let online = view({}, { phase: 'reconnecting', reconnectLeft: 7 });
    const note = { textContent: '' };
    const button = { hidden: true, disabled: true, textContent: '', addEventListener: () => {} };
    const afkEl = { hidden: true, textContent: '' };
    const title = { textContent: '', removeAttribute() {} };   // the board ribbon (#1621)
    const element = { hidden: true, querySelector: (selector: string) => selector === '#op-note' ? note : selector === '#op-end' ? button : selector.endsWith('h1') ? title : afkEl };
    stubDocument({ activeElement: null, addEventListener() {}, getElementById: (id: string) => id === 'help' ? { insertAdjacentHTML() {} } : element });
    try {
      const ctx = fakePorts<OnlinePausePorts>({ session: { mode: 'online' }, query: { get online() { return online; } }, actions: { online: { endPause() {} } } });
      const screen = mountOnlinePause(ctx);
      screen.render();
      expect([element.hidden, note.textContent]).toEqual([false, 'Verbindung unterbrochen – noch 7 s']);
      expect(title.textContent).toBe('Verbindung unterbrochen');   // the board ribbon names the state (#1621)
      online = { ...online, phase: 'playing' };
      screen.render();
      expect([element.hidden, note.textContent]).toEqual([true, '']);
    } finally { vi.unstubAllGlobals(); }
  });
  it('names the reason of the other side and counts the reconnect window', () => {
    expect(at({ phase: 'paused-remote', pauseRemote: 'menu' })).toBe('Gegner pausiert (Menü) · Automatisches Ende in 60 s · Dein Pausenkonto: 30 s');
    expect(at({ phase: 'paused-remote', pauseRemote: 'focus' })).toBe('Gegner pausiert (Fenster verlassen) · Automatisches Ende in 60 s · Dein Pausenkonto: 30 s');
    expect(at({ phase: 'reconnecting', reconnectLeft: 7 })).toBe('Verbindung unterbrochen – noch 7 s');
  });
  it('says nothing while playing, after the end, or in another mode', () => {
    expect(at({ phase: 'playing' })).toBe('');
    expect(at({ phase: 'ended' })).toBe('');
    expect(at({ phase: 'paused-remote', pauseRemote: 'menu' }, 'bot')).toBe('');
  });
});

describe('the alternatives of a quick-match search (issue 205)', () => {
  it('offers the room code, sharing and a bot after the quick-search timeout', () => {
    const early = statusModel(view({ phase: 'waiting', role: 'host', code: 'K7QD', quick: true, alternatives: false }), true);
    expect([early.title, early.code, early.canShare, early.canBot]).toEqual(['Suche Gegner …', null, false, false]);
    const late = statusModel(view({ phase: 'waiting', role: 'host', code: 'K7QD', quick: true, alternatives: true }), true);
    expect([late.title, late.code, late.canShare, late.canBot]).toEqual(['Suche Gegner …', 'K7QD', true, true]);
    expect(late.detail).toBe('0:00 · Noch niemand da. Teile den Link oder spiel so lange gegen den Bot.');
  });
  it('offers nothing before the server named the room', () => {
    const m = statusModel(view({ phase: 'waiting', quick: true, alternatives: true }), true);
    expect([m.code, m.canShare, m.canBot]).toEqual([null, false, true]);
  });
  it('is no quick search for a room opened by code', () => {
    const m = statusModel(view({ phase: 'waiting', role: 'host', code: 'K7QD', alternatives: true }), true);
    expect([m.canShare, m.canBot]).toEqual([true, false]);
  });
});

describe('room links', () => {
  afterEach(() => setLang('de'));
  it('builds a sanitized localized invitation with its screen destination', () => {
    const loc = { origin: 'https://wobble-beach.gg', pathname: '/', search: '?token=secret&wbdebug=1', hash: '#account-token=secret' };
    expect(roomLink(loc, 'k7qd')).toBe('https://wobble-beach.gg/de/?room=K7QD');
    setLang('en');
    expect(roomLink({ ...loc, pathname: '/de/' }, 'K7QD')).toBe('https://wobble-beach.gg/en/?room=K7QD');
    expect(roomLink({ ...loc, pathname: '/dist/de/' }, 'K7QD')).toBe('https://wobble-beach.gg/dist/en/?room=K7QD');
    expect(roomLink({ ...loc, pathname: '/dist/de/index.html' }, 'K7QD')).toBe('https://wobble-beach.gg/dist/de/index.html?room=K7QD');
    expect(roomLink({ ...loc, pathname: '/dist/index.html' }, 'K7QD')).toBe('https://wobble-beach.gg/dist/index.html?room=K7QD');
    expect(roomLink(loc, 'ABC1')).toBeNull();
    expect(roomLink(loc, 'K7QD&token=secret')).toBeNull();
  });
  it('reads a complete code from the address, upper-cased', () => {
    expect(roomFromSearch('?room=abcd')).toBe('ABCD');
    expect(roomFromSearch('?wbdebug=1&room=K7QD')).toBe('K7QD');
    expect(roomFromSearch('?room=ZZ')).toBeNull();
    expect(roomFromSearch('?room=ABC1')).toBeNull();
    expect(roomFromSearch('')).toBeNull();
  });
});

describe('the own rating on the Ranked search (#1426)', () => {
  afterEach(async () => { await vi.dynamicImportSettled(); vi.unstubAllGlobals(); });
  const flush = () => new Promise(r => setTimeout(r, 0));
  const rankedWaiting = (since: number) => view({ phase: 'waiting', quick: true, policy: RANKED, searchSince: since });

  /** The status screen in the tree DOM; every rating read waits until the test answers it. */
  function screen(withRating = true) {
    const doc = new FakeDoc();
    stubDocument(doc);
    const menu = doc.createElement('div'); menu.id = 'menu'; doc.index(menu);
    menu.insertAdjacentHTML('beforeend', '<div id="m-title"></div><div id="m-online" hidden></div><div id="m-sub" hidden></div>');   // the board ribbon (#1623)
    let online = view();
    const reads: { signal: AbortSignal; mode: string; answer(r: RatingRead): void }[] = [];
    const rating = { read: (signal: AbortSignal, mode: string) => new Promise<RatingRead>(answer => { reads.push({ signal, mode, answer }); }) };
    const leave = vi.fn(() => { online = view(); }), ranked = vi.fn();
    const home = { to: vi.fn(), title: vi.fn(), back: vi.fn() };
    const ctx = {
      router: { show: vi.fn() }, home, query: { get online() { return online; } }, session: { purist: false },
      actions: { online: { leave, ranked, quick: vi.fn(), retry: vi.fn(), start: vi.fn(), playBotWhileWaiting: vi.fn() } },
      cloud: withRating ? { rating } : null,
    } as unknown as OnlineStatusPorts;
    const handle = mountOnlineStatus(menu as unknown as HTMLElement, ctx);
    const line = () => doc.getElementById('os-rating')!;
    const show = (v: OnlineView) => { online = v; handle.render(); };
    return { reads, line, show, home, ranked, doc, get: (id: string) => doc.getElementById(id)!, back: () => doc.getElementById('os-back')!.click(), title: () => doc.getElementById('os-title')!.textContent, el: handle.el };
  }

  it.each([['turbo', 'classic', 'Classic'], ['classic', 'turbo', 'Turbo']] as const)('a %s search says that somebody waits in the other mode; one tap changes to it (#2926)', (rankedMode, other, name) => {
    const s = screen(), search = (otherWaits: boolean) => view({ phase: 'waiting', quick: true, policy: RANKED, rankedMode, otherWaits, searchSince: 1 });
    s.show(search(false));
    expect([s.get('os-other').hidden, s.get('os-switch').hidden]).toEqual([true, true]);
    s.show(search(true));
    expect(s.get('os-other')).toMatchObject({ hidden: false, textContent: `In ${name} wartet gerade jemand.` });
    expect(s.get('os-switch')).toMatchObject({ hidden: false, textContent: `Zu ${name} wechseln` });
    expect(s.ranked).not.toHaveBeenCalled();
    s.get('os-switch').click();
    expect(s.ranked).toHaveBeenCalledExactlyOnceWith(other);
    s.show(search(false));
    s.get('os-switch').click();   // a tap that lands after the hint went
    expect(s.ranked).toHaveBeenCalledTimes(1);
    expect([s.get('os-other').hidden, s.get('os-switch').hidden]).toEqual([true, true]);
  });

  it.each(['classic', 'turbo'] as const)('a %s search reads and names the rating of this mode (#2926)', async rankedMode => {
    const s = screen();
    s.show(view({ phase: 'waiting', quick: true, policy: RANKED, rankedMode, searchSince: 1 }));
    expect(s.reads.map(r => r.mode)).toEqual([rankedMode]);
    s.reads[0]!.answer({ state: 'rated', rating: 1031, provisional: false });
    await flush();
    expect(s.line().textContent).toBe(`Deine ${rankedMode === 'turbo' ? 'Turbo' : 'Classic'}-Wertung: 1031`);
  });
  it('the pass reply names another mode than the search began with: title and rating line follow it (#2926)', async () => {
    const s = screen();
    s.show(view({ phase: 'waiting', quick: true, policy: RANKED, rankedMode: 'classic', searchSince: 1 }));
    s.show(view({ phase: 'waiting', quick: true, policy: RANKED, rankedMode: null, searchSince: 1 }));
    expect(s.title()).toBe('Suche einen Ranked-Gegner …');
    expect(s.reads).toHaveLength(2);
    expect(s.reads[0]!.signal.aborted).toBe(true);
    s.reads[0]!.answer({ state: 'rated', rating: 1, provisional: false });
    s.reads[1]!.answer({ state: 'rated', rating: 1204, provisional: false });
    await flush();
    expect(s.line().textContent).toBe('Deine Wertung: 1204');
  });

  it('stops the spinner timer once the board is hidden or left; render starts it again (#1623)', () => {
    vi.useFakeTimers();
    try {
      const s = screen(false), searching = view({ phase: 'waiting', quick: true });
      s.el.hidden = false; s.show(searching);
      expect(vi.getTimerCount()).toBe(1);
      s.el.hidden = true;   // Settings opens in the middle of the search: the router hides the board
      vi.advanceTimersByTime(SPINNER_INTERVAL_MS);
      expect(vi.getTimerCount()).toBe(0);
      s.el.hidden = false; s.show(searching);   // Settings closes: the board is shown and rendered again
      expect(vi.getTimerCount()).toBe(1);
      s.back();
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it('rated: "Deine Wertung" with plain digits, one read per search', async () => {
    const s = screen();
    s.show(rankedWaiting(1000));
    s.show(rankedWaiting(1000));   // the timer ticks: the same search, no second read
    expect(s.reads).toHaveLength(1);
    expect(s.line().hidden).toBe(true);
    s.reads[0].answer({ state: 'rated', rating: 1012, provisional: false });
    await flush();
    expect(s.line()).toMatchObject({ hidden: false, textContent: 'Deine Wertung: 1012' });
  });
  it('a provisional rating says so', async () => {
    const s = screen();
    s.show(rankedWaiting(1000));
    s.reads[0].answer({ state: 'rated', rating: 1499.6, provisional: true });
    await flush();
    expect(s.line().textContent).toBe('Deine vorläufige Wertung: 1500');
  });
  it('unrated: "Noch keine Wertung"', async () => {
    const s = screen();
    s.show(rankedWaiting(1000));
    s.reads[0].answer({ state: 'unrated' });
    await flush();
    expect(s.line()).toMatchObject({ hidden: false, textContent: 'Noch keine Wertung' });
  });
  it('error: the line stays hidden and the search runs on', async () => {
    const s = screen();
    s.show(rankedWaiting(1000));
    s.reads[0].answer({ state: 'error' });
    await flush();
    expect(s.line().hidden).toBe(true);
    expect(s.title()).toBe('Suche einen Ranked-Gegner …');
  });
  it('Quick-Match never reads or shows the rating; without the port there is no line', () => {
    const s = screen();
    s.show(view({ phase: 'waiting', quick: true }));
    expect(s.reads).toHaveLength(0);
    expect(s.line().hidden).toBe(true);
    const off = screen(false);
    off.show(rankedWaiting(1000));
    expect(off.line().hidden).toBe(true);
  });
  it('Cancel aborts the read; its late answer paints nothing', async () => {
    const s = screen();
    s.show(rankedWaiting(1000));
    s.back();
    expect(s.home.back).toHaveBeenCalledExactlyOnceWith('lobby');   // no start recorded: back to the lobby
    expect(s.reads[0].signal.aborted).toBe(true);
    s.reads[0].answer({ state: 'rated', rating: 1012, provisional: false });
    await flush();
    expect(s.line().hidden).toBe(true);
  });
  it('a late answer never paints into a later search ("Lieber Quick-Match", then Ranked again)', async () => {
    const s = screen();
    s.show(rankedWaiting(1000));
    s.show(view({ phase: 'waiting', quick: true }));   // Quick match instead
    expect(s.reads[0].signal.aborted).toBe(true);
    s.show(rankedWaiting(9000));
    expect(s.reads).toHaveLength(2);
    s.reads[0].answer({ state: 'rated', rating: 1111, provisional: false });
    await flush();
    expect(s.line().hidden).toBe(true);
    s.reads[1].answer({ state: 'unrated' });
    await flush();
    expect(s.line().textContent).toBe('Noch keine Wertung');
  });
});


describe('quick search clock (#2310)', () => {
  it('uses the ranked m:ss clock from this search, also with alternatives', () => {
    for (const alternatives of [false, true]) {
      const v = view({ phase: 'waiting', quick: true, alternatives, searchSince: 5000 });
      expect(statusModel(v, true, 5999).detail).toMatch(/^0:00/);
      expect(statusModel(v, true, 6000).detail).toMatch(/^0:01/);
      expect(statusModel(v, true, 70000).detail).toMatch(/^1:05/);
    }
  });
});


describe('failure recovery (#2311)', () => {
  const failures: OnlineFailure[] = ['not-found', 'full', 'no-direct', 'version', 'closed', 'room-expired', 'queue-full', 'nobody', 'other', 'event-expired', 'event-unavailable', 'signin', 'ranked', 'unreachable'];
  it.each(failures)('%s offers an action besides closing', error => {
    const m = statusModel(view({ phase: 'failed', error }), true);
    expect(m.title.length).toBeGreaterThan(0);
    expect(m.canRetry || m.canReload || m.canSignIn || m.canQuickInstead || m.canBot).toBe(true);
  });
  it('offers retry and a bot when no direct connection works', () => {
    expect(statusModel(view({ phase: 'failed', error: 'no-direct' }), true)).toMatchObject({ canRetry: true, canBot: true });
  });
  it.each(['not-found', 'full', 'closed', 'room-expired'] as const)('%s offers quick match', error => {
    expect(statusModel(view({ phase: 'failed', error }), true).canQuickInstead).toBe(true);
  });
  it('offers a bot when nobody is around', () => {
    expect(statusModel(view({ phase: 'failed', error: 'nobody' }), true).canBot).toBe(true);
  });
});
