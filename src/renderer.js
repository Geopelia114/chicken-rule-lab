'use strict';

const pack = (r,g,b) => ((255<<24) | ((b&255)<<16) | ((g&255)<<8) | (r&255)) >>> 0;
const materialRGB = [[61,125,44],[248,133,34],[60,69,166],[231,233,217],[187,56,52],[36,147,146],[124,65,159],[246,204,65],[196,71,170],[41,39,54],[119,75,50],[95,191,215],[235,155,177]];
const materialCSS = materialRGB.map(c => 'rgb('+c.join(',')+')');
const fogTarget = [84,144,78];
function haze(r,g,b,amount) {
  return pack(Math.round(r+(fogTarget[0]-r)*amount),Math.round(g+(fogTarget[1]-g)*amount),Math.round(b+(fogTarget[2]-b)*amount));
}
function grain(x,z,seed) {
  let h=Math.imul(x+192,374761393)+Math.imul(z+336,668265263)+Math.imul(seed,69069);
  h=Math.imul(h^(h>>>13),1274126177);
  return ((h^(h>>>16))>>>0)/4294967296;
}
// Eight blocks of hand-pixelled scale per repeat. Average neighbouring texels for the distant ground.
function makeMaterials() {
  const side=128, levels=[];
  let pixels=new Uint32Array(materialRGB.length*side*side);
  for (let m=0;m<materialRGB.length;m++) for (let z=0;z<side;z++) for (let x=0;x<side;x++) {
    const fine=grain(x,z,19+m)-.5, clump=grain(x>>1,z>>1,53+m)-.5;
    const patch=grain(x>>2,z>>2,13+m)-.5, tile=grain(x>>4,z>>4,10+m)-.5;
    const fleck=grain(x>>1,(z+(x&1))>>1,77);
    const fuzz = m===0
      ? 23*fine+18*clump+10*patch+4*tile+(fleck>.86?12:fleck<.13?-10:0)
      : 10*fine+8*clump+4*patch+12*(grain(x>>2,z,36)-.5)+((z+(x>>2))%4===0 ? 5 : -1);
    const c=materialRGB[m];
    const r=c[0]+fuzz*(m===0?.91:.72), g=c[1]+fuzz*(m===0?1:.83), b=c[2]+fuzz*(m===0?.58:.63);
    pixels[m*side*side+z*side+x]=pack(limit(r,0,255),limit(g,0,255),limit(b,0,255));
  }
  for (let size=side;size>=1;size>>=1) {
    const banks=[pixels];
    for (let fog=1;fog<8;fog++) {
      const data=new Uint32Array(pixels.length), amount=fog*.065;
      for (let i=0;i<data.length;i++) {
        const p=pixels[i];
        data[i]=haze(p&255,(p>>>8)&255,(p>>>16)&255,amount);
      }
      banks.push(data);
    }
    levels.push({size,mask:size-1,shift:Math.log2(size),scale:size/8,banks});
    if (size===1) break;
    const half=size>>1, next=new Uint32Array(materialRGB.length*half*half);
    for (let m=0;m<materialRGB.length;m++) for(let z=0;z<half;z++) for(let x=0;x<half;x++){
      const src=m*size*size+(z*2)*size+x*2, a=pixels[src], b=pixels[src+1], c=pixels[src+size], d=pixels[src+size+1];
      next[m*half*half+z*half+x]=pack(Math.round(((a&255)+(b&255)+(c&255)+(d&255))/4),
        Math.round((((a>>>8)&255)+((b>>>8)&255)+((c>>>8)&255)+((d>>>8)&255))/4),
        Math.round((((a>>>16)&255)+((b>>>16)&255)+((c>>>16)&255)+((d>>>16)&255))/4));
    }
    pixels=next;
  }
  return levels;
}
let textures=makeMaterials();
function coarseMap(chunk) {
  if (!chunk.coarseDirty) return chunk.coarse;
  const side=CHUNK>>2, out=chunk.coarse || Array.from({length:8},()=>new Uint32Array(side*side));
  for (let z=0;z<side;z++) for(let x=0;x<side;x++) {
    let r=0,g=0,b=0;
    for(let j=0;j<4;j++) for(let i=0;i<4;i++){
      const col=textures[7].banks[0][chunk.cells[((z*4+j)<<SHIFT)+x*4+i]];
      r+=col&255;g+=(col>>>8)&255;b+=(col>>>16)&255;
    }
    for(let fog=0;fog<8;fog++) out[fog][z*side+x]=haze(r/16,g/16,b/16,fog*.065);
  }
  chunk.coarse=out; chunk.coarseDirty=false;
  return out;
}
const canvas=$('world'), brush=canvas.getContext('2d',{alpha:false});
const terrainCanvas=document.createElement('canvas'), terrainBrush=terrainCanvas.getContext('2d',{alpha:false});
let width=0, height=0, dpr=1, raster, terrainPixels;
let view='follow', needsRender=true;
const defaultYaw=41*Math.PI/180, defaultPitch=22.4*Math.PI/180;
const camera={yaw:defaultYaw,pitch:defaultPitch,zoom:1,panX:0,panY:0,panZ:0,tx:0,tz:0,distance:10,snap:true};
const atlas={zoom:1,panX:0,panZ:0,scale:1};
function resizeScene() {
  const box=canvas.getBoundingClientRect();
  width=Math.max(1,Math.round(box.width)); height=Math.max(1,Math.round(box.height));
  dpr=Math.min(window.devicePixelRatio || 1,2);
  canvas.width=Math.round(width*dpr); canvas.height=Math.round(height*dpr);
  brush.setTransform(dpr,0,0,dpr,0,0);
  const ratio=Math.min(1,Math.sqrt(690000/(width*height)));
  terrainCanvas.width=Math.max(1,Math.round(width*ratio));
  terrainCanvas.height=Math.max(1,Math.round(height*ratio));
  raster=terrainBrush.createImageData(terrainCanvas.width,terrainCanvas.height);
  terrainPixels=new Uint32Array(raster.data.buffer);
  needsRender=true;
}
function restoreCamera() {
  const volumeYaw={tower:-36,slant:166,airroad:76};
  const yaw=sim.volume?(volumeYaw[sceneName]??35)*Math.PI/180:defaultYaw;
  Object.assign(camera,{yaw,pitch:sim.volume?.56:defaultPitch,zoom:1,panX:0,panY:0,panZ:0,snap:true});
  Object.assign(atlas,{zoom:1,panX:0,panZ:0}); needsRender=true;
}
function perspective(poses,delta) {
  const sy=Math.sin(camera.yaw), cy=Math.cos(camera.yaw), sp=Math.sin(camera.pitch), cp=Math.cos(camera.pitch);
  let a=poses[0],b=poses[1]||a;
  if(poses.length>2){
    const xs=poses.map(p=>p.x),zs=poses.map(p=>p.z);a={x:Math.min(...xs),z:Math.min(...zs)};b={x:Math.max(...xs),z:Math.max(...zs)};
  }
  const vx=b.x-a.x,vz=b.z-a.z;
  const across=Math.abs(vx*cy-vz*sy)*.5, along=Math.abs(vx*sy+vz*cy)*.5;
  const safeWidth=Math.max(.55,width/height)*halfFov*.79;
  const fit=along*cp+Math.max((across+1.0)/safeWidth,(along*sp+1.15)/(halfFov*.73));
  const separation=Math.hypot(vx,vz);
  const portraitFit=limit(1.2*height/width,1,1.45);
  const near=(6.7+Math.min(5.7,separation*.94))*portraitFit;
  const desired=Math.max(near,fit)*camera.zoom;
  const framing=sceneName==='highway'?Math.min(1,separation*.17):0;
  const targetX=(a.x+b.x)*.5+camera.panX+cy*framing, targetZ=(a.z+b.z)*.5+camera.panZ-sy*framing;
  const k=camera.snap ? 1 : 1-Math.exp(-Math.max(delta,.012)*13);
  camera.tx+=(targetX-camera.tx)*k; camera.tz+=(targetZ-camera.tz)*k;
  camera.distance+=(desired-camera.distance)*k; camera.snap=false;
  return {x:camera.tx+sy*cp*camera.distance, y:.46+sp*camera.distance, z:camera.tz+cy*cp*camera.distance,
    sy,cy,sp,cp, f:height/(2*halfFov)};
}
function project(cam,x,y,z) {
  const vx=x-cam.x, vy=y-cam.y, vz=z-cam.z;
  const along=vx*cam.sy+vz*cam.cy, depth=-along*cam.cp-vy*cam.sp;
  const f=cam.f/Math.max(.035,depth);
  return {x:width/2+(vx*cam.cy-vz*cam.sy)*f, y:height/2-(vy*cam.cp-along*cam.sp)*f, depth};
}
// Inverse-project one scanline at a time. The terrain is an unbounded plane; there is no wraparound board.
function drawTerrain(cam) {
  const w=terrainCanvas.width,h=terrainCanvas.height,f=h/(2*halfFov);
  const horizon=h/2-f*cam.sp/cam.cp, skyHeight=Math.max(1,horizon);
  const field=displayField();
  for(let y=0;y<h;y++) {
    const offset=y*w,v=(h/2-y-.5)/f, down=cam.sp-v*cam.cp;
    if(down<=0) {
      const light=limit((y+.5)/skyHeight,0,1);
      terrainPixels.fill(pack(155+34*light,187+25*light,228+13*light),offset,offset+w);
      continue;
    }
    const t=cam.y/down, fog=limit(Math.floor(8*t/(t+420)),0,7);
    if(t>1900) {
      terrainPixels.fill(textures[7].banks[7][0],offset,offset+w); continue;
    }
    const lateral=t/f, forward=t*t/(f*cam.y);
    const footprint=Math.max(lateral,forward);
    const level=limit(Math.floor(Math.log2(Math.max(1,footprint*12))),0,7);
    const tex=textures[level], bank=tex.banks[fog], ts=tex.scale, tm=tex.mask, shift=tex.shift, area=tex.size*tex.size;
    const u=(.5-w/2)/f, into=cam.cp+v*cam.sp;
    let gx=cam.x+t*(-cam.sy*into+cam.cy*u), gz=cam.z+t*(-cam.cy*into-cam.sy*u);
    const incX=cam.cy*lateral, incZ=-cam.sy*lateral;
    const distant=lateral>1.5, flat=textures[7].banks[fog];
    const samples=!distant && forward>.64 ? Math.min(9,Math.ceil(forward*1.7)) : 1;
    let lastX=Infinity,lastZ=Infinity,cells=null,coarse=null;
    for(let x=0;x<w;x++,gx+=incX,gz+=incZ) {
      const bx=Math.floor(gx),bz=Math.floor(gz),cx=Math.floor(bx/CHUNK),cz=Math.floor(bz/CHUNK);
      if(cx!==lastX || cz!==lastZ) {
        const chunk=field.chunk(cx,cz);
        cells=chunk ? chunk.cells : null; coarse=chunk && distant ? coarseMap(chunk)[fog] : null; lastX=cx;lastZ=cz;
      }
      if(distant) {
        terrainPixels[offset+x]=coarse ? coarse[((bz&MASK)>>2)*8+((bx&MASK)>>2)] : flat[0];
      } else if(cells && samples>1) {
        // A pixel near the horizon covers a long strip of ground. Sample along that strip.
        const pattern=((Math.floor(gz*ts)&tm)<<shift)+(Math.floor(gx*ts)&tm);
        const slope=-forward*cam.cp/t;
        const ux=((gx-cam.x)*slope+lateral*cam.sy*cam.sp)/samples;
        const uz=((gz-cam.z)*slope+lateral*cam.cy*cam.sp)/samples;
        let sx=gx-ux*(samples-1)*.5,sz=gz-uz*(samples-1)*.5,rr=0,gg=0,bb=0;
        for(let s=0;s<samples;s++,sx+=ux,sz+=uz){
          const ix=Math.floor(sx),iz=Math.floor(sz),ncx=Math.floor(ix/CHUNK),ncz=Math.floor(iz/CHUNK);
          const source=ncx===cx && ncz===cz?cells:field.chunk(ncx,ncz)?.cells;
          const mat=source?source[((iz&MASK)<<SHIFT)+(ix&MASK)]:0;
          const colour=bank[mat*area+pattern];
          rr+=colour&255;gg+=(colour>>>8)&255;bb+=(colour>>>16)&255;
        }
        terrainPixels[offset+x]=pack(rr/samples,gg/samples,bb/samples);
      } else {
        const material=cells ? cells[((bz&MASK)<<SHIFT)+(bx&MASK)] : 0;
        const ix=Math.floor(gx*ts)&tm, iz=Math.floor(gz*ts)&tm;
        terrainPixels[offset+x]=bank[material*area+(iz<<shift)+ix];
      }
    }
  }
  terrainBrush.putImageData(raster,0,0);
  brush.imageSmoothingEnabled=true;
  brush.drawImage(terrainCanvas,0,0,width,height);
}
function mapTile(chunk) {
  if (chunk.mapDirty) {
    if(!chunk.mapCanvas) {
      chunk.mapCanvas=document.createElement('canvas'); chunk.mapCanvas.width=chunk.mapCanvas.height=CHUNK;
      chunk.mapContext=chunk.mapCanvas.getContext('2d');
      chunk.mapImage=chunk.mapContext.createImageData(CHUNK,CHUNK);
    }
    const data=new Uint32Array(chunk.mapImage.data.buffer);
    const colours=materialRGB.map((rgb,i)=>i?pack(...rgb):0);
    for (let i=0;i<data.length;i++) data[i]=colours[chunk.cells[i]];
    chunk.mapContext.putImageData(chunk.mapImage,0,0); chunk.mapDirty=false;
  }
  return chunk.mapCanvas;
}
function planeOverview(c){
  if(c.shape?.overview)return c.shape.overview;
  if(c.overview&&!c.overviewDirty)return c.overview;
  let x0=32,x1=0,z0=32,z1=0,r=0,g=0,b=0;
  for(let i=0;i<1024;i++)if(c.cells[i]){
    const x=i&31,z=i>>5,rgb=materialRGB[c.cells[i]];
    x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z);
    r+=rgb[0];g+=rgb[1];b+=rgb[2];
  }
  c.overviewDirty=false;
  const result={x0,x1,z0,z1,colour:pack(Math.round(r/c.used),Math.round(g/c.used),Math.round(b/c.used)),mini:null};
  if(c.shape)c.shape.overview=result;else c.overview=result;
  return result;
}
function planeMini(c,summary){
  if(summary.mini)return summary.mini;
  const bins=new Uint32Array(64);
  for(let by=0;by<8;by++)for(let bx=0;bx<8;bx++){
    let r=0,g=0,b=0,n=0;
    for(let j=0;j<4;j++)for(let i=0;i<4;i++){
      const m=c.cells[(by*4+j)*32+bx*4+i];if(!m)continue;
      const rgb=materialRGB[m];r+=rgb[0];g+=rgb[1];b+=rgb[2];n++;
    }
    if(n)bins[by*8+bx]=pack(Math.round(r/n),Math.round(g/n),Math.round(b/n));
  }
  return summary.mini=bins;
}
function activePlaneBounds(){
  if(sim.road||sim.tree)return sim.bounds;
  let left=sim.birds[0].x,right=left,top=sim.birds[0].z,bottom=top;
  for(const b of sim.birds){left=Math.min(left,b.x);right=Math.max(right,b.x);top=Math.min(top,b.z);bottom=Math.max(bottom,b.z);}
  for(const c of sim.field.chunks.values()){
    const a=planeOverview(c),x=c.cx*32,z=c.cz*32;
    left=Math.min(left,x+a.x0);right=Math.max(right,x+a.x1);top=Math.min(top,z+a.z0);bottom=Math.max(bottom,z+a.z1);
  }
  return {left,right,top,bottom};
}
const overviewLayer=document.createElement('canvas'),overviewBrush=overviewLayer.getContext('2d');
let overviewImage,overviewPixels,detailTiles=new Set();
function drawPlaneTiles(originX,originY,scale){
  if(sim.tree){sim.tree.draw(originX,originY,scale);return;}
  if(sim.road){drawRoadPlane(sim.road,originX,originY,scale);return;}
  const field=sim.field,terrain=displayField(),nextDetails=new Set(),side=32*scale;
  const compact=field.chunks.size>96&&side*dpr<32;
  const w=Math.ceil(width*dpr),h=Math.ceil(height*dpr);
  if(compact){
    if(!overviewImage||w!==overviewImage.width||h!==overviewImage.height){
      overviewLayer.width=w;overviewLayer.height=h;overviewImage=overviewBrush.createImageData(w,h);
      overviewPixels=new Uint32Array(overviewImage.data.buffer);
    }
    overviewPixels.fill(0);
  }
  function rect(x,y,ex,ey,colour){
    const x0=Math.max(0,Math.floor(x)),y0=Math.max(0,Math.floor(y));
    const x1=Math.min(w,Math.max(Math.floor(x)+1,Math.round(ex))),y1=Math.min(h,Math.max(Math.floor(y)+1,Math.round(ey)));
    for(let j=y0;j<y1;j++)for(let i=x0;i<x1;i++)overviewPixels[j*w+i]=colour;
  }
  for(const source of field.chunks.values()){
    const x=originX+source.cx*side,y=originY+source.cz*side;
    if(x>width||x+side<0||y>height||y+side<0)continue;
    const c=terrain===field?source:terrain.chunk(source.cx,source.cz);
    if(!compact){brush.drawImage(mapTile(c),x,y,side,side);nextDetails.add(c);continue;}
    const summary=planeOverview(c),ox=x*dpr,oy=y*dpr,step=scale*dpr;
    if(side*dpr<2){
      rect(ox+summary.x0*step,oy+summary.z0*step,ox+(summary.x1+1)*step,oy+(summary.z1+1)*step,summary.colour);
    }else{
      const mini=planeMini(c,summary),s=step*4;
      for(let k=0;k<64;k++)if(mini[k]){
        const u=ox+(k&7)*s,v=oy+(k>>3)*s;rect(u,v,u+s,v+s,mini[k]);
      }
    }
  }
  if(compact){overviewBrush.putImageData(overviewImage,0,0);brush.drawImage(overviewLayer,0,0,width,height);}
  for(const c of detailTiles)if(!nextDetails.has(c)){c.mapCanvas=c.mapContext=c.mapImage=null;c.mapDirty=true;}
  detailTiles=nextDetails;
}

