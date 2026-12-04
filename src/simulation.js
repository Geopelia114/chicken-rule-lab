'use strict';

class Field {
  constructor(){this.chunks=new Map();this.used=0;this.last=null;this.spare=[];}
  chunk(cx,cz){return this.chunks.get(cx+','+cz);}
  makeChunk(cx,cz){
    const c={cx,cz,cells:this.spare.pop()||new Uint8Array(CHUNK*CHUNK),used:0};
    this.chunks.set(cx+','+cz,c);return c;
  }
  dropChunk(c){
    this.chunks.delete(c.cx+','+c.cz);
    if(this.spare.length<16)this.spare.push(c.cells);
    this.last=null;
  }
  get(x,z){
    const cx=Math.floor(x/CHUNK),cz=Math.floor(z/CHUNK);
    let c=this.last;
    if(!c || c.cx!==cx || c.cz!==cz)c=this.last=this.chunk(cx,cz);
    return c?c.cells[(z&MASK)*CHUNK+(x&MASK)]:0;
  }
  put(x,z,value){
    const cx=Math.floor(x/CHUNK),cz=Math.floor(z/CHUNK);
    let c=this.last;
    if(!c || c.cx!==cx || c.cz!==cz)c=this.chunk(cx,cz);
    if(!c){
      if(!value)return;
      c=this.makeChunk(cx,cz);
    }
    this.last=c;
    const i=(z&MASK)*CHUNK+(x&MASK),old=c.cells[i];
    if(value===old)return;
    if(c.shape)this.thaw(c);
    const change=Number(!!value)-Number(!!old);
    c.cells[i]=value;c.used+=change;this.used+=change;c.mapDirty=c.coarseDirty=c.overviewDirty=true;
    if(!c.used)this.dropChunk(c);
  }
}
// Cubes are sparse 8³ tiles. A border edit also changes which faces of the neighbouring tile are visible.
class Volume {
  constructor(){this.tiles=new Map();this.used=0;this.last=null;}
  tile(x,y,z){return this.tiles.get(x+','+y+','+z);}
  get(x,y,z){
    const cx=Math.floor(x/8),cy=Math.floor(y/8),cz=Math.floor(z/8);
    let c=this.last;
    if(!c||c.cx!==cx||c.cy!==cy||c.cz!==cz)c=this.last=this.tile(cx,cy,cz);
    return c?c.cells[(y&7)*64+(z&7)*8+(x&7)]:0;
  }
  put(x,y,z,value){
    const cx=Math.floor(x/8),cy=Math.floor(y/8),cz=Math.floor(z/8);
    let c=this.last;
    if(!c||c.cx!==cx||c.cy!==cy||c.cz!==cz)c=this.tile(cx,cy,cz);
    if(!c){
      if(!value)return;
      c={cx,cy,cz,cells:new Uint8Array(512),used:0,version:0};
      this.tiles.set(cx+','+cy+','+cz,c);
    }
    this.last=c;
    const i=(y&7)*64+(z&7)*8+(x&7),old=c.cells[i];
    if(old===value)return;
    c.cells[i]=value;
    const change=Number(!!value)-Number(!!old);
    this.used+=change;c.used+=change;c.version++;
    if(change){
      const dirty=(a,b,d)=>{const n=this.tile(a,b,d);if(n)n.version++;};
      if(!(x&7))dirty(cx-1,cy,cz);else if((x&7)===7)dirty(cx+1,cy,cz);
      if(!(y&7))dirty(cx,cy-1,cz);else if((y&7)===7)dirty(cx,cy+1,cz);
      if(!(z&7))dirty(cx,cy,cz-1);else if((z&7)===7)dirty(cx,cy,cz+1);
    }
    if(!c.used){this.tiles.delete(cx+','+cy+','+cz);this.last=null;}
  }
}
const axisX=[0,1,0,0,-1,0,0],axisY=[0,0,1,0,0,-1,0],axisZ=[0,0,0,1,0,0,-1];
const opposite=a=>a>3?a-3:a+3;
const inverseTurn={R:'L',L:'R',U:'D',D:'U',S:'S',B:'B'};
function rightAxis(f,u){
  const x=axisY[f]*axisZ[u]-axisZ[f]*axisY[u],y=axisZ[f]*axisX[u]-axisX[f]*axisZ[u],z=axisX[f]*axisY[u]-axisY[f]*axisX[u];
  return x>0?1:y>0?2:z>0?3:x<0?4:y<0?5:6;
}
function turn3(b,t){
  const f=b.f;
  if(t==='B'){b.f=opposite(f);b.r=opposite(b.r);}
  if(t==='R'){b.f=b.r;b.r=opposite(f);}
  if(t==='L'){b.f=opposite(b.r);b.r=f;}
  if(t==='U'){b.f=b.u;b.u=opposite(f);}
  if(t==='D'){b.f=opposite(b.u);b.u=f;}
}
const quarter=t=>t==='R'?1:t==='L'?-1:t==='B'?2:0;
const spiralWrites=[1,1,1,0];
function configureRules(s){
  if(s.transitions)return s.transitions;
  const colours=s.colours||palette.slice(0,s.rule.length),rules=[];
  if(s.kind==='cycle'||s.kind==='volume'){
    for(let i=0;i<colours.length;i++)rules[colours[i]]={turn:s.rule[i],ink:colours[(i+1)%colours.length]};
  }
  return rules;
}
function applyRule(sim,b,old){
  const s=sim.setup;
  if(s.transitions){
    const a=sim.rules[b.state][old];
    if(a.ink<0)return {...a,ink:a.ink===-1?b.colour:old};
    return a;
  }
  if(s.kind==='machine'){
    const index=b.state*2+Number(!!old),turn=s.rule[index];
    return {turn,ink:(s.writes||spiralWrites)[index]?s.inks[b.state]:0,state:index===3?0:1};
  }
  if(s.kind==='binary')return {turn:old?'L':'R',ink:old?0:b.colour};
  return sim.rules[old];
}
class Simulation {
  constructor(setup){this.reset(setup);}
  createField(){return new Field();}
  createVolume(){return new Volume();}
  reset(setup=this.setup){
    this.setup=setup;this.field=this.createField();this.volume=setup.kind==='volume'?this.createVolume():null;
    this.chart=setup.kind==='seeds'||setup.kind==='atlas';this.rules=configureRules(setup);
    this.tick=0;this.history=[];this.historySlots=Infinity;this.historyStart=0;this.recordMoves=true;this.period=0;
    this.birds=setup.birds.map(([x,z,dir,colour,y=0,state=0,f=6,u=2])=>({x,z,y,dir,colour,state,fromX:x,fromZ:z,fromY:y,fromDir:dir,turn:0,f,r:rightAxis(f,u),u}));
    this.bounds={left:0,right:0,top:0,bottom:0,low:0,high:0};
    for(const b of this.birds)this.include(b.x,b.z,b.y);
    const seed=(x,z)=>{this.field.put(x,z,3);this.include(x,z,0);};
    if(setup.seedPoints)for(const [x,z] of setup.seedPoints)seed(x,z);
    if(setup.mask!==undefined)for(let i=0;i<16;i++)if(setup.mask&(1<<i))seed(i%4-2,(i>>2)-2);
    if(setup.cells)for(const [x,y,z,m] of setup.cells){if(this.volume)this.volume.put(x,y,z,m);else this.field.put(x,z,m);this.include(x,z,y);}
    if(setup.plot)this.route=plotRoute(setup);
  }
  include(x,z,y){
    const b=this.bounds;
    if(x<b.left)b.left=x;if(x>b.right)b.right=x;if(z<b.top)b.top=z;if(z>b.bottom)b.bottom=z;
    if(y<b.low)b.low=y;if(y>b.high)b.high=y;
  }
  historyBlock(tick,write){
    let block=Math.floor(tick/8192);
    if(block>=this.historySlots){
      if(write&&!this.period&&(tick&8191)===0)this.historyStart=Math.max(this.historyStart,(block-this.historySlots+1)*8192);
      block%=this.historySlots;
    }
    if(write&&!this.history[block])this.history[block]=new Uint8Array(8192*this.birds.length);
    return this.history[block];
  }
  step(){
    if(this.chart){this.tick=Math.min(this.setup.range,this.tick+1);return;}
    if(this.setup.plot){this.plotStep(1);return;}
    const birds=this.birds,phase=this.period?this.tick%this.period:this.tick,offset=(phase&8191)*birds.length;
    const log=this.recordMoves?this.historyBlock(phase,true):null;
    for(let i=0;i<birds.length;i++){
      const b=birds[i];b.fromX=b.x;b.fromY=b.y;b.fromZ=b.z;b.fromDir=b.dir;
      const old=this.volume?this.volume.get(b.x,b.y,b.z):this.field.get(b.x,b.z);
      if(log)log[offset+i]=old|(b.state<<4);
      const action=applyRule(this,b,old);
      const stride=action.stride??1;
      if(action.state!==undefined)b.state=action.state;
      if(this.volume){
        this.volume.put(b.x,b.y,b.z,action.ink);turn3(b,action.turn);
        b.x+=axisX[b.f]*stride;b.y+=axisY[b.f]*stride;b.z+=axisZ[b.f]*stride;
      }else{
        this.field.put(b.x,b.z,action.ink);
        b.turn=quarter(action.turn);b.dir=(b.dir+b.turn+4)&3;b.x+=dx[b.dir]*stride;b.z+=dz[b.dir]*stride;
      }
      this.include(b.x,b.z,b.y);
    }
    this.tick++;
  }
  back(){
    if(!this.tick)return;
    if(this.setup.plot){this.plotStep(-1);return;}
    this.tick--;
    if(this.chart)return;
    const phase=this.period?this.tick%this.period:this.tick,log=this.historyBlock(phase,false),offset=(phase&8191)*this.birds.length;
    // Undo in reverse order so even two writes to the same cell restore the exact previous board.
    for(let i=this.birds.length-1;i>=0;i--){
      const b=this.birds[i],prev=log[offset+i],old=prev&15;
      b.fromX=b.x;b.fromY=b.y;b.fromZ=b.z;b.fromDir=b.dir;b.state=prev>>4;
      const action=applyRule(this,b,old);
      const stride=action.stride??1;
      if(this.volume){
        b.x-=axisX[b.f]*stride;b.y-=axisY[b.f]*stride;b.z-=axisZ[b.f]*stride;
        this.volume.put(b.x,b.y,b.z,old);turn3(b,inverseTurn[action.turn]);
      }else{
        b.x-=dx[b.dir]*stride;b.z-=dz[b.dir]*stride;this.field.put(b.x,b.z,old);
        b.turn=-quarter(action.turn);b.dir=(b.dir+b.turn+4)&3;
      }
    }
    if(this.historySlots===Infinity&&(this.tick&8191)===0)this.history.length=Math.floor(this.tick/8192);
  }
  run(count){
    if(this.setup.plot)count=limit(count,-this.tick,this.route.length-1-this.tick);
    if(this.chart){this.tick=limit(this.tick+count,0,this.setup.range);return;}
    if(count>=0){for(let i=0;i<count;i++)this.step();}
    else{const steps=Math.min(-count,this.tick);for(let i=0;i<steps;i++)this.back();}
  }
  plotStep(sign){
    const next=this.tick+sign;if(next<0||next>=this.route.length)return;
    const b=this.birds[0],p=this.route[next],action=sign>0?p:this.route[this.tick];
    b.fromX=b.x;b.fromZ=b.z;b.fromDir=b.dir;b.x=p.x;b.z=p.z;b.dir=p.dir;b.turn=((p.dir-b.fromDir+5)%4)-1;
    for(const e of action.edits)this.field.put(e.x,e.z,sign>0?e.after:e.before);
    this.include(p.x,p.z,0);this.tick=next;
  }
  poses(alpha){
    const s=alpha*alpha*(3-2*alpha),phase=Math.sin(Math.PI*alpha);
    return this.birds.map(b=>({x:b.fromX+(b.x-b.fromX)*s+.5,z:b.fromZ+(b.z-b.fromZ)*s+.5,
      y:b.fromY+(b.y-b.fromY)*s+.5,angle:Math.PI-(b.fromDir+b.turn*s)*Math.PI/2,
      colour:b.colour,phase,stride:phase*(this.tick%2?1:-1),f:b.f,u:b.u,r:b.r}));
  }
}

