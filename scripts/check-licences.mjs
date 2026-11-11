// Fails when an installed dependency has a licence outside the allow list.
// Uses `pnpm licenses list --json`. Run `pnpm install` first.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ALLOWED = new Set([
  'MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', '0BSD', 'CC0-1.0',
  'BlueOak-1.0.0', 'Unlicense', 'Python-2.0',
  // MIT-0 is MIT without the attribution requirement (nodemailer today).
  'MIT-0',
]);

// Named exceptions: test-only tools that never ship with the game or the server image.
// MPL-2.0 is file-level copyleft; it binds changes to those files, which we do not make.
const TEST_ONLY = new Map([
  ['@axe-core/playwright', 'MPL-2.0'],
  ['axe-core', 'MPL-2.0'],
]);

// SPDX expressions: one OR branch must be fully allowed; every AND part of it must be allowed.
export function isAllowed(expr) {
  const clean = expr.replace(/[()]/g, ' ').trim();
  return clean.split(/\s+OR\s+/).some(alt => alt.split(/\s+AND\s+/).every(l => ALLOWED.has(l.trim())));
}

export function findViolations(byLicence) {
  const bad = [];
  for (const [licence, pkgs] of Object.entries(byLicence)) {
    if (isAllowed(licence)) continue;
    for (const p of pkgs) if (TEST_ONLY.get(p.name) !== licence) bad.push(`${p.name}@${p.versions.join(',')}: ${licence}`);
  }
  return bad;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = execFileSync('pnpm', ['licenses', 'list', '--json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const bad = findViolations(JSON.parse(out));
  if (bad.length) {
    console.error(`Licences outside the allow list (${bad.length}):\n${bad.join('\n')}`);
    process.exit(1);
  }
  console.log('All dependency licences are on the allow list.');
}
