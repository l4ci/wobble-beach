// Builds tests/fixtures/legacy-harness.html: the untouched legacy game plus a
// window.__wb block that exposes the IIFE internals (getters/setters, since the
// state lives in `let` bindings). Generated file is git-ignored.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const src = resolve(root, 'legacy/Wobble Beach.html');
const out = resolve(root, 'tests/fixtures/legacy-harness.html');

// Physics override (#51/#52): legacy/ stays frozen, so the instrumented COPY gets the new base constants
// (ball radius 28 (#89), blob run speed +5 %; jump stays at legacy -14.2, #130). Golden fixtures then keep proving sim parity.
const OVERRIDES = [
  ['let BALL_R = 24; const BALL_R0 = 24,', 'let BALL_R = 28; const BALL_R0 = 28,'],
  ['const BLOB_SPEED = 5.2, BLOB_JUMP', 'const BLOB_SPEED = 5.46, BLOB_JUMP'],
];

const MARKER = '})();\n</script>';
let html = readFileSync(src, 'utf8');
for (const [from, to] of OVERRIDES) {
  if (html.split(from).length !== 2) throw new Error(`expected exactly one ${JSON.stringify(from)}`);
  html = html.replace(from, to);
}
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
