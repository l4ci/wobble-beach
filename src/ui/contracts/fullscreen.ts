/** Browser fullscreen is owned by app; views read actual state and request changes from a user gesture. */
export interface FullscreenUi {
  readonly supported: boolean;
  readonly standalone: boolean;
  readonly active: boolean;
  readonly offerDue: boolean;
  shown(): void;
  setActive(active: boolean): Promise<boolean>;
  subscribe(listener: () => void): () => void;
}