// Cold tiles share storage only after a full word-by-word equality check.
function freezeCells(store,c){
  const words=new Uint32Array(c.cells.buffer);let hash=2166136261;
  for(let i=0;i<words.length;i++)hash=Math.imul(hash^words[i],16777619);
  let shape=store.shapes.get(hash);
  if(shape)for(let i=0;i<words.length;i++)if(words[i]!==shape.words[i]){shape=null;break;}
  if(shape){
    if(store.spare.length<32)store.spare.push(c.cells);
    c.cells=shape.cells;
  }else{
    shape={cells:c.cells,words,summary:c.summary,overview:c.overviewDirty?null:c.overview};
    if(store.shapes.size>=1024)store.shapes.delete(store.shapes.keys().next().value);
    store.shapes.set(hash,shape);
  }
  c.shape=shape;c.summary=null;c.overview=null;
}
class GrowthField extends Field{
  constructor(){super();this.hot=new Set();this.shapes=new Map();}
  watch(c){
    this.hot.add(c);
    if(this.hot.size<=96)return;
    const oldest=this.hot.values().next().value;this.hot.delete(oldest);freezeCells(this,oldest);
    oldest.coarse=null;oldest.coarseDirty=true;
  }
  makeChunk(cx,cz){const c=super.makeChunk(cx,cz);c.cells.fill(0);this.watch(c);return c;}
  thaw(c){const cells=this.spare.pop()||new Uint8Array(1024);cells.set(c.cells);c.cells=cells;c.shape=null;this.watch(c);}
  dropChunk(c){this.hot.delete(c);super.dropChunk(c);}
}
// 32 x 32 x 32 tiles per region. Local integer keys keep long, thin worlds sparse.
class GrowthVolume extends Volume{
  constructor(){
    super();this.tiles=new Set();this.groups=new Map();this.lastGroup=null;
    this.hot=new Set();this.shapes=new Map();this.spare=[];
  }
  groupAt(x,y,z,create){
    const gx=Math.floor(x/32),gy=Math.floor(y/32),gz=Math.floor(z/32);
    let g=this.lastGroup;
    if(g&&g.x===gx&&g.y===gy&&g.z===gz)return g;
    const key=gx+','+gy+','+gz;g=this.groups.get(key);
    if(!g&&create){g={x:gx,y:gy,z:gz,key,tiles:new Map(),summary:null};this.groups.set(key,g);}
    this.lastGroup=g;return g;
  }
  tile(x,y,z){return this.groupAt(x,y,z,false)?.tiles.get((x&31)|((z&31)<<5)|((y&31)<<10));}
  editTile(x,y,z){
    const g=this.groupAt(x,y,z,true),slot=(x&31)|((z&31)<<5)|((y&31)<<10);
    let c=g.tiles.get(slot);
    if(!c){
      const cells=this.spare.pop()||new Uint8Array(512);cells.fill(0);
      c={cx:x,cy:y,cz:z,group:g,slot,cells,used:0,version:0,shape:null,summary:null};
      g.tiles.set(slot,c);this.tiles.add(c);
    }else if(c.shape){
      const cells=this.spare.pop()||new Uint8Array(512);cells.set(c.cells);c.cells=cells;c.shape=null;
    }
    if(!this.hot.has(c)){
      this.hot.add(c);
      if(this.hot.size>32){const oldest=this.hot.values().next().value;this.hot.delete(oldest);freezeCells(this,oldest);}
    }
    this.last=c;return c;
  }
  finishTile(c,used,edges){
    this.used+=used-c.used;c.used=used;c.version++;c.summary=null;c.group.summary=null;
    for(let i=0;edges;i++,edges>>>=1)if(edges&1){
      const n=this.tile(c.cx+faceX[i],c.cy+faceY[i],c.cz+faceZ[i]);if(n)n.version++;
    }
    if(used)return;
    const g=c.group;g.tiles.delete(c.slot);this.tiles.delete(c);this.hot.delete(c);
    if(!g.tiles.size){this.groups.delete(g.key);this.lastGroup=null;}
    if(this.spare.length<32)this.spare.push(c.cells);
    this.last=null;
  }
  put(x,y,z,value){
    const cx=Math.floor(x/8),cy=Math.floor(y/8),cz=Math.floor(z/8),i=(y&7)*64+(z&7)*8+(x&7);
    const old=this.get(x,y,z);if(old===value)return;
    const c=this.editTile(cx,cy,cz),diff=Number(!!value)-Number(!!old);
    c.cells[i]=value;this.finishTile(c,c.used+diff,diff?voxelEdges[i]:0);
  }
}
const faceX=[-1,1,0,0,0,0],faceY=[0,0,-1,1,0,0],faceZ=[0,0,0,0,-1,1];
const voxelEdges=Uint8Array.from({length:512},(_,i)=>
  ((i&7)===0?1:(i&7)===7?2:0)|((i>>6)===0?4:(i>>6)===7?8:0)|((i&56)===0?16:(i&56)===56?32:0));

