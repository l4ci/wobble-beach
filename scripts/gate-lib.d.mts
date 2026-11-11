export const STEPS: string[];
export const SHARED_BUILDS: string[];
export const PORT_BLOCKS: Record<string, [number, number]>;
export const PORT_SPAN: number;
export function chainOf(script: string): string[];
export function withoutSharedBuilds(script: string): string[];
export function portPlan(env: Record<string, string | undefined>): { base: number; steps: Record<string, Record<string, string>>; ports: number[] } | null;
export function summaryLines(log: string): string[];
