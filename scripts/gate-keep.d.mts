export const KEEP_LIMIT: number;
export function keepRoot(env?: Record<string, string | undefined>): string;
export function pruneKept(root: string, limit?: number): void;
export function keepFolder(options: { src: string; name: string; root?: string; limit?: number; now?: Date }): string | null;
