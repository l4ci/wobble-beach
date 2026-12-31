export const SUITES: string[];
export const SUITE_DIRS: Record<string, string>;
export const WHOLE_SUITES: string[];
export const COMMON_TOKEN_SPECS: number;
export const MIN_TOKEN_LENGTH: number;
export const REASON_TOKENS: number;
export interface PathRule { name: string; test: (path: string) => boolean; suite?: string; specs?: string[] }
export const PATH_RULES: PathRule[];
export const NEVER_BY_TOKEN: string[];
export interface ManualSpec { path: string; env: string }
export const MANUAL_SPECS: ManualSpec[];
export function manualOff(env: Record<string, string | undefined>): ManualSpec[];
export function suiteOf(path: string): string | null;
export function isSpecFile(path: string): boolean;
export function isTokenSource(path: string): boolean;
export interface ChangedLine { file: string; text: string; removed: boolean }
export function changedLines(diffText: string): ChangedLine[];
export function stringLiterals(text: string): string[];
export function lineTokens(text: string, css?: boolean): string[];
export function tokensOf(diffText: string): string[];
export interface SpecFile { path: string; text: string }
export interface Selected { path: string; suite: string | null; reasons: { rule: string; tokens: string[] }[] }
export function specsImporting(changed: string[], specs: SpecFile[], helpers: SpecFile[]): string[];
export function loadedPaths(module: SpecFile): RegExp[];
export function specsLoading(removed: string[], specs: SpecFile[], helpers: SpecFile[]): Map<string, string[]>;
export interface Excluded { path: string; tokens: string[] }
export function selectSpecs(input: { changed: string[]; removed?: string[]; diff: string; specs: SpecFile[]; helpers?: SpecFile[]; env?: Record<string, string | undefined> }): { selected: Selected[]; manual: ManualSpec[]; excluded: Excluded[]; common: string[] };
export function bySuite(selected: Selected[]): { suite: string; files: string[] }[];
export function reasonLines(selected: Selected[]): string[];
export function manualLines(manual: ManualSpec[]): string[];
export function leftOutLines(result: { excluded: Excluded[]; common: string[] }): string[];
export function shellQuote(s: string): string;
