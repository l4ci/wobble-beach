import type { GateGroup } from './gate-lib.mjs';
export interface ListedTest { id: string; project: string; file: string; titles: string[] }
export interface RanTest { id: string; project: string; status: string }
export interface SplitTests { local: ListedTest[]; remote: ListedTest[] }
export interface RemoteStep { name: string; commands: string[]; env: Record<string, string>; list: string }
export interface RemoteJob { builds: string[]; lanes: RemoteStep[][] }
export const REMOTE_PROJECTS: Record<string, string[]>;
export interface TestRule { suite: string; file: string; title?: string; why: string }
export const LOCAL_ONLY: TestRule[];
export const REMOTE_SKIPS: TestRule[];
export function splitTests(suite: string, tests: ListedTest[]): SplitTests;
export function testListText(tests: ListedTest[]): string;
export function parseRecord(text: string): { planned: ListedTest[]; ran: RanTest[]; ended: boolean };
export function coverageProblems(suite: string, full: ListedTest[], runs: { ran: RanTest[]; away: boolean }[], skips?: TestRule[]): string[];
export function twoMachineGroups(groups: GateGroup[], parts: Record<string, SplitTests>, files: (name: string) => { list: string; record: string }): GateGroup[];
export function remoteJob(groups: GateGroup[], parts: Record<string, SplitTests>, port: number): RemoteJob;
