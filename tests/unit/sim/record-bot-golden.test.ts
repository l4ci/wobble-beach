import { writeFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { botCases, playBotsRun } from './support/bot-golden';
import { recordPreviousBotDoc } from './support/legacy-replay';

const path = (name: string) => new URL(`../../fixtures/golden/${name}`, import.meta.url);

// Recorder for the two bot fixtures (#770 ruling: recorded from this sim, not from legacy/). Skipped unless asked:
//   RECORD_BOT_GOLDEN=1 pnpm vitest run tests/unit/sim/record-bot-golden.test.ts
describe.skipIf(!process.env.RECORD_BOT_GOLDEN)('record bot golden fixtures', () => {
  it('writes bot-control.json and bots-vs-bots.json', () => {
    writeFileSync(path('bot-control.json'), JSON.stringify(botCases()) + '\n');
    writeFileSync(path('bots-vs-bots.json'), JSON.stringify(playBotsRun()) + '\n');
    writeFileSync(new URL('../../fixtures/replays/before-770-bot.json', import.meta.url), JSON.stringify(recordPreviousBotDoc()) + '\n');
  });
});
