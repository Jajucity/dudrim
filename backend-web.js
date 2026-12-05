/* 두드림 연결 (사이트판, 친구용): 설치 없이 브라우저만으로.
   - 노래 분석: 일꾼(engine-worker.js)이 이 컴퓨터 안에서 함 (악기 나누기 없이 원곡 소리로)
   - 노래·분석·판·점수·설정: 이 브라우저 저장소(IndexedDB)에만. 사이트(인터넷)로는 아무것도 올라가지 않음 */
(function () {
  "use strict";
  const DB_NAME = "dudrim", DB_VER = 1, CHART_V = 3;     // 3: 줄 배치를 노래 내용으로 (내 PC 판·친구판·사이트판 같은 노래면 같은 판)
  // 분석 방식 번호: 올라가면 넣어 둔 노래를 저장된 소리로 다시 분석 (1 = 원곡 가락 → 긴 노트·줄 오르내림)
  const AV = 1;
  const SEPV = 3;     // 정밀 분석 방식 번호 (3: 내 PC 판과 같은 FFmpeg 로 푼 16비트 소리·같은 나누기 → 같은 판, 그 소리로 재생)
  const DEFAULT_SETTINGS = {
    lanes: 4,
    keys: { 4: ["KeyD", "KeyF", "KeyJ", "KeyK"], 5: ["KeyD", "KeyF", "Space", "KeyJ", "KeyK"],
      6: ["KeyS", "KeyD", "KeyF", "KeyJ", "KeyK", "KeyL"], 7: ["KeyS", "KeyD", "KeyF", "Space", "KeyJ", "KeyK", "KeyL"] },
    speed: 5.0, offset: 0, visual: 0, music: 0.85, hit: 0.35, dim: 0.55, fastslow: true, diff: "normal", laneW: 1.0,
    hitMode: "same", hitGains: {},
    fieldAlpha: 0.3,      // 노트 창 투명도
    video: true,          // 배경 영상 보이기
    fx: 1,                // 타격 효과 세기 (0 = 끔)
    shake: true,          // 화면 흔들림
    fxVol: 0.5,           // 효과음 크기 (0 = 끔)
    precise: false,       // 정밀 분석(악기 나누기) — 친구판 프로그램에서만
    noteShape: "bar",     // 노트 모양: bar(지금 모양·막대) · circle(원) · square(사각형) · custom(직접 그린 모양, 1.6.0)
    noteDraw: null,       // 직접 그린 노트 모양 (notedraw.js): {v: 1, ar: 가로÷세로, p: [[x, y, …], …]} (0~1000 정수) 또는 없음
    noteImg: null,        // 노트 사진(모두 같게): {id, cx, cy, z, r} (자르기 값) 또는 없음
    noteImgs: [],         // 최근 쓴 노트 사진 (최근 것부터: 노트에 쓰는 사진 + 안 쓰는 최근 사진 몇 개)
    noteImgMode: "same",  // 노트 사진 넣는 방식: same(모두 같게) · lane(줄마다) · each(노트마다)
    noteImgLanes: [],     // 줄마다 사진: 왼쪽 줄부터 {id, cx, cy, z, r} 또는 없음
    noteImgSet: [],       // 노트마다 사진들 (12장까지)
    noteImgOrder: "shuffle",  // 노트마다 나오는 차례: shuffle(섞어서) · seq(차례대로)
    hitShape: "auto",     // 치는 곳 모양: auto(노트 모양 따라) · line(선) · circle(원) · square(사각형)
    noteBorder: "lane",   // 사진 노트 테두리: lane(줄 색) · one(한 가지 색) · perlane(줄마다) · none(없음)
    noteBorderColor: "#ffffff",   // one 일 때 테두리 색
    noteBorderColors: [], // perlane 일 때 줄마다 색 (줄 순서)
    hitColor: "auto",     // 치는 곳 색: auto(기본: 원·사각형은 줄 색, 선은 예전 판정선) · one(한 가지 색) · perlane(줄마다)
    hitColorOne: "#ffffff",   // one 일 때 치는 곳 색
    hitColors: [],        // perlane 일 때 줄마다 치는 곳 색 (줄 순서)
    // 노트 다시 만들기 창에서 마지막으로 고른 값 (다음 노래에도 그대로 · 박자 빠르기는 노래마다라 여기 없음)
    chartOpts: { amount: "normal", focus: "all", holds: "normal", chords: "normal" },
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

  // 글자 풀기: UTF-8 이 아니면 한국 옛 파일에 많은 EUC-KR, 그것도 아니면 라틴 글자
  function decText(bytes) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch (e) { /* 다음 */ }
    if (bytes.some((x) => x > 0x7f)) { try { return new TextDecoder("euc-kr").decode(bytes); } catch (e) { /* 다음 */ } }
    return new TextDecoder("latin1").decode(bytes);
  }
  const clean = (t) => String(t || "").replace(/\u0000/g, " ").trim();

  // flac·ogg·opus 의 Vorbis 주석: TITLE=… ARTIST=…
  function vorbisComments(u, p, end) {
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength), out = {};
    if (p + 4 > end) return out;
    p += 4 + dv.getUint32(p, true);
    if (p + 4 > end) return out;
    const n = dv.getUint32(p, true);
    p += 4;
    for (let i = 0; i < n && p + 4 <= end; i++) {
      const L = dv.getUint32(p, true);
      p += 4;
      if (L > end - p) break;
      const kv = new TextDecoder("utf-8").decode(u.subarray(p, p + L));
      p += L;
      const eq = kv.indexOf("=");
      if (eq <= 0) continue;
      const k = kv.slice(0, eq).toUpperCase(), v = clean(kv.slice(eq + 1));
      if (k === "TITLE" && v && !out.title) out.title = v;
      if (k === "ARTIST" && v && !out.artist) out.artist = v;
    }
    return out;
  }
  function flacTags(u) {
    let p = 4;
    for (let i = 0; i < 64 && p + 4 <= u.length; i++) {
      const last = u[p] & 0x80, type = u[p] & 0x7f, len = (u[p + 1] << 16) | (u[p + 2] << 8) | u[p + 3];
      if (type === 4) return vorbisComments(u, p + 4, Math.min(u.length, p + 4 + len));
      p += 4 + len;
      if (last) break;
    }
    return {};
  }
  function oggTags(u) {
    // 앞쪽 쪽(page)들의 알맹이를 이어 붙인 뒤 주석 머리(OpusTags / \x03vorbis)를 찾음
    const parts = [];
    let p = 0, total = 0;
    for (let i = 0; i < 64 && p + 27 <= u.length && total < (1 << 20); i++) {
      if (u[p] !== 0x4f || u[p + 1] !== 0x67 || u[p + 2] !== 0x67 || u[p + 3] !== 0x53) break;
      const nseg = u[p + 26];
      let len = 0;
      for (let k = 0; k < nseg; k++) len += u[p + 27 + k];
      const d0 = p + 27 + nseg;
      parts.push(u.subarray(d0, Math.min(u.length, d0 + len)));
      total += len;
      p = d0 + len;
    }
    const buf = new Uint8Array(total);
    let o = 0;
    for (const x of parts) { buf.set(x, o); o += x.length; }
    const find = (sig) => {
      outer: for (let i = 0; i + sig.length <= buf.length; i++) {
        for (let k = 0; k < sig.length; k++) if (buf[i + k] !== sig.charCodeAt(k)) continue outer;
        return i;
      }
      return -1;
    };
    let i = find("OpusTags");
    if (i >= 0) return vorbisComments(buf, i + 8, buf.length);
    i = find("\x03vorbis");
    if (i >= 0) return vorbisComments(buf, i + 7, buf.length);
    return {};
  }
  function wavTags(u) {
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength), out = {};
    const t4 = (o) => String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]);
    let p = 12;
    while (p + 8 <= u.length) {
      const id = t4(p), size = dv.getUint32(p + 4, true);
      if (id === "LIST" && t4(p + 8) === "INFO") {
        let q = p + 12;
        while (q + 8 <= Math.min(u.length, p + 8 + size)) {
          const sid = t4(q), ss = dv.getUint32(q + 4, true);
          const txt = clean(decText(u.subarray(q + 8, Math.min(u.length, q + 8 + ss))));
          if (sid === "INAM" && txt) out.title = txt;
          if (sid === "IART" && txt) out.artist = txt;
          q += 8 + ss + (ss & 1);
        }
        break;
      }
      p += 8 + size + (size & 1);
    }
    return out;
  }
  function mp4Tags(u) {
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength), out = {};
    const t4 = (o) => String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]);
    const walk = (p, end, depth) => {
      while (p + 8 <= end && depth < 8) {
        let size = dv.getUint32(p), hdr = 8;
        const type = t4(p + 4);
        if (size === 1) { size = Number(dv.getBigUint64(p + 8)); hdr = 16; } else if (size === 0) size = end - p;
        if (size < hdr || p + size > end) break;
        if (type === "moov" || type === "udta" || type === "ilst") walk(p + hdr, p + size, depth + 1);
        else if (type === "meta") walk(p + hdr + 4, p + size, depth + 1);
        else if (type === "©nam" || type === "©ART") {
          let q = p + hdr;
          while (q + 16 <= p + size) {
            const ds = dv.getUint32(q);
            if (ds < 16 || q + ds > p + size) break;
            if (t4(q + 4) === "data") {
              const txt = clean(new TextDecoder("utf-8").decode(u.subarray(q + 16, q + ds)));
              const key = type === "©nam" ? "title" : "artist";
              if (txt && !out[key]) out[key] = txt;
              break;
            }
            q += ds;
          }
        }
        p += size;
      }
    };
    walk(0, u.length, 0);
    return out;
  }
  function id3v1(u) {
    if (u.length < 128) return {};
    const b = u.length - 128;
    if (u[b] !== 0x54 || u[b + 1] !== 0x41 || u[b + 2] !== 0x47) return {};
    const field = (o) => { let e = o + 30; while (e > o && (u[e - 1] === 0 || u[e - 1] === 0x20)) e--; return clean(decText(u.subarray(o, e))); };
    const out = {}, t = field(b + 3), a = field(b + 33);
    if (t) out.title = t;
    if (a) out.artist = a;
    return out;
  }
  // 노래 파일 안의 제목·가수 (mp3 · m4a·mp4 · flac · ogg·opus · wav). 없으면 {} → 파일 이름을 씀
  function readTags(ab, name) {
    try {
      const u = new Uint8Array(ab);
      if (u.length < 16) return {};
      const t4 = (o) => String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]);
      if (u[0] === 0x49 && u[1] === 0x44 && u[2] === 0x33) {
        const t = id3(ab);
        return t.title ? t : Object.assign(id3v1(u), t);
      }
      if (t4(0) === "fLaC") return flacTags(u);
      if (t4(0) === "OggS") return oggTags(u);
      if (t4(0) === "RIFF" && t4(8) === "WAVE") return wavTags(u);
      if (t4(4) === "ftyp") return mp4Tags(u);
      if (/\.mp3$/i.test(name || "")) return id3v1(u);
    } catch (e) { /* 못 읽으면 파일 이름 */ }
    return {};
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
  // 판 설정 이름표 (처음 판 = "") · 저장할 판 기록 (설정이 있을 때만 opt 를 적음)
  function optKey(o) { return o ? JSON.stringify(o) : ""; }
  function chartRec(key, chart, ok) { return ok ? { key, cv: CHART_V, opt: ok, chart } : { key, cv: CHART_V, chart }; }

  // ── 배경 영상 ──
  // 저장: audio 저장소에 "v:<곡>" = 원래 영상(링크로 받은 영상·넣은 영상 파일), "vc:<곡>" = 바꾼 영상
  // 곡 기록: vOrig {from, name, w, h, offset}, vCustom {name, url, w, h, offset, auto}, vOff(이 노래에서 끔), vFail, vVer
  function videoSummary(s) {
    const c = s.vCustom, o = s.vOrig, cur = c || o;
    return { has: !!cur, kind: c ? "custom" : o ? "orig" : null, from: o ? o.from : null, name: c ? c.name : null,
      off: !!s.vOff, offset: cur ? (cur.offset || 0) : 0, fail: s.vFail || null, hasOrig: !!o, hasCustom: !!c, ver: s.vVer || 0 };
  }
  const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|avi|wmv|flv|ts|mts|m2ts|3gp|ogv|mpg|mpeg)$/i;
  // 이 브라우저가 틀 수 있는 영상인지 (첫 그림까지 풀어 봄) → { w, h, dur } 또는 null
  function probeVideo(blob) {
    return new Promise((resolve) => {
      const v = document.createElement("video");
      v.muted = true;
      v.preload = "auto";
      const url = URL.createObjectURL(blob);
      let done = false;
      const fin = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(t);
        const r = ok && v.videoWidth > 0 ? { w: v.videoWidth, h: v.videoHeight, dur: v.duration } : null;
        v.removeAttribute("src");
        v.load();
        URL.revokeObjectURL(url);
        resolve(r);
      };
      const t = setTimeout(() => fin(v.readyState >= 2), 10000);
      v.onloadeddata = () => fin(true);
      v.onerror = () => fin(false);
      v.src = url;
    });
  }
  // 소리 시작 곡선 (10ms 칸): 크기(로그)가 커지는 정도
  function onsetEnv(mono, sr) {
    const hop = Math.round(sr * 0.01), win = hop * 2;
    const n = Math.max(0, Math.floor((mono.length - win) / hop));
    const e = new Float32Array(n);
    let prevL = 0;
    for (let i = 0; i < n; i++) {
      let s = 0;
      const o = i * hop;
      for (let k = 0; k < win; k++) { const x = mono[o + k]; s += x * x; }
      const L = Math.log(1e-7 + s / win);
      e[i] = i ? Math.max(0, L - prevL) : 0;
      prevL = L;
    }
    return e;
  }
  // 두 곡선을 맞대어 가장 잘 맞는 어긋남 L (b[i+L] ≈ a[i]), 비교 값 r. a=노래, b=영상 속 소리, 칸 = step
  function corrLags(a, b, lo, hi) {
    const out = new Float32Array(hi - lo + 1);
    const ca = new Float64Array(a.length + 1), cb = new Float64Array(b.length + 1);
    for (let i = 0; i < a.length; i++) ca[i + 1] = ca[i] + a[i] * a[i];
    for (let i = 0; i < b.length; i++) cb[i + 1] = cb[i] + b[i] * b[i];
    for (let L = lo; L <= hi; L++) {
      const i0 = Math.max(0, -L), i1 = Math.min(a.length, b.length - L);
      if (i1 - i0 < 300) { out[L - lo] = 0; continue; }       // 겹치는 곳이 너무 짧으면 안 봄
      let s = 0;
      for (let i = i0; i < i1; i++) s += a[i] * b[i + L];
      const den = Math.sqrt((ca[i1] - ca[i0]) * (cb[i1 + L] - cb[i0 + L])) || 1;
      out[L - lo] = s / den;
    }
    return out;
  }
  function zeroMean(e, w) {        // 1초 둘레 평균을 빼서 소리 크기 차이를 없앰
    const n = e.length, c = new Float64Array(n + 1), o = new Float32Array(n);
    for (let i = 0; i < n; i++) c[i + 1] = c[i] + e[i];
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - w), b = Math.min(n, i + w + 1); o[i] = Math.max(0, e[i] - (c[b] - c[a]) / (b - a)); }
    return o;
  }
  function decim(e, k) { const n = Math.floor(e.length / k), o = new Float32Array(n); for (let i = 0; i < n; i++) { let m = 0; for (let j = 0; j < k; j++) m += e[i * k + j]; o[i] = m / k; } return o; }
  function smooth(e, r) {           // 앞뒤 r 칸 평균 (numpy convolve 'same' 과 같게)
    const n = e.length, o = new Float32Array(n), w = 2 * r + 1;
    for (let i = 0; i < n; i++) { let s = 0; for (let j = i - r; j <= i + r; j++) if (j >= 0 && j < n) s += e[j]; o[i] = s / w; }
    return o;
  }
  // 노래(24kHz 모노)와 영상 속 소리(24kHz 모노) → 영상 시간 - 노래 시간 (초), 못 맞추면 null (내 PC 판 rg_audio.align_offset 과 같은 방법)
  // 거칠게(부드럽게 한 곡선, 40ms 칸) 찾은 뒤 10ms 칸으로 다듬음. 같은 노래면 비교 값이 0.9 넘게, 다른 노래는 0.65 아래였음
  function alignOffset(song, vid) {
    const A = zeroMean(onsetEnv(song, 24000), 50), B = zeroMean(onsetEnv(vid, 24000), 50);
    if (A.length < 500 || B.length < 500) return null;
    const a4 = decim(smooth(A, 3), 4), b4 = decim(smooth(B, 3), 4);
    const lo = -Math.min(a4.length - 75, 3000), hi = Math.min(b4.length - 75, 7500);   // 영상이 노래보다 2분 늦게 ~ 5분 일찍 시작
    if (hi < lo) return null;
    const r = corrLags(a4, b4, lo, hi);
    let bi = 0;
    for (let i = 1; i < r.length; i++) if (r[i] > r[bi]) bi = i;
    let second = 0;
    for (let i = 0; i < r.length; i++) if (Math.abs(i - bi) > 25 && r[i] > second) second = r[i];
    const best = r[bi];
    if (!(best >= 0.75) || (best < 0.85 && best < second * 1.05)) return null;     // 같은 노래가 아닌 것 같음
    const L4 = bi + lo;
    const r1 = corrLags(smooth(A, 1), smooth(B, 1), L4 * 4 - 8, L4 * 4 + 8);       // 10ms 칸으로 다듬기
    let bj = 0;
    for (let i = 1; i < r1.length; i++) if (r1[i] > r1[bj]) bj = i;
    return Math.round((L4 * 4 - 8 + bj) * 10) / 1000;
  }
  function fmtSec(v) { return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(2) + "초"; }
  function shortFail(m) { m = String(m || ""); return m.length > 60 ? m.slice(0, 58) + "…" : m; }

  // ── 분석 일꾼 ──
  let worker = null, wseq = 0;
  const pending = new Map();
  function getWorker() {
    if (worker) return worker;
    // 모드가 engine.js 를 바꿨으면 바꾼 엔진으로 만든 일꾼 (mods.js)
    worker = new Worker(window.DudrimMods ? window.DudrimMods.workerURL("engine-worker.js") : "engine-worker.js");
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
      this._settings = s;
      return s;
    },
    saveSettings(s) { this._settings = s; return put("kv", { k: "settings", v: s }); },
    // 치는 소리 (녹음·파일): 이 브라우저 저장소에 wav 로
    async listSounds() {
      const d = await db();
      const keys = await reqP(d.transaction("kv").objectStore("kv").getAllKeys());
      return keys.map(String).filter((k) => k.startsWith("hit:")).map((k) => k.slice(4));
    },
    async getSound(id) { const r = await get("kv", "hit:" + id); return r ? r.v : null; },
    putSound(id, wav) { return put("kv", { k: "hit:" + id, v: wav }); },
    delSound(id) { return run(["kv"], "readwrite", (t) => { t.objectStore("kv").delete("hit:" + id); }); },
    // 노트 사진 (줄인 사진 파일): 이 브라우저 저장소에
    async getNoteImg(id) { const r = await get("kv", "nimg:" + id); return r ? r.v : null; },
    async putNoteImg(blob) {
      const d = new Date(), p = (n) => String(n).padStart(2, "0");
      const id = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-` +
        Math.floor(Math.random() * 65536).toString(16).padStart(4, "0");
      await put("kv", { k: "nimg:" + id, v: blob });
      return id;
    },
    delNoteImg(id) { return run(["kv"], "readwrite", (t) => { t.objectStore("kv").delete("nimg:" + id); }); },

    async listSongs(lanes) {
      const songs = await all("songs");
      this._upgrade(songs);
      for (const s of songs) {
        if (!s.levels || !s.levels[lanes] || s.lcv !== CHART_V) {
          try {
            const ch = await this._chart(s.id, lanes);
            const [lv, cnt] = levelsOf(ch);
            // 판 방식이 바뀌었으면 다른 키 수의 단계도 다시 (그때 다시 셈)
            s.levels = Object.assign({}, s.lcv === CHART_V ? s.levels : {}, { [lanes]: lv });
            s.counts = Object.assign({}, s.lcv === CHART_V ? s.counts : {}, { [lanes]: cnt });
            s.lcv = CHART_V;
            await put("songs", s);
          } catch (e) { /* 망가진 곡은 그대로 */ }
        }
      }
      return songs.map((s) => ({
        id: s.id, title: s.title, artist: s.artist, dur: s.dur, bpm: s.bpm, added: s.added, source: s.source,
        levels: (s.levels || {})[lanes] || {}, counts: (s.counts || {})[lanes] || {}, best: (s.best || {})[lanes] || {},
        video: videoSummary(s), sep: !!s.sep && (s.sepv || 1) >= SEPV, chartOpts: s.chartOpts || null,
      })).sort((a, b) => (a.added < b.added ? 1 : -1));
    },
    // 판 하나 (노래마다 '노트 다시 만들기' 설정이 있으면 그 설정으로 · 저장된 판의 설정이 다르면 다시 만듦)
    async _chart(id, lanes) {
      const key = id + ":" + lanes;
      const s = await get("songs", id);
      const o = window.DudrimEngine.normOpts(s && s.chartOpts), ok = optKey(o);
      const rec = await get("charts", key);
      if (rec && rec.cv === CHART_V && (rec.opt || "") === ok) return rec.chart;
      const an = await get("analysis", id);
      if (!an) throw new Error("분석 자료가 없어요");
      const chart = window.DudrimEngine.makeCharts(an.A, lanes, seedOf(id), o);
      await put("charts", chartRec(key, chart, ok));
      return chart;
    },
    // 노트 다시 만들기: 고른 설정 + 새 씨앗 (opts 가 없으면 처음 판으로) → 이 노래의 판을 모두 버리고 지금 키 수 판부터 새로. 점수 기록은 그대로
    // seed: 노트 코드(1.5.1)로 친구 판을 그대로 만들 때 그 씨앗 (없으면 새 씨앗)
    // seed === 0: 효과만 바꾸기 (1.6.0) = 처음 판 노트 그대로 + 효과 (효과도 없으면 처음 판)
    async remake(id, opts, lanes, seed) {
      const s = await get("songs", id);
      if (!s) throw new Error("없는 노래예요");
      const E = window.DudrimEngine;
      let o = opts ? E.normOpts(opts) : null;
      if (o && seed === 0) {
        for (const k of E.NOTE_KEYS) o[k] = E.OPT_DEFAULT[k];
        o.seed = 0;
        if (o.fx === "none") o = null;
      } else if (o) o.seed = Number.isInteger(seed) && seed > 0 && seed < 1000000 ? seed : 1 + Math.floor(Math.random() * 999999);
      if (o) s.chartOpts = o; else delete s.chartOpts;
      s.levels = {};
      s.counts = {};
      const d = await db();
      const keys = await reqP(d.transaction("charts").objectStore("charts").getAllKeys());
      await run(["songs", "charts"], "readwrite", (t) => {
        for (const k of keys) if (String(k).startsWith(id + ":")) t.objectStore("charts").delete(k);
        t.objectStore("songs").put(s);
      });
      const [lv, cnt] = levelsOf(await this._chart(id, lanes));
      const s2 = (await get("songs", id)) || s;
      s2.levels = { [lanes]: lv };
      s2.counts = { [lanes]: cnt };
      s2.lcv = CHART_V;
      await put("songs", s2);
      return { ok: true };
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
    // 대결 (1.5): 이 노래의 분석 자료 (친구가 '남기기' 하면 같은 판이 나오게 같이 보냄)
    async getAnalysis(id) {
      const an = await get("analysis", id);
      return an && an.A ? an.A : null;
    },
    // 대결에서 받은 노래를 내 노래로 남기기: 받은 소리 + 방장의 분석 자료 + 판 설정 → 대결 때와 같은 판
    // p = { title, artist, dur, bpm, gain, chartOpts, A, audio(ArrayBuffer), name, from }
    async importShared(p) {
      if (!p || !p.audio || !p.A) throw new Error("남길 자료가 모자라요");
      let b24;
      try { b24 = await decodeAt(p.audio, 24000, 1); } catch (e) { throw new Error("받은 소리를 열 수 없어요"); }
      const fp = await fingerprint(monoOf(b24), b24.duration);
      const dup = (await all("songs")).find((s) => s.fp === fp);
      if (dup) return { id: dup.id, dup: true };
      const settings = await this.init();
      const id = newId();
      const o = window.DudrimEngine.normOpts(p.chartOpts), ok = optKey(o);
      const chart = window.DudrimEngine.makeCharts(p.A, settings.lanes, seedOf(id), o);
      const [lv, cnt] = levelsOf(chart);
      const song = {
        id, title: String(p.title || "받은 노래").slice(0, 120), artist: String(p.artist || "").slice(0, 80), dur: p.A.dur || p.dur, bpm: p.A.bpm || p.bpm,
        gain: Math.round((+p.gain || 1) * 1000) / 1000, added: nowText(), source: { type: "battle", name: String(p.name || ""), from: String(p.from || "").slice(0, 24) }, fp,
        levels: { [settings.lanes]: lv }, counts: { [settings.lanes]: cnt }, lcv: CHART_V, best: {}, engine: "shared", av: AV, shared: true,
        vOrig: null, vVer: 0,
      };
      if (o) song.chartOpts = o;
      await run(["songs", "analysis", "charts", "audio"], "readwrite", (t) => {
        t.objectStore("audio").put({ id, blob: new Blob([p.audio], { type: p.mime || "" }), kind: "shared" });
        t.objectStore("analysis").put({ id, A: p.A });
        t.objectStore("charts").put(chartRec(id + ":" + settings.lanes, chart, ok));
        t.objectStore("songs").put(song);
      });
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
      return { id, dup: false };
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
        t.objectStore("audio").delete("v:" + id);
        t.objectStore("audio").delete("vc:" + id);
        for (const k of keys) if (String(k).startsWith(id + ":")) t.objectStore("charts").delete(k);
      });
    },

    // ── 배경 영상 ──
    async getVideo(id) {
      const s = await get("songs", id);
      if (!s) return null;
      const rec = (s.vCustom && await get("audio", "vc:" + id)) || (s.vOrig && await get("audio", "v:" + id));
      if (!rec || !rec.blob) return null;
      const cur = s.vCustom || s.vOrig;
      return { url: URL.createObjectURL(rec.blob), revoke: true, offset: (cur && cur.offset) || 0 };
    },
    async setVideoOptions(id, o) {
      const s = await get("songs", id);
      if (!s) return {};
      if ("off" in o) s.vOff = !!o.off;
      if ("offset" in o) { const cur = s.vCustom || s.vOrig; if (cur) cur.offset = Math.max(-60, Math.min(600, Math.round(+o.offset * 1000) / 1000)); }
      await put("songs", s);
      return {};
    },
    // 영상 일: 노래 분석과 따로 하나씩 (받기·바꾸기·시간 맞추기). 끝나면 결과({msg})로 풀림
    _vq(kind, song, label, fn) {
      const j = { id: "v" + Math.random().toString(16).slice(2), kind, song, label, state: "wait", msg: "기다리는 중", p: 0, vrun: fn };
      const pr = new Promise((res, rej) => { j.res = res; j.rej = rej; });
      this._jobs.push(j);
      this._emit();
      this._vpump();
      return pr;
    },
    async _vpump() {
      if (this._vbusy) return;
      this._vbusy = true;
      try {
        for (;;) {
          const j = this._jobs.find((x) => x.vrun && x.state === "wait");
          if (!j) break;
          const step = (p, msg) => { if (j.cancel) throw new Error("그만두었어요."); j.state = "run"; j.p = p; j.msg = msg; this._emit(); };
          const fn = j.vrun;
          j.vrun = null;
          try {
            step(0.01, "영상 준비 중");
            const r = await fn(step, j);
            j.state = "done"; j.p = 1; j.msg = (r && r.msg) || "다 됐어요";
            this._emit();
            j.res(r || {});
          } catch (e) {
            j.state = "fail"; j.msg = j.cancel ? "그만두었어요." : ((e && e.message) || "하지 못했어요");
            this._emit();
            j.rej(new Error(j.msg));
          }
          setTimeout(() => { this._jobs = this._jobs.filter((x) => x !== j); this._emit(); }, 5000);   // 다 된 영상 일은 잠시 뒤 목록에서 뺌
        }
      } finally { this._vbusy = false; }
    },
    // 노래 소리(24kHz 모노)와 영상 속 소리를 맞대어 시간 차이를 찾음 → 초 또는 null
    async _alignWith(id, blob) {
      try {
        if (!blob || blob.size > 1.5e9) return null;
        const a = await get("audio", id);
        if (!a) return null;
        const s24 = await decodeAt(await a.blob.arrayBuffer(), 24000, 1);
        let v24;
        try { v24 = await decodeAt(await blob.arrayBuffer(), 24000, 1); } catch (e) { return null; }     // 영상에 소리가 없음
        return alignOffset(s24.getChannelData(0), v24.getChannelData(0));
      } catch (e) { return null; }
    },
    async _saveCustom(id, blob, meta, off) {
      const s = await get("songs", id);
      if (!s) throw new Error("없는 노래예요");
      s.vCustom = Object.assign({ offset: off == null ? 0 : off, auto: off != null }, meta);
      s.vVer = (s.vVer || 0) + 1;
      s.vOff = false;
      await run(["songs", "audio"], "readwrite", (t) => {
        t.objectStore("audio").put({ id: "vc:" + id, blob, kind: "video" });
        t.objectStore("songs").put(s);
      });
    },
    setVideoFile(id, file) {
      return this._vq("video-file", id, "영상 바꾸기: " + (file.name || "영상"), async (step) => {
        step(0.05, "영상 확인 중");
        let blob = file, info = await probeVideo(file), alignSrc = file;
        if (!info) {
          // 브라우저가 못 트는 영상(avi·wmv 등): 친구판은 FFmpeg 로 바꿈 (영상 속 소리도 바꿔서 시간 맞추기에 씀), 사이트판은 안 됨
          if (!this.convertVideo) throw new Error("이 영상은 이 브라우저가 틀 수 없는 형식이에요. mp4·webm 영상을 넣어 주세요.");
          const cv = await this.convertVideo(file, (p, m) => step(0.08 + 0.62 * p, m), true);
          blob = cv.video;
          alignSrc = cv.audio;
          info = await probeVideo(blob);
          if (!info) throw new Error("영상을 바꿨는데도 틀 수 없어요.");
        }
        step(0.75, "영상 속 소리로 시간 맞추는 중");
        const off = alignSrc ? await this._alignWith(id, alignSrc) : null;
        await this._saveCustom(id, blob, { name: file.name || "영상 파일", w: info.w, h: info.h }, off);
        return { msg: "배경 영상을 바꿨어요" + (off == null ? " · 영상 속 소리로 시간을 맞추지 못했어요 ('영상 시간 맞추기'로 맞춰 주세요)" : off ? ` · 영상 속 소리로 시간을 맞췄어요 (${fmtSec(off)})` : "") };
      });
    },
    setVideoLink(id, url) {
      if (!this.fetchVideoLink) return Promise.reject(new Error("이 사이트에서는 링크로 영상을 받을 수 없어요. 영상 파일을 넣어 주세요."));
      return this._vq("video-link", id, "영상 링크", async (step, j) => {
        const r = await this.fetchVideoLink(url, true, (p, m) => step(0.03 + 0.72 * p, m), j);
        const info = await probeVideo(r.video);
        if (!info) throw new Error("받은 영상을 이 브라우저가 틀 수 없어요.");
        step(0.8, "영상 속 소리로 시간 맞추는 중");
        const off = r.audio ? await this._alignWith(id, r.audio) : null;
        await this._saveCustom(id, r.video, { name: r.title || "링크 영상", url, w: info.w, h: info.h }, off);
        return { msg: "배경 영상을 링크 영상으로 바꿨어요" + (off == null ? " · 시간을 저절로 맞추지 못했어요 ('영상 시간 맞추기'로 맞춰 주세요)" : off ? ` · 영상 속 소리로 시간을 맞췄어요 (${fmtSec(off)})` : "") };
      });
    },
    async resetVideo(id) {
      const s = await get("songs", id);
      if (!s) return {};
      if (s.vCustom) {
        s.vCustom = null;
        s.vVer = (s.vVer || 0) + 1;
        await run(["songs", "audio"], "readwrite", (t) => { t.objectStore("audio").delete("vc:" + id); t.objectStore("songs").put(s); });
        return { msg: s.vOrig ? "원래 영상으로 되돌렸어요" : "바꾼 영상을 뺐어요 (원래 영상은 없어요)" };
      }
      if (!s.vOrig && s.source && s.source.type === "link" && this.fetchVideoLink) {
        s.vFail = null;
        await put("songs", s);
        return this._queueOrig(s);
      }
      return {};
    },
    // 링크로 넣은 노래의 원래 영상 받기 (친구판)
    _queueOrig(s) {
      if (this._jobs.some((x) => x.kind === "video-get" && x.song === s.id && (x.state === "wait" || x.state === "run"))) return Promise.resolve({});
      return this._vq("video-get", s.id, "영상: " + s.title, async (step, j) => {
        try {
          const r = await this.fetchVideoLink(s.source.url, false, (p, m) => step(0.03 + 0.9 * p, m), j);
          const info = await probeVideo(r.video);
          if (!info) throw new Error("받은 영상을 이 브라우저가 틀 수 없어요");
          const s2 = await get("songs", s.id);
          if (!s2) return {};
          s2.vOrig = { from: "link", name: r.title || s2.title, w: info.w, h: info.h, offset: 0 };
          s2.vFail = null;
          s2.vVer = (s2.vVer || 0) + 1;
          await run(["songs", "audio"], "readwrite", (t) => {
            t.objectStore("audio").put({ id: "v:" + s.id, blob: r.video, kind: "video" });
            t.objectStore("songs").put(s2);
          });
          return { msg: "영상을 받았어요: " + s2.title };
        } catch (e) {
          const s2 = await get("songs", s.id);
          if (s2 && !j.cancel) { s2.vFail = shortFail(e && e.message); await put("songs", s2); }
          throw e;
        }
      });
    },
    async _queueOrigById(id) {
      const s = await get("songs", id);
      if (s && !s.vOrig && !s.vFail && s.source && s.source.type === "link" && s.source.url) this._queueOrig(s).catch(() => { });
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
      if (j.state === "wait") {
        j.state = "fail"; j.msg = "그만두었어요.";
        if (j.vrun) { j.vrun = null; if (j.rej) j.rej(new Error("그만두었어요.")); }
      }
      // 영상 일·정밀 분석은 프로그램 쪽에서 멈춤 (분석 일꾼은 그대로)
      if (j.state === "run" && !String(j.kind || "").startsWith("video") && j.kind !== "sep") stopWorker();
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
    // 예전 방식으로 분석한 노래를 저장된 소리로 다시 분석 (긴 노트가 든 새 판). 게임하는 동안은 쉼
    hold: false,
    _upgrade(songs) {
      let added = false;
      for (const s of songs) {
        if ((s.av || 0) >= AV || this._jobs.some((j) => j.kind === "re" && j.song === s.id)) continue;
        this._jobs.push({ id: "re" + s.id, kind: "re", song: s.id, label: s.title, state: "wait", msg: "긴 노트가 든 새 판으로 바꾸는 중 (기다리는 중)", p: 0 });
        added = true;
      }
      // 정밀 분석(악기 나누기)을 켜 두었으면 아직 안 한 노래를 뒤에서 하나씩
      if (this.preciseReady && this._settings && this._settings.precise) {
        for (const s of songs) if (this._queueSep(s, true)) added = true;
      }
      if (added) { this._emit(); setTimeout(() => this._pump(), 1500); }
    },
    _queueSep(s, quiet) {
      // sepv: 정밀 분석 방식 번호 (2 = 16비트 소리·나누기 고정 → 내 PC 판과 같은 판). 예전 방식이면 한 번 다시
      // 대결에서 받아 남긴 노래(shared)는 받은 판 그대로 둠
      if (!this.preciseReady || s.shared || (s.sep && (s.sepv || 1) >= SEPV) || s.sepFail || this._jobs.some((j) => j.kind === "sep" && j.song === s.id && j.state !== "done" && j.state !== "fail")) return false;
      this._jobs.push({ id: "sep" + s.id, kind: "sep", song: s.id, label: s.title, state: "wait", msg: "정밀 분석 기다리는 중 (악기 나누기)", p: 0 });
      if (!quiet) { this._emit(); setTimeout(() => this._pump(), 500); }
      return true;
    },
    // 정밀 분석을 켰을 때: 넣어 둔 노래 모두를 줄 세움
    async queueAllSep() {
      const songs = await all("songs");
      let n = 0;
      for (const s of songs) if (this._queueSep(s, true)) n++;
      if (n) { this._emit(); this._pump(); }
      return n;
    },
    async _pump() {
      if (this._busy) return;
      this._busy = true;
      try {
        for (;;) {
          // 사용자가 넣은 노래가 먼저, 다시 분석·정밀 분석은 그다음 (게임 중이면 기다림)
          let j = this._jobs.slice().reverse().find((x) => x.state === "wait" && !x.vrun && !String(x.kind || "").startsWith("video") && x.kind !== "re" && x.kind !== "sep");
          if (!j) {
            j = this._jobs.find((x) => x.state === "wait" && x.kind === "re") || this._jobs.find((x) => x.state === "wait" && x.kind === "sep");
            if (j && this.hold) { setTimeout(() => this._pump(), 1000); break; }
          }
          if (!j) break;
          try { await (j.kind === "re" ? this._reanalyze(j) : j.kind === "sep" ? this._sep(j) : this._process(j)); } catch (e) {
            j.state = "fail";
            j.msg = j.cancel ? "그만두었어요." : (e && e.message) || "처리하지 못했어요";
            if (j.kind === "sep" && !j.cancel) {
              // 정밀 분석이 안 되는 노래는 다시 하지 않음 (빠른 분석 판 그대로)
              try { const s = await get("songs", j.song); if (s) { s.sepFail = shortFail(j.msg); await put("songs", s); } } catch (er) { /* 없음 */ }
            }
          }
          j.file = null;
          if ((j.kind === "re" || j.kind === "sep") && j.state === "done") this._jobs = this._jobs.filter((x) => x !== j);   // 다 된 다시 분석은 목록에서 뺌
          this._emit();
        }
      } finally { this._busy = false; }
    },
    // 정밀 분석: 저장된 소리를 44.1kHz 스테레오로 풀어 프로그램에 넘김 → 내 PC 판과 같은 분석(악기 나누기) → 새 판
    async _sep(j) {
      const step = (p, msg) => { if (j.cancel) throw new Error("그만두었어요."); j.state = "run"; j.p = p; j.msg = msg; this._emit(); };
      const s = await get("songs", j.song), a = await get("audio", j.song);
      if (!s || !a) { j.state = "done"; j.p = 1; j.msg = "없는 노래"; this._emit(); return; }
      step(0.01, "정밀 분석 준비 중");
      // 저장된 노래 파일을 그대로 보내면 내 PC 판과 같은 FFmpeg 로 풀어 분석하고, 그 16비트 소리(FLAC)를 돌려줌 → 그 소리로 재생
      const nm = (a.blob && a.blob.name) || (a.kind === "wav" ? "노래.wav" : "노래.flac");
      const res = await this.runPrecise(a.blob, nm, (p, m) => step(0.03 + 0.94 * p, "정밀 분석 · " + m), () => this.hold, j);
      const A = res.A;
      const settings = await this.init();
      const s2 = (await get("songs", j.song)) || s;
      const o = window.DudrimEngine.normOpts(s2.chartOpts), ok = optKey(o);        // 다시 만든 판이면 그 설정 그대로
      const chart = window.DudrimEngine.makeCharts(A, settings.lanes, seedOf(s.id), o);
      const d = await db();
      const keys = await reqP(d.transaction("charts").objectStore("charts").getAllKeys());
      const [lv, cnt] = levelsOf(chart);
      s2.levels = { [settings.lanes]: lv };
      s2.counts = { [settings.lanes]: cnt };
      s2.lcv = CHART_V;
      s2.bpm = A.bpm;
      s2.av = AV;
      s2.sep = true;
      s2.sepv = SEPV;
      s2.sepFail = null;
      s2.engine = "py-sep";
      s2.dur = A.dur;
      await run(["songs", "analysis", "charts", "audio"], "readwrite", (t) => {
        t.objectStore("audio").put({ id: s2.id, blob: res.flac, kind: "flac44" });     // 분석한 바로 그 소리로 재생 (내 PC 판의 소리.flac 과 같음)
        t.objectStore("analysis").put({ id: s2.id, A });
        for (const k of keys) if (String(k).startsWith(s2.id + ":")) t.objectStore("charts").delete(k);
        t.objectStore("charts").put(chartRec(s2.id + ":" + settings.lanes, chart, ok));
        t.objectStore("songs").put(s2);
      });
      j.state = "done"; j.p = 1; j.msg = "정밀 분석 끝";
      this._emit();
      if (this.onNotice) this.onNotice("정밀 분석으로 판을 다시 만들었어요: " + s2.title, 5000);
      if (this.onRefresh) await this.onRefresh(j);
    },
    async _reanalyze(j) {
      const step = (p, msg) => { if (j.cancel) throw new Error("그만두었어요."); j.state = "run"; j.p = p; j.msg = msg; this._emit(); };
      const s = await get("songs", j.song), a = await get("audio", j.song);
      if (!s || !a) { j.state = "done"; j.p = 1; j.msg = "없는 노래"; this._emit(); return; }
      step(0.02, "긴 노트가 든 새 판으로 바꾸는 중");
      let b24 = null;
      try { b24 = await decodeAt(await a.blob.arrayBuffer(), 24000, 1); } catch (e) { b24 = null; }
      if (!b24) {
        // 저장된 소리를 못 풀면 예전 판 그대로 두고 다시 시도하지 않음
        s.av = AV;
        await put("songs", s);
        j.state = "done"; j.p = 1; j.msg = "예전 판 그대로 둠"; this._emit();
        return;
      }
      const settings = await this.init();
      const res = await analyzeInWorker(monoOf(b24), b24.duration, settings.lanes, seedOf(s.id), (f, m) => step(0.05 + 0.9 * f, "새 판 만드는 중 · " + m));
      const d = await db();
      const keys = await reqP(d.transaction("charts").objectStore("charts").getAllKeys());
      // 분석하는 동안 바뀐 것(다시 만든 판 설정·점수 등)을 잃지 않게 노래 기록을 다시 읽음
      const s2 = (await get("songs", j.song)) || s;
      const o = window.DudrimEngine.normOpts(s2.chartOpts), ok = optKey(o);
      const chart = o ? window.DudrimEngine.makeCharts(res.A, settings.lanes, seedOf(s.id), o) : res.chart;
      const [lv, cnt] = levelsOf(chart);
      s2.levels = { [settings.lanes]: lv };
      s2.counts = { [settings.lanes]: cnt };
      s2.lcv = CHART_V;
      s2.bpm = res.A.bpm;
      s2.av = AV;
      await run(["songs", "analysis", "charts"], "readwrite", (t) => {
        t.objectStore("analysis").put({ id: s2.id, A: res.A });
        for (const k of keys) if (String(k).startsWith(s2.id + ":")) t.objectStore("charts").delete(k);
        t.objectStore("charts").put(chartRec(s2.id + ":" + settings.lanes, chart, ok));
        t.objectStore("songs").put(s2);
      });
      j.state = "done"; j.p = 1; j.msg = "새 판으로 바꿨어요 (긴 노트)";
      this._emit();
      if (this.onRefresh) await this.onRefresh(j);
    },
    async _process(j) {
      const step = (p, msg) => { if (j.cancel) throw new Error("그만두었어요."); j.state = "run"; j.p = p; j.msg = msg; this._emit(); };
      step(0.02, "소리 읽는 중");
      if (j.file.size > MAX_FILE) throw new Error("파일이 너무 커요 (700MB 까지)");
      let ab = await j.file.arrayBuffer();
      let b24 = null, conv = null;
      try { b24 = await decodeAt(ab, 24000, 1); } catch (e) { b24 = null; }
      if (!b24) {
        // 브라우저가 못 여는 형식(wma·aiff 등): 친구판은 FFmpeg 로 바꿔서 엶 (내 PC 판과 같게)
        if (!this.convert) throw new Error("소리나 영상 파일이 아니거나, 이 브라우저가 열 수 없는 형식이에요. (mp3·m4a·wav·flac·ogg 를 권해요)");
        conv = await this.convert(j.file, (p, m) => step(0.02 + 0.08 * p, m), j);
        ab = await conv.audio.arrayBuffer();
        try { b24 = await decodeAt(ab, 24000, 1); } catch (e) { throw new Error("소리를 바꿨는데도 열 수 없어요."); }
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
      const tags = j.title ? { title: j.title, artist: j.artist } : readTags(ab, j.file.name || j.label);
      const settings = await this.init();
      const id = newId();
      step(0.15, "박자·소리 분석 중");
      const res = await analyzeInWorker(mono, dur, settings.lanes, seedOf(id), (f, m) => step(0.15 + 0.75 * f, m));
      step(0.92, "저장하는 중");
      let audio;
      if (conv) audio = { id, blob: conv.audio, kind: "conv" };          // FFmpeg 로 바꾼 소리 (다음에도 열 수 있게)
      else if (j.file.size <= KEEP_ORIGINAL) audio = { id, blob: j.file, kind: "orig" };
      else { const b44 = await decodeAt(ab, 44100, 2); audio = { id, blob: wavBlob(b44), kind: "wav" }; }
      // 영상 파일로 넣었으면 그 영상이 배경 영상 (링크 노래는 영상을 따로 받음)
      let vrec = null, vmeta = null, vLater = false;
      const isLink = j.source && j.source.type === "link";
      if (!isLink && conv && conv.video) {
        const info = await probeVideo(conv.video);
        if (info) { vrec = { id: "v:" + id, blob: conv.video, kind: "video" }; vmeta = { from: "file", name: j.label, w: info.w, h: info.h, offset: 0 }; }
      } else if (!isLink && (/^video\//.test(j.file.type || "") || VIDEO_EXT.test(j.file.name || ""))) {
        step(0.94, "영상 확인 중");
        const info = await probeVideo(j.file);
        if (info) { vrec = { id: "v:" + id, blob: j.file, kind: "video" }; vmeta = { from: "file", name: j.label, w: info.w, h: info.h, offset: 0 }; }
        else if (this.convertVideo && this.ffReady) vLater = true;     // 브라우저가 못 트는 영상 → FFmpeg 로 뒤에서 바꿈
      }
      const [lv, cnt] = levelsOf(res.chart);
      const song = {
        id, title: (tags.title || stem(j.label)).slice(0, 120), artist: (tags.artist || "").slice(0, 80), dur: res.A.dur, bpm: res.A.bpm,
        gain: Math.round(gain * 1000) / 1000, added: nowText(), source: j.source || { type: "file", name: j.label }, fp,
        levels: { [settings.lanes]: lv }, counts: { [settings.lanes]: cnt }, lcv: CHART_V, best: {}, engine: "js", av: AV,
        vOrig: vmeta, vVer: vmeta ? 1 : 0,
      };
      await run(["songs", "analysis", "charts", "audio"], "readwrite", (t) => {
        t.objectStore("audio").put(audio);
        if (vrec) t.objectStore("audio").put(vrec);
        t.objectStore("analysis").put({ id, A: res.A });
        t.objectStore("charts").put({ key: id + ":" + settings.lanes, cv: CHART_V, chart: res.chart });
        t.objectStore("songs").put(song);
      });
      j.state = "done"; j.p = 1; j.msg = "다 됐어요"; j.song = id;
      this._emit();
      if (this.onDone) await this.onDone(j);
      // 뒤에서 할 일: 링크 노래의 영상 받기 · 못 트는 영상 바꾸기 · 정밀 분석
      if (isLink && this.fetchVideoLink && j.source.url) this._queueOrig(song).catch(() => { });
      if (vLater) this._queueVconv(id, j.file);
      if (this._settings && this._settings.precise) this._queueSep(song);
    },
    // 넣은 영상 파일을 이 브라우저가 못 틀 때(친구판): FFmpeg 로 바꿔서 원래 영상으로
    _queueVconv(id, file) {
      this._vq("video-conv", id, "영상 바꾸기: " + (file.name || "영상"), async (step) => {
        const blob = await this.convertVideo(file, (p, m) => step(0.03 + 0.9 * p, m));
        const info = await probeVideo(blob);
        if (!info) throw new Error("영상을 바꿨는데도 틀 수 없어요");
        const s = await get("songs", id);
        if (!s) return {};
        s.vOrig = { from: "file", name: file.name || "영상", w: info.w, h: info.h, offset: 0 };
        s.vVer = (s.vVer || 0) + 1;
        await run(["songs", "audio"], "readwrite", (t) => { t.objectStore("audio").put({ id: "v:" + id, blob, kind: "video" }); t.objectStore("songs").put(s); });
        return { msg: "영상을 틀 수 있게 바꿨어요: " + s.title };
      }).catch(() => { });
    },
  };
  window.DudrimBackend = BE;
})();
