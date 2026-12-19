export interface FirstLoadFile { file: string; gzipBytes: number }
export interface FirstLoadSize { name: string; gzipBytes: number; files: FirstLoadFile[] }
export type Stage = 'menu' | 'game-view' | 'arenas' | 'screen' | 'language' | 'parts';

export const STAGES: Stage[];
export function measureFirstLoads(dist: string): FirstLoadSize[];
export function measureStages(dist: string): Record<Stage, FirstLoadSize[]> & { unstaged: string[] };
export function checkSizeBudget(dist: string, budgetFile: string): { ok: boolean; lines: string[] };
