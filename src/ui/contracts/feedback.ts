import type { FeedbackRating, FeedbackTech } from '@wobble/shared/protocol';
import type { ScreenId } from '../../config/screens';
import type { ReplayDoc } from '../../storage/replay-codec';

/** The signed-in account under the name the player knows it by. */
export interface FeedbackAccount { readonly id: string; readonly name: string }
/** What goes with a bug report. The form shows this object and hands the same one to `send`. */
export interface FeedbackAttachment { readonly tech: FeedbackTech; readonly match: ReplayDoc | null }
/** `account`: the id of the account the form named as the sender; null: without one. */
export type FeedbackDraft = { readonly account: string | null; readonly text: string } & (
  | { readonly kind: 'feedback'; readonly rating: FeedbackRating | null }
  | { readonly kind: 'bug'; readonly attachment: FeedbackAttachment });
/** `signed-out`: nothing was stored, because the account the form named is gone; the player decides again. `refused`: the server answered, but did not take the message. `failed`: no answer of the server. */
export type FeedbackOutcome = 'sent' | 'sent-without-replay' | 'closed' | 'too-many' | 'signed-out' | 'refused' | 'failed';

export interface FeedbackUi {
  /** The server takes no messages; false until it said so. */
  closed(): boolean;
  /** Asks the server whether it takes messages. Never rejects. */
  check(): Promise<void>;
  account(): FeedbackAccount | null;
  attachment(from: ScreenId): FeedbackAttachment;
  /** Never rejects. A second call while one is on its way joins it. */
  send(draft: FeedbackDraft): Promise<FeedbackOutcome>;
}
