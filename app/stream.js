/* Plays ffmpeg's fragmented MP4 through MediaSource, keeping real timestamps so seeking behaves normally. */
class Stream {
  constructor(video, opts, onfail) {
    this.v = video; this.o = opts; this.onfail = onfail; this.run = 0;
    this.onseek = () => {
      const t = video.currentTime;
      if (this.pending != null) { // a fetch is under way and will replace the buffer
        if (Math.abs(this.pending - t) < 0.05) { clearTimeout(this.timer); return; }
      } else if (this.has(t)) { clearTimeout(this.timer); return; }
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.go(video.currentTime), 120);
    };
  }
  has(t) {
    const b = this.v.buffered;
    for (let i = 0; i < b.length; i++) if (t >= b.start(i) - 0.05 && t < b.end(i) - 0.1) return true;
    return false;
  }
  start(at) {
    this.ms = new MediaSource();
    this.v.src = this.url = URL.createObjectURL(this.ms);
    this.ms.addEventListener('sourceopen', () => {
      if (this.dead) return;
      this.ms.duration = this.o.info.duration || 1e5;
      this.v.addEventListener('seeking', this.onseek);
      if (at > 0) this.v.currentTime = at;
      clearTimeout(this.timer);
      this.go(at);
    }, { once: true });
  }
  stop() {
    this.dead = true; this.run++; clearTimeout(this.timer);
    this.abort?.abort();
    this.v.removeEventListener('seeking', this.onseek);
    URL.revokeObjectURL(this.url);
  }
  idle() { return this.sb.updating ? new Promise(r => this.sb.addEventListener('updateend', r, { once: true })) : Promise.resolve(); }
  async append(data, run) {
    for (;;) {
      await this.idle();
      if (run !== this.run) return;
      try { this.sb.appendBuffer(data); await this.idle(); return; }
      catch (e) {
        if (e.name !== 'QuotaExceededError') throw e;
        await this.trim(10); await new Promise(r => setTimeout(r, 300));
      }
    }
  }
  async trim(keep) {
    const b = this.v.buffered, edge = this.v.currentTime - keep;
    if (b.length && b.start(0) < edge - 5) { await this.idle(); if (!this.dead) { this.sb.remove(b.start(0), edge); await this.idle(); } }
  }
  mime(buf) {
    const { info } = this.o, c = [];
    if (info.video) {
      let i = -1;
      for (let k = 0; k < buf.length - 8; k++) if (buf[k] === 97 && buf[k + 1] === 118 && buf[k + 2] === 99 && buf[k + 3] === 67) { i = k; break; }
      if (i < 0) return null;
      c.push('avc1.' + [5, 6, 7].map(k => buf[i + k].toString(16).padStart(2, '0')).join(''));
    }
    if (info.audio.length) c.push('mp4a.40.2');
    return `${info.video ? 'video' : 'audio'}/mp4; codecs="${c.join(', ')}"`;
  }
  async go(at) {
    const run = ++this.run;
    this.pending = at;
    this.abort?.abort();
    const abort = this.abort = new AbortController();
    try {
      const { url, base } = await api.stream({ file: this.o.file, at, info: this.o.info, audio: this.o.audio, encode: this.o.encode });
      if (run !== this.run) return;
      const res = await fetch(url, { signal: abort.signal });
      const rd = res.body.getReader();
      let head = new Uint8Array(0), ready = false;
      for (;;) {
        const { done, value } = await rd.read();
        if (run !== this.run) return;
        if (done) break;
        let data = value;
        if (!ready) {
          const n = new Uint8Array(head.length + value.length); n.set(head); n.set(value, head.length); head = n;
          // wait for the first fragment so the whole header is present
          if (!new TextDecoder('latin1').decode(head.subarray(0, 65536)).includes('moof')) continue;
          const mime = this.mime(head);
          if (!mime || !MediaSource.isTypeSupported(mime)) throw new Error('Unsupported stream');
          if (!this.sb) this.sb = this.ms.addSourceBuffer(mime);
          else { await this.idle(); if (run !== this.run) return; if (this.ms.readyState === 'open') this.sb.abort(); this.sb.changeType(mime); }
          if (run !== this.run) return;
          await this.idle();
          this.sb.remove(0, Infinity); await this.idle();
          if (run !== this.run) return;
          // Seek again on the empty buffer: otherwise Chromium shows no video until the next keyframe
          this.v.currentTime = at;
          this.sb.timestampOffset = base;
          ready = true; data = head;
        }
        await this.append(data, run);
        if (run !== this.run) return;
        if (this.has(at)) this.pending = null;
        // hold about 40 s ahead; ffmpeg waits while we don't read
        for (;;) {
          const b = this.v.buffered;
          if (!b.length || b.end(b.length - 1) - this.v.currentTime < 40) break;
          await this.trim(60);
          await new Promise(r => setTimeout(r, 500));
          if (run !== this.run) return;
        }
      }
      if (!ready) throw new Error('Nothing decoded');
      await this.idle();
      if (run === this.run) this.pending = null;
      if (run === this.run && this.ms.readyState === 'open') this.ms.endOfStream();
    } catch (e) {
      if (run === this.run && !this.dead) this.onfail(e);
    }
  }
}
