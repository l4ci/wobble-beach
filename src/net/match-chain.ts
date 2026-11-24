import { flagsOf } from '../sim/input-frame';
import { axisUnits, dragUnits } from '../sim/input-grid';
import type { InputFrame } from '../sim/types';

/** Frames per chain link: the server's `MATCH_CHECKPOINT_STRIDE` and the client's `CHECKSUM_EVERY`. */
export const CHAIN_STRIDE = 30;
const TAG = 'wobble-match-chain/1';
/** Per seat and frame: flags u8, axis in 1/1024 i16, drag present u8, drag in whole px i32 (little endian). */
const RECORD = 8;
/** Bytes of a link on the wire (128 bits). */
const LINK_BYTES = 16;

/**
 * The digest chain of an online ticket (design note 2026-11-15, 9.3), the client half of `matchChain` in
 * `packages/server/src/match-digest.ts`: `D0 = SHA-256(tag ‖ 0 ‖ ticket id)`, `Dk = SHA-256(D(k−1) ‖ the frames of stride k)`.
 * Fed one confirmed frame pair at a time; each whole stride costs one WebCrypto hash, so the match never re-reads its log.
 */
export interface MatchChain {
  /** The next confirmed frame pair, side 0 first. */
  push(pair: readonly [InputFrame, InputFrame]): void;
  /** Whole strides pushed so far: link k exists for 1 ≤ k ≤ strides. */
  readonly strides: number;
  /** Link k (the checkpoint at tick `k·CHAIN_STRIDE`), the first 16 bytes of `Dk` as 32 lowercase hex characters. */
  link(k: number): Promise<string>;
}

const hex = (b: ArrayBuffer): string => Array.from(new Uint8Array(b, 0, LINK_BYTES), x => x.toString(16).padStart(2, '0')).join('');

export function createMatchChain(ticketId: string, subtle: SubtleCrypto = globalThis.crypto.subtle): MatchChain {
  const id = new TextEncoder().encode(ticketId), tag = new TextEncoder().encode(TAG);
  const head = new Uint8Array(tag.length + 1 + id.length);
  head.set(tag); head.set(id, tag.length + 1);
  // Each digest waits for the one before it; WebCrypto is async, the order is the chain's.
  let prev: Promise<ArrayBuffer> = subtle.digest('SHA-256', head);
  const links: Promise<string>[] = [];
  let block = new DataView(new ArrayBuffer(CHAIN_STRIDE * 2 * RECORD)), at = 0;
  return {
    push(pair) {
      for (const f of pair) {
        block.setUint8(at, flagsOf(f));
        block.setInt16(at + 1, axisUnits(f.axis), true);
        block.setUint8(at + 3, f.dragX === null ? 0 : 1);
        block.setInt32(at + 4, f.dragX === null ? 0 : dragUnits(f.dragX), true);
        at += RECORD;
      }
      if (at < block.byteLength) return;
      const done = block;
      block = new DataView(new ArrayBuffer(done.byteLength)); at = 0;
      prev = prev.then(d => {
        const input = new Uint8Array(d.byteLength + done.byteLength);
        input.set(new Uint8Array(d)); input.set(new Uint8Array(done.buffer), d.byteLength);
        return subtle.digest('SHA-256', input);
      });
      links.push(prev.then(hex));
    },
    get strides() { return links.length; },
    link(k) {
      const l = links[k - 1];
      if (!Number.isInteger(k) || !l) throw new RangeError(`no chain link ${k}`);
      return l;
    },
  };
}
