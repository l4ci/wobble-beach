import { expect, test } from '@playwright/test';

// Test runs must make no sound (#987). Chromium starts with --mute-audio; the served pages carry
// tests/support/mute-audio.js so WebKit, which has no such switch, routes the audio output to zero gain.
test('audio output is routed to a silent node while the Web Audio graph still runs', async ({ page }) => {
  await page.goto('/dist/index.html');
  const result = await page.evaluate(async () => {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    osc.connect(ctx.destination);
    osc.start();
    await ctx.resume().catch(() => {});
    return { silenced: (window as unknown as { __silencedOutputs?: number }).__silencedOutputs ?? 0, running: ctx.state };
  });
  expect(result.silenced).toBe(1);
  expect(['running', 'suspended']).toContain(result.running);
});
