'use strict';

const originalRGB=materialRGB.map(c=>c.slice());
const toHex=rgb=>'#'+rgb.map(n=>n.toString(16).padStart(2,'0')).join('');
const colourDefaults=originalRGB.map(toHex);
const copyValue=v=>JSON.parse(JSON.stringify(v));
const gridKey=(x,y,z)=>x+','+y+','+z;
const coordLimit=8000000;
function boardCells(world){
  const cells=[];
  if(world.tree){world.tree.visitCells((x,z,m)=>cells.push([x,0,z,m]));return cells;}
  if(world.road){
    const board=world.road,seen=new Set();
    const copy=(x,y,z)=>{const key=traceKey(x,y,z),m=board.read(x,y,z);if(m&&!seen.has(key)){seen.add(key);cells.push([x,y,z,m]);}};
    if(board.spatial){for(const c of board.core.tiles.values())c.cells.forEach((m,i)=>{if(m)copy(c.cx*8+(i&7),c.cy*8+(i>>6),c.cz*8+((i>>3)&7));});}
    else for(const c of board.core.chunks.values())c.cells.forEach((m,i)=>{if(m)copy(c.cx*32+(i&31),0,c.cz*32+(i>>5));});
    for(const s of board.spans)if(s.ink){
      const d=spanDirection(board,s);for(let j=0;j<s.length;j++)copy(s.x+j*d[0],s.y+j*d[1],s.z+j*d[2]);
    }
    for(const e of board.tail.values())copy(e.x,e.y,e.z);
    return cells;
  }
  if(world.volume){
    for(const c of world.volume.tiles.values())c.cells.forEach((m,i)=>{if(m)cells.push([c.cx*8+(i&7),c.cy*8+(i>>6),c.cz*8+((i>>3)&7),m]);});
  }else{
    for(const c of world.field.chunks.values())c.cells.forEach((m,i)=>{if(m)cells.push([c.cx*32+(i&31),0,c.cz*32+(i>>5),m]);});
  }
  return cells;
}
function knobAgent(b){return [b.x,b.z,b.dir,b.colour,b.y,b.state,b.f,b.u];}
function defaultAction(){return {turn:'S',ink:-2,state:0,stride:1};}
function materialRow(id,dim){return {id,name:id===0&&dim===3?'空气':materialNames[id],hex:colourDefaults[id]};}
function sourceSpec(s){
  if(s.spec)return copyValue(s.spec);
  const source=s.kind==='seeds'?{...presets.solo,mask:selectedSeed}:s.kind==='atlas'?{...presets.highway,birds:twin(selectedPair.x,selectedPair.z)}:s;
  const dim=source.kind==='volume'?3:2,colors=new Set([0]);
  if(source.kind==='machine')source.inks.forEach(n=>colors.add(n));
  else if(['cycle','volume'].includes(source.kind))(source.colours||palette.slice(0,source.rule.length)).forEach(n=>colors.add(n));
  else source.birds.forEach(b=>colors.add(b[3]));
  const initial=new Simulation(source),cells=boardCells(initial);
  cells.forEach(c=>colors.add(c[3]));
  const tables=Array.from({length:source.kind==='machine'?2:1},(_,st)=>{
    const rows={};
    for(const m of colors){
      let turn,ink,next=st;
      if(source.kind==='machine'){const j=st*2+Number(!!m);turn=source.rule[j];ink=(source.writes||spiralWrites)[j]?source.inks[st]:0;next=j===3?0:1;}
      else if(['cycle','volume'].includes(source.kind)){const a=initial.rules[m];turn=a.turn;ink=a.ink;}
      else{turn=m?'L':'R';ink=m?0:-1;}
      rows[m]={turn,ink,state:next,stride:1};
    }
    return {name:String.fromCharCode(65+st),rows};
  });
  const spec={version:1,title:s.title,base:filmScenes.includes(s.id)?s.id:filmScenes.includes(s.baseId)?s.baseId:s.kind==='volume'?'tower':s.kind==='atlas'?'pairmap':s.mask!==undefined?'seeds':s.chapter===4?'highway':'solo',dimension:dim,
    materials:[...colors].map(m=>materialRow(m,dim)),tables,cells,agents:initial.birds.map(knobAgent)};
  for(const a of spec.agents)if(!colors.has(a[3]))a[3]=spec.materials.find(m=>m.id!==0).id;
  if(source.plot)spec.plot={...copyValue(source.plot),pixels:source.plot.pixels||letterPixels(source.plot)};
  return spec;
}
function needsLocalSnapshot(){
  if((sim.volume||sim.field).used>1000000)return true;
  return Object.values(sim.bounds).some(v=>Math.abs(v)>coordLimit);
}
function snapshotWorld(s,nearby=false){
  const spec=sourceSpec(s);
  if(sim.chart)return spec;
  if(nearby){
    const centre=sim.birds[0],radius=sim.volume?16:64,dy=sim.volume?radius:0;
    spec.cells=[];spec.agents=[];
    for(let y=-dy;y<=dy;y++)for(let z=-radius;z<=radius;z++)for(let x=-radius;x<=radius;x++){
      const m=sim.volume?sim.volume.get(centre.x+x,centre.y+y,centre.z+z):sim.field.get(centre.x+x,centre.z+z);
      if(m)spec.cells.push([x,y,z,m]);
    }
    for(const b of sim.birds){
      const a=knobAgent(b);a[0]-=centre.x;a[1]-=centre.z;a[4]-=centre.y;
      if(Math.abs(a[0])<=radius&&Math.abs(a[1])<=radius&&Math.abs(a[4])<=dy)spec.agents.push(a);
    }
  }else{spec.cells=boardCells(sim);spec.agents=sim.birds.map(knobAgent);}
  for(const a of spec.agents)if(!spec.materials.some(m=>m.id===a[3]))a[3]=spec.materials.find(m=>m.id).id;
  if(spec.plot)delete spec.plot;
  spec.title=s.title+' · 第 '+format(sim.tick)+' 步'+(nearby?'局部':'');
  return spec;
}
class ExperimentError extends Error {}
function experimentMessage(error,fallback){return error instanceof ExperimentError?error.message:fallback;}
function checkSpec(data){
  const bad=why=>{throw new ExperimentError(why);};
  const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
  const integer=(v,lo,hi)=>Number.isInteger(v)&&v>=lo&&v<=hi;
  if(!obj(data)||data.version!==1||![2,3].includes(data.dimension))bad('需要方块鸡实验场的第 1 版方案文件。');
  const {dimension:dim}=data;
  if(!Array.isArray(data.materials)||!integer(data.materials.length,2,colourDefaults.length))bad('颜色数量超出范围。');
  const ids=new Set(),materials=data.materials.map(v=>{
    if(!obj(v)||!integer(v.id,0,colourDefaults.length-1)||ids.has(v.id)||typeof v.hex!=='string'||!/^#[a-f\d]{6}$/i.test(v.hex))bad('有一项颜色无效或重复。');
    ids.add(v.id);return {id:v.id,name:String(v.name||materialNames[v.id]).slice(0,24),hex:v.hex.toLowerCase()};
  });
  if(!ids.has(0))bad('需要保留空白格。');
  if(!Array.isArray(data.tables)||!integer(data.tables.length,1,16))bad('方案需要 1–16 张规则表。');
  const tables=data.tables.map((v,i)=>{
    if(!obj(v)||!obj(v.rows))bad('规则表不完整。');
    const rows={};
    for(const id of ids){
      const a=v.rows[id];
      if(!obj(a)||typeof a.turn!=='string'||!(dim===3?['R','L','S','B','U','D']:['R','L','S','B']).includes(a.turn)||(!ids.has(a.ink)&&a.ink!==-2&&a.ink!==-1)||!integer(a.state,0,data.tables.length-1)||!integer(a.stride,0,64))bad('规则表的转向、写入、下一张表或步幅无效。');
      rows[id]={turn:a.turn,ink:a.ink,state:a.state,stride:a.stride};
    }
    return {name:String(v.name||String.fromCharCode(65+i)).slice(0,24),rows};
  });
  const validCoord=v=>integer(v,-coordLimit,coordLimit);
  if(!Array.isArray(data.agents)||!integer(data.agents.length,1,32))bad('请放置 1–32 个个体。');
  const agents=data.agents.map(a=>{
    if(!Array.isArray(a)||a.length!==8||!validCoord(a[0])||!validCoord(a[1])||!integer(a[2],0,3)||!ids.has(a[3])||!validCoord(a[4])||(dim===2&&a[4]!==0)||!integer(a[5],0,tables.length-1)||!integer(a[6],1,6)||!integer(a[7],1,6)||a[6]%3===a[7]%3)bad('个体位置、朝向或初始表无效，前方与上方须垂直。');
    return a.slice();
  });
  const grid=(list,label)=>{
    if(!Array.isArray(list)||list.length>1000000)bad(label+'最多支持 100 万格。');
    const unique=new Map();
    for(const v of list){
      if(!Array.isArray(v)||v.length!==4||!v.slice(0,3).every(validCoord)||(dim===2&&v[1]!==0)||!ids.has(v[3]))bad(label+'含有无效的坐标或颜色。');
      const k=gridKey(...v);if(v[3])unique.set(k,v.slice());else unique.delete(k);
    }
    return [...unique.values()];
  };
  const spec={version:1,title:String(data.title||'我的实验').trim().slice(0,72)||'我的实验',base:filmScenes.includes(data.base)?data.base:(dim===3?'tower':'solo'),dimension:dim,materials,tables,agents,cells:grid(data.cells,'地面')};
  if(data.survey){
    const s=data.survey;
    if(!obj(s)||!['seeds','offsets'].includes(s.type)||!['return','travel'].includes(s.metric)||!integer(s.limit,1,1000000)||!integer(s.period,1,4096)||!integer(s.repeats,2,100)||!integer(s.radius,0,30)||!integer(s.actor,0,agents.length-1)||!ids.has(s.ink)||s.ink===0||!Array.isArray(s.vars)||s.vars.length>16)bad('批量比较的范围、用色或步数无效。');
    const vars=s.vars.map(v=>{if(!Array.isArray(v)||v.length!==3||!v.every(validCoord)||(dim===2&&v[1]!==0))bad('批量比较的变量格坐标无效。');return v.slice();});
    spec.survey={type:s.type,metric:s.metric,limit:s.limit,period:s.period,repeats:s.repeats,radius:s.radius,actor:s.actor,ink:s.ink,vars};
  }
  if(data.plot){
    const p=data.plot;
    if(dim!==2||agents.length!==1||!obj(p)||!ids.has(p.colour)||p.colour===0||!integer(p.pace,1,200000)||!validCoord(p.x)||!validCoord(p.z)||!['film','nearest','columns','rows'].includes(p.order))bad('拼字需要一只鸡、有效的笔色、路径顺序和 1–200,000 步的时长。');
    const pixels=grid(p.pixels,'目标图');
    if(pixels.length>5000)bad('单个拼图支持 5,000 个目标像素。');
    spec.plot={text:String(p.text||'').slice(0,64),x:p.x,z:p.z,colour:p.colour,pace:p.pace,order:p.order,pixels};
    if(p.lead){if(!integer(p.leadSteps,0,200000))bad('起笔步数无效。');spec.plot.lead=grid(p.lead,'起笔');spec.plot.leadSteps=p.leadSteps;}
  }
  return spec;
}
function compileSpec(spec,id='draft'){
  const base=presets[spec.base];
  const marks=spec.plot?[[0,'起点'],[Math.round(spec.plot.pace*.42),'字形展开'],[spec.plot.pace,'绘制完成']]:[[0,'我的起点'],[104,'前 104 步'],[1000,'一千步'],[10000,'一万步']];
  return {id,title:spec.title,kind:spec.plot?'plot':spec.dimension===3?'volume':'custom',rule:'',chapter:base.chapter,time:base.time,
    spec,transitions:spec.tables.map(t=>t.rows),birds:spec.agents,cells:spec.cells,plot:spec.plot,marks,bookmark:marks[0][0],label:marks[0][1],presentation:'overhead',
    description:spec.plot?'从设定的起点，按目标像素绘制图形。':'从你画的地面开始。每一步让个体依次读格、改色、转向、切换规则表，再按步幅移动。'};
}
let activePalette='';
function switchPalette(spec){
  const colors=colourDefaults.slice();if(spec)for(const m of spec.materials)colors[m.id]=m.hex;
  const key=colors.join('');if(key===(activePalette||colourDefaults.join('')))return;
  activePalette=key;
  colors.forEach((hex,i)=>{materialCSS[i]=hex;materialRGB[i]=[1,3,5].map(j=>parseInt(hex.slice(j,j+2),16));});
  fogTarget.splice(0,3,...(colors[0]===colourDefaults[0]?[84,144,78]:materialRGB[0].map((v,i)=>Math.round(v*.83+[160,214,240][i]*.17))));
  textures=makeMaterials();cachedVolume=null;
}


// 按网格顺序记录原片里各个字母像素首次出现的步数。镜头外的笔画参照另一个 S 补全。
const filmedInkSteps=[
  [0,50,51,52,53,0,72,0,0,0,76,0,95,97,98,99,0,0,0,134,135,136,137,0,0,166,165,164,0,0,171,173,174,175,0,0,201,200,203,0,221,222,223,224,0,0,250,251,252,254,255],
  [58,0,0,0,0,0,71,0,0,0,77,0,94,0,0,0,101,0,142,0,0,0,0,0,148,0,0,0,162,0,182,0,0,0,177,0,0,199,0,0,220,0,0,0,226,0,249,0,0,0,0],
  [0,48,47,46,0,0,70,0,0,0,78,0,93,105,104,107,0,0,0,132,131,130,0,0,149,0,0,0,0,0,181,180,179,178,0,0,0,198,0,0,219,230,229,228,0,0,248,261,260,0,0],
  [0,0,0,0,44,0,69,0,0,0,79,0,92,0,0,0,109,0,0,0,0,0,128,0,150,0,0,0,0,0,184,0,0,0,194,0,0,197,0,0,218,0,0,0,234,0,247,0,0,0,0],
  [0,0,0,0,43,0,68,0,0,0,80,0,91,0,0,0,110,0,0,0,0,0,127,0,151,0,0,0,0,0,185,0,0,0,193,0,0,208,0,0,217,0,0,0,236,0,246,0,0,0,0],
  [38,0,0,0,42,0,67,0,0,0,81,0,90,0,0,0,111,0,121,0,0,0,126,0,153,0,0,0,158,0,186,0,0,0,192,0,0,210,0,0,216,0,0,0,237,0,245,0,0,0,0],
  [0,39,40,41,0,0,0,85,86,83,0,0,89,115,113,112,0,0,0,122,123,124,0,0,0,155,156,157,0,0,187,0,0,0,191,0,211,212,213,0,215,240,239,238,0,0,244,264,265,266,267]
];

const pixelGlyphs={
 A:'01110/10001/10001/11111/10001/10001/10001',B:'11110/10001/10001/11110/10001/10001/11110',C:'01110/10001/10000/10000/10000/10001/01110',
 D:'11110/10001/10001/10001/10001/10001/11110',E:'11111/10000/10000/11110/10000/10000/11111',F:'11111/10000/10000/11110/10000/10000/10000',
 G:'01110/10001/10000/10111/10001/10001/01110',H:'10001/10001/10001/11111/10001/10001/10001',I:'111/010/010/010/010/010/111',
 J:'00111/00010/00010/00010/00010/10010/01100',K:'10001/10010/10100/11000/10100/10010/10001',L:'10000/10000/10000/10000/10000/10000/11111',
 M:'10001/11011/10101/10101/10001/10001/10001',N:'10001/11001/11001/10101/10011/10011/10001',O:'01110/10001/10001/10001/10001/10001/01110',
 P:'11110/10001/10001/11110/10000/10000/10000',Q:'01110/10001/10001/10001/10101/10010/01101',R:'11110/10001/10001/11110/10010/10001/10001',
 S:'01111/10000/01110/00001/00001/10001/01110',T:'11111/00100/00100/00100/00100/00100/00100',U:'10001/10001/10001/10001/10001/10001/01110',
 V:'10001/10001/10001/10001/10001/01010/00100',W:'10001/10001/10001/10101/10101/10101/01010',X:'10001/10001/01010/00100/01010/10001/10001',
 Y:'10001/10001/01010/00100/00100/00100/00100',Z:'11111/00001/00010/00100/01000/10000/11111',' ':'000/000/000/000/000/000/000'
};
// 保留原片像素字形的细节，包括 R 的直斜腿和 E 的方形笔端。
pixelGlyphs.R='11110/10001/11110/10001/10001/10001/10001';
pixelGlyphs.B='11110/10001/11110/10001/10001/10001/11110';
pixelGlyphs.C='01110/10001/10000/10000/10000/10001/01110';
pixelGlyphs.E='11111/10000/11100/10000/10000/10000/11111';
const rasterGlyphs=new Map();
function glyphRows(c){
  if(pixelGlyphs[c])return pixelGlyphs[c].split('/');
  if(alphabet[c])return alphabet[c];
  if(rasterGlyphs.has(c))return rasterGlyphs.get(c);
  const cv=document.createElement('canvas');cv.width=cv.height=16;
  const g=cv.getContext('2d');g.font='bold 15px "Microsoft YaHei UI",sans-serif';g.fillStyle='#fff';g.textBaseline='top';g.fillText(c,0,-1,16);
  const raw=g.getImageData(0,0,16,16).data,out=Array.from({length:16},(_,z)=>Array.from({length:16},(_,x)=>raw[(z*16+x)*4+3]>90?'1':'0').join(''));
  rasterGlyphs.set(c,out);return out;
}
function letterPixels(p){
  const pixels=[];let start=p.x;
  for(const c of Array.from(p.text.toUpperCase())){
    const rows=glyphRows(c);
    rows.forEach((row,z)=>[...row].forEach((v,x)=>{if(v==='1')pixels.push([start+x,0,p.z+z,p.colour]);}));
    start+=rows[0].length+1;
  }
  return pixels.concat(p.lead||[]);
}
function filmedRoute(s,pixels){
  const p=s.plot,points=[],keys=new Set(),desired=new Map(pixels.map(c=>[gridKey(...c),c])),initial=new Map((s.cells||[]).map(c=>[gridKey(...c),c[3]]));
  function visit(x,z,t){
    const key=gridKey(x,0,z),pixel=desired.get(key);keys.add(key);
    points.push({x,z,t,edit:pixel?{x,z,after:pixel[3],before:initial.get(key)||0}:null});
  }
  (p.lead||[]).forEach(([x,,z],i)=>visit(x,z,i+1));
  filmedInkSteps.forEach((row,z)=>row.forEach((t,x)=>{if(t)visit(p.x+x,p.z+z,t);}));
  if(pixels.some(c=>!keys.has(gridKey(...c))))return null;
  points.sort((a,b)=>a.t-b.t);
  const start=s.birds[0],route=[{x:start[0],z:start[1],dir:start[2],edits:[]}];
  let i=0,last={x:start[0],z:start[1],t:0};
  for(let tick=1;tick<=p.pace;tick++){
    const sourceTick=tick*267/p.pace,edits=[];
    while(i<points.length&&points[i].t<=sourceTick){last=points[i++];if(last.edit)edits.push(last.edit);}
    const next=points[i];let x=last.x,z=last.z;
    if(next){
      const ax=Math.abs(next.x-x),az=Math.abs(next.z-z),n=Math.floor((sourceTick-last.t)/(next.t-last.t)*(ax+az));
      x+=Math.sign(next.x-x)*Math.min(ax,n);z+=Math.sign(next.z-z)*Math.max(0,n-ax);
    }
    const prior=route[tick-1],dir=z!==prior.z?(z>prior.z?2:0):x!==prior.x?(x>prior.x?1:3):prior.dir;
    route.push({x,z,dir,edits});
  }
  return route;
}
function plotRoute(s){
  const p=s.plot,cells=new Map((s.cells||[]).map(c=>[gridKey(...c),c[3]])),items=(p.pixels||letterPixels(p)).map(c=>c.slice());
  if(p.order==='film'){
    const calibrated=filmedRoute(s,items);if(calibrated)return calibrated;
    return plotRoute({...s,plot:{...p,order:'nearest',pixels:items}});
  }
  if(p.lead?.length&&p.leadSteps>0&&p.pace>1){
    const keys=new Set(p.lead.map(c=>gridKey(...c))),first=items.filter(c=>keys.has(gridKey(...c))),rest=items.filter(c=>!keys.has(gridKey(...c)));
    if(first.length){
      const pace=Math.min(p.leadSteps,p.pace-1),front=plotRoute({...s,plot:{...p,lead:[],pixels:first,pace}}),last=front[front.length-1];
      const tail=plotRoute({...s,birds:[[last.x,last.z,last.dir,s.birds[0][3]]],plot:{...p,lead:[],pixels:rest,pace:p.pace-pace}});
      return front.concat(tail.slice(1));
    }
  }
  const start=s.birds[0],x=start[0],z=start[1];let distance=0,lastX=x,lastZ=z;
  items.sort(p.order==='rows'?(a,b)=>a[2]-b[2]||a[0]-b[0]:(a,b)=>a[0]-b[0]||a[2]-b[2]);
  const stops=[];
  while(items.length){
    let index=0;
    if(stops.length&&p.order==='nearest'){
      let nearest=Infinity;
      for(let i=0;i<items.length;i++){const q=items[i],d=Math.abs(q[0]-lastX)+Math.abs(q[2]-lastZ);if(d<nearest){nearest=d;index=i;if(d<=1)break;}}
    }
    const [tx,,tz,after]=items.splice(index,1)[0],dist=Math.abs(tx-lastX)+Math.abs(tz-lastZ);
    stops.push({ax:lastX,az:lastZ,x:tx,z:tz,start:distance,end:distance+Math.max(1,dist),after,before:cells.get(gridKey(tx,0,tz))||0});
    distance+=Math.max(1,dist);lastX=tx;lastZ=tz;
  }
  const route=[{x,z,dir:start[2],edits:[]}];let i=0;
  for(let t=1;t<=p.pace;t++){
    const d=Math.floor(distance*t/p.pace),prev=route[t-1],edits=[];
    while(i<stops.length&&stops[i].end<=d)edits.push(stops[i++]);
    const leg=stops[i];let tx=lastX,tz=lastZ;
    if(leg){
      const a=Math.abs(leg.x-leg.ax),along=Math.max(0,d-leg.start);
      tx=leg.ax+Math.sign(leg.x-leg.ax)*Math.min(a,along);
      tz=leg.az+Math.sign(leg.z-leg.az)*Math.max(0,along-a);
    }
    const dir=tz!==prev.z?(tz>prev.z?2:0):tx!==prev.x?(tx>prev.x?1:3):prev.dir;
    route.push({x:tx,z:tz,dir,edits});
  }
  return route;
}


let draft=null,paintCells=new Map(),targetCells=new Map(),variableCells=new Map(),boardLayer='cells',brushMode='paint',brushInk=3,editY=0,agentIndex=0,stateIndex=0;
let editorCam={x:0,z:0,scale:22},pointerEdit=null,hoverCell=null,undoStack=[],redoStack=[],drawId=0;
let originShelf={part:'start',start:null,live:null,tick:null};
const boardCanvas=$('paint-grid'),boardCtx=boardCanvas.getContext('2d');
const toolNames={paint:'画笔',erase:'橡皮',line:'直线',rect:'矩形',box:'实心框',fill:'填色',sample:'取色',agent:'摆个体',pan:'平移',variable:'变量格'};
const currentGrid=()=>boardLayer==='target'?targetCells:paintCells;
function syncDraftCells(){
  draft.cells=[...paintCells.values()];
  if(draft.plot)draft.plot.pixels=[...targetCells.values()];
  else draft.survey=currentBatchSettings();
}
function stageDraft(spec,layer='cells'){
  originShelf={part:'start',start:null,live:null,tick:null};
  draft=copyValue(spec);paintCells=new Map(draft.cells.map(c=>[gridKey(...c),c]));
  targetCells=new Map((draft.plot?.pixels||[]).map(c=>[gridKey(...c),c]));
  boardLayer=layer==='target'&&draft.plot?'target':'cells';brushMode='paint';stateIndex=agentIndex=0;editY=draft.agents[0][4];
  brushInk=draft.materials.find(m=>m.id===(draft.plot?.colour||draft.agents[0][3]))?.id||draft.materials.find(m=>m.id).id;
  undoStack=[];redoStack=[];hoverCell=null;pointerEdit=null;
}
function boardSize(){const r=boardCanvas.getBoundingClientRect();return {w:r.width,h:r.height};}
function fitDrawing(){
  const {w,h}=boardSize();if(!w||!h)return;
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
  const add=(x,z)=>{x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z);};
  for(const [x,y,z] of currentGrid().values())if(y===editY)add(x,z);
  for(const a of draft.agents)if(a[4]===editY)add(a[0],a[1]);
  if(brushMode==='variable')for(const [x,y,z] of variableCells.values())if(y===editY)add(x,z);
  if(!Number.isFinite(x0))add(0,0);
  editorCam={x:(x1+x0)/2+.5,z:(z1+z0)/2+.5,scale:limit(Math.min(w/(x1-x0+6),h/(z1-z0+6)),.025,34)};
  queueBoard();
}
function queueBoard(){if(!drawId)drawId=requestAnimationFrame(()=>{drawId=0;drawBoard();});}
function boardPoint(cx,cz){
  const r=boardCanvas.getBoundingClientRect();return [Math.floor((cx-r.left-r.width/2)/editorCam.scale+editorCam.x),Math.floor((cz-r.top-r.height/2)/editorCam.scale+editorCam.z)];
}
function inkHex(id){return draft.materials.find(m=>m.id===id)?.hex||'#294e31';}
function drawBoard(){
  if(!draft||!$('studio').open||$('wb-board').hidden)return;
  const {w,h}=boardSize();if(w<1||h<1)return;
  const dpi=Math.min(2,devicePixelRatio||1);
  if(boardCanvas.width!==Math.round(w*dpi)||boardCanvas.height!==Math.round(h*dpi)){boardCanvas.width=Math.round(w*dpi);boardCanvas.height=Math.round(h*dpi);}
  const g=boardCtx;g.setTransform(dpi,0,0,dpi,0,0);
  const scale=editorCam.scale,ox=w/2-editorCam.x*scale,oz=h/2-editorCam.z*scale;
  const tile=(x,z,color)=>{const px=ox+x*scale,pz=oz+z*scale;if(px>w||pz>h||px+scale<0||pz+scale<0)return;g.fillStyle=color;g.fillRect(px,pz,Math.max(.9,scale+.2),Math.max(.9,scale+.2));};
  g.fillStyle=draft.dimension===3?'#25342e':inkHex(0);g.fillRect(0,0,w,h);
  g.fillStyle=draft.dimension===3?'#13211c33':'#15241455';g.fillRect(0,0,w,h);
  const colors=new Map(draft.materials.map(m=>[m.id,m.hex]));
  const layer=currentGrid();
  if(draft.dimension===3){g.globalAlpha=.20;for(const [x,y,z,m] of layer.values())if(y===editY-1)tile(x,z,colors.get(m));g.globalAlpha=1;}
  if(boardLayer==='target'){g.globalAlpha=.32;for(const [x,,z,m] of paintCells.values())tile(x,z,colors.get(m));g.globalAlpha=1;}
  for(const [x,y,z,m] of layer.values())if(y===editY)tile(x,z,colors.get(m));
  if(scale>=5){
    g.lineWidth=1;g.strokeStyle='#14251b64';g.beginPath();
    for(let x=ox%scale;x<w;x+=scale){g.moveTo(x,0);g.lineTo(x,h);}
    for(let z=oz%scale;z<h;z+=scale){g.moveTo(0,z);g.lineTo(w,z);}g.stroke();
    g.strokeStyle='#eddfa355';g.setLineDash([3,4]);g.beginPath();g.moveTo(ox,0);g.lineTo(ox,h);g.moveTo(0,oz);g.lineTo(w,oz);g.stroke();g.setLineDash([]);
  }
  if(brushMode==='variable')for(const [x,y,z] of variableCells.values())if(y===editY){
    const px=ox+x*scale,pz=oz+z*scale;g.fillStyle='#edb34855';g.fillRect(px,pz,scale,scale);g.strokeStyle='#ffcd70';g.lineWidth=2;g.strokeRect(px+1,pz+1,Math.max(1,scale-2),Math.max(1,scale-2));
  }
  draft.agents.forEach((a,i)=>{
    if(a[4]!==editY)return;const px=ox+(a[0]+.5)*scale,pz=oz+(a[1]+.5)*scale,s=limit(scale*.38,3,12);
    const dir=draft.dimension===2?a[2]:[0,1,0,2,3,0,0][a[6]];
    g.save();g.translate(px,pz);g.rotate(dir*Math.PI/2);g.beginPath();
    if(draft.dimension===3&&[2,5].includes(a[6]))g.arc(0,0,s,0,2*Math.PI);
    else{g.moveTo(0,-s);g.lineTo(s*.78,s*.70);g.lineTo(0,s*.38);g.lineTo(-s*.78,s*.70);g.closePath();}
    g.strokeStyle='#101912';g.lineWidth=4;g.stroke();g.fillStyle=colors.get(a[3]);g.fill();g.lineWidth=1.4;g.strokeStyle='#fff9d8';g.stroke();g.restore();
    if(scale>15&&draft.agents.length>1){g.font='bold 10px monospace';g.fillStyle='#142016';g.fillRect(px+5,pz-14,14,11);g.fillStyle='#fff9d8';g.fillText(i+1,px+7,pz-5);}
  });
  if(pointerEdit&&['line','rect','box'].includes(pointerEdit.mode)){
    g.globalAlpha=.65;eachShape(pointerEdit.mode,pointerEdit.start,pointerEdit.last,(x,z)=>tile(x,z,inkHex(brushInk)));g.globalAlpha=1;
  }
  if(hoverCell){const [x,z]=hoverCell;g.lineWidth=1.5;g.strokeStyle='#ffe8a5';g.strokeRect(ox+x*scale+.5,oz+z*scale+.5,Math.max(2,scale-1),Math.max(2,scale-1));}
  $('wb-grid-count').textContent=format(layer.size)+' 格 · '+draft.agents.length+(draft.dimension===3?' 蜂':' 鸡');
  $('wb-undo').disabled=!undoStack.length;$('wb-redo').disabled=!redoStack.length;
}
function walkLine(a,b,visit){
  let [x,z]=a;const mx=Math.abs(b[0]-x),mz=Math.abs(b[1]-z),sx=Math.sign(b[0]-x),sz=Math.sign(b[1]-z);
  if(Math.max(mx,mz)>20000)return;
  let err=mx-mz;
  for(;;){visit(x,z);if(x===b[0]&&z===b[1])break;const n=err*2;if(n>-mz){err-=mz;x+=sx;}if(n<mx){err+=mx;z+=sz;}}
}
function eachShape(mode,a,b,visit){
  if(mode==='line'){walkLine(a,b,visit);return;}
  const x0=Math.min(a[0],b[0]),x1=Math.max(a[0],b[0]),z0=Math.min(a[1],b[1]),z1=Math.max(a[1],b[1]);
  if((x1-x0+1)*(z1-z0+1)>250000){wbNote('请缩小绘制区域，每次最多画 25 万格。');return;}
  for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++)if(mode==='box'||x===x0||x===x1||z===z0||z===z1)visit(x,z);
}
function editRecord(layer=boardLayer){return {layer,diff:new Map()};}
function mapForLayer(which){return which==='variables'?variableCells:which==='target'?targetCells:paintCells;}
function writeCell(rec,x,y,z,m){
  const layer=mapForLayer(rec.layer),k=gridKey(x,y,z),old=layer.get(k);
  if(rec.layer==='variables'&&m&&!old&&layer.size>=16){wbNote('一次最多组合 16 个变量格。可以点掉已有的格子，再选择别处。');return;}
  if((old?.[3]||0)===m)return;const after=m?[x,y,z,m]:null;
  const change=rec.diff.get(k);if(change)change[1]=after;else rec.diff.set(k,[old||null,after]);
  if(after)layer.set(k,after);else layer.delete(k);
}
function commitRecord(rec){
  if(rec.diff.size||rec.agentsBefore){undoStack.push(rec);if(undoStack.length>30)undoStack.shift();redoStack=[];}
  queueBoard();
}
function historyMove(back){
  const src=back?undoStack:redoStack,dest=back?redoStack:undoStack,rec=src.pop();if(!rec)return;
  const target=mapForLayer(rec.layer);for(const [k,pair] of rec.diff){const value=pair[back?0:1];if(value)target.set(k,value);else target.delete(k);}
  if(rec.agentsBefore){draft.agents=copyValue(back?rec.agentsBefore:rec.agentsAfter);renderAgentList();}
  dest.push(rec);queueBoard();reflectBatch();
}
function flood(rec,x,z){
  const m=currentGrid().get(gridKey(x,editY,z))?.[3]||0;if(m===brushInk)return;
  const {w,h}=boardSize(),x0=Math.floor(editorCam.x-w/(2*editorCam.scale)),z0=Math.floor(editorCam.z-h/(2*editorCam.scale)),x1=Math.ceil(editorCam.x+w/(2*editorCam.scale)),z1=Math.ceil(editorCam.z+h/(2*editorCam.scale));
  if((x1-x0+1)*(z1-z0+1)>250000){wbNote('放大画板后再填色，每次可填 25 万格。');return;}
  const todo=[[x,z]];while(todo.length){const [px,pz]=todo.pop();if(px<x0||px>x1||pz<z0||pz>z1||(currentGrid().get(gridKey(px,editY,pz))?.[3]||0)!==m)continue;
    writeCell(rec,px,editY,pz,brushInk);todo.push([px-1,pz],[px+1,pz],[px,pz-1],[px,pz+1]);}
  wbNote('相连的同色格已填色，边界为当前画板视野。');
}
function drawGesture(e){
  if(pointerEdit||![0,1,2].includes(e.button))return;
  e.preventDefault();boardCanvas.focus({preventScroll:true});boardCanvas.setPointerCapture(e.pointerId);
  const pt=boardPoint(e.clientX,e.clientY),mode=e.button===1||e.shiftKey?'pan':e.button===2?'erase':brushMode;
  const rec=editRecord(mode==='variable'?'variables':boardLayer);
  pointerEdit={id:e.pointerId,mode,rec,start:pt,last:pt,cx:e.clientX,cz:e.clientY,
    value:mode==='variable'?(variableCells.has(gridKey(pt[0],editY,pt[1]))?0:1):mode==='erase'?0:brushInk};
  hoverCell=pt;
  if(mode==='paint'||mode==='erase'||mode==='variable')writeCell(rec,pt[0],editY,pt[1],pointerEdit.value);
  if(mode==='agent'){rec.agentsBefore=copyValue(draft.agents);const a=draft.agents[agentIndex];a[0]=pt[0];a[1]=pt[1];a[4]=editY;rec.agentsAfter=copyValue(draft.agents);}
  if(mode==='sample'){brushInk=currentGrid().get(gridKey(pt[0],editY,pt[1]))?.[3]||0;renderInks();}
  if(mode==='fill')flood(rec,...pt);
  queueBoard();
}
boardCanvas.addEventListener('pointerdown',drawGesture);
boardCanvas.addEventListener('pointermove',e=>{
  const pt=boardPoint(e.clientX,e.clientY);hoverCell=pt;$('wb-coord').textContent='X '+pt[0]+(draft.dimension===3?'　Y '+editY:'')+'　Z '+pt[1];
  const a=pointerEdit;if(a&&a.id===e.pointerId){
    if(a.mode==='pan'){editorCam.x-=(e.clientX-a.cx)/editorCam.scale;editorCam.z-=(e.clientY-a.cz)/editorCam.scale;}
    else if(['paint','erase','variable'].includes(a.mode))walkLine(a.last,pt,(x,z)=>writeCell(a.rec,x,editY,z,a.value));
    a.last=pt;a.cx=e.clientX;a.cz=e.clientY;
  }
  queueBoard();
});
function finishDrawing(e){
  const a=pointerEdit;if(!a||a.id!==e.pointerId)return;
  if(e.type==='pointerup'&&['line','rect','box'].includes(a.mode))eachShape(a.mode,a.start,boardPoint(e.clientX,e.clientY),(x,z)=>writeCell(a.rec,x,editY,z,brushInk));
  pointerEdit=null;commitRecord(a.rec);if(a.mode==='variable')reflectBatch();
}
for(const event of ['pointerup','pointercancel','lostpointercapture'])boardCanvas.addEventListener(event,finishDrawing);
boardCanvas.addEventListener('pointerleave',()=>{if(!pointerEdit){hoverCell=null;queueBoard();}});
boardCanvas.addEventListener('contextmenu',e=>e.preventDefault());
function boardZoom(k,cx,cz){
  const old=editorCam.scale,next=limit(old*k,.025,90);if(cx!==undefined){
    const r=boardCanvas.getBoundingClientRect();editorCam.x+=(cx-r.left-r.width/2)*(1/old-1/next);editorCam.z+=(cz-r.top-r.height/2)*(1/old-1/next);
  }editorCam.scale=next;queueBoard();
}
boardCanvas.addEventListener('wheel',e=>{e.preventDefault();boardZoom(Math.exp(-limit(e.deltaY,-250,250)*.0022),e.clientX,e.clientY);},{passive:false});
boardCanvas.addEventListener('keydown',e=>{
  const d={ArrowUp:[0,-1],ArrowRight:[1,0],ArrowDown:[0,1],ArrowLeft:[-1,0]}[e.key];
  hoverCell||=[Math.floor(editorCam.x),Math.floor(editorCam.z)];
  if(d){e.preventDefault();hoverCell=[hoverCell[0]+d[0],hoverCell[1]+d[1]];}
  else if(e.code==='Space'){e.preventDefault();const [x,z]=hoverCell,rec=editRecord(brushMode==='variable'?'variables':boardLayer);
    if(brushMode==='agent'){rec.agentsBefore=copyValue(draft.agents);Object.assign(draft.agents[agentIndex],{0:x,1:z,4:editY});rec.agentsAfter=copyValue(draft.agents);}
    else if(brushMode==='sample'){brushInk=currentGrid().get(gridKey(x,editY,z))?.[3]||0;renderInks();}
    else if(brushMode==='fill')flood(rec,x,z);
    else writeCell(rec,x,editY,z,brushMode==='variable'?(variableCells.has(gridKey(x,editY,z))?0:1):brushMode==='erase'?0:brushInk);
    commitRecord(rec);
  }else return;
  $('wb-coord').textContent='X '+hoverCell[0]+'　Z '+hoverCell[1];queueBoard();
});
function transformLayer(mirror){
  const rec=editRecord(),grid=currentGrid(),old=[...grid.values()].filter(c=>c[1]===editY);
  for(const [x,y,z] of old)writeCell(rec,x,y,z,0);
  for(const [x,y,z,m] of old)writeCell(rec,mirror?-x:-z,y,mirror?z:x,m);
  if(boardLayer==='cells'){
    rec.agentsBefore=copyValue(draft.agents);
    for(const a of draft.agents)if(a[4]===editY){
      [a[0],a[1]]=mirror?[-a[0],a[1]]:[-a[1],a[0]];a[2]=(mirror?4-a[2]:a[2]+1)%4;
      const axis=mirror?[0,4,2,3,1,5,6]:[0,3,2,4,6,5,1];a[6]=axis[a[6]];a[7]=axis[a[7]];
    }
    rec.agentsAfter=copyValue(draft.agents);
  }
  commitRecord(rec);fitDrawing();
}
new ResizeObserver(queueBoard).observe(boardCanvas);


