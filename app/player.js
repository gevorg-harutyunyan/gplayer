const $ = id => document.getElementById(id);
const v = $('v'), body = document.body, cls = body.classList;
const store = {
  get(k, d) { try { const x = JSON.parse(localStorage.getItem(k)); return x ?? d; } catch { return d; } },
  set(k, x) { try { localStorage.setItem(k, JSON.stringify(x)); } catch {} }
};
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const NATIVE_AUDIO = /^(aac|mp3|opus|vorbis|flac|pcm_(s16le|s24le|f32le|u8))$/;
const NATIVE_VIDEO = /^(h264|vp8|vp9|av1|hevc|theora)$/;
const NATIVE_EXT = /\.(mp4|m4v|mkv|webm|mov|ogv|mp3|m4a|flac|wav|ogg|opus|aac|3gp)$/i;

let media = null, stream = null, audioIx = 0, encode = false, loadId = 0, isFull = false, isMini = false;
let cues = [], track = null, lastTrack = null, segs = [], ended = false;
let autoplay = store.get('autoplay', false);
let speed = 1, fast = false;

/* ---------- helpers ---------- */
function fmt(t) {
  t = Math.max(0, Math.floor(t || 0));
  const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
const dur = () => (stream || !isFinite(v.duration) ? media?.info.duration : v.duration) || 0;
function icon(id, name) { if ($(id).dataset.i !== name) { $(id).dataset.i = name; $(id).innerHTML = ICON[name]; } }
function bezel(name) {
  const b = $('bezel'); b.firstElementChild.innerHTML = ICON[name];
  b.classList.remove('go'); void b.offsetWidth; b.classList.add('go');
}
let textTimer;
function flash(s) { $('bezelText').textContent = s; $('bezelText').classList.add('on'); clearTimeout(textTimer); textTimer = setTimeout(() => $('bezelText').classList.remove('on'), 700); }
let idleTimer;
function wake() {
  cls.remove('idle'); clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (media && !v.paused && !dragging && !menuOpen() && !document.querySelector('#row:hover, #winbtns:hover')) { cls.add('idle'); hideTip(); }
  }, 2500);
}

/* ---------- loading ---------- */
async function open(file) {
  if (!file) return;
  savePos();
  const id = ++loadId;
  cls.remove('empty', 'failed'); cls.add('wait'); closeMenus();
  let m;
  try { m = await api.load(file); } catch { if (id === loadId) fail('This file could not be opened.'); return; }
  if (id !== loadId) return;
  const first = !media;
  media = m; audioIx = Math.max(0, m.info.audio.findIndex(a => a.def)); encode = false; ended = false;
  cues = []; track = lastTrack = null; $('subs').textContent = '';
  $('title').textContent = document.title = m.name;
  $('prev').disabled = !m.prev; $('next').disabled = !m.next;
  pvReady = false; pvFailed = false; $('pv').removeAttribute('src');
  buildBar();
  const saved = store.get('pos', {})[file];
  start(saved && saved > 10 && saved < m.info.duration - 15 ? saved : 0);
  if (first) v.addEventListener('loadedmetadata', () => { if (v.videoWidth) api.win('fit', { w: v.videoWidth, h: v.videoHeight }); }, { once: true });
  if (m.info.video) { $('pv').src = m.url; }
  $('badge').textContent = quality(m.info.video);
  updateCC();
  if (store.get('cc', false)) toggleCC(true);
  wake();
}
function quality(x) { // by width or height, so wide films with cropped bars still count
  if (!x?.w) return '';
  const a = Math.max(x.w, x.h), b = Math.min(x.w, x.h), is = (w, h) => a >= w * 0.97 || b >= h * 0.97;
  return is(7680, 4320) ? '8K' : is(3840, 2160) ? '4K' : is(2560, 1440) ? '2K' : is(1280, 720) ? 'HD' : '';
}
function needsStream() {
  const { info, file } = media, a = info.audio[audioIx];
  const firstAudio = Math.max(0, info.audio.findIndex(x => x.def));
  if (encode || audioIx !== firstAudio) return true;
  if (!info.video && !info.audio.length) return false;
  return !NATIVE_EXT.test(file) || (info.video && !NATIVE_VIDEO.test(info.video.codec)) || (a && !NATIVE_AUDIO.test(a.codec));
}
function start(at) {
  stream?.stop(); stream = null;
  cls.remove('failed'); cls.add('wait');
  const { info } = media;
  if (needsStream()) {
    const enc = encode || (info.video && (info.video.codec !== 'h264' || info.video.tenBit));
    encode = !!enc;
    stream = new Stream(v, { file: media.file, info, audio: audioIx, encode: !!enc }, () => fallback());
    stream.start(at);
  } else {
    v.src = media.url;
    if (at) v.currentTime = at;
  }
  v.playbackRate = v.defaultPlaybackRate = speed;
  v.play().catch(() => {});
}
function fallback() {
  const at = v.currentTime || 0;
  if (media && !encode && (media.info.video || media.info.audio.length)) { encode = true; start(at); }
  else fail('This file could not be played.\nIt may be damaged or in a format the player does not support.');
}
function fail(msg) { stream?.stop(); stream = null; wait(false); cls.add('failed'); $('error').textContent = msg; wake(); }
v.addEventListener('error', () => { if (media && v.getAttribute('src')) fallback(); });
v.addEventListener('loadedmetadata', () => { if (!stream && media.info.video && !v.videoWidth) fallback(); });

