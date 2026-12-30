import { defineConfig, devices } from '@playwright/test';
import { manualOff } from '../../scripts/affected-specs-lib.mjs';
import { playwrightPorts } from '../support/playwright-ports';
import { LINUX_FONT_ARGS } from '../support/linux-fonts';

const { port: PORT, workers } = playwrightPorts('engines');

const manual = manualOff(process.env).map(m => `**/${m.path}`);

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  // Manual measurements (see their headers): online-stalls (#909) registers only with WB_STALLS=1, online-experience (#2653) only with WB_EXPERIENCE=1, online-watch (#2895) only with WB_WATCH=1, network-gap (#2931) only with WB_NETWORK_GAP=1. The list is MANUAL_SPECS.
  testIgnore: manual,
  fullyParallel: true,
  workers,
  outputDir: '../../test-results/engines',   // its own folder: Playwright empties it at the start of a run, see playwright.config.ts
  reporter: [['list'], ['../support/keep-failure-reporter.ts', { name: 'engines' }]],
  globalSetup: '../support/browser-slots-setup.ts', // machine-wide browser worker limit (#2754)
  webServer: [
    {
      command: 'node tests/visual/serve.mjs',
      cwd: '../..',
      env: { PORT: String(PORT) },
      port: PORT,
      reuseExistingServer: false,
    },
  ],
  // No trace (#1228): tracing slows every page action; the ui-library suite lost about a sixth of its speed (see tests/ui-library/playwright.config.ts). Not measured here: the tick-driven specs are time-sensitive.
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [
    // Two contexts on one machine pair over plain host candidates: Chromium's mDNS names for local IPs
    // do not resolve on every host (#415). The switch replaces Playwright's own --disable-features list.
    { name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns', '--mute-audio', ...LINUX_FONT_ARGS] } } },
    { name: 'webkit', use: devices['Desktop Safari'], testIgnore: [/(webrtc|online-app|perf-overlay-app|online-in-step|live-watch-app|online-tournament|online-return|playtest-online|team-room)\.spec/, ...manual] },
  ],
});