function drawAtlas(poses) {
  const b=activePlaneBounds();
  const scale=Math.min(48,(width*.86)/(b.right-b.left+5),(height*.77)/(b.bottom-b.top+5))*atlas.zoom;
  atlas.scale=scale;atlas.baseScale=scale/atlas.zoom;
  const originX=width*.5-((b.left+b.right+1)*.5+atlas.panX)*scale;
  const originY=height*.53-((b.top+b.bottom+1)*.5+atlas.panZ)*scale;
  brush.fillStyle=sim.setup.spec?materialCSS[0]:'#537d47'; brush.fillRect(0,0,width,height);
  brush.save(); brush.imageSmoothingEnabled=false;
  drawPlaneTiles(originX,originY,scale);
  if(scale>=10) {
    brush.beginPath(); brush.lineWidth=1; brush.strokeStyle='rgba(31,57,33,.25)';
    for(let x=originX%scale;x<width;x+=scale){brush.moveTo(x,0);brush.lineTo(x,height);}
    for(let y=originY%scale;y<height;y+=scale){brush.moveTo(0,y);brush.lineTo(width,y);}
    brush.stroke();
  }
  for(const p of poses) {
    brush.save(); brush.translate(originX+p.x*scale,originY+p.z*scale); brush.rotate(-p.angle);
    const s=limit(scale*.46,5,12);
    brush.beginPath(); brush.moveTo(0,s);brush.lineTo(-s*.69,-s*.75);brush.lineTo(0,-s*.46);brush.lineTo(s*.69,-s*.75);brush.closePath();
    brush.lineJoin='round'; brush.lineWidth=4; brush.strokeStyle='#2b392e'; brush.stroke();
    brush.lineWidth=2; brush.strokeStyle='#fff9e9'; brush.stroke();
    brush.fillStyle=materialCSS[p.colour]; brush.fill(); brush.restore();
  }
  brush.restore();
}
const corners=[[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]];
const sides=[
  [[0,3,2,1],[0,0,-1]], [[4,5,6,7],[0,0,1]],
  [[0,4,7,3],[-1,0,0]], [[1,2,6,5],[1,0,0]],
  [[3,7,6,2],[0,1,0]], [[0,1,5,4],[0,-1,0]]
];
const feather=[251,249,232], whiteFeather=[255,254,243], underWing=[218,224,208];
const gold=[246,177,58], toe=[232,163,54], wattle=[203,57,48], eye=[39,38,34];
function castShadow(cam,p) {
  const c=project(cam,p.x+.09,0,p.z+.07);
  if(c.depth<.1) return;
  const a=project(cam,p.x+.57,0,p.z+.07), b=project(cam,p.x+.09,0,p.z+.46);
  brush.save(); brush.transform(a.x-c.x,a.y-c.y,b.x-c.x,b.y-c.y,c.x,c.y);
  const shadow=brush.createRadialGradient(0,0,0,0,0,1);
  shadow.addColorStop(0,'rgba(31,40,19,.46)'); shadow.addColorStop(.55,'rgba(32,39,21,.29)'); shadow.addColorStop(1,'rgba(32,39,21,0)');
  brush.fillStyle=shadow; brush.fillRect(-1,-1,2,2); brush.restore();
}
function chickenFaces(cam,p,faces) {
  const sin=Math.sin(p.angle), cos=Math.cos(p.angle), bob=.049*p.phase;
  const centre=project(cam,p.x,.5,p.z);
  if(centre.depth<.12 || centre.x < -150 || centre.x > width+150 || centre.y < -150 || centre.y > height+150) return;
  function box(x,y,z,sx,sy,sz,colour,tilt=0) {
    const ct=Math.cos(tilt),st=Math.sin(tilt);
    const wx=p.x+x*cos+z*sin,wz=p.z-x*sin+z*cos;
    const projected=corners.map(([i,j,k])=>{
      const lx=i*sx*.5, ly=j*sy*.5, lz=k*sz*.5, zz=ly*st+lz*ct;
      return project(cam,wx+lx*cos+zz*sin,y+ly*ct-lz*st,wz-lx*sin+zz*cos);
    });
    for(const [indices,n] of sides) {
      const nz=n[1]*st+n[2]*ct, ny=n[1]*ct-n[2]*st, nx=n[0]*cos+nz*sin, nwz=-n[0]*sin+nz*cos;
      const half=(Math.abs(n[0])*sx+Math.abs(n[1])*sy+Math.abs(n[2])*sz)*.5;
      if(nx*(cam.x-wx)+ny*(cam.y-y)+nwz*(cam.z-wz)<=half) continue;
      const points=indices.map(i=>projected[i]);
      if(points.some(pt=>pt.depth<=.06)) continue;
      const light=.75+.24*Math.max(0,nx*(-.48)+ny*.83+nwz*.29)+.035*Math.max(0,ny);
      const rgb=colour.map(v=>Math.min(255,Math.round(v*light)));
      faces.push({points,depth:points.reduce((sum,pt)=>sum+pt.depth,0)/4,fill:'rgb('+rgb.join(',')+')'});
    }
  }
  for(const sign of [-1,1]) {
    const stride=sign*p.stride, footZ=.055+stride*.105, lift=Math.max(0,stride)*.05;
    box(sign*.115,.13+lift*.5,footZ*.5,.058,.23,.06,gold,stride*.34);
    box(sign*.115,.034+lift,footZ+.045,.13,.055,.20,toe);
  }
  box(0,.425+bob,-.055,.46,.42,.64,feather);
  box(0,.56+bob,-.345,.26,.18,.17,whiteFeather,-.24);
  for(const sign of [-1,1]) {
    box(sign*.245,.447+bob,-.075,.115,.306,.44,underWing,-.11);
    box(sign*.26,.498+bob,-.056,.106,.236,.398,whiteFeather,-.085);
    box(sign*.273,.414+bob,-.216,.087,.102,.112,feather,-.085);
  }
  const headY=.73+bob+.012*p.phase, headZ=.219+.019*p.phase;
  box(0,headY,headZ,.365,.374,.375,whiteFeather);
  box(0,headY-.038,headZ+.225,.296,.106,.139,gold);
  box(0,headY-.109,headZ+.195,.118,.147,.116,wattle);
  for(const sign of [-1,1]) {
    box(sign*.139,headY+.061,headZ+.186,.071,.076,.016,eye);
    box(sign*.181,headY+.061,headZ+.143,.012,.067,.061,eye);
  }
}
function drawBirds(cam,poses) {
  const faces=[];
  for(const p of poses) castShadow(cam,p);
  for(const p of poses) chickenFaces(cam,p,faces);
  faces.sort((a,b)=>b.depth-a.depth);
  brush.lineJoin='round'; brush.lineWidth=.55;
  for(const face of faces) {
    const pts=face.points;
    brush.beginPath(); brush.moveTo(pts[0].x,pts[0].y);
    for(let i=1;i<pts.length;i++) brush.lineTo(pts[i].x,pts[i].y);
    brush.closePath(); brush.fillStyle=brush.strokeStyle=face.fill; brush.fill(); brush.stroke();
  }
}
const alphabet={
  '0':['01110','11011','11011','11011','11011','11011','01110'],
  '1':['0010','0110','0010','0010','0010','0010','0111'],
  '2':['01110','10001','00001','00110','01000','10000','11111'],
  '3':['11110','00001','00001','01110','00001','00001','11110'],
  '4':['00010','00110','01010','10010','11111','00010','00010'],
  '5':['11111','10000','10000','11110','00001','00001','11110'],
  '6':['01110','10000','10000','11110','10001','10001','01110'],
  '7':['11111','00001','00010','00100','01000','01000','01000'],
  '8':['01110','10001','10001','01110','10001','10001','01110'],
  '9':['01110','10001','10001','01111','00001','00001','01110'],
  ',':['0','0','0','0','0','1','1','1'],
  's':['0000','0111','1000','0110','0001','1110'],
  't':['0100','1110','0100','0100','0100','0011'],
  'e':['0000','0110','1001','1111','1000','0111'],
  'p':['0000','1110','1001','1110','1000','1000','1000']
};
let hudKey='';
function updateHUD() {
  const str=format(sim.tick), u=limit(Math.round(Math.min(width*.00535,height*.0105)),3,8);
  const key=str+'/'+u+'/'+dpr;
  if(key===hudKey) return;
  hudKey=key;
  const glyphWidth=(word,size)=>[...word].reduce((sum,c)=>sum+(alphabet[c][0].length+1)*size,0);
  const sub=Math.max(2,Math.round(u*.49)), word=sim.tick===1?'step':'steps';
  const hud=$('hud'), w=Math.max(glyphWidth(str,u),glyphWidth(word,sub))+u, h=u*9+sub*8+4;
  hud.width=Math.ceil(w*dpr); hud.height=Math.ceil(h*dpr); hud.style.width=w+'px'; hud.style.height=h+'px';
  const g=hud.getContext('2d'); g.scale(dpr,dpr);
  function lettering(text,x,y,size) {
    const bits=[]; let pos=x;
    for(const c of text) {
      const grid=alphabet[c];
      for(let j=0;j<grid.length;j++) for(let i=0;i<grid[j].length;i++) if(grid[j][i]==='1') bits.push([pos+i*size,y+j*size]);
      pos+=(grid[0].length+1)*size;
    }
    const edge=Math.max(1,Math.round(size*.29));
    g.fillStyle='#17231ceb';
    for(const [xx,yy] of bits) g.fillRect(xx-edge+1,yy-edge+edge, size+edge*2+1,size+edge*2+1);
    g.fillStyle='#172019'; for(const [xx,yy] of bits) g.fillRect(xx-edge,yy-edge,size+edge*2,size+edge*2);
    g.fillStyle='#fffef1'; for(const [xx,yy] of bits) g.fillRect(xx,yy,size,size);
  }
  lettering(str,Math.ceil(u/2),Math.ceil(u/2),u);
  lettering(word,Math.ceil(u/2)+1,u*8.8,sub);
  $('readout').textContent='第 '+str+' 步';
}
function brandMark() {
  const img=$('logo'),g=img.getContext('2d');
  const rect=(colour,x,y,w,h)=>{g.fillStyle=colour;g.fillRect(x,y,w,h);};
  rect('#e9ac60',7,17,2,4);rect('#e9ac60',12,16,2,4);rect('#ffbe70',6,20,4,1);rect('#ffbe70',12,19,4,1);
  rect('#bdcabe',3,9,13,8);rect('#f2f1da',4,8,12,8);rect('#fbf7e4',2,7,4,4);
  rect('#fdf6df',12,3,7,11);rect('#e4e6d3',11,5,2,8);rect('#2d352f',16,5,2,2);
  rect('#f1b052',17,8,5,2);rect('#d46344',16,10,2,3);
  rect('#cbd3c3',5,11,7,4);rect('#e3e5cd',5,10,6,3);
}
const iconStrokes={
  book:'M2.5 4.5 Q6 3.4 10 5.5 Q14 3.4 17.5 4.5 V15.5 Q14 14.5 10 16.5 Q6 14.5 2.5 15.5 Z M10 5.5 V16.5',
  expand:'M7 3 H3 V7 M13 3 H17 V7 M17 13 V17 H13 M7 17 H3 V13',
  collapse:'M3 7 H7 V3 M13 3 V7 H17 M17 13 H13 V17 M7 17 V13 H3',
  camera:'M3 6 H6 L7.4 4 H12.6 L14 6 H17 V15 H3 Z M12.6 10.5 A2.6 2.6 0 1 1 7.4 10.5 A2.6 2.6 0 1 1 12.6 10.5',
  map:'M3 3 H17 V17 H3 Z M3 9 H17 M9 3 V17',
  minus:'M4 10 H16',plus:'M4 10 H16 M10 4 V16',
  focus:'M7 3 H3 V7 M13 3 H17 V7 M17 13 V17 H13 M7 17 H3 V13 M12.4 10 A2.4 2.4 0 1 1 7.6 10 A2.4 2.4 0 1 1 12.4 10',
  restart:'M3 9 A6.6 6.6 0 1 1 5 15 M3 4 V9 H8',
  bookmark:'M5 3 H15 V17 L10 13.5 L5 17 Z',close:'M5 5 L15 15 M15 5 L5 15'
};
function paintIcon(holder,name) {
  let icon=holder.querySelector('canvas');
  if(!icon) {icon=document.createElement('canvas');icon.setAttribute('aria-hidden','true');icon.className='ui-icon';holder.append(icon);}
  icon.width=icon.height=40;
  const g=icon.getContext('2d');g.scale(2,2);
  const colour=getComputedStyle(holder).color;
  g.strokeStyle=g.fillStyle=colour;g.lineWidth=1.65;g.lineCap='round';g.lineJoin='round';
  if(name==='play' || name==='step') {
    g.fill(new Path2D(name==='play'?'M5 3.5 L16.5 10 L5 16.5 Z':'M3 4.5 L12.5 10 L3 15.5 Z'));
    if(name==='step') g.fillRect(14.5,4.5,2,11);
  } else if(name==='pause') { g.fillRect(5,3.5,3.2,13);g.fillRect(11.8,3.5,3.2,13); }
  else if(iconStrokes[name]) g.stroke(new Path2D(iconStrokes[name]));
}
for(const el of document.querySelectorAll('[data-icon]')) paintIcon(el,el.dataset.icon);
brandMark();
let highlightPeriod=true,firstPeriod=null,displayKey=-1,displaySource=null;
const markedTiles=new Map(),tintedTiles=new Map();
function buildPeriod(t){
  if(!firstPeriod){
    const walk=new Simulation(presets.solo);walk.run(9977);firstPeriod=[];
    for(let i=0;i<104;i++){
      const b=walk.birds[0];firstPeriod.push([b.x,b.z]);walk.step();
    }
  }
  markedTiles.clear();
  for(let i=0;i<Math.min(104,t-9977);i++){
    const [x,z]=firstPeriod[i],key=(x>>5)+','+(z>>5),index=(z&31)*32+(x&31);
    let bits=markedTiles.get(key);
    if(!bits){bits=new Uint8Array(1024);markedTiles.set(key,bits);}
    bits[index]^=1;
  }
}
function displayField(){
  if(!highlightPeriod||(sceneName!=='solo'&&sceneName!=='reverse')||sim.tick<=9977)return sim.field;
  if(displayKey!==sim.tick||displaySource!==sim.field){
    displayKey=sim.tick;displaySource=sim.field;tintedTiles.clear();buildPeriod(sim.tick);
    for(const [key,marks] of markedTiles){
      const [cx,cz]=key.split(',').map(Number),source=sim.field.chunk(cx,cz);if(!source)continue;
      const c={...source,cells:source.cells.slice(),shape:null,mapCanvas:null,coarse:null,mapDirty:true,coarseDirty:true,overviewDirty:true};
      for(let i=0;i<1024;i++)if(marks[i]&&c.cells[i]===3)c.cells[i]=7;
      tintedTiles.set(key,c);
    }
  }
  return {chunk(cx,cz){const key=cx+','+cz;return tintedTiles.get(key)||sim.field.chunk(cx,cz);}};
}

