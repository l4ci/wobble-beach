import type { SpecFile } from './affected-specs-lib.mjs';
export function changedFiles(root: string, base: string): string[];
export function readTestModules(root: string): { specs: SpecFile[]; helpers: SpecFile[] };