const flightTurns={};
for(const turn of ['L','R','U','D','S','B']){
  const turns=new Uint8Array(64);flightTurns[turn]=turns;
  for(let f=1;f<=6;f++)for(let u=1;u<=6;u++)if(u!==f&&u!==opposite(f)){
    const b={f,u,r:rightAxis(f,u)};turn3(b,turn);turns[(f<<3)|u]=(b.f<<3)|b.u;
  }
}
function walkTables(world){
  if(world.chart||world.setup.plot)return null;
  const s=world.setup,states=s.transitions?.length??(s.kind==='machine'?2:1);
  return world.birds.map(b=>{
    const table=[];
    for(let state=0;state<states;state++)for(let old=0;old<16;old++){
      if(s.transitions?!world.rules[state][old]:['cycle','volume'].includes(s.kind)&&!world.rules[old])continue;
      const rule=applyRule(world,{state,colour:b.colour},old);
      table[(state<<4)|old]={ink:rule.ink,state:rule.state??state,turn:quarter(rule.turn),
        flight:flightTurns[rule.turn],stride:rule.stride??1};
    }
    return table;
  });
}

// Co-located actors read each other's writes in their original order.
function walkPlane(world,count,log,offset){
  const field=world.field,birds=world.birds,tables=world.walkRules,tiles=world.walkTiles;
  const end=world.tick+count;
  while(world.tick<end){
    for(let j=0;j<birds.length;j++){
      const b=birds[j],x=b.x,z=b.z,cx=Math.floor(x/32),cz=Math.floor(z/32),i=((z&31)<<5)|(x&31);
      let c=tiles[j];
      if(!c||!c.used||c.cx!==cx||c.cz!==cz)c=field.chunk(cx,cz);
      const old=c?c.cells[i]:0,code=(b.state<<4)|old,action=tables[j][code],ink=action.ink;
      if(log)log[offset++]=code;
      if(old!==ink){
        if(!c)c=field.makeChunk(cx,cz);
        else if(c.shape)field.thaw(c);
        const delta=Number(!!ink)-Number(!!old);
        c.cells[i]=ink;c.used+=delta;field.used+=delta;c.mapDirty=c.coarseDirty=c.overviewDirty=true;
        if(!c.used)field.dropChunk(c);
      }
      tiles[j]=c;b.fromX=x;b.fromZ=z;b.fromDir=b.dir;b.fromY=b.y;
      b.turn=action.turn;b.dir=(b.dir+b.turn+4)&3;b.state=action.state;
      b.x=x+dx[b.dir]*action.stride;b.z=z+dz[b.dir]*action.stride;world.include(b.x,b.z,b.y);
    }
    world.tick++;
    if(world.checkForPeriod&&!field.used&&world.tryPeriod())break;
  }
}

// All reads and writes within an 8³ tile are resolved before its neighbours need fresh faces.
function walkVolume(world,count,log,offset){
  const vol=world.volume,b=world.birds[0],rules=world.walkRules[0],end=world.tick+count;
  let x=b.x,y=b.y,z=b.z,orientation=(b.f<<3)|b.u,state=b.state;
  while(world.tick<end){
    const cx=Math.floor(x/8),cy=Math.floor(y/8),cz=Math.floor(z/8),ox=cx*8,oy=cy*8,oz=cz*8;
    const c=vol.editTile(cx,cy,cz),cells=c.cells,other=vol.used-c.used;
    let used=c.used,edges=0,check=false;
    do{
      const i=((y&7)<<6)|((z&7)<<3)|(x&7),old=cells[i],code=(state<<4)|old,rule=rules[code];
      if(log)log[offset++]=code;
      const change=Number(!!rule.ink)-Number(!!old);used+=change;
      if(change)edges|=voxelEdges[i];cells[i]=rule.ink;
      b.fromX=x;b.fromY=y;b.fromZ=z;b.fromDir=b.dir;
      state=rule.state;orientation=rule.flight[orientation];const f=orientation>>3;
      x+=axisX[f]*rule.stride;y+=axisY[f]*rule.stride;z+=axisZ[f]*rule.stride;
      world.include(x,z,y);world.tick++;
      check=world.checkForPeriod&&!other&&!used;
    }while(!check&&world.tick<end&&x>=ox&&x<ox+8&&y>=oy&&y<oy+8&&z>=oz&&z<oz+8);
    vol.finishTile(c,used,edges);
    b.x=x;b.y=y;b.z=z;b.state=state;b.f=orientation>>3;b.u=orientation&7;b.r=rightAxis(b.f,b.u);
    if(check&&world.tryPeriod())break;
  }
}

function isBinaryCounter(s){
  const b=s.birds[0],colours=s.colours||palette.slice(0,s.rule.length);
  return s.kind==='cycle'&&!s.transitions&&s.rule==='RS'&&colours.length===2&&colours[0]===0&&
    s.birds.length===1&&b[0]===0&&b[1]===0&&b[2]===0&&!s.cells?.length&&!s.mask&&!s.seedPoints?.length;
}
function counterTick(n){
  let count=0;
  for(let v=n;v;v=Math.floor(v/4294967296)){
    let word=v>>>0;while(word){word=(word&(word-1))>>>0;count++;}
  }
  // Increment i costs four steps per carried bit plus four to set its first zero.
  return 8*n-4*count;
}
function seekCounter(world,target){
  let lo=0,hi=Math.floor(target/4)+1;
  while(lo+1<hi){const mid=Math.floor((lo+hi)/2);if(counterTick(mid)<=target)lo=mid;else hi=mid;}
  if(lo&&counterTick(lo)===target)lo--; // Include the last real move for interpolation.
  const ink=(world.setup.colours||palette)[1],f=new Field(),b=world.birds[0];
  let bit=0;for(let v=lo;v;v=Math.floor(v/2),bit++)if(v%2)for(let x=0;x<=1;x++){f.put(x,-bit,ink);f.put(x,bit+1,ink);}
  world.field=f;world.walkTiles=[];world.tick=counterTick(lo);world.checkForPeriod=false;
  Object.assign(b,{x:0,z:0,dir:0,fromX:0,fromZ:0,fromDir:0,turn:0});
  world.bounds={left:0,right:lo?1:0,top:Math.min(0,1-bit),bottom:bit,low:0,high:0};
  world.run(target-world.tick);world.counterMode=true;
}

const farJumpThreshold=100000000;
const traceKey=(x,y,z)=>x+','+y+','+z;
const boardRead=(w,x,y,z)=>w.volume?w.volume.get(x,y,z):w.field.get(x,z);
const poseRecord=b=>({x:b.x,y:b.y,z:b.z,dir:b.dir,state:b.state,colour:b.colour,f:b.f,u:b.u,r:b.r,turn:b.turn||0});