function savePos() {
  if (!media) return;
  const all = store.get('pos', {}); delete all[media.file];
  if (!ended && v.currentTime > 10) all[media.file] = Math.floor(v.currentTime);
  const keys = Object.keys(all); while (keys.length > 300) delete all[keys.shift()];
  store.set('pos', all);
}
setInterval(() => { if (!v.paused) savePos(); }, 5000);
addEventListener('beforeunload', savePos);

/* ---------- playback ---------- */
function toggle(show = true) {
  if (!media) return;
  if (ended) { seek(0); v.play(); if (show) bezel('play'); return; }
  if (v.paused) { v.play().catch(() => {}); if (show) bezel('play'); } else { v.pause(); if (show) bezel('pause'); }
}
function seek(t) {
  if (!media) return;
  ended = false; v.currentTime = clamp(t, 0, Math.max(0, dur() - 0.05)); paint(); wake();
}
let fxAcc = 0, fxDir = 0, fxTimer;
function jump(s) {
  if (!media) return;
  const dir = Math.sign(s), on = $(dir < 0 ? 'seekL' : 'seekR');
  fxAcc = dir === fxDir ? fxAcc + Math.abs(s) : Math.abs(s); fxDir = dir;
  $(dir < 0 ? 'seekR' : 'seekL').classList.remove('on');
  on.lastElementChild.textContent = `${fxAcc} seconds`; on.classList.add('on');
  clearTimeout(fxTimer); fxTimer = setTimeout(() => { on.classList.remove('on'); fxDir = 0; }, 700);
  seek(v.currentTime + s);
}
function setSpeed(s) { speed = s; v.playbackRate = v.defaultPlaybackRate = s; flash(s + 'x'); }
function stepSpeed(d) { const i = SPEEDS.indexOf(speed); setSpeed(SPEEDS[clamp((i < 0 ? 3 : i) + d, 0, SPEEDS.length - 1)]); }
let fastFromPause = false;
function setFast(on) { // releasing returns to whatever it was before: paused stays paused, playing keeps playing
  if (on === fast || (on && !media)) return;
  fast = on; cls.toggle('fast', on); v.playbackRate = on ? Math.max(2, speed) : speed;
  if (on) $('fast').textContent = v.playbackRate + 'x ▸▸';
  if (on) { fastFromPause = v.paused; if (v.paused) v.play().catch(() => {}); }
  else if (fastFromPause) v.pause();
}
function frame(d) { if (!media) return; if (!v.paused) v.pause(); seek(v.currentTime + d / (media.info.video?.fps || 25)); }
function setVol(x, show) {
  v.volume = clamp(Math.round(x * 100) / 100, 0, 1); v.muted = v.volume === 0;
  if (show) flash(Math.round(v.volume * 100) + '%');
}
function mute() {
  if (v.muted && !v.volume) v.volume = 0.5;
  v.muted = !v.muted; bezel(v.muted ? 'volOff' : 'volHigh');
}
v.volume = store.get('vol', 1); v.muted = store.get('muted', false);
function paintVol() {
  const x = v.muted ? 0 : v.volume;
  icon('mute', x === 0 ? 'volOff' : x < 0.5 ? 'volLow' : 'volHigh');
  $('mute').dataset.tip = v.muted ? 'Unmute (m)' : 'Mute (m)';
  $('volfill').style.width = x * 100 + '%';
}
v.addEventListener('volumechange', () => { paintVol(); store.set('vol', v.volume); store.set('muted', v.muted); });

