import type { HistoryRecord } from './gate-lib.mjs';
type Run = (cmd: string, args: string[], cwd: string) => string;
export function historyPath(root: string, env?: Record<string, string | undefined>, run?: Run): string;
export function gitIdentity(root: string, run?: Run): { sha: string; tree: string; branch: string };
export function appendHistory(path: string, record: HistoryRecord): string | null;