const studio=$('studio'),shelfKey='block-chicken-studio-v1';
let openSource='',panelName='board',savedDraftId=null,library=new Map(),shelfNotice='',returnPlay=false;
const draftCache=new Map();
let lastRemoval=null;
function wbNote(s){$('wb-note').textContent=s;}
function el(tag,txt){const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;return n;}
function opts(select,values,value){
  select.replaceChildren(...values.map(([v,t])=>new Option(t,v)));select.value=String(value);return select;
}
function choice(values,value,change,aria){
  const node=opts(el('select'),values,value);if(aria)node.setAttribute('aria-label',aria);node.onchange=()=>change(node.value);return node;
}
function numeric(value,min,max,change,label){
  const n=el('input');n.type='number';n.min=min;n.max=max;n.step=1;n.value=value;n.setAttribute('aria-label',label);
  n.onchange=()=>{if(!n.reportValidity()||!Number.isInteger(n.valueAsNumber)){n.value=value;return;}value=n.valueAsNumber;change(value);};return n;
}
function wrapLabel(name,field){const l=el('label',name);l.append(field);return l;}
function inkChoices(){return draft.materials.map(m=>[m.id,m.name]);}
function stateChoices(){return draft.tables.map((t,i)=>[i,t.name]);}
function hintBoard(){
  $('wb-board-title').textContent=brushMode==='variable'?'批量比较 · 变量格':boardLayer==='target'?'拼字目标图':draft.dimension===3?'空间切片 · Y '+editY:'初始地面';
  $('wb-board-title').title='X 向东，Z 向南';
}
function useBrush(mode){
  brushMode=mode;
  for(const b of $('wb-brushes').children)b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
  const messages={paint:'拖动连续上色。右键擦除，滚轮缩放。',erase:'拖动移除方块。',line:'从起点拖到终点，松开绘制直线。',rect:'沿对角拖出矩形边框。',box:'沿对角拖出填满的矩形。',fill:'点击填充相连的同色格，填色范围为当前视野。',sample:'点一个格子取得它的颜色。',pan:'拖动画板。使用任何工具时也可以按住 Shift 平移。',agent:'点击格子放置 '+(agentIndex+1)+' 号个体。',variable:'点击或拖过格子以加入或移出变量。再到「批量比较」演算。'};
  wbNote(messages[mode]);hintBoard();queueBoard();
}
function renderInks(){
  const div=$('wb-colors');div.replaceChildren();
  for(const m of draft.materials){
    const b=buttonText('',()=>{brushInk=m.id;renderInks();if(brushMode==='sample')useBrush('paint');},'');b.title=m.name;b.setAttribute('aria-label','选用'+m.name);b.setAttribute('aria-pressed',String(m.id===brushInk));b.style.background=m.hex;div.append(b);
  }
  $('wb-hex').value=inkHex(brushInk);$('wb-hex').setAttribute('aria-label','修改'+draft.materials.find(m=>m.id===brushInk).name+'的显示色');
  $('wb-add-color').disabled=draft.materials.length===colourDefaults.length;
}
function renderBoardTools(){
  opts($('wb-layer'),draft.plot?[['cells','初始方块'],['target','拼字目标']]:[['cells',draft.dimension===3?'初始方块':'初始地面']],boardLayer);
  $('wb-height-box').hidden=draft.dimension!==3;$('wb-height').value=editY;
  $('wb-plot-controls').hidden=!draft.plot;
  if(draft.plot){
    if(!$('wb-order').querySelector('option[value="film"]'))$('wb-order').add(new Option('原片笔顺','film'),0);
    $('wb-text').value=draft.plot.text;$('wb-text-x').value=draft.plot.x;$('wb-text-z').value=draft.plot.z;$('wb-pace').value=draft.plot.pace;$('wb-order').value=draft.plot.order;
  }
  const box=$('wb-brushes');box.replaceChildren();
  for(const [mode,title] of Object.entries(toolNames)){
    if(mode==='variable'&&draft.plot)continue;
    const b=buttonText(title,()=>useBrush(mode));b.dataset.mode=mode;b.setAttribute('aria-pressed',String(mode===brushMode));box.append(b);
  }
  const local=needsLocalSnapshot();
  $('wb-snapshot').disabled=sim.chart;$('wb-snapshot').hidden=sim.chart;$('wb-snapshot').textContent=local?'取领头个体附近的图':'取第 '+format(sim.tick)+' 步的图';
  $('wb-snapshot').setAttribute('aria-pressed',String(originShelf.part==='live'));$('wb-origin-start').setAttribute('aria-pressed',String(originShelf.part==='start'));
  $('wb-snapshot').title=local?(sim.volume?'取周围 33 × 33 × 33 格':'取周围 129 × 129 格')+'，以领头个体为原点，保留范围内的个体和规则':'复制主画面此刻的方块、位置、朝向和规则表状态';
  renderInks();hintBoard();queueBoard();
}
function renderRules(){
  stateIndex=limit(stateIndex,0,draft.tables.length-1);
  const tab=draft.tables[stateIndex],plot=!!draft.plot;
  $('wb-plot-rule').hidden=!plot;$('wb-add-state').disabled=plot||draft.tables.length>=16;$('wb-remove-state').disabled=plot||draft.tables.length===1;
  opts($('wb-state'),stateChoices(),stateIndex);$('wb-state-name').value=tab.name;
  $('wb-state').disabled=$('wb-state-name').disabled=plot;
  const rows=$('wb-rows');rows.replaceChildren();
  for(const m of draft.materials){
    const a=tab.rows[m.id],tr=el('tr'),name=el('td'),dot=el('i');dot.className='swatch';dot.style.background=m.hex;name.append(dot,document.createTextNode(m.name));tr.append(name);
    const turns=(draft.dimension===3?['R','L','U','D','S','B']:['R','L','S','B']).map(k=>[k,k+' '+turnNames[k]]);
    const controls=[choice(turns,a.turn,v=>a.turn=v,'转向'),choice([[-2,'保持原色'],[-1,'个体用色'],...inkChoices()],a.ink,v=>a.ink=Number(v),'写入'),choice(stateChoices(),a.state,v=>a.state=Number(v),'下一张表'),numeric(a.stride,0,64,v=>a.stride=v,'步幅')];
    for(const n of controls){n.disabled=plot;const td=el('td');td.append(n);tr.append(td);}
    rows.append(tr);
  }
}
const compass=['北','东','南','西'],spatial=['','东 +X','上 +Y','南 +Z','西 −X','下 −Y','北 −Z'];
function renderAgentList(){
  const box=$('wb-agent-list');box.replaceChildren();agentIndex=limit(agentIndex,0,draft.agents.length-1);
  $('wb-agent-title').textContent=draft.dimension===3?'蜜蜂的起点与姿态':'鸡的起点与朝向';
  $('wb-add-agent').disabled=!!draft.plot||draft.agents.length>=32;
  draft.agents.forEach((a,i)=>{
    const card=el('div');card.className='wb-card';const head=el('div');head.className='wb-agent-actions';
    const label=(draft.dimension===3?'蜜蜂 ':'鸡 ')+(i+1);
    const place=buttonText('在图上摆放',()=>{agentIndex=i;editY=a[4];openPanel('board');useBrush('agent');});
    const del=buttonText('移除',()=>{draft.agents.splice(i,1);undoStack=[];redoStack=[];renderAgentList();reflectBatch();});del.disabled=draft.agents.length<2;
    head.append(el('strong',label),place,del);card.append(head);
    const row=el('div');row.className='wb-form-row';
    for(const [j,title] of (draft.dimension===3?[[0,'X 向东'],[4,'Y 高度'],[1,'Z 向南']]:[[0,'X 向东'],[1,'Z 向南']]))row.append(wrapLabel(title,numeric(a[j],-coordLimit,coordLimit,v=>{a[j]=v;undoStack=[];redoStack=[];},label+' '+title)));
    if(draft.dimension===2)row.append(wrapLabel('朝向',choice(compass.map((t,i)=>[i,t]),a[2],v=>a[2]=+v,label+' 朝向')));
    else{
      row.append(wrapLabel('前方',choice(spatial.flatMap((t,i)=>i?[[i,t]]:[]),a[6],v=>{a[6]=+v;if(a[6]%3===a[7]%3)a[7]=a[6]%3===2?6:2;renderAgentList();},label+' 前方')));
      row.append(wrapLabel('自身上方',choice(spatial.flatMap((t,i)=>i&&i%3!==a[6]%3?[[i,t]]:[]),a[7],v=>a[7]=+v,label+' 自身上方')));
    }
    row.append(wrapLabel('个体用色',choice(inkChoices().filter(([id])=>id!==0),a[3],v=>a[3]=+v,label+' 用色')),wrapLabel('初始表',choice(stateChoices(),a[5],v=>a[5]=+v,label+' 初始表')));
    card.append(row);box.append(card);
  });
}
function openPanel(id){
  if(!draft)return;
  panelName=id;for(const b of $('wb-tabs').children){$( 'wb-'+b.dataset.panel).hidden=b.dataset.panel!==id;b.setAttribute('aria-pressed',String(b.dataset.panel===id));}
  if(id==='board')renderBoardTools();
  if(id==='rules')renderRules();
  if(id==='agents')renderAgentList();
  if(id==='batch')reflectBatch();
  if(id==='library'){renderLibrary();$('wb-name').value=draft.title;}
}
function openWorkshop(panel='board',restoring=false){
  if(dialog.open){resumeOnClose=false;dialog.close();}
  if(!restoring){returnPlay=playing;stop();seekTarget=null;syncControls();invalidate();}
  const cached=draftCache.get(sceneName);
  if(openSource!==sceneName||!draft){
    savedDraftId=cached?.id||(library.has(sceneName)?sceneName:null);
    stageDraft(cached?.spec||sourceSpec(sim.setup),cached?.layer||(sim.setup.plot?'target':'cells'));
    if(cached?.origins)originShelf=copyValue(cached.origins);
    openSource=sceneName;resetBatchData();
  }
  $('wb-origin').textContent=chapterNames[sim.setup.chapter]+'　/　'+sim.setup.title;
  $('wb-base').textContent=draft.dimension===3?'X 向东 · Y 向上 · Z 向南':'X 向东 · Z 向南';
  $('wb-name').value=draft.title;if(!studio.open)studio.showModal();openPanel(panel);
  if(panel==='board'){if(!restoring)requestAnimationFrame(fitDrawing);wbNote('在格子上拖动画笔。完成后，点「从草稿运行」。');}else wbNote('');
}
function keepDraft(){
  if(!draft||!openSource)return;
  syncDraftCells();draftCache.set(openSource,{id:savedDraftId,spec:copyValue(draft),layer:boardLayer,origins:copyValue(originShelf)});
}
function runSpec(value,id='working',at=0){
  const spec=checkSpec(value);presets[id]=compileSpec(spec,id);
  addUserOption(id);const sel=$('scene');Array.from(sel.options).find(o=>o.value===id).text=spec.title;
  keepDraft();returnPlay=false;if(studio.open)studio.close();draftCache.delete(id);openSource='';chooseScene(id,false,at);
}
function readShelf(){
  try{
    const entries=JSON.parse(localStorage.getItem(shelfKey)||'[]');if(!Array.isArray(entries))return;
    const present=new Set();
    for(const a of entries){
      if(!a||typeof a.id!=='string'||!/^saved-[a-z0-9-]+$/.test(a.id))continue;
      try{const spec=checkSpec(a.spec);putSavedOption(a.id,spec);present.add(a.id);}catch{}
    }
    for(const id of library.keys())if(!present.has(id))forgetSavedOption(id);
  }catch{shelfNotice='浏览器未开放本地存储，可用 JSON 保存方案。';}
}
function putSavedOption(id,spec){
  library.set(id,spec);presets[id]=compileSpec(spec,id);addUserOption(id);
  Array.from($('scene').options).find(o=>o.value===id).text=spec.title;
}
function forgetSavedOption(id){
  library.delete(id);
  if(savedDraftId===id)savedDraftId=null;
  const detach=origins=>{for(const part of ['start','live'])if(origins?.[part]?.id===id)origins[part].id=null;};
  detach(originShelf);
  for(const cached of draftCache.values()){if(cached.id===id)cached.id=null;detach(cached.origins);}
  if(sceneName===id){
    const preview='unsaved-shelf';
    presets[preview]={...sim.setup,id:preview,detachedFrom:id};sim.setup=presets[preview];sceneName=preview;
    addUserOption(preview);
    Array.from($('scene').options).find(o=>o.value===preview).text='未保存 · '+sim.setup.title;
    if(openSource===id)openSource=preview;
    if(draftCache.has(id))draftCache.set(preview,draftCache.get(id));else draftCache.delete(preview);
    $('scene').value=preview;
  }
  draftCache.delete(id);delete presets[id];
  Array.from($('scene').options).find(o=>o.value===id)?.remove();
}
async function writeShelfEntry(id,spec){
  const write=()=>{
    const entries=JSON.parse(localStorage.getItem(shelfKey)||'[]');
    if(!Array.isArray(entries))throw Error('方案列表格式异常。');
    const index=entries.findIndex(entry=>entry?.id===id);
    if(spec){const entry={id,spec};if(index<0)entries.push(entry);else entries[index]=entry;}
    else if(index>=0)entries.splice(index,1);
    localStorage.setItem(shelfKey,JSON.stringify(entries));
  };
  try{if(navigator.locks)await navigator.locks.request(shelfKey,write);else write();return true;}
  catch{wbNote('浏览器未能写入方案列表。草稿可导出为 JSON。');return false;}
}
async function saveDraft(){
  try{
    syncDraftCells();draft.title=($('wb-name').value||draft.title).trim()||'我的实验';
    const spec=checkSpec(draft),id=savedDraftId||('saved-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7));
    savedDraftId=id;const ok=await writeShelfEntry(id,spec);
    putSavedOption(id,spec);keepDraft();if(ok)wbNote('已保存「'+spec.title+'」，可以从实验列表或「我的方案」打开。');renderLibrary();
  }catch(e){wbNote(experimentMessage(e,'无法保存方案，请重新尝试或导出到文件。'));}
}
async function removeSaved(id){
  const spec=library.get(id);if(!spec||!await writeShelfEntry(id,null))return;
  const editor=savedDraftId===id?draft:null;
  forgetSavedOption(id);lastRemoval={id,spec,editor};renderLibrary();wbNote('已移除「'+spec.title+'」。');
}
async function undoRemoval(){
  const entry=lastRemoval;if(!entry||!await writeShelfEntry(entry.id,entry.spec))return;
  putSavedOption(entry.id,entry.spec);
  if(sceneName==='unsaved-shelf'&&sim.setup.detachedFrom===entry.id){
    const preview=sceneName;sceneName=entry.id;sim.setup=presets[entry.id];$('scene').value=entry.id;
    if(openSource===preview)openSource=entry.id;
    if(draftCache.has(preview))draftCache.set(entry.id,draftCache.get(preview));
    discardShelfPreview();
  }
  if(entry.editor===draft&&!savedDraftId)savedDraftId=entry.id;
  if(lastRemoval===entry)lastRemoval=null;
  renderLibrary();wbNote('已恢复「'+entry.spec.title+'」。');
}
function discardShelfPreview(){
  draftCache.delete('unsaved-shelf');delete presets['unsaved-shelf'];
  $('scene').querySelector('option[value="unsaved-shelf"]')?.remove();
}
window.addEventListener('storage',e=>{
  if(e.key!==shelfKey&&e.key!==null)return;
  readShelf();if(studio.open&&panelName==='library')renderLibrary();
});
function renderLibrary(){
  const list=$('wb-library-list');list.replaceChildren();
  if(!library.size){const p=el('p',shelfNotice||'保存后的实验会列在这里。');p.className='wb-note';list.append(p);}
  for(const [id,spec] of library){
    const row=el('div');row.className='wb-saved';row.append(el('strong',spec.title),buttonText('编辑',()=>{savedDraftId=id;stageDraft(spec,spec.plot?'target':'cells');resetBatchData();$('wb-name').value=draft.title;openPanel('board');requestAnimationFrame(fitDrawing);wbNote('已载入「'+spec.title+'」。');}),buttonText('运行',()=>runSpec(spec,id)));
    const remove=buttonText('移除',()=>removeSaved(id));remove.title='移除「'+spec.title+'」';
    row.append(remove);list.append(row);
  }
  if(savedDraftId){list.prepend(buttonText('另存为新方案',()=>{savedDraftId=null;draft.title=($('wb-name').value||draft.title)+' · 副本';$('wb-name').value=draft.title;saveDraft();}));}
  if(lastRemoval)list.append(buttonText('撤销移除「'+lastRemoval.spec.title+'」',undoRemoval));
}
$('workbench-open').onclick=()=>openWorkshop();$('studio-shortcut').onclick=()=>openWorkshop();
$('wb-close').onclick=()=>studio.close();studio.addEventListener('close',()=>{if(studio.open)return;if(openSource)keepDraft();if(returnPlay){returnPlay=false;togglePlay();}});
$('wb-tabs').onclick=e=>{const key=e.target.closest('button')?.dataset.panel;if(key)openPanel(key);};
$('wb-save').onclick=saveDraft;
$('wb-run').onclick=()=>{try{syncDraftCells();runSpec(draft);}catch(e){wbNote(experimentMessage(e,'当前方案无法运行，请检查地面、个体和规则设置。'));}};
$('wb-name').oninput=e=>{draft.title=e.target.value;};
$('wb-layer').onchange=e=>{boardLayer=e.target.value;hintBoard();fitDrawing();};
function changeHeight(y){editY=limit(Math.round(y)||0,-coordLimit,coordLimit);$('wb-height').value=editY;hintBoard();queueBoard();}
$('wb-height').onchange=e=>changeHeight(e.target.valueAsNumber);$('wb-up').onclick=()=>changeHeight(editY+1);$('wb-down').onclick=()=>changeHeight(editY-1);
$('wb-minus').onclick=()=>boardZoom(.8);$('wb-plus').onclick=()=>boardZoom(1.25);$('wb-fit').onclick=fitDrawing;
$('wb-undo').onclick=()=>historyMove(true);$('wb-redo').onclick=()=>historyMove(false);
$('wb-hex').oninput=e=>{draft.materials.find(m=>m.id===brushInk).hex=e.target.value;renderInks();queueBoard();};
$('wb-add-color').onclick=()=>{
  const id=colourDefaults.findIndex((_,i)=>!draft.materials.some(m=>m.id===i));if(id<0)return;
  draft.materials.push(materialRow(id,draft.dimension));draft.tables.forEach((t,i)=>{t.rows[id]={...defaultAction(),state:i};});
  brushInk=id;renderInks();wbNote('已添加「'+materialNames[id]+'」。到「规则」设置读到这个颜色时的行为。');
};
$('wb-r90').onclick=()=>transformLayer(false);$('wb-mirror').onclick=()=>transformLayer(true);
$('wb-clear').onclick=()=>{const rec=editRecord();for(const [x,y,z] of currentGrid().values())if(y===editY)writeCell(rec,x,y,z,0);commitRecord(rec);wbNote('已清空当前高度的图层，可撤销。');};
function changeBoardSource(live){
  if(live&&sim.chart||(!live&&originShelf.part==='start')||(live&&originShelf.part==='live'&&originShelf.tick===sim.tick))return;
  syncDraftCells();const shelf=originShelf;shelf[shelf.part]={spec:copyValue(draft),layer:boardLayer,id:savedDraftId};
  let next;
  if(live){
    if(shelf.live&&shelf.tick===sim.tick)next=shelf.live;
    else{
      const frame=snapshotWorld(sim.setup,needsLocalSnapshot()),source=shelf.start?.spec;
      if(source&&source.dimension===frame.dimension&&frame.materials.every(m=>source.materials.some(s=>s.id===m.id))){
        frame.tables=copyValue(source.tables);frame.materials=copyValue(source.materials);
        for(const a of frame.agents)if(a[5]>=frame.tables.length)a[5]=0;
      }
      next={spec:frame,layer:'cells',id:null};shelf.tick=sim.tick;
    }
  }else next=shelf.start||{spec:sourceSpec(sim.setup),layer:'cells',id:null};
  shelf.part=live?'live':'start';stageDraft(next.spec,next.layer);originShelf=shelf;savedDraftId=next.id;
  resetBatchData();$('wb-name').value=draft.title;renderBoardTools();fitDrawing();
  wbNote(live?(needsLocalSnapshot()?'已取领头个体周围的局部，坐标以它为原点。':'现在可以直接改第 '+format(sim.tick)+' 步的图。')+'起点草稿已保留。':'已切回起点草稿。');
}
$('wb-snapshot').onclick=()=>changeBoardSource(true);$('wb-origin-start').onclick=()=>changeBoardSource(false);
$('wb-make-text').onclick=()=>{
  const p=draft.plot;p.text=$('wb-text').value;p.x=limit(Math.round($('wb-text-x').valueAsNumber)||0,-coordLimit,coordLimit);p.z=limit(Math.round($('wb-text-z').valueAsNumber)||0,-coordLimit,coordLimit);p.colour=brushInk||draft.materials.find(m=>m.id).id;
  if(p.order==='film'&&p.text.toUpperCase()!=='SUBSCRIBE')p.order='nearest';
  const pixels=letterPixels(p);if(pixels.length>5000){wbNote('文字超出 5,000 个目标格，缩短文字后再重画。');return;}
  boardLayer='target';const rec=editRecord();for(const [x,y,z] of targetCells.values())writeCell(rec,x,y,z,0);for(const [x,y,z,m] of pixels)writeCell(rec,x,y,z,m);
  commitRecord(rec);renderBoardTools();fitDrawing();wbNote('已按文字重画目标，可以继续逐格修改。');
};
$('wb-pace').onchange=e=>{const n=e.target.valueAsNumber;if(Number.isInteger(n)&&n>=1&&n<=200000)draft.plot.pace=n;else e.target.value=draft.plot.pace;};
$('wb-order').onchange=e=>{draft.plot.order=e.target.value;};
$('wb-convert').onclick=()=>{for(const [k,c] of targetCells)paintCells.set(k,c);delete draft.plot;boardLayer='cells';undoStack=[];redoStack=[];openPanel('rules');wbNote('拼图已铺到地面上，可以改规则或直接运行。');};
$('wb-state').onchange=e=>{stateIndex=+e.target.value;renderRules();};
$('wb-state-name').onchange=e=>{draft.tables[stateIndex].name=e.target.value.trim()||String.fromCharCode(65+stateIndex);renderRules();};
$('wb-add-state').onclick=()=>{const t=copyValue(draft.tables[stateIndex]);stateIndex=draft.tables.length;t.name=String.fromCharCode(65+stateIndex);draft.tables.push(t);renderRules();};
$('wb-remove-state').onclick=()=>{
  const index=stateIndex,fix=n=>n===index?0:n>index?n-1:n;draft.tables.splice(index,1);stateIndex=0;
  for(const t of draft.tables)for(const a of Object.values(t.rows))a.state=fix(a.state);
  for(const a of draft.agents)a[5]=fix(a[5]);undoStack=[];redoStack=[];renderRules();
};
$('wb-add-agent').onclick=()=>{const a=draft.agents[agentIndex].slice();a[0]++;draft.agents.push(a);agentIndex=draft.agents.length-1;undoStack=[];redoStack=[];renderAgentList();reflectBatch();};
$('wb-export').onclick=()=>{try{
  syncDraftCells();const spec=checkSpec(draft),blob=new Blob([JSON.stringify(spec,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=el('a');
  a.href=url;a.download=(spec.title.replace(/[\\/:*?"<>|]/g,'_')||'我的实验')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);wbNote('已导出方案文件。');
}catch(e){wbNote(experimentMessage(e,'导出方案失败，请重新尝试。'));}};
$('wb-import').onclick=()=>$('wb-file').click();$('wb-file').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;try{
    const spec=checkSpec(JSON.parse(await f.text()));savedDraftId=null;stageDraft(spec,spec.plot?'target':'cells');resetBatchData();$('wb-name').value=draft.title;openPanel('board');requestAnimationFrame(fitDrawing);wbNote('已导入「'+spec.title+'」。');
  }catch(err){
    const detail=err instanceof SyntaxError?'文件内容不是有效的 JSON。':experimentMessage(err,'无法读取这个方案文件。');
    wbNote('导入失败。'+detail);
  }e.target.value='';
};
studio.addEventListener('keydown',e=>{if(panelName==='board'&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!e.target.matches('input,select,textarea')){e.preventDefault();historyMove(!e.shiftKey);}});


$('wb-pic-import').onclick=()=>$('wb-pic-file').click();
$('wb-pic-file').onchange=async e=>{
  const input=e.target,file=input.files[0];if(!file)return;
  const target=draft,layer=boardLayer,y=editY;
  try{
    const width=$('wb-pic-size').valueAsNumber,x0=$('wb-pic-x').valueAsNumber,z0=$('wb-pic-z').valueAsNumber;
    if(!Number.isInteger(width)||width<1||width>512||![x0,z0].every(n=>Number.isInteger(n)&&Math.abs(n)<=coordLimit-512))throw new ExperimentError('请填写 1–512 格的宽度和有效的起点坐标。');
    const image=await createImageBitmap(file);
    try{
      if(target!==draft||layer!==boardLayer||y!==editY||!studio.open)return;
      const height=Math.max(1,Math.round(image.height*width/image.width));
      if(height>2048||height*width>262144)throw new ExperimentError('图片按此比例会超过画板单次导入上限，请调小宽度。');
      const c=document.createElement('canvas');c.width=width;c.height=height;const g=c.getContext('2d');g.imageSmoothingEnabled=false;g.drawImage(image,0,0,width,height);
      const px=g.getImageData(0,0,width,height).data,palette=draft.materials.map(m=>({id:m.id,rgb:[1,3,5].map(i=>parseInt(m.hex.slice(i,i+2),16))}));
      const rec=editRecord(layer),lookup=new Map();
      for(let i=0;i<width*height;i++){
        const k=i*4;if(px[k+3]<128)continue;const rgb=(px[k]<<16)|(px[k+1]<<8)|px[k+2];
        let m=lookup.get(rgb);
        if(m===undefined){let distance=Infinity;
          for(const v of palette){const dr=v.rgb[0]-px[k],dg=v.rgb[1]-px[k+1],db=v.rgb[2]-px[k+2],score=2*dr*dr+4*dg*dg+db*db;if(score<distance){distance=score;m=v.id;}}
          lookup.set(rgb,m);
        }
        writeCell(rec,x0+i%width,y,z0+Math.floor(i/width),m);
      }
      commitRecord(rec);fitDrawing();wbNote('图片已铺入 '+width+' × '+height+' 格区域，改动 '+format(rec.diff.size)+' 格。');
    }finally{image.close();}
  }catch(err){wbNote('导入图片失败。'+experimentMessage(err,'请检查图片文件是否完整，并选择浏览器可以打开的图片。'));}finally{input.value='';}
};
$('wb-pic-export').onclick=()=>{
  const points=[...currentGrid().values()].filter(c=>c[1]===editY);
  if(!points.length){wbNote('这一层尚无有色格。');return;}
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const [x,,z] of points){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,z);bottom=Math.max(bottom,z);}
  const width=right-left+1,height=bottom-top+1;
  if(Math.max(width,height)>16384||width*height>20000000){wbNote('图层跨度过大，可用「导出 JSON」保留全部坐标。');return;}
  const c=document.createElement('canvas');c.width=width;c.height=height;const g=c.getContext('2d');
  const rgb=new Map(draft.materials.map(m=>[m.id,m.hex]));
  for(const [x,,z,m] of points){g.fillStyle=rgb.get(m);g.fillRect(x-left,z-top,1,1);}
  const name=draft.title.replace(/[\\/:*?"<>|]/g,'_')+'-X'+left+'-Y'+editY+'-Z'+top+'.png';
  c.toBlob(blob=>{if(!blob){wbNote('当前浏览器未能生成 PNG。');return;}
    const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
    wbNote('已导出 '+width+' × '+height+' 像素。左上角 X '+left+'、Z '+top+'。');
  },'image/png');
};


let batchWorker=null,batchView=null,batchFrame=0,batchChosen=0;
function setVariables(full){
  variableCells.clear();const a=draft.agents[0],w=full?4:2;
  for(let z=0;z<w;z++)for(let x=0;x<w;x++){const v=[a[0]+x-(w>>1),a[4],a[1]+z-(w>>1),1];variableCells.set(gridKey(...v),v);}
  undoStack=undoStack.filter(r=>r.layer!=='variables');redoStack=[];queueBoard();
}
function reflectBatch(){
  if(!draft)return;const offset=$('batch-type').value==='offsets',travel=$('batch-metric').value==='travel';
  $('batch-actor-wrap').hidden=$('batch-radius-wrap').hidden=!offset;
  $('batch-ink-wrap').hidden=$('batch-pick').hidden=$('batch-4x4').hidden=offset;
  $('batch-period-wrap').hidden=$('batch-repeats-wrap').hidden=!travel;
  opts($('batch-actor'),draft.agents.map((a,i)=>[i,(i+1)+' 号']),limit(Number($('batch-actor').value||Math.min(1,draft.agents.length-1)),0,draft.agents.length-1));
  const inks=inkChoices().filter(([n])=>n),current=Number($('batch-ink').value);
  opts($('batch-ink'),inks,inks.some(([n])=>n===current)?current:inks[0][0]);
  $('batch-config').textContent=offset?'以所选个体的当前位置为中心，逐格移动其 X、Z。':variableCells.size+' 个变量格 · '+(variableCells.size<=16?format(2**variableCells.size)+' 种涂法':'最多选择 16 格');
  $('batch-start').disabled=!!batchWorker||!!draft.plot||(!offset&&variableCells.size>16);
  if(draft.plot)$('batch-config').textContent='先到「规则」将拼好的图交给格子规则，即可比较。';
  $('batch-stop').disabled=!batchWorker;
  $('batch-legend').textContent=(batchView?.cfg.metric||$('batch-metric').value)==='travel'?'金色表示连续多轮观测到平移重复。绿色表示达到步数上限时的有色格数，黑色尚未演算。':'金色表示地面和所有个体精确回到初始状态。绿色表示到步数上限时的有色格数，黑色尚未演算。';
  drawBatch();
}
function batchCase(base,conf,i){
  const cells=base.cells,agents=base.agents.map(a=>a.slice());
  if(conf.type==='offsets'){
    const side=2*conf.radius+1,a=agents[conf.actor];a[0]+=i%side-conf.radius;a[1]+=Math.floor(i/side)-conf.radius;return {cells,agents};
  }
  const map=new Map(cells.map(c=>[gridKey(...c),c]));
  conf.vars.forEach(([x,y,z],bit)=>{const key=gridKey(x,y,z);if(i&(1<<bit))map.set(key,[x,y,z,conf.ink]);else map.delete(key);});
  return {cells:[...map.values()],agents};
}
function batchWorkerEntry(){
  self.onmessage=e=>{
    const {base,setup,cfg,total,start=0}=e.data;
    let block=[],last=performance.now();
    for(let i=start;i<total;i++){
      const seed=batchCase(base,cfg,i),world=new Simulation({...setup,birds:seed.agents,cells:seed.cells});
      const get=(x,y,z)=>world.volume?world.volume.get(x,y,z):world.field.get(x,z);
      let hit=0,onset=0,used=0,move=[],streak=0,translation='',ring=[];
      for(let step=1;step<=cfg.limit;step++){
        const at=cfg.metric==='travel'?world.birds.map(b=>[b.x,b.y,b.z,b.dir,b.f,b.u,b.state]):null;
        world.step();used=(world.volume||world.field).used;
        if(cfg.metric==='travel'){
          const tick=step-1,log=world.history[tick>>13],offset=(tick&8191)*at.length;
          for(let j=0;j<at.length;j++)at[j].push(log[offset+j]&15);
          const slot=tick%cfg.period,old=ring[slot];ring[slot]=at;
          if(old){
            const displacement=at[0].slice(0,3).map((n,j)=>n-old[0][j]),key=displacement.join(',');
            const matches=displacement.some(n=>n!==0)&&at.every((arr,j)=>arr.every((v,k)=>k<3?v-old[j][k]===displacement[k]:v===old[j][k]));
            if(matches){streak=translation===key?streak+1:1;translation=key;}else{streak=0;translation='';}
            if(streak>=cfg.period*cfg.repeats){hit=step;onset=step-streak-cfg.period;move=displacement;}
          }
        }
        if(cfg.metric==='return'&&used===seed.cells.length&&world.birds.every((b,j)=>{
          const a=seed.agents[j];return b.x===a[0]&&b.z===a[1]&&b.dir===a[2]&&b.y===a[4]&&b.state===a[5]&&b.f===a[6]&&b.u===a[7];
        })&&seed.cells.every(([x,y,z,m])=>get(x,y,z)===m))hit=step;
        if(hit)break;
      }
      block.push([i,hit,used,Math.max(0,onset),move]);
      if(block.length>=128||performance.now()-last>85||i===total-1){self.postMessage({block,done:i+1===total});block=[];last=performance.now();}
    }
  };
}
function newBatchWorker(){
  const constants='const CHUNK=32,SHIFT=5,MASK=31,dx=[0,1,0,-1],dz=[-1,0,1,0],axisX='+JSON.stringify(axisX)+',axisY='+JSON.stringify(axisY)+',axisZ='+JSON.stringify(axisZ)+',inverseTurn='+JSON.stringify(inverseTurn)+';';
  const body=[constants,'const opposite='+opposite.toString()+',quarter='+quarter.toString()+',gridKey='+gridKey.toString()+';',rightAxis,Field,Volume,turn3,configureRules,applyRule,Simulation,batchCase,'('+batchWorkerEntry.toString()+')();'].join('\n');
  const url=URL.createObjectURL(new Blob([body],{type:'text/javascript'}));
  try{return new Worker(url);}finally{URL.revokeObjectURL(url);}
}
function stopBatch(message){
  if(batchWorker)batchWorker.terminate();batchWorker=null;if(message)$('batch-progress').textContent=message;
  if(draft)reflectBatch();
}
function currentBatchSettings(){
  const value=(id,lo,hi,otherwise)=>{const n=$(id).valueAsNumber;return Number.isInteger(n)&&n>=lo&&n<=hi?n:otherwise;};
  const ink=Number($('batch-ink').value);
  return {type:$('batch-type').value,metric:$('batch-metric').value,limit:value('batch-limit',1,1000000,1000),period:value('batch-period',1,4096,104),repeats:value('batch-repeats',2,100,8),
    radius:value('batch-radius',0,30,3),actor:limit(Number($('batch-actor').value||0),0,draft.agents.length-1),ink:draft.materials.some(m=>m.id===ink&&ink)?ink:draft.materials.find(m=>m.id).id,vars:[...variableCells.values()].map(v=>v.slice(0,3))};
}
function resetBatchData(){
  stopBatch('');batchView=null;batchChosen=0;$('batch-progress').textContent='';$('batch-replay').disabled=true;
  $('batch-index').value=0;$('batch-actor').replaceChildren();
  if(!draft)return;
  const cfg=draft.survey;
  $('batch-type').value=cfg?.type||(['pairmap','longest'].includes(draft.base)||draft.agents.length>1?'offsets':'seeds');
  $('batch-metric').value=cfg?.metric||(['seeds','oneblock'].includes(draft.base)?'travel':'return');
  $('batch-radius').value=cfg?.radius??3;$('batch-limit').value=cfg?.limit??1000;$('batch-period').value=cfg?.period??104;$('batch-repeats').value=cfg?.repeats??8;
  if(cfg)variableCells=new Map(cfg.vars.map(v=>[gridKey(...v),[...v,1]]));else setVariables(false);
  reflectBatch();
  if(cfg){$('batch-actor').value=String(cfg.actor);$('batch-ink').value=String(cfg.ink);}
  drawBatch();
}
function startBatch(){
  try{
    syncDraftCells();const base=checkSpec(draft),type=$('batch-type').value,metric=$('batch-metric').value;
    const read=(id,lo,hi)=>{const n=$(id).valueAsNumber;if(!Number.isInteger(n)||n<lo||n>hi)throw new ExperimentError('请检查数值范围。');return n;};
    const cfg={type,metric,limit:read('batch-limit',1,1000000),period:metric==='travel'?read('batch-period',1,4096):104,repeats:metric==='travel'?read('batch-repeats',2,100):8,radius:type==='offsets'?read('batch-radius',0,30):0,ink:Number($('batch-ink').value),actor:Number($('batch-actor').value),vars:[...variableCells.values()]};
    if(type==='seeds'&&cfg.vars.length>16)throw new ExperimentError('组合涂色最多支持 16 个变量格。');
    const total=type==='offsets'?(2*cfg.radius+1)**2:2**cfg.vars.length;
    batchView={base,cfg,total,side:type==='offsets'?2*cfg.radius+1:Math.ceil(Math.sqrt(total)),results:new Array(total),count:0};batchChosen=0;$('batch-index').max=total-1;$('batch-index').value=0;
    $('batch-progress').textContent='已开始 · 0 / '+format(total);wbNote('图谱使用开始演算时的草稿，运行选中项可重现其结果。');continueBatch();
  }catch(e){stopBatch('演算未开始 · '+experimentMessage(e,'无法启动后台演算，请重新尝试。'));}
}
function continueBatch(){
  const {base,cfg,total,count}=batchView;
  const worker=newBatchWorker();batchWorker=worker;reflectBatch();
  worker.onmessage=e=>{if(worker!==batchWorker)return;for(const row of e.data.block){batchView.results[row[0]]=row;batchView.count++;}
    $('batch-progress').textContent=(e.data.done?'已完成 · ':'正在演算 · ')+format(batchView.count)+' / '+format(total);
    if(e.data.done)stopBatch();else if(!batchFrame)batchFrame=requestAnimationFrame(()=>{batchFrame=0;drawBatch();});
  };
  worker.onerror=()=>{stopBatch('后台演算中断，请重新运行。');};
  worker.postMessage({base,setup:compileSpec(base),cfg,total,start:count});
}
function drawBatch(){
  if(!$('studio').open||$('wb-batch').hidden)return;
  const c=$('batch-grid'),g=c.getContext('2d'),v=batchView;
  const size=Math.min(512,Math.max(180,Math.round(c.clientWidth*(devicePixelRatio||1))));if(c.width!==size||c.height!==size)c.width=c.height=size;
  g.fillStyle='#19241e';g.fillRect(0,0,size,size);$('batch-replay').disabled=!v?.results[batchChosen];
  if(!v){$('batch-detail').textContent='演算后可选择结果格。';return;}
  const px=size/v.side;
  for(let i=0;i<v.count;i++){
    const r=v.results[i];if(!r)continue;
    const k=limit(Math.log2(r[2]+1)/12,0,1);g.fillStyle=r[1]?'#f1c066':'rgb('+Math.round(45+79*k)+','+Math.round(81+83*k)+','+Math.round(67+67*k)+')';
    g.fillRect((i%v.side)*px,Math.floor(i/v.side)*px,Math.max(1,px-(px>8?1:0)),Math.max(1,px-(px>8?1:0)));
  }
  const col=batchChosen%v.side,row=Math.floor(batchChosen/v.side);g.strokeStyle='#fffbe3';g.lineWidth=Math.max(1,Math.min(3,px/6));g.strokeRect(col*px+1,row*px+1,Math.max(1,px-2),Math.max(1,px-2));
  const rec=v.results[batchChosen],label=v.cfg.type==='offsets'?'偏移 ('+(col-v.cfg.radius)+', '+(row-v.cfg.radius)+')':'涂法 '+format(batchChosen);
  let detail='等待演算';
  if(rec)detail=rec[1]?(v.cfg.metric==='return'?'第 '+format(rec[1])+' 步完整复原':'从第 '+format(rec[3])+' 步起观察到每轮平移 ('+rec[4].join(', ')+')，已验证至 '+format(rec[1])+' 步'):'在 '+format(v.cfg.limit)+' 步内未观测到指定事件，末态有 '+format(rec[2])+' 个有色格';
  $('batch-detail').textContent=label+' · '+detail;
}
$('batch-type').onchange=reflectBatch;$('batch-metric').onchange=reflectBatch;
$('batch-pick').onclick=()=>{openPanel('board');useBrush('variable');fitDrawing();};
$('batch-4x4').onclick=()=>{setVariables(true);reflectBatch();};
$('batch-start').onclick=startBatch;$('batch-stop').onclick=()=>stopBatch('已停止 · 保留 '+format(batchView.count)+' 个结果');
$('batch-index').oninput=e=>{if(!batchView)return;const n=e.target.valueAsNumber;if(Number.isInteger(n)&&n>=0&&n<batchView.total){batchChosen=n;drawBatch();}};
$('batch-grid').onclick=e=>{
  if(!batchView)return;const c=e.currentTarget,r=c.getBoundingClientRect(),extent=Math.min(r.width,r.height),left=r.left+(r.width-extent)/2,top=r.top+(r.height-extent)/2;
  const col=Math.floor((e.clientX-left)/extent*batchView.side),row=Math.floor((e.clientY-top)/extent*batchView.side),i=row*batchView.side+col;
  if(col<0||row<0||col>=batchView.side||row>=batchView.side||i>=batchView.total)return;batchChosen=i;$('batch-index').value=i;drawBatch();
};
$('batch-replay').onclick=()=>{
  const v=batchView,res=v?.results[batchChosen];if(!res)return;
  const seed=batchCase(v.base,v.cfg,batchChosen),spec={...v.base,...seed,title:v.base.title+' · '+(v.cfg.type==='offsets'?'起点 ':'涂法 ')+batchChosen};
  runSpec(spec,'batchrun',res[1]||v.cfg.limit);
};