// Sample against a sparse overlay. A failed candidate never changes the world we are checking.
function sampleWalk(world,length){
  const b={...world.birds[0]},poses=[poseRecord(b)],edits=[],writes=new Map(),rules=world.walkRules[0];
  for(let t=0;t<length;t++){
    const {x,y,z}=b,key=traceKey(x,y,z),old=writes.get(key)??boardRead(world,x,y,z);
    const code=(b.state<<4)|old,a=rules[code];
    edits.push({x,y,z,old,ink:a.ink,code});writes.set(key,a.ink);b.state=a.state;
    if(world.volume){
      const o=a.flight[(b.f<<3)|b.u];b.f=o>>3;b.u=o&7;b.r=rightAxis(b.f,b.u);
      b.x+=axisX[b.f]*a.stride;b.y+=axisY[b.f]*a.stride;b.z+=axisZ[b.f]*a.stride;
    }else{b.turn=a.turn;b.dir=(b.dir+b.turn+4)&3;b.x+=dx[b.dir]*a.stride;b.z+=dz[b.dir]*a.stride;}
    poses.push(poseRecord(b));
  }
  return {poses,edits};
}
function driftLine(x,y,z,d,axis){
  const q=Math.floor((axis===0?x:axis===1?y:z)/d[axis]);
  return [traceKey(x-q*d[0],y-q*d[1],z-q*d[2]),q];
}
function proveDrift(world,poses,edits,p,d){
  const axis=Math.abs(d[0])>=Math.abs(d[1])&&Math.abs(d[0])>=Math.abs(d[2])?0:Math.abs(d[1])>=Math.abs(d[2])?1:2;
  const byLine=new Map(),delta=[0];
  for(let i=0;i<p;i++){
    const e=edits[i],[key,q]=driftLine(e.x,e.y,e.z,d,axis);
    let cells=byLine.get(key);if(!cells){cells=new Map();byLine.set(key,cells);}
    if(!cells.has(q))cells.set(q,{q,x:e.x,y:e.y,z:e.z,old:e.old,ink:e.ink});
    else cells.get(q).ink=e.ink;
    delta.push(delta[i]+Number(!!e.ink)-Number(!!e.old));
  }
  const b=world.bounds,edge=d[axis]>0?[b.right,b.high,b.bottom][axis]:[b.left,b.low,b.top][axis];
  const lines=new Map();let checks=0;
  for(const [key,cells] of byLine){
    const line=[...cells.values()].sort((a,b)=>a.q-b.q);lines.set(key,line);
    for(let i=0;i<line.length;i++){
      const e=line[i],next=line[i+1],qEdge=Math.floor((edge-[e.x,e.y,e.z][axis])/d[axis]);
      // On pass m the last earlier writer is the nearest cell ahead on this line.
      // Before that writer can reach this site, every read must match the finite seed board.
      const gap=next?next.q-e.q:Infinity;
      if(next&&e.old!==next.ink)return null;
      if(e.old&&gap-1>qEdge&&gap>1)return null;
      const end=Math.min(gap-1,qEdge);
      if((checks+=Math.max(0,end))>60000)return null;
      for(let m=1;m<=end;m++)if(boardRead(world,e.x+m*d[0],e.y+m*d[1],e.z+m*d[2])!==e.old)return null;
    }
  }
  return {base:world,start:world.tick,p,d,axis,lines,delta,poses:poses.slice(0,p+1),edits:edits.slice(0,p)};
}
function discoverDrift(world){
  const max=1024,{poses,edits}=sampleWalk(world,2*max+64),a=poses[0];
  // Z-values give the length of the equal input prefix at every candidate offset.
  const z=new Uint16Array(edits.length);let left=0,right=0;
  for(let i=1;i<edits.length;i++){
    let k=i<right?Math.min(right-i,z[i-left]):0;
    while(i+k<edits.length&&edits[k].code===edits[i+k].code)k++;
    z[i]=k;if(i+k>right){left=i;right=i+k;}
  }
  for(let p=1;p<=max;p++){
    const b=poses[p],d=[b.x-a.x,b.y-a.y,b.z-a.z];
    if(z[p]<Math.max(p,32)||(!d[0]&&!d[1]&&!d[2])||b.dir!==a.dir||b.state!==a.state||b.f!==a.f||b.u!==a.u)continue;
    const proof=proveDrift(world,poses,edits,p,d);if(proof)return proof;
    // Multiples of a failed candidate can still have a different footprint.
  }
  return null;
}
function lowerInLine(line,q){
  let lo=0,hi=line.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(line[mid].q<q)lo=mid+1;else hi=mid;}
  return lo;
}
function emptyBounds(){return {left:Infinity,right:-Infinity,low:Infinity,high:-Infinity,top:Infinity,bottom:-Infinity};}
function extendBounds(b,x,y,z){
  b.left=Math.min(b.left,x);b.right=Math.max(b.right,x);b.low=Math.min(b.low,y);b.high=Math.max(b.high,y);b.top=Math.min(b.top,z);b.bottom=Math.max(b.bottom,z);
}

// A line stores disjoint intervals of identical material, including erasures of the seed.
// Its length is an integer cell count. A billion copies take the same storage as one.
class DriftBoard{
  constructor(proof){
    this.proof=proof;this.spatial=!!proof.base.volume;this.core=proof.base.volume||proof.base.field;
    this.tileCache=new Map();this.tail=new Map();this.spans=[];this.whole=emptyBounds();
    for(const v of proof.poses)extendBounds(this.whole,v.x,v.y,v.z);
  }
  at(tick,world){
    const a=this.proof,n=tick-a.start,m=Math.floor(n/a.p),r=n%a.p,d=a.d;
    this.cycles=m;this.phase=r;this.tileCache.clear();this.tail.clear();this.spans=[];
    for(const line of a.lines.values()){
      let previous=-Infinity;
      for(const e of line){
        const q0=Math.max(e.q,previous+m),q1=e.q+m-1;previous=e.q;
        if(q1<q0)continue;
        const j=q0-e.q;this.spans.push({x:e.x+j*d[0],y:e.y+j*d[1],z:e.z+j*d[2],length:q1-q0+1,ink:e.ink});
      }
    }
    const bounds={...a.base.bounds};
    if(m){
      const h=this.whole;
      extendBounds(bounds,h.left,h.low,h.top);extendBounds(bounds,h.right,h.high,h.bottom);
      extendBounds(bounds,h.left+(m-1)*d[0],h.low+(m-1)*d[1],h.top+(m-1)*d[2]);
      extendBounds(bounds,h.right+(m-1)*d[0],h.high+(m-1)*d[1],h.bottom+(m-1)*d[2]);
    }
    const vx=m*d[0],vy=m*d[1],vz=m*d[2];
    for(let i=0;i<r;i++){
      const e=a.edits[i],x=e.x+vx,y=e.y+vy,z=e.z+vz;
      this.tail.set(traceKey(x,y,z),{x,y,z,ink:e.ink});extendBounds(bounds,x,y,z);
    }
    const p=a.poses[r],b=world.birds[0],back=r?a.poses[r-1]:m?a.poses[a.p-1]:p,j=!r&&m?m-1:m;
    Object.assign(b,p,{x:p.x+vx,y:p.y+vy,z:p.z+vz,fromX:back.x+j*d[0],fromY:back.y+j*d[1],fromZ:back.z+j*d[2],fromDir:back.dir});
    if(!r&&m)b.turn=a.poses[a.p].turn;
    extendBounds(bounds,b.x,b.y,b.z);world.bounds=bounds;world.tick=tick;
    this.used=this.core.used+m*a.delta[a.p]+a.delta[r];
  }
  read(x,y,z){
    const tail=this.tail.get(traceKey(x,y,z));if(tail)return tail.ink;
    const a=this.proof,[key,q]=driftLine(x,y,z,a.d,a.axis),line=a.lines.get(key);
    if(line&&this.cycles){
      const e=line[lowerInLine(line,q-this.cycles+1)];if(e&&e.q<=q)return e.ink;
    }
    return this.spatial?this.core.get(x,y,z):this.core.get(x,z);
  }
  get(x,y,z){return this.spatial?this.read(x,y,z):this.read(x,0,y);}
  chunk(cx,cz){
    const key=cx+','+cz;if(this.tileCache.has(key))return this.tileCache.get(key);
    const x=cx*32,z=cz*32,a=this.proof,h=this.whole;
    const hit=spanBox(h.left,0,h.top,a.d,this.cycles+1,x-(h.right-h.left),x+31,0,0,z-(h.bottom-h.top),z+31);
    if(!hit)return this.core.chunk(cx,cz);
    const cells=new Uint8Array(1024);let used=0;
    for(let i=0;i<1024;i++){const v=this.read(x+(i&31),0,z+(i>>5));cells[i]=v;if(v)used++;}
    const c=used?{cx,cz,cells,used,mapDirty:true,coarseDirty:true,overviewDirty:true}:null;
    if(this.tileCache.size>=512)this.tileCache.delete(this.tileCache.keys().next().value);
    this.tileCache.set(key,c);return c;
  }
}
// Clip integer repetitions to an axis-aligned box without expanding their coordinates.
function spanBox(x,y,z,d,length,x0,x1,y0,y1,z0,z1){
  let lo=0,hi=length-1;
  for(const [v,step,a,b] of [[x,d[0],x0,x1],[y,d[1],y0,y1],[z,d[2],z0,z1]]){
    if(!step){if(v<a||v>b)return null;continue;}
    const f=(a-v)/step,g=(b-v)/step;lo=Math.max(lo,Math.ceil(Math.min(f,g)));hi=Math.min(hi,Math.floor(Math.max(f,g)));
    if(lo>hi)return null;
  }
  return lo<=hi?[lo,hi]:null;
}

