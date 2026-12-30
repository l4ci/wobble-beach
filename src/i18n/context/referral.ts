import type { deReferral } from '../lang/de/referral';

export const ctxReferral = {
  "referral.intro": "Explanation at the top of the invites on the Friends screen: share the link; when a new player opens an account with it and finishes a few matches, both players get gold. Keep under 140 characters.",
  "referral.link": "Label above the own invite link (a web address) in the invites on the Friends screen. Keep under 28 characters.",
  "referral.code": "Small label that shows the bare invite code next to the link. {code} is 8 letters and digits, keep it unchanged. Keep under 20 characters.",
  "referral.copy": "Button that copies the own invite link to the clipboard. Keep under 18 characters.",
  "referral.share": "Button that opens the system share sheet with the invite link (falls back to copying). Keep under 14 characters.",
  "referral.shareTitle": "Title the system share sheet gives the shared invite link; addressed to the friend who receives it. Keep under 40 characters.",
  "referral.copied": "Toast after copying the invite link. Keep under 40 characters.",
  "referral.copyFailed": "Toast when the clipboard is unavailable or refuses the copy. Ask the player to retry. Keep under 60 characters.",
  "referral.loading": "Status line while the Friends screen reads the invitations from the server. Keep under 36 characters.",
  "referral.error": "Status line when the invitations could not be read; a retry button follows. Keep under 60 characters.",
  "referral.retry": "Button under the error line that reads the invitations again. Keep under 20 characters.",
  "referral.list": "Heading above the list of players who opened an account through the own invite link. Keep under 28 characters.",
  "referral.empty": "Line in place of the list when nobody has opened an account through the link yet. Keep under 60 characters.",
  "referral.unnamed": "Neutral name shown in the list for an invited player without a name (no profile on the leaderboard yet, or the account was deleted). Keep under 28 characters.",
  "referral.invited": "Date line of one invited player in the list. {date} is a localised date, keep it unchanged. Keep under 30 characters plus the date.",
  "referral.games": "Progress of one invited player: finished matches of the matches needed for the reward. {games} and {needed} are numbers, keep them unchanged. Keep under 24 characters.",
  "referral.paid": "State of one invited player: the gold reward was paid to both players. Keep under 18 characters.",
  "referral.open": "State of one invited player: the reward is not paid yet (matches still missing). Keep under 18 characters.",
} as const satisfies Record<keyof typeof deReferral, string>;
