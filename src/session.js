'use strict';

const sessionKey='block-chicken-session-v1';
const packagedScenes=new Set(Object.keys(presets));
const cameraKeys=['yaw','pitch','zoom','panX','panY','panZ'],mapCameraKeys=['zoom','panX','panZ'];
const reloadTab=['reload','back_forward'].includes(performance.getEntriesByType('navigation')[0]?.type);
const uniqueMemoryId=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
function archiveSlotForTab(){
  try{
    const key=sessionKey+'-tab',slot=(reloadTab&&sessionStorage.getItem(key))||uniqueMemoryId();
    sessionStorage.setItem(key,slot);return slot;
  }catch{return uniqueMemoryId();}
}
const archiveSlot=archiveSlotForTab();
let sessionReady=false,saveTimer=0,workspaceDirty=true,lastSessionText='';
let workspaceText='',workspaceId='',lastSetup=null,lastDraft=null,lastBatchCount=-1;
let archiveConnection,archivedId='',archivePending=null;
let regionBusy=false;

function cameraValues(object,keys){
  return Object.fromEntries(keys.map(k=>[k,object[k]]));
}
function restoreNumbers(object,values,keys){
  for(const key of keys)if(Number.isFinite(values?.[key]))object[key]=values[key];
}
function packSetup(setup){
  if(!setup.spec)return setup;
  // The compiled arrays point back into the editable specification.
  const {transitions,cells,birds,plot,...source}=setup;
  return source;
}
function captureWorkspace(){
  const scenes=Object.values(presets).filter(s=>!packagedScenes.has(s.id)&&!library.has(s.id)).map(packSetup);
  if(library.has(sceneName))scenes.push(packSetup(sim.setup));
  const drafts=new Map(draftCache);
  if(openSource&&draft){
    syncDraftCells();
    drafts.set(openSource,{id:savedDraftId,spec:draft,layer:boardLayer,origins:originShelf});
  }
  const history=stack=>stack.map(r=>({...r,diff:[...r.diff]}));
  return {scenes,drafts:[...drafts],undo:history(undoStack),redo:history(redoStack),
    batch:batchView?{...batchView,results:batchView.results.slice(0,batchView.count)}:null,
    removed:lastRemoval?{id:lastRemoval.id,spec:lastRemoval.spec,sameDraft:lastRemoval.editor===draft}:null};
}
function editorFields(){
  const ids=['wb-pic-size','wb-pic-x','wb-pic-z'];
  if(draft.plot&&panelName==='board')ids.push('wb-text','wb-text-x','wb-text-z');
  return Object.fromEntries(ids.map(id=>[id,$(id).value]));
}
function sessionState(){
  const modal=studio.open?'studio':dialog.open?'rules':film.open?'film':'';
  return {v:1,slot:archiveSlot,body:workspaceId,scene:sceneName,opening:sceneOpening,tick:seekTarget??sim.tick,maxTick:Number($('timeline').max),
    playing,sign:playSign,speed,cycle:demoEnd,returnSpeed:speedBeforeDemo,view,region:!!sim.tree,
    camera:cameraValues(camera,cameraKeys),atlas:cameraValues(atlas,mapCameraKeys),bounds:{...sim.bounds},
    seed:selectedSeed,pair:selectedPair,parity:showParity,highlight:highlightPeriod,modal,
    editor:openSource?{source:openSource,panel:panelName,ink:brushInk,tool:brushMode,height:editY,
      agent:agentIndex,table:stateIndex,camera:editorCam,resume:returnPlay,scroll:studio.scrollTop,
      fields:studio.open?editorFields():null,imagesOpen:studio.querySelector('.image-tools').open,panelScroll:$('wb-'+panelName).scrollTop,
      batchChosen,batchPlaying:!!batchWorker,batchLabel:$('batch-progress').textContent}:null,
    rules:dialog.open?{values:['offset-x','offset-z','direction','rule-word'].map(id=>$(id).value),resume:resumeOnClose}:null,
    film:{language:$('film-lang').value,time:filmPending??player.currentTime,playing:!player.paused,
      resume:filmReturnPlay,volume:player.volume,muted:player.muted,rate:player.playbackRate},
    scroll:window.scrollY};
}

