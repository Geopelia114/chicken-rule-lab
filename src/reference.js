'use strict';

const film = $('film-dialog');
const player = $('film-player');
const captions = { zh: [], en: [] };
const selectedSubtitles = { zh: null, en: null };
let filmPending = null, filmReturnPlay = false, filmUrl = '';
const filmTime = t => Math.floor(t / 60) + ':' + String(Math.floor(t) % 60).padStart(2, '0');

function filmSceneAt(t) {
  let scene = filmScenes[0];
  for (const id of filmScenes) {
    if (timeSeconds(presets[id].time) > t + .03) break;
    scene = id;
  }
  return scene;
}

function refreshFilm() {
  const t = filmPending ?? player.currentTime ?? 0;
  const scene = filmSceneAt(t), lang = $('film-lang').value;
  $('film-scenes').value = scene;
  $('film-subtitle').disabled = lang === 'off';
  $('film-choose-subtitle').disabled = lang === 'off';
  const wrap = $('film-captions');
  wrap.replaceChildren();
  const active = (captions[lang] || []).filter(cue => cue[0] <= t && t < cue[1]).slice(-2);
  if (active.length) {
    const span = document.createElement('span');
    span.textContent = active.map(cue => cue[2]).join('\n');
    wrap.append(span);
  }
  wrap.classList.toggle('active', active.length > 0);
  if (!filmUrl) {
    $('film-note').textContent = '选择自己的视频即可对照当前章节。字幕可以单独载入。';
  } else if (!player.error) {
    const duration = Number.isFinite(player.duration) ? ' / ' + filmTime(player.duration) : '';
    $('film-note').textContent = filmTime(t) + duration + '　·　' + presets[scene].title;
  }
}

function jumpFilm(t) {
  filmPending = t;
  if (filmUrl && player.readyState >= 1) {
    player.currentTime = Math.min(Number.isFinite(player.duration) ? player.duration : t, t);
    filmPending = null;
  }
  refreshFilm();
}

function showFilm() {
  filmReturnPlay = playing;
  stop(); syncControls(); invalidate();
  film.showModal();
  const scene = sim.setup, key = scene.spec?.base || scene.id;
  jumpFilm(timeSeconds(presets[key]?.time || scene.time || '0:00'));
}

function subtitleTime(raw, tickRate = 1) {
  const match = /^(\d+(?:\.\d+)?)(ms|s|m|h|t)$/.exec(raw || '');
  if (match) return Number(match[1]) * ({ ms: .001, s: 1, m: 60, h: 3600, t: 1 / tickRate })[match[2]];
  if (!/^(?:\d+:)?\d{1,2}:\d{2}(?:\.\d+)?$/.test(raw || '')) return NaN;
  return raw.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
}

function readSubtitles(source) {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  let cues;
  if (/^WEBVTT(?:\s|$)/.test(text)) {
    cues = [];
    for (const block of text.split(/\n[ \t]*\n/)) {
      const lines = block.split('\n'), i = lines.findIndex(line => line.includes(' --> '));
      if (i < 0) continue;
      const timing = lines[i].match(/^(\S+)\s+-->\s+(\S+)/);
      if (!timing) continue;
      const value = lines.slice(i + 1).join('\n').replace(/<[^>]*>/g, '')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trimEnd();
      cues.push([subtitleTime(timing[1]), subtitleTime(timing[2]), value]);
    }
  } else {
    const xml = new DOMParser().parseFromString(text, 'application/xml');
    if (xml.querySelector('parsererror') || xml.documentElement.localName !== 'tt') throw Error('字幕文件的结构无效。');
    const ticks = Number(xml.documentElement.getAttributeNS('http://www.w3.org/ns/ttml#parameter', 'tickRate')) || 1;
    cues = Array.from(xml.getElementsByTagNameNS('*', 'p'), p => {
      const start = subtitleTime(p.getAttribute('begin'), ticks);
      const end = p.hasAttribute('end') ? subtitleTime(p.getAttribute('end'), ticks)
        : start + subtitleTime(p.getAttribute('dur'), ticks);
      for (const br of Array.from(p.getElementsByTagNameNS('*', 'br'))) br.replaceWith('\n');
      return [start, end, p.textContent.trim()];
    });
  }
  return cues.filter(([start, end, value]) => Number.isFinite(start) && Number.isFinite(end) && start < end && value);
}

