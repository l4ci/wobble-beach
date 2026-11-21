import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** The CLI and native Canvas tests consume exactly the browser bridge's serialized report. */
export function writeSheetResult(r, outFile, output = console) {
  if (!r.ok) { output.error(`FEHLER: ${r.error}`); return 1; }
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, Buffer.from(r.png.split(',')[1], 'base64'));
  output.log(`Kontaktbogen: ${outFile}`);
  const fmt = b => b ? `x ${b.x0}…${b.x1}, y ${b.y0}…${b.y1}` : 'leer';
  if (r.combinations) {
    output.log(`Kopfform: ${r.combinations.length} Hut-/Haar-Grundteile × 7 Zustände × 2 Blickrichtungen`);
    for (const id of r.combinations) {
      const worst = r.observations.filter(o => o.item === id).sort((a, b) => b.exposedPixels - a.exposedPixels)[0];
      output.log(`${id}: maximal ${worst.exposedPixels} sichtbare Konturpixel gegenüber plain (${worst.state}, ${worst.facing === 1 ? 'rechts' : 'links'})`);
    }
  } else {
    output.log(`Gezeichnet (Anker-px): rechts ${fmt(r.box.rechts)}; links ${fmt(r.box.links)}`);
    output.log('Raster: 1 Welt-px/px; Masken alpha > 40; Farbänderung RGB-Abstandssumme > 30. Rahmen alpha > 0, Toleranz 1 px.');
    for (const [name, m] of Object.entries(r.metrics ?? {})) {
      output.log(`${name}: ${m ? `${(m.value * 100).toFixed(2)} % (${m.numerator}/${m.denominator} px), ${m.item}, ${m.state}, ${m.shape}, ${m.facing === 1 ? 'rechts' : 'links'}` : 'nicht anwendbar'}`);
    }
  }
  if (r.patternMetrics) {
    const m = r.patternMetrics;
    output.log(`Muster: Gesichtsfenster max ${m.faceInk} px; Spiegelung max ${(m.mirror * 100).toFixed(2)} %; Sichtbarkeit min ${m.visible} px`);
  }
  for (const warning of r.warnings ?? []) output.warn(`WARNUNG ${warning}`);
  for (const i of r.issues) output.error(`FEHLER ${i.item} (${i.facing === 1 ? 'blickt rechts' : 'blickt links'}): ${i.messages.join('; ')}`);
  if (!r.issues.length) output.log('Prüfung: ok');
  return r.issues.length ? 1 : 0;
}
