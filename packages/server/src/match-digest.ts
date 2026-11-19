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

const CHAIN_TAG = 'wobble-match-chain/1';
/** Bytes of a chain link as the wire and the ticket keep it (128 bits). */
export const LINK_BYTES = 16;

/**
 * The checkpoint digest chain of an online log (#1078 slice 3; design note 2026-11-15, section 9.3), one link per `stride`
 * frames: `D0 = SHA-256(tag ‖ 0 ‖ ticket id)`, `Dk = SHA-256(D(k−1) ‖ the frames of stride k)` in the record of `matchDigest`.
 * Returns the first `LINK_BYTES` of D1, D2, … concatenated: a checkpoint at tick `k·stride` must send link k. A link commits
 * to every input before its tick, so to every state that follows from them. Frames after the last whole stride have no link.
 */
export async function matchChain(ticketId: string, length: number, frames: Iterable<FramePair>, stride: number, check: () => void = () => undefined): Promise<Buffer> {
  const links = Math.floor(length / stride), out = Buffer.alloc(links * LINK_BYTES), block = Buffer.alloc(stride * 2 * RECORD);
  let prev = createHash('sha256').update(CHAIN_TAG).update('\0').update(ticketId).digest();
  let at = 0, k = 0;
  for (const pair of frames) {
    if (k === links) break;
    for (const f of pair) {
      block.writeUInt8(flagsOf(f), at);
      block.writeInt16LE(axisUnits(f.axis), at + 1);
      block.writeUInt8(f.dragX === null ? 0 : 1, at + 3);
      block.writeInt32LE(f.dragX === null ? 0 : dragUnits(f.dragX), at + 4);
      at += RECORD;
    }
    if (at < block.length) continue;
    prev = createHash('sha256').update(prev).update(block).digest();
    prev.copy(out, k * LINK_BYTES, 0, LINK_BYTES);
    at = 0;
    if (++k % 512 === 0) { check(); await new Promise<void>(resolve => { setImmediate(resolve); }); }
  }
  check();
  return out;
}