const voxelSides=[
  [[-1,0,0],[[0,0,0],[0,0,1],[0,1,1],[0,1,0]],.80],
  [[1,0,0],[[1,0,1],[1,0,0],[1,1,0],[1,1,1]],.91],
  [[0,-1,0],[[0,0,0],[1,0,0],[1,0,1],[0,0,1]],.59],
  [[0,1,0],[[0,1,1],[1,1,1],[1,1,0],[0,1,0]],1.07],
  [[0,0,-1],[[1,0,0],[0,0,0],[0,1,0],[1,1,0]],.75],
  [[0,0,1],[[0,0,1],[1,0,1],[1,1,1],[0,1,1]],.98]
];
const quadOrder=[0,1,2,0,2,3],quadUV=[[0,0],[1,0],[1,1],[0,1]];
function appendQuad(out,points,rgb,shade){
  const r=Math.min(1,rgb[0]*shade/255),g=Math.min(1,rgb[1]*shade/255),b=Math.min(1,rgb[2]*shade/255);
  for(const i of quadOrder)out.push(...points[i],r,g,b,...quadUV[i]);
}
function surfaceMesh(vol,c){
  const verts=[];
  for(let k=0;k<512;k++){
    const value=c.cells[k];if(!value)continue;
    const x=c.cx*8+(k&7),z=c.cz*8+((k>>3)&7),y=c.cy*8+(k>>6);
    const fleck=.98+.045*grain(x+y,z,value);
    for(const [normal,vertices,shade] of voxelSides){
      if(vol.get(x+normal[0],y+normal[1],z+normal[2]))continue;
      const points=vertices.map(p=>[x+p[0],y+p[1],z+p[2]]);
      appendQuad(verts,points,materialRGB[value],shade*fleck);
    }
  }
  return new Float32Array(verts);
}
function beeMesh(p){
  const verts=[];
  function cuboid(x,y,z,w,h,l,colour){
    for(const [,corners,shade] of voxelSides){
      const points=corners.map(([i,j,k])=>{
        const a=x+(i-.5)*w,b=y+(j-.5)*h,c=z+(k-.5)*l;
        return [p.x+a*axisX[p.r]+b*axisX[p.u]+c*axisX[p.f],
          p.y+a*axisY[p.r]+b*axisY[p.u]+c*axisY[p.f],p.z+a*axisZ[p.r]+b*axisZ[p.u]+c*axisZ[p.f]];
      });
      appendQuad(verts,points,colour,shade);
    }
  }
  const honey=[253,193,53],brown=[80,58,42],wing=[209,239,240],black=[46,47,47];
  cuboid(0,0,0,.58,.52,.78,honey);
  for(const z of [-.24,.04])cuboid(0,.002,z,.59,.529,.125,brown);
  for(const sign of [-1,1]){
    cuboid(sign*.205,.085,.396,.112,.142,.04,black);
    cuboid(sign*.19,.106,.422,.039,.058,.017,[142,211,214]);
    cuboid(sign*.15,.292,.246,.05,.13,.046,brown);
    cuboid(sign*.37,.30+p.phase*.045,-.050,.30,.043,.38,wing);
    for(const z of [-.23,.02,.22])cuboid(sign*.19,-.295,z,.056,.12,.06,brown);
  }
  return new Float32Array(verts);
}
const layer3=document.createElement('canvas');
const gl3=layer3.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:true,preserveDrawingBuffer:true});
let pipeline=null,surfaceCache=new Map(),cachedVolume=null,beeBuffer=null,distantBuffer=null;
function initPipeline(){
  if(!gl3)return null;
  const g=gl3;
  function compile(type,code){
    const shader=g.createShader(type);g.shaderSource(shader,code);g.compileShader(shader);
    if(!g.getShaderParameter(shader,g.COMPILE_STATUS))return null;
    return shader;
  }
  const vs=compile(g.VERTEX_SHADER,`
    attribute vec3 pos, colour;
    attribute vec2 uv;
    uniform vec3 eye, right, up, forward;
    uniform vec2 focal;
    uniform float pixelFocal;
    uniform float nearPlane;
    uniform mediump float shadowPass;
    uniform float floorY;
    varying vec3 col;
    varying vec2 tile;
    void main(){
      vec3 p=pos;
      if(shadowPass>0.5){
        float h=p.y-floorY;
        p.x+=h*.46; p.z-=h*.24; p.y=floorY;
      }
      vec3 v=p-eye;
      float d=dot(v,forward);
      gl_Position=vec4(dot(v,right)*focal.x,dot(v,up)*focal.y,d-2.0*nearPlane,d);
      gl_PointSize=clamp(uv.x*pixelFocal/max(.06,d),1.0,16.0);
      col=colour; tile=uv;
    }`);
  const fs=compile(g.FRAGMENT_SHADER,`
    precision mediump float;
    varying vec3 col;
    varying vec2 tile;
    uniform mediump float shadowPass;
    void main(){
      if(shadowPass>0.5){
        gl_FragColor=vec4(.026,.047,.021,.28);
      }else{
        vec2 t=floor(tile*12.0);
        float h=fract(sin(dot(t,vec2(12.98,9.41)))*157.73);
        gl_FragColor=vec4(col*(1.0+.044*(h-.5)),1.0);
      }
    }`);
  if(!vs||!fs)return null;
  const program=g.createProgram();g.attachShader(program,vs);g.attachShader(program,fs);g.linkProgram(program);
  if(!g.getProgramParameter(program,g.LINK_STATUS))return null;
  g.deleteShader(vs);g.deleteShader(fs);g.useProgram(program);
  const out={program};
  for(const key of ['eye','right','up','forward','focal','pixelFocal','nearPlane','shadowPass','floorY'])out[key]=g.getUniformLocation(program,key);
  for(const key of ['pos','colour','uv']){out[key]=g.getAttribLocation(program,key);g.enableVertexAttribArray(out[key]);}
  g.enable(g.DEPTH_TEST);g.depthFunc(g.LEQUAL);g.clearColor(0,0,0,0);beeBuffer=g.createBuffer();distantBuffer=g.createBuffer();return out;
}
pipeline=initPipeline();
layer3.addEventListener('webglcontextlost',e=>{e.preventDefault();pipeline=null;cachedVolume=null;invalidate();});
layer3.addEventListener('webglcontextrestored',()=>{pipeline=initPipeline();surfaceCache=new Map();invalidate();});
function tileSummary(c){
  const owner=c.shape||c;if(owner.summary)return owner.summary;
  const e=[7,0,7,0,7,0];let red=0,green=0,blue=0;
  for(let i=0;i<512;i++)if(c.cells[i]){
    const x=i&7,y=i>>6,z=(i>>3)&7;e[0]=Math.min(e[0],x);e[1]=Math.max(e[1],x);e[2]=Math.min(e[2],y);e[3]=Math.max(e[3],y);e[4]=Math.min(e[4],z);e[5]=Math.max(e[5],z);
    const rgb=materialRGB[c.cells[i]];red+=rgb[0];green+=rgb[1];blue+=rgb[2];
  }
  return owner.summary={e,tint:[red/c.used,green/c.used,blue/c.used]};
}
function groupSummary(group){
  if(group.summary)return group.summary;
  const e=[Infinity,-Infinity,Infinity,-Infinity,Infinity,-Infinity];
  let r=0,g=0,b=0,count=0;
  for(const c of group.tiles.values()){
    const {e:a,tint}=tileSummary(c),x=c.cx*8,y=c.cy*8,z=c.cz*8;
    e[0]=Math.min(e[0],x+a[0]);e[1]=Math.max(e[1],x+a[1]);
    e[2]=Math.min(e[2],y+a[2]);e[3]=Math.max(e[3],y+a[3]);e[4]=Math.min(e[4],z+a[4]);e[5]=Math.max(e[5],z+a[5]);
    r+=tint[0]*c.used;g+=tint[1]*c.used;b+=tint[2]*c.used;count+=c.used;
  }
  return group.summary={e,tint:[r/count,g/count,b/count]};
}
function volumeBounds(p){
  const b={left:Math.floor(p.x),right:Math.floor(p.x),low:Math.floor(p.y),high:Math.floor(p.y),top:Math.floor(p.z),bottom:Math.floor(p.z)};
  for(const bee of sim.birds){b.left=Math.min(b.left,bee.x);b.right=Math.max(b.right,bee.x);b.low=Math.min(b.low,bee.y);b.high=Math.max(b.high,bee.y);b.top=Math.min(b.top,bee.z);b.bottom=Math.max(b.bottom,bee.z);}
  for(const group of sim.volume.groups.values()){
    const e=groupSummary(group).e;
    b.left=Math.min(b.left,e[0]);b.right=Math.max(b.right,e[1]);b.low=Math.min(b.low,e[2]);
    b.high=Math.max(b.high,e[3]);b.top=Math.min(b.top,e[4]);b.bottom=Math.max(b.bottom,e[5]);
  }
  return b;
}
function volumeCamera(p,delta,b){
  const all=view==='overhead';
  const sy=Math.sin(camera.yaw),cy=Math.cos(camera.yaw),sp=Math.sin(camera.pitch),cp=Math.cos(camera.pitch);
  const tx=(all?(b.left+b.right+1)/2:p.x)+camera.panX,ty=(all?(b.low+b.high+1)/2:p.y)+(camera.panY||0),tz=(all?(b.top+b.bottom+1)/2:p.z)+camera.panZ;
  let distance=all?6:5.3;
  if(all){
    for(const x of [b.left,b.right+1])for(const y of [b.low,b.high+1])for(const z of [b.top,b.bottom+1]){
      const vx=x-(tx-camera.panX),vy=y-(ty-(camera.panY||0)),vz=z-(tz-camera.panZ),along=vx*sy+vz*cy;
      const near=along*cp+vy*sp;
      distance=Math.max(distance,near+Math.abs(vx*cy-vz*sy)/(halfFov*width/height*.84),near+Math.abs(vy*cp-along*sp)/(halfFov*.76));
    }
  }
  const k=camera.snap?1:1-Math.exp(-Math.max(.015,delta)*12);
  camera.tx+=(tx-camera.tx)*k;camera.tz+=(tz-camera.tz)*k;
  camera.ty=Number.isFinite(camera.ty)?camera.ty+(ty-camera.ty)*k:ty;
  camera.distance+=(distance*camera.zoom-camera.distance)*k;camera.snap=false;
  return {x:camera.tx+sy*cp*camera.distance,y:camera.ty+sp*camera.distance,z:camera.tz+cy*cp*camera.distance,sy,cy,sp,cp,f:height/(2*halfFov)};
}
// A sphere enclosing the tile (or its floor shadow) gives a conservative frustum test.
function tileDepth(cam,x,y,z,radius){
  const vx=x-cam.x,vy=y-cam.y,vz=z-cam.z,along=vx*cam.sy+vz*cam.cy;
  const depth=-along*cam.cp-vy*cam.sp,far=depth+radius;
  if(far<.06||Math.abs(vx*cam.cy-vz*cam.sy)>far*halfFov*width/height+radius||
     Math.abs(vy*cam.cp-along*cam.sp)>far*halfFov+radius)return 0;
  return Math.max(.06,depth);
}
function gpuMesh(buffer,count,mode=gl3.TRIANGLES){
  const g=gl3;g.bindBuffer(g.ARRAY_BUFFER,buffer);
  g.vertexAttribPointer(pipeline.pos,3,g.FLOAT,false,32,0);g.vertexAttribPointer(pipeline.colour,3,g.FLOAT,false,32,12);
  g.vertexAttribPointer(pipeline.uv,2,g.FLOAT,false,32,24);g.drawArrays(mode,0,count);
}
function drawVolume(poses,delta){
  if(sim.road){drawRoadVolume(poses,delta);return;}
  const bounds=volumeBounds(poses[0]),cam=volumeCamera(poses[0],delta,bounds),vol=sim.volume;
  const ground=Math.min(-4,bounds.low-4);
  drawTerrain({...cam,y:cam.y-ground});
  paintVolumeMeshes(poses,vol,cam,ground,bounds);
}
function paintVolumeMeshes(poses,vol,cam,ground,bounds){
  if(cachedVolume!==vol){
    if(pipeline)for(const cached of surfaceCache.values())if(cached.buffer)gl3.deleteBuffer(cached.buffer);
    surfaceCache.clear();cachedVolume=vol;
  }
  const cpuFaces=[],gpuEntries=[],distant=[],large=vol.tiles.size>256;
  const gpu=!!pipeline && !gl3.isContextLost();
  if(gpu){
    const g=gl3,w=Math.round(width*dpr),h=Math.round(height*dpr);
    if(layer3.width!==w||layer3.height!==h){layer3.width=w;layer3.height=h;}
    g.viewport(0,0,w,h);g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);g.useProgram(pipeline.program);
    g.uniform3f(pipeline.eye,cam.x,cam.y,cam.z);g.uniform3f(pipeline.right,cam.cy,0,-cam.sy);
    g.uniform3f(pipeline.up,-cam.sy*cam.sp,cam.cp,-cam.cy*cam.sp);
    g.uniform3f(pipeline.forward,-cam.sy*cam.cp,-cam.sp,-cam.cy*cam.cp);g.uniform2f(pipeline.focal,height/width/halfFov,1/halfFov);
    g.uniform1f(pipeline.pixelFocal,cam.f*dpr);
    // Keep a useful depth range even when the entire trail is millions of blocks away.
    const nearX=cam.sy>=0?bounds.right+1:bounds.left,nearZ=cam.cy>=0?bounds.bottom+1:bounds.top;
    const closest=-(nearX-cam.x)*cam.sy*cam.cp-(bounds.high+1-cam.y)*cam.sp-(nearZ-cam.z)*cam.cy*cam.cp;
    g.uniform1f(pipeline.nearPlane,Math.max(.06,closest/65536));
  }
  function collectCpu(data){
    for(let i=0;i<data.length;i+=48){
      const points=[0,8,16,40].map(j=>project(cam,data[i+j],data[i+j+1],data[i+j+2]));
      if(points.some(p=>p.depth<.06))continue;
      if((points[1].x-points[0].x)*(points[2].y-points[0].y)-(points[1].y-points[0].y)*(points[2].x-points[0].x)>0)continue;
      if(points.every(p=>p.x<0)||points.every(p=>p.x>width)||points.every(p=>p.y<0)||points.every(p=>p.y>height))continue;
      const fill='rgb('+[3,4,5].map(j=>Math.round(data[i+j]*255)).join(',')+')';
      cpuFaces.push({points,depth:points.reduce((s,p)=>s+p.depth,0)/4,fill});
    }
  }
  function distantRegion(summary,ox,oy,oz){
    const e=summary.e,x=ox+(e[0]+e[1]+1)/2,y=oy+(e[2]+e[3]+1)/2,z=oz+(e[4]+e[5]+1)/2;
    const size=Math.max(e[1]-e[0],e[3]-e[2],e[5]-e[4])+1,radius=size*.87;
    const depth=tileDepth(cam,x,y,z,radius),h=y-ground;
    const shadow=gpu?tileDepth(cam,x+h*.46,ground,z-h*.24,radius*1.3):0;
    if(!depth&&!shadow)return true;
    const nearest=Math.min(depth||Infinity,shadow||Infinity)-radius;
    if(nearest<=0||size*cam.f*dpr/nearest>=4)return false;
    const [r,g,b]=summary.tint;
    if(gpu)distant.push(x,y,z,r/255,g/255,b/255,size,0);
    else{
      const p=project(cam,x,y,z),side=Math.max(1/dpr,size*cam.f/depth)/2;
      const points=[{x:p.x-side,y:p.y-side},{x:p.x+side,y:p.y-side},{x:p.x+side,y:p.y+side},{x:p.x-side,y:p.y+side}];
      cpuFaces.push({points,depth,fill:'rgb('+[r,g,b].map(Math.round).join(',')+')'});
    }
    return true;
  }
  for(const group of vol.groups.values()){
    if(vol.tiles.size>4096&&distantRegion(groupSummary(group),0,0,0))continue;
    for(const c of group.tiles.values()){
      if(large&&distantRegion(tileSummary(c),c.cx*8,c.cy*8,c.cz*8))continue;
      let entry=surfaceCache.get(c);
      if(!entry||entry.version!==c.version){
        const mesh=surfaceMesh(vol,c),buffer=gpu?(entry?.buffer||gl3.createBuffer()):null;
        if(gpu){gl3.bindBuffer(gl3.ARRAY_BUFFER,buffer);gl3.bufferData(gl3.ARRAY_BUFFER,mesh,gl3.DYNAMIC_DRAW);}
        entry={version:c.version,buffer,count:mesh.length/8,mesh:gpu?null:mesh};surfaceCache.set(c,entry);
      }
      entry.visible=true;if(gpu)gpuEntries.push(entry);else collectCpu(entry.mesh);
    }
  }
  for(const [key,entry] of surfaceCache){
    if(entry.visible){entry.visible=false;continue;}
    if(gpu&&entry.buffer)gl3.deleteBuffer(entry.buffer);surfaceCache.delete(key);
  }
  const bee=poses.length===1?beeMesh(poses[0]):new Float32Array(poses.flatMap(p=>Array.from(beeMesh(p))));
  if(gpu){
    if(distant.length){
      gl3.bindBuffer(gl3.ARRAY_BUFFER,distantBuffer);gl3.bufferData(gl3.ARRAY_BUFFER,new Float32Array(distant),gl3.DYNAMIC_DRAW);
      gpuEntries.push({buffer:distantBuffer,count:distant.length/8,mode:gl3.POINTS});
    }
    gl3.bindBuffer(gl3.ARRAY_BUFFER,beeBuffer);gl3.bufferData(gl3.ARRAY_BUFFER,bee,gl3.DYNAMIC_DRAW);
    gpuEntries.push({buffer:beeBuffer,count:bee.length/8});
    gl3.uniform1f(pipeline.floorY,ground);gl3.uniform1f(pipeline.shadowPass,1);
    for(const {buffer,count,mode} of gpuEntries)gpuMesh(buffer,count,mode);
    gl3.clear(gl3.DEPTH_BUFFER_BIT);gl3.uniform1f(pipeline.shadowPass,0);
    for(const {buffer,count,mode} of gpuEntries)gpuMesh(buffer,count,mode);
    brush.drawImage(layer3,0,0,width,height);
  }else{
    collectCpu(bee);cpuFaces.sort((a,b)=>b.depth-a.depth);
    for(const face of cpuFaces){const p=face.points;brush.beginPath();brush.moveTo(p[0].x,p[0].y);for(let j=1;j<4;j++)brush.lineTo(p[j].x,p[j].y);brush.closePath();brush.fillStyle=face.fill;brush.fill();}
  }
}

