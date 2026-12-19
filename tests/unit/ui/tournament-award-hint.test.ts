/** The tournament setup's hint that the champion of this bracket can end without the podium award (#2670). */
import { describe, expect, it } from 'vitest';
import { TOURNAMENT_PLAYERS_MAX, TOURNAMENT_PLAYERS_MIN } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT, PODIUM_MIN_WINS, PRIZE_MIN_POINTS, podiumCanMiss } from '../../../src/config/rules';
import { setLang } from '../../../src/i18n';
import { awardHint, noPrizeHint } from '../../../src/ui/screens/tournament-setup';

const standard = { ...CUSTOM_DEFAULT, on: false };

describe('tournament setup award hint', () => {
  it('shows for three players in single elimination and names the wins of the award rule', () => {
    setLang('en');
    expect(awardHint(3, 'single', standard)).toBe(`The tournament prize needs ${PODIUM_MIN_WINS} wins. A bye does not count.`);
    setLang('de');
    expect(awardHint(3, 'single', standard)).toBe(`Der Turnierpreis braucht ${PODIUM_MIN_WINS} Siege. Ein Freilos zählt nicht.`);
    setLang('en');
  });

  it('follows podiumCanMiss for every field and format the setup can start', () => {
    setLang('en');
    for (const format of ['single', 'double'] as const) for (let n = TOURNAMENT_PLAYERS_MIN; n <= TOURNAMENT_PLAYERS_MAX; n++) {
      expect(awardHint(n, format, standard) !== null, `${format} ${n}`).toBe(podiumCanMiss(n, format));
    }
    expect(awardHint(3, 'double', standard)).toBeNull();
    expect(awardHint(4, 'single', standard)).toBeNull();
  });

  it('stays silent for a field that cannot start', () => {
    setLang('en');
    expect(awardHint(2, 'single', standard)).toBeNull();
    expect(awardHint(0, 'single', standard)).toBeNull();
  });

  it('stays silent when the rules pay no prize at all: the no-prize hint speaks then', () => {
    setLang('en');
    const low = { ...CUSTOM_DEFAULT, on: true, points: PRIZE_MIN_POINTS - 1 };
    expect(noPrizeHint(low)).not.toBeNull();
    expect(awardHint(3, 'single', low)).toBeNull();
    const golden = { ...CUSTOM_DEFAULT, on: true, golden: true };
    expect(noPrizeHint(golden)).not.toBeNull();
    expect(awardHint(3, 'single', golden)).toBeNull();
    expect(awardHint(3, 'single', { ...CUSTOM_DEFAULT, on: true, points: PRIZE_MIN_POINTS })).not.toBeNull();
  });
});