// Replace the previous large drawing for this tab and its playhead atomically.
function memoryDatabase(){
  if(!archiveConnection)archiveConnection=new Promise((resolve,reject)=>{
    const request=indexedDB.open(sessionKey,1);
    request.onupgradeneeded=()=>{request.result.createObjectStore('sessions');};
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  return archiveConnection;
}
function putWebState(record){
  let inLocal=false;
  try{localStorage.setItem(sessionKey,record);inLocal=true;}catch{}
  try{sessionStorage.setItem(sessionKey,record);}catch{}
  return inLocal;
}
async function writeArchive(state,content){
  const db=await memoryDatabase();
  await new Promise((resolve,reject)=>{
    const tx=db.transaction('sessions','readwrite'),store=tx.objectStore('sessions');
    if(archivedId!==state.body)store.put({id:state.body,text:content},'body-'+state.slot);
    store.put(state,'head-'+state.slot);
    store.put(state,'latest');
    tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
  });
}
async function readArchive(state){
  const db=await memoryDatabase();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('sessions','readonly'),store=tx.objectStore('sessions');
    const read=s=>{
      if(!s){resolve(null);return;}
      const q=store.get('body-'+s.slot);
      q.onsuccess=()=>{
        const body=q.result;
        if(!body){resolve(null);return;}
        if(body.id===s.body){resolve({state:s,content:JSON.parse(body.text)});return;}
        const head=store.get('head-'+s.slot);
        head.onsuccess=()=>resolve(head.result?.body===body.id?{state:head.result,content:JSON.parse(body.text)}:null);
      };
    };
    if(state)read(state);
    else{const q=store.get('latest');q.onsuccess=()=>read(q.result);}
    tx.onabort=()=>reject(tx.error);
  });
}
function saveRegion(state){
  const tree=sim.tree,now=performance.now();
  if(!tree||tree.tick<10000000||regionBusy)return;
  if(tree.savedTick===tree.tick||((playing||seekTarget!==null)&&now-(tree.savedTime??-Infinity)<12000))return;
  regionBusy=true;tree.savedTick=tree.tick;tree.savedTime=now;
  // Only the reachable board is stored. Exit and rendering caches are rebuilt when needed.
  memoryDatabase().then(db=>{
    const data=tree.archive();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('sessions','readwrite');
      tx.objectStore('sessions').put({scene:state.scene,body:state.body,data},'region-'+state.slot);
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
    });
  }).catch(()=>{}).finally(()=>{
    regionBusy=false;
    if(sim.tree===tree&&tree.savedTick!==tree.tick&&!playing&&seekTarget===null)queueSessionSave();
  });
}
async function readRegion(state){
  const db=await memoryDatabase();
  return new Promise((resolve,reject)=>{
    const req=db.transaction('sessions').objectStore('sessions').get('region-'+state.slot);
    req.onsuccess=()=>{const r=req.result;resolve(r?.scene===state.scene&&r.body===state.body&&r.data.tick<=state.tick?r.data:null);};
    req.onerror=()=>reject(req.error);
  });
}
function flushSession(){
  clearTimeout(saveTimer);saveTimer=0;
  if(!sessionReady)return;
  try{
    const count=batchView?.count??-1;
    if(workspaceDirty||sim.setup!==lastSetup||draft!==lastDraft||count!==lastBatchCount){
      const text=JSON.stringify(captureWorkspace());
      if(text!==workspaceText){workspaceText=text;workspaceId=uniqueMemoryId();}
      workspaceDirty=false;lastSetup=sim.setup;lastDraft=draft;lastBatchCount=count;
    }
    const state=sessionState(),head=JSON.stringify(state);
    if(state.region)saveRegion(state);
    if(head===lastSessionText)return;
    lastSessionText=head;
    const inline='{"state":'+head+',"content":'+workspaceText+'}';
    // Small sessions can be written synchronously even during pagehide.
    if(workspaceText.length<=160000&&putWebState(inline))return;
    if(archivedId===state.body&&putWebState(JSON.stringify({state})))return;
    const inlineSaved=archivedId!==state.body&&putWebState(inline);
    if(archivePending===state.body)return;
    archivePending=state.body;
    writeArchive(state,workspaceText).then(()=>{
      if(archivePending===state.body)archivePending=null;
      if(workspaceId!==state.body)return;
      archivedId=state.body;
      // Keep the most recent playhead, including any movement during the write.
      const latest=sessionState();
      if(!putWebState(JSON.stringify({state:latest}))&&JSON.stringify(latest)!==head){
        lastSessionText='';queueSessionSave();
      }
    }).catch(()=>{
      if(archivePending===state.body)archivePending=null;
      if(!inlineSaved){lastSessionText='';$('memory-note').hidden=false;}
    });
  }catch{$('memory-note').hidden=false;lastSessionText='';}
}
function queueSessionSave(){
  if(sessionReady&&!saveTimer)saveTimer=setTimeout(flushSession,300);
}

