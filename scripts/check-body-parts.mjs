// Real Canvas regression seam for #219. No silhouette clipping or head-shape exceptions.
// Baseline controls were captured on 5ddb5d6 before changing production code.
// ROTA_PORT_BASE=20500 node scripts/check-body-parts.mjs   (also run by tests/assets/body-parts.test.mjs)
// The exact-pixel controls hash a FIXED, named list of parts (CONTROL_PARTS), never the whole catalogue,
// so a new cosmetic cannot break the check. Re-record after an intended change to one of them:
//   ROTA_PORT_BASE=20500 node scripts/check-body-parts.mjs --write-baseline
// --measure writes metrics without containment assertions; --write-baseline is explicit fixture maintenance.
// 4 device px/world unit, alpha >=128 solid mask; alpha>0 fringes and weighted outside area are separate.
// The body fill excludes its separately drawn 2.6px outline.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
const baseline = process.argv.includes('--write-baseline');
const measure = process.argv.includes('--measure');
// Parts under containment test: they must stay inside the body fill.
const AFFECTED = ['lei', 'leatherbelt', 'piratebelt'];
// Control parts (plus 'face'): drawn independently of the body, so their pixels are pinned exactly.
// These are the ids present when the fixture was recorded; add one here only together with a re-record.
const CONTROL_PARTS = ['sunglasses', 'cap', 'headband', 'napoleon', 'crown', 'pirate', 'bikehelmet', 'soldierhelmet', 'wizard', 'goldchain',
  'shorthair', 'sidepart', 'curls', 'mohawk', 'longhair', 'bun', 'walrus', 'handlebar', 'pencil', 'chevron', 'fumanchu'];
