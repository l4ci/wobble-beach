import { MOVE_NUMBERS, MOVES_STANDARD, type MoveNumber } from '../../config/moves';
import type { MoveNumbers, PlaytestVoteMove } from '@wobble/shared/protocol';
import { TICK_HZ } from '../../config/constants';

/** How an admin reads and types one number of the playtest moves (#3065). `raw` is the value in the match rules, `shown` the one on the page. */
interface Unit { sign: '%' | 's'; digits: number; /** Step of the slider, in raw values. */ step: number; shown(raw: number): number; raw(shown: number): number }
const PERCENT: Unit = { sign: '%', digits: 0, step: .01, shown: v => v * 100, raw: s => Math.round(s) / 100 };
const TICKS: Unit = { sign: 's', digits: 2, step: 1, shown: v => v / TICK_HZ, raw: s => Math.round(s * TICK_HZ) };
const TENTHS: Unit = { sign: 's', digits: 1, step: TICK_HZ / 10, shown: v => v / TICK_HZ, raw: s => Math.round(s * 10) * (TICK_HZ / 10) };
/** One half of the court is 400 px wide, so 1 % of it is 4 px. */
const HALF_COURT: Unit = { sign: '%', digits: 0, step: 4, shown: v => v / 4, raw: s => Math.round(s) * 4 };

export type NumberHint = 'height' | 'run' | 'hit' | 'half';
export interface NumberField { id: MoveNumber; move: PlaytestVoteMove; unit: Unit; hint?: NumberHint }
/** Every number of the moves, in the order of the page. */
export const NUMBER_FIELDS: readonly NumberField[] = [
  { move: 'crouch', id: 'crouchHeight', unit: PERCENT, hint: 'height' },
  { move: 'crouch', id: 'crouchBall', unit: PERCENT, hint: 'hit' },
  { move: 'crouch', id: 'crouchRun', unit: PERCENT, hint: 'run' },
  { move: 'spike', id: 'spikePower', unit: PERCENT, hint: 'hit' },
  { move: 'spike', id: 'spikeWeak', unit: PERCENT, hint: 'hit' },
  { move: 'spike', id: 'spikeWindow', unit: TICKS },
  { move: 'spike', id: 'spikeCooldown', unit: TENTHS },
  { move: 'spike', id: 'spikeMinAir', unit: TICKS },
  { move: 'dive', id: 'diveLength', unit: HALF_COURT, hint: 'half' },
  { move: 'dive', id: 'diveTicks', unit: TICKS },
  { move: 'dive', id: 'diveRecovery', unit: TICKS },
];

/** A number as the page shows it, without its unit. */
export const showNumber = (f: NumberField, raw: number, lang: string): string =>
  f.unit.shown(raw).toLocaleString(lang, { minimumFractionDigits: f.unit.digits, maximumFractionDigits: f.unit.digits, useGrouping: false });
/** What the admin typed as a value of the rules; null when it is no number or outside the range. A decimal comma is as good as a point. */
export function readNumber(f: NumberField, text: string): number | null {
  const plain = text.trim().replace(',', '.');
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(plain)) return null;
  const raw = f.unit.raw(Number(plain)), { min, max } = MOVE_NUMBERS[f.id];
  return raw < min || raw > max ? null : raw;
}

/** The numbers on the page: what they are now, what the admin changed, and typed text that is no valid value. */
export function createNumberDraft(active: MoveNumbers) {
  let now: MoveNumbers = { ...active };
  let draft: MoveNumbers = { ...active };
  const refused = new Map<MoveNumber, string>();
  const put = (id: MoveNumber, raw: number): void => { refused.delete(id); draft = { ...draft, [id]: raw }; };
  return {
    get now() { return now; },
    get draft() { return draft; },
    /** The text of a field whose value is refused. */
    refused: (id: MoveNumber): string | undefined => refused.get(id),
    changed: (id: MoveNumber): boolean => refused.has(id) || draft[id] !== now[id],
    counts: () => ({ changed: NUMBER_FIELDS.filter(f => refused.has(f.id) || draft[f.id] !== now[f.id]).length, refused: refused.size }),
    type(f: NumberField, text: string): void { const raw = readNumber(f, text); if (raw === null) refused.set(f.id, text); else put(f.id, raw); },
    put,
    toStandard(id: MoveNumber): void { put(id, MOVES_STANDARD[id]); },
    isStandard: (): boolean => refused.size === 0 && NUMBER_FIELDS.every(f => draft[f.id] === MOVES_STANDARD[f.id]),
    /** Other numbers became active: what the admin changed stays, the rest follows. */
    load(next: MoveNumbers): void { draft = Object.fromEntries(NUMBER_FIELDS.map(({ id }) => [id, draft[id] === now[id] ? next[id] : draft[id]])) as unknown as MoveNumbers; now = { ...next }; },
    /** Puts a whole set into the fields. */
    fill(set: MoveNumbers): void { refused.clear(); draft = { ...set }; },
    discard(): void { refused.clear(); draft = { ...now }; },
  };
}
export type NumberDraft = ReturnType<typeof createNumberDraft>;
