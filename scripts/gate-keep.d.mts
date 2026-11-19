export const KEEP_LIMIT: number;
export const KEEP_SUBDIR: string;
export const KEEP_MARKER: string;
export const KEEP_NAMES: string[];
export function keepBase(env?: Record<string, string | undefined>): string;
export function refusal(base: string): string | null;
export function pruneKept(root: string, limit?: number): void;
export function keepFolder(options: { srcs: string[]; name: string; base?: string; limit?: number; now?: Date }): string | null;
