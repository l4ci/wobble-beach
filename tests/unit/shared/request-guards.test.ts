import { describe, expect, it } from 'vitest';
import {
  ROUTES, isBoardEntryWrite, isBoardHiddenWrite, isBoardVisibilityWrite, isFriendRequestWrite, isFriendSettingsWrite,
  isMatchPublicIdCheck, isPresenceSettingsWrite, isReferralPendingRequest, parseClientMsg, weeklyEventAt, type Check,
} from '@wobble/shared/protocol';

// #2475: every request body and client signal message refuses an unknown top-level key; nested objects keep their rules.
const PUBLIC_ID = 'A'.repeat(22);
const look = { skin: 'skin:a', parts: [], color: 'color:a', ball: 'ball:a' };
const guards: [string, Check<unknown>, object][] = [
  ['board entry', isBoardEntryWrite, { profileId: 'p1', name: 'Nina', country: 'DE', chosen: false, look }],
  ['board visibility', isBoardVisibilityWrite, { visibility: 'private' }],
  ['board hidden', isBoardHiddenWrite, { hidden: true }],
  ['friend request', isFriendRequestWrite, { publicId: PUBLIC_ID }],
  ['friend settings', isFriendSettingsWrite, { allowRequests: true }],
  ['presence settings', isPresenceSettingsWrite, { showStatus: false }],
  ['referral pending', isReferralPendingRequest, { code: 'ABCD2345' }],
  ['match public id', isMatchPublicIdCheck, { publicId: PUBLIC_ID }],
];

describe('shared request guards', () => {
  it.each(guards)('%s accepts its body and refuses it with an extra key', (_name, guard, body) => {
    expect(guard(body)).toBe(true);
    expect(guard({ ...body, extra: 1 })).toBe(false);
  });
  it('keeps the nested look lenient: a board entry look may carry extra keys', () => {
    expect(isBoardEntryWrite({ profileId: 'p1', name: 'Nina', country: 'DE', chosen: false, look: { ...look, extra: 1 } })).toBe(true);
  });
});

/** The request guard of a route, or a marker when the route has none. */
const check = (route: { req?: Check<unknown> }, body: unknown): boolean | 'no guard' => route.req ? route.req(body) : 'no guard';
const accountBodies: [string, { req?: Check<unknown> }, object][] = [
  ['login', ROUTES.accountLogin, { email: 'p@example.com', lang: 'de' }],
  ['login without lang', ROUTES.accountLogin, { email: 'p@example.com' }],
  ['confirm', ROUTES.accountConfirm, { token: 't' }],
  ['login code', ROUTES.accountLoginCode, { code: '123456' }],
  ['delete link', ROUTES.accountDeleteLink, { lang: 'de' }],
  ['delete link without lang', ROUTES.accountDeleteLink, {}],
  ['delete', ROUTES.accountDelete, { token: 't', confirm: true }],
  ['sign out other devices code', ROUTES.accountLogoutOthersCode, { lang: 'de' }],
  ['sign out other devices code without lang', ROUTES.accountLogoutOthersCode, {}],
  ['sign out other devices', ROUTES.accountLogoutOthers, { code: '123456', confirm: true }],
  ['saves write', ROUTES.accountSavesWrite, { collection: [], revision: 0 }],
  ['saves select', ROUTES.accountSavesSelect, { local: [], accountRevision: 0, deviceRevision: 0, choice: 'local' }],
  // Released client v0.13.0 sends localBackups; the server accepts and ignores it.
  ['saves select with localBackups', ROUTES.accountSavesSelect, { local: [], accountRevision: 0, deviceRevision: 0, choice: 'local', localBackups: [[]] }],
];

describe('account request guards', () => {
  it.each(accountBodies)('%s accepts its keys and refuses an extra key', (_name, route, body) => {
    expect(check(route, body)).toBe(true);
    expect(check(route, { ...body, extra: 1 })).toBe(false);
  });
  it('leaves the field values to the routes', () => {
    expect(check(ROUTES.accountLogin, { email: 42 })).toBe(true);
    expect(check(ROUTES.accountDelete, { token: 1, confirm: 'no' })).toBe(true);
  });
});

describe('parseClientMsg refuses unknown top-level keys', () => {
  const event = weeklyEventAt(Date.parse('2026-11-14T12:00:00Z'));
  // The audited client shapes: a playlist with extra nested keys (rules, startsAt) and an ICE candidate with browser keys.
  const playlist = { kind: event.kind, catalogVersion: event.catalogVersion, weekId: event.weekId, eventId: event.eventId, rules: {}, startsAt: 0 };
  const candidate = { candidate: 'candidate:1 1 udp 1 1.2.3.4 5 typ host', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'abcd' };
  const messages: object[] = [
    { t: 'event-info' },
    { t: 'leave' },
    { t: 'playlist', playlist },
    { t: 'turn', turnUser: 'u1', request: 1 },
    { t: 'match', running: true },
    { t: 'create', turnUser: 'u1', playlist, name: 'Nina', lang: 'en' },
    { t: 'join', code: 'ABCDEF', turnUser: 'u1', seat: 's1' },
    { t: 'quick', build: 'b1', turnUser: 'u1', playlist },
    { t: 'ranked', build: 'b1', pass: 'p1', turnUser: 'u1' },
    { t: 'signal', data: { kind: 'ice', candidate } },
    { t: 'signal', data: { kind: 'offer', sdp: 'v=0' } },
  ];
  it.each(messages)('accepts $t and refuses it with an extra key', msg => {
    expect(parseClientMsg(JSON.stringify(msg))).not.toBeNull();
    expect(parseClientMsg(JSON.stringify({ ...msg, extra: 1 }))).toBeNull();
  });
  it('keeps the value leniency: invalid optional fields are dropped, not refused', () => {
    expect(parseClientMsg(JSON.stringify({ t: 'create', turnUser: '', name: 5, lang: 'fr' }))).toEqual({ t: 'create' });
    expect(parseClientMsg(JSON.stringify({ t: 'join', code: 'ABCDEF', seat: 'x'.repeat(1000) }))).toEqual({ t: 'join', code: 'ABCDEF' });
  });
});
