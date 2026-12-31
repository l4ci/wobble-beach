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
  /** A friend whose game is closed can be invited too: the server sends them a message (#3210). */
  away?(): boolean;
  /** Opens a fresh Standard draft; only confirm spends a send. */
  send(publicId: string): void;
  confirm(rules: RuleInputs): void;
  accept(): void;
  decline(): void;
  cancel(): void;
  dismiss(): void;
}
