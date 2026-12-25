// Renders every moment and scene of the built page to WAV files: node render.mjs <url of render.html> <output folder>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const [url, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const wav = samples => {
  const b = Buffer.alloc(44);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(3, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(48000, 24); b.writeUInt32LE(192000, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(32, 34); b.write('data', 36); b.writeUInt32LE(samples.length, 40);
  return Buffer.concat([b, samples]);
};
const browser = await chromium.launch();
const open = async () => { const p = await browser.newPage(); await p.goto(url); await p.waitForFunction(() => window.moments); return p; };
const page = await open();
const { moments, scenes } = await page.evaluate(() => ({ moments: window.moments, scenes: window.scenes }));
const ARENAS = ['beach', 'city', 'stadium', 'jungle', 'snow', 'canyon', 'lake', 'moon', 'cove'];
const jobs = [];
const add = (name, job) => jobs.push([name, job]);
for (const id of moments) {
  for (const seed of [1, 2, 3, 4]) { add(`m.${id}.today.${seed}`, { id, style: 'today', arena: 'off', parts: ['fx'], seed }); add(`m.${id}.new.${seed}`, { id, style: 'new', arena: 'off', parts: ['fx'], seed }); }
}
for (const id of ['point', 'matchWon', 'matchLost', 'crowdRise']) for (const crowd of ['small', 'big']) add(`c.${id}.${crowd}`, { id, style: 'new', arena: 'beach', crowd, parts: ['crowd'] });
for (const arena of ARENAS) add(`b.${arena}`, { id: 'none', style: 'new', arena, parts: ['bed'] });
for (const id of scenes) {
  add(`s.${id}.today`, { id, style: 'today', arena: 'off', parts: ['fx'] }); add(`s.${id}.new-fx`, { id, style: 'new', arena: 'off', parts: ['fx'] });
  if (id !== 'menu' && id !== 'six') for (const arena of id === 'long' ? ARENAS : ['beach', 'city', 'stadium']) add(`s.${id}.new-${arena}`, { id, style: 'new', arena, parts: ['fx', 'crowd', 'bed'] });
}
const total = jobs.length;
await Promise.all([page, await open(), await open()].map(async p => {
  for (let next = jobs.pop(); next; next = jobs.pop()) writeFileSync(join(out, `${next[0]}.wav`), wav(Buffer.from(await p.evaluate(j => window.renderSound(j), next[1]), 'base64')));
}));
await browser.close();
console.log(total, 'files');
