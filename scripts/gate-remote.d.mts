import type { ListedTest, RemoteJob } from './gate-split.mjs';
export interface RemoteSettings {
  name: string; run: string; directory: string; wake?: string; pause?: string; resume?: string;
  port: number; lockWaitSeconds: number; beatSeconds: number; silenceSeconds: number; maxMinutes: number;
}
export interface RemoteResult { lost?: string; code?: number; ms?: number; log?: string; record?: string }
export interface RemoteEvent { ready?: string; started?: string; log?: string }
export function settingsPath(env?: Record<string, string | undefined>): string;
export function loadSettings(file: string): { settings?: RemoteSettings; reason?: string };
export function remoteScript(options: { directory: string; lockWaitSeconds: number; beatSeconds: number; bundleBytes: number; jobBytes: number; commit: string; tree: string }): string;
export function listTests(root: string, line: string, record: string): Promise<ListedTest[]>;
export function startRemote(options: { settings: RemoteSettings; root: string; job: RemoteJob; onEvent?: (event: RemoteEvent) => void }): {
  steps: Map<string, Promise<RemoteResult>>; finish: () => void; ended: Promise<void>;
};
