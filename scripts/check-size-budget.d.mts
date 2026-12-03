export interface FirstLoadFile { file: string; gzipBytes: number }
export interface FirstLoadSize { name: string; gzipBytes: number; files: FirstLoadFile[] }

export function measureFirstLoads(dist: string): FirstLoadSize[];
export function checkSizeBudget(dist: string, budgetFile: string): { ok: boolean; lines: string[] };
