/** General feedback (#3096): a rating of the game, a text, or a bug report. */
export const FEEDBACK_KINDS = ['feedback', 'bug'] as const;
/** From 1 (bad) to 5 (great). */
export const FEEDBACK_RATINGS = [1, 2, 3, 4, 5] as const;
export const FEEDBACK_TEXT_MAX = 1000;
export const FEEDBACK_DEVICES = ['desktop', 'phone', 'tablet'] as const;
/** A message without its replay: up to six bytes per character, and the technical data. */
export const FEEDBACK_BODY_BYTES = 8192;

export type FeedbackKind = typeof FEEDBACK_KINDS[number];
export type FeedbackRating = typeof FEEDBACK_RATINGS[number];
/** What a bug report says about the game and the device. The form shows every value before it is sent. */
export interface FeedbackTech {
  version: string;
  browser: string;
  device: typeof FEEDBACK_DEVICES[number];
  /** Width x height in CSS pixels. */
  screen: string;
  lang: string;
  /** The screen the player came from, by its id. */
  from: string;
}
interface Sent {
  /** A random UUID made for this message alone, so that a repeated send stores it once. */
  id: string;
  /** Sent with the account: the request then carries the login. Otherwise it must carry none. */
  account: boolean;
  text: string;
}
/** A rating, a text or both. */
export interface FeedbackNote extends Sent { kind: 'feedback'; rating: FeedbackRating | null }
/** `replay`: the last match as the game stored it, unchanged. */
export interface BugReport extends Sent { kind: 'bug'; tech: FeedbackTech; replay?: Record<string, unknown> }
export type FeedbackMessage = FeedbackNote | BugReport;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f]/;
const plain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Exactly these fields, so no other data can come along. */
const exactly = (v: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const line = (v: unknown, max: number): boolean => typeof v === 'string' && v.length > 0 && v.length <= max && !CONTROL.test(v) && !v.includes('\n');

export const isFeedbackId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
export const isFeedbackRating = (v: unknown): v is FeedbackRating => (FEEDBACK_RATINGS as readonly unknown[]).includes(v);
/** Line breaks are fine, other control characters are not. */
export const isFeedbackText = (v: unknown): v is string => typeof v === 'string' && v.length <= FEEDBACK_TEXT_MAX && !CONTROL.test(v);
export const isFeedbackTech = (v: unknown): v is FeedbackTech => plain(v) && exactly(v, ['version', 'browser', 'device', 'screen', 'lang', 'from'])
  && line(v.version, 60) && line(v.browser, 60) && (FEEDBACK_DEVICES as readonly unknown[]).includes(v.device)
  && typeof v.screen === 'string' && /^\d{1,5}x\d{1,5}$/.test(v.screen) && line(v.lang, 20) && line(v.from, 40);

export function isFeedbackMessage(v: unknown): v is FeedbackMessage {
  if (!plain(v) || !isFeedbackId(v.id) || typeof v.account !== 'boolean' || !isFeedbackText(v.text)) return false;
  if (v.kind === 'feedback') return exactly(v, ['id', 'kind', 'account', 'text', 'rating']) && (isFeedbackRating(v.rating) || (v.rating === null && v.text.trim() !== ''));
  return v.kind === 'bug' && exactly(v, ['id', 'kind', 'account', 'text', 'tech', ...(Object.hasOwn(v, 'replay') ? ['replay'] : [])])
    && v.text.trim() !== '' && isFeedbackTech(v.tech) && (!Object.hasOwn(v, 'replay') || plain(v.replay));
}

/** Answer of `GET /feedback`: whether the server takes messages now. */
export interface FeedbackState { on: boolean }
export const isFeedbackState = (v: unknown): v is FeedbackState => plain(v) && typeof v.on === 'boolean';
/** Answer of `POST /feedback`. `replay` false: the message came without one, or the server could not keep it. */
export interface FeedbackReply { replay: boolean }
export const isFeedbackReply = (v: unknown): v is FeedbackReply => plain(v) && typeof v.replay === 'boolean';
