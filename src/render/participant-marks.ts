import type { CountryCode } from '../data/countries';
import type { ParticipantMark } from '../profile/participant-label';
import { onDemandDrawings, prepareCanvasIcon } from './icons/canvas';
import { registry as flags } from './icons/flag-registry';
import { registry as marks } from './icons/mark-registry';
import type { LabelMark } from './text';

/** Longest a decode holds its label back, and longest the boot waits for its marks; a drawing not ready by then draws as reserved space until it is. */
export const MARKS_TIMEOUT_MS = 1500;

type MarkKey = 'bot' | `flag:${CountryCode}`;
const keyOf = (mark: ParticipantMark): MarkKey => mark.kind === 'flag' ? `flag:${mark.code}` : 'bot';
const keysOf = (list: readonly (ParticipantMark | null)[]): MarkKey[] => list.flatMap(mark => mark ? [keyOf(mark)] : []);

/** Canvas images of the participant marks: only the marks a label asks for are decoded (#1460, see `onDemandDrawings`). */
const drawings = onDemandDrawings<MarkKey>(key => key === 'bot' ? prepareCanvasIcon('achievement:robot', marks) : prepareCanvasIcon(key, flags), MARKS_TIMEOUT_MS);

/** Starts decoding the given marks; the frame calls it for the labels it is about to draw. */
export function requestParticipantMarks(list: readonly (ParticipantMark | null)[]): void { drawings.request(keysOf(list)); }

/**
 * Decodes the given marks; settles when each is ready, failed or timed out, never rejects.
 * The boot awaits it for the marks the first frames need, so no HUD frame (and no pixel capture) draws a name without its mark.
 */
export function prepareParticipantMarks(list: readonly (ParticipantMark | null)[]): Promise<void> { return drawings.prepare(keysOf(list)); }

/** True while a requested mark still decodes: the HUD holds the whole label back meanwhile. A mark never requested is not held. */
export function markHeld(mark: ParticipantMark | null): boolean { return mark !== null && drawings.held(keyOf(mark)); }

/** Layout of a mark in em of the label font: flags 4:3 with an ink edge, the robot square. */
export function labelMark(mark: ParticipantMark | null): LabelMark | undefined {
  if (!mark) return undefined;
  const image = drawings.image(keyOf(mark));
  return mark.kind === 'flag' ? { image, w: 1, h: 0.75, gap: 0.3, outline: true } : { image, w: 1, h: 1, gap: 0.25 };
}