function restoreWorkspace(content,activeId){
  let scene=activeId;
  for(const raw of content.scenes||[]){
    if(!raw||typeof raw.id!=='string'||packagedScenes.has(raw.id))continue;
    let id=raw.id;
    if(/^saved-[a-z0-9-]+$/.test(id)){
      if(id!==activeId||JSON.stringify(library.get(id))===JSON.stringify(raw.spec))continue;
      id=scene='unsaved-shelf';
    }else if(!['working','batchrun','turned','unsaved-shelf','custom','edited','seedrun','maprun'].includes(id))continue;
    if(raw.spec){
      const compiled=compileSpec(checkSpec(raw.spec),id);
      Object.assign(compiled,{marks:raw.marks,bookmark:raw.bookmark,label:raw.label,description:raw.description,detachedFrom:raw.detachedFrom});
      presets[id]=compiled;
    }else presets[id]={...raw,id};
    addUserOption(id);
    if(id==='unsaved-shelf')Array.from($('scene').options).find(o=>o.value===id).text='未保存 · '+presets[id].title;
  }
  for(const [source,entry] of content.drafts||[]){
    const key=source===activeId?scene:source;
    if(!Object.hasOwn(presets,key)||!entry?.spec)continue;
    if(!library.has(entry.id))entry.id=null;
    for(const part of ['start','live'])if(entry.origins?.[part]&&!library.has(entry.origins[part].id))entry.origins[part].id=null;
    draftCache.set(key,entry);
  }
  return scene;
}
function restoreEditor(editor,content,modal,source){
  const entry=draftCache.get(source);
  if(!editor||!entry)return;
  openSource=source;savedDraftId=entry.id;stageDraft(entry.spec,entry.layer);
  if(entry.origins)originShelf=entry.origins;
  resetBatchData();
  const history=rows=>(rows||[]).map(r=>({...r,diff:new Map(r.diff)}));
  undoStack=history(content.undo);redoStack=history(content.redo);
  if(draft.materials.some(m=>m.id===editor.ink))brushInk=editor.ink;
  if(Object.hasOwn(toolNames,editor.tool))brushMode=editor.tool;
  if(Number.isInteger(editor.height))editY=editor.height;
  agentIndex=limit(editor.agent||0,0,draft.agents.length-1);
  stateIndex=limit(editor.table||0,0,draft.tables.length-1);
  restoreNumbers(editorCam,editor.camera,['x','z','scale']);
  const panel=['board','rules','agents','batch','library'].includes(editor.panel)?editor.panel:'board';
  if(modal==='studio'){
    openWorkshop(panel,true);returnPlay=!!editor.resume;
    for(const id of Object.keys(editorFields()))if(typeof editor.fields?.[id]==='string')$(id).value=editor.fields[id];
    studio.querySelector('.image-tools').open=!!editor.imagesOpen;
    $('wb-'+panel).scrollTop=editor.panelScroll||0;studio.scrollTop=editor.scroll||0;queueBoard();
  }
  if(content.batch){
    batchView=content.batch;batchChosen=limit(editor.batchChosen||0,0,batchView.total-1);
    $('batch-index').max=batchView.total-1;$('batch-index').value=batchChosen;
    $('batch-progress').textContent=editor.batchLabel||'';
    if(editor.batchPlaying&&batchView.count<batchView.total)continueBatch();else reflectBatch();
  }
}
function restoreSceneOpening(saved){
  const s=sim.setup,last=sim.lastTick;
  const validTick=Number.isInteger(saved?.tick)&&saved.tick>=0&&saved.tick<=last;
  sceneOpening.tick=validTick?saved.tick:packagedScenes.has(s.id)?s.bookmark:0;
  if(Number.isSafeInteger(saved?.maxTick)&&saved.maxTick>0&&saved.maxTick>=sceneOpening.tick)sceneOpening.maxTick=saved.maxTick;
  if(s.kind==='seeds')sceneOpening.seed=Number.isInteger(saved?.seed)?limit(saved.seed,0,65535):0;
  if(s.kind==='atlas'){
    const p=saved?.pair;
    sceneOpening.pair=p&&Number.isInteger(p.x)&&Number.isInteger(p.z)&&Math.max(Math.abs(p.x),Math.abs(p.z))<=s.range?{x:p.x,z:p.z}:{...defaultPair};
  }
}
function restoreSession({state,content,region},link){
  const id=restoreWorkspace(content,state.scene);
  selectedSeed=limit(state.seed||0,0,65535);
  if(Number.isInteger(state.pair?.x)&&Number.isInteger(state.pair?.z))selectedPair=state.pair;
  showParity=!!state.parity;highlightPeriod=state.highlight!==false;
  const filmState=state.film||{};
  if(['zh','en','off'].includes(filmState.language))$('film-lang').value=filmState.language;
  if(link&&link!==id){
    setPlaybackSpeed(state.cycle?state.returnSpeed:state.speed);
    openLinkedExperiment();
    return true;
  }
  if(!Object.hasOwn(presets,id))return false;
  addUserOption(id);chooseScene(id);restoreSceneOpening(state.opening);
  if(region&&!sim.volume&&sim.birds.length===1&&!sim.chart&&!sim.setup.plot){
    try{sim.useRegionArchive(region);}catch{}
  }
  seekTo(state.tick);
  restoreNumbers(sim.bounds,state.bounds,Object.keys(sim.bounds));
  $('timeline').max=Math.min(maxSimulationTick,Math.max(Number($('timeline').max),state.maxTick||0));
  playSign=state.sign===-1?-1:1;setPlaybackSpeed(state.speed);
  if(sim.setup.verifiedPeriod&&state.cycle===sim.setup.verifiedPeriod){
    demoEnd=state.cycle;speedBeforeDemo=state.returnSpeed;
  }
  playing=!!state.playing&&!state.modal;
  setView(state.view==='overhead'?'overhead':'follow');
  restoreNumbers(camera,state.camera,cameraKeys);restoreNumbers(atlas,state.atlas,mapCameraKeys);
  restoreEditor(state.editor,content,state.modal,state.editor?.source===state.scene?id:state.editor?.source);
  if(content.removed&&!library.has(content.removed.id)){
    lastRemoval={id:content.removed.id,spec:content.removed.spec,editor:content.removed.sameDraft?draft:null};
    if(studio.open&&panelName==='library')renderLibrary();
  }
  if(state.modal==='rules'){
    ruleTable();['offset-x','offset-z','direction','rule-word'].forEach((key,i)=>$(key).value=state.rules.values[i]);
    resumeOnClose=!!state.rules.resume;dialog.showModal();
  }else if(state.modal==='film'){
    filmReturnPlay=!!filmState.resume;film.showModal();jumpFilm(filmState.time||0);
    player.volume=filmState.volume??1;player.muted=!!filmState.muted;player.playbackRate=filmState.rate||1;
    if(filmState.playing)player.play().catch(()=>{});
  }
  lastUiTick=-1;camera.snap=true;syncControls();invalidate();
  if(state.scroll)requestAnimationFrame(()=>window.scrollTo(0,state.scroll));
  return true;
}
async function startSessionMemory(){
  history.scrollRestoration='manual';
  let record;
  try{
    const tab=reloadTab?sessionStorage.getItem(sessionKey):null;
    record=JSON.parse(tab||localStorage.getItem(sessionKey)||'null');
  }catch{}
  const requested=location.hash.slice(1),explicit=packagedScenes.has(requested);
  try{
    if(!record){
      if(explicit)openLinkedExperiment();
      record=await readArchive(null);
      if(!record)return;
    }
    if(record?.state?.v===1){
      if(!record.content)record=await readArchive(record.state);
      if(record?.state?.region&&(!explicit||requested===record.state.scene)){
        try{record.region=await readRegion(record.state);}catch{}
      }
      if(record?.content&&restoreSession(record,explicit?requested:null))return;
    }
    if(explicit)openLinkedExperiment();
  }catch{
    if(studio.open)studio.close();if(dialog.open)dialog.close();if(film.open)film.close();
    chooseScene(explicit?requested:'highway',!explicit);
  }finally{
    sessionReady=true;updateResetTitle();$('scene-reset').disabled=false;
  }
}
for(const type of ['click','input','change','keyup','pointerup','wheel','scroll','close']){
  document.addEventListener(type,e=>{
    if(e.target instanceof Node&&studio.contains(e.target)&&!['scroll','wheel'].includes(type))workspaceDirty=true;
    queueSessionSave();
  },{capture:true,passive:true});
}
window.addEventListener('storage',e=>{if(e.key===shelfKey||e.key===null){workspaceDirty=true;queueSessionSave();}});
window.addEventListener('pagehide',flushSession);
window.addEventListener('beforeunload',flushSession);
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushSession();});
setInterval(()=>{if(!document.hidden)flushSession();},2000);