// Known overhang of the belts beyond the body fill (since 78138a97, PR #326 "wrap belts and tutu around the body contour").
// Settled rule (maintainer decision 2026-11-20): belts wrap the body contour and may cover the outline.
// Measured maxima over 66 cases (4x px, alpha>=128 mask); a belt that gets worse than this fails, any other part must stay at zero.
const KNOWN_OVERHANG = {
  leatherbelt: { outside: 179, fringe: 192, alphaOutsidePct: 2.09, minInset: -1 },
  piratebelt: { outside: 291, fringe: 291, alphaOutsidePct: 2.21, minInset: -1 },
};
const parts = process.argv.find(a => a.startsWith('--parts='))?.slice(8).split(',') ?? ['lei', 'leatherbelt', 'piratebelt'];
const server = await createServer({ configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: Number(process.env.ROTA_PORT_BASE), strictPort: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, entries: [] } });
await server.listen();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.config.server.port}/scripts/asset-sheet.html`);
  await page.waitForFunction(() => window.__ready === true);
  const result = await page.evaluate(async ({ AFFECTED, CONTROL_PARTS }) => {
    const { PALETTES } = await import('/src/data/colors.ts');
    const { PARTS } = await import('/src/render/skins/registry.ts');
    const { HEAD_SHAPES } = await import('/src/render/skins/head-shapes.ts');
    const { anchorFrames, blobGeometry } = await import('/src/render/skins/geometry.ts');
    const { buildBodyPath } = await import('/src/render/skins/body.ts');
    const { drawFace } = await import('/src/render/skins/face.ts');
    const { SHEET_STATES, tileView } = await import('/src/render/skins/sheet.ts');
    const { SLOT_FRAMES } = await import('/src/render/skins/fit.ts');
    const affected = AFFECTED;
    const states = [...SHEET_STATES, ...[-12, 12].flatMap(sway => [0, 55].map(shrinkT => ({ label: `narrow/${sway}/${shrinkT}`, wob: -0.28, sway, shrinkT })))];
    const N = 800, S = 4, X = 400, Y = 650;
    const canvas = () => { const cv = document.createElement('canvas'); cv.width = cv.height = N; return cv.getContext('2d', { willReadFrequently: true }); };
    const body = canvas(), part = canvas();
    const reset = c => { c.setTransform(1,0,0,1,0,0); c.clearRect(0,0,N,N); c.setTransform(S,0,0,S,X,Y); };
    const pixels = c => c.getImageData(0,0,N,N).data;
    const rows = [], controls = {}, fallbacks = [], bounds = [];
    const hash = async c => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels(c)))).map(v => v.toString(16).padStart(2,'0')).join('');
    for (const state of states) for (const idx of [0, 1]) {
      // Geometry stays identical between facings (no idx-dependent idle wobble).
      const g = blobGeometry({ ...state, wobT: 0 }, 0, 0);
      const frames = anchorFrames(g, 0, 0, idx, PALETTES.Orange, 0.2);
      for (const id of CONTROL_PARTS) {
        const p = PARTS[id];
        reset(part); p.draw(part, frames[p.anchor]);
        controls[`${state.label}/${idx}/${id}`] = await hash(part);
      }
      reset(part); drawFace(part, frames['eye-line'], 'neutral', idx);
      controls[`${state.label}/${idx}/face`] = await hash(part);
      for (const id of affected) {
        const p = PARTS[id], f = frames[p.anchor], scalar = { ...f };
        delete scalar.bodyScale;
        reset(part); p.draw(part, scalar); const a = pixels(part);
        reset(part); p.draw(part, { ...scalar, bodyScale: { x: f.scale, y: f.scale } }); const b = pixels(part);
        fallbacks.push({ id, state: state.label, equal: a.every((v, i) => v === b[i]) });
      }
      for (const anchor of ['neck', 'body']) {
        const f = frames[anchor], v = tileView(anchor), box = SLOT_FRAMES[anchor];
        for (const [x,y] of [[box.x0,box.y0],[box.x1,box.y0],[box.x0,box.y1],[box.x1,box.y1]]) for (const affine of [false,true]) {
          const c = Math.cos(f.rot), s = Math.sin(f.rot);
          const ax = affine ? g.sx*g.shr : f.scale, ay = affine ? g.sy*g.shr : f.scale;
          // Extra extreme states are checked for containment, sheet bounds cover SHEET_STATES.
          if (SHEET_STATES.some(s => s.label === state.label)) bounds.push(Math.abs(f.x+ax*(c*x-s*y)-v.cx) <= v.size/2 && Math.abs(f.y+ay*(s*x+c*y)-v.cy) <= v.size/2);
        }
      }
      for (const shape of Object.keys(HEAD_SHAPES)) {
        reset(body); body.scale(g.sx*g.shr,g.sy*g.shr); buildBodyPath(body,g,HEAD_SHAPES[shape]); body.fill();
        const mask = pixels(body);
        for (const id of affected) {
          reset(part); PARTS[id].draw(part,frames[PARTS[id].anchor]); const ink = pixels(part);
          let solid=0,outside=0,fringe=0,totalAlpha=0,outsideAlpha=0,minInset=Infinity,width=0,nrows=0,overhang=0;
          for (let y=0;y<N;y++) {
            let p0=N,p1=-1,b0=N,b1=-1;
            for (let x=0;x<N;x++) {
              const i=(y*N+x)*4+3, p=ink[i], b=mask[i];
              totalAlpha+=p; outsideAlpha+=p*(1-b/255);
              if(p>0 && b===0) fringe++;
              if(b>=128) { b0=Math.min(b0,x); b1=x; }
              if(p>=128) { solid++; if(b<128) outside++; p0=Math.min(p0,x); p1=x; }
            }
            if(p1>=0 && b1>=0) {
              const inset=Math.min(p0-b0,b1-p1)/S;
              minInset=Math.min(minInset,inset); overhang=Math.max(overhang,-inset);
              width+=(p1-p0+1)/(b1-b0+1); nrows++;
            }
          }
          rows.push({ id, shape, facing: idx===0?1:-1, state:state.label, solid, outside, outsidePct:100*outside/solid, fringe, alphaOutsidePct:100*outsideAlpha/totalAlpha, minInset, overhang, widthRatio:width/nrows });
        }
      }
    }
    return { rows, controls, fallbacks, bounds, shapes:Object.keys(HEAD_SHAPES) };
  }, { AFFECTED, CONTROL_PARTS });
  const hashes = result.controls;
  const fixture = new URL('../tests/fixtures/body-parts-controls.json',import.meta.url);
  const report = process.env.BODY_PARTS_REPORT ?? '/tmp/w3-body-parts-results.json';
  writeFileSync(report,JSON.stringify({rows:result.rows,shapes:result.shapes},null,2));
  if(baseline) writeFileSync(fixture,JSON.stringify(hashes,null,2)+'\n');
  else {
    const recorded = JSON.parse(readFileSync(fixture,'utf8'));
    const differing = new Map();
    for (const key of new Set([...Object.keys(hashes), ...Object.keys(recorded)])) if (hashes[key] !== recorded[key]) {
      const id = key.split('/').pop();
      differing.set(id, [...(differing.get(id) ?? []), key]);
    }
    assert.equal(differing.size, 0, `excluded part/face pixels changed for ${[...differing].map(([id, k]) => `${id} (${k.length} keys, e.g. ${k[0]})`).join('; ')}. `
      + `If intended, re-record: ROTA_PORT_BASE=<port> node scripts/check-body-parts.mjs --write-baseline`);
  }
  for(const id of ['lei','leatherbelt','piratebelt']) {
    const rows=result.rows.filter(r=>r.id===id);
    const width=state=>rows.find(r=>r.state===state).widthRatio.toFixed(5);
    console.log(`${id}: ${rows.length} cases; max outside ${Math.max(...rows.map(r=>r.outsidePct)).toFixed(5)}%; fringe ${Math.max(...rows.map(r=>r.fringe))}; alpha outside ${Math.max(...rows.map(r=>r.alphaOutsidePct)).toFixed(5)}%; inset ${Math.min(...rows.map(r=>r.minInset))}; width rest/wide/narrow ${width('ruhe')}/${width('gestreckt')}/${width('gestaucht')}`);
  }
  if(!baseline && !measure) {
    assert.ok(result.fallbacks.every(r=>r.equal),'scalar handframe fallback changed');
    assert.ok(result.bounds.every(Boolean),'sheet view crops scalar or affine slot corners');
    for (const id of parts) for (const shape of result.shapes) for (const facing of [1, -1]) {
      const cells = result.rows.filter(r => r.id === id && r.shape === shape && r.facing === facing);
      const rest = cells.find(r => r.state === 'ruhe').widthRatio;
      for (const state of ['gestreckt', 'gestaucht']) {
        const ratio = cells.find(r => r.state === state).widthRatio;
        // Edge row inclusion at 4x quantizes the mean span, especially for the thin leather band.
        assert.ok(Math.abs(ratio - rest) < 0.015, `${id}/${shape}/${facing}/${state}: relative width ${ratio} vs rest ${rest}`);
      }
    }
    for(const r of result.rows.filter(r=>parts.includes(r.id))) {
      const known = KNOWN_OVERHANG[r.id] ?? { outside: 0, fringe: 0, alphaOutsidePct: 0, minInset: 0 };
      assert.ok(r.outside <= known.outside, `${r.id} outside ${r.outside} > allowed ${known.outside}: ${JSON.stringify(r)}`);
      assert.ok(r.fringe <= known.fringe, `${r.id} fringe ${r.fringe} > allowed ${known.fringe}: ${JSON.stringify(r)}`);
      assert.ok(r.alphaOutsidePct <= known.alphaOutsidePct, `${r.id} alphaOutsidePct ${r.alphaOutsidePct} > allowed ${known.alphaOutsidePct}`);
      assert.ok(r.minInset >= known.minInset, `${r.id} minInset ${r.minInset} < allowed ${known.minInset}`);
    }
  }
  console.log(`Exact controls: ${Object.keys(hashes).length}; shapes: ${result.shapes.join(', ')}; report: ${report}`);
} finally { await browser.close(); await server.close(); }
