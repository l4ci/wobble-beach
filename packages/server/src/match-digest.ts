import { createHash } from 'node:crypto';
import { axisUnits, dragUnits, flagsOf } from '@wobble/shared/match';
import type { FramePair } from '@wobble/shared/match';

const TAG = 'wobble-match-log-v1';
const RECORD = 8; // per seat: flags u8, axis grid units i16, drag present u8, drag grid units i32 (all little endian)
const CHUNK = 64 * 1024;
const YIELD_EVERY = 16_384;

/**
 * SHA-256 over a domain tag, the ticket id, the frame count and a fixed record per seat and frame, so two encodings of the same
 * frames digest alike and a log is bound to its ticket. Hashes in 64 KiB batches and lets the event loop run now and then;
 * `check` runs at each such pause and once more after the last batch (the verifier's deadline), and may throw.
 */
export async function matchDigest(ticketId: string, length: number, frames: Iterable<FramePair>, check: () => void = () => undefined): Promise<Buffer> {
  const hash = createHash('sha256');
  const head = Buffer.alloc(4);
  head.writeUInt32LE(length);
  hash.update(TAG).update('\0').update(ticketId).update('\0').update(head);
  const buf = Buffer.alloc(CHUNK);
  let at = 0, n = 0;
  for (const pair of frames) {
    for (const f of pair) {
      buf.writeUInt8(flagsOf(f), at);
      buf.writeInt16LE(axisUnits(f.axis), at + 1);
      buf.writeUInt8(f.dragX === null ? 0 : 1, at + 3);
      buf.writeInt32LE(f.dragX === null ? 0 : dragUnits(f.dragX), at + 4);
      at += RECORD;
    }
    if (at + 2 * RECORD > CHUNK) { hash.update(buf.subarray(0, at)); at = 0; }
    if (++n % YIELD_EVERY === 0) { check(); await new Promise<void>(resolve => { setImmediate(resolve); }); }
  }
  if (at > 0) hash.update(buf.subarray(0, at));
  check(); // a walk that finishes past the budget must not commit
  return hash.digest();
}
