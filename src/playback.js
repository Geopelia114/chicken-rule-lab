'use strict';

function unpack24(encoded){
  const data=atob(encoded),out=new Uint32Array(data.length/3);
  for(let i=0,j=0;i<out.length;i++,j+=3)out[i]=data.charCodeAt(j)|(data.charCodeAt(j+1)<<8)|(data.charCodeAt(j+2)<<16);
  return out;
}
const onsets=unpack24(seedOnsetTable),widePairResults=unpack24(pairResultTable);
const sortedOnsets=Uint32Array.from(onsets).sort();
let slowestMask=0;
for(let i=1;i<onsets.length;i++)if(onsets[i]>onsets[slowestMask])slowestMask=i;
const surveyImage=document.createElement('canvas'),surveyBrush=surveyImage.getContext('2d');
const defaultPair={x:18,z:3};
let chartRect=null,selectedSeed=0,selectedPair={...defaultPair},showParity=false,chartKey='',surveyStats='';
const mapRadius=30,wideRadius=40,mapSize=2*mapRadius+1,wideSize=2*wideRadius+1,roadCode=1,diamondCode=2;
function resultAt(x,z){
  if(Math.max(Math.abs(x),Math.abs(z))>wideRadius)return 0;
  return widePairResults[(z+wideRadius)*wideSize+x+wideRadius];
}
const pairResults=Uint32Array.from({length:mapSize*mapSize},(_,i)=>resultAt(i%mapSize-mapRadius,Math.floor(i/mapSize)-mapRadius));
function mapCounts(values){
  let cycles=0,roads=0,diamonds=0;
  for(const n of values){if(n>2)cycles++;else if(n===roadCode)roads++;else if(n===diamondCode)diamonds++;}
  return format(cycles)+' 组拆完并循环，'+format(roads)+' 组观察到长路，'+format(diamonds)+' 组画出扩张的菱形。';
}
const countSummaries={30:mapCounts(pairResults),40:mapCounts(widePairResults)};
function openPairMap(radius,x=selectedPair.x,z=selectedPair.z){
  const expanded=radius===wideRadius,id=expanded?'widepairmap':'pairmap';
  selectedPair=Math.max(Math.abs(x),Math.abs(z))<=radius?{x,z}:{x:16,z:17};
  if(expanded)addUserOption(id);
  chooseScene(id,true);
}
function pairKind(code){return code===0?'第一只鸡的起点':code===roadCode?'持续修路':code===diamondCode?'扩张菱形':'拆完并循环';}
function upperBound(values,target){
  let lo=0,hi=values.length;
  while(lo<hi){const m=(lo+hi)>>1;if(values[m]<=target)lo=m+1;else hi=m;}
  return lo;
}
function drawSurvey(){
  const isSeed=sim.setup.kind==='seeds',radius=sim.setup.range,side=isSeed?256:2*radius+1;
  const values=radius===wideRadius?widePairResults:pairResults;
  const size=Math.min(width*.85,height*.78)*atlas.zoom;
  const x=(width-size)/2-atlas.panX*size/side,y=(height-size)/2+height*.016-atlas.panZ*size/side;
  chartRect={x,y,size,side};atlas.scale=size/side;
  const k=[sceneName,sim.tick,showParity].join('/');
  if(k!==chartKey){
    chartKey=k;surveyImage.width=surveyImage.height=side;
    const img=surveyBrush.createImageData(side,side),pix=new Uint32Array(img.data.buffer);
    const pending=pack(124,131,111),gold=pack(251,198,68),cyan=pack(77,211,226),gray=pack(60,69,73),pink=pack(229,108,193),red=pack(211,85,76),origin=pack(121,152,87),grass=pack(73,114,65);
    let revealed=0;
    for(let i=0;i<pix.length;i++){
      if(isSeed){pix[i]=onsets[i]<=sim.tick?gold:pending;continue;}
      const ex=i%side-radius,sz=Math.floor(i/side)-radius,n=values[i];
      if(Math.max(Math.abs(ex),Math.abs(sz))>sim.tick){pix[i]=grass;continue;}
      if(n)revealed++;
      if(!n)pix[i]=origin;
      else if(showParity&&(ex+sz)%2===0)pix[i]=red;
      else pix[i]=n===roadCode?gray:n===diamondCode?pink:cyan;
    }
    surveyBrush.putImageData(img,0,0);
    surveyStats=isSeed?format(upperBound(sortedOnsets,sim.tick))+' / 65,536 种进入长路':format(revealed)+' / '+format(side*side-1)+' 个起点';
  }
  brush.fillStyle='#4b7642';brush.fillRect(0,0,width,height);
  const bg=brush.createRadialGradient(width*.46,height*.36,0,width*.5,height*.5,Math.max(width,height)*.65);
  bg.addColorStop(0,'#648a4d');bg.addColorStop(1,'#3e633b');brush.fillStyle=bg;brush.fillRect(0,0,width,height);
  brush.save();brush.imageSmoothingEnabled=false;
  brush.shadowColor='#20362575';brush.shadowBlur=16;brush.shadowOffsetY=5;
  brush.drawImage(surveyImage,x,y,size,size);brush.shadowColor='transparent';brush.shadowBlur=0;brush.shadowOffsetY=0;
  const px=size/side;
  function mark(col,row,large){
    const a=x+col*px,b=y+row*px;
    brush.strokeStyle='#202a28';brush.lineWidth=large?4:3;brush.strokeRect(a-1,b-1,px+2,px+2);
    brush.strokeStyle='#fff3c9';brush.lineWidth=1.5;brush.strokeRect(a-1,b-1,px+2,px+2);
  }
  if(isSeed)mark(selectedSeed%256,selectedSeed>>8,false);
  else{
    if(radius===wideRadius){
      const pad=(radius-mapRadius)*px;
      brush.save();brush.strokeStyle='#f6e6bb';brush.lineWidth=1.5;brush.setLineDash([5,4]);
      brush.strokeRect(x+pad,y+pad,mapSize*px,mapSize*px);brush.restore();
    }
    if(sim.tick>=Math.max(Math.abs(selectedPair.x),Math.abs(selectedPair.z)))mark(selectedPair.x+radius,selectedPair.z+radius,true);
    const s=limit(px*1.2,5,20);
    brush.drawImage($('logo'),x+(radius+.5)*px-s/2,y+(radius+.5)*px-s/2,s,s);
  }
  brush.restore();
}
function inspectChart(clientX,clientY){
  if(!chartRect)return;
  const box=canvas.getBoundingClientRect(),r=chartRect;
  const x=Math.floor((clientX-box.left-r.x)/r.size*r.side),y=Math.floor((clientY-box.top-r.y)/r.size*r.side);
  if(x<0||y<0||x>=r.side||y>=r.side)return;
  if(sim.setup.kind==='seeds')selectedSeed=y*256+x;
  else{
    const a=x-sim.setup.range,b=y-sim.setup.range;
    if(Math.max(Math.abs(a),Math.abs(b))>sim.tick)return;
    selectedPair={x:a,z:b};
  }
  syncTools();invalidate();
}
function makeSeedRun(){
  const onset=onsets[selectedSeed];
  presets.seedrun={...presets.solo,id:'seedrun',chapter:3,time:'4:43',title:'涂色地面的单鸡',mask:selectedSeed,
    description:'从下方选定的 4×4 地面出发。编号 '+format(selectedSeed)+' 在第 '+format(onset)+' 步进入重复的长路。',
    marks:[[0,'查看涂色'],[onset,'进入长路'],[onset+104,'一个周期'],[onset+2400,'展开长路']],bookmark:onset+2400,label:'展开长路'};
  addUserOption('seedrun');chooseScene('seedrun');setView('overhead');
}
function makePairRun(){
  const {x,z}=selectedPair,n=resultAt(x,z);
  if(!n)return;
  const mirror=presets.longestMirror;
  if(x===mirror.birds[1][0]&&z===mirror.birds[1][1]){addUserOption(mirror.id);chooseScene(mirror.id,true);return;}
  const existing=filmScenes.find(key=>{
    const b=presets[key].birds[1];return !['opening','shared'].includes(key)&&b&&b[0]===x&&b[1]===z;
  });
  if(existing){chooseScene(existing,true);return;}
  const marks=n>2?[[n/4,'迎面相遇'],[n/2,'草地复原'],[n,'完整周期']]:[[1245,'早期轨迹'],[12632,'成形'],[50000,'后续轨迹']];
  // In a few short cycles the ground is also empty before the halfway point.
  presets.maprun={...presets.highway,id:'maprun',chapter:5,time:'7:49',title:'图谱所选起点',birds:twin(x,z),
    description:'蓝鸡起点为 ('+x+', '+z+')，与橙鸡同向朝北。本次枚举观测到的结局是'+pairKind(n)+'。',
    marks,bookmark:marks[0][0],label:marks[0][1],presentation:'overhead'};
  addUserOption('maprun');chooseScene('maprun',true);
}