const spanDirection=(board,s)=>s.d||board.proof.d;
function drawRoadPlane(board,ox,oz,scale){
  const xmin=(-ox)/scale-1,xmax=(width-ox)/scale+1,zmin=-oz/scale-1,zmax=(height-oz)/scale+1;
  const grass=sim.setup.spec?materialCSS[0]:'#537d47';
  for(const c of board.core.chunks.values()){
    const x=c.cx*32,z=c.cz*32;if(x>xmax||x+32<xmin||z>zmax||z+32<zmin)continue;
    if(32*scale<1){brush.fillStyle=materialCSS[c.cells.find(v=>v)||1];brush.fillRect(ox+x*scale,oz+z*scale,1,1);}
    else brush.drawImage(mapTile(c),ox+x*scale,oz+z*scale,32*scale,32*scale);
  }
  function cell(x,z,m){
    brush.fillStyle=m?materialCSS[m]:grass;
    brush.fillRect(ox+x*scale,oz+z*scale,Math.max(1/dpr,scale),Math.max(1/dpr,scale));
  }
  for(const s of board.spans){
    const d=spanDirection(board,s),range=spanBox(s.x,0,s.z,d,s.length,xmin,xmax,0,0,zmin,zmax);
    if(!range)continue;
    const [lo,hi]=range;
    if(Math.hypot(d[0],d[2])*scale<=1.1&&hi>lo+2){
      if(!s.ink)continue;
      brush.strokeStyle=materialCSS[s.ink];brush.lineWidth=Math.max(1/dpr,scale);
      brush.beginPath();brush.moveTo(ox+(s.x+lo*d[0]+.5)*scale,oz+(s.z+lo*d[2]+.5)*scale);
      brush.lineTo(ox+(s.x+hi*d[0]+.5)*scale,oz+(s.z+hi*d[2]+.5)*scale);brush.stroke();
    }else for(let j=lo;j<=hi;j++)cell(s.x+j*d[0],s.z+j*d[2],s.ink);
  }
  for(const e of board.tail.values())if(e.x>=xmin&&e.x<=xmax&&e.z>=zmin&&e.z<=zmax)cell(e.x,e.z,e.ink);
  if(highlightPeriod&&['solo','reverse'].includes(sceneName)&&scale>=.5){
    displayField();for(const [key,bits] of markedTiles){
      const [cx,cz]=key.split(',').map(Number);
      for(let i=0;i<bits.length;i++)if(bits[i]){const x=cx*32+(i&31),z=cz*32+(i>>5);if(board.get(x,z)===3)cell(x,z,7);}
    }
  }
}
function localRoadVolume(board,ox,oy,oz){
  const cached=board.patch;if(cached&&cached.tick===sim.tick&&cached.ox===ox&&cached.oy===oy&&cached.oz===oz)return cached.vol;
  const vol=new GrowthVolume(),r=40;
  function insert(x,y,z){const m=board.read(x,y,z);if(m)vol.put(x-ox,y-oy,z-oz,m);}
  for(const c of board.core.tiles.values()){
    const x=8*c.cx,y=8*c.cy,z=8*c.cz;
    if(x>ox+r||x+7<ox-r||y>oy+r||y+7<oy-r||z>oz+r||z+7<oz-r)continue;
    for(let i=0;i<512;i++)if(c.cells[i])insert(x+(i&7),y+(i>>6),z+((i>>3)&7));
  }
  for(const s of board.spans)if(s.ink){
    const d=spanDirection(board,s),range=spanBox(s.x,s.y,s.z,d,s.length,ox-r,ox+r,oy-r,oy+r,oz-r,oz+r);
    if(range)for(let j=range[0];j<=range[1];j++)insert(s.x+j*d[0],s.y+j*d[1],s.z+j*d[2]);
  }
  for(const e of board.tail.values())if(Math.max(Math.abs(e.x-ox),Math.abs(e.y-oy),Math.abs(e.z-oz))<=r)insert(e.x,e.y,e.z);
  board.patch={tick:sim.tick,ox,oy,oz,vol};return vol;
}
// Clip a parametric line in camera space before projecting. The endpoints may be billions of cells apart.
function visibleRoadLine(cam,s,d){
  const x=s.x+.5-cam.x,y=s.y+.5-cam.y,z=s.z+.5-cam.z;
  const along=x*cam.sy+z*cam.cy,delta=d[0]*cam.sy+d[2]*cam.cy;
  const vx=x*cam.cy-z*cam.sy,dx=d[0]*cam.cy-d[2]*cam.sy;
  const vy=y*cam.cp-along*cam.sp,dy=d[1]*cam.cp-delta*cam.sp;
  const depth=-along*cam.cp-y*cam.sp,dz=-delta*cam.cp-d[1]*cam.sp,hx=width/(2*cam.f),hy=height/(2*cam.f);
  let lo=0,hi=s.length-1;
  for(const [v,m] of [[depth-.06,dz],[hx*depth+vx+1,hx*dz+dx],[hx*depth-vx+1,hx*dz-dx],
    [hy*depth+vy+1,hy*dz+dy],[hy*depth-vy+1,hy*dz-dy]]){
    if(!m){if(v<0)return null;continue;}
    if(m>0)lo=Math.max(lo,-v/m);else hi=Math.min(hi,-v/m);
    if(lo>hi)return null;
  }
  const point=j=>({x:width/2+cam.f*(vx+j*dx)/(depth+j*dz),y:height/2-cam.f*(vy+j*dy)/(depth+j*dz),depth:depth+j*dz});
  return [point(lo),point(hi)];
}
function drawRoadVolume(poses,delta){
  const board=sim.road,b=sim.bounds,cam=volumeCamera(poses[0],delta,b),ground=Math.min(-4,b.low-4);
  if(cachedVolume&&cachedVolume!==board.patch?.vol){
    if(pipeline)for(const c of surfaceCache.values())if(c.buffer)gl3.deleteBuffer(c.buffer);
    surfaceCache.clear();cachedVolume=null;
  }
  drawTerrain({...cam,y:cam.y-ground});
  for(const c of board.core.tiles.values()){
    const p=project(cam,8*c.cx+4,8*c.cy+4,8*c.cz+4);
    if(p.depth<.1||p.x<0||p.x>width||p.y<0||p.y>height)continue;
    const size=limit(5*cam.f/p.depth,1/dpr,5);
    brush.fillStyle='rgb('+tileSummary(c).tint.map(Math.round).join(',')+')';brush.fillRect(p.x-size/2,p.y-size/2,size,size);
  }
  const lines=[];
  for(const s of board.spans)if(s.ink){
    const line=visibleRoadLine(cam,s,board.proof.d);if(line)lines.push({a:line[0],b:line[1],ink:s.ink});
  }
  lines.sort((a,b)=>(b.a.depth+b.b.depth)-(a.a.depth+a.b.depth));
  for(const l of lines){
    brush.strokeStyle=materialCSS[l.ink];brush.lineWidth=limit(cam.f/Math.max(1,Math.min(l.a.depth,l.b.depth)),1/dpr,3);
    brush.beginPath();brush.moveTo(l.a.x,l.a.y);brush.lineTo(l.b.x,l.b.y);brush.stroke();
  }
  if(camera.distance>180&&view!=='follow')return;
  // All GPU vertices in the close-up have a nearby origin, preserving sub-block details at trillion-step coordinates.
  const ox=Math.floor(camera.tx/8)*8,oy=Math.floor(camera.ty/8)*8,oz=Math.floor(camera.tz/8)*8;
  const vol=localRoadVolume(board,ox,oy,oz),localCam={...cam,x:cam.x-ox,y:cam.y-oy,z:cam.z-oz};
  const local=poses.map(p=>({...p,x:p.x-ox,y:p.y-oy,z:p.z-oz})).filter(p=>Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))<256);
  paintVolumeMeshes(local,vol,localCam,ground-oy,{left:-48,right:48,low:-48,high:48,top:-48,bottom:48});
}
