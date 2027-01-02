import { bool, exact, lit, obj, opt, str, type Check } from './check';

/** The reminders (#3211), in the order of their switches; all off until the player switches them on. */
export const PUSH_REMINDERS = ['quests', 'season', 'news', 'playtest'] as const;
export type PushReminder = (typeof PUSH_REMINDERS)[number];
/** The switches a player has per device (#3210). Stored choices need no migration for a new one. */
export const PUSH_SWITCHES = ['invite', 'ready', 'friend', 'tournament', ...PUSH_REMINDERS] as const;
export type PushSwitch = (typeof PUSH_SWITCHES)[number];
/** What one message is about; the service worker and the client read it from the payload. */
export type PushType = 'invite' | 'ready' | 'friend-request' | 'friend-accepted' | 'tournament-start' | 'tournament-turn' | PushReminder | 'test';
/**
 * The places a tapped message can open (`/#push=<place>`); a tournament tap also names its room. `public/sw.js` lists
 * them by hand, as it has no build step: `tests/unit/app/push/tap.test.ts` compares the two.
 */
export const PUSH_PLACES = ['invite', 'ready', 'friends', 'goals', 'season', 'news', 'playtest'] as const;
export type PushPlace = (typeof PUSH_PLACES)[number];
/** What the server may send as `url`. */
export type PushPath = '/' | `/#push=${PushPlace}` | `/#push=tournament&room=${string}`;
/** The decrypted payload. `url` is relative to the game's origin. */
export interface PushPayload { type: PushType; title: string; body: string; url: PushPath }

/** `enabled` is the main switch of the device; off keeps the other choices. `quiet`: no message from 22:00 to 8:00. */
export interface PushSettings { enabled: boolean; types: Record<PushSwitch, boolean>; quiet: boolean }
/** Whether a switch is on before the player chose, per type. */
export const PUSH_DEFAULTS: Record<PushSwitch, boolean> = { invite: true, ready: true, friend: true, tournament: true, quests: false, season: false, news: false, playtest: false };
export const defaultPushSettings = (): PushSettings => ({ enabled: true, types: { ...PUSH_DEFAULTS }, quiet: true });
export const isPushSettings: Check<PushSettings> = exact<PushSettings>({
  enabled: bool,
  types: exact<Record<PushSwitch, boolean>>({ invite: bool, ready: bool, friend: bool, tournament: bool, quests: bool, season: bool, news: bool, playtest: bool }),
  quiet: bool,
});

/** Longest push service address the server stores. */
export const PUSH_ENDPOINT_MAX = 1024;
const endpoint = str(1, PUSH_ENDPOINT_MAX);

/**
 * `PUT /account/push/subscription`: what `PushManager.subscribe` gave (keys as base64url), the language of the texts and the
 * IANA time zone for the quiet hours. Without `settings` the stored choices stay (a new device starts with the defaults).
 */
export interface PushSubscriptionWrite { endpoint: string; p256dh: string; auth: string; lang: string; timeZone: string; settings?: PushSettings }
export const isPushSubscriptionWrite: Check<PushSubscriptionWrite> = exact<PushSubscriptionWrite>({
  endpoint, p256dh: str(1, 128), auth: str(1, 64), lang: str(2, 8), timeZone: str(1, 64), settings: opt(isPushSettings),
});
/** Body of the delete and the test routes. */
export interface PushEndpoint { endpoint: string }
export const isPushEndpoint: Check<PushEndpoint> = exact<PushEndpoint>({ endpoint });
/** `POST /account/push/hosting`: the seat token of the room this player opened, so a join can be told to them. */
export interface PushHosting { seat: string }
export const isPushHosting: Check<PushHosting> = exact<PushHosting>({ seat: str(1, 64) });

/** `GET /account/push`. `on: false`: the server has no keys. `subscription`: the choices of the device this session saved. */
export interface PushState { on: boolean; key?: string; subscription?: PushSettings }
export const isPushState: Check<PushState> = obj<PushState>({ on: lit(true, false), key: opt(str(1, 128)), subscription: opt(isPushSettings) });
