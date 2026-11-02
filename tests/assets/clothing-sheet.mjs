// #236 extends the integrated strict checker to rear passes and visible face pixels.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
const server=await createServer({configFile:false,logLevel:'error',server:{host:'127.0.0.1',port:Number(process.env.ROTA_PORT_BASE),strictPort:true,hmr:false},optimizeDeps:{noDiscovery:true,entries:[]}});
const browser=await chromium.launch();
try{
  await server.listen();const page=await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.config.server.port}/scripts/asset-sheet.html`);
  const result=await page.evaluate(async()=>{
    const {renderSheet,tileView}=await import('/src/render/skins/sheet.ts');
    const {PARTS,partForItem}=await import('/src/render/skins/registry.ts');
    const {PALETTES}=await import('/src/data/colors.ts');
    const {HEAD_SHAPES}=await import('/src/render/skins/head-shapes.ts');
    const {anchorFrames,blobGeometry}=await import('/src/render/skins/geometry.ts');
    const {buildBodyPath}=await import('/src/render/skins/body.ts');
    const {drawFace}=await import('/src/render/skins/face.ts');
    const {drawPartPass}=await import('/src/render/skins/part-pass.ts');
    const {applyBodyTransform}=await import('/src/render/skins/body-transform.ts');
    const cape=renderSheet('vampirecape');
    const original=PARTS.vampirecape.drawBehind;
    let behindFace;
    try{
      // Deliberately outside the body slot, and extending under the entire face.
      // The checker must count its bounds but exclude the hidden cloth from face coverage.
      PARTS.vampirecape.drawBehind=(ctx,f)=>{ctx.save();applyBodyTransform(ctx,f);ctx.fillStyle=f.tint?.fill??'#123456';ctx.fillRect(-40,-65,80,100);ctx.restore();};
      behindFace=renderSheet('vampirecape');
    }finally{PARTS.vampirecape.drawBehind=original;}
    const summarize=(r,id)=>{
      const sheetCtx=r.canvas.getContext('2d'),pixels=sheetCtx.getImageData(0,0,r.canvas.width,r.canvas.height).data;
      const bg=n=>pixels[n]===244&&pixels[n+1]===239&&pixels[n+2]===228&&pixels[n+3]===255;
      // Find the first square tile from its visible background, independent of strip margins/density.
      let start=0;while(start<pixels.length&&!bg(start))start+=4;
      const x=(start/4)%r.canvas.width,y=Math.floor(start/4/r.canvas.width);let size=0;
      while(y+size<r.canvas.height&&bg(((y+size)*r.canvas.width+x)*4))size++;
      if(size<16)throw new Error('missing readable first tile');
      const cv=document.createElement('canvas');cv.width=cv.height=size;const c=cv.getContext('2d');
      c.fillStyle='#f4efe4';c.fillRect(0,0,size,size);
      const v=tileView('body');c.translate(size/2,size/2);c.scale(size/v.size,size/v.size);c.translate(-v.cx,-v.cy);
      const g=blobGeometry({wob:0,wobT:0,sway:0,shrinkT:0},0,0),f=anchorFrames(g,0,0,0,PALETTES.Orange,0);
      const p=partForItem(id),body={g,shape:HEAD_SHAPES.bumps,x:0,y:0};
      drawPartPass(c,p,f.body,'behind',body);buildBodyPath(c,g,body.shape);c.fillStyle=PALETTES.Orange.base;c.fill();
      c.strokeStyle=PALETTES.Orange.line;c.lineWidth=2.6;c.lineJoin='round';c.stroke();
      drawFace(c,f['eye-line'],'neutral',0);drawPartPass(c,p,f.body,'front',body);
      const expected=c.getImageData(0,0,size,size).data,actual=sheetCtx.getImageData(x,y,size,size).data;
      return {box:r.box,metrics:r.metrics,issues:r.issues,tiles:r.tiles,width:r.canvas.width,height:r.canvas.height,tileEqual:expected.every((v,n)=>v===actual[n])};
    };
    return {cape:summarize(cape,'vampirecape'),behindFace:{box:behindFace.box,metrics:behindFace.metrics,issues:behindFace.issues},shapeCount:Object.keys(HEAD_SHAPES).length,others:['overalls','tutu'].map(id=>({id,...summarize(renderSheet(id),id)}))};
  });
  assert.ok(result.cape.box.rechts.y1>=40,'rear cape hem must contribute to measured bounds');
  assert.ok(result.cape.box.rechts.x1>=40,'rear cape width must contribute to measured bounds');
  assert.equal(result.cape.issues.length,0,JSON.stringify(result.cape.issues));
  assert.ok(result.behindFace.issues.some(i=>i.messages.some(m=>/Slot-Rahmen/.test(m))),'oversized rear cloth must fail frame rule');
  assert.equal(result.behindFace.metrics.faceRest.value,0,'cloth hidden by the body must not count as visible face coverage');
  assert.equal(result.behindFace.metrics.faceExtreme.value,0,'hidden rear cloth stays out of extreme face coverage');
  for(const r of [result.cape,...result.others]){
    assert.equal(r.issues.length,0,JSON.stringify(r.issues));
    assert.ok(r.width<=1920&&r.height<1200,'preserve compact PR strip');
    assert.equal(r.tiles.length,7+1+result.shapeCount-1+2,'seven states, opposite facing, all extra shapes and two variants');
    assert.ok(r.tileEqual,'sheet pixels follow rear/body/face/front composition');
  }
  console.log(JSON.stringify(result));
}finally{await browser.close();await server.close();}
