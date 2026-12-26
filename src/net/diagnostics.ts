import type { Channel } from './channel';
import type { NetMsg } from './protocol';

export interface NetStats {
  ticks: number; confirmedTicks: number; verifiedThrough: number; remoteNext: number;
  delay: number; maxPredictionTicks: number; predictedTicks: number; provisionalTicks: number; maxProvisionalTicks: number;
  rttMs: number | null; jitterMs: number | null; rttSamples: readonly number[]; pendingPings: number;
  waitPhases: number; waitMs: number; waiting: boolean; corrections: number;
  confirmedSteps: number; previewSteps: number; maxConfirmedSteps: number; maxPreviewSteps: number;
  frameGapMs: number | null; maxFrameGapMs: number; runnerMs: number;
}
/** Bounded observations, never a network-cause classifier. Clocks and transport are supplied by the host. */
export function createDiagnostics(channel: Channel, now: () => number, match = 0) {
  let nextPing = 0, seq = 0, active = true;
  const pending = new Map<number, number>(), rtts: number[] = [];
  let waitStart: number | null = null, waitMs = 0, waitPhases = 0, corrections = 0;
  let frameAt: number | null = null, frameGapMs: number | null = null, maxFrameGapMs = 0;
  let confirmedSteps = 0, previewSteps = 0, maxConfirmedSteps = 0, maxPreviewSteps = 0, runnerMs = 0;
  function wait(waiting: boolean) {
    if (waiting && waitStart === null) { waitStart = now(); waitPhases++; }
    if (!waiting && waitStart !== null) { waitMs += Math.max(0, now() - waitStart); waitStart = null; }
  }
  return {
    /** The latest round trips in ms, oldest first; read once per frame, so not a copy. */
    roundTrips: rtts as readonly number[],
    pulse() {
      if (!active || now() < nextPing) return;
      nextPing = now() + 1000;
      for (const [n, sent] of pending) if (now() - sent >= 10_000) pending.delete(n);
      if (pending.size >= 8) return;
      pending.set(++seq, now()); channel.send({ t: 'netPing', n: seq, match });
    },
    receive(msg: NetMsg) {
      if (!active) return;
      if ((msg.t === 'netPing' || msg.t === 'netPong') && (msg.match ?? 0) !== match) return;
      if (msg.t === 'netPing' && msg.n > 0) channel.send({ t: 'netPong', n: msg.n, match });
      if (msg.t !== 'netPong') return;
      const sent = pending.get(msg.n); if (sent === undefined) return;
      pending.delete(msg.n);
      rtts.push(Math.max(0, now() - sent)); if (rtts.length > 32) rtts.shift();
    },
    work(confirmed: number, preview: number, corrected: number, duration: number, waiting: boolean) {
      confirmedSteps = confirmed; previewSteps = preview; corrections += corrected > 0 ? 1 : 0;
      maxConfirmedSteps = Math.max(maxConfirmedSteps, confirmed); maxPreviewSteps = Math.max(maxPreviewSteps, preview);
      runnerMs = Math.max(0, duration); wait(waiting);
    },
    hold() { wait(false); },
    frame(at: number) {
      if (!active) return;
      if (frameAt !== null) { frameGapMs = Math.max(0, at - frameAt); maxFrameGapMs = Math.max(maxFrameGapMs, frameGapMs); }
      frameAt = at;
    },
    snapshot() {
      const rttMs = rtts.at(-1) ?? null;
      const jitterMs = rtts.length < 2 ? null : rtts.slice(1).reduce((sum, r, i) => sum + Math.abs(r - rtts[i]!), 0) / (rtts.length - 1);
      return { rttMs, jitterMs, rttSamples: [...rtts], pendingPings: pending.size,
        waitPhases, waitMs: waitMs + (waitStart === null ? 0 : Math.max(0, now() - waitStart)), waiting: waitStart !== null,
        corrections, confirmedSteps, previewSteps, maxConfirmedSteps, maxPreviewSteps, frameGapMs, maxFrameGapMs, runnerMs };
    },
    dispose() { active = false; pending.clear(); wait(false); },
  };
}
