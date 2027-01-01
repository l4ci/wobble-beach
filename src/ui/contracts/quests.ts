import type { QuestState, QuestTypeId } from '../../config/quests';

/** `ready`: a finished quest's gold waits for its claim; `credit`: a claim was paid and saved (#1408). `typeIds` match `instanceIds` (the toast icon, #1715); the daily bonus (#3256) has no type. */
export interface QuestEvent { kind: 'ready' | 'credit'; profileId: string; gold: number; instanceIds: string[]; typeIds: QuestTypeId[] }

/** Quest presentation boundary. Activation and settlement belong to app; the UI only asks to retry a save or claim a finished quest. */
export interface QuestUi {
  view(profileId: string): { state: QuestState | null; status: 'loading' | 'saving' | 'saved' | 'error' | 'unsupported'; pendingReceiptIds: string[] };
  subscribe(listener: (event?: QuestEvent) => void): () => void;
  retry(profileId: string): Promise<void>;
  refresh(): Promise<void>;
  /** Pays the gold of a finished quest of the current period once; resolves with the gold once saved (0: nothing paid, e.g. after the reset, or the save failed). */
  claim(profileId: string, instanceId: string, opts?: { unpaid?: boolean }): Promise<number>;
}