function state() {
  icon('play', ended ? 'replay' : v.paused ? 'play' : 'pause');
  $('play').dataset.tip = ended ? 'Replay (k)' : v.paused ? 'Play (k)' : 'Pause (k)';
  api.playing(!v.paused && !ended);
}
v.addEventListener('play', () => { ended = false; state(); wake(); });
v.addEventListener('pause', () => { state(); wake(); savePos(); });
v.addEventListener('ended', () => {
  ended = true; savePos(); state(); wake();
  if (autoplay && media.next) open(media.next);
});
let waitTimer;
const wait = on => { clearTimeout(waitTimer); if (on && !cls.contains('failed')) waitTimer = setTimeout(() => cls.add('wait'), 250); else cls.remove('wait'); };
v.addEventListener('waiting', () => wait(true)); v.addEventListener('seeking', () => wait(true));
for (const e of ['playing', 'canplay', 'seeked']) v.addEventListener(e, () => { if (v.readyState >= 3) wait(false); });

/* ---------- progress bar ---------- */
function buildBar() {
  const box = $('segs'), D = media.info.duration; box.textContent = ''; segs = [];
  let ch = media.info.chapters.filter(c => c.start < D);
  if (ch.length < 2) ch = [{ start: 0, title: '' }];
  ch[0].start = 0;
  ch.forEach((c, i) => {
    const end = ch[i + 1]?.start ?? D, el = document.createElement('div');
    el.className = 'seg'; el.style.flex = `${Math.max(1e-3, end - c.start)} 1 0`;
    el.innerHTML = '<i class="buf"></i><i class="hov"></i><i class="pl"></i>';
    box.append(el);
    segs.push({ start: c.start, end, title: c.title, el, buf: el.children[0], hov: el.children[1], pl: el.children[2] });
  });
}
function fill(key, t) {
  const last = segs.length - 1;
  segs.forEach((s, i) => { const e = i === last ? Math.max(dur(), s.start + 0.01) : s.end; s[key].style.transform = `scaleX(${clamp((t - s.start) / (e - s.start), 0, 1)})`; });
}
const segAt = t => segs.findLast(s => t >= s.start) || segs[0];
let dragging = false, dragT = 0;
function paint() {
  if (!media) return;
  const D = dur(), t = dragging ? dragT : v.currentTime;
  fill('pl', t);
  $('knob').style.left = (D ? t / D * 100 : 0) + '%';
  let b = 0; for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= t + 0.5) b = v.buffered.end(i);
  fill('buf', b);
  $('cur').textContent = fmt(t); $('dur').textContent = fmt(D);
  $('chapter').textContent = segs.length > 1 ? segAt(t).title : '';
  paintSubs(v.currentTime);
}
(function loop() { if (media && (!v.paused || dragging) && !document.hidden) paint(); requestAnimationFrame(loop); })();
for (const e of ['timeupdate', 'progress', 'durationchange', 'loadedmetadata']) v.addEventListener(e, paint);

