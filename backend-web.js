/* 두드림 연결 (사이트판, 친구용): 설치 없이 브라우저만으로.
   - 노래 분석: 일꾼(engine-worker.js)이 이 컴퓨터 안에서 함 (악기 나누기 없이 원곡 소리로)
   - 노래·분석·판·점수·설정: 이 브라우저 저장소(IndexedDB)에만. 사이트(인터넷)로는 아무것도 올라가지 않음 */
(function () {
  "use strict";
  const DB_NAME = "dudrim", DB_VER = 1, CHART_V = 1;
  const DEFAULT_SETTINGS = {
    lanes: 4,
    keys: { 4: ["KeyD", "KeyF", "KeyJ", "KeyK"], 5: ["KeyD", "KeyF", "Space", "KeyJ", "KeyK"],
      6: ["KeyS", "KeyD", "KeyF", "KeyJ", "KeyK", "KeyL"], 7: ["KeyS", "KeyD", "KeyF", "Space", "KeyJ", "KeyK", "KeyL"] },
    speed: 5.0, offset: 0, visual: 0, music: 0.85, hit: 0.35, dim: 0.55, fastslow: true, diff: "normal", laneW: 1.0,
  };
  const MAX_FILE = 700 * 1024 * 1024, KEEP_ORIGINAL = 80 * 1024 * 1024;

  // ── 저장소 ──
  let _db = null;
  function db() {
    if (_db) return _db;
    _db = new Promise((resolve, reject) => {
      const r = indexedDB.open(DB_NAME, DB_VER);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains("songs")) d.createObjectStore("songs", { keyPath: "id" });
        if (!d.objectStoreNames.contains("analysis")) d.createObjectStore("analysis", { keyPath: "id" });
        if (!d.objectStoreNames.contains("charts")) d.createObjectStore("charts", { keyPath: "key" });
        if (!d.objectStoreNames.contains("audio")) d.createObjectStore("audio", { keyPath: "id" });
        if (!d.objectStoreNames.contains("kv")) d.createObjectStore("kv", { keyPath: "k" });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(new Error("이 브라우저 저장소를 열지 못했어요 (사생활 보호 창이면 일반 창으로 열어 주세요)"));
    });
    return _db;
  }
  async function run(stores, mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction(stores, mode);
      let out;
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error || new Error("저장소 오류"));
      t.onabort = () => reject(t.error && t.error.name === "QuotaExceededError" ? new Error("저장 공간이 부족해요. 안 하는 노래를 지워 주세요.") : (t.error || new Error("저장이 취소됐어요")));
      out = fn(t);
    });
  }
  const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function get(store, key) { const d = await db(); return reqP(d.transaction(store).objectStore(store).get(key)); }
  async function all(store) { const d = await db(); return reqP(d.transaction(store).objectStore(store).getAll()); }
  async function put(store, v) { return run([store], "readwrite", (t) => { t.objectStore(store).put(v); }); }

  // ── 도움 ──
  function seedOf(id) { let h = 2166136261; for (const c of id) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) % 16777216; }
  function newId() {
    const d = new Date(), p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${Math.random().toString(16).slice(2, 6)}`;
  }
  function nowText() { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; }
  function stem(name) { return String(name || "노래").replace(/\.[^.]{1,6}$/, "").trim() || "노래"; }

  // mp3 의 ID3v2 제목·가수 (없으면 파일 이름)
  function id3(ab) {
    try {
      const u = new Uint8Array(ab, 0, Math.min(ab.byteLength, 512 * 1024));
      if (u[0] !== 0x49 || u[1] !== 0x44 || u[2] !== 0x33) return {};
      const ver = u[3];
      const size = ((u[6] & 0x7f) << 21) | ((u[7] & 0x7f) << 14) | ((u[8] & 0x7f) << 7) | (u[9] & 0x7f);
      const out = {};
      let p = 10;
      const end = Math.min(u.length, 10 + size);
      const dec = (enc, bytes) => {
        if (!bytes.length) return "";
        if (enc === 1 || enc === 2) {
          let le = enc === 1;
          let b = bytes;
          if (enc === 1 && b.length >= 2) { if (b[0] === 0xff && b[1] === 0xfe) { le = true; b = b.subarray(2); } else if (b[0] === 0xfe && b[1] === 0xff) { le = false; b = b.subarray(2); } }
          return new TextDecoder(le ? "utf-16le" : "utf-16be").decode(b);
        }
        if (enc === 3) return new TextDecoder("utf-8").decode(bytes);
        // 0 = 라틴 글자. 한국 옛 파일은 여기에 EUC-KR 을 넣은 것이 많음
        if (bytes.some((x) => x > 0x7f)) { try { return new TextDecoder("euc-kr").decode(bytes); } catch (e) { /* 없음 */ } }
        return new TextDecoder("latin1").decode(bytes);
      };
      while (p + 10 <= end && ver >= 3) {
        const idv = String.fromCharCode(u[p], u[p + 1], u[p + 2], u[p + 3]);
        if (!/^[A-Z0-9]{4}$/.test(idv)) break;
        const fs = ver === 4 ? ((u[p + 4] & 0x7f) << 21) | ((u[p + 5] & 0x7f) << 14) | ((u[p + 6] & 0x7f) << 7) | (u[p + 7] & 0x7f)
          : (u[p + 4] << 24) | (u[p + 5] << 16) | (u[p + 6] << 8) | u[p + 7];
        if (fs <= 0 || p + 10 + fs > end) break;
        if (idv === "TIT2" || idv === "TPE1") {
          const body = u.subarray(p + 10, p + 10 + fs);
          const txt = dec(body[0], body.subarray(1)).replace(/\u0000/g, " ").trim();
          if (txt) out[idv === "TIT2" ? "title" : "artist"] = txt;
        }
        p += 10 + fs;
      }
      return out;
    } catch (e) { return {}; }
  }

  async function decodeAt(ab, sr, ch) {
    const C = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const ctx = new C(ch, 1, sr);
    return ctx.decodeAudioData(ab.slice(0));
  }
  function monoOf(buf) {
    const n = buf.length, ch = buf.numberOfChannels, m = new Float32Array(n);
    for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) m[i] += d[i] / ch; }
    return m;
  }
  async function fingerprint(mono, dur) {
    const n = Math.min(mono.length, 24000 * 30);
    const q = new Int16Array(n);
    for (let i = 0; i < n; i++) q[i] = Math.max(-32767, Math.min(32767, Math.round(mono[i] * 32767)));
    const h = await crypto.subtle.digest("SHA-1", q.buffer);
    return Array.from(new Uint8Array(h)).slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("") + ":" + Math.round(dur * 10);
  }
  function loudnessGain(mono, sr = 24000) {   // rg_audio.loudness_gain 과 같음
    const hop = Math.floor(sr / 10), n = Math.floor(mono.length / hop);
    if (n < 5) return 1;
    const rms = new Float64Array(n);
    for (let i = 0; i < n; i++) { let s = 0; for (let j = i * hop; j < (i + 1) * hop; j++) s += mono[j] * mono[j]; rms[i] = Math.sqrt(s / hop + 1e-12); }
    const s = Float64Array.from(rms).sort();
    const pos = (n - 1) * 0.9, lo = Math.floor(pos), hi = Math.min(n - 1, lo + 1);
    const loud = s[lo] + (s[hi] - s[lo]) * (pos - lo);
    return Math.max(0.25, Math.min(2.0, 0.16 / Math.max(loud, 1e-4)));
  }
  function wavBlob(buf) {
    const ch = buf.numberOfChannels, sr = buf.sampleRate, n = buf.length;
    const dv = new DataView(new ArrayBuffer(44 + n * ch * 2));
    const w = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    w(0, "RIFF"); dv.setUint32(4, 36 + n * ch * 2, true); w(8, "WAVE"); w(12, "fmt ");
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true); dv.setUint32(24, sr, true);
    dv.setUint32(28, sr * ch * 2, true); dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true); w(36, "data"); dv.setUint32(40, n * ch * 2, true);
    const cs = [];
    for (let c = 0; c < ch; c++) cs.push(buf.getChannelData(c));
    let o = 44;
    for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, cs[c][i])); dv.setInt16(o, v < 0 ? v * 32768 : v * 32767, true); o += 2; }
    return new Blob([dv], { type: "audio/wav" });
  }
  function levelsOf(chart) {
    const lv = {}, cnt = {};
    for (const k in chart.charts) { lv[k] = chart.charts[k].level; cnt[k] = chart.charts[k].count; }
    return [lv, cnt];
  }

  // ── 분석 일꾼 ──
  let worker = null, wseq = 0;
  const pending = new Map();
  function getWorker() {
    if (worker) return worker;
    worker = new Worker("engine-worker.js");
    worker.onmessage = (e) => {
      const m = e.data, p = pending.get(m.id);
      if (!p) return;
      if (m.type === "progress") p.progress && p.progress(m.f, m.m);
      else { pending.delete(m.id); if (m.type === "done") p.resolve(m); else p.reject(new Error(m.error)); }
    };
    worker.onerror = (e) => { for (const p of pending.values()) p.reject(new Error("분석 중 문제가 생겼어요: " + (e.message || ""))); pending.clear(); worker = null; };
    return worker;
  }
  function analyzeInWorker(pcm, dur, lanes, seed, progress) {
    return new Promise((resolve, reject) => {
      const id = ++wseq;
      pending.set(id, { resolve, reject, progress });
      getWorker().postMessage({ id, pcm, dur, lanes, seed }, [pcm.buffer]);
    });
  }
  function stopWorker() {
    if (worker) { worker.terminate(); worker = null; }
    for (const p of pending.values()) p.reject(new Error("그만두었어요."));
    pending.clear();
  }

  const BE = {
    kind: "web",
    features: { link: false, folder: false, recycle: false },
    onJobs: null, onDone: null, onNotice: null,
    _jobs: [],
    _busy: false,

    async init() {
      const got = await get("kv", "settings");
      const s = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
      if (got && got.v) {
        for (const k in got.v) {
          if (k === "keys" && got.v.keys) Object.assign(s.keys, got.v.keys);
          else if (k in s) s[k] = got.v[k];
        }
      }
      return s;
    },
    saveSettings(s) { return put("kv", { k: "settings", v: s }); },

    async listSongs(lanes) {
      const songs = await all("songs");
      for (const s of songs) {
        if (!s.levels || !s.levels[lanes]) {
          try {
            const ch = await this._chart(s.id, lanes);
            const [lv, cnt] = levelsOf(ch);
            s.levels = Object.assign({}, s.levels, { [lanes]: lv });
            s.counts = Object.assign({}, s.counts, { [lanes]: cnt });
            await put("songs", s);
          } catch (e) { /* 망가진 곡은 그대로 */ }
        }
      }
      return songs.map((s) => ({
        id: s.id, title: s.title, artist: s.artist, dur: s.dur, bpm: s.bpm, added: s.added, source: s.source,
        levels: (s.levels || {})[lanes] || {}, counts: (s.counts || {})[lanes] || {}, best: (s.best || {})[lanes] || {},
      })).sort((a, b) => (a.added < b.added ? 1 : -1));
    },
    async _chart(id, lanes) {
      const key = id + ":" + lanes;
      const rec = await get("charts", key);
      if (rec && rec.cv === CHART_V) return rec.chart;
      const an = await get("analysis", id);
      if (!an) throw new Error("분석 자료가 없어요");
      const chart = window.DudrimEngine.makeCharts(an.A, lanes, seedOf(id));
      await put("charts", { key, cv: CHART_V, chart });
      return chart;
    },
    async getChart(id, lanes) {
      const chart = await this._chart(id, lanes);
      const s = await get("songs", id);
      return { info: { title: s.title, artist: s.artist, gain: s.gain }, chart, best: (s.best || {})[lanes] || {} };
    },
    async getAudio(id) {
      const a = await get("audio", id);
      if (!a) throw new Error("소리 자료가 없어요");
      return a.blob.arrayBuffer();
    },
    async saveScore(id, body) {
      const s = await get("songs", id);
      const lanes = String(body.lanes), diff = body.diff;
      s.best = s.best || {};
      s.best[lanes] = s.best[lanes] || {};
      let cur = s.best[lanes][diff] || {};
      const isNew = body.score > (cur.score == null ? -1 : cur.score);
      const plays = (cur.plays || 0) + 1;
      if (isNew) {
        cur = { score: body.score, acc: body.acc, combo: body.combo, grade: body.grade, full: body.full, allperfect: body.allperfect, counts: body.counts, date: nowText().slice(0, 16) };
      }
      cur.plays = plays;
      cur.fullEver = !!(cur.fullEver || body.full);
      s.best[lanes][diff] = cur;
      await put("songs", s);
      return { best: cur, newRecord: isNew };
    },
    async rename(id, title, artist) {
      const s = await get("songs", id);
      if (title != null && String(title).trim()) s.title = String(title).trim().slice(0, 120);
      if (artist != null) s.artist = String(artist).trim().slice(0, 80);
      await put("songs", s);
    },
    async remove(id) {
      const d = await db();
      const keys = await reqP(d.transaction("charts").objectStore("charts").getAllKeys());
      await run(["songs", "analysis", "charts", "audio"], "readwrite", (t) => {
        t.objectStore("songs").delete(id);
        t.objectStore("analysis").delete(id);
        t.objectStore("audio").delete(id);
        for (const k of keys) if (String(k).startsWith(id + ":")) t.objectStore("charts").delete(k);
      });
    },
    async usage() {
      try { const e = await navigator.storage.estimate(); return e.usage || 0; } catch (e) { return null; }
    },

    jobs() { return this._jobs.slice(); },
    _emit() { if (this.onJobs) this.onJobs(this.jobs()); },
    cancel(id) {
      const j = this._jobs.find((x) => x.id === id);
      if (!j) return;
      j.cancel = true;
      if (j.state === "wait") { j.state = "fail"; j.msg = "그만두었어요."; }
      if (j.state === "run") stopWorker();
      this._emit();
    },
    forget(id) { this._jobs = this._jobs.filter((x) => !(x.id === id && (x.state === "done" || x.state === "fail"))); this._emit(); },
    addLink() { return Promise.reject(new Error("이 사이트에서는 링크로 넣을 수 없어요. 노래 파일을 넣어 주세요.")); },
    addFiles(files) {
      for (const f of files) this._jobs.unshift({ id: "w" + Math.random().toString(16).slice(2), label: f.name, file: f, state: "wait", msg: "기다리는 중", p: 0 });
      this._emit();
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
      this._pump();
    },
    async _pump() {
      if (this._busy) return;
      this._busy = true;
      try {
        for (;;) {
          const j = this._jobs.slice().reverse().find((x) => x.state === "wait");
          if (!j) break;
          try { await this._process(j); } catch (e) {
            j.state = "fail";
            j.msg = j.cancel ? "그만두었어요." : (e && e.message) || "처리하지 못했어요";
          }
          j.file = null;
          this._emit();
        }
      } finally { this._busy = false; }
    },
    async _process(j) {
      const step = (p, msg) => { if (j.cancel) throw new Error("그만두었어요."); j.state = "run"; j.p = p; j.msg = msg; this._emit(); };
      step(0.02, "소리 읽는 중");
      if (j.file.size > MAX_FILE) throw new Error("파일이 너무 커요 (700MB 까지)");
      const ab = await j.file.arrayBuffer();
      let b24;
      try { b24 = await decodeAt(ab, 24000, 1); } catch (e) {
        throw new Error("소리나 영상 파일이 아니거나, 이 브라우저가 열 수 없는 형식이에요. (mp3·m4a·wav·flac·ogg 를 권해요)");
      }
      const dur = b24.duration;
      if (dur < 10) throw new Error("노래가 너무 짧아요 (10초 넘는 노래만 넣을 수 있어요).");
      if (dur > 20 * 60) throw new Error("노래가 너무 길어요 (20분까지 넣을 수 있어요).");
      const mono = monoOf(b24);
      let peak = 0;
      for (let i = 0; i < mono.length; i += 11) peak = Math.max(peak, Math.abs(mono[i]));
      if (peak < 1e-4) throw new Error("이 파일에는 소리가 없어요.");
      step(0.1, "같은 노래가 있는지 보는 중");
      const fp = await fingerprint(mono, dur);
      const dup = (await all("songs")).find((s) => s.fp === fp);
      if (dup) { j.state = "done"; j.p = 1; j.msg = "이미 넣은 노래예요"; j.song = dup.id; this._emit(); if (this.onDone) await this.onDone(j); return; }
      const gain = loudnessGain(mono);
      const tags = j.title ? { title: j.title, artist: j.artist } : (/\.mp3$/i.test(j.file.name || j.label) ? id3(ab) : {});
      const settings = await this.init();
      const id = newId();
      step(0.15, "박자·소리 분석 중");
      const res = await analyzeInWorker(mono, dur, settings.lanes, seedOf(id), (f, m) => step(0.15 + 0.75 * f, m));
      step(0.92, "저장하는 중");
      let audio;
      if (j.file.size <= KEEP_ORIGINAL) audio = { id, blob: j.file, kind: "orig" };
      else { const b44 = await decodeAt(ab, 44100, 2); audio = { id, blob: wavBlob(b44), kind: "wav" }; }
      const [lv, cnt] = levelsOf(res.chart);
      const song = {
        id, title: (tags.title || stem(j.label)).slice(0, 120), artist: (tags.artist || "").slice(0, 80), dur: res.A.dur, bpm: res.A.bpm,
        gain: Math.round(gain * 1000) / 1000, added: nowText(), source: j.source || { type: "file", name: j.label }, fp,
        levels: { [settings.lanes]: lv }, counts: { [settings.lanes]: cnt }, best: {}, engine: "js",
      };
      await run(["songs", "analysis", "charts", "audio"], "readwrite", (t) => {
        t.objectStore("audio").put(audio);
        t.objectStore("analysis").put({ id, A: res.A });
        t.objectStore("charts").put({ key: id + ":" + settings.lanes, cv: CHART_V, chart: res.chart });
        t.objectStore("songs").put(song);
      });
      j.state = "done"; j.p = 1; j.msg = "다 됐어요"; j.song = id;
      this._emit();
      if (this.onDone) await this.onDone(j);
    },
  };
  window.DudrimBackend = BE;
})();
