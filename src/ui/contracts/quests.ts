import type { QuestState } from '../../config/quests';

/** Read-only quest presentation boundary. Activation and settlement belong to app. */
export interface QuestUi {
  view(profileId: string): { state: QuestState | null; status: 'loading' | 'saving' | 'saved' | 'error' | 'unsupported'; pendingReceiptIds: string[] };
  subscribe(listener: (event?: { profileId: string; gold: number; instanceIds: string[] }) => void): () => void;
  retry(profileId: string): Promise<void>;
  refresh(): Promise<void>;
}