const bar = $('bar');
const barT = e => { const r = bar.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1) * dur(); };
let pvReady = false, pvFailed = false, thumbT, thumbBusy = false, pvWant = null;
$('pv').addEventListener('loadeddata', () => { pvReady = !!$('pv').videoWidth; pvFailed = !pvReady; });
$('pv').addEventListener('error', () => { pvFailed = true; });
$('pv').addEventListener('seeked', () => { if (pvWant != null) { $('pv').currentTime = pvWant; pvWant = null; } });
function preview(e) {
  const t = barT(e), p = $('preview'), s = segAt(t);
  p.style.display = 'block'; p.style.left = clamp(e.clientX, 112, innerWidth - 112) + 'px';
  $('ptext').innerText = (segs.length > 1 && s.title ? s.title + '\n' : '') + fmt(t);
  fill('hov', t);
  const has = media.info.video && !isMini;
  $('pv').style.display = has && pvReady ? 'block' : 'none';
  if (has && pvReady) { if ($('pv').seeking) pvWant = t; else $('pv').currentTime = t; }
  else if (has && pvFailed) {
    clearTimeout(thumbT);
    thumbT = setTimeout(async () => {
      if (thumbBusy) return; thumbBusy = true;
      const f = media.file, src = await api.thumb({ file: f, t }); thumbBusy = false;
      if (src && f === media.file) { $('pi').src = src; $('pi').style.display = 'block'; }
    }, 120);
  }
  if (!(has && pvFailed)) $('pi').style.display = 'none';
}
function endPreview() { clearTimeout(thumbT); $('preview').style.display = 'none'; $('pi').style.display = 'none'; fill('hov', -1); }
bar.addEventListener('pointermove', e => { if (media) { preview(e); if (dragging) { dragT = barT(e); paint(); } } });
bar.addEventListener('pointerleave', () => { if (!dragging) endPreview(); });
bar.addEventListener('pointerdown', e => { if (e.button || !media) return; bar.setPointerCapture(e.pointerId); dragging = true; dragT = barT(e); bar.classList.add('drag'); paint(); });
bar.addEventListener('pointerup', e => { if (!dragging) return; dragging = false; bar.classList.remove('drag'); seek(barT(e)); if (!bar.matches(':hover')) endPreview(); });
bar.addEventListener('pointercancel', () => { dragging = false; bar.classList.remove('drag'); endPreview(); });

const vol = $('vol');
const volAt = e => { const r = $('voltrack').getBoundingClientRect(); setVol((e.clientX - r.left) / r.width); };
vol.addEventListener('pointerdown', e => { vol.setPointerCapture(e.pointerId); vol.classList.add('drag'); volAt(e); });
vol.addEventListener('pointermove', e => { if (vol.classList.contains('drag')) volAt(e); });
vol.addEventListener('pointerup', () => vol.classList.remove('drag'));

