/** What one person plays a match of two against two (#3000) with. Gamepads count in the order of the browser. */
export type TeamControl = 'arrows' | 'wasd' | 'touch' | 'tilt' | `pad${1 | 2 | 3 | 4}`;
/** The control at each place of the simulation; null = a bot. */
export type TeamSeats = readonly [TeamControl | null, TeamControl | null, TeamControl | null, TeamControl | null];
