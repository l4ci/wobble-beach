import { describe, expect, it } from 'vitest';
import { pointReasonText } from '../../../src/game/hud-text';

const nameOf = (i: number) => (i === 0 ? 'Anna' : 'Ben');

describe('pointReasonText (D23: German text lives in the host layer)', () => {
  it('ground, 2p: names the side the ball landed on (`loser` = 1 - winner)', () => {
    expect(pointReasonText('ground', 0, '2p', nameOf)).toBe('Ball auf der Seite von Anna');
    expect(pointReasonText('ground', 1, '2p', nameOf)).toBe('Ball auf der Seite von Ben');
  });
  it('ground, bot: you vs bot side', () => {
    expect(pointReasonText('ground', 0, 'bot', nameOf)).toBe('Ball auf deiner Seite');
    expect(pointReasonText('ground', 1, 'bot', nameOf)).toBe('Ball auf der Seite von Ben');
  });
  it('touches, 2p: name of the loser', () => {
    expect(pointReasonText('touches', 0, '2p', nameOf)).toBe('Anna hat den Ball zu oft berührt');
    expect(pointReasonText('touches', 1, '2p', nameOf)).toBe('Ben hat den Ball zu oft berührt');
  });
  it('touches, bot: "Du"/"Bot"', () => {
    expect(pointReasonText('touches', 0, 'bot', nameOf)).toBe('Du hast den Ball zu oft berührt');
    expect(pointReasonText('touches', 1, 'bot', nameOf)).toBe('Ben hat den Ball zu oft berührt');
  });
});
