/* 두드림 게임 엔진: 소리 시계 · 노트 그리기 · 판정 · 점수
   - 시간의 기준은 소리 장치가 '지금 내보내는' 소리 위치 (AudioContext.getOutputTimestamp)
   - 키 누른 시각은 키 이벤트에 찍힌 시각(event.timeStamp)을 같은 시계로 바꿔서 판정 */
(function () {
  "use strict";

  const J = [
    { key: "perfect", name: "완벽", win: 0.040, w: 1.0, color: "#78f0ff" },
    { key: "good", name: "좋음", win: 0.080, w: 0.65, color: "#8effa9" },
    { key: "ok", name: "아쉬움", win: 0.120, w: 0.3, color: "#ffd479" },
  ];
  const MISS = { key: "miss", name: "놓침", w: 0, color: "#ff6f8d" };
  const WIN_OK = 0.120;
  const HOLD_EARLY = 0.16;     // 긴 노트 끝나기 이만큼 전부터는 떼도 괜찮음
  const LEAD = 2.2;            // 시작 전 준비 시간(초)

  const PALETTE = {
    4: ["#ff8a6b", "#5ee7c8", "#5ee7c8", "#ff8a6b"],
    5: ["#ff8a6b", "#5ee7c8", "#ffd166", "#5ee7c8", "#ff8a6b"],
    6: ["#b79cff", "#5ee7c8", "#ff8a6b", "#ff8a6b", "#5ee7c8", "#b79cff"],
    7: ["#b79cff", "#5ee7c8", "#ff8a6b", "#ffd166", "#ff8a6b", "#5ee7c8", "#b79cff"],
  };

  function keyLabel(code) {
    if (!code) return "?";
    if (code.startsWith("Key")) return code.slice(3);
    if (code.startsWith("Digit")) return code.slice(5);
    if (code.startsWith("Numpad")) return "숫자판 " + code.slice(6);
    const m = {
      Space: "스페이스", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", BracketLeft: "[",
      BracketRight: "]", Backslash: "\\", Minus: "-", Equal: "=", ShiftLeft: "왼쪽 Shift", ShiftRight: "오른쪽 Shift",
      ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", Enter: "Enter", Backquote: "`",
      ControlLeft: "왼쪽 Ctrl", ControlRight: "오른쪽 Ctrl", AltLeft: "왼쪽 Alt", AltRight: "오른쪽 Alt",
      CapsLock: "Caps Lock", Tab: "Tab", Lang1: "한/영", Lang2: "한자",
    };
    return m[code] || code;
  }

  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  function gradeOf(acc, miss, allPerfect) {
    if (allPerfect) return { name: "모두 완벽", cls: "g-s" };
    if (acc >= 0.98) return { name: "전설", cls: "g-s" };
    if (acc >= 0.95) return { name: "최고", cls: "g-a" };
    if (acc >= 0.90) return { name: "훌륭함", cls: "g-b" };
    if (acc >= 0.80) return { name: "잘함", cls: "g-c" };
    if (acc >= 0.70) return { name: "무난", cls: "g-d" };
    return { name: "연습 필요", cls: "g-e" };
  }

  class Game {
    constructor(canvas, actx) {
      this.cv = canvas;
      this.g = canvas.getContext("2d");
      this.actx = actx;
      this.running = false;
      this.paused = false;
      this._onKeyDown = this.onKeyDown.bind(this);
      this._onKeyUp = this.onKeyUp.bind(this);
      this._frame = this.frame.bind(this);
      this._resize = this.resize.bind(this);
      this._onPtrDown = this.onPtrDown.bind(this);
      this._onPtrUp = this.onPtrUp.bind(this);
      this.ptrLane = new Map();
      this.touch = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
      this.hitBuf = this.makeHitSound();
    }

    makeHitSound() {
      const sr = this.actx.sampleRate;
      const n = Math.floor(sr * 0.05);
      const b = this.actx.createBuffer(1, n, sr);
      const d = b.getChannelData(0);
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        d[i] = (Math.sin(2 * Math.PI * 1650 * t) * 0.6 + Math.sin(2 * Math.PI * 2900 * t) * 0.25) * Math.exp(-t / 0.012)
          + (Math.random() * 2 - 1) * 0.25 * Math.exp(-t / 0.002);
      }
      return b;
    }

    load(o) {
      this.o = o;
      this.lanes = o.lanes;
      this.keys = o.keys.slice(0, o.lanes);
      this.colors = PALETTE[o.lanes] || PALETTE[4];
      const s = o.settings;
      this.offset = (s.offset || 0) / 1000;
      this.visual = (s.visual || 0) / 1000;
      this.speed = s.speed || 5;
      this.laneW = s.laneW || 1;
      this.fastslow = s.fastslow !== false;
      this.dim = s.dim == null ? 0.55 : s.dim;
      this.musicVol = (s.music == null ? 0.85 : s.music) * (o.gain || 1);
      this.hitVol = s.hit == null ? 0.35 : s.hit;
      this.notes = o.notes.map((n, i) => ({ i, t: n[0], lane: n[1], end: n[2] || 0, hit: null, dt: 0, tail: null, holding: false }));
      this.byLane = Array.from({ length: this.lanes }, () => []);
      for (const n of this.notes) if (n.lane < this.lanes) this.byLane[n.lane].push(n);
      this.total = this.notes.length + this.notes.filter(n => n.end).length;
      this.beats = o.beats || [];
      this.bars = new Set((o.bars || []).map(b => b.toFixed(3)));
      this.lastNoteT = this.notes.length ? Math.max(...this.notes.map(n => n.end || n.t)) : 0;
      this.endT = Math.min(this.o.buffer.duration, this.lastNoteT + 2.0);
      this.reset();
    }

    reset() {
      for (const n of this.notes) { n.hit = null; n.dt = 0; n.tail = null; n.holding = false; }
      this.total = this.notes.length + this.notes.filter(n => n.end).length;
      this.ptr = new Array(this.lanes).fill(0);
      this.holding = new Array(this.lanes).fill(null);
      this.pressed = new Array(this.lanes).fill(false);
      this.pressT = new Array(this.lanes).fill(-1e9);
      this.counts = { perfect: 0, good: 0, ok: 0, miss: 0 };
      this.combo = 0;
      this.maxCombo = 0;
      this.sumW = 0;
      this.judged = 0;
      this.hits = [];          // 머리 판정 오차들 (초, + = 늦게)
      this.fx = [];
      this.lastJ = null;
      this.shownScore = 0;
      this.drawPtr = 0;
      this.off = null;
      this.ended = false;
    }

    // ── 시계 ──
    updateClock() {
      const a = this.actx;
      let est = null;
      if (a.getOutputTimestamp) {
        const ts = a.getOutputTimestamp();
        if (ts && ts.performanceTime > 0 && ts.contextTime > 0) est = ts.contextTime - ts.performanceTime / 1000;
      }
      if (est === null) est = a.currentTime - (a.outputLatency || a.baseLatency || 0) - performance.now() / 1000;
      if (this.off === null || Math.abs(est - this.off) > 0.04) this.off = est;
      else this.off += (est - this.off) * 0.06;
    }
    songAt(perfMs) { return perfMs / 1000 + this.off - this.startCtx; }
    now() { return this.songAt(performance.now()); }

    // ── 시작·멈춤 ──
    start(fromSong) {
      this.reset();
      this.resize();
      window.addEventListener("resize", this._resize);
      window.addEventListener("keydown", this._onKeyDown, true);
      window.addEventListener("keyup", this._onKeyUp, true);
      this.cv.addEventListener("pointerdown", this._onPtrDown);
      this.cv.addEventListener("pointerup", this._onPtrUp);
      this.cv.addEventListener("pointercancel", this._onPtrUp);
      this.ptrLane.clear();
      this.musicGain = this.actx.createGain();
      this.musicGain.gain.value = this.musicVol;
      this.musicGain.connect(this.actx.destination);
      this.hitGain = this.actx.createGain();
      this.hitGain.gain.value = this.hitVol;
      this.hitGain.connect(this.actx.destination);
      const from = fromSong || 0;
      if (from > 0) {
        // 중간부터 시작(시험·연습용): 앞 노트는 셈에서 뺌
        for (const n of this.notes) {
          if (n.t < from - 0.2) { n.hit = "skip"; if (n.end) n.tail = "skip"; this.total -= n.end ? 2 : 1; }
        }
      }
      this.startCtx = this.actx.currentTime + LEAD - from;
      this.src = this.actx.createBufferSource();
      this.src.buffer = this.o.buffer;
      this.src.connect(this.musicGain);
      this.src.start(this.startCtx + from, from);
      this.running = true;
      this.paused = false;
      this.startPerf = performance.now();
      if (this.actx.state === "suspended") this.actx.resume();
      requestAnimationFrame(this._frame);
    }

    stopAudio() {
      try { this.src && this.src.stop(); } catch (e) { /* 이미 멈춤 */ }
      try { this.src && this.src.disconnect(); this.musicGain && this.musicGain.disconnect(); this.hitGain && this.hitGain.disconnect(); } catch (e) { }
    }

    detach() {
      window.removeEventListener("resize", this._resize);
      window.removeEventListener("keydown", this._onKeyDown, true);
      window.removeEventListener("keyup", this._onKeyUp, true);
      this.cv.removeEventListener("pointerdown", this._onPtrDown);
      this.cv.removeEventListener("pointerup", this._onPtrUp);
      this.cv.removeEventListener("pointercancel", this._onPtrUp);
    }

    pause() {
      if (!this.running || this.paused || this.ended) return;
      this.paused = true;
      this.actx.suspend();
      for (let l = 0; l < this.lanes; l++) this.pressed[l] = false;
      if (this.o.onPause) this.o.onPause();
    }

    resume() {
      if (!this.paused) return;
      this.countdown = performance.now();
      this.resumeAt = performance.now() + 1500;
      requestAnimationFrame(this._frame);
    }

    quit() {
      this.running = false;
      this.stopAudio();
      this.detach();
      if (this.actx.state === "suspended") this.actx.resume();
    }

    // ── 입력 ──
    laneOf(code) { return this.keys.indexOf(code); }

    onKeyDown(e) {
      if (!this.running) return;
      if (e.code === "Escape") {
        e.preventDefault();
        if (this.paused) { if (this.o.onEscPaused) this.o.onEscPaused(); } else this.pause();
        return;
      }
      const lane = this.laneOf(e.code);
      if (lane < 0) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || this.paused || this.pressed[lane]) return;
      this.down(lane, e.timeStamp);
    }

    down(lane, ts) {
      this.pressed[lane] = true;
      this.pressT[lane] = performance.now();
      if (this.hitVol > 0) {
        const s = this.actx.createBufferSource();
        s.buffer = this.hitBuf;
        s.connect(this.hitGain);
        s.start();
      }
      this.press(lane, this.songAt(ts || performance.now()));
    }

    // 손가락(휴대폰·태블릿): 줄을 눌러서 치기, 위쪽 제목을 누르면 멈춤
    onPtrDown(e) {
      if (!this.running || this.paused) return;
      e.preventDefault();
      const r = this.cv.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (y < 70) { this.pause(); return; }          // 맨 위를 누르면 멈춤 (손가락에는 Esc 가 없어서)
      const lane = Math.floor((x - this.fx0) / this.lw);
      if (lane < 0 || lane >= this.lanes) return;
      this.ptrLane.set(e.pointerId, lane);
      try { this.cv.setPointerCapture(e.pointerId); } catch (er) { /* 없음 */ }
      if (this.pressed[lane]) return;
      this.down(lane, e.timeStamp);
    }

    onPtrUp(e) {
      const lane = this.ptrLane.get(e.pointerId);
      if (lane == null) return;
      this.ptrLane.delete(e.pointerId);
      if (!this.pressed[lane]) return;
      this.pressed[lane] = false;
      if (this.paused) return;
      this.release(lane, this.songAt(e.timeStamp || performance.now()));
    }

    onKeyUp(e) {
      if (!this.running) return;
      const lane = this.laneOf(e.code);
      if (lane < 0) return;
      e.preventDefault();
      if (!this.pressed[lane]) return;
      this.pressed[lane] = false;
      if (this.paused) return;
      this.release(lane, this.songAt(e.timeStamp || performance.now()));
    }

    press(lane, t) {
      const ta = t - this.offset;
      const arr = this.byLane[lane];
      let i = this.ptr[lane];
      while (i < arr.length && arr[i].hit) i++;
      this.ptr[lane] = i;
      if (i >= arr.length) return;
      const n = arr[i];
      const dt = ta - n.t;
      if (dt < -WIN_OK || dt > WIN_OK) return;
      let j = J[2];
      for (const x of J) if (Math.abs(dt) <= x.win) { j = x; break; }
      n.hit = j.key;
      n.dt = dt;
      this.hits.push(dt);
      this.judge(j, lane, dt);
      if (n.end) { n.holding = true; this.holding[lane] = n; }
    }

    release(lane, t) {
      const n = this.holding[lane];
      if (!n) return;
      const ta = t - this.offset;
      this.holding[lane] = null;
      n.holding = false;
      if (ta < n.end - HOLD_EARLY) { n.tail = "miss"; this.judge(MISS, lane, 0, true); }
      else { n.tail = "perfect"; this.judge(J[0], lane, 0, true); }
    }

    judge(j, lane, dt, isTail) {
      this.counts[j.key]++;
      this.judged++;
      this.sumW += j.w;
      if (j.key === "miss") this.combo = 0;
      else { this.combo++; if (this.combo > this.maxCombo) this.maxCombo = this.combo; }
      const p = performance.now();
      this.lastJ = { j, dt, p, tail: !!isTail };
      if (j.key !== "miss") this.fx.push({ lane, p, color: j.key === "perfect" ? this.colors[lane] : j.color, big: j.key === "perfect" });
    }

    sweep(st) {
      const ta = st - this.offset;
      for (let l = 0; l < this.lanes; l++) {
        const arr = this.byLane[l];
        let i = this.ptr[l];
        while (i < arr.length && (arr[i].hit || ta - arr[i].t > WIN_OK)) {
          const n = arr[i];
          if (!n.hit) {
            n.hit = "miss";
            this.judge(MISS, l, 0);
            if (n.end) { n.tail = "miss"; this.judge(MISS, l, 0, true); }
          }
          i++;
        }
        this.ptr[l] = i;
        const h = this.holding[l];
        if (h && ta >= h.end) {
          this.holding[l] = null;
          h.holding = false;
          h.tail = "perfect";
          this.judge(J[0], l, 0, true);
        }
      }
    }

    autoStep(st, p) {
      const ta = st - this.offset;
      for (let l = 0; l < this.lanes; l++) {
        const h = this.holding[l];
        if (h && ta >= h.end) this.pressed[l] = false;
        const arr = this.byLane[l];
        let i = this.ptr[l];
        while (i < arr.length && arr[i].hit) i++;
        if (i < arr.length && ta >= arr[i].t) {
          this.press(l, arr[i].t + this.offset);
          this.pressT[l] = p;
          this.pressed[l] = !!arr[i].end;
          if (!arr[i].end) this.pressT[l] = p;
        }
      }
    }

    score() {
      if (!this.total) return 0;
      return Math.round(1e6 * (0.9 * this.sumW / this.total + 0.1 * this.maxCombo / this.total));
    }
    acc() { return this.judged ? this.sumW / this.judged : 1; }

    result() {
      const acc = this.total ? this.sumW / this.total : 0;
      const full = this.counts.miss === 0;
      const allPerfect = full && this.counts.good === 0 && this.counts.ok === 0;
      const g = gradeOf(acc, this.counts.miss, allPerfect);
      const h = this.hits;
      const mean = h.length ? h.reduce((a, b) => a + b, 0) / h.length : 0;
      const sorted = h.slice().sort((a, b) => a - b);
      const med = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
      const hist = new Array(25).fill(0);
      for (const x of h) hist[Math.max(0, Math.min(24, Math.round(x * 100) + 12))]++;
      return {
        score: this.score(), acc, combo: this.maxCombo, counts: { ...this.counts }, total: this.total,
        full, allperfect: allPerfect, grade: g.name, gradeCls: g.cls, meanMs: mean * 1000, medMs: med * 1000, hist, nHits: h.length,
      };
    }

    // ── 화면 ──
    resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      this.dpr = dpr;
      this.W = window.innerWidth;
      this.H = window.innerHeight;
      this.cv.width = Math.round(this.W * dpr);
      this.cv.height = Math.round(this.H * dpr);
      this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
      let lw = Math.max(56, Math.min(150, this.H * 0.095 * this.laneW));
      if (this.touch) lw = Math.max(lw, (this.W * 0.94) / this.lanes);      // 손가락으로 칠 때는 넓게
      this.lw = Math.min(lw, (this.W * (this.touch ? 0.98 : 0.9)) / this.lanes);
      this.fw = this.lw * this.lanes;
      this.fx0 = (this.W - this.fw) / 2;
      this.lineY = Math.round(this.H * 0.85);
      this.travel = 4.2 / this.speed;            // 위에서 판정선까지 걸리는 초
      this.pps = this.lineY / this.travel;
    }

    frame() {
      if (!this.running) return;
      const p = performance.now();
      if (this.paused) {
        if (this.resumeAt && p >= this.resumeAt) {
          this.resumeAt = 0;
          this.paused = false;
          this.off = null;
          this.actx.resume();
        } else {
          this.draw(this.frozenT == null ? 0 : this.frozenT, p);
          if (this.resumeAt) requestAnimationFrame(this._frame);
          return;
        }
      }
      if (this.actx.state === "running") this.updateClock();
      const st = this.songAt(p);
      this.frozenT = st;
      if (this.o.autoplay) this.autoStep(st, p);
      this.sweep(st);
      this.draw(st, p);
      if (!this.ended && st > this.endT && this.judged >= this.total) {
        this.ended = true;
        this.musicGain.gain.setTargetAtTime(0, this.actx.currentTime, 0.4);
        setTimeout(() => {
          this.running = false;
          this.stopAudio();
          this.detach();
          if (this.o.onEnd) this.o.onEnd(this.result());
        }, 1200);
      }
      requestAnimationFrame(this._frame);
    }

    draw(st, p) {
      const g = this.g, W = this.W, H = this.H;
      const vt = st - this.visual;
      // 배경 + 박에 맞춰 숨쉬는 빛
      g.fillStyle = "#070912";
      g.fillRect(0, 0, W, H);
      let pulse = 0, barPulse = false;
      if (this.beats.length) {
        let lo = 0, hi = this.beats.length - 1;
        while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.beats[m] <= vt) lo = m; else hi = m - 1; }
        const bt = this.beats[lo];
        if (bt <= vt) {
          pulse = Math.exp(-(vt - bt) / 0.16);
          barPulse = this.bars.has(bt.toFixed(3));
        }
      }
      const cx = W / 2;
      const rg = g.createRadialGradient(cx, H * 0.15, 10, cx, H * 0.4, Math.max(W, H) * 0.75);
      const a1 = (0.10 + (barPulse ? 0.22 : 0.12) * pulse) * (1 - this.dim * 0.6);
      rg.addColorStop(0, `rgba(120,90,255,${a1 + 0.05})`);
      rg.addColorStop(0.45, `rgba(255,120,110,${a1 * 0.5})`);
      rg.addColorStop(1, "rgba(7,9,18,0)");
      g.fillStyle = rg;
      g.fillRect(0, 0, W, H);

      const x0 = this.fx0, lw = this.lw, fw = this.fw, lineY = this.lineY;
      // 줄 바탕
      g.fillStyle = `rgba(12,16,34,${0.78 + this.dim * 0.2})`;
      g.fillRect(x0, 0, fw, H);
      const edge = g.createLinearGradient(0, 0, 0, H);
      edge.addColorStop(0, "rgba(140,160,255,0.05)");
      edge.addColorStop(0.85, "rgba(140,160,255,0.35)");
      edge.addColorStop(1, "rgba(140,160,255,0.05)");
      g.fillStyle = edge;
      g.fillRect(x0 - 2, 0, 2, H);
      g.fillRect(x0 + fw, 0, 2, H);
      g.fillStyle = "rgba(255,255,255,0.05)";
      for (let l = 1; l < this.lanes; l++) g.fillRect(x0 + l * lw - 0.5, 0, 1, H);

      // 누른 줄 빛
      for (let l = 0; l < this.lanes; l++) {
        const since = (p - this.pressT[l]) / 1000;
        const on = this.pressed[l] ? 1 : Math.max(0, 1 - since / 0.15);
        if (on > 0) {
          const lg = g.createLinearGradient(0, lineY, 0, lineY - H * 0.45);
          lg.addColorStop(0, hexA(this.colors[l], 0.32 * on));
          lg.addColorStop(1, hexA(this.colors[l], 0));
          g.fillStyle = lg;
          g.fillRect(x0 + l * lw, lineY - H * 0.45, lw, H * 0.45);
        }
      }

      // 박·마디 선
      const tTop = vt + this.travel * 1.05, tBot = vt - (H - lineY) / this.pps;
      for (const b of this.beats) {
        if (b < tBot) continue;
        if (b > tTop) break;
        const y = lineY - (b - vt) * this.pps;
        const bar = this.bars.has(b.toFixed(3));
        g.fillStyle = bar ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.06)";
        g.fillRect(x0, Math.round(y), fw, bar ? 2 : 1);
      }

      // 노트
      const nh = Math.max(12, lw * 0.26);
      for (let l = 0; l < this.lanes; l++) {
        const arr = this.byLane[l];
        const col = this.colors[l];
        const nx = x0 + l * lw + 3, nw = lw - 6;
        let i = Math.max(0, this.ptr[l] - 8);
        for (; i < arr.length; i++) {
          const n = arr[i];
          if (n.t > tTop) break;
          const done = n.hit && n.hit !== "miss";
          if (n.end) {
            if (n.tail) continue;
            const yHead = n.holding ? lineY : lineY - (n.t - vt) * this.pps;
            const yTail = lineY - (n.end - vt) * this.pps;
            if (yTail > H + nh) continue;
            const missed = n.hit === "miss";
            const bw = nw * 0.62, bx = nx + (nw - bw) / 2;
            const top = Math.max(-10, yTail), bot = Math.min(H + 10, yHead);
            if (bot > top) {
              const bg = g.createLinearGradient(0, top, 0, bot);
              const al = missed ? 0.18 : (n.holding ? 0.75 : 0.45);
              bg.addColorStop(0, hexA(col, al * 0.55));
              bg.addColorStop(1, hexA(col, al));
              g.fillStyle = bg;
              g.fillRect(bx, top, bw, bot - top);
              if (n.holding) {
                g.fillStyle = "rgba(255,255,255,0.5)";
                g.fillRect(bx + bw / 2 - 1, top, 2, bot - top);
              }
            }
            // 끝 표시
            this.noteShape(nx + nw * 0.12, yTail - nh * 0.3, nw * 0.76, nh * 0.55, col, missed ? 0.25 : 0.8);
            if (!done || n.holding) this.noteShape(nx, yHead - nh / 2, nw, nh, col, missed ? 0.3 : 1, n.holding);
            continue;
          }
          if (done) continue;
          const y = lineY - (n.t - vt) * this.pps;
          if (y > H + nh) continue;
          this.noteShape(nx, y - nh / 2, nw, nh, col, n.hit === "miss" ? 0.3 : 1);
        }
      }

      // 판정선
      const jl = g.createLinearGradient(x0, 0, x0 + fw, 0);
      jl.addColorStop(0, "rgba(255,138,107,0.9)");
      jl.addColorStop(0.5, `rgba(255,255,255,${0.85 + 0.15 * pulse})`);
      jl.addColorStop(1, "rgba(94,231,200,0.9)");
      g.fillStyle = jl;
      g.fillRect(x0, lineY - 2, fw, 4);
      g.fillStyle = `rgba(255,255,255,${0.05 + 0.08 * pulse})`;
      g.fillRect(x0, lineY + 2, fw, H - lineY);

      // 키 표시 (처음 몇 초, 또는 누를 때)
      g.textAlign = "center";
      g.textBaseline = "middle";
      const showKeys = st < 6 || this.paused;
      for (let l = 0; l < this.lanes && !this.touch; l++) {
        const kx = x0 + l * lw + lw / 2, ky = lineY + (H - lineY) / 2;
        const a = this.pressed[l] ? 0.95 : (showKeys ? 0.75 : 0.22);
        g.fillStyle = `rgba(255,255,255,${a})`;
        g.font = `600 ${Math.round(Math.min(22, lw * 0.26))}px "Malgun Gothic", sans-serif`;
        g.fillText(keyLabel(this.keys[l]), kx, ky);
      }

      // 맞춘 효과
      this.fx = this.fx.filter(f => p - f.p < 380);
      for (const f of this.fx) {
        const k = (p - f.p) / 380;
        const fx = x0 + f.lane * lw + lw / 2;
        g.strokeStyle = hexA(f.color, (1 - k) * 0.9);
        g.lineWidth = f.big ? 4 * (1 - k) + 1 : 2;
        g.beginPath();
        g.ellipse(fx, lineY, lw * (0.3 + 0.55 * k), nh * (0.6 + 1.4 * k), 0, 0, Math.PI * 2);
        g.stroke();
        if (f.big) {
          g.fillStyle = hexA("#ffffff", (1 - k) * 0.35);
          g.fillRect(x0 + f.lane * lw + 2, lineY - nh * 0.6, lw - 4, nh * 1.2 * (1 - k));
        }
      }

      // 판정 글씨 · 콤보
      const midX = x0 + fw / 2;
      if (this.lastJ) {
        const age = (p - this.lastJ.p) / 1000;
        if (age < 0.6) {
          const sc = 1 + 0.25 * Math.max(0, 1 - age / 0.08);
          const al = age < 0.4 ? 1 : 1 - (age - 0.4) / 0.2;
          g.save();
          g.translate(midX, H * 0.6);
          g.scale(sc, sc);
          g.fillStyle = hexA(this.lastJ.j.color, al);
          g.shadowColor = hexA(this.lastJ.j.color, 0.6 * al);
          g.shadowBlur = 16;
          g.font = `800 ${Math.round(Math.min(46, lw * 0.5))}px "Malgun Gothic", sans-serif`;
          g.fillText(this.lastJ.j.name, 0, 0);
          g.restore();
          if (this.fastslow && !this.lastJ.tail && this.lastJ.j.key !== "perfect" && this.lastJ.j.key !== "miss") {
            const early = this.lastJ.dt < 0;
            g.fillStyle = early ? `rgba(120,190,255,${al})` : `rgba(255,150,120,${al})`;
            g.font = `700 ${Math.round(Math.min(20, lw * 0.22))}px "Malgun Gothic", sans-serif`;
            g.fillText((early ? "빠름 " : "느림 ") + Math.abs(Math.round(this.lastJ.dt * 1000)) + "ms", midX, H * 0.6 + Math.min(40, lw * 0.42));
          }
        }
      }
      if (this.combo >= 3) {
        g.fillStyle = "rgba(255,255,255,0.92)";
        g.font = `800 ${Math.round(Math.min(64, lw * 0.7))}px "Malgun Gothic", sans-serif`;
        g.fillText(String(this.combo), midX, H * 0.36);
        g.fillStyle = "rgba(200,210,255,0.6)";
        g.font = `600 ${Math.round(Math.min(18, lw * 0.2))}px "Malgun Gothic", sans-serif`;
        g.fillText("콤보", midX, H * 0.36 + Math.min(44, lw * 0.5));
      }

      // 위쪽 정보
      const sc = this.score();
      this.shownScore += (sc - this.shownScore) * 0.25;
      g.textAlign = "right";
      g.textBaseline = "top";
      g.fillStyle = "#fff";
      g.font = '800 34px "Malgun Gothic", sans-serif';
      g.fillText(Math.round(this.shownScore).toString().padStart(7, "0"), W - 28, 22);
      g.fillStyle = "rgba(200,210,255,0.8)";
      g.font = '600 17px "Malgun Gothic", sans-serif';
      g.fillText("정확도 " + (this.acc() * 100).toFixed(2) + "%", W - 28, 64);
      g.textAlign = "left";
      g.fillStyle = "#fff";
      g.font = '700 20px "Malgun Gothic", sans-serif';
      const title = this.o.title.length > 34 ? this.o.title.slice(0, 33) + "…" : this.o.title;
      g.fillText(title, 28, 24);
      g.fillStyle = "rgba(200,210,255,0.75)";
      g.font = '600 15px "Malgun Gothic", sans-serif';
      g.fillText(`${this.o.diffName} ${this.o.level}  ·  ${this.lanes}키` + (this.o.autoplay ? "  ·  자동 연주" : ""), 28, 54);
      // 진행 막대
      const dur = Math.max(1, this.endT);
      const prog = Math.max(0, Math.min(1, st / dur));
      g.fillStyle = "rgba(255,255,255,0.08)";
      g.fillRect(0, 0, W, 4);
      const pg = g.createLinearGradient(0, 0, W, 0);
      pg.addColorStop(0, "#ff8a6b");
      pg.addColorStop(1, "#b79cff");
      g.fillStyle = pg;
      g.fillRect(0, 0, W * prog, 4);

      // 시작 전 · 다시 시작 세기
      g.textAlign = "center";
      g.textBaseline = "middle";
      if (st < 0 && !this.paused) {
        const left = -st;
        g.fillStyle = "rgba(255,255,255,0.9)";
        g.font = '800 40px "Malgun Gothic", sans-serif';
        g.fillText(left > 1.2 ? "준비" : "시작!", midX, H * 0.45);
        if (this.touch) {
          g.font = '600 15px "Malgun Gothic", sans-serif';
          g.fillStyle = "rgba(200,210,255,0.8)";
          g.fillText("줄 아래쪽을 눌러서 쳐요 · 맨 위를 누르면 멈춤", midX, H * 0.45 + 40);
        }
      }
      if (this.paused && this.resumeAt) {
        const left = Math.max(0, (this.resumeAt - p) / 1000);
        g.fillStyle = "rgba(255,255,255,0.95)";
        g.font = '800 72px "Malgun Gothic", sans-serif';
        g.fillText(String(Math.ceil(left / 0.5)), midX, H * 0.45);
      }
    }

    noteShape(x, y, w, h, col, alpha, glow) {
      const g = this.g;
      const r = Math.min(h / 2, 8);
      g.globalAlpha = alpha;
      const ng = g.createLinearGradient(0, y, 0, y + h);
      ng.addColorStop(0, "#ffffff");
      ng.addColorStop(0.35, col);
      ng.addColorStop(1, hexA(col, 0.85));
      g.fillStyle = ng;
      if (glow) { g.shadowColor = col; g.shadowBlur = 18; }
      g.beginPath();
      g.moveTo(x + r, y);
      g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r);
      g.arcTo(x, y, x + w, y, r);
      g.closePath();
      g.fill();
      g.shadowBlur = 0;
      g.globalAlpha = 1;
    }
  }

  window.Dudrim = { Game, keyLabel, PALETTE, J, MISS, LEAD };
})();
