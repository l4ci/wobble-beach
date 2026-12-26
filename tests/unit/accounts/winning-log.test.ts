import { expect, it } from 'vitest';
import { CAREER_OPPONENTS } from '../../../src/data/career';
import { replayToFinish, type ReplayRules } from '../../../src/sim/replay';
import { winningLog } from '../../accounts/winning-log';

const opponent = CAREER_OPPONENTS[0]!;
const rules: ReplayRules = { mode: 'bot', custom: { ...opponent.rules }, turbo: false, setsMode: 1, level: opponent.level, personality: ['classic', opponent.personality] };

// The scripted player lost seed 11 from these start frames without another try (#2894).
it('the scripted career player wins from the start frames that a single try loses', () => {
  const lost = Array.from({ length: 12 }, (_, i) => 111 + i).filter(frame => replayToFinish(winningLog(11, rules, frame)).winner !== 0);
  expect(lost).toEqual([]);
}, 60_000);