function isExpandingDiamond(s){
  if(s.kind!=='binary'||s.transitions||s.mask||s.cells?.length||s.seedPoints?.length||s.birds.length!==2)return false;
  return s.birds.every(([x,z,d,c,y=0,state=0],i)=>x===0&&z===i&&d===0&&c===i+1&&y===0&&state===0);
}
// At step 2k² for even k >= 2 the orange and blue edges below enclose the ring.
// Across a straight edge each bird alternates a horizontal and a vertical move.
// The eight pairs of directions in ringSides turn the corners and replace each
// diagonal by its outside neighbour. After 8k+8 ticks these same five edge
// intervals have k+2 in place of k and both headings are north again.
function ringSides(k){return [
  [k,3,0,1,2],[1,1,0,1,2],[k-1,1,0,3,2],[1,1,2,3,2],
  [k+1,1,2,3,0],[1,3,2,3,0],[k,3,2,1,0],[1,3,0,1,0]
];}
class DiamondBoard{
  constructor(world){this.start=8;this.core=new Field();this.tileCache=new Map();this.tail=new Map();this.spatial=false;}
  stroke(x,z,sx,sz,n,ink,time,rate){
    if(!n)return;
    const lo=sx<0?x-(n-1):x,hi=lo+n-1,slope=sx*sz;
    this.raw.push({lo,hi,slope,intercept:z-slope*x,ink,t:time+(sx<0?(n-1)*rate:0),rate:sx*rate});
  }
  read(x,y,z){
    let latest=-Infinity,ink=0;
    for(const s of this.raw)if(x>=s.lo&&x<=s.hi&&z===s.slope*x+s.intercept){
      const t=s.t+(x-s.lo)*s.rate;if(t>latest){latest=t;ink=s.ink;}
    }
    return ink;
  }
  get(x,z){return this.read(x,0,z);}
  chunk(cx,cz){
    const key=cx+','+cz;if(this.tileCache.has(key))return this.tileCache.get(key);
    const x=cx*32,z=cz*32;
    const hit=this.spans.some(s=>spanBox(s.x,0,s.z,s.d,s.length,x,x+31,0,0,z,z+31));
    let c=null;
    if(hit){
      const cells=new Uint8Array(1024);let used=0;
      for(let i=0;i<1024;i++){cells[i]=this.get(x+(i&31),z+(i>>5));if(cells[i])used++;}
      if(used)c={cx,cz,cells,used,mapDirty:true,coarseDirty:true,overviewDirty:true};
    }
    if(this.tileCache.size>1024)this.tileCache.clear();
    this.tileCache.set(key,c);return c;
  }
  visibleSpans(){
    const lines=new Map();
    for(const s of this.raw){
      const key=s.slope+','+s.intercept;
      if(!lines.has(key))lines.set(key,[]);lines.get(key).push(s);
    }
    const spans=[];
    for(const group of lines.values()){
      const {slope,intercept}=group[0],cuts=new Set();
      for(const a of group){
        cuts.add(a.lo);cuts.add(a.hi+1);
        for(const b of this.raw){
          let crossing;
          if(b.slope!==slope)crossing=(b.intercept-intercept)/(slope-b.slope);
          else if(b.intercept===intercept&&a.rate!==b.rate)
            crossing=(b.t-b.rate*b.lo-a.t+a.rate*a.lo)/(a.rate-b.rate);
          if(crossing>=a.lo&&crossing<=a.hi&&crossing>=b.lo&&crossing<=b.hi){
            cuts.add(Math.floor(crossing));cuts.add(Math.floor(crossing)+1);
          }
        }
      }
      const points=[...cuts].sort((a,b)=>a-b);
      for(let i=0;i+1<points.length;i++){
        const x=points[i],z=slope*x+intercept;
        if(!group.some(s=>x>=s.lo&&x<=s.hi))continue;
        const ink=this.get(x,z);if(ink)spans.push({x,y:0,z,d:[1,0,slope],length:points[i+1]-x,ink});
      }
    }
    return spans;
  }
  at(tick,world){
    let k=2*Math.floor(Math.sqrt(tick/2)/2);
    while(2*k*k>tick)k-=2;
    while(2*(k+2)*(k+2)<=tick)k+=2;
    let left=tick-2*k*k,elapsed=0;this.raw=[];this.used=4*k;this.tileCache.clear();
    this.stroke(1,2-k,1,1,k,1,-1,0);this.stroke(1,k+1,1,-1,k,1,-1,0);
    this.stroke(0,k+1,1,1,1,1,-1,0);this.stroke(1-k,0,1,-1,k-1,2,-1,0);
    this.stroke(1-k,1,1,1,k,2,-1,0);
    const birds=world.birds;
    for(let i=0;i<2;i++)Object.assign(birds[i],{x:0,z:i?1-k:k,dir:0,fromX:0,fromZ:i?2-k:k+1,fromDir:i?1:3,turn:i?-1:1});
    const write=(x,z,sx,sz,n,oldDir,dir,index,time)=>{
      const right=((dir-oldDir+4)&3)===1;
      this.stroke(x,z,sx,sz,n,right?index+1:0,time,4);this.used+=(right?1:-1)*n;
    };
    for(const [length,...dirs] of ringSides(k)){
      if(!left)break;
      const ticks=Math.min(left,2*length),pairs=Math.floor(ticks/2);
      for(let i=0;i<2;i++){
        const b=birds[i],a=dirs[2*i],d=dirs[2*i+1],sx=dx[a]+dx[d],sz=dz[a]+dz[d],time=2*elapsed+i;
        if(pairs){
          write(b.x,b.z,sx,sz,1,b.dir,a,i,time);
          if(pairs>1)write(b.x+sx,b.z+sz,sx,sz,pairs-1,d,a,i,time+4);
          write(b.x+dx[a],b.z+dz[a],sx,sz,pairs,a,d,i,time+2);
          b.x+=pairs*sx;b.z+=pairs*sz;b.dir=d;b.fromX=b.x-dx[d];b.fromZ=b.z-dz[d];b.fromDir=a;b.turn=d===(a+1)%4?1:-1;
        }
        if(ticks&1){
          write(b.x,b.z,sx,sz,1,b.dir,a,i,time+4*pairs);
          b.fromX=b.x;b.fromZ=b.z;b.fromDir=b.dir;b.turn=a===(b.dir+1)%4?1:-1;
          b.x+=dx[a];b.z+=dz[a];b.dir=a;
        }
      }
      elapsed+=ticks;left-=ticks;
    }
    this.spans=this.visibleSpans();const bounds=emptyBounds();
    for(const s of this.spans){extendBounds(bounds,s.x,0,s.z);extendBounds(bounds,s.x+s.length-1,0,s.z+s.d[2]*(s.length-1));}
    for(const b of birds)extendBounds(bounds,b.x,0,b.z);world.bounds=bounds;world.tick=tick;
  }
}

