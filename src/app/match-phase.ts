/** The menu scene shows its idle ball only in the menu phase on the main menu card. */
export const menuBallVisible = (phase: string, screen: string | null | undefined): boolean => phase === 'menu' && screen === 'm-step1';

/** A language change redraws the game-over card only while the match is over. */
export const rendersGameOver = (phase: string): boolean => phase === 'over';
