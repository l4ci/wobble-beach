import { COUNTRY_CODES } from '../data/countries';
import type { ParticipantMark } from '../profile/participant-label';
import { prepareCanvasIcon } from './icons/canvas';
import { registry as flags } from './icons/flag-registry';
import { registry as marks } from './icons/mark-registry';
import type { LabelMark } from './text';

/** Canvas images of every participant mark, decoded once. Missing entries (not decoded yet, or failed) draw as reserved space. */
const images = new Map<string, HTMLImageElement>();
let ready: Promise<void> | null = null;

/** Longest the boot waits for the decodes; a drawing that is not ready by then draws as reserved space until it is. */
export const MARKS_TIMEOUT_MS = 1500;

const keyOf = (mark: ParticipantMark): string => mark.kind === 'flag' ? `flag:${mark.code}` : 'bot';

/**
 * Decodes all 34 flags and the robot. Idempotent; never rejects, a drawing that fails to decode is left out.
 * The boot awaits it, so the first HUD frame (and every pixel capture) already has the drawings.
 * Settles after `MARKS_TIMEOUT_MS` at the latest, so a stalled decode never keeps the start menu closed.
 */
export function prepareParticipantMarks(): Promise<void> {
  ready ??= Promise.race([decodeAll(), new Promise<void>(resolve => { setTimeout(resolve, MARKS_TIMEOUT_MS); })]);
  return ready;
}

function decodeAll(): Promise<void> {
  return Promise.all([
    ...COUNTRY_CODES.map(code => prepareCanvasIcon(`flag:${code}`, flags).then(image => { images.set(`flag:${code}`, image); })),
    prepareCanvasIcon('achievement:robot', marks).then(image => { images.set('bot', image); }),
  ].map(job => job.catch(() => undefined))).then(() => undefined);
}

/** Layout of a mark in em of the label font: flags 4:3 with an ink edge, the robot square. */
export function labelMark(mark: ParticipantMark | null): LabelMark | undefined {
  if (!mark) return undefined;
  const image = images.get(keyOf(mark)) ?? null;
  return mark.kind === 'flag' ? { image, w: 1, h: 0.75, gap: 0.3, outline: true } : { image, w: 1, h: 1, gap: 0.25 };
}
