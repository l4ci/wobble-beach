export interface GateStep {
  name: string; scripts: string[]; chain?: 'shared' | 'production'; always?: boolean; browser?: boolean; builds?: boolean;
  needs?: string[]; after?: string[]; ports?: number; portEnv?: string; portsOf?: string; seconds: number;
  remote?: { lane: number; workers: number };
}
export const GATE_STEPS: GateStep[];
export const STEPS: string[];
export const BROWSER: string[];
export interface GateGroup { name: string; commands: string[]; needs: string[]; after: string[]; env: Record<string, string>; suite?: string; away?: boolean; lost?: string }
export function scheduleGate<G extends { name: string; needs: string[]; after: string[]; away?: boolean; lost?: string }>(input: {
  groups: G[]; results: Map<string, { ok: boolean }>; running: { has(name: string): boolean; size: number }; concurrency: number;
}): { start: G[]; notRun: Map<string, string>; finished: boolean };
export function gateGroups(steps: string[], script: (name: string) => string, ports: ReturnType<typeof portPlan>): GateGroup[];
export interface GateRule { name: string; test: (path: string) => boolean; steps: string[]; small?: string }
export const RULES: GateRule[];
export function smallTierGaps(files: string[], riskyGlobs: string[], rules: GateRule[], tier: { smallGlobs: string[]; selects: (path: string) => boolean }): string[];
export const SHARED_BUILDS: string[];
export const PORT_BLOCKS: Record<string, [number, number]>;
export const PORT_SPAN: number;
export function selectSteps(files: string[]): { steps: string[]; reason: string };
export function chainOf(script: string): string[];
export function withoutSharedBuilds(script: string): string[];
export const PRODUCTION_BUILD_DIR: string;
export function withIsolatedProductionBuild(script: string): string[];
export const TYPICAL_SECONDS: Record<string, number>;
export function serialOrder<G extends { name: string; needs: string[]; after: string[] }>(groups: G[], seconds?: Record<string, number>): G[];
export function portPlan(env: Record<string, string | undefined>): { base: number; steps: Record<string, Record<string, string>>; ports: number[] } | null;
export function summaryLines(log: string): string[];
export interface DriftCompare { scenario: string; project: string; ratio: number; cluster: number; x: number; y: number }
export function parseDrift(log: string): DriftCompare[];
export function driftSummaryLines(drift: DriftCompare[], cap?: number): string[];
export interface StepCounts { passed: number; failed: number; flaky: number; skipped: number }
export interface StepResult { exit: number; seconds: number; counts: StepCounts | null; failed: string[]; flaky: string[] }
export interface HistoryRecord {
  time: string; sha: string; tree?: string; branch: string; steps: string[]; ok: boolean; wallSeconds: number;
  changed: boolean; jobs: number; load1: number; cpus: number; results: Record<string, StepResult>;
  /** Drifted pixel compares of the run; absent in lines written before the field existed. */
  drift?: { scenario: string; project: string; cluster: number }[];
}
export interface HistoryReport {
  runs: number; redRuns: number; redShare: number; wallMedianSeconds: number | null; wallP90Seconds: number | null;
  stepRed: Record<string, number>;
  stepNotRun: Record<string, number>;
  drift: { id: string; runs: number; first: string; last: string; maxCluster: number; lastCluster: number }[];
  tests: { id: string; failedRuns: number; flakyRuns: number; first: string; last: string; steps: string[]; alsoPassedAtSameSha: boolean }[];
}
export function stripAnsi(text: string): string;
export function failedCommand(log: string): string | null;
export function parseStepLog(log: string, exitCode?: number): { counts: StepCounts | null; failed: string[]; flaky: string[] };
export function historyRecord(input: {
  time: string; sha: string; tree?: string; branch: string; steps: string[]; wallMs: number; changed: boolean; jobs: number; load1: number; cpus: number;
  groups: { name: string; ok: boolean; code?: number; ms: number; log: string; machine?: string }[];
  notRun?: Map<string, string>;
}): HistoryRecord;
export function parseHistory(text: string): HistoryRecord[];
export function aggregateHistory(records: HistoryRecord[], options?: { since?: string }): HistoryReport;
export function historyReportLines(report: HistoryReport): string[];