$('scene').addEventListener('change',e=>{
  const id=e.target.value;chooseScene(id,!['highway','solo','neighbors','custom','seedrun','maprun','edited'].includes(id));
});
speedPreset.addEventListener('change',()=>setPlaybackSpeed(Number(speedPreset.value)));
speedSlider.setAttribute('aria-valuemin',speedNumber.min);
speedSlider.setAttribute('aria-valuemax',speedNumber.max);
speedSlider.addEventListener('input',()=>setPlaybackSpeed(minSpeed*Math.exp(speedSlider.valueAsNumber*logSpeedSpan)));
speedSlider.addEventListener('keydown',e=>{
  if(e.key==='Home'||e.key==='End'){
    e.preventDefault();setPlaybackSpeed(e.key==='Home'?minSpeed:maxSpeed);return;
  }
  const offset={ArrowUp:1,ArrowRight:1,ArrowDown:-1,ArrowLeft:-1}[e.key];
  if(offset){e.preventDefault();setPlaybackSpeed(speed+offset);}
});
speedNumber.addEventListener('input',()=>{
  if(speedNumber.validity.valid)setPlaybackSpeed(speedNumber.valueAsNumber);
});
function commitSpeedNumber(){
  const value=speedNumber.valueAsNumber;
  setPlaybackSpeed(Number.isFinite(value)?value:speed);
  speedNumber.value=String(speed);
}
speedNumber.addEventListener('change',commitSpeedNumber);
speedNumber.addEventListener('blur',commitSpeedNumber);
speedNumber.addEventListener('keydown',e=>{
  if(e.key==='Enter'){e.preventDefault();commitSpeedNumber();}
});
setPlaybackSpeed(speed);
$('play').addEventListener('click',togglePlay);
$('step').addEventListener('click',()=>singleStep());
$('reverse-play').addEventListener('click',()=>{
  if(seekTarget!==null)return;
  if(!sim.tick&&playSign>0){announce('已经在起点');return;}
  const sign=-playSign;stop();playSign=sign;togglePlay();
});
$('back-step').addEventListener('click',()=>singleStep(-1));
$('restart').addEventListener('click',()=>{playSign=1;restoreCamera();seekTo(0);announce('已回到起点');});
$('scene-reset').addEventListener('click',resetScene);
$('landmark').addEventListener('click',()=>jumpMark(sim.setup.bookmark,sim.setup.label));
$('highlight-cycle').addEventListener('click',()=>{highlightPeriod=!highlightPeriod;syncTools();updateRuleLegend($('legend'),sim.setup);invalidate();});
$('timeline').addEventListener('input',e=>seekTo(Number(e.target.value)));
$('jump-form').addEventListener('submit',e=>{e.preventDefault();if($('jump-number').reportValidity())seekTo($('jump-number').valueAsNumber);});
$('long-jumps').addEventListener('click',e=>{
  const b=e.target.closest('button[data-tick]');if(!b)return;
  restoreCamera();setView('overhead');seekTo(Number(b.dataset.tick));
});
$('follow').addEventListener('click',()=>setView('follow'));
$('overhead').addEventListener('click',()=>setView('overhead'));
$('home-view').addEventListener('click',()=>{restoreCamera();invalidate();});
function shiftVolume(right,up){
  const sy=Math.sin(camera.yaw),cy=Math.cos(camera.yaw),sp=Math.sin(camera.pitch);
  camera.panX+=right*cy-up*sy*sp;camera.panZ-=right*sy+up*cy*sp;camera.panY=(camera.panY||0)+up*Math.cos(camera.pitch);
}
function zoom(amount,px,py){
  const rect=canvas.getBoundingClientRect(),x=px===undefined?0:px-rect.left-width*.5,y=py===undefined?0:py-rect.top-height*(sim.volume?.5:.53);
  if(!sim.chart&&(view==='follow'||sim.volume)){
    const overview=sim.volume&&view==='overhead',old=camera.zoom;
    camera.zoom=limit(old*amount,overview?Math.min(.22,2*old/Math.max(2,camera.distance)):.22,12);
    if(overview){const unit=camera.distance*(1-camera.zoom/old)*2*halfFov/height;shiftVolume(x*unit,-y*unit);}
    camera.snap=true;
  }else if(sim.chart)atlas.zoom=limit(atlas.zoom/amount,.32,32);
  else{
    const base=atlas.baseScale||1,old=atlas.zoom;
    atlas.zoom=limit(old/amount,.32,Math.max(32,64/base));
    const delta=(1/old-1/atlas.zoom)/base;atlas.panX+=x*delta;atlas.panZ+=y*delta;
  }
  invalidate();
}
$('zoom-out').addEventListener('click',()=>zoom(1.24));$('zoom-in').addEventListener('click',()=>zoom(1/1.24));
canvas.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(limit(e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?height:1),-320,320)*.0014),e.clientX,e.clientY);},{passive:false});
const pointers=new Map();
function fingerDistance(){const a=[...pointers.values()];return a.length<2?0:Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);}
canvas.addEventListener('pointerdown',e=>{
  if(e.button!==0&&e.button!==2)return;
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,moved:false,pan:e.shiftKey||e.button===2});
  if(pointers.size>1)for(const p of pointers.values())p.moved=true;
  canvas.setPointerCapture(e.pointerId);canvas.classList.add('dragging');
});
canvas.addEventListener('pointermove',e=>{
  const old=pointers.get(e.pointerId);if(!old)return;
  const before=fingerDistance(),mx=e.clientX-old.x,my=e.clientY-old.y;
  old.x=e.clientX;old.y=e.clientY;old.moved||=Math.hypot(old.x-old.startX,old.y-old.startY)>4;
  if(pointers.size>1){
    const after=fingerDistance(),[a,b]=pointers.values();
    if(before>2&&after>2)zoom(before/after,(a.x+b.x)/2,(a.y+b.y)/2);return;
  }
  if(sim.chart||(!sim.volume&&view==='overhead')){atlas.panX-=mx/atlas.scale;atlas.panZ-=my/atlas.scale;}
  else if(old.pan){
    const unit=2*camera.distance*halfFov/height,depthPan=my*unit/Math.max(.28,Math.sin(camera.pitch));
    if(sim.volume)shiftVolume(-mx*unit,my*unit);
    else{camera.panX-=mx*unit*Math.cos(camera.yaw)+depthPan*Math.sin(camera.yaw);
      camera.panZ+=mx*unit*Math.sin(camera.yaw)-depthPan*Math.cos(camera.yaw);}
  }else{camera.yaw-=mx*.006;camera.pitch=limit(camera.pitch+my*.0045,.12,1.48);}
  camera.snap=true;invalidate();
});
function release(e){
  const p=pointers.get(e.pointerId);
  if(p&&sim.chart&&!p.moved&&e.type==='pointerup')inspectChart(e.clientX,e.clientY);
  pointers.delete(e.pointerId);if(!pointers.size)canvas.classList.remove('dragging');
}
canvas.addEventListener('pointerup',release);canvas.addEventListener('pointercancel',release);canvas.addEventListener('lostpointercapture',release);
canvas.addEventListener('contextmenu',e=>e.preventDefault());
$('rules').addEventListener('click',()=>{resumeOnClose=playing;stop();ruleTable();syncControls();invalidate();dialog.showModal();});
$('close-dialog').addEventListener('click',()=>dialog.close());
$('cancel-dialog').addEventListener('click',()=>dialog.close());
dialog.addEventListener('close',()=>{if(resumeOnClose){resumeOnClose=false;togglePlay();}});
$('custom').addEventListener('submit',e=>{
  e.preventDefault();const x=$('offset-x').valueAsNumber,z=$('offset-z').valueAsNumber,d=Number($('direction').value);
  if(!$('custom').reportValidity()||!Number.isInteger(x)||!Number.isInteger(z))return;
  let name=d===0&&x===18&&z===3?'highway':d===0&&x===1&&!z?'neighbors':'custom';
  if(name==='custom'){
    presets.custom={...presets.highway,id:'custom',title:'自定义双鸡',birds:[[0,0,0,1],[x,z,d,2]],marks:[[1000,'千步轨迹'],[12000,'继续行走']],
      bookmark:1000,label:'千步轨迹',description:'橙鸡从原点朝北出发。蓝鸡从 ('+x+', '+z+') 朝'+['北','东','南','西'][d]+'出发。'};addUserOption(name);
  }
  resumeOnClose=false;chooseScene(name);dialog.close();
});
$('rule-edit').addEventListener('submit',e=>{
  e.preventDefault();const input=$('rule-word'),word=input.value.trim().toUpperCase(),s=sim.setup;
  const allowed=s.kind==='volume'?/^[RLDUS]{2,12}$/:s.kind==='machine'?/^[RLS]{4}$/:/^[RLS]{2,12}$/;
  input.setCustomValidity(allowed.test(word)?'':'请按提示输入方向字母和长度。');
  if(!input.reportValidity())return;
  const key='edited';
  const colours=s.kind==='cycle'&&word.length===s.rule.length?s.colours:undefined;
  presets[key]={...s,id:key,baseId:s.baseId||s.id,rule:word,colours,title:'自定义'+(s.kind==='volume'?'空间规则':s.kind==='machine'?'双表规则':'平面规则'),description:'按照你输入的 '+word+' 运行。',
    marks:[[100,'前一百步'],[10000,'万步轨迹'],[50000,'扩展轨迹']],bookmark:10000,label:'万步轨迹'};
  addUserOption(key);resumeOnClose=false;chooseScene(key);dialog.close();
});
$('rule-word').addEventListener('input',e=>e.target.setCustomValidity(''));
for(let i=0;i<16;i++){
  const b=buttonText('',()=>{selectedSeed^=1<<i;syncTools();invalidate();},'seed-cell');
  b.setAttribute('aria-label','第 '+((i>>2)+1)+' 行第 '+((i%4)+1)+' 列');
  if(i===10)b.classList.add('origin-cell');$('seed-grid').append(b);
}
$('seed-number').addEventListener('input',e=>{const n=e.target.valueAsNumber;if(Number.isInteger(n)&&n>=0&&n<=65535){selectedSeed=n;syncTools();invalidate();}});
$('slowest').addEventListener('click',()=>{selectedSeed=slowestMask;syncTools();invalidate();});
$('empty-seed').addEventListener('click',()=>{selectedSeed=0;syncTools();invalidate();});
$('run-seed').addEventListener('click',makeSeedRun);
for(const id of ['map-x','map-z'])$(id).addEventListener('input',()=>{
  const x=$('map-x').valueAsNumber,z=$('map-z').valueAsNumber;
  if(Number.isInteger(x)&&Number.isInteger(z)&&Math.max(Math.abs(x),Math.abs(z))<=sim.setup.range){selectedPair={x,z};syncTools();invalidate();}
});
$('map-range').addEventListener('change',e=>openPairMap(Number(e.target.value)));
$('parity').addEventListener('change',e=>{showParity=e.target.checked;syncTools();invalidate();});
$('run-pair').addEventListener('click',makePairRun);
$('map-record').addEventListener('click',()=>openPairMap(mapRadius,16,17));
$('map-long-loop').addEventListener('click',()=>{const [x,z]=presets.longest.birds[1];openPairMap(wideRadius,x,z);});
$('loop-mirror').addEventListener('click',()=>{
  const id=sceneName==='longest'?'longestMirror':'longest';addUserOption(id);chooseScene(id);
});
$('loop-demo').addEventListener('click',()=>{
  seekTo(0);playSign=1;restoreCamera();setView(sim.setup.presentation);
  speedBeforeDemo=speed;setPlaybackSpeed(30000);
  demoEnd=sim.setup.verifiedPeriod;togglePlay();
});
$('source-map').addEventListener('click',()=>{
  if(sceneName==='seedrun')chooseScene('seeds');
  else{const [x,z]=sim.setup.birds[1];openPairMap(Math.max(Math.abs(x),Math.abs(z))<=mapRadius?mapRadius:wideRadius,x,z);}
});
$('fullscreen').addEventListener('click',async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await $('app').requestFullscreen();}
  catch{announce('当前浏览器窗口不支持全屏');}
});
document.addEventListener('fullscreenchange',()=>{
  const full=!!document.fullscreenElement,b=$('fullscreen');b.title=full?'退出全屏':'进入全屏';b.setAttribute('aria-label',b.title);
  paintIcon(b.querySelector('[data-icon]'),full?'collapse':'expand');resizeScene();invalidate();
});
document.addEventListener('keydown',e=>{
  if(dialog.open||studio.open||film.open||e.altKey||e.ctrlKey||e.metaKey)return;
  const tag=e.target.tagName;
  if(['INPUT','SELECT','TEXTAREA'].includes(tag)||(tag==='BUTTON'&&e.code==='Space'))return;
  if(e.code==='Space'){e.preventDefault();if(!e.repeat)togglePlay();}
  else if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();singleStep(e.key==='ArrowLeft'?-1:1);}
  else if(e.key.toLowerCase()==='v'&&!sim.chart)setView(view==='follow'?'overhead':'follow');
});
document.addEventListener('visibilitychange',()=>{lastFrame=0;});
populateScenes();readShelf();resizeScene();syncPresetUI();setView('follow');syncControls();invalidate();
function openLinkedExperiment(){
  const id=location.hash.slice(1);
  if(packagedScenes.has(id)){addUserOption(id);chooseScene(id);}
}
window.addEventListener('hashchange',openLinkedExperiment);
startSessionMemory();
new ResizeObserver(()=>{resizeScene();camera.snap=true;invalidate();}).observe(canvas);
