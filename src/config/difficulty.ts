export interface Difficulty { react: number; err: number; jumpP: number; speed: number; name: string }

export const DIFF: readonly Difficulty[] = [
  { react: 14, err: 46, jumpP: 0.45, speed: 0.78, name: 'Leicht' },
  { react: 7,  err: 20, jumpP: 0.7,  speed: 0.92, name: 'Mittel' },
  { react: 3,  err: 6,  jumpP: 0.92, speed: 1.0,  name: 'Schwer' },
];
