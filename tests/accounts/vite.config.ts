import { defineConfig, mergeConfig } from 'vite';
import base from '../../vite.config';

// Test-only access to the real completed-match path; never included in production builds.
export default mergeConfig(base, defineConfig({
  plugins: [{ name: 'account-match-test', transformIndexHtml: { order: 'pre', handler: html => html.replace('</body>', '<script type="module" src="/tests/accounts/match-harness.ts"></script></body>') } }],
  build: { outDir: 'tests/visual/__out__/accounts', emptyOutDir: true },
}));
