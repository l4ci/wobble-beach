import { runSoak } from './driver';

/**
 * Long manual soak: `pnpm -F @wobble/server soak` (env SOAK_SECONDS, SOAK_SLOTS, SOAK_HEAP_MB). Local server only.
 * Exit code 1 when a pass criterion fails; see docs/development.md.
 */
const seconds = Number(process.env.SOAK_SECONDS ?? 120);
const slots = Number(process.env.SOAK_SLOTS ?? 100);
const heapMb = Number(process.env.SOAK_HEAP_MB ?? 64);
const report = await runSoak({ slots, rounds: Infinity, durationMs: seconds * 1000, pingMs: 100, idleMs: 30_000 });
console.log(JSON.stringify({ ...report, failures: report.failures.slice(0, 10), failureCount: report.failures.length, heapGrowthMb: report.heapGrowth === null ? null : Math.round(report.heapGrowth / 1048576 * 10) / 10 }, null, 2));

const problems: string[] = [];
if (report.failures.length) problems.push(`${report.failures.length} scenario failures`);
if (report.leakedRooms) problems.push(`${report.leakedRooms} leaked rooms`);
if (report.leakedSockets) problems.push(`${report.leakedSockets} leaked sockets`);
if (report.leakedTimers) problems.push(`${report.leakedTimers} leaked timers`);
if (report.unhandled.length) problems.push(`${report.unhandled.length} unhandled errors`);
if (report.heapGrowth === null) console.warn('No --expose-gc: heap growth was not checked.');
else if (report.heapGrowth > heapMb * 1048576) problems.push(`heap grew by more than ${heapMb} MB`);
if (problems.length) { console.error(`SOAK FAILED: ${problems.join('; ')}`); process.exit(1); }
console.log('SOAK PASSED');