// Immutable square regions. A cached exit is valid only for the same contents,
// entry cell, orientation and rule state. Outside cells cannot affect it before exit.
class RegionWalk{
  constructor(world,importField=true){
    this.tables=world.walkRules[0];this.ids=0;this.intern=[];this.exits=[];this.uniform=[];this.rasters=new Map();this.micro=new Map();
    this.leaves=Array.from({length:16},(_,m)=>({id:++this.ids,ink:m,count:m?1:0,tint:materialRGB[m]||[0,0,0]}));
    this.level=5;this.root=this.solid(0,5);this.ox=0;this.oz=0;
    this.b={...world.birds[0]};this.tick=world.tick;this.source=importField?world.field:null;this.input=this.source?.chunks.values();
    this.checkpoints=[];this.recent=null;this.checkDistance=1048576;this.hits=0;this.computeMs=0;
  }
  solid(ink,l){
    if(!l)return this.leaves[ink];
    const row=this.uniform[l]||(this.uniform[l]=[]);
    if(!row[ink]){const child=this.solid(ink,l-1);row[ink]={id:++this.ids,ink,count:4*child.count,tint:child.tint,kids:[child,child,child,child]};}
    return row[ink];
  }
  bounded(map,key,value){
    if(!map.queue){map.queue=[];map.cursor=0;}
    if(!map.has(key)){
      if(map.queue.length<8192)map.queue.push(key);
      else{map.delete(map.queue[map.cursor]);map.queue[map.cursor]=key;map.cursor=(map.cursor+1)&8191;}
    }
    map.set(key,value);
  }
  microNode(cells,knownCount){
    const words=new Uint32Array(cells.buffer);let hash=2166136261,uniform=true;
    for(let i=0;i<64;i++){hash=Math.imul(hash^words[i],16777619);if(words[i]!==words[0])uniform=false;}
    if(uniform&&words[0]===cells[0]*0x01010101)return this.solid(cells[0],4);
    const old=this.micro.get(hash);
    if(old){let i=0;while(i<64&&words[i]===old.words[i])i++;if(i===64)return old;}
    let count=knownCount;
    if(count===undefined){count=0;for(const m of cells)if(m)count++;}
    const n={id:++this.ids,ink:-1,count,cells,words};this.bounded(this.micro,hash,n);return n;
  }
  node(k,l){
    if(k[0]===k[1]&&k[0]===k[2]&&k[0]===k[3]&&k[0].ink>=0)return this.solid(k[0].ink,l);
    const map=this.intern[l]||(this.intern[l]=new Map());let key=2166136261;
    for(let i=0;i<4;i++)key=Math.imul(key^k[i].id,16777619);
    const present=map.get(key);
    if(present&&k[0]===present.kids[0]&&k[1]===present.kids[1]&&k[2]===present.kids[2]&&k[3]===present.kids[3])return present;
    const count=k[0].count+k[1].count+k[2].count+k[3].count;
    const out={id:++this.ids,ink:-1,count,kids:k};this.bounded(map,key,out);return out;
  }
  fit(x,z){
    let size=2**this.level;
    while(x<this.ox||z<this.oz||x>=this.ox+size||z>=this.oz+size){
      const west=x<this.ox,north=z<this.oz,empty=this.solid(0,this.level),kids=[empty,empty,empty,empty];
      kids[Number(west)+2*Number(north)]=this.root;this.root=this.node(kids,++this.level);
      if(west)this.ox-=size;if(north)this.oz-=size;size*=2;
    }
  }
  importUntil(deadline){
    do{
      const next=this.input.next();
      if(next.done){
        this.input=null;this.source=null;this.fit(this.b.x,this.b.z);this.first=this.save();this.checkpoints=[this.first];return true;
      }
      const c=next.value,x=c.cx*32,z=c.cz*32;this.fit(x,z);this.fit(x+31,z+31);
      const read=(cx,cz,l)=>{
        if(l===4){
          const cells=new Uint8Array(256);
          for(let j=0;j<16;j++)cells.set(c.cells.subarray((cz+j)*32+cx,(cz+j)*32+cx+16),j*16);
          return this.microNode(cells);
        }
        const h=2**(l-1);return this.node([read(cx,cz,l-1),read(cx+h,cz,l-1),read(cx,cz+h,l-1),read(cx+h,cz+h,l-1)],l);
      };
      const insert=(n,ox,oz,l)=>{
        if(l===5)return read(0,0,5);
        const h=2**(l-1),j=Number(x>=ox+h)+2*Number(z>=oz+h),kids=n.kids.slice();
        kids[j]=insert(kids[j],ox+(j&1)*h,oz+(j>>1)*h,l-1);return this.node(kids,l);
      };
      this.root=insert(this.root,this.ox,this.oz,this.level);
    }while(performance.now()<deadline);
    return false;
  }
  save(){return {root:this.root,level:this.level,ox:this.ox,oz:this.oz,tick:this.tick,b:{...this.b}};}
  restore(s){this.root=s.root;this.level=s.level;this.ox=s.ox;this.oz=s.oz;this.tick=s.tick;Object.assign(this.b,s.b);}
  visit(node,l,ox,oz,size){
    if((++this.calls&255)===0&&performance.now()>=this.deadline){this.yielded=true;return node;}
    const b=this.b;
    const start=this.tick,x=b.x-ox,z=b.z-oz;
    const memo=this.exits[l]||(this.exits[l]=new Map()),base=64*size*size;
    const key=l<=9&&node.id<Number.MAX_SAFE_INTEGER/base?node.id*base+(z*size+x)*64+b.state*4+b.dir:
      node.id+','+x+','+z+','+b.dir+','+b.state;
    const hit=memo.get(key);
    if(hit&&hit.n<=this.target-start){
      this.tick+=hit.n;b.x=ox+hit.x;b.z=oz+hit.z;b.fromX=ox+hit.fx;b.fromZ=oz+hit.fz;
      b.dir=hit.dir;b.state=hit.state;b.fromDir=hit.fd;b.turn=hit.turn;this.hits++;return hit.root;
    }
    let out;
    if(l===4){
      const cells=node.cells?node.cells.slice():new Uint8Array(256).fill(node.ink);let count=node.count;
      do{
        const i=(b.z-oz)*16+b.x-ox,old=cells[i],a=this.tables[(b.state<<4)|old];cells[i]=a.ink;
        count+=Number(!!a.ink)-Number(!!old);
        b.fromX=b.x;b.fromZ=b.z;b.fromDir=b.dir;b.turn=a.turn;
        b.dir=(b.dir+a.turn+4)&3;b.state=a.state;b.x+=dx[b.dir]*a.stride;b.z+=dz[b.dir]*a.stride;this.tick++;
        if((this.tick&2047)===0&&performance.now()>=this.deadline)this.yielded=true;
      }while(!this.yielded&&this.tick<this.target&&b.x>=ox&&b.x<ox+16&&b.z>=oz&&b.z<oz+16);
      out=this.microNode(cells,count);
    }else{
      const half=size/2;let kids=node.kids;
      do{
        const j=Number(b.x>=ox+half)+2*Number(b.z>=oz+half);
        const after=this.visit(kids[j],l-1,ox+(j&1)*half,oz+(j>>1)*half,half);
        if(after!==kids[j]){if(kids===node.kids)kids=kids.slice();kids[j]=after;}
      }while(!this.yielded&&this.tick<this.target&&b.x>=ox&&b.x<ox+size&&b.z>=oz&&b.z<oz+size);
      out=kids===node.kids?node:this.node(kids,l);
    }
    if(!hit&&(b.x<ox||b.x>=ox+size||b.z<oz||b.z>=oz+size)&&this.tick>start)
      this.bounded(memo,key,{root:out,n:this.tick-start,x:b.x-ox,z:b.z-oz,fx:b.fromX-ox,fz:b.fromZ-oz,dir:b.dir,state:b.state,fd:b.fromDir,turn:b.turn});
    return out;
  }
  to(target,deadline,world){
    const started=performance.now();
    if(target<this.tick){
      let best=this.first;
      for(const s of [...this.checkpoints,this.recent])if(s&&s.tick<=target&&s.tick>best.tick)best=s;
      this.restore(best);
    }
    this.recent=this.save();this.target=target;this.deadline=deadline;this.yielded=false;this.calls=0;
    while(this.tick<target&&!this.yielded){
      this.fit(this.b.x,this.b.z);this.root=this.visit(this.root,this.level,this.ox,this.oz,2**this.level);
    }
    const last=this.checkpoints.at(-1);
    if(this.tick-last.tick>=this.checkDistance){
      this.checkpoints.push(this.save());
      if(this.checkpoints.length>10){this.checkpoints=this.checkpoints.filter((_,i)=>!(i%2)||i===this.checkpoints.length-1);this.checkDistance*=2;}
    }
    Object.assign(world.birds[0],this.b);world.tick=this.tick;world.bounds=this.bounds();this.computeMs+=performance.now()-started;
  }
  bounds(){
    const ext=(n,l)=>{
      if(n.ext)return n.ext;
      const size=2**l;if(n.ink>=0)return n.ext=[0,size-1,0,size-1];
      const e=[Infinity,-Infinity,Infinity,-Infinity],half=size/2;
      if(n.cells){for(let i=0;i<256;i++)if(n.cells[i]){const x=i&15,z=i>>4;e[0]=Math.min(e[0],x);e[1]=Math.max(e[1],x);e[2]=Math.min(e[2],z);e[3]=Math.max(e[3],z);}return n.ext=e;}
      n.kids.forEach((c,i)=>{if(c.count){
        const s=ext(c,l-1),x=(i&1)*half,z=(i>>1)*half;
        e[0]=Math.min(e[0],x+s[0]);e[1]=Math.max(e[1],x+s[1]);e[2]=Math.min(e[2],z+s[2]);e[3]=Math.max(e[3],z+s[3]);
      }});return n.ext=e;
    };
    const b=emptyBounds();extendBounds(b,this.b.x,0,this.b.z);
    if(this.root.count){const e=ext(this.root,this.level);extendBounds(b,this.ox+e[0],0,this.oz+e[2]);extendBounds(b,this.ox+e[1],0,this.oz+e[3]);}
    return b;
  }
  get used(){return this.root.count;}
  archive(){
    const ids=new Map(),nodes=[];
    const encode=n=>{
      if(ids.has(n))return ids.get(n);
      if(nodes.length>=65000)throw RangeError('Region snapshot size');
      const i=nodes.length;ids.set(n,i);nodes.push(null);
      nodes[i]=n.ink>=0?n.ink:n.cells?n.cells:n.kids.map(encode);return i;
    };
    encode(this.root);
    return {v:1,nodes,level:this.level,ox:this.ox,oz:this.oz,tick:this.tick,b:{...this.b}};
  }
  loadArchive(a){
    if(a.v!==1||!Array.isArray(a.nodes)||!a.nodes.length||a.nodes.length>65000||!Number.isInteger(a.level)||a.level<5||a.level>54)return false;
    const memo=[];
    const unpack=(i,l)=>{
      if(memo[i])return memo[i];const v=a.nodes[i];
      return memo[i]=typeof v==='number'?this.solid(v,l):v instanceof Uint8Array?this.microNode(v):this.node(v.map(k=>unpack(k,l-1)),l);
    };
    this.restore({...a,root:unpack(0,a.level)});this.first=this.save();this.checkpoints=[this.first];this.input=null;this.source=null;return true;
  }
  blockCount(n=this.root,l=this.level){
    if(!n.count)return 0;if(l===5)return 1;if(n.ink>=0)return 4**(l-5);
    return n.blocks??(n.blocks=n.kids.reduce((sum,c)=>sum+this.blockCount(c,l-1),0));
  }
  unpack(){
    const field=new GrowthField();
    const visit=(n,x,z,l)=>{
      if(!n.count)return;
      if(l===5){
        const tile=field.makeChunk(x/32,z/32);tile.cells.set(this.tileImage(n).cells);
        tile.used=n.count;field.used+=n.count;tile.mapDirty=tile.coarseDirty=tile.overviewDirty=true;return;
      }
      const h=2**(l-1);n.kids.forEach((c,i)=>visit(c,x+(i&1)*h,z+(i>>1)*h,l-1));
    };
    visit(this.root,this.ox,this.oz,this.level);return field;
  }
  find(x,z,stop){
    let n=this.root,size=2**this.level;x-=this.ox;z-=this.oz;
    if(x<0||z<0||x>=size||z>=size)return this.solid(0,stop);
    for(let l=this.level;l>stop;l--){
      if(n.ink>=0)return this.solid(n.ink,stop);
      if(n.cells)return this.leaves[n.cells[z*16+x]];
      size/=2;const east=x>=size,south=z>=size;n=n.kids[Number(east)+2*Number(south)];if(east)x-=size;if(south)z-=size;
    }
    return n;
  }
  get(x,z){return this.find(x,z,0).ink;}
  tileImage(n){
    let c=this.rasters.get(n);if(c)return c;
    const cells=new Uint8Array(1024);
    const draw=(v,x,z,size)=>{
      if(!v.count)return;
      if(v.ink>=0){for(let j=0;j<size;j++)cells.fill(v.ink,(z+j)*32+x,(z+j)*32+x+size);return;}
      if(v.cells){for(let j=0;j<16;j++)cells.set(v.cells.subarray(j*16,j*16+16),(z+j)*32+x);return;}
      const h=size/2;v.kids.forEach((q,i)=>draw(q,x+(i&1)*h,z+(i>>1)*h,h));
    };
    draw(n,0,0,32);c={cells,used:n.count,mapDirty:true,coarseDirty:true,overviewDirty:true};
    if(this.rasters.size>=384)this.rasters.delete(this.rasters.keys().next().value);this.rasters.set(n,c);return c;
  }
  chunk(cx,cz){const n=this.find(cx*32,cz*32,5);return n.count?this.tileImage(n):null;}
  visitCells(emit){
    const each=(n,x,z,size)=>{
      if(!n.count)return;
      if(n.ink>=0){for(let j=0;j<size;j++)for(let i=0;i<size;i++)emit(x+i,z+j,n.ink);return;}
      if(n.cells){for(let i=0;i<256;i++)if(n.cells[i])emit(x+(i&15),z+(i>>4),n.cells[i]);return;}
      const h=size/2;n.kids.forEach((v,i)=>each(v,x+(i&1)*h,z+(i>>1)*h,h));
    };
    each(this.root,this.ox,this.oz,2**this.level);
  }
  tint(n){
    if(n.tint)return n.tint;
    let r=0,g=0,b=0;
    if(n.cells){for(const m of n.cells)if(m){const rgb=materialRGB[m];r+=rgb[0];g+=rgb[1];b+=rgb[2];}}
    else for(const c of n.kids)if(c.count){const rgb=this.tint(c);r+=c.count*rgb[0];g+=c.count*rgb[1];b+=c.count*rgb[2];}
    return n.tint=[r/n.count,g/n.count,b/n.count];
  }
  draw(ox,oz,scale){
    const pixel=v=>Math.round(v*dpr)/dpr;
    const each=(n,x,z,l,size)=>{
      if(!n.count||x>width||z>height||x+size<0||z+size<0)return;
      const left=pixel(x),top=pixel(z),w=pixel(x+size)-left,h=pixel(z+size)-top;
      if(n.ink>=0||size<2/dpr){
        brush.fillStyle=n.ink>=0?materialCSS[n.ink]:(n.css||=('rgb('+this.tint(n).map(Math.round).join(',')+')'));
        brush.fillRect(left,top,Math.max(1/dpr,w),Math.max(1/dpr,h));return;
      }
      if(l===5&&size>=3){brush.drawImage(mapTile(this.tileImage(n)),left,top,w,h);return;}
      if(n.cells){
        const px=size/16;
        for(let i=0;i<256;i++)if(n.cells[i]){
          const a=x+(i&15)*px,b=z+(i>>4)*px,ix=pixel(a),iz=pixel(b);
          brush.fillStyle=materialCSS[n.cells[i]];
          brush.fillRect(ix,iz,Math.max(1/dpr,pixel(a+px)-ix),Math.max(1/dpr,pixel(b+px)-iz));
        }
        return;
      }
      const half=size/2;n.kids.forEach((v,i)=>each(v,x+(i&1)*half,z+(i>>1)*half,l-1,half));
    };
    each(this.root,ox+this.ox*scale,oz+this.oz*scale,this.level,(2**this.level)*scale);
  }
}

