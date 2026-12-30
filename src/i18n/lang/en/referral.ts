import type { deReferral } from '../de/referral';
import type { Msg } from '../../types';

export const enReferral = {
  "referral.intro": "Share your invite link. When someone opens an account with it and finishes a few matches, you both get gold.",
  "referral.link": "Your invite link",
  "referral.code": "Code {code}",
  "referral.copy": "Copy link",
  "referral.share": "Share",
  "referral.shareTitle": "Play Wobble Beach with me",
  "referral.copied": "Invite link copied",
  "referral.copyFailed": "Copy failed. Try again.",
  "referral.loading": "Loading invitations…",
  "referral.error": "Invitations could not be loaded.",
  "referral.retry": "Try again",
  "referral.list": "Invited players",
  "referral.empty": "Nobody has joined through your link yet.",
  "referral.unnamed": "Player without a name",
  "referral.invited": "Invited on {date}",
  "referral.games": "{games} of {needed} matches",
  "referral.paid": "Gold received",
  "referral.open": "In progress",
} as const satisfies Record<keyof typeof deReferral, Msg>;
