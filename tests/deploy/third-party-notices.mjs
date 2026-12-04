// Run by `pnpm test:deploy` (also `pnpm test:deploy:build`, part of `pnpm test:suites`); no server needed.
// The built game ships the lipis/flag-icons drawings, so the build must ship their MIT notice too (#1107).
// Since #1878 each flag is its own .svg asset, loaded when shown; older builds inlined them in the scripts.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(process.env.LANGUAGE_DIST ?? 'dist');
assert(existsSync(join(root, 'index.html')), `Run pnpm build first (${root})`);

const assets = join(root, 'assets');
const shipsFlags = readdirSync(assets).filter(f => /\.(js|svg)$/.test(f)).some(f => readFileSync(join(assets, f), 'utf8').includes('flag-icons-de'));
assert(shipsFlags, 'the build ships the flag drawings (flag-icons-de)');

const notice = join(root, 'licenses', 'flag-icons.txt');
assert(existsSync(notice), 'dist/licenses/flag-icons.txt exists');
const shipped = readFileSync(notice, 'utf8');
const source = readFileSync('src/ui/components/FLAG-ICONS-LICENSE.txt', 'utf8');
assert(shipped.includes(source.trim()), 'the shipped notice carries the full upstream MIT text');
assert.match(shipped, /github\.com\/lipis\/flag-icons/, 'the shipped notice names the source');
assert.match(shipped, /ac7e0eb3259eb62aa6100c435607e2fe03896a97/, 'the shipped notice names the pinned commit');
console.log('third-party notices: flag-icons MIT notice ships with the flags');
