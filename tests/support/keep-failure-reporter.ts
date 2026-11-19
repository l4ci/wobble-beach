import { basename } from 'node:path';
import type { FullConfig, FullResult, Reporter } from '@playwright/test/reporter';
import { keepFolder } from '../../scripts/gate-keep.mjs';

/**
 * Keeps a failed run's output folder (traces, error context, pixel diffs) outside the tree (#1218): the merge gate
 * runs each suite in a scratch tree it deletes, and Playwright's own output went with it. A passing run copies
 * nothing. Options: `name`, the label of the kept folder (`<name>-<timestamp>`; default the output folder's name).
 */
export default class KeepFailureReporter implements Reporter {
  private outputDir = '';
  constructor(private readonly options: { name?: string } = {}) {}
  onBegin(config: FullConfig): void { this.outputDir = config.projects[0]?.outputDir ?? ''; }
  onEnd(result: FullResult): void {
    if (result.status === 'passed' || !this.outputDir) return;
    try {
      const kept = keepFolder({ src: this.outputDir, name: this.options.name ?? basename(this.outputDir) });
      if (kept) console.log(`kept the output of the failed run in ${kept}`);
    } catch (error) { console.log(`could not keep the output of the failed run: ${(error as Error).message}`); }
  }
  printsToStdio(): boolean { return false; }
}
