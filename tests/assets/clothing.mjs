// Real Chromium raster proof for #236. Baseline captured before adding the rear pass.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
const capture = process.argv.includes('--capture-base');
// #323 intentionally changes belts; their silhouette contact is proved in wrap-edges.mjs.
const unchanged = values => Object.fromEntries(Object.entries(values).filter(([id]) => !['piratebelt', 'leatherbelt'].includes(id.split(':')[0])));
const selected = process.argv.find(a=>a.startsWith('--parts='))?.slice(8).split(',') ?? ['vampirecape','overalls','tutu'];
const fixture = new URL('../fixtures/clothing-before.json', import.meta.url);
const before = capture ? null : JSON.parse(readFileSync(fixture, 'utf8'));
const baseRef = process.argv.find(a=>a.startsWith('--base-ref='))?.slice(11);
const baseRoot = baseRef ? realpathSync(mkdtempSync(join(tmpdir(), `w1-clothing-base-${process.env.ROTA_DB_SUFFIX??'w1'}-`))) : undefined;
if (baseRoot) execFileSync('tar', ['-x', '-C', baseRoot], { input: execFileSync('git', ['archive', baseRef, 'src', 'scripts/asset-sheet.html', 'package.json', 'tsconfig.json'], { maxBuffer: 16 * 1024 * 1024 }) });
const server = await createServer({ root:baseRoot, configFile: false, logLevel: 'error', server: {
  host: '127.0.0.1', port: Number(process.env.ROTA_PORT_BASE), strictPort: true, hmr: false, watch: null,
}, optimizeDeps: { noDiscovery: true, entries: [] } });
const browser = await chromium.launch();
try {
  await server.listen();
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.config.server.port}/scripts/asset-sheet.html`);
  await page.waitForFunction(() => window.__ready === true);
  const result = await page.evaluate(async ({ oldIds, capture, selected }) => {
    const { ITEMS } = await import('/src/data/items.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const { drawBlob } = await import('/src/render/blob.ts');
    const { resolveSkin } = await import('/src/render/skins/registry.ts');
    const { drawItemThumb } = await import('/src/render/skins/thumbnail.ts');
    const { HEAD_SHAPES } = await import('/src/render/skins/head-shapes.ts');
    const { SLOT_FRAMES } = await import('/src/render/skins/fit.ts');
    // Numeric states keep this baseline independent of sheet label corrections.
    const states = [{ wob:0,sway:0,shrinkT:0 },{ wob:.3,sway:0,shrinkT:0 },{ wob:-.28,sway:0,shrinkT:0 },
      { wob:0,sway:-12,shrinkT:0 },{ wob:0,sway:12,shrinkT:0 },{ wob:0,sway:0,shrinkT:55 },{ wob:.3,sway:12,shrinkT:55 }];
    const cv = document.createElement('canvas'); cv.width = cv.height = 260;
    const ctx = cv.getContext('2d', { willReadFrequently:true });
    const hash = async values => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', values))).map(v=>v.toString(16).padStart(2,'0')).join('');
    const controls = {};
    for (const id of oldIds ?? ITEMS.map(i=>i.id)) {
      const item = ITEMS.find(i=>i.id===id), hashes = [];
      for (const state of states) for (const idx of [0,1]) for (const shape of Object.keys(HEAD_SHAPES)) {
        ctx.clearRect(0,0,260,260);
        drawBlob(ctx, { x:130,y:205,cos:{...state,wobT:0} }, idx, {
          shadow:null,frame:0,phase:'menu',ball:{x:240,y:110},look:{x:240,y:110},palette:PALETTES.Orange,face:'neutral',
          skin:resolveSkin({ id:item.slot==='headShape'?id:shape,parts:item.slot==='headShape'?[]:[id] }),
        });
        hashes.push(await hash(ctx.getImageData(0,0,260,260).data));
      }
      ctx.clearRect(0,0,260,260); drawItemThumb(ctx,64,id,PALETTES.Orange);
      hashes.push(await hash(ctx.getImageData(0,0,260,260).data));
      controls[id] = await hash(new TextEncoder().encode(hashes.join('')));
    }
    const metrics = {};
    if (!capture) {
      const { partForItem } = await import('/src/render/skins/registry.ts');
      const { drawPartPass } = await import('/src/render/skins/part-pass.ts');
      const { anchorFrames, blobGeometry } = await import('/src/render/skins/geometry.ts');
      const { buildBodyPath } = await import('/src/render/skins/body.ts');
      const { drawFace } = await import('/src/render/skins/face.ts');
      const { mkBlob } = await import('/src/sim/blob.ts');
      const { renderItemImage } = await import('/src/render/skins/item-image.ts');
      const N=400, S=2, X=200, Y=300;
      const canvas = () => { const c=document.createElement('canvas');c.width=c.height=N;return c.getContext('2d',{willReadFrequently:true}); };
      const bodyCtx=canvas(), inkCtx=canvas(), faceCtx=canvas(), composite=canvas(), gameCtx=canvas();
      const reset = c => {c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,N,N);c.setTransform(S,0,0,S,X,Y);};
      const pixels = c => c.getImageData(0,0,N,N).data;
      const fullStates=[...states,...[-12,12].flatMap(sway=>[0,55].map(shrinkT=>({wob:-.28,sway,shrinkT})))];
      for (const id of selected) {
        const rows=[];
        for (const item of ITEMS.filter(i=>i.part===id)) for (const state of fullStates) for (const idx of [0,1]) for (const shape of Object.keys(HEAD_SHAPES)) {
          const g=blobGeometry({...state,wobT:0},0,0), frames=anchorFrames(g,0,0,idx,PALETTES.Orange,0);
          const part=partForItem(item.id), f=frames.body, body={g,shape:HEAD_SHAPES[shape],x:0,y:0};
          reset(bodyCtx);bodyCtx.scale(g.sx*g.shr,g.sy*g.shr);buildBodyPath(bodyCtx,g,body.shape);bodyCtx.fill();const mask=pixels(bodyCtx);
          reset(faceCtx);drawFace(faceCtx,frames['eye-line'],'neutral',idx);const face=pixels(faceCtx);
          reset(inkCtx);drawPartPass(inkCtx,part,f,'behind',body);const rear=pixels(inkCtx);
          reset(inkCtx);drawPartPass(inkCtx,part,f,'front',body);const front=pixels(inkCtx);
          reset(composite);drawPartPass(composite,part,f,'behind',body);
          composite.save();composite.scale(g.sx*g.shr,g.sy*g.shr);buildBodyPath(composite,g,body.shape);composite.fillStyle='#ff9900';composite.fill();composite.restore();
          const covered=pixels(composite);
          const blob={x:0,y:0,cos:{...state,wobT:Math.asin(-Math.sin(idx)*.012/.035)}};
          const env={shadow:null,frame:0,phase:'menu',face:'neutral',palette:PALETTES.Orange,look:{x:100,y:g.uy},ball:{x:100,y:g.uy}};
          reset(gameCtx);drawBlob(gameCtx,blob,idx,{...env,skin:resolveSkin({id:shape,parts:[item.id]})});const game=pixels(gameCtx);
          const gameG=blobGeometry(blob.cos,idx,0), gameFrames=anchorFrames(gameG,0,0,idx,PALETTES.Orange,0);
          const gameBody={g:gameG,shape:body.shape,x:0,y:0};
          // Compose the contract independently: rear, bare game body/face, front.
          // Draw on one surface so intermediate alpha quantization cannot create a false RGB difference.
          reset(composite);drawPartPass(composite,part,gameFrames.body,'behind',gameBody);
          drawBlob(composite,blob,idx,{...env,skin:resolveSkin({id:shape,parts:[]})});
          drawPartPass(composite,part,gameFrames.body,'front',gameBody);
          const expectedGame=pixels(composite);
          let wrongGame=0;
          for(let n=0;n<game.length;n+=4)if([0,1,2,3].some(c=>game[n+c]!==expectedGame[n+c]))wrongGame++;
          let rearHidden=0,rearVisible=0,wrongRear=0,frontSolid=0,faceOverlap=0,outside=0,fringe=0,left=0,right=0,bodySolid=0;
          for(let n=0;n<mask.length;n+=4){
            if(mask[n+3]===255)bodySolid++;
            if(rear[n+3]===255 && mask[n+3]===255){rearHidden++;if(covered[n]!==255||covered[n+1]!==153||covered[n+2]!==0)wrongRear++;}
            if(rear[n+3]===255 && mask[n+3]===0)rearVisible++;
            if(front[n+3]>0 && face[n+3]>0)faceOverlap++;
            if(front[n+3]===255){frontSolid++;if(mask[n+3]===0)outside++;}
            if(front[n+3]>0 && mask[n+3]===0)fringe++;
            if(front[n+3]>=128 && mask[n+3]===0){const x=(n/4)%N;if(x<X)left++;else right++;}
          }
          let bellyBody=0,bellyInk=0,antialias=0;
          for(let n=0;n<mask.length;n+=4){
            const y=(Math.floor(n/4/N)-Y)/S;
            if(front[n+3]>0&&mask[n+3]>0&&mask[n+3]<255)antialias++;
            if(y>=-12*g.sy*g.shr&&y<=-8*g.sy*g.shr&&mask[n+3]>=128){bellyBody++;if(front[n+3]>=128)bellyInk++;}
          }
          // A body clip must never restrict the next front part.
          reset(inkCtx);drawPartPass(inkCtx,part,f,'front',body);inkCtx.fillStyle='#00ff00';inkCtx.fillRect(65,0,4,4);
          const leak=inkCtx.getImageData(X+S*66,Y+S,1,1).data;
          rows.push({item:item.id,state,idx,shape,wrongGame,rearHidden,rearVisible,wrongRear,frontSolid,faceOverlap,outside,fringe,left,right,coverage:frontSolid/bodySolid,bellyCoverage:bellyInk/bellyBody,antialias,clipIsolated:leak[1]===255&&leak[3]===255});
        }
        // Thumbnail composition independently observes the two passes around the body.
        const item=ITEMS.find(i=>i.part===id), p=partForItem(item.id), g=blobGeometry({wob:0,wobT:0,sway:0,shrinkT:0},0,0);
        const f=anchorFrames(g,0,0,0,PALETTES.Orange,0), b={g,shape:HEAD_SHAPES.bumps,x:0,y:0};
        ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,260,260);drawItemThumb(ctx,100,item.id,PALETTES.Orange);const thumb=ctx.getImageData(0,0,260,260).data;
        ctx.clearRect(0,0,260,260);ctx.save();ctx.translate(50,78);
        drawPartPass(ctx,p,f.body,'behind',b);buildBodyPath(ctx,g,b.shape);ctx.fillStyle=PALETTES.Orange.base;ctx.fill();ctx.strokeStyle=PALETTES.Orange.line;ctx.lineWidth=2.6;ctx.lineJoin='round';ctx.stroke();
        drawFace(ctx,f['eye-line'],'neutral',0);drawPartPass(ctx,p,f.body,'front',b);ctx.restore();
        const expectedThumb=ctx.getImageData(0,0,260,260).data;
        const thumbEqual=thumb.every((v,n)=>v===expectedThumb[n]);
        // The exported full figure must be exactly the game at its documented inputs.
        const image=renderItemImage(item.id), imageCtx=image.getContext('2d');
        const expected=document.createElement('canvas');expected.width=expected.height=160;
        const blob=mkBlob(80,PALETTES.Orange.base,PALETTES.Orange.shade,'');blob.y=144;
        drawBlob(expected.getContext('2d'),blob,0,{shadow:null,frame:0,phase:'menu',face:'neutral',palette:PALETTES.Orange,look:{x:180,y:74},ball:{x:0,y:0},skin:resolveSkin({id:'bumps',parts:[item.id]})});
        const a=imageCtx.getImageData(0,0,160,160).data,e=expected.getContext('2d').getImageData(0,0,160,160).data;
        metrics[id]={rows,thumbEqual,imageEqual:a.every((v,n)=>v===e[n])};
      }
    }
    const catalog = Object.fromEntries(['vampirecape','overalls','tutu'].map(id=>[id,ITEMS.filter(i=>i.part===id).length]));
    const variants=Object.fromEntries(['vampirecape','overalls','tutu'].map(id=>[id,ITEMS.filter(i=>i.part===id&&i.tint).length]));
    return { controls, catalog, variants, frame:SLOT_FRAMES.body, metrics, shapes:Object.keys(HEAD_SHAPES) };
  }, { oldIds:before ? Object.keys(before.controls) : null, capture, selected });
  if(capture) writeFileSync(fixture,JSON.stringify(result,null,2)+'\n');
  else {
    assert.deepEqual(unchanged(result.controls),unchanged(before.controls),'existing non-wrap item game/thumbnail pixels changed');
    assert.deepEqual(result.frame,before.frame,'body frame changed');
  }
  console.log(`Exact non-wrap controls: ${Object.keys(unchanged(result.controls)).length} items × 7 poses × 2 facings × ${result.shapes.length} shapes + thumbnails`);
  for(const [id,m] of Object.entries(result.metrics)) {
    assert.ok(m.rows.length>0,`${id}: missing registered drawing`);
    assert.ok(m.thumbEqual,`${id}: thumbnail pass composition`);assert.ok(m.imageEqual,`${id}: full figure composition`);
    for(const r of m.rows){
      assert.equal(r.wrongGame,0,`${id}: game pass composition ${JSON.stringify(r)}`);
      assert.equal(r.faceOverlap,0,`${id}: face overlap ${JSON.stringify(r)}`);
      assert.ok(r.clipIsolated,`${id}: leaked clip`);
      if(id==='vampirecape'){assert.ok(r.rearHidden>0&&r.rearVisible>0&&r.frontSolid>0,JSON.stringify(r));assert.equal(r.wrongRear,0);}
      if(id==='overalls'){assert.equal(r.outside,0,JSON.stringify(r));assert.equal(r.fringe,0,JSON.stringify(r));assert.ok(r.coverage>.2,JSON.stringify(r));assert.ok(r.bellyCoverage>.95,JSON.stringify(r));}
      if(id==='tutu')assert.ok(r.left>0&&r.right>0,JSON.stringify(r));
    }
    console.log(`${id}: ${m.rows.length} raster cases; max face overlap ${Math.max(...m.rows.map(r=>r.faceOverlap))}; max solid outside ${Math.max(...m.rows.map(r=>r.outside))}; min coverage ${Math.min(...m.rows.map(r=>r.coverage)).toFixed(4)}; min belly coverage ${Math.min(...m.rows.map(r=>r.bellyCoverage)).toFixed(4)}; AA edge max ${Math.max(...m.rows.map(r=>r.antialias))} pixels; both preview compositions exact`);
  }
  console.log(`Catalog base ${JSON.stringify(before?.catalog??result.catalog)}; branch ${JSON.stringify(result.catalog)}; variants ${JSON.stringify(result.variants)}; body frame ${JSON.stringify(result.frame)}`);
} finally { await browser.close(); await server.close(); if(baseRoot)rmSync(baseRoot,{recursive:true,force:true}); }
