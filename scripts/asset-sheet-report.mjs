import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** The CLI and native Canvas tests consume exactly the browser bridge's serialized report. */
export function writeSheetResult(r, outFile, output = console) {
  if (!r.ok) { output.error(`ERROR: ${r.error}`); return 1; }
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, Buffer.from(r.png.split(',')[1], 'base64'));
  output.log(`Contact sheet: ${outFile}`);
  const fmt = b => b ? `x ${b.x0}…${b.x1}, y ${b.y0}…${b.y1}` : 'empty';
  if (r.combinations) {
    output.log(`Head shape: ${r.combinations.length} base hat/hair parts × 7 states × 2 facings`);
    for (const id of r.combinations) {
      const worst = r.observations.filter(o => o.item === id).sort((a, b) => b.exposedPixels - a.exposedPixels)[0];
      output.log(`${id}: max ${worst.exposedPixels} visible outline pixels vs plain (${worst.state}, ${worst.facing === 1 ? 'right' : 'left'})`);
    }
  } else {
    output.log(`Drawn (anchor px): right ${fmt(r.box.rechts)}; left ${fmt(r.box.links)}`);
    output.log('Grid: 1 world px/px; masks alpha > 40; colour change RGB distance sum > 30. Frame alpha > 0, tolerance 1 px.');
    for (const [name, m] of Object.entries(r.metrics ?? {})) {
      output.log(`${name}: ${m ? `${(m.value * 100).toFixed(2)} % (${m.numerator}/${m.denominator} px), ${m.item}, ${m.state}, ${m.shape}, ${m.facing === 1 ? 'right' : 'left'}` : 'not applicable'}`);
    }
  }
  if (r.patternMetrics) {
    const m = r.patternMetrics;
    output.log(`Pattern: face window max ${m.faceInk} px; mirroring max ${(m.mirror * 100).toFixed(2)} %; visibility min ${m.visible} px`);
  }
  for (const warning of r.warnings ?? []) output.warn(`WARNING ${warning}`);
  for (const i of r.issues) output.error(`ERROR ${i.item} (${i.facing === 1 ? 'faces right' : 'faces left'}): ${i.messages.join('; ')}`);
  if (!r.issues.length) output.log('Check: ok');
  return r.issues.length ? 1 : 0;
}