for (const id of filmScenes) $('film-scenes').add(new Option(presets[id].time + '　' + presets[id].title, id));
$('film-open').onclick = showFilm;
$('film-close').onclick = () => film.close();
$('film-choose-video').onclick = () => $('film-file').click();
$('film-choose-subtitle').onclick = () => $('film-subtitle').click();
film.addEventListener('close', () => {
  player.pause();
  if (filmReturnPlay) { filmReturnPlay = false; togglePlay(); }
});
$('film-file').onchange = event => {
  const file = event.target.files[0];
  if (!file) return;
  const previous = filmUrl;
  filmPending ??= player.currentTime;
  filmUrl = URL.createObjectURL(file);
  player.src = filmUrl;
  $('film-screen').hidden = false;
  $('film-file-status').textContent = '已选择视频「' + file.name + '」。';
  if (previous) URL.revokeObjectURL(previous);
  player.load();
};
$('film-subtitle').onchange = async event => {
  const file = event.target.files[0], lang = $('film-lang').value;
  if (!file || lang === 'off') return;
  selectedSubtitles[lang] = file;
  try {
    const cues = readSubtitles(await file.text());
    if (selectedSubtitles[lang] !== file) return;
    if (!cues.length) throw Error('没有找到带时间码的字幕。');
    captions[lang] = cues;
    $('film-file-status').textContent = '已载入 ' + cues.length + ' 条' + (lang === 'zh' ? '中文' : '英文') + '字幕。';
    refreshFilm();
  } catch {
    if (selectedSubtitles[lang] !== file) return;
    $('film-file-status').textContent = '无法读取字幕。请选择带时间码的 TTML 或 WebVTT 文件。';
  }
  if (event.target.files[0] === file) event.target.value = '';
};
player.addEventListener('loadedmetadata', () => jumpFilm(filmPending ?? 0));
for (const event of ['timeupdate', 'seeked', 'loadeddata']) player.addEventListener(event, refreshFilm);
player.addEventListener('error', () => { $('film-note').textContent = '浏览器无法播放这个文件。可以重新选择一个本地视频。'; });
$('film-scenes').onchange = e => jumpFilm(timeSeconds(presets[e.target.value].time));
$('film-lang').onchange = refreshFilm;
$('film-to-scene').onclick = () => {
  const id = filmSceneAt(filmPending ?? player.currentTime);
  filmReturnPlay = false; film.close(); chooseScene(id, true);
};

function turnAround(){
  if(sim.chart||sim.volume||sim.birds.length!==1||sim.tick<=0)return;
  const n=sim.tick,b=sim.birds[0],spec=snapshotWorld(sim.setup),a=spec.agents[0];
  a[0]-=dx[b.dir];a[1]-=dz[b.dir];a[2]=(b.dir+2)&3;
  spec.title='掉头拆路 · '+format(n)+' 步';spec.base='reverse';
  const id='turned',s=compileSpec(checkSpec(spec),id);s.marks=[[0,'调头起点'],[Math.floor(n/2),'拆回一半'],[n,'恢复初始地面']];s.bookmark=n;s.label='恢复初始地面';
  s.description='从刚刚生成的地面出发，鸡面向来路按普通规则往前走。走完 '+format(n)+' 步可以检查最初的地面。';presets[id]=s;addUserOption(id);Array.from($('scene').options).find(o=>o.value===id).text=s.title;chooseScene(id);announce('已改变鸡的朝向，点击播放或单步拆路。');
}
$('turnaround').onclick=turnAround;