/* ---------- subtitles ---------- */
const sub = Object.assign({ size: 1, op: 1, bg: 0.75 }, store.get('sub', {}));
function subStyle() { const s = document.documentElement.style; s.setProperty('--subsize', sub.size); s.setProperty('--subop', sub.op); s.setProperty('--subbg', sub.bg); store.set('sub', sub); }
subStyle();
function parseSubs(text) {
  const out = [], ts = s => { const p = s.replace(',', '.').split(':').map(Number); return p.reduce((a, b) => a * 60 + b, 0); };
  for (const block of text.replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n'), i = lines.findIndex(l => l.includes('-->'));
    if (i < 0) continue;
    const m = lines[i].match(/([\d:.,]+)\s*-->\s*([\d:.,]+)/); if (!m) continue;
    const el = new DOMParser().parseFromString(lines.slice(i + 1).join('\n').replace(/<[^>]*>|\{\\[^}]*\}/g, ''), 'text/html');
    const s = el.documentElement.textContent.trim();
    if (s) out.push({ a: ts(m[1]), b: ts(m[2]), s });
  }
  return out.sort((x, y) => x.a - y.a);
}
let shown = '';
function paintSubs(t) {
  const s = cues.length ? cues.filter(c => t >= c.a && t < c.b).map(c => c.s).join('\n') : '';
  if (s === shown) return; shown = s;
  $('subs').textContent = ''; if (s) { const e = document.createElement('span'); e.textContent = s; $('subs').append(e); }
}
const LANG = new Intl.DisplayNames(['en'], { type: 'language' });
const lang = c => { try { return c ? LANG.of(c) : ''; } catch { return c; } };
const label = (x, n) => [lang(x.lang), x.title].filter(Boolean).join(' – ') || `Track ${n + 1}`;
function tracks() {
  if (!media) return [];
  return [...media.side.map(s => ({ key: s.file, file: s.file, name: s.name })),
    ...media.info.subs.filter(s => !s.bitmap).map(s => ({ key: '#' + s.index, file: media.file, index: s.index, name: label(s, s.index) }))];
}
async function setTrack(t, quiet) {
  track = t; cues = []; paintSubs(0); updateCC(); store.set('cc', !!t);
  if (!t) { if (!quiet) flash('Subtitles off'); return; }
  lastTrack = t; if (!quiet) flash('Subtitles: ' + t.name);
  let c = []; try { c = parseSubs(await api.subs({ file: t.file, index: t.index })); } catch {}
  if (track === t) { cues = c; if (!c.length) flash('No text found in these subtitles'); paint(); }
}
function toggleCC(quiet) {
  if (!media) return;
  if (track) return setTrack(null, quiet);
  const t = lastTrack || tracks()[0];
  if (t) setTrack(t, quiet); else if (!quiet) flash('No subtitles in this file');
}
function updateCC() { $('cc').classList.toggle('on', !!track); $('cc').style.opacity = tracks().length || track ? '' : 0.35; }
async function addSubs(f) {
  if (!f || !media) return;
  const name = f.split(/[\\/]/).pop();
  if (!media.side.some(s => s.file === f)) media.side.push({ file: f, name });
  setTrack(tracks().find(t => t.key === f));
}

