export interface Difficulty { react: number; err: number; jumpP: number; speed: number; name: string }

export const DIFF: readonly Difficulty[] = [
  { react: 14, err: 49, jumpP: 0.45, speed: 0.78, name: 'Leicht' },
  { react: 7,  err: 22, jumpP: 0.7,  speed: 0.92, name: 'Mittel' },
  { react: 3,  err: 7,  jumpP: 0.92, speed: 1.0,  name: 'Schwer' },
];
