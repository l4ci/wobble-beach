import { createHash } from 'node:crypto';
import { FRAME_RECORD_BYTES as RECORD, writeFrameRecord } from '@wobble/shared/match';
import type { FramePair, PlaceFrames } from '@wobble/shared/match';

const TAG = 'wobble-match-log-v1';
const CHUNK = 64 * 1024;
const YIELD_EVERY = 16_384;

/**
 * SHA-256 over a domain tag, the ticket id, the frame count and a fixed record per seat and frame, so two encodings of the same
 * frames digest alike and a log is bound to its ticket. Hashes in 64 KiB batches and lets the event loop run now and then;
 * `check` runs at each such pause and once more after the last batch (the verifier's deadline), and may throw.
 */
export async function matchDigest(ticketId: string, length: number, frames: Iterable<PlaceFrames>, check: () => void = () => undefined): Promise<Buffer> {
  const hash = createHash('sha256');
  const head = Buffer.alloc(4);
  head.writeUInt32LE(length);
  hash.update(TAG).update('\0').update(ticketId).update('\0').update(head);
  const buf = Buffer.alloc(CHUNK), view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let at = 0, n = 0;
  for (const pair of frames) {
    for (const f of pair) { writeFrameRecord(view, at, f); at += RECORD; }
    if (at + pair.length * RECORD > CHUNK) { hash.update(buf.subarray(0, at)); at = 0; }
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
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
  let prev = createHash('sha256').update(CHAIN_TAG).update('\0').update(ticketId).digest();
  let at = 0, k = 0;
  for (const pair of frames) {
    if (k === links) break;
    for (const f of pair) { writeFrameRecord(view, at, f); at += RECORD; }
    if (at < block.length) continue;
    prev = createHash('sha256').update(prev).update(block).digest();
    prev.copy(out, k * LINK_BYTES, 0, LINK_BYTES);
    at = 0;
    if (++k % 512 === 0) { check(); await new Promise<void>(resolve => { setImmediate(resolve); }); }
  }
  check();
  return out;
}