/* ---------- menus ---------- */
const menuOpen = () => $('menu').style.display === 'block' || $('ctx').style.display === 'block';
function closeMenus() { $('menu').style.display = $('ctx').style.display = 'none'; $('gear').classList.remove('on'); }
function render(box, items) {
  box.textContent = '';
  for (const it of items.filter(Boolean)) {
    const d = document.createElement('div'); d.className = 'item ' + (it.cls || '') + (it.sel ? ' sel' : '');
    const s = document.createElement('span'); s.textContent = it.text; d.append(s);
    if (it.val != null) { const e = document.createElement('em'); e.textContent = it.val; d.append(e); }
    if (it.sw != null) { const e = document.createElement('span'); e.className = 'switch' + (it.sw ? ' on' : ''); e.innerHTML = '<i></i>'; d.append(e); }
    d.onclick = e => { e.stopPropagation(); it.fn?.(); };
    box.append(d);
  }
  box.style.display = 'block';
}
const setLoop = () => { v.loop = !v.loop; };
function setAutoplay() { autoplay = !autoplay; store.set('autoplay', autoplay); paintAuto(); flash('Autoplay is ' + (autoplay ? 'on' : 'off')); }
function paintAuto() { $('autoplay').classList.toggle('on', autoplay); $('autoplay').dataset.tip = 'Autoplay is ' + (autoplay ? 'on' : 'off'); }
function menuMain() {
  const m = $('menu'), a = media.info.audio;
  $('gear').classList.add('on');
  render(m, [
    a.length > 1 && { text: 'Audio track', val: label(a[audioIx], audioIx) + ' ›', fn: () => menuList('Audio track', a.map((x, i) => ({ text: label(x, i), sel: i === audioIx, fn: () => { audioIx = i; encode = false; start(v.currentTime); } }))) },
    { text: 'Subtitles/CC', val: (track ? track.name : 'Off') + ' ›', fn: menuSubs },
    { text: 'Playback speed', val: (speed === 1 ? 'Normal' : speed) + ' ›', fn: () => menuList('Playback speed', SPEEDS.map(s => ({ text: s === 1 ? 'Normal' : String(s), sel: s === speed, fn: () => setSpeed(s) }))) }
  ]);
}
function menuList(title, items) {
  render($('menu'), [{ text: '‹  ' + title, cls: 'head', fn: menuMain },
    ...items.map(i => ({ ...i, cls: 'radio', fn: () => { i.fn(); closeMenus(); } }))]);
}
function menuSubs() {
  menuList('Subtitles/CC', [{ text: 'Off', sel: !track, fn: () => setTrack(null) },
    ...tracks().map(t => ({ text: t.name, sel: track?.key === t.key, fn: () => setTrack(t) })),
    { text: 'Add a subtitle file…', fn: async () => addSubs(await api.pick(true)) }]);
}
$('gear').onclick = () => { if (menuOpen()) closeMenus(); else { hideTip(); menuMain(); } };
addEventListener('contextmenu', e => {
  e.preventDefault(); closeMenus(); const c = $('ctx'), no = media ? '' : 'dis', go = f => () => { closeMenus(); f(); };
  render(c, [
    { text: 'Open file…', val: 'Ctrl+O', fn: go(pick) },
    { text: 'Loop', sw: v.loop, cls: no, fn: go(setLoop) },
    { text: 'Show in folder', cls: no, fn: go(() => api.reveal(media.file)) },
    { text: 'Keyboard shortcuts', val: '?', fn: go(() => $('keys').classList.add('on')) },
    { text: 'Make this the default player', fn: go(api.defaults) },
    { text: 'Stats for nerds', cls: no, fn: go(() => { statsOn = !statsOn; paintStats(); }) }
  ]);
  c.style.left = Math.min(e.clientX, innerWidth - c.offsetWidth - 8) + 'px';
  c.style.top = Math.max(8, Math.min(e.clientY, innerHeight - c.offsetHeight - 8)) + 'px';
});
let statsOn = false;
function paintStats() {
  $('stats').style.display = statsOn && media ? 'block' : 'none'; if (!statsOn || !media) return;
  const q = v.getVideoPlaybackQuality(), i = media.info;
  $('stats').textContent = [`Resolution   ${v.videoWidth}x${v.videoHeight} @ ${i.video?.fps || '-'}`,
    `Viewport     ${innerWidth}x${innerHeight}`, `Frames       ${q.droppedVideoFrames} dropped of ${q.totalVideoFrames}`,
    `Codecs       ${i.video?.codec || '-'} / ${i.audio[audioIx]?.codec || '-'}`,
    `Playback     ${!stream ? 'direct' : encode ? 'converted while playing' : 'audio converted while playing'}`].join('\n');
}
setInterval(paintStats, 500);

/* ---------- buttons ---------- */
const pick = async () => open(await api.pick(false));
const go = f => { if (f) open(f); };
const miniToggle = () => { if (media) api.win('mini', v.videoWidth ? v.videoWidth / v.videoHeight : 16 / 9); };
$('play').onclick = () => toggle(false);
$('next').onclick = () => go(media?.next); $('prev').onclick = () => go(media?.prev);
$('mute').onclick = () => mute();
$('cc').onclick = () => toggleCC(); $('autoplay').onclick = setAutoplay;
$('mini').onclick = miniToggle; $('full').onclick = () => api.win('full');
$('openBig').onclick = pick; $('setDefault').onclick = () => api.defaults();
document.querySelectorAll('[data-win]').forEach(b => { b.onclick = () => api.win(b.dataset.win); });
document.querySelectorAll('button').forEach(b => { b.tabIndex = -1; b.addEventListener('mousedown', e => e.preventDefault()); });
$('keys').onclick = () => $('keys').classList.remove('on');

