// Build the pre-rollback source with the same observation harness. No base checkout is modified.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
const base = process.env.ROLLBACK_BASE_REF || execFileSync('git', ['merge-base', 'HEAD', 'origin/main'], { encoding: 'utf8' }).trim();
const root = resolve('.rota/debug/260-baseline-source');
mkdirSync(root, { recursive: true });
execFileSync('git', ['archive', '--output', `${root}/source.tar`, base, 'src']);
execFileSync('tar', ['-xf', `${root}/source.tar`, '-C', root]);
rmSync(`${root}/source.tar`);
mkdirSync(`${root}/tests/engines`, { recursive: true });
// The old host defaulted to 60 Hz even in custom speed. Preserve that actual negotiation in the baseline.
const harness = readFileSync('tests/engines/rollback-profile.ts', 'utf8').replace('delayFor(100, tickMs)', 'delayFor(100, 1000 / 60)');
writeFileSync(`${root}/tests/engines/rollback-profile.ts`, harness);
writeFileSync(`${root}/entry.ts`, "import { runProfile } from './tests/engines/rollback-profile'; window.__wbRollback = (p, s) => runProfile(p, s, 0, () => performance.now());");
writeFileSync(`${root}/index.html`, '<script type="module" src="./entry.ts"></script>');
writeFileSync(`${root}/vite.config.mjs`, `export default { root: ${JSON.stringify(root)}, base: './', build: { target: 'es2022', outDir: ${JSON.stringify(resolve('tests/visual/__out__/rollback-baseline'))}, emptyOutDir: true } };`);
execFileSync('pnpm', ['exec', 'vite', 'build', '--config', `${root}/vite.config.mjs`], { stdio: 'inherit' });
writeFileSync('tests/visual/__out__/rollback-baseline/base.json', JSON.stringify({ base }));
console.log(`Rollback baseline: ${base}`);