// Each bookmark is an actual board from the original empty-ground triangle experiment.
// Loading just before a landmark leaves a history on both sides of the displayed step.

function useTriangleBookmark(world,target){
  if(world.setup!==presets.triangle||target<triangleBookmarks[0].tick)return;
  const mark=triangleBookmarks.findLast(m=>m.tick<=target);
  if(world.tick>=mark.tick&&world.tick<=target)return;
  const tree=world.tree;
  if(tree&&world.tick>target&&[tree.first,tree.recent,...tree.checkpoints].some(s=>s&&s.tick>=mark.tick&&s.tick<=target))return;
  const data=mark.snapshot();
  data.nodes=data.nodes.map(n=>Array.isArray(n)&&n.length===256?Uint8Array.from(n):n);
  world.useRegionArchive(data);
}

// Even a custom stride of 64 from the largest editable coordinate stays an exact JS integer.
const maxSimulationTick=Math.floor((Number.MAX_SAFE_INTEGER-8000000)/64);
const playbackHistoryBytes=32*1024*1024;

// In a colour cycle the material after a move identifies the previous one.
// The same holds for a single wool colour on a binary board.
function invertMaterials(world){
  const s=world.setup;
  if(s.transitions||s.plot)return null;
  const previous=[];
  if(s.kind==='cycle'||s.kind==='volume'){
    world.rules.forEach((action,old)=>{previous[action.ink]=old;});
    return previous;
  }
  const colour=world.birds[0].colour;
  if(s.kind!=='binary'||!colour||world.birds.some(b=>b.colour!==colour))return null;
  if(colour!==3&&(s.mask||s.seedPoints?.length))return null;
  if(s.cells?.some(c=>c[3]&&c[3]!==colour))return null;
  previous[0]=colour;previous[colour]=0;return previous;
}