function hideTip() { $('tip').style.display = 'none'; }
document.querySelectorAll('[data-tip]').forEach(b => {
  b.addEventListener('mouseenter', () => {
    if (menuOpen()) return; const t = $('tip'), r = b.getBoundingClientRect();
    t.textContent = b.dataset.tip; t.style.display = 'block';
    t.style.left = clamp(r.left + r.width / 2 - t.offsetWidth / 2, 8, innerWidth - t.offsetWidth - 8) + 'px';
  });
  b.addEventListener('mouseleave', hideTip); b.addEventListener('click', hideTip);
});

/* click = play/pause, double click = full screen, hold = 2x */
let hold, held = false, downMenu = false;
v.addEventListener('pointerdown', e => { if (e.button) return; downMenu = menuOpen(); held = false; hold = setTimeout(() => { if (!v.paused) { held = true; setFast(true); } }, 500); });
addEventListener('pointerup', () => { clearTimeout(hold); setFast(false); });
v.addEventListener('click', () => { if (held || downMenu) return; toggle(); });
v.addEventListener('dblclick', () => api.win('full'));
addEventListener('pointerdown', e => { if (!e.target.closest('#menu, #ctx, #gear')) setTimeout(closeMenus); });
let mx, my;
addEventListener('mousemove', e => { if (e.screenX === mx && e.screenY === my) return; mx = e.screenX; my = e.screenY; wake(); }); // Chromium also sends moves when only the layout changed
document.addEventListener('mouseleave', () => { if (media && !v.paused && !menuOpen() && !dragging) cls.add('idle'); });
v.addEventListener('wheel', e => { if (media) { setVol(v.volume - Math.sign(e.deltaY) * 0.05, true); } }, { passive: true });

