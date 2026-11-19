import { basename } from 'node:path';
import type { FullConfig, FullResult, Reporter } from '@playwright/test/reporter';
import { keepFolder } from '../../scripts/gate-keep.mjs';

/**
 * Keeps a failed run's output folders (traces, error context, pixel diffs) outside the tree (#1218): the merge gate
 * runs each suite in a scratch tree it deletes, and Playwright's own output went with it. A passing run copies
 * nothing. Options: `name`, the label of the kept folder (`<name>-<timestamp>`, one of KEEP_NAMES).
 */
export default class KeepFailureReporter implements Reporter {
  private outputDirs: string[] = [];
  constructor(private readonly options: { name?: string } = {}) {}
  onBegin(config: FullConfig): void { this.outputDirs = [...new Set(config.projects.map(project => project.outputDir))]; }
  onEnd(result: FullResult): void {
    // A run that passes on a retry keeps nothing; no config sets retries.
    if (result.status === 'passed' || !this.outputDirs.length) return;
    try {
      const kept = keepFolder({ srcs: this.outputDirs, name: this.options.name ?? basename(this.outputDirs[0]!) });
      if (kept) console.log(`kept the output of the failed run in ${kept}`);
    } catch (error) { console.log(`could not keep the output of the failed run: ${(error as Error).message}`); }
  }
  printsToStdio(): boolean { return false; }
}
