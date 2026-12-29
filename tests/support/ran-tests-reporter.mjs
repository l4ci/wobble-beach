// Playwright reporter of a gate on two machines: writes the planned tests, each test that ran and the end of the run
// as JSON lines to WB_RAN_TESTS. scripts/gate-split.mjs reads them. With `--list` it writes the plan alone.
// Added on the command line (`--add-reporter`), so the suites' configs do not name it.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, relative, sep } from 'node:path';

export default class RanTestsReporter {
  constructor() {
    this.file = process.env.WB_RAN_TESTS;
    if (!this.file) throw new Error('ran-tests-reporter: WB_RAN_TESTS names no file');
  }

  write(entry) { appendFileSync(this.file, `${JSON.stringify(entry)}\n`); }

  onBegin(config, suite) {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, '');
    this.write({ planned: suite.allTests().map(test => {
      const [, project, , ...titles] = test.titlePath(); // root, project, file, then the describe blocks and the title
      return { id: test.id, project, file: relative(config.rootDir, test.location.file).split(sep).join('/'), titles };
    }) });
  }

  onTestEnd(test, result) {
    // A retried test ends once per attempt; only its last attempt counts.
    if (result.retry < test.retries && result.status !== test.expectedStatus && result.status !== 'skipped') return;
    this.write({ ran: test.id, project: test.titlePath()[1], status: result.status });
  }

  onEnd(result) { this.write({ end: result.status }); }

  printsToStdio() { return false; }
}