/* ---------- keyboard: by physical key, so it works in Armenian and Russian layouts ---------- */
const cycle = (list, x) => list[(list.findIndex(y => Math.abs(y - x) < 0.01) + 1) % list.length];
function chapter(d) {
  if (segs.length < 2) return; const i = segs.indexOf(segAt(v.currentTime));
  const s = d > 0 ? segs[i + 1] : v.currentTime - segs[i].start > 3 ? segs[i] : segs[i - 1];
  if (s) { seek(s.start + 0.01); flash(s.title || 'Chapter'); }
}
let spaceT = 0;
addEventListener('keydown', e => {
  const c = e.code, S = e.shiftKey;
  if (e.altKey || e.metaKey) return;
  if (e.ctrlKey) {
    if (c === 'KeyO') pick(); else if (c === 'ArrowRight') chapter(1); else if (c === 'ArrowLeft') chapter(-1); else return;
    e.preventDefault(); return;
  }
  if (c === 'Escape') {
    if ($('keys').classList.contains('on')) $('keys').classList.remove('on');
    else if (menuOpen()) closeMenus(); else if (isFull) api.win('full', false); else if (isMini) miniToggle();
    return;
  }
  if (c === 'Slash' && S) { $('keys').classList.toggle('on'); return; }
  if (c === 'KeyF') { if (!e.repeat) api.win('full'); return; }
  if (!media) return;
  let hit = true;
  if (c === 'Space') { if (!e.repeat) spaceT = performance.now(); else if (performance.now() - spaceT > 450) setFast(true); }
  else if (c === 'KeyK' || c === 'MediaPlayPause') { if (!e.repeat) toggle(); }
  else if (c === 'KeyJ') jump(-10); else if (c === 'KeyL') jump(10);
  else if (c === 'ArrowLeft') jump(-5); else if (c === 'ArrowRight') jump(5);
  else if (c === 'ArrowUp') setVol((v.muted ? 0 : v.volume) + 0.05, true); else if (c === 'ArrowDown') setVol((v.muted ? 0 : v.volume) - 0.05, true);
  else if (c === 'KeyM') { if (!e.repeat) mute(); }
  else if (c === 'KeyC') { if (!e.repeat) toggleCC(); }
  else if (c === 'KeyI') { if (!e.repeat) miniToggle(); }
  else if (c === 'KeyN' && S) go(media.next); else if (c === 'KeyP' && S) go(media.prev);
  else if (c === 'Comma') S ? stepSpeed(-1) : frame(-1); else if (c === 'Period') S ? stepSpeed(1) : frame(1);
  else if (c === 'Home') seek(0); else if (c === 'End') seek(dur());
  else if (/^(Digit|Numpad)\d$/.test(c) && !S) seek(dur() * c.slice(-1) / 10);
  else if (c === 'KeyO') { sub.op = cycle([1, 0.25, 0.5, 0.75], sub.op); subStyle(); }
  else if (c === 'KeyW') { sub.bg = cycle([0.75, 1, 0, 0.25, 0.5], sub.bg); subStyle(); }
  else if (c === 'Equal' || c === 'NumpadAdd') { sub.size = Math.min(3, sub.size + 0.25); subStyle(); }
  else if (c === 'Minus' || c === 'NumpadSubtract') { sub.size = Math.max(0.5, sub.size - 0.25); subStyle(); }
  else hit = false;
  if (hit) { e.preventDefault(); }
});
addEventListener('keyup', e => { if (e.code === 'Space' && media) { if (fast) setFast(false); else toggle(); } });
addEventListener('blur', () => setFast(false));
document.querySelector('.cols').innerHTML = [
  ['Play / pause', 'k or Space'], ['Back / forward 10 seconds', 'j / l'], ['Back / forward 5 seconds', '← / →'], ['Volume', '↑ / ↓'],
  ['Mute', 'm'], ['Full screen', 'f'], ['Exit full screen', 'Esc'], ['Miniplayer', 'i'], ['Subtitles', 'c'], ['Slower / faster', '&lt; / &gt;'],
  ['2x speed', 'hold Space or click'], ['Previous / next frame', ', / .'], ['Jump to 0–90%', '0 … 9'], ['Start / end', 'Home / End'],
  ['Previous / next video', 'Shift+P / Shift+N'], ['Previous / next chapter', 'Ctrl+← / Ctrl+→'], ['Subtitle size', '+ / −'],
  ['Subtitle text opacity', 'o'], ['Subtitle background', 'w'], ['Open file', 'Ctrl+O'], ['This list', '?']
].map(([a, b]) => `<div class="k"><span>${a}</span><b>${b}</b></div>`).join('');

/* ---------- drop, window events ---------- */
addEventListener('dragover', e => { e.preventDefault(); cls.add('drop'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) cls.remove('drop'); });
addEventListener('drop', e => {
  e.preventDefault(); cls.remove('drop'); const f = e.dataTransfer.files[0]; if (!f) return;
  const p = api.pathOf(f); /\.(srt|vtt|ass|ssa)$/i.test(p) ? addSubs(p) : open(p);
});
api.on('open', open);
api.on('full', on => { isFull = on; cls.toggle('full', on); icon('full', on ? 'exitFull' : 'full'); $('full').dataset.tip = (on ? 'Exit full' : 'Full') + ' screen (f)'; });
api.on('mini', on => { isMini = on; cls.toggle('mini', on); });
// The laptop's next/previous media keys are deliberately not handled: they were too easy to hit by accident.

for (const [i, n] of Object.entries({ prev: 'prev', next: 'next', cc: 'cc', gearIcon: 'gear', mini: 'mini', full: 'full' })) icon(i, n);
paintVol(); paintAuto(); state();
api.initial().then(f => f && open(f));
