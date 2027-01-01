import type { RuleInputs } from '../../config/rules';

/** Menu-only friend challenges. Eligibility and lifecycle are owned by the app service. */
export interface ChallengeView {
  state: 'idle' | 'choosing' | 'sending' | 'waiting' | 'incoming' | 'accepted' | 'declined' | 'no-answer' | 'offline' | 'busy' | 'cancelled' | 'rate-limited' | 'unavailable';
  name: string;
  seconds: number;
  rules?: RuleInputs;
}
export interface ChallengesUi {
  view(): ChallengeView;
  canChallenge(publicId: string): boolean;
  /** This server knows invitations to two against two (#3248): `confirm` and `invite` may carry team rules. */
  canTeam(): boolean;
  /** The player waits as host in a room that a friend can be invited into (#3248). */
  canInvite(publicId: string): boolean;
  /** Invites into that room, with its rules: no draft. The invitation ends when the room does or somebody else joins. */
  invite(publicId: string): void;
  /** Opens a fresh Standard draft; only confirm spends a send. */
  send(publicId: string): void;
  confirm(rules: RuleInputs): void;
  accept(): void;
  decline(): void;
  cancel(): void;
  dismiss(): void;
}
