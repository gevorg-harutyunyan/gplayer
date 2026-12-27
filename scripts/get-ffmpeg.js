// Downloads the Windows ffmpeg build the player bundles (too large to keep in git).
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const URL_ = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-win32-x64.gz';
const SHA256 = '04e1307997530f9cf2fe35cba2ca7e8875ca91da02f89d6c7243df819c94ad00';
const out = path.join(__dirname, '..', 'bin', 'win', 'ffmpeg.exe');
(async () => {
  if (fs.existsSync(out)) return;
  console.log('Downloading ffmpeg...');
  const res = await fetch(URL_);
  if (!res.ok) throw new Error('ffmpeg download failed: ' + res.status);
  const exe = zlib.gunzipSync(Buffer.from(await res.arrayBuffer()));
  if (crypto.createHash('sha256').update(exe).digest('hex') !== SHA256) throw new Error('ffmpeg checksum mismatch');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, exe);
})().catch(e => { console.error(e.message); process.exit(1); });
