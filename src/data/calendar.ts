/** Date arithmetic without a clock: month numbers 1–12. */
export interface CalendarDay { y: number; m: number; d: number }

export const daysIn = (y: number, m: number): number => m === 2 ? (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31;
