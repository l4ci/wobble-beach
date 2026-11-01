// Builds tests/fixtures/legacy-harness.html: the untouched legacy game plus a
// window.__wb block that exposes the IIFE internals (getters/setters, since the
// state lives in `let` bindings). Generated file is git-ignored.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const src = resolve(root, 'legacy/Wobble Beach.html');
const out = resolve(root, 'tests/fixtures/legacy-harness.html');

const MARKER = '})();\n</script>';
const html = readFileSync(src, 'utf8');
const count = html.split(MARKER).length - 1;
if (count !== 1) throw new Error(`expected exactly one ${JSON.stringify(MARKER)}, found ${count}`);

const fns = ['step', 'botControl', 'predict', 'pointFor', 'updateBall', 'updateBlob', 'blobBallCollision', 'resetPositions', 'newGame', 'pickPlan'];
// `let` bindings: getter + setter
const lets = ['state', 'mode', 'level', 'targetScore', 'score', 'sets', 'touches', 'server', 'hitStop', 'frame', 'timer', 'countdownN',
  'autoRestart', 'custom', 'setsMode', 'turbo', 'maxDeficit', 'playSeconds', 'ballChoice', 'reason', 'BALL_R', 'MAX_TOUCHES'];
// `const` bindings: getter only (mutate the object in place)
const consts = ['stats', 'ball', 'blobs', 'bots', 'input', 'input2', 'devs', 'fx', 'trail'];

const props = [
  ...fns.map(n => `${n},`),
  ...lets.map(n => `get ${n}() { return ${n}; }, set ${n}(v) { ${n} = v; },`),
  ...consts.map(n => `get ${n}() { return ${n}; },`),
];
const block = `\n// ---- test harness (generated) ----\nwindow.__wb = {\n${props.join('\n')}\n};\nfx.particles = fx.gimmicks = fx.clouds = false;\n`;

const idx = html.lastIndexOf(MARKER);
writeFileSync(out, html.slice(0, idx) + block + html.slice(idx));
console.log(`wrote ${out}`);
