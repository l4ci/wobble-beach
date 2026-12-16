/** Menu-only friend challenges. Eligibility and lifecycle are owned by the app service. */
export interface ChallengeView {
  state: 'idle' | 'sending' | 'waiting' | 'incoming' | 'accepted' | 'declined' | 'no-answer' | 'offline' | 'busy' | 'cancelled' | 'rate-limited' | 'unavailable';
  name: string;
  seconds: number;
}
export interface ChallengesUi {
  view(): ChallengeView;
  canChallenge(publicId: string): boolean;
  send(publicId: string): void;
  accept(): void;
  decline(): void;
  cancel(): void;
  dismiss(): void;
}