const speedPreset=$('speed'),speedSlider=$('speed-slider'),speedNumber=$('speed-number');
const minSpeed=Number(speedNumber.min),maxSpeed=Number(speedNumber.max);
const logSpeedSpan=Math.log(maxSpeed/minSpeed);
const defaultSpeed=Number(speedPreset.querySelector('option[selected]').value);
let playing=false,speed=defaultSpeed,remainder=0,frameId=0,lastFrame=0,seekTarget=null,manualStart=null,playSign=1,resumeOnClose=false;
let demoEnd=null,speedBeforeDemo=speed;
let sceneOpening=captureSceneOpening();
let lastUiTick=-1,statusKey='',infoKey='';
let lastPaint=0,rateSampleTime=0,rateSampleTick=0,seekFrom=0;
let memoryPause=null,lastMemoryCheck=0;
const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
const dialog=$('settings');
function announce(s){$('announcement').textContent=s;}
function invalidate(){needsRender=true;if(!frameId)frameId=requestAnimationFrame(frame);}
function clearRateSample(){rateSampleTime=0;$('actual-rate').hidden=true;}
function showMeasuredRate(now){
  if(speed<1200000||sim.chart)return;
  if(rateSampleTime&&now-rateSampleTime<350)return;
  if(rateSampleTime){
    const actual=Math.round(1000*Math.abs(sim.tick-rateSampleTick)/(now-rateSampleTime));
    $('actual-rate').textContent='实跑 '+format(actual)+' 步/秒';$('actual-rate').hidden=false;
  }
  rateSampleTick=sim.tick;rateSampleTime=now;
}
function setPlaybackSpeed(value){
  if(!Number.isFinite(value))return;
  const next=limit(Math.round(value),minSpeed,maxSpeed);
  if(next!==speed){
    if(demoEnd!==null)speedBeforeDemo=next;
    speed=next;remainder=0;clearRateSample();
    if(playing)lastFrame=performance.now();
    syncPoseStarts();invalidate();
  }
  speedPreset.value=String(speed);
  if(speedPreset.selectedIndex===-1)speedPreset.value='custom';
  if(speedNumber.valueAsNumber!==speed)speedNumber.value=String(speed);
  const position=Math.log(speed/minSpeed)/logSpeedSpan;
  speedSlider.value=String(position);
  speedSlider.style.setProperty('--progress',100*position+'%');
  speedSlider.setAttribute('aria-valuenow',String(speed));
  speedSlider.setAttribute('aria-valuetext',format(speed)+' 步/秒');
}
function buttonText(label,action,cls='chip'){
  const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=label;b.addEventListener('click',action);return b;
}
function swatch(parent,colour,text){
  const item=document.createElement('span'),dot=document.createElement('i');
  item.className='legend-item';dot.className='swatch';dot.style.background=colour;item.append(dot,document.createTextNode(text));parent.append(item);
}
function addUserOption(id){
  if(!$('scene').querySelector('option[value="'+id+'"]'))$('scene').add(new Option(presets[id].title,id));
}
function populateScenes(){
  const select=$('scene');select.replaceChildren();
  chapterNames.forEach((name,c)=>{
    const group=document.createElement('optgroup');group.label=name;
    for(const key of filmScenes)if(presets[key].chapter===c)group.append(new Option(presets[key].title,key));
    select.append(group);
    const b=buttonText(name,()=>chooseScene(filmScenes.find(id=>presets[id].chapter===c),true),'chapter');
    b.dataset.chapter=c;$('chapter-tabs').append(b);
  });
}
function updateRuleLegend(parent,s){
  parent.replaceChildren();
  if(s.spec){for(const m of s.spec.materials)swatch(parent,m.hex,m.name);return;}
  if(s.plot){swatch(parent,materialCSS[3],'目标笔画');return;}
  if(s.kind==='seeds'){swatch(parent,'#fbc644','已进入长路');swatch(parent,'#7c836f','仍在演化');return;}
  if(s.kind==='atlas'){swatch(parent,'#4dd3e2','拆完');swatch(parent,'#59636a','修路');swatch(parent,'#e56cc1','菱形');if(showParity)swatch(parent,'#d3554c','与原点同色');return;}
  if(s.kind==='machine'){swatch(parent,materialCSS[s.inks[0]],'A 表写入');swatch(parent,materialCSS[s.inks[1]],'B 表写入');return;}
  if(s.kind==='binary'){
    if(s.birds.length===2){swatch(parent,materialCSS[1],'橙鸡的羊毛');swatch(parent,materialCSS[2],'蓝鸡的羊毛');}
    else{swatch(parent,materialCSS[0],'草地右转');swatch(parent,materialCSS[3],'白色左转');}
    if(highlightPeriod&&(s.id==='solo'||s.id==='reverse'))swatch(parent,materialCSS[7],'首个 104 步周期');
    return;
  }
  (s.colours||palette.slice(0,s.rule.length)).forEach((m,i)=>swatch(parent,materialCSS[m],s.rule[i]));
}
function ruleTable(){
  const s=sim.setup,content=$('rule-content');content.replaceChildren();
  const row=(a,b)=>{const line=document.createElement('div'),key=document.createElement('strong'),v=document.createElement('span');line.className='rule';key.textContent=a;v.textContent=b;line.append(key,v);content.append(line);};
  if(s.plot){row('目标图','鸡沿像素图行走，在有笔画的格子写入对应颜色。可在工作台编辑字形、顺序和绘制时长。');}
  else if(s.transitions){
    for(const t of s.spec.tables)for(const m of s.spec.materials){const a=t.rows[m.id],ink=a.ink===-1?'个体用色':a.ink===-2?'原色':s.spec.materials.find(k=>k.id===a.ink).name;
      row(t.name+' · '+m.name,turnNames[a.turn]+'，写入'+ink+'，切到 '+s.spec.tables[a.state].name+'，走 '+a.stride+' 格。');}
  }else if(s.kind==='machine'){
    for(let i=0;i<4;i++){const state=i>>1,marked=i&1;
      const ink=(s.writes||spiralWrites)[i]?'写入'+materialNames[s.inks[state]]+'色':marked?'擦成草地':'保留草地';
      row((state?'B':'A')+' · '+(marked?'有色':'草地'),turnNames[s.rule[i]]+'，'+ink+'，'+(i===3?'切到 A':state?'保持 B':'切到 B'));}
  }else if(s.kind==='cycle'||s.kind==='volume'){
    const colours=s.colours||palette.slice(0,s.rule.length);
    colours.forEach((m,i)=>{const next=colours[(i+1)%colours.length];const name=n=>n===0&&s.kind==='volume'?'空气':materialNames[n];row(name(m),turnNames[s.rule[i]]+'，改为'+name(next)+'，再前进一格。');});
  }else if(s.kind==='atlas'){
    row('蓝色格','两只鸡最终拆掉全部羊毛，随后重复。');row('灰色格','观测到持续延伸的道路。');row('粉色格','两只鸡围出不断扩大的菱形。');
    row('红色覆盖','标出和第一只鸡同属棋盘一种颜色的位置。');row('范围','东、西、南、北各 '+s.range+' 格，中心留给第一只鸡。');
  }else{
    row('草地','右转 90°，铺上羊毛，再向前走一格。');
    row('任意羊毛','左转 90°，把脚下恢复成草地，再向前走一格。');
    if(s.birds.length===2)row('共同地面','每一步两只鸡各走一格。两只鸡都识别对方留下的颜色。');
    if(s.kind==='seeds')row('长路判定','比较相隔 104 步的位置、朝向与颜色。连续 36 个周期吻合后，回溯到第一段的起点。');
  }
  $('custom').hidden=s.kind!=='binary';
  $('rule-edit').hidden=!!s.transitions||!['volume','cycle','machine'].includes(s.kind);
  $('rule-word').value=s.rule;$('rule-word').setCustomValidity('');
  $('rule-guide').textContent=s.kind==='machine'?'依次填写 A 遇草地、A 遇有色、B 遇草地、B 遇有色的四个转向。L 左转，R 右转，S 直行。':
    s.kind==='volume'?'按颜色顺序填写 2 至 12 个字母。R 右转，L 左转，U 上转，D 下转，S 直行。':'按颜色顺序填写 2 至 12 个字母。L 左转，R 右转，S 直行。';
  const b=s.birds[1]||presets.highway.birds[1];
  $('offset-x').value=b[0];$('offset-z').value=b[1];$('direction').value=b[2];
}
function syncTools(){
  const s=sim.setup,isSeed=s.kind==='seeds',isMap=s.kind==='atlas';
  $('seed-tools').hidden=!isSeed;$('map-tools').hidden=!isMap;
  const second=s.birds[1],inMap=second&&second[2]===0&&Math.max(Math.abs(second[0]),Math.abs(second[1]))<=wideRadius;
  $('source-map').hidden=!!s.spec||(sceneName!=='seedrun'&&!inMap);
  $('loop-tools').hidden=!s.verifiedPeriod;
  if(s.verifiedPeriod)$('loop-mirror').textContent=sceneName==='longest'?'切换到西 38、南 31':'切换到东 38、北 31';
  $('turnaround').hidden=s.kind!=='binary'||s.birds.length!==1;
  $('source-map').textContent=sceneName==='seedrun'?'查看全部涂法':s.verifiedPeriod?'查看图上起点':'查看起点图谱';
  $('highlight-cycle').hidden=!['solo','reverse'].includes(sceneName);
  $('highlight-cycle').setAttribute('aria-pressed',String(highlightPeriod));
  if(isSeed){
    $('seed-number').value=selectedSeed;
    $('seed-detail').textContent='第 '+format(onsets[selectedSeed])+' 步进入长路';
    [...$('seed-grid').children].forEach((b,i)=>b.setAttribute('aria-pressed',String(!!(selectedSeed&(1<<i)))));
  }
  if(isMap){
    const {x,z}=selectedPair,n=resultAt(x,z);
    $('map-range').value=String(s.range);
    for(const id of ['map-x','map-z']){$(id).min=-s.range;$(id).max=s.range;}
    $('map-x').value=x;$('map-z').value=z;$('parity').checked=showParity;
    $('pair-detail').textContent=pairKind(n)+(n>2?' · '+format(n/2)+' 步清空 · '+format(n)+' 步一轮':'');
    $('pair-summary').textContent=showParity?'两只鸡每步都换一种棋盘色。从同色格起步时，它们始终同色。只有从异色格起步，才有机会从相邻两格迎面交错。':'每组最多演算 360,000 步。'+countSummaries[s.range];
    $('run-pair').disabled=!n;updateRuleLegend($('legend'),s);
  }
}
function syncPresetUI(){
  const s=sim.setup;$('scene').value=sceneName;
  $('long-jumps').hidden=sim.chart||!!s.plot||!!s.verifiedPeriod;
  $('scene-title').textContent=s.title;$('chapter-time').textContent=s.time;
  $('scene-description').textContent=s.description;
  $('landmark-label').textContent=s.label;$('landmark-step').textContent=format(s.bookmark);
  $('follow').hidden=$('overhead').hidden=sim.chart;
  $('view-group').hidden=sim.chart;$('view-volume').textContent=sim.volume?'全景':'俯瞰';
  $('hud').hidden=sim.chart;$('chart-hud').hidden=!sim.chart;
  $('timeline-label').textContent=s.kind==='atlas'?'搜索半径':'时间轴';
  $('jump-number').setAttribute('aria-label',s.kind==='atlas'?'搜索半径':'跳到指定步数');
  $('jump-number').max=sim.lastTick;
  $('world').setAttribute('aria-label',sim.chart?'实验图谱，点格选择，也可使用下方输入框。':'方块模拟场景。空格播放或暂停，左右方向键单步，V 切换视角。');
  for(const b of $('chapter-tabs').children)b.setAttribute('aria-pressed',String(Number(b.dataset.chapter)===s.chapter));
  const tabsBar=$('chapter-tabs'),active=tabsBar.children[s.chapter];
  if(active&&tabsBar.scrollWidth>tabsBar.clientWidth)tabsBar.scrollLeft=limit(active.offsetLeft-tabsBar.offsetLeft-(tabsBar.clientWidth-active.offsetWidth)/2,0,tabsBar.scrollWidth-tabsBar.clientWidth);
  const tabs=$('scene-tabs');tabs.replaceChildren();
  for(const k of filmScenes.filter(k=>presets[k].chapter===s.chapter)){
    const b=buttonText(presets[k].title,()=>chooseScene(k,true));b.setAttribute('aria-pressed',String(k===sceneName||k===s.baseId));tabs.append(b);
  }
  const marks=$('milestones');marks.replaceChildren();
  for(const [t,label] of s.marks){
    const b=buttonText(label+' · '+format(t),()=>jumpMark(t,label));
    b.dataset.tick=t;marks.append(b);
  }
  updateRuleLegend($('legend'),s);syncTools();ruleTable();
}
function syncControls(){
  const s=sim.setup,state=seekTarget!==null?'定位中':playing?(playSign<0?'倒放中':'模拟中'):memoryPause===sim.field?'内存接近上限，已暂停':sim.tick===maxSimulationTick?'已到步数上限':'已暂停';
  const key=state+'/'+playSign;
  if(statusKey!==key){
    statusKey=key;$('state-label').textContent=state;$('stage-status').classList.toggle('live',playing);
    const locating=seekTarget!==null;
    $('play-label').textContent=locating?'停止定位':playing?'暂停':playSign<0?'倒放':'播放';
    $('play').setAttribute('aria-label',locating?'停止定位，停在当前已算到的步数':playing?'暂停模拟':playSign<0?'倒放模拟':'播放模拟');
    paintIcon($('play-icon'),locating||playing?'pause':'play');$('reverse-play').setAttribute('aria-pressed',String(playSign<0));
    $('reverse-play').textContent=playSign<0?'正放':'倒放';
  }
  if(lastUiTick!==sim.tick||seekTarget!==null){
    const slider=$('timeline'),t=seekTarget===null?sim.tick:seekTarget;
    if(seekTarget!==null&&Math.abs(seekTarget-seekFrom)>=1000000){
      const progress=limit((sim.tick-seekFrom)/(seekTarget-seekFrom),0,1);
      $('state-label').textContent='定位中 '+Math.floor(100*progress)+'%';
    }else if(seekTarget!==null)$('state-label').textContent=state;
    for(const b of $('long-jumps').querySelectorAll('button'))b.classList.toggle('at-step',Number(b.dataset.tick)===t);
    if(t>Number(slider.max))slider.max=Math.min(maxSimulationTick,Math.ceil(t/16000)*16000);
    slider.value=t;slider.style.setProperty('--progress',100*t/Number(slider.max)+'%');slider.setAttribute('aria-valuetext',format(t)+(s.kind==='atlas'?' 格':' 步'));
    $('end-count').textContent=format(Number(slider.max))+(s.kind==='atlas'?' 格':' 步');
    if(document.activeElement!==$('jump-number'))$('jump-number').value=t;
    for(const b of $('milestones').children)b.classList.toggle('at-step',Number(b.dataset.tick)===sim.tick);
    if(s.verifiedPeriod){
      const birds=sim.birds,home=birds.every((b,i)=>b.x===s.birds[i][0]&&b.z===s.birds[i][1]&&b.dir===s.birds[i][2]);
      $('loop-check').textContent=sim.tick===0?'起点 · 全草地':sim.field.used?format(sim.field.used)+' 格羊毛':home?'完整复原 · 全草地，两只鸡均回到原位和原朝向':'草地已清空 · 两只鸡尚未复位';
      $('loop-poses').textContent=birds.map((b,i)=>(i?'蓝鸡':'橙鸡')+' ('+b.x+', '+b.z+') 朝'+['北','东','南','西'][b.dir]).join('　');
    }
    lastUiTick=sim.tick;
  }
  if(sim.chart){$('chart-hud').textContent=surveyStats;$('readout').textContent=surveyStats;}
  else updateHUD();
  const largeFork=!$('turnaround').hidden&&needsLocalSnapshot();
  $('turnaround').disabled=sim.tick===0||seekTarget!==null||largeFork;
  $('turnaround').title=largeFork?'整图超出画板容量，可用倒放回看每一步。':'让鸡从当前地面掉头拆路';
  let msg='';
  if(s.spec&&s.spec.tables.length>1)msg='规则表 '+s.spec.tables[sim.birds[0].state].name+' · '+format((sim.volume||sim.field).used)+' 格';
  else if(s.kind==='machine')msg='当前规则表 '+(sim.birds[0].state?'B':'A');
  else if(sceneName==='counter'){
    const bits=(sign,start)=>{let result='';const n=Math.max(1,sign<0?-sim.bounds.top+1:sim.bounds.bottom);
      for(let k=0;k<n;k++)result=(sim.field.get(0,start+sign*k)?'1':'0')+result;return result.replace(/^0+(?=.)/,'');};
    const a=bits(-1,0),b=bits(1,1);msg='北半带 '+a+'₂　南半带 '+b+'₂';
    if(sim.birds[0].x===0&&sim.birds[0].z===0&&sim.birds[0].dir===0)msg+='　数值 '+String(BigInt('0b'+a));
  }else if(sim.volume){const p=sim.birds[0];msg='蜜蜂 ('+p.x+', '+p.y+', '+p.z+')　'+format(sim.volume.used)+' 个方块';}
  else if(!sim.chart)msg=format(sim.field.used)+' 格羊毛';
  if(sim.road)msg+=(sim.road instanceof DriftBoard?' · 平移段 '+format(sim.road.proof.p)+' 步':' · 精确菱形边界');
  else if(sim.counterMode)msg+=' · 二进制进位定位';
  else if(sim.tree)msg+=' · 分区复用';
  else if(seekTarget>=farJumpThreshold)msg+=sim.probe?' · 检验平移段':' · 逐步演算';
  if(msg!==infoKey){$('live-info').textContent=msg;infoKey=msg;}
  $('live-info').hidden=!msg;
}
function setView(mode){
  view=mode;camera.snap=true;
  for(const id of ['follow','overhead']){$(id).setAttribute('aria-pressed',String(view===id));const icon=$(id).querySelector('[data-icon]');paintIcon(icon,icon.dataset.icon);}
  const orbit=!sim.chart&&(view==='follow'||sim.volume);
  $('view-help').textContent=sim.chart?'点格查看 · 拖动平移 · 滚轮缩放':orbit?'拖动旋转 · 滚轮缩放 · 空格播放':'拖动平移 · 滚轮缩放 · 空格播放';
  $('touch-help').textContent=sim.chart?'点格查看 · 双指缩放':orbit?'单指旋转 · 双指缩放':'单指平移 · 双指缩放';invalidate();
}
function stop(cancelDemo=true){
  playing=false;remainder=0;manualStart=null;clearRateSample();
  if(cancelDemo&&demoEnd!==null){
    demoEnd=null;
    setPlaybackSpeed(speedBeforeDemo);
  }
}
function syncPoseStarts(){for(const b of sim.birds){b.fromX=b.x;b.fromY=b.y;b.fromZ=b.z;b.fromDir=b.dir;b.turn=0;}}
function togglePlay(){
  memoryPause=null;
  if(seekTarget!==null){
    seekTarget=null;stop();syncPoseStarts();camera.snap=true;lastUiTick=-1;
    syncControls();invalidate();announce('已停在第 '+format(sim.tick)+' 步');return;
  }
  if(playing){stop(false);camera.snap=true;}
  else{
    if(playSign>0&&sim.tick>=sim.lastTick){
      if(sim.chart||sim.setup.plot)seekTo(0);
      else{announce('已到步数上限，可以倒放或从头播放。');return;}
    }
    if(!sim.tick&&playSign<0)playSign=1;
    playing=true;remainder=0;manualStart=null;lastFrame=0;syncPoseStarts();
  }
  syncControls();invalidate();
}
function seekTo(target){
  if(!Number.isFinite(target))return;
  memoryPause=null;
  const dest=limit(Math.round(target),0,sim.lastTick);
  stop();seekTarget=null;
  if(dest===0||dest<sim.historyStart||(!sim.road&&!sim.tree&&!sim.period&&dest<sim.tick-dest))sim.reset();
  if(sim.chart||(!(sim.tree&&dest<sim.tick)&&Math.abs(dest-sim.tick)*sim.birds.length<=14000))sim.run(dest-sim.tick);else{seekFrom=sim.tick;seekTarget=dest;}
  syncPoseStarts();camera.snap=true;lastUiTick=-1;syncControls();invalidate();
}
function jumpMark(t,label){
  restoreCamera();setView(sim.setup.presentation);seekTo(t);
  if(sim.setup.backward)playSign=-1;
  announce(label+'，'+format(t)+(sim.setup.kind==='atlas'?' 格':' 步'));
}
function singleStep(sign=1){
  if(seekTarget!==null)return;
  const target=limit(sim.tick+sign,0,sim.lastTick);
  if(target<sim.historyStart||sim.tree&&sign<0){seekTo(target);announce('第 '+format(target)+' 步');return;}
  stop();
  if(target===sim.tick)syncPoseStarts();
  else{sim.run(target-sim.tick);manualStart=reducedMotion.matches||sim.chart?null:performance.now();}
  announce('第 '+format(sim.tick)+' 步');syncControls();invalidate();
}
function frame(now){
  frameId=0;const delta=lastFrame?limit((now-lastFrame)/1000,0,.15):1/60;lastFrame=now;
  const deadline=performance.now()+7;
  if(seekTarget!==null){
    sim.advanceToward(seekTarget,deadline);
    if(sim.tick===seekTarget){seekTarget=null;syncPoseStarts();}
    camera.snap=true;needsRender=true;
  }else if(playing){
    showMeasuredRate(now);
    const rate=sim.setup.kind==='atlas'?Math.min(30,speed):speed;remainder+=delta*rate;
    const n=Math.floor(remainder);remainder-=n;
    if(n){
      const target=limit(sim.tick+playSign*n,0,demoEnd??sim.lastTick);
      if(target<sim.historyStart){
        // Reconstruct expired undo blocks from the same seed, yielding between slices.
        sim.reset();seekFrom=0;seekTarget=target;clearRateSample();camera.snap=true;
      }
      sim.advanceToward(target,deadline);
      if(sim.tree&&playSign<0&&sim.tick!==target&&seekTarget===null){seekFrom=sim.tick;seekTarget=target;}
      if(seekTarget===sim.tick){seekTarget=null;syncPoseStarts();}
    }
    if(demoEnd!==null&&sim.tick===demoEnd){stop();syncPoseStarts();announce('跑完一轮，第 '+format(sim.tick)+' 步。');}
    if(seekTarget===null&&((playSign<0&&!sim.tick)||(playSign>0&&sim.tick>=sim.lastTick)))stop();
    needsRender=true;
  }
  let alpha=1;
  if(!sim.road&&sim.tick>=farJumpThreshold&&(playing||seekTarget!==null)&&now-lastMemoryCheck>2000){
    lastMemoryCheck=now;const heap=performance.memory;
    if(heap?.jsHeapSizeLimit&&heap.usedJSHeapSize>heap.jsHeapSizeLimit*.82){
      stop();seekTarget=null;memoryPause=sim.field;syncPoseStarts();lastUiTick=-1;
      announce('浏览器内存接近上限，已停在第 '+format(sim.tick)+' 步。');needsRender=true;
    }
  }
  if(manualStart!==null){alpha=limit((now-manualStart)/155,0,1);needsRender=true;if(alpha===1){manualStart=null;camera.snap=true;}}
  else if(playing&&speed<=12&&!reducedMotion.matches)alpha=remainder;
  const longSeek=seekTarget!==null&&Math.abs(seekTarget-seekFrom)>=1000000;
  const huge=!!(sim.road||sim.tree)||(sim.volume?.tiles.size||sim.field.chunks.size)>12000;
  const paintDue=(!playing&&seekTarget===null)||(speed<120000&&seekTarget===null)||now-lastPaint>=(longSeek?140:huge?80:1000/30);
  if(needsRender&&paintDue){
    if(sim.chart)drawSurvey();
    else if(seekTarget===null||!sim.volume||longSeek){
      const poses=sim.poses(alpha);
      if(sim.volume)drawVolume(poses,delta);
      else if(view==='overhead')drawAtlas(poses);
      else{const cam=perspective(poses,delta);drawTerrain(cam);drawBirds(cam,poses);}
    }
    syncControls();needsRender=false;lastPaint=now;
  }
  if(playing||manualStart!==null||seekTarget!==null)frameId=requestAnimationFrame(frame);else lastFrame=0;
}
function captureSceneOpening(){
  const opening={tick:seekTarget??sim.tick,maxTick:Number($('timeline').max)};
  if(sim.setup.kind==='seeds')opening.seed=selectedSeed;
  if(sim.setup.kind==='atlas')opening.pair={...selectedPair};
  return opening;
}
function updateResetTitle(){
  const tick=format(sceneOpening.tick);
  const position=sim.setup.kind==='atlas'?'搜索半径 '+tick+' 格':'第 '+tick+' 步';
  $('scene-reset').title='暂停并回到'+position+'，恢复默认镜头和 '+format(defaultSpeed)+' 步/秒';
}
function loadScene(s,tick,timelineMax){
  stop();seekTarget=null;sceneName=s.id;switchPalette(s.spec);sim.reset(s);playSign=s.backward?-1:1;
  const lastMark=Math.max(...s.marks.map(m=>m[0]));
  $('timeline').max=timelineMax??s.plot?.pace??s.range??s.verifiedPeriod??Math.max(16000,Math.ceil(lastMark/1000)*1000);
  lastUiTick=-1;statusKey='';surveyStats='';chartKey='';restoreCamera();syncPresetUI();setView(s.presentation);
  if(tick)seekTo(tick);
  syncControls();invalidate();
}
function chooseScene(name,preview=false,at){
  const s=presets[name];if(!s)return;
  if(location.hash&&location.hash.slice(1)!==name)history.replaceState(null,'',location.href.split('#')[0]);
  if(sceneName==='unsaved-shelf'&&name!==sceneName)discardShelfPreview();
  if(s.kind==='atlas'&&Math.max(Math.abs(selectedPair.x),Math.abs(selectedPair.z))>s.range)selectedPair={x:16,z:17};
  const showBookmark=preview||s.kind==='atlas'||s.kind==='seeds'||s.backward;
  loadScene(s,at??(showBookmark?s.bookmark:0));
  sceneOpening=captureSceneOpening();updateResetTitle();announce(s.title);
}
function resetScene(){
  const s=sim.setup;
  if(s.kind==='seeds')selectedSeed=sceneOpening.seed;
  if(s.kind==='atlas'){selectedPair={...sceneOpening.pair};showParity=false;}
  if(s.id==='solo'||s.id==='reverse')highlightPeriod=true;
  loadScene(s,sceneOpening.tick,sceneOpening.maxTick);
  setPlaybackSpeed(defaultSpeed);
  announce(s.title+'已复位，'+(s.kind==='atlas'?'搜索半径 '+format(sceneOpening.tick)+' 格':'第 '+format(sceneOpening.tick)+' 步'));
  flushSession();
}
