import { flagsOf } from './input-frame';
import { axisUnits, dragUnits } from './input-grid';
import type { InputFrame } from './types';

/** Bytes of one seat's frame in a match digest record: flags u8, axis grid units i16, drag present u8, drag grid units i32. */
export const FRAME_RECORD_BYTES = 8;

/**
 * Writes frame `f` as one fixed record at byte `at` of `view`, little endian. The server's log digest and checkpoint chain and the
 * client's chain all hash these bytes, so two encodings of the same frames digest alike on both sides.
 */
export function writeFrameRecord(view: DataView, at: number, f: InputFrame): void {
  view.setUint8(at, flagsOf(f));
  view.setInt16(at + 1, axisUnits(f.axis), true);
  view.setUint8(at + 3, f.dragX === null ? 0 : 1);
  view.setInt32(at + 4, f.dragX === null ? 0 : dragUnits(f.dragX), true);
}
