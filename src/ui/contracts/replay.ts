import type { ReplayDoc } from '../../storage/replay-codec';

export interface ReplayViewerUi {
  readonly view: { readonly tick: number; readonly length: number; readonly playing: boolean; readonly loading: boolean; readonly doc: ReplayDoc | null };
  /** Where Back leads instead of the replay list. */
  readonly back?: () => void;
  toggle(): void; pause(): void; seek(tick: number): void; step(n: number): void; close(): void;
}
