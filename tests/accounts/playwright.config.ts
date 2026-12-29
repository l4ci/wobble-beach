import { defineConfig } from '@playwright/test';
import { LINUX_FONT_ARGS } from '../support/linux-fonts';

// Dedicated live account flow; workers supply their allocated PORT.
export default defineConfig({
  testDir: '.', testMatch: '*.spec.ts', workers: 1, fullyParallel: false,
  timeout: 60_000,
  outputDir: '../../test-results/accounts',   // its own folder: Playwright empties it at the start of a run
  reporter: [['list'], ['../support/keep-failure-reporter.ts', { name: 'accounts' }]],
  globalSetup: '../support/browser-slots-setup.ts', // machine-wide browser worker limit (#2754)
  // Actions and network timings only (#1228): the server delay of a failed routed call is readable, and the full trace (DOM snapshots, screenshots) slowed the suite by about a sixth.
  // Two pages on one machine connect over plain local addresses, as in tests/engines: the test server names no STUN server,
  // and Chromium's mDNS names for local addresses do not resolve on every host (#415, #2935).
  use: { trace: { mode: 'retain-on-failure', screenshots: false, snapshots: false, sources: false }, baseURL: `http://localhost:${process.env.PORT ?? 20400}`, locale: 'en-US', launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns', '--mute-audio', ...LINUX_FONT_ARGS] } },
});