class PlaybackSimulation extends Simulation{
  createField(){return new GrowthField();}
  createVolume(){return new GrowthVolume();}
  reset(setup=this.setup){
    if(setup!==this.setup){this.driftProof=null;this.probeFinished=false;this.probe=null;this.nextDriftTry=2097152;}
    this.road=null;this.tree=null;this.treeBuild=null;this.treeRetry=0;this.counterMode=false;
    super.reset(setup);
    this.historySlots=Math.max(1,Math.floor(playbackHistoryBytes/(8192*this.birds.length)));
    this.previousInk=invertMaterials(this);this.recordMoves=!this.previousInk;
    this.checkForPeriod=!this.chart&&!setup.plot&&(this.volume||this.field).used===0;
    this.walkRules=walkTables(this);this.walkTiles=[];
  }
  step(){
    if(this.tree){this.tree.to(this.tick+1,Infinity,this);return;}
    if(this.road){this.road.at(this.tick+1,this);return;}
    super.step();
    if(this.checkForPeriod&&!(this.volume||this.field).used)this.tryPeriod();
  }
  tryPeriod(){
    if(this.historyStart){this.checkForPeriod=false;return false;}
    const home=this.birds.every((b,i)=>{
      const [x,z,dir,colour,y=0,state=0,f=6,u=2]=this.setup.birds[i];
      return b.x===x&&b.y===y&&b.z===z&&b.dir===dir&&b.colour===colour&&b.state===state&&b.f===f&&b.u===u&&b.r===rightAxis(f,u);
    });
    if(home){this.period=this.tick;this.checkForPeriod=false;}
    return home;
  }
  run(count){
    if(this.tree){const t=this.tick+count;if(t>=this.tree.first.tick)this.tree.to(t,Infinity,this);else{this.reset();this.run(Math.max(0,t));}return;}
    if(this.road){
      const target=this.tick+count;
      if(target>=this.road.start){this.road.at(target,this);return;}
      this.reset();this.run(Math.max(0,target));return;
    }
    if(count<64||!this.walkRules||(this.volume&&this.birds.length>1)){super.run(count);return;}
    const end=this.tick+count;
    while(this.tick<end){
      if(this.period){super.run(end-this.tick);return;}
      const n=Math.min(end-this.tick,8192-(this.tick&8191));
      const log=this.recordMoves?this.historyBlock(this.tick,true):null;
      const offset=(this.tick&8191)*this.birds.length;
      if(this.volume)walkVolume(this,n,log,offset);else walkPlane(this,n,log,offset);
    }
  }
  back(){
    if(this.tree){this.run(-1);return;}
    if(this.road){this.run(-1);return;}
    if(this.tick>0&&this.tick<=this.historyStart){
      const target=this.tick-1;this.reset();this.run(target);return;
    }
    if(!this.previousInk){super.back();return;}
    if(!this.tick)return;
    this.tick--;
    for(let i=this.birds.length-1;i>=0;i--){
      const b=this.birds[i];
      b.fromX=b.x;b.fromY=b.y;b.fromZ=b.z;b.fromDir=b.dir;
      if(this.volume){
        b.x-=axisX[b.f];b.y-=axisY[b.f];b.z-=axisZ[b.f];
        const old=this.previousInk[this.volume.get(b.x,b.y,b.z)];
        this.volume.put(b.x,b.y,b.z,old);turn3(b,inverseTurn[this.rules[old].turn]);
      }else{
        b.x-=dx[b.dir];b.z-=dz[b.dir];
        const old=this.previousInk[this.field.get(b.x,b.z)];
        this.field.put(b.x,b.z,old);b.turn=-quarter(applyRule(this,b,old).turn);b.dir=(b.dir+b.turn+4)&3;
      }
    }
  }
  get lastTick(){
    if(this.setup.plot)return this.route.length-1;
    return this.chart?this.setup.range:maxSimulationTick;
  }
  useRegionArchive(data){
    const tree=new RegionWalk(this,false);
    if(!tree.loadArchive(data))return false;
    this.tree=tree;this.field=tree;this.history=[];this.historyStart=tree.tick;this.walkTiles=[];
    this.treeBuild=null;this.probe=null;this.probeFinished=true;
    tree.to(tree.tick,Infinity,this);return true;
  }
  advanceToward(target,deadline){
    if(this.chart){this.run(target-this.tick);return;}
    useTriangleBookmark(this,target);
    if(this.tree&&target<this.tree.first.tick)this.reset();
    if(this.tree){
      const tree=this.tree;tree.to(target,deadline,this);
      // For irregular, compact boards plain array stepping can be much quicker than indexing exits.
      if(tree.computeMs>180&&tree.computeMs<1200&&tree.used<3000000&&this.tick-tree.first.tick<tree.computeMs*11000&&target-this.tick>10000000&&tree.blockCount()<4096){
        this.field=tree.unpack();this.tree=null;this.history=[];this.historyStart=this.recordMoves?this.tick:0;
        this.walkTiles=[];this.checkForPeriod=false;this.treeRetry=Math.max(150000000,this.tick*8);
      }
      return;
    }
    if(this.road&&target<this.road.start)this.reset();
    if(this.road){this.road.at(target,this);return;}
    if(!this.period&&target>=farJumpThreshold&&this.findFarBoard(target,deadline))return;
    if(!this.period&&target>=1000000000&&this.tick>=this.treeRetry&&!this.volume&&this.birds.length===1&&!this.setup.plot){
      if(!this.treeBuild||this.treeBuild.source!==this.field||this.treeBuild.tick!==this.tick)this.treeBuild=new RegionWalk(this);
      if(this.treeBuild.importUntil(deadline)){
        this.tree=this.treeBuild;this.treeBuild=null;this.field=this.tree;this.historyStart=this.tick;this.history=[];this.walkTiles=[];
        this.tree.to(target,deadline,this);
      }
      return;
    }
    const batch=Math.max(1,Math.floor(2048/this.birds.length));
    do{
      if(this.period){
        // A proved return to the same board and all agent states is exact in either direction.
        this.tick+=Math.trunc((target-this.tick)/this.period)*this.period;
      }
      const gap=target-this.tick;
      if(!gap)return;
      this.run(Math.sign(gap)*Math.min(Math.abs(gap),batch));
    }while(this.tick!==target&&performance.now()<deadline);
  }
  findFarBoard(target,deadline){
    if(this.setup.plot)return false;
    if(isBinaryCounter(this.setup)){seekCounter(this,target);return true;}
    if(isExpandingDiamond(this.setup)){
      this.road=new DiamondBoard(this);this.field=this.road;this.historyStart=0;
      this.road.at(target,this);return true;
    }
    if(this.birds.length!==1)return false;
    if(this.probeFinished&&!this.driftProof){
      if(this.tick<this.nextDriftTry)return false;
      this.nextDriftTry=Math.max(this.nextDriftTry*2,this.tick*2);
      const base={setup:this.setup,tick:this.tick,birds:this.birds.map(b=>({...b})),bounds:{...this.bounds},
        volume:this.volume,field:this.field,walkRules:this.walkRules};
      this.driftProof=discoverDrift(base);if(!this.driftProof)return false;
    }
    if(!this.driftProof){
      if(!this.probe){this.probe=new PlaybackSimulation(this.setup);this.probeIndex=0;}
      const stages=[0,16384,131072,327680,1048576],probe=this.probe;
      do{
        const stage=stages[this.probeIndex];
        if(probe.tick<stage)probe.run(Math.min(4096,stage-probe.tick));
        else{
          this.driftProof=discoverDrift(probe);
          if(probe.period){
            for(const key of ['field','volume','birds','bounds','history','historyStart','walkTiles','tick','period'])this[key]=probe[key];
            this.checkForPeriod=false;this.probeFinished=true;this.probe=null;return true;
          }
          if(this.driftProof||++this.probeIndex===stages.length){this.probeFinished=true;this.probe=null;break;}
        }
      }while(performance.now()<deadline);
      if(!this.driftProof)return !this.probeFinished;
    }
    if(target<this.driftProof.start)return false;
    this.road=new DriftBoard(this.driftProof);this.road.start=this.driftProof.start;
    if(this.volume)this.volume=this.road;else this.field=this.road;
    this.historyStart=0;this.history=[];this.walkTiles=[];this.road.at(target,this);return true;
  }
}
let sceneName='highway';
const sim=new PlaybackSimulation(presets.highway);sim.run(presets.highway.bookmark);
