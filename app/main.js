const { app, BrowserWindow, ipcMain, dialog, shell, screen, powerSaveBlocker, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

const VIDEO = ['mp4', 'mkv', 'webm', 'mov', 'avi', 'm4v', 'wmv', 'flv', 'mpg', 'mpeg', 'ts', 'm2ts', 'mts', '3gp', 'ogv', 'vob'];
const AUDIO = ['mp3', 'm4a', 'flac', 'wav', 'ogg', 'opus', 'aac', 'wma'];
const MEDIA = new Set([...VIDEO, ...AUDIO]);
const SUBS = ['srt', 'vtt', 'ass', 'ssa'];
const ext = f => path.extname(f).slice(1).toLowerCase();

const FFMPEG = process.platform !== 'win32' ? 'ffmpeg'
  : app.isPackaged ? path.join(process.resourcesPath, 'ffmpeg.exe')
  : path.join(__dirname, '..', 'bin', 'win', 'ffmpeg.exe');

let win, pending = null, blocker = null, normalBounds = null, wasMaximized = false;

function fileFromArgs(argv, cwd) {
  for (const a of argv.slice(1).reverse()) {
    if (a.startsWith('-')) continue;
    const p = path.resolve(cwd, a);
    try { if (MEDIA.has(ext(p)) && fs.statSync(p).isFile()) return p; } catch {}
  }
  return null;
}

/* ---------- ffmpeg ---------- */
function run(args, limit = 64e6) {
  return new Promise(resolve => {
    const p = spawn(FFMPEG, ['-hide_banner', '-nostdin', ...args], { windowsHide: true });
    const out = []; let size = 0, err = '';
    p.stdout.on('data', d => { size += d.length; if (size > limit) p.kill(); else out.push(d); });
    p.stderr.on('data', d => { err = (err + d).slice(-200000); });
    p.on('error', e => resolve({ out: Buffer.alloc(0), err: String(e) }));
    p.on('close', () => resolve({ out: Buffer.concat(out), err }));
  });
}

async function probe(file) {
  const { err } = await run(['-i', file]);
  const info = { duration: 0, start: 0, video: null, audio: [], subs: [], chapters: [] };
  const d = err.match(/Duration: (\d+):(\d+):([\d.]+)(?:, start: (-?[\d.]+))?/);
  if (d) { info.duration = d[1] * 3600 + d[2] * 60 + +d[3]; info.start = +(d[4] || 0); }
  let last = null;
  for (const line of err.split(/\r?\n/)) {
    let m;
    if ((m = line.match(/Chapter #\d+:\d+: start (-?[\d.]+), end/))) {
      last = { start: Math.max(0, +m[1]), title: '' }; info.chapters.push(last);
    } else if ((m = line.match(/Stream #0:\d+(?:\[\w+\])?(?:\((\w+)\))?: (Video|Audio|Subtitle): (\w+)(.*)/))) {
      const [, lang, kind, codec, rest] = m;
      last = { lang: lang && lang !== 'und' ? lang : '', codec, title: '', def: /\(default\)/.test(rest) };
      if (kind === 'Video') {
        if (/attached pic/.test(rest)) { last = null; continue; }
        const size = rest.match(/, (\d+)x(\d+)/);
        if (size) { last.w = +size[1]; last.h = +size[2]; }
        last.tenBit = /p1[02]/.test(rest);
        last.fps = +((rest.match(/([\d.]+) fps/) || [])[1] || 25);
        if (!info.video) info.video = last;
      } else if (kind === 'Audio') { last.index = info.audio.length; info.audio.push(last); }
      else {
        last.index = info.subs.length;
        last.bitmap = /pgs|dvd|dvb|xsub/.test(codec);
        info.subs.push(last);
      }
    } else if (last && (m = line.match(/^\s+title\s*: (.+)/)) && !last.title) last.title = m[1].trim();
  }
  return info;
}

/* Local stream for formats Chromium cannot decode. Loopback only, one-time ids. */
const jobs = new Map();
const server = http.createServer((req, res) => {
  const job = jobs.get(req.url.slice(1));
  if (!job) { res.writeHead(404); return res.end(); }
  const p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...job], { windowsHide: true });
  p.stderr.on('data', () => {});
  p.on('error', () => res.destroy());
  res.writeHead(200, { 'Content-Type': 'video/mp4', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
  p.stdout.pipe(res);
  res.on('close', () => p.kill());
});

async function startStream({ file, at, info, audio, encode }) {
  const S = Math.max(0, at).toFixed(3);
  let base = +S;
  const copy = info.video && !encode;
  if (copy) {
    // (dts, because the output is shifted so its first dts is zero)
    // Copied video can only begin on a keyframe: ask ffmpeg which one it will land on.
    const { out } = await run(['-loglevel', 'error', '-ss', S, '-noaccurate_seek', '-i', file,
      '-map', '0:v:0', '-c', 'copy', '-frames:v', '1', '-copyts', '-f', 'framecrc', '-']);
    const t = out.toString();
    const tb = t.match(/#tb 0: (\d+)\/(\d+)/), row = t.match(/^0,\s*(-?\d+),\s*(-?\d+)/m);
    if (tb && row) base = Math.max(0, row[1] * tb[1] / tb[2] - info.start);
  }
  const args = ['-fflags', '+genpts', '-ss', S, ...(copy ? ['-noaccurate_seek'] : []), '-i', file, '-sn', '-dn', '-map_chapters', '-1'];
  if (info.video) {
    args.push('-map', '0:v:0');
    if (copy) args.push('-c:v', 'copy');
    else args.push('-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-g', '50', '-vf', "scale='trunc(min(1920,iw)/2)*2':-2");
  }
  if (info.audio.length) args.push('-map', `0:a:${audio}`, '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '192k');
  args.push('-avoid_negative_ts', 'make_zero', '-movflags', 'empty_moov+default_base_moof+frag_keyframe',
    '-frag_duration', '500000', '-f', 'mp4', 'pipe:1');
  const id = crypto.randomBytes(16).toString('hex');
  jobs.clear(); jobs.set(id, args);
  return { url: `http://127.0.0.1:${server.address().port}/${id}`, base };
}

/* ---------- files ---------- */
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
function readText(file) {
  const b = fs.readFileSync(file);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch { return new TextDecoder('windows-1251').decode(b); }
}

ipcMain.handle('load', async (_, file) => {
  file = path.resolve(file);
  if (!fs.existsSync(file)) throw new Error('File not found');
  const dir = path.dirname(file), stem = path.parse(file).name.toLowerCase();
  let names = [];
  try { names = fs.readdirSync(dir).sort(collator.compare); } catch {}
  const isVideo = VIDEO.includes(ext(file));
  const list = names.filter(n => (isVideo ? VIDEO : AUDIO).includes(ext(n))).map(n => path.join(dir, n));
  const i = list.indexOf(file);
  const side = names.filter(n => SUBS.includes(ext(n)) && n.toLowerCase().startsWith(stem)).map(n => ({ file: path.join(dir, n), name: n }));
  const info = await probe(file);
  win.setTitle(path.basename(file));
  return { file, name: path.parse(file).name, url: pathToFileURL(file).href, info, side,
    prev: i > 0 ? list[i - 1] : null, next: i >= 0 && i < list.length - 1 ? list[i + 1] : null };
});
ipcMain.handle('stream', (_, o) => startStream(o));
ipcMain.handle('subs', async (_, { file, index }) => {
  if (index == null && ['srt', 'vtt'].includes(ext(file))) return readText(file);
  const { out } = await run(['-loglevel', 'error', '-i', file, '-map', `0:s:${index || 0}`, '-f', 'webvtt', '-']);
  return out.toString('utf8');
});
ipcMain.handle('thumb', async (_, { file, t }) => {
  const { out } = await run(['-loglevel', 'error', '-ss', String(t), '-i', file, '-map', '0:v:0', '-frames:v', '1',
    '-vf', 'scale=240:-2', '-f', 'mjpeg', '-']);
  return out.length ? 'data:image/jpeg;base64,' + out.toString('base64') : null;
});
ipcMain.handle('pick', async (_, subs) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: subs
    ? [{ name: 'Subtitles', extensions: SUBS }]
    : [{ name: 'Video and audio', extensions: [...MEDIA] }, { name: 'All files', extensions: ['*'] }] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('initial', () => { const f = pending; pending = null; return f; });
ipcMain.on('reveal', (_, f) => shell.showItemInFolder(f));
ipcMain.on('defaults', () => shell.openExternal('ms-settings:defaultapps'));

/* ---------- window ---------- */
ipcMain.on('playing', (_, on) => {
  if (on && blocker == null) blocker = powerSaveBlocker.start('prevent-display-sleep');
  if (!on && blocker != null) { powerSaveBlocker.stop(blocker); blocker = null; }
});
function exitMini() {
  if (!normalBounds) return;
  win.setAlwaysOnTop(false); win.setMinimumSize(480, 270);
  win.setBounds(normalBounds); normalBounds = null;
  if (wasMaximized) win.maximize();
  win.webContents.send('mini', false);
}
ipcMain.on('win', (_, cmd, arg) => {
  if (cmd === 'min') win.minimize();
  if (cmd === 'max') { if (normalBounds) exitMini(); else win.isMaximized() ? win.unmaximize() : win.maximize(); }
  if (cmd === 'close') win.close();
  if (cmd === 'full') { exitMini(); win.setFullScreen(arg ?? !win.isFullScreen()); }
  if (cmd === 'mini') {
    if (normalBounds) return exitMini();
    const enter = () => {
      wasMaximized = win.isMaximized(); if (wasMaximized) win.unmaximize();
      normalBounds = win.getBounds();
      const a = screen.getDisplayMatching(normalBounds).workArea, w = 420, h = Math.round(w / (arg || 16 / 9));
      win.setMinimumSize(260, 146);
      win.setBounds({ x: a.x + a.width - w - 20, y: a.y + a.height - h - 20, width: w, height: h });
      win.setAlwaysOnTop(true, 'floating');
      win.webContents.send('mini', true);
    };
    if (win.isFullScreen()) { win.once('leave-full-screen', enter); win.setFullScreen(false); } else enter();
  }
  if (cmd === 'fit') {
    if (normalBounds || win.isMaximized() || win.isFullScreen()) return;
    const b = win.getBounds(), a = screen.getDisplayMatching(b).workArea;
    const k = Math.min(1, a.width * 0.75 / arg.w, a.height * 0.8 / arg.h);
    const w = Math.max(640, Math.round(arg.w * k)), h = Math.max(360, Math.round(arg.h * k));
    win.setBounds({ x: Math.round(a.x + (a.width - w) / 2), y: Math.round(a.y + (a.height - h) / 2), width: w, height: h });
  }
});

function openInWindow(f) {
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  if (f) win.webContents.send('open', f);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_, argv, cwd) => {
    const f = fileFromArgs(argv, cwd);
    if (win) openInWindow(f);
  });
  pending = fileFromArgs(process.argv, process.cwd());
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    win = new BrowserWindow({
      width: 1120, height: 630, minWidth: 480, minHeight: 270, frame: false, backgroundColor: '#000', show: false,
      icon: path.join(__dirname, 'icon.png'),
      webPreferences: { preload: path.join(__dirname, 'preload.js'), autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false }
    });
    win.once('ready-to-show', () => win.show());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', e => e.preventDefault());
    win.on('enter-full-screen', () => win.webContents.send('full', true));
    win.on('leave-full-screen', () => win.webContents.send('full', false));
    win.on('closed', () => app.quit());
    win.loadFile(path.join(__dirname, 'index.html'));
  });
  app.on('window-all-closed', () => app.quit());
}
