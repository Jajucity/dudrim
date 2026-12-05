/* 두드림 게임 엔진: 소리 시계 · 노트 그리기 · 판정 · 점수 · 치는 소리
   - 시간의 기준은 소리 장치가 '지금 내보내는' 소리 위치 (AudioContext.getOutputTimestamp)
   - 키 누른 시각은 키 이벤트에 찍힌 시각(event.timeStamp)을 같은 시계로 바꿔서 판정
   - 한 판마다 번호(session)를 붙여서, 지난 판의 노래·화면 고리·끝내기 예약이 새 판에 끼어들지 못하게 함
   - 멈출 때 소리 장치를 멈추지 않고 노래만 멈춤 → 계속할 때 멈춘 곳부터 새로 틀어서 시계가 흔들리지 않음 */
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
  const RESUME_LEAD = 1.5;     // 멈춘 뒤 계속할 때 세는 시간(초): 3 · 2 · 1
  // 게임 중에 눌러도 화면 뒤 단추가 눌리거나 화면이 움직이지 않게 막는 키
  const BLOCK = new Set(["Enter", "NumpadEnter", "Space", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
    "PageUp", "PageDown", "Home", "End", "Backspace"]);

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

  // ── 노트 모양 (지금 모양 = 막대 · 원 · 사각형 · 직접 그린 모양) + 노트 사진 ──
  const NOTE_SHAPES = [["bar", "지금 모양"], ["circle", "원"], ["square", "사각형"], ["custom", "직접 그리기"]];
  // 직접 그린 모양 (1.6.0, notedraw.js 가 만듦): 설정 noteDraw = { v: 1, ar: 가로÷세로, p: [[x, y, x, y, …], …] }
  // (그림이 든 네모 기준 0~1000 정수 · 테두리 여러 개 · 구멍은 반대 방향이라 그냥 칠하면 구멍이 남음)
  // 꺾인 곳은 뾰족하게, 나머지는 부드럽게 이어 그림 · 치는 곳 모양이 '노트 따라' 면 치는 곳도 이 모양
  let CUSTOM = null;
  function customOf(d) {
    if (!d || typeof d !== "object" || d.v !== 1 || !Array.isArray(d.p) || !d.p.length || d.p.length > 24) return null;
    const ar = +d.ar;
    if (!(ar >= 0.15 && ar <= 6.7)) return null;
    let total = 0;
    const polys = [];
    for (const q of d.p) {
      if (!Array.isArray(q) || q.length < 6 || q.length % 2 || q.length > 2400) return null;
      total += q.length / 2;
      const pts = [];
      for (let i = 0; i < q.length; i += 2) {
        const x = +q[i], y = +q[i + 1];
        if (!(x >= 0 && x <= 1000 && y >= 0 && y <= 1000)) return null;
        pts.push([x / 1000, y / 1000]);
      }
      polys.push(pts);
    }
    if (total > 4000) return null;
    const cos55 = Math.cos((55 * Math.PI) / 180);
    const corners = polys.map((pts) => pts.map((p, i) => {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length];
      const ux = (p[0] - a[0]) * ar, uy = p[1] - a[1], vx = (b[0] - p[0]) * ar, vy = b[1] - p[1];
      const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      return !lu || !lv || (ux * vx + uy * vy) / (lu * lv) < cos55;
    }));
    return { ar, polys, corners, src: d };
  }
  // 그린 모양 정하기 (설정을 불러오거나 바꿀 때) → 쓸 수 있으면 true
  function setCustomShape(d) { CUSTOM = customOf(d); return !!CUSTOM; }
  // 잠깐 다른 그린 모양으로 그리기 (그리기 창 미리 보기)
  function withCustomShape(d, fn) {
    const old = CUSTOM;
    CUSTOM = customOf(d);
    try { return fn(!!CUSTOM); } finally { CUSTOM = old; }
  }
  function shapeOf(s) {
    if (s === "custom") return CUSTOM ? "custom" : "bar";      // 그린 모양이 없으면 지금 모양
    return NOTE_SHAPES.some(([k]) => k === s) ? s : "bar";
  }
  // 원·사각형 노트 한 변 = 줄 너비에서 양쪽 3px 뺀 것의 86% · 그린 모양은 긴 쪽이 90% (가로세로 비는 그림대로)
  function noteBox(shape, lw) {
    const nw = lw - 6, nh = Math.max(12, lw * 0.26);
    if (shape === "bar") return { w: nw, h: nh };
    if (shape === "custom" && CUSTOM) {
      const d = nw * 0.9, ar = CUSTOM.ar;
      return ar >= 1 ? { w: Math.round(d), h: Math.max(10, Math.round(d / ar)) } : { w: Math.max(10, Math.round(d * ar)), h: Math.round(d) };
    }
    const d = Math.round(nw * 0.86);
    return { w: d, h: d };
  }
  // 모양의 테두리 길
  function shapePath(g, shape, x, y, w, h) {
    g.beginPath();
    if (shape === "custom" && CUSTOM) {
      const { polys, corners } = CUSTOM;
      for (let k = 0; k < polys.length; k++) {
        const pts = polys[k], cn = corners[k], n = pts.length;
        let a = pts[n - 1], b = pts[0];
        g.moveTo(x + ((a[0] + b[0]) / 2) * w, y + ((a[1] + b[1]) / 2) * h);
        for (let i = 0; i < n; i++) {
          const p = pts[i], q = pts[(i + 1) % n], mx = x + ((p[0] + q[0]) / 2) * w, my = y + ((p[1] + q[1]) / 2) * h;
          if (cn[i]) { g.lineTo(x + p[0] * w, y + p[1] * h); g.lineTo(mx, my); }
          else g.quadraticCurveTo(x + p[0] * w, y + p[1] * h, mx, my);
        }
        g.closePath();
      }
      return;
    }
    if (shape === "circle") { g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); return; }
    const r = shape === "square" ? Math.min(w, h) * 0.18 : Math.min(h / 2, 8);
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  // 사진을 칸(x, y, w, h)에 맞춰 그림. crop = { cx, cy: 돌린 사진에서 칸 가운데가 올 곳(0~1), z: 확대(1 = 칸을 꽉 채움), r: 90도 돌린 횟수 }
  function cropView(img, crop, w, h) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const q = (((crop && crop.r) || 0) % 4 + 4) % 4;
    const rw = q % 2 ? ih : iw, rh = q % 2 ? iw : ih;
    const s = Math.max(w / rw, h / rh) * Math.max(1, (crop && crop.z) || 1);
    const hx = w / (2 * s), hy = h / (2 * s);
    const cx = crop && crop.cx != null ? crop.cx : 0.5, cy = crop && crop.cy != null ? crop.cy : 0.5;
    const px = Math.min(rw - hx, Math.max(hx, cx * rw)), py = Math.min(rh - hy, Math.max(hy, cy * rh));
    return { iw, ih, q, rw, rh, s, px, py };
  }
  function drawCrop(g, img, crop, x, y, w, h) {
    const v = cropView(img, crop, w, h);
    g.save();
    g.translate(x + w / 2, y + h / 2);
    g.scale(v.s, v.s);
    g.translate(-v.px, -v.py);
    g.translate(v.rw / 2, v.rh / 2);
    g.rotate(v.q * Math.PI / 2);
    g.drawImage(img, -v.iw / 2, -v.ih / 2);
    g.restore();
  }
  // 노트 하나 그리기: 사진이 있으면 모양대로 자른 사진 + 테두리, 없으면 흰색→줄 색
  // border = 사진 노트의 테두리 색 (안 주면 줄 색, null = 테두리 없음)
  function paintNote(g, shape, x, y, w, h, col, img, crop, border) {
    const ng = g.createLinearGradient(0, y, 0, y + h);
    ng.addColorStop(0, "#ffffff");
    ng.addColorStop(0.35, col);
    ng.addColorStop(1, hexA(col, 0.85));
    g.fillStyle = ng;
    shapePath(g, shape, x, y, w, h);
    g.fill();
    if (!img) return;
    const bw = Math.max(2, Math.min(w, h) * (shape === "bar" ? 0.12 : 0.065));
    g.save();
    shapePath(g, shape, x, y, w, h);
    g.clip();
    drawCrop(g, img, crop, x, y, w, h);
    const sh = g.createLinearGradient(0, y, 0, y + h);       // 위쪽을 살짝 밝게
    sh.addColorStop(0, "rgba(255,255,255,0.2)");
    sh.addColorStop(0.45, "rgba(255,255,255,0)");
    g.fillStyle = sh;
    g.fillRect(x, y, w, h);
    g.restore();
    if (border === null) return;                     // 테두리 없음: 사진만
    g.lineWidth = bw;
    g.strokeStyle = border || col;
    shapePath(g, shape, x + bw / 2, y + bw / 2, w - bw, h - bw);
    g.stroke();
  }
  // 미리 그려 둔 노트 그림 (화면 비율만큼 크게)
  function noteSprite(shape, w, h, col, img, crop, dpr, border) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * dpr));
    c.height = Math.max(1, Math.round(h * dpr));
    const g = c.getContext("2d");
    g.scale(c.width / w, c.height / h);
    paintNote(g, shape, 0, 0, w, h, col, img, crop, border);
    return c;
  }

  // ── 치는 곳 모양: auto = 노트 모양 따라(막대 노트면 선) · line = 선(예전 그대로) · circle = 원 · square = 사각형 ──
  const HIT_SHAPES = [["auto", "노트 따라"], ["line", "선"], ["circle", "원"], ["square", "사각형"]];
  function hitShapeOf(hs, noteShape) {
    const h = HIT_SHAPES.some(([k]) => k === hs) ? hs : "auto";
    if (h !== "auto") return h;
    const n = shapeOf(noteShape);
    return n === "bar" ? "line" : n;
  }
  // 치는 곳 하나: 노트와 같은 크기의 빈 칸 (가운데 = 판정선). 노트가 이 칸에 딱 겹칠 때 치면 완벽
  // on = 누른 빛(0~1), pulse = 박에 맞춰 밝아짐(0~1)
  function paintReceptor(g, shape, cx, cy, w, h, col, on, pulse) {
    const x = cx - w / 2, y = cy - h / 2;
    on = on || 0;
    shapePath(g, shape, x, y, w, h);
    g.fillStyle = "rgba(5,7,16,0.5)";
    g.fill();
    if (on > 0) { g.fillStyle = hexA(col, 0.4 * on); g.fill(); }
    const bw = Math.max(2, Math.min(w, h) * 0.07);
    shapePath(g, shape, x + bw / 2, y + bw / 2, w - bw, h - bw);
    g.lineWidth = bw;
    g.strokeStyle = hexA(col, Math.min(1, 0.6 + 0.2 * (pulse || 0) + 0.4 * on));
    g.stroke();
    const iw = Math.max(1, bw * 0.35);               // 안쪽 가는 흰 테 (딱 맞는 자리를 또렷하게)
    shapePath(g, shape, x + bw + iw / 2, y + bw + iw / 2, w - 2 * bw - iw, h - 2 * bw - iw);
    g.lineWidth = iw;
    g.strokeStyle = `rgba(255,255,255,${0.2 + 0.3 * on})`;
    g.stroke();
  }

  // ── 노트 사진 넣는 방식: same = 모든 노트 같게 · lane = 줄마다 · each = 노트마다 (사진 여러 장을 돌아가며) ──
  const NIMG_MODES = [["same", "모두 같게"], ["lane", "줄마다"], ["each", "노트마다"]];
  const NIMG_ORDERS = [["shuffle", "섞어서"], ["seq", "차례대로"]];
  const NIMG_SET_MAX = 12;

  // ── 사진 노트 테두리: lane = 줄 색 · one = 한 가지 색 · perlane = 줄마다 고른 색 · none = 없음 ──
  const BORDER_MODES = [["lane", "줄 색"], ["one", "한 가지 색"], ["perlane", "줄마다"], ["none", "없음"]];
  // 색깔 코드 → "#rrggbb" (#abc · abc · #aabbcc · aabbcc 다 됨, 아니면 null)
  function colorOk(c) {
    if (typeof c !== "string") return null;
    let s = c.trim().replace(/^#/, "");
    if (/^[0-9a-f]{3}$/i.test(s)) s = s.split("").map((ch) => ch + ch).join("");
    return /^[0-9a-f]{6}$/i.test(s) ? "#" + s.toLowerCase() : null;
  }
  // 설정 s 에서 줄 l (줄 색 col) 사진 노트의 테두리 색 (null = 없음)
  function borderColor(s, l, col) {
    const m = s && s.noteBorder;
    if (m === "none") return null;
    if (m === "one") return colorOk(s.noteBorderColor) || "#ffffff";
    if (m === "perlane") return colorOk((Array.isArray(s.noteBorderColors) ? s.noteBorderColors : [])[l]) || col;
    return col;
  }
  // ── 치는 곳 색: auto = 기본(원·사각형 칸은 줄 색, 선은 예전 판정선) · one = 한 가지 색 · perlane = 줄마다 고른 색 ──
  //    (누를 때 칸이 차는 빛·누른 줄 빛도 이 색)
  const HIT_COLOR_MODES = [["auto", "기본"], ["one", "한 가지 색"], ["perlane", "줄마다"]];
  function hitColorMode(s) { const m = s && s.hitColor; return HIT_COLOR_MODES.some(([k]) => k === m) ? m : "auto"; }
  // 설정 s 에서 줄 l (줄 색 col) 치는 곳 색
  function hitColorOf(s, l, col) {
    const m = hitColorMode(s);
    if (m === "one") return colorOk(s.hitColorOne) || "#ffffff";
    if (m === "perlane") return colorOk((Array.isArray(s.hitColors) ? s.hitColors : [])[l]) || col;
    return col;
  }
  // 치는 곳이 선일 때 판정선 (cols = 줄마다 치는 곳 색, 없으면 예전 판정선: 주황 → 흰색 → 민트)
  function paintHitLine(g, x0, y, lw, lanes, h, cols, pulse) {
    const fw = lw * lanes;
    pulse = pulse || 0;
    if (!cols) {
      const jl = g.createLinearGradient(x0, 0, x0 + fw, 0);
      jl.addColorStop(0, "rgba(255,138,107,0.9)");
      jl.addColorStop(0.5, `rgba(255,255,255,${0.85 + 0.15 * pulse})`);
      jl.addColorStop(1, "rgba(94,231,200,0.9)");
      g.fillStyle = jl;
      g.fillRect(x0, y - h / 2, fw, h);
      return;
    }
    for (let l = 0; l < lanes; l++) {
      g.fillStyle = hexA(cols[l], 0.85 + 0.15 * pulse);
      g.fillRect(x0 + l * lw, y - h / 2, lw, h);
    }
    g.fillStyle = `rgba(255,255,255,${0.22 + 0.3 * pulse})`;      // 가운데 가는 빛 (어두운 색도 선이 보이게)
    g.fillRect(x0, y - 0.5, fw, 1);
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

  // ── 치는 소리 ──
  // 방식: same = 모두 같게, judge = 판정마다(완벽·좋음·아쉬움·놓침·헛누름), lane = 줄마다(1번~7번)
  // 칸 이름(id)은 녹음한 소리를 저장하는 이름이기도 함: same, judge-perfect …, lane-1 … lane-7
  const HIT_MODES = [["same", "모두 같게"], ["judge", "판정마다"], ["lane", "줄마다"]];
  const JUDGE_SLOTS = [["perfect", "완벽"], ["good", "좋음"], ["ok", "아쉬움"], ["miss", "놓침"], ["empty", "헛누름"]];
  function hitSlots(mode, lanes) {
    if (mode === "judge") return JUDGE_SLOTS.map(([k, n]) => ({ id: "judge-" + k, name: n }));
    if (mode === "lane") return Array.from({ length: lanes }, (_, i) => ({ id: "lane-" + (i + 1), name: (i + 1) + "번 줄" }));
    return [{ id: "same", name: "모든 노트" }];
  }
  // 효과음: 타격 효과에 나는 소리 (치는 소리와 따로 크기·녹음)
  const FX_SLOTS = [{ id: "fx-impact", name: "센 박 울림" }, { id: "fx-combo", name: "콤보 고비" }, { id: "fx-hold", name: "긴 노트 끝" }];
  // 줄마다 방식의 기본 소리: 실로폰 같은 음 (5음 음계라 아무렇게 쳐도 어울림)
  const LANE_NOTES = { 4: [72, 76, 79, 84], 5: [72, 74, 76, 79, 81], 6: [72, 74, 76, 79, 81, 84], 7: [72, 74, 76, 79, 81, 84, 86] };
  const SILENT_BY_DEFAULT = new Set(["judge-miss"]);      // 놓침은 기본으로 소리 없음 (녹음하면 남)
  function synthBuf(actx, dur, fn) {
    const sr = actx.sampleRate, n = Math.max(1, Math.floor(sr * dur));
    const b = actx.createBuffer(1, n, sr), d = b.getChannelData(0);
    let seed = 12345;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x3fffffff - 1; };
    for (let i = 0; i < n; i++) d[i] = fn(i / sr, rnd);
    return b;
  }
  function defaultHit(actx, id, lanes) {
    const TAU = 2 * Math.PI;
    if (SILENT_BY_DEFAULT.has(id)) return null;
    if (id === "fx-impact") {
      // 낮게 '쿵' (140Hz → 45Hz 로 내려가는 북 소리 + 짧은 두드림)
      return synthBuf(actx, 0.45, (t, r) => Math.sin(TAU * (45 * t + 4.75 * (1 - Math.exp(-t / 0.05)))) * Math.exp(-t / 0.12) * 0.95
        + r() * 0.35 * Math.exp(-t / 0.006));
    }
    if (id === "fx-combo") {
      // 반짝이는 '띠리링' (도·미·솔·도 차례로)
      const notes = [[0, 1046.5], [0.07, 1318.5], [0.14, 1568], [0.21, 2093]];
      return synthBuf(actx, 1.0, (t, r) => {
        let v = 0;
        for (const [t0, f] of notes) {
          if (t < t0) continue;
          const u = t - t0;
          v += (Math.sin(TAU * f * u) + 0.3 * Math.sin(TAU * 2 * f * u) * Math.exp(-u / 0.05)) * Math.exp(-u / 0.28) * (1 - Math.exp(-u / 0.003));
        }
        return v * 0.28 + r() * 0.04 * Math.exp(-t / 0.4);
      });
    }
    if (id === "fx-hold") {
      // 긴 노트를 끝까지 누르면 부드럽게 '딩'
      return synthBuf(actx, 0.5, (t) => (Math.sin(TAU * 1760 * t) + 0.4 * Math.sin(TAU * 2640 * t) * Math.exp(-t / 0.06))
        * Math.exp(-t / 0.16) * (1 - Math.exp(-t / 0.002)) * 0.4);
    }
    if (id === "judge-perfect") {
      return synthBuf(actx, 0.14, (t, r) => (Math.sin(TAU * 2100 * t) * 0.5 + Math.sin(TAU * 3150 * t) * 0.28 + Math.sin(TAU * 4200 * t) * 0.12)
        * Math.exp(-t / 0.035) + r() * 0.22 * Math.exp(-t / 0.0015));
    }
    if (id === "judge-ok") {
      return synthBuf(actx, 0.09, (t, r) => (Math.sin(TAU * 820 * t) * 0.7 + Math.sin(TAU * 1340 * t) * 0.22) * Math.exp(-t / 0.02)
        + r() * 0.15 * Math.exp(-t / 0.002));
    }
    if (id === "judge-empty") {
      return synthBuf(actx, 0.04, (t, r) => (r() * 0.3 * Math.exp(-t / 0.002) + Math.sin(TAU * 1200 * t) * 0.12 * Math.exp(-t / 0.006)));
    }
    if (id.startsWith("lane-")) {
      const notes = LANE_NOTES[lanes] || LANE_NOTES[7];
      const m = notes[Math.max(0, Math.min(notes.length - 1, (+id.slice(5) || 1) - 1))];
      const f = 440 * Math.pow(2, (m - 69) / 12);
      return synthBuf(actx, 0.32, (t, r) => {
        const env = (1 - Math.exp(-t / 0.002)) * Math.exp(-t / 0.09);
        return (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * 2 * f * t) * Math.exp(-t / 0.03)
          + 0.12 * Math.sin(TAU * 3.9 * f * t) * Math.exp(-t / 0.01)) * 0.6 * env + r() * 0.08 * Math.exp(-t / 0.002);
      });
    }
    // same · judge-good: 예전부터 쓰던 '탁' 소리
    return synthBuf(actx, 0.05, (t, r) => (Math.sin(TAU * 1650 * t) * 0.6 + Math.sin(TAU * 2900 * t) * 0.25) * Math.exp(-t / 0.012)
      + r() * 0.25 * Math.exp(-t / 0.002));
  }

  // ── 노트 효과 (1.6.0 · '노트 다시 만들기' 의 '효과'): 노트가 내려오는 빠르기만 바꿈 — 치는 때·판정은 그대로 ──
  // 빠르기 v(t) 를 쌓은 S(t) = ∫v dt 로 그림: 노트 자리 = 판정선 − (S(노트 시간) − S(지금)) × 화면 빠르기 (효과가 없으면 S(t) = t)
  // rush = 센 소리에서 한순간 확 빨라짐 · stop = 소리가 비는 곳에서 잠깐 멈췄다 다시 · pulse = 박자에 맞춰 빨라졌다 느려졌다 · mix = 부분(4마디)마다 섞어서
  // 무작위 없이 판(노트·박·마디)만 보고 정함 → 같은 판이면 어디서든(대결·노트 코드 친구) 같은 효과
  const FX_KINDS = [["none", "없음"], ["rush", "빨라지기"], ["stop", "멈칫"], ["pulse", "출렁"], ["mix", "섞어서"]];
  function fxOf(k) { return FX_KINDS.some(([v]) => v === k) ? k : "none"; }
  function hash01(a, b, c) {
    let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(((b | 0) + 0x632be5ab) | 0, 0xc2b2ae35) ^ Math.imul((c | 0) ^ 0x27d4eb2f, 0x165667b1);
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }
  // notes = [{ t, end }] (지금 난이도), beats·bars = 박·마디 첫 박 (초), until = 노래 끝 → { kind, at(t), rush, stops, parts } (효과 없음이면 null)
  function makeScroll(kind, notes, beats, bars, until) {
    kind = fxOf(kind);
    const ns = (notes || []).filter((n) => n && Number.isFinite(n.t) && n.t >= 0).slice().sort((a, b) => a.t - b.t);
    if (kind === "none" || ns.length < 2) return null;
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    let lastT = 0;
    for (const n of ns) lastT = Math.max(lastT, n.t, n.end || 0);
    const DT = 1 / 240, T = Math.max(lastT, until || 0) + 2, N = Math.ceil(T / DT) + 2;
    const v = new Float32Array(N).fill(1);
    const bt = (beats || []).filter(Number.isFinite).slice().sort((a, b) => a - b);
    let beatLen = 0.5;
    if (bt.length > 2) {
      const d = [];
      for (let i = 1; i < bt.length; i++) if (bt[i] > bt[i - 1]) d.push(bt[i] - bt[i - 1]);
      d.sort((a, b) => a - b);
      if (d.length) beatLen = clamp(d[d.length >> 1], 0.2, 1.5);
    }
    const barT = (bars || []).filter(Number.isFinite).slice().sort((a, b) => a - b);
    const near = (arr, t, tol) => {
      let lo = 0, hi = arr.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < t) lo = m + 1; else hi = m; }
      return (lo < arr.length && arr[lo] - t <= tol) || (lo > 0 && t - arr[lo - 1] <= tol);
    };
    // 같은 때 치는 노트 묶음(화음) · 노트 머리와 긴 노트 끝 (멈칫은 이 둘을 피해서)
    const mo = [];
    for (const n of ns) {
      const m = mo[mo.length - 1];
      if (m && n.t - m.t < 0.015) { m.n++; if (n.end) m.hold = true; } else mo.push({ t: n.t, n: 1, hold: !!n.end });
    }
    const evs = [0];
    for (const n of ns) { evs.push(n.t); if (n.end > n.t) evs.push(n.end); }
    evs.sort((a, b) => a - b);
    const dur = Math.max(1, lastT - mo[0].t);
    // 부분 나누기: 4마디씩 (마디가 없으면 8초씩)
    const cuts = [];
    if (barT.length >= 2) { for (let i = 0; i < barT.length; i += 4) cuts.push(barT[i]); }
    else for (let t = 0; t < T; t += 8) cuts.push(t);
    if (!cuts.length || cuts[0] > 0) cuts.unshift(0);
    cuts.push(T + 1);
    const parts = [];
    for (let i = 0; i + 1 < cuts.length; i++) if (cuts[i + 1] > cuts[i]) parts.push({ a: cuts[i], b: cuts[i + 1], heads: 0, kind: "none" });
    const partOf = (t) => {
      let lo = 0, hi = parts.length - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (parts[m].a <= t) lo = m; else hi = m - 1; }
      return parts[lo];
    };
    for (const m of mo) partOf(m.t).heads += m.n;
    // 빨라지기 자리: 마디 첫 박 · 화음 · 쉬었다 나오는 노트처럼 센 소리, 바로 뒤에 노트가 붙어 있지 않은 곳
    const kickW = clamp(beatLen * 0.55, 0.16, 0.32);
    const rushC = [];
    for (let k = 0; k < mo.length; k++) {
      const m = mo[k];
      const prev = k > 0 ? m.t - mo[k - 1].t : 9, next = k + 1 < mo.length ? mo[k + 1].t - m.t : 9;
      let sc = near(barT, m.t, 0.03) ? 1.0 : near(bt, m.t, 0.03) ? 0.35 : 0;
      sc += 0.5 * Math.min(2, m.n - 1) + 0.8 * Math.min(1, prev / (2 * beatLen)) + (m.hold ? 0.15 : 0);
      sc += next >= kickW ? 0.6 : next >= kickW * 0.6 ? 0.1 : -0.8;
      if (sc >= 0.9) rushC.push({ t: m.t, sc });
    }
    // 멈칫 자리: 노트(머리·긴 노트 끝)가 없는 틈, 박(반 박)에 맞춰 다음 노트가 오기 조금 전에 멈춤
    const gridAt = (t) => {
      if (!bt.length || t < bt[0]) return null;
      let lo = 0, hi = bt.length - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (bt[m] <= t) lo = m; else hi = m - 1; }
      const b0 = bt[lo], b1 = lo + 1 < bt.length ? bt[lo + 1] : b0 + beatLen, mid = (b0 + b1) / 2;
      return mid <= t ? mid : b0;
    };
    const findStops = (mb, ma, lmin) => {
      const out = [];
      for (let k = 0; k + 1 < evs.length; k++) {
        const e0 = evs[k], e1 = evs[k + 1], G = e1 - e0;
        if (G < lmin + mb + ma) continue;
        let L = clamp(beatLen, lmin, 0.6);
        if (G < L + mb + ma) L = clamp(beatLen / 2, lmin, 0.6);
        if (G < L + mb + ma) L = lmin;
        const latest = e1 - ma - L, earliest = e0 + mb;
        let a = gridAt(latest);
        if (a == null || a < earliest) a = latest;
        out.push({ t: a, L, sc: 1 + (near(barT, a, 0.03) ? 0.5 : 0) + Math.min(1, G / 2) });
      }
      return out;
    };
    let stopC = findStops(0.08, 0.32, 0.22);
    if (stopC.length < dur / 30) stopC = findStops(0.05, 0.24, 0.15);      // 노트가 촘촘한 판: 조금 짧게라도
    // 부분마다 효과 정하기
    const dens = parts.filter((p) => p.heads > 0).map((p) => p.heads / (p.b - p.a)).sort((a, b) => a - b);
    const med = dens.length ? dens[dens.length >> 1] : 0;
    const lively = (p) => p.heads >= 4 && p.heads / (p.b - p.a) >= 0.5 * med;
    const has = (arr, p) => arr.some((c) => c.t >= p.a && c.t < p.b);
    if (kind === "mix") {
      let prevK = "none";
      parts.forEach((p, i) => {
        const opts = [["none", 0.5]];
        if (has(rushC, p)) opts.push(["rush", 1]);
        if (has(stopC, p)) opts.push(["stop", 1]);
        if (lively(p)) opts.push(["pulse", 1]);
        if (opts.length > 1) for (const o of opts) if (o[0] === prevK) o[1] *= 0.3;     // 같은 효과가 이어지지 않게
        const sum = opts.reduce((s, o) => s + o[1], 0);
        let r = hash01(i + 1, p.heads, Math.round(p.a * 100)) * sum, pk = opts[0][0];
        for (const o of opts) { if (r < o[1]) { pk = o[0]; break; } r -= o[1]; }
        p.kind = pk;
        prevK = pk;
      });
    } else for (const p of parts) p.kind = kind === "pulse" ? (lively(p) ? "pulse" : "none") : kind;
    const pick = (cands, gap, cap, k) => {
      const out = [];
      for (const c of cands.filter((c) => partOf(c.t).kind === k).sort((a, b) => b.sc - a.sc || a.t - b.t)) {
        if (out.length >= cap) break;
        if (out.every((o) => Math.abs(o.t - c.t) >= gap)) out.push(c);
      }
      return out.sort((a, b) => a.t - b.t);
    };
    // 빨라지기: 그 순간 확 빨라졌다가 금방 원래대로 (더 내려가는 거리 E 초 = 센 소리일수록 조금 더)
    const rush = pick(rushC, Math.max(1.4, 3 * beatLen), Math.ceil(dur / (kind === "mix" ? 3 : 4.5)), "rush");
    for (const c of rush) {
      const E = 0.16 + 0.12 * clamp((c.sc - 0.9) / 1.5, 0, 1), A = (3 * E) / kickW;
      const i1 = Math.min(N - 1, Math.floor((c.t + kickW) / DT));
      for (let i = Math.ceil(c.t / DT); i <= i1; i++) { const x = (i * DT - c.t) / kickW; v[i] += A * (1 - x) * (1 - x); }
    }
    // 출렁: 마디 첫 박에 맞춰 k 박마다 한 번 (한 번이 1초쯤), 부분이 바뀌는 곳은 부드럽게
    if (parts.some((p) => p.kind === "pulse")) {
      const k = [1, 2, 4].reduce((b, c) => (Math.abs(c * beatLen - 1) < Math.abs(b * beatLen - 1) ? c : b), 1);
      let b0 = 0;
      if (barT.length && bt.length) {
        let best = 1e9;
        for (let i = 0; i < bt.length; i++) { const d = Math.abs(bt[i] - barT[0]); if (d < best) { best = d; b0 = i; } }
      }
      const tgt = new Float32Array(N);
      for (const p of parts) if (p.kind === "pulse") for (let i = Math.max(0, Math.ceil(p.a / DT)); i < Math.min(N, Math.ceil(p.b / DT)); i++) tgt[i] = 1;
      const cs = new Float64Array(N + 1);
      for (let i = 0; i < N; i++) cs[i + 1] = cs[i] + tgt[i];
      const W2 = Math.round(0.75 / DT);
      let j = 0;
      for (let i = 0; i < N; i++) {
        const lo = Math.max(0, i - W2), hi = Math.min(N, i + W2 + 1);
        const amp = (0.42 * (cs[hi] - cs[lo])) / (hi - lo);
        if (amp < 1e-4) continue;
        const t = i * DT;
        let fb;
        if (bt.length < 2) fb = t / beatLen;
        else if (t <= bt[0]) fb = (t - bt[0]) / beatLen;
        else if (t >= bt[bt.length - 1]) fb = bt.length - 1 + (t - bt[bt.length - 1]) / beatLen;
        else { while (j + 1 < bt.length && bt[j + 1] <= t) j++; fb = j + (t - bt[j]) / (bt[j + 1] - bt[j]); }
        const ph = ((((fb - b0) / k) % 1) + 1) % 1;
        v[i] += amp * Math.cos(2 * Math.PI * ph);
      }
    }
    // 멈칫: 그동안 노트가 그 자리에 멈춤 (멈춘 동안 칠 노트는 없음)
    const stops = pick(stopC, Math.max(2, 4 * beatLen), Math.ceil(dur / (kind === "mix" ? 3.5 : 5)), "stop");
    for (const c of stops) {
      const i1 = Math.min(N - 1, Math.floor((c.t + c.L) / DT));
      for (let i = Math.max(0, Math.ceil(c.t / DT)); i <= i1; i++) v[i] = 0;
    }
    const S = new Float64Array(N);
    for (let i = 1; i < N; i++) S[i] = S[i - 1] + (Math.max(0, v[i - 1]) + Math.max(0, v[i])) * 0.5 * DT;
    const last = N - 1;
    return {
      kind, rush: rush.map((c) => c.t), stops: stops.map((c) => [c.t, c.L]), parts: parts.map((p) => [p.a, p.kind]),
      at(t) {
        if (!(t > 0)) return t;
        const x = t / DT, i = Math.floor(x);
        if (i >= last) return S[last] + (t - last * DT);
        return S[i] + (S[i + 1] - S[i]) * (x - i);
      },
    };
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
      this.session = 0;
      this.raf = 0;
      this.src = null;
      this.autoSrc = [];
      this.defCache = new Map();
    }

    defaultHit(id) {
      const k = id + ":" + this.lanes;
      if (!this.defCache.has(k)) this.defCache.set(k, defaultHit(this.actx, id, this.lanes));
      return this.defCache.get(k);
    }

    load(o) {
      this.o = o;
      this.lanes = o.lanes;
      this.keys = o.keys.slice(0, o.lanes);
      this.colors = PALETTE[o.lanes] || PALETTE[4];
      this.video = o.video || null;           // 배경 영상 { el: <video>, offset: 영상 시간 - 노래 시간 }
      this.vidT = "";
      this.applyOpts(o.settings);
      this.notes = o.notes.map((n, i) => ({ i, t: n[0], lane: n[1], end: n[2] || 0, hit: null, dt: 0, tail: null, holding: false }));
      this.byLane = Array.from({ length: this.lanes }, () => []);
      for (const n of this.notes) if (n.lane < this.lanes) this.byLane[n.lane].push(n);
      this.autoQ = this.notes.filter(n => n.lane < this.lanes).sort((a, b) => a.t - b.t);     // 자동 연주 소리 예약용
      this.total = this.notes.length + this.notes.filter(n => n.end).length;
      this.beats = o.beats || [];
      this.bars = new Set((o.bars || []).map(b => b.toFixed(3)));
      // 센 박(마디 첫 박)에 있는 노트·화음 노트: 맞히면 화면이 더 크게 울림
      const barArr = (o.bars || []).slice().sort((a, b) => a - b);
      const nearBar = (t) => {
        let lo = 0, hi = barArr.length;
        while (lo < hi) { const m = (lo + hi) >> 1; if (barArr[m] < t) lo = m + 1; else hi = m; }
        return (lo < barArr.length && Math.abs(barArr[lo] - t) < 0.03) || (lo > 0 && Math.abs(barArr[lo - 1] - t) < 0.03);
      };
      const q = this.autoQ;
      for (let i = 0; i < q.length; i++) {
        const n = q[i];
        n.acc = nearBar(n.t);
        n.chord = (i > 0 && Math.abs(q[i - 1].t - n.t) < 0.015) || (i + 1 < q.length && Math.abs(q[i + 1].t - n.t) < 0.015);
      }
      this.assignPics();
      this.lastNoteT = this.notes.length ? Math.max(...this.notes.map(n => n.end || n.t)) : 0;
      this.endT = Math.min(this.o.buffer.duration, this.lastNoteT + 2.0);
      // 노트 효과 (1.6.0): 빠르기 지도 → 노트·박 선마다 내려오는 자리를 미리 셈 (판정은 시간 그대로)
      this.fxKind = fxOf(o.fx);
      this.setScroll(makeScroll(this.fxKind, this.autoQ, this.beats, o.bars || [], Math.max(this.o.buffer.duration || 0, this.lastNoteT)));
      this.reset();
    }

    // 노트가 내려오는 자리 바꾸기 (효과 · 모드): sc = { at(t) } 또는 함수(노래 시간 → 자리 초, 늘 같거나 커져야 함) 또는 null (효과 없음)
    setScroll(sc) {
      if (typeof sc === "function") sc = { at: sc };
      this.scroll = sc && typeof sc.at === "function" ? sc : null;
      const at = this.scroll ? (t) => this.scroll.at(t) : (t) => t;
      for (const n of this.notes) { n.sp = at(n.t); n.spe = n.end ? at(n.end) : 0; }
      this.beatS = this.beats.map(at);
    }
    scrollAt(t) { return this.scroll ? this.scroll.at(t) : t; }

    // 설정 값 → 게임 값 (처음 불러올 때 + 멈춤 화면에서 설정을 바꿨을 때)
    applyOpts(s) {
      const o = this.o;
      this.offset = (s.offset || 0) / 1000;
      this.visual = (s.visual || 0) / 1000;
      this.speed = s.speed || 5;
      this.laneW = s.laneW || 1;
      this.fastslow = s.fastslow !== false;
      this.dim = s.dim == null ? 0.55 : s.dim;
      this.musicVol = (s.music == null ? 0.85 : s.music) * (o.gain || 1);
      this.hitVol = s.hit == null ? 0.35 : s.hit;
      this.fieldAlpha = s.fieldAlpha == null ? 0.3 : Math.max(0, Math.min(1, +s.fieldAlpha));   // 노트 창 투명도 (0 = 안 비침)
      this.fxPow = s.fx == null ? 1 : Math.max(0, Math.min(2, +s.fx));                          // 타격 효과 세기 (0 = 끔)
      this.shakeOn = s.shake !== false;                                                         // 화면 흔들림
      // 노트 모양·치는 곳 모양·사진 (사진 = 불러 둔 그림 o.noteImgs(사진 id → 그림) + 자르기 값) · 직접 그린 모양 = s.noteDraw
      setCustomShape(s.noteDraw);
      this.shape = shapeOf(s.noteShape);
      this.recShape = hitShapeOf(s.hitShape, s.noteShape);
      this.setPics(s);
      this.borders = Array.from({ length: this.lanes }, (_, l) => borderColor(s, l, this.colors[l]));   // 사진 노트 테두리 색 (null = 없음)
      // 치는 곳 색 (null = 줄 색: 그릴 때 this.colors 를 따름 → 모드가 줄 색을 바꿔도 같이 바뀜)
      this.hitCm = hitColorMode(s);
      this.hitCols = Array.from({ length: this.lanes }, (_, l) => this.hitCm === "auto" ? null : hitColorOf(s, l, null));
      this.sprites = new Map();
      // 치는 소리: 방식에 맞는 칸마다 녹음한 소리(있으면) 아니면 기본 소리
      this.hitMode = HIT_MODES.some(([k]) => k === s.hitMode) ? s.hitMode : "same";
      this.hitGains = s.hitGains || {};       // 칸마다 크기 (1 = 그대로, 0 = 안 남)
      this.hitBufs = {};
      for (const sl of hitSlots(this.hitMode, this.lanes)) {
        const c = o.hitCustom && o.hitCustom[sl.id];
        this.hitBufs[sl.id] = c || this.defaultHit(sl.id);
      }
      // 효과음 (센 박 울림·콤보 고비·긴 노트 끝): 녹음한 소리 아니면 기본 소리, 크기는 따로
      this.fxVol = s.fxVol == null ? 0.5 : Math.max(0, +s.fxVol);
      this.fxBufs = {};
      for (const sl of FX_SLOTS) {
        const c = o.hitCustom && o.hitCustom[sl.id];
        this.fxBufs[sl.id] = c || this.defaultHit(sl.id);
      }
    }

    // 멈춘 동안 설정을 바꾸면 바로 반영 (키 배치·빠르기·보정·크기·치는 소리·투명도·효과)
    applySettings(s, keys, hitCustom, noteImg) {
      this.o.settings = s;
      if (keys) this.keys = keys.slice(0, this.lanes);
      if (hitCustom) this.o.hitCustom = hitCustom;
      if (noteImg instanceof Map) this.o.noteImgs = noteImg;      // 사진 id → 그림
      else if (noteImg !== undefined) this.o.noteImg = noteImg;   // 예전 방식: 그림 하나
      this.applyOpts(s);
      this.assignPics();
      if (this.musicGain) this.musicGain.gain.value = this.musicVol;
      if (this.hitGain) this.hitGain.gain.value = this.hitVol;
      if (this.fxGain) this.fxGain.gain.value = this.fxVol;
      if (this.running) this.resize();
    }

    // 노트 사진: 방식(모두 같게·줄마다·노트마다)에 맞춰 쓸 사진들. 사진 하나 = { img, crop, k(미리 그린 그림 이름) }
    setPics(s) {
      const o = this.o, map = o.noteImgs instanceof Map ? o.noteImgs : null;
      const pic = (e, k) => {
        if (!e || !e.id) return null;
        const img = map ? map.get(e.id) : (o.noteImg && s.noteImg && s.noteImg.id === e.id ? o.noteImg : null);
        return img ? { img, crop: e, k } : null;
      };
      this.imgMode = NIMG_MODES.some(([k]) => k === s.noteImgMode) ? s.noteImgMode : "same";
      this.imgOrder = s.noteImgOrder === "seq" ? "seq" : "shuffle";
      this.picSame = this.imgMode === "same" ? pic(s.noteImg, "s") : null;
      const ln = Array.isArray(s.noteImgLanes) ? s.noteImgLanes : [];
      this.picLane = this.imgMode === "lane" ? Array.from({ length: this.lanes }, (_, l) => pic(ln[l], "l" + l)) : null;
      const set = Array.isArray(s.noteImgSet) ? s.noteImgSet : [];
      this.picSet = this.imgMode === "each" ? set.slice(0, NIMG_SET_MAX).map((e, i) => pic(e, "e" + i)).filter(Boolean) : null;
      this.nImg = this.picSame ? this.picSame.img : null;         // 예전 이름 (모두 같게의 사진)
      this.nCrop = this.picSame ? this.picSame.crop : null;
    }

    // 노트마다 방식: 노트(시간 차례)마다 사진 번호. 섞어서 = 사진을 한 번씩 다 쓰고 다시 섞음
    // (같은 사진이 바로 이어지지 않고, 같은 판이면 늘 같은 차례)
    assignPics() {
      const q = this.autoQ;
      if (!q) return;
      const m = this.picSet ? this.picSet.length : 0;
      if (m < 2) { for (const n of q) n.pic = 0; return; }
      if (this.imgOrder === "seq") { for (let i = 0; i < q.length; i++) q[i].pic = i % m; return; }
      let seed = (0x2545F491 ^ Math.imul(m, 0x9E3779B1)) >>> 0;
      const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
      let bag = [], prev = -1;
      for (const n of q) {
        if (!bag.length) {
          bag = Array.from({ length: m }, (_, k) => k);
          for (let k = m - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); const t = bag[k]; bag[k] = bag[j]; bag[j] = t; }
          if (bag[m - 1] === prev) { const t = bag[0]; bag[0] = bag[m - 1]; bag[m - 1] = t; }
        }
        n.pic = bag.pop();
        prev = n.pic;
      }
    }

    // 노트 n (줄 l) 에 넣을 사진 (없으면 null)
    picOf(n, l) {
      if (this.picSet) return this.picSet.length ? this.picSet[(n.pic || 0) % this.picSet.length] : null;
      if (this.picLane) return this.picLane[l] || null;
      return this.picSame;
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
      // 타격 효과: 불꽃 조각 · 화면 흔들림(0~1) · 판정선 빛 · 콤보 튀기 · 콤보 고비 · 놓침 붉은 빛
      this.parts = [];
      this.trauma = 0;
      this.lineFlash = 0;
      this.comboPop = 0;
      this.milestone = null;
      this.missFlash = 0;
      this.lastDrawP = 0;
      this.vidPlayAt = 0;
      this.lastJ = null;
      this.shownScore = 0;
      this.drawPtr = 0;
      this.off = null;
      this.ended = false;
      this.lastSt = -LEAD;     // 시계가 아직 없을 때 쓰는 노래 시간 (마지막으로 그린 때)
      this.pausedAt = 0;
      this.resumeAt = 0;
      this.countLeft = 0;
      this.autoI = 0;
      this.lastMissSnd = 0;
      // 대결 아이템 (1.7.0): 방패가 누른 줄 · 누른 키 → 줄 · 거울 · 총 · 점수 더하기(아이템)·점수 색
      this.autoPr = new Array(this.lanes).fill(false);
      this.autoPrOn = false;
      this.keyLane = new Map();
      this.mirOn = false;
      this.mk = 0;
      this.blockHit = null;
      this.scoreAdj = 0;
      this.scoreCol = null;
    }

    // ── 시계 ──
    updateClock() {
      const a = this.actx;
      if (a.state !== "running") return;          // 멈춘 소리 장치로는 시계를 맞추지 않음
      let est = null;
      if (a.getOutputTimestamp) {
        const ts = a.getOutputTimestamp();
        if (ts && ts.performanceTime > 0 && ts.contextTime > 0) est = ts.contextTime - ts.performanceTime / 1000;
      }
      if (est === null) est = a.currentTime - (a.outputLatency || a.baseLatency || 0) - performance.now() / 1000;
      if (this.off === null || Math.abs(est - this.off) > 0.04) this.off = est;
      else this.off += (est - this.off) * 0.06;
    }
    // 노래 시간(초) = 소리 장치 시간 - startCtx. 시계가 아직 없으면 마지막으로 그린 때에 멈춰 있음
    // (예전엔 여기서 엄청 큰 값이 나와서 노트가 한꺼번에 '놓침'이 되고 화면에서 사라졌음)
    songAt(perfMs) {
      if (this.off === null) return this.lastSt;
      return perfMs / 1000 + this.off - this.startCtx;
    }
    now() { return this.songAt(performance.now()); }

    // ── 시작·멈춤 ──
    // lead = 노래가 나오기까지 남은 초 (안 주면 LEAD · 대결은 방장이 정한 시각에 모두 같이 시작하려고 줌)
    start(fromSong, lead) {
      this.halt();                         // 전에 울리던 노래·화면 고리·예약을 모두 멈춤 (두 곡이 겹치지 않게)
      this.reset();
      this.resize();
      this.attach();
      this.ptrLane.clear();
      const a = this.actx;
      this.musicGain = a.createGain();
      this.musicGain.gain.value = this.musicVol;
      this.musicGain.connect(a.destination);
      this.hitGain = a.createGain();
      this.hitGain.gain.value = this.hitVol;
      this.hitGain.connect(a.destination);
      this.fxGain = a.createGain();
      this.fxGain.gain.value = this.fxVol;
      this.fxGain.connect(a.destination);
      this.lastImpact = -1;
      const from = Math.max(0, fromSong || 0);
      if (from > 0) {
        // 중간부터 시작(시험·연습용): 앞 노트는 셈에서 뺌
        for (const n of this.notes) {
          if (n.t < from - 0.2) { n.hit = "skip"; if (n.end) n.tail = "skip"; this.total -= n.end ? 2 : 1; }
        }
      }
      const ld = lead > 0 ? lead : LEAD;
      this.lastSt = from - ld;
      this.autoI = this.firstAuto(from - 0.2);
      this.running = true;
      this.paused = false;
      this.playFrom(from, ld);
      this.loop();
    }

    // 노래를 songT 초 자리부터, 지금부터 lead 초 뒤에 울림 (소리 장치 시계로 예약해서 정확함)
    playFrom(songT, lead) {
      this.stopMusic();
      const a = this.actx;
      if (a.state !== "running") a.resume();         // 키·단추를 누른 뒤라 열 수 있음
      const when = a.currentTime + lead;
      this.startCtx = when - songT;
      const src = a.createBufferSource();
      src.buffer = this.o.buffer;
      src.connect(this.musicGain);
      if (songT >= 0) src.start(when, songT);
      else src.start(this.startCtx, 0);              // 노래 시작 전(준비 중)에 멈췄던 경우
      this.src = src;
    }

    stopMusic() {
      const s = this.src;
      this.src = null;
      if (!s) return;
      try { s.stop(); } catch (e) { /* 이미 멈춤 */ }
      try { s.disconnect(); } catch (e) { /* 이미 끊김 */ }
    }

    stopAutoSounds() {
      for (const s of this.autoSrc) { try { s.stop(); } catch (e) { /* 이미 끝남 */ } }
      this.autoSrc = [];
    }

    // 한 판을 완전히 끝냄: 노래·자동 연주 소리·화면 고리·끝내기 예약·키 듣기
    halt() {
      this.running = false;
      this.session++;
      if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
      clearTimeout(this.endTimer);
      this.stopMusic();
      this.stopAutoSounds();
      try { this.musicGain && this.musicGain.disconnect(); } catch (e) { /* 끊김 */ }
      try { this.hitGain && this.hitGain.disconnect(); } catch (e) { /* 끊김 */ }
      try { this.fxGain && this.fxGain.disconnect(); } catch (e) { /* 끊김 */ }
      this.musicGain = null;
      this.hitGain = null;
      this.fxGain = null;
      if (this.video && this.video.el) {
        try { this.video.el.pause(); this.video.el.playbackRate = 1; this.video.el.style.transform = ""; } catch (e) { /* 없음 */ }
      }
      this.vidT = "";
      this.detach();
    }

    // 화면 고리는 한 판에 하나만 (지난 판의 고리는 번호가 달라서 스스로 멈춤)
    loop() {
      const sess = this.session;
      const tick = () => {
        if (sess !== this.session || !this.running) return;
        this.raf = requestAnimationFrame(tick);
        this.frame();
      };
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = requestAnimationFrame(tick);
    }

    attach() {
      window.addEventListener("resize", this._resize);
      window.addEventListener("keydown", this._onKeyDown, true);
      window.addEventListener("keyup", this._onKeyUp, true);
      this.cv.addEventListener("pointerdown", this._onPtrDown);
      this.cv.addEventListener("pointerup", this._onPtrUp);
      this.cv.addEventListener("pointercancel", this._onPtrUp);
    }

    detach() {
      window.removeEventListener("resize", this._resize);
      window.removeEventListener("keydown", this._onKeyDown, true);
      window.removeEventListener("keyup", this._onKeyUp, true);
      this.cv.removeEventListener("pointerdown", this._onPtrDown);
      this.cv.removeEventListener("pointerup", this._onPtrUp);
      this.cv.removeEventListener("pointercancel", this._onPtrUp);
    }

    // 멈춤: 소리 장치는 그대로 두고 노래만 멈춤. 세는 중에 또 멈추면 세기를 그만둠
    // (대결 noPause: 모두 같이 흘러가므로 멈추지 않음 — Esc·맨 위 누르기는 onEsc 로)
    pause() {
      if (!this.running || this.ended || this.o.noPause) return;
      if (this.paused) {
        if (!this.resumeAt) return;
        this.resumeAt = 0;
        this.stopMusic();
        this.stopAutoSounds();
        if (this.o.onPause) this.o.onPause();
        return;
      }
      this.updateClock();
      this.pausedAt = this.songAt(performance.now());
      this.paused = true;
      this.resumeAt = 0;
      this.stopMusic();
      this.stopAutoSounds();
      for (let l = 0; l < this.lanes; l++) this.pressed[l] = false;
      if (this.o.onPause) this.o.onPause();
    }

    // 계속: 3·2·1 세는 동안 멈춘 자리부터 노래를 예약해 두고, 소리 장치 시계가 그 자리에 닿으면 이어서 함
    resume() {
      if (!this.running || !this.paused || this.resumeAt) return;
      this.resumeAt = performance.now() + RESUME_LEAD * 1000;
      this.countLeft = RESUME_LEAD;
      this.autoI = this.firstAuto(this.pausedAt - 0.01);
      this.playFrom(this.pausedAt, RESUME_LEAD);
    }

    quit() { this.halt(); }

    firstAuto(t) {
      const q = this.autoQ || [];
      let lo = 0, hi = q.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (q[m].t < t) lo = m + 1; else hi = m; }
      return lo;
    }

    // ── 치는 소리 ──
    hitId(lane, jk) {
      if (this.hitMode === "judge") return "judge-" + jk;
      if (jk === "miss") return null;
      return this.hitMode === "lane" ? "lane-" + (lane + 1) : "same";
    }

    playHit(id, when) {
      if (!(this.hitVol > 0) || !id || !this.hitGain) return null;
      const buf = this.hitBufs[id];
      if (!buf) return null;
      const gv = this.hitGains[id] == null ? 1 : this.hitGains[id];
      if (!(gv > 0)) return null;
      const s = this.actx.createBufferSource();
      s.buffer = buf;
      if (gv !== 1) {
        const g = this.actx.createGain();
        g.gain.value = gv;
        s.connect(g);
        g.connect(this.hitGain);
      } else s.connect(this.hitGain);
      s.start(when || 0);
      return s;
    }

    // 효과음 (센 박 울림·콤보 고비·긴 노트 끝): 효과음 크기 × 칸마다 크기
    playFx(id, when) {
      if (!(this.fxVol > 0) || !this.fxGain) return null;
      const buf = this.fxBufs[id];
      if (!buf) return null;
      const gv = this.hitGains[id] == null ? 1 : this.hitGains[id];
      if (!(gv > 0)) return null;
      const s = this.actx.createBufferSource();
      s.buffer = buf;
      if (gv !== 1) {
        const g = this.actx.createGain();
        g.gain.value = gv;
        s.connect(g);
        g.connect(this.fxGain);
      } else s.connect(this.fxGain);
      s.start(when || 0);
      return s;
    }

    // 센 박·화음 노트를 맞혔을 때 '쿵' (화음은 한 번만)
    impactSound(n, when) {
      if (!n || !(n.acc || n.chord)) return null;
      if (Math.abs(n.t - this.lastImpact) < 0.03) return null;
      this.lastImpact = n.t;
      return this.playFx("fx-impact", when);
    }

    missSound() {
      if (this.hitMode !== "judge" || this.o.autoplay) return;
      const p = performance.now();
      if (p - this.lastMissSnd < 150) return;           // 한꺼번에 놓치면 한 번만
      this.lastMissSnd = p;
      this.playHit("judge-miss");
    }

    // 자동 연주: 치는 소리를 소리 장치 시계로 미리 걸어 둠 (화면 틀보다 정확해서 노래와 딱 맞음)
    autoSounds(st) {
      if (!(this.hitVol > 0) && !(this.fxVol > 0)) return;
      const q = this.autoQ;
      while (this.autoI < q.length && q[this.autoI].t <= st + 0.2) {
        const n = q[this.autoI++];
        if (n.hit === "skip" || n.t < st - 0.03) continue;
        const s = this.playHit(this.hitId(n.lane, "perfect"), this.startCtx + n.t);
        if (s) this.autoSrc.push(s);
        const fx = this.impactSound(n, this.startCtx + n.t);       // 자동 연주도 효과음을 노래 시계로 예약
        if (fx) this.autoSrc.push(fx);
      }
      if (this.autoSrc.length > 96) this.autoSrc = this.autoSrc.slice(-48);
    }

    // ── 입력 ──
    // 키 → 줄 (대결 '거울' 에 맞으면 좌우가 바뀜: 보이는 자리의 키로 침)
    laneOf(code) {
      const k = this.keys.indexOf(code);
      return k >= 0 && this.mirOn ? this.lanes - 1 - k : k;
    }

    onKeyDown(e) {
      if (!this.running || this.inputOff) return;     // 멈춤 화면에서 설정 창을 연 동안은 키를 설정 창에 맡김
      if (e.code === "Escape") {
        e.preventDefault();
        if (this.o.noPause) { if (!e.repeat && this.o.onEsc) this.o.onEsc(); return; }
        if (this.paused && !this.resumeAt) { if (this.o.onEscPaused) this.o.onEscPaused(); } else this.pause();
        return;
      }
      const lane = this.laneOf(e.code);
      if (lane < 0) {
        // 대결 아이템 키 (1.7.0): 줄 키가 아닌 키는 대결에 먼저 물어봄 (쓰면 true)
        if (this.o.onOtherKey && !this.paused) {
          let used = false;
          try { used = this.o.onOtherKey(e); } catch (er) { console.error(er); }
          if (used) { e.preventDefault(); return; }
        }
        // 게임 중 Enter·스페이스 등이 화면 뒤 '시작' 단추를 다시 누르던 버그 막기 (노래가 다시·겹쳐 나오던 원인)
        if (!this.paused && BLOCK.has(e.code)) e.preventDefault();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || this.paused || this.pressed[lane]) return;
      this.keyLane.set(e.code, lane);               // 뗄 때도 같은 줄 (누른 사이에 거울이 바뀌어도)
      this.down(lane, e.timeStamp);
    }

    down(lane, ts) {
      this.pressed[lane] = true;
      this.pressT[lane] = performance.now();
      const bf = this.bfx;
      // 대결: 방패(자동으로 완벽) 동안은 내가 누른 것은 안 침 · 총에 맞은 줄은 눌러도 안 쳐짐
      if (bf && (bf.auto || bf.block === lane)) { if (bf.block === lane) this.blockHit = { lane, p: this.pressT[lane] }; return; }
      const jk = this.press(lane, this.songAt(ts || performance.now()));
      this.playHit(this.hitId(lane, jk || "empty"));
    }

    // 손가락(휴대폰·태블릿): 줄을 눌러서 치기, 위쪽 제목을 누르면 멈춤
    onPtrDown(e) {
      if (!this.running || this.paused) return;
      e.preventDefault();
      const r = this.cv.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (y < 70) {                                  // 맨 위를 누르면 멈춤 (손가락에는 Esc 가 없어서)
        if (this.o.noPause) { if (this.o.onEsc) this.o.onEsc(); } else this.pause();
        return;
      }
      if (this.o.onTap) {                            // 대결: 아이템 칸을 누르면 아이템 쓰기 (1.7.0)
        let used = false;
        try { used = this.o.onTap(x, y); } catch (er) { console.error(er); }
        if (used) return;
      }
      const pos = Math.floor((x - this.fx0) / this.lw);
      if (pos < 0 || pos >= this.lanes) return;
      const lane = this.mirOn ? this.lanes - 1 - pos : pos;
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
      if (!this.running || this.inputOff) return;
      const lane = this.keyLane.has(e.code) ? this.keyLane.get(e.code) : this.laneOf(e.code);
      this.keyLane.delete(e.code);
      if (lane < 0) {
        if (!this.paused && BLOCK.has(e.code)) e.preventDefault();     // 스페이스는 뗄 때 단추가 눌림
        return;
      }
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
      if (i >= arr.length) return null;
      const n = arr[i];
      const dt = ta - n.t;
      if (dt < -WIN_OK || dt > WIN_OK) return null;      // 칠 노트가 없음 = 헛누름
      let j = J[2];
      for (const x of J) if (Math.abs(dt) <= x.win) { j = x; break; }
      n.hit = j.key;
      n.dt = dt;
      this.hits.push(dt);
      this.judge(j, lane, dt, false, n);
      this.hitFx(lane, j, n);
      if (n.end) { n.holding = true; this.holding[lane] = n; }
      return j.key;
    }

    release(lane, t) {
      const n = this.holding[lane];
      if (!n || n.autoHold) return;           // 방패가 잡아 준 긴 노트는 떼도 끝까지 (끝나면 sweep 이 완벽으로)
      const ta = t - this.offset;
      this.holding[lane] = null;
      n.holding = false;
      if (ta < n.end - HOLD_EARLY) { n.tail = "miss"; this.judge(MISS, lane, 0, true, n); this.missFx(); }
      else { n.tail = "perfect"; this.judge(J[0], lane, 0, true, n); this.tailFx(lane); }
    }

    // n = 판정한 노트 (대결: 몇 번째 노트인지 친구에게 알림)
    judge(j, lane, dt, isTail, n) {
      this.counts[j.key]++;
      this.judged++;
      this.sumW += j.w;
      if (j.key === "miss") this.combo = 0;
      else { this.combo++; if (this.combo > this.maxCombo) this.maxCombo = this.combo; }
      const p = performance.now();
      this.lastJ = { j, dt, p, tail: !!isTail };
      if (j.key !== "miss") this.fx.push({ lane, p, color: j.key === "perfect" ? this.colors[lane] : j.color, big: j.key === "perfect" });
      if (j.key !== "miss" && this.combo >= 50 && this.combo % 50 === 0) {
        // 콤보 고비(50·100·150…): 큰 글씨 + 빛 물결 + 크게 흔들림 + 효과음
        this.milestone = { p, n: this.combo };
        this.kick(0.5);
        this.playFx("fx-combo");
      }
      if (this.o.onJudge) {
        try { this.o.onJudge(j.key, n ? n.i : -1, !!isTail, lane); } catch (e) { console.error(e); }
      }
      const MODS = window.DudrimMods;
      if (MODS && MODS.has("hit")) {
        MODS.emit("hit", {
          judge: j.key, name: j.name, lane, ms: Math.round((dt || 0) * 10000) / 10, tail: !!isTail,
          combo: this.combo, score: this.score(), auto: !!this.o.autoplay,
        });
      }
    }

    // ── 타격 효과 ──
    // 흔들림 양(trauma)을 쌓고 시간이 지나면 줄어듦. 화면이 실제로 움직이는 크기는 양의 제곱에 비례
    kick(amount) {
      if (!this.shakeOn) return;
      this.trauma = Math.min(1, this.trauma + amount);
    }

    hitFx(lane, j, n) {
      const P = this.fxPow;
      // 노트를 칠 때마다 아주 작게, 센 박·화음 노트는 크게 울림 (+ '쿵' 효과음 — 자동 연주는 노래 시계로 미리 예약해 둠)
      this.kick(0.05 + (n && n.acc ? 0.2 : 0) + (n && n.chord ? 0.14 : 0));
      if (!this.o.autoplay) this.impactSound(n);
      if (!(P > 0)) return;
      const p = performance.now();
      const x = this.laneX(lane) + this.lw / 2, y = this.lineY;
      const col = j.key === "perfect" ? this.colors[lane] : j.color;
      const cnt = Math.round((j.key === "perfect" ? 12 : j.key === "good" ? 7 : 3) * Math.min(1.6, 0.4 + 0.6 * P));
      for (let k = 0; k < cnt; k++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.0;
        const sp = (240 + Math.random() * 440) * (0.6 + 0.4 * P);
        this.parts.push({ x: x + (Math.random() - 0.5) * this.lw * 0.5, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          born: p, life: 0.3 + Math.random() * 0.3, col, size: 2.5 + Math.random() * 3 * Math.min(1.5, P) });
      }
      if (this.parts.length > 300) this.parts.splice(0, this.parts.length - 300);
      this.lineFlash = Math.min(1, this.lineFlash + (j.key === "perfect" ? 0.55 : 0.35) * Math.min(1.5, P));
      this.comboPop = 1;
    }

    tailFx(lane) {
      this.kick(0.12);
      this.playFx("fx-hold");
      if (!(this.fxPow > 0)) return;
      this.hitFx(lane, J[0], null);
    }

    missFx() {
      if (this.shakeOn) this.trauma = Math.max(this.trauma, 0.28);    // 놓치면 잠깐 흔들림 (여러 개를 한꺼번에 놓쳐도 더 세지지 않게)
      if (this.fxPow > 0) this.missFlash = 1;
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
            this.judge(MISS, l, 0, false, n);
            if (n.end) { n.tail = "miss"; this.judge(MISS, l, 0, true, n); }
            this.missSound();
            this.missFx();
          }
          i++;
        }
        this.ptr[l] = i;
        const h = this.holding[l];
        if (h && ta >= h.end) {
          this.holding[l] = null;
          h.holding = false;
          h.tail = "perfect";
          this.judge(J[0], l, 0, true, h);
          this.tailFx(l);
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

    // 대결 방패 (1.7.0): 그동안 노트를 모두 완벽으로 쳐 줌 (치는 소리도) · 긴 노트는 방패가 끝나도 끝까지
    shieldStep(st, p) {
      const ta = st - this.offset;
      this.autoPrOn = true;
      for (let l = 0; l < this.lanes; l++) {
        const h = this.holding[l];
        if (this.autoPr[l] && !(h && h.autoHold)) { this.autoPr[l] = false; this.pressed[l] = false; }
        const arr = this.byLane[l];
        let i = this.ptr[l];
        while (i < arr.length && arr[i].hit) i++;
        if (i < arr.length && ta >= arr[i].t) {
          const n = arr[i];
          this.press(l, n.t + this.offset);
          this.pressT[l] = p;
          if (n.end && n.holding) { n.autoHold = true; this.pressed[l] = true; this.autoPr[l] = true; }
          this.playHit(this.hitId(l, "perfect"));
        }
      }
    }
    endShield() {
      this.autoPrOn = false;
      for (let l = 0; l < this.lanes; l++) if (this.autoPr[l]) { this.autoPr[l] = false; this.pressed[l] = false; }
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
      this.sprites = new Map();                  // 크기가 바뀌면 노트 그림을 새로
    }

    frame() {
      if (!this.running) return;
      const p = performance.now();
      const a = this.actx;
      // 소리 장치가 저절로 멈추면(장치 바뀜 등) 노래 없이 노트만 흐르지 않게 게임도 멈춤
      // (대결은 멈추지 않고 소리 장치를 다시 켜 봄)
      if (this.off !== null && a.state !== "running" && !this.paused && !this.ended) {
        if (!this.o.noPause) this.pause();
        else if (a.state === "suspended" && (!this.wakeAt || p - this.wakeAt > 1000)) { this.wakeAt = p; a.resume(); }
      }
      this.updateClock();
      if (this.paused) {
        if (this.resumeAt) {
          const st = this.off === null ? null : this.songAt(p);
          this.countLeft = st === null ? (this.resumeAt - p) / 1000 : this.pausedAt - st;
          if (st !== null && st >= this.pausedAt) {
            this.paused = false;
            this.resumeAt = 0;
          } else if (p - this.resumeAt > 3000 && a.state !== "running") {
            a.resume();
          }
        }
        if (this.paused) { this.syncVideo(this.pausedAt, false, p); this.draw(this.pausedAt, p); return; }
      }
      const st = this.songAt(p);
      this.lastSt = st;
      if (this.o.autoplay) { this.autoStep(st, p); this.autoSounds(st); }
      else if (this.bfx && this.bfx.auto && !this.ended) this.shieldStep(st, p);
      else if (this.autoPrOn) this.endShield();
      this.sweep(st);
      this.syncVideo(st, !this.ended && this.off !== null, p);
      this.draw(st, p);
      if (!this.ended && st > this.endT && this.judged >= this.total) {
        this.ended = true;
        if (this.musicGain) this.musicGain.gain.setTargetAtTime(0, a.currentTime, 0.4);
        const sess = this.session;
        this.endTimer = setTimeout(() => {
          if (sess !== this.session) return;         // 그 사이에 새 판을 시작했으면 끝내지 않음
          const res = this.result();
          this.halt();
          if (this.o.onEnd) this.o.onEnd(res);
        }, 1200);
      }
    }

    // ── 배경 영상: 노래 시계에 맞춰 영상을 따라가게 함 ──
    // 목표 = 노래 시간 - 화면 보정 + 영상 시간 차이. 조금 어긋나면 빠르기를 살짝 바꿔 따라잡고, 많이 어긋나면 그 자리로 건너뜀
    syncVideo(st, playing, p) {
      const v = this.video;
      if (!v || !v.el) return;
      const el = v.el;
      if (el.readyState < 1) return;
      const dur = isFinite(el.duration) ? el.duration : 0;
      const target = st - this.visual + (v.offset || 0);
      const end = dur ? dur - 0.05 : 1e9;
      if (!playing || target < 0 || target >= end) {
        if (!el.paused) el.pause();
        const want = Math.max(0, Math.min(end, target));
        if (!el.seeking && Math.abs(el.currentTime - want) > 0.25) el.currentTime = want;
        if (el.playbackRate !== 1) el.playbackRate = 1;
        return;
      }
      if (el.paused) {
        if (!el.seeking && Math.abs(el.currentTime - target) > 0.08) el.currentTime = target;
        if (!this.vidPlayAt || p - this.vidPlayAt > 400) {
          this.vidPlayAt = p;
          const pr = el.play();
          if (pr && pr.catch) pr.catch(() => { /* 다음 틀에 다시 */ });
        }
        return;
      }
      if (el.seeking) return;
      const d = el.currentTime - target;
      if (Math.abs(d) > 0.35) { el.currentTime = target + 0.08; el.playbackRate = 1; return; }
      const rate = Math.abs(d) < 0.012 ? 1 : 1 - Math.max(-0.1, Math.min(0.1, d * 1.5));
      if (Math.abs(el.playbackRate - rate) > 0.004) el.playbackRate = rate;
    }

    draw(st, p) {
      const g = this.g, W = this.W, H = this.H;
      const vt = st - this.visual;
      const sv = this.scroll ? this.scroll.at(vt) : vt;     // 노트 효과: 지금 '내려오는 자리' (효과가 없으면 vt 그대로)
      // 대결 방해 효과 (battle.js 가 bfx 에 0~1 세기로 넣음): 빨라지기(speed 배) · 커튼(curtain) · 흔들기(wobble)
      const bf = this.bfx;
      const sm = bf && bf.speed > 0 ? bf.speed : 1;
      const pps = this.pps * sm, travel = this.travel / sm;
      // 대결 '거울' (1.7.0): 줄 자리가 좌우로 바뀜 (부드럽게 미끄러지고, 반을 넘으면 키도 보이는 자리대로)
      const mr = bf && bf.mirror > 0 ? Math.min(1, bf.mirror) : 0;
      const mk = mr * mr * (3 - 2 * mr);
      this.mk = mk;
      this.mirOn = mk >= 0.5;
      // 타격 효과 줄이기 (지난 틀부터 지난 시간만큼)
      const dt = this.lastDrawP ? Math.min(0.1, Math.max(0, (p - this.lastDrawP) / 1000)) : 0;
      this.lastDrawP = p;
      this.trauma = Math.max(0, this.trauma - dt * 1.7);
      this.lineFlash *= Math.exp(-dt / 0.09);
      this.comboPop *= Math.exp(-dt / 0.08);
      this.missFlash *= Math.exp(-dt / 0.16);
      // 화면 흔들림: 흔들림 양의 제곱만큼, 부드럽게 떨리는 두 물결을 섞음
      let sx = 0, sy = 0;
      if (this.shakeOn && this.trauma > 0.002) {
        const amp = 15 * this.trauma * this.trauma;
        sx = amp * (Math.sin(p * 0.061 + 1.3) * 0.6 + Math.sin(p * 0.137 + 0.4) * 0.4);
        sy = amp * (Math.sin(p * 0.053 + 2.1) * 0.6 + Math.sin(p * 0.121 + 2.9) * 0.4);
      }
      if (bf && bf.wobble > 0.001) sx += bf.wobble * Math.min(70, this.lw * 0.62) * Math.sin(p * 0.0069);
      const vid = this.video && this.video.el;
      if (vid) {
        const tr = sx || sy ? `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) scale(1.03)` : "scale(1.03)";
        if (tr !== this.vidT) { vid.style.transform = tr; this.vidT = tr; }
      }
      g.setTransform(this.dpr, 0, 0, this.dpr, sx * this.dpr, sy * this.dpr);
      // 배경 + 박에 맞춰 숨쉬는 빛 (영상이 있으면 영상을 '배경 어둡게' 만큼 어둡게)
      g.clearRect(-30, -30, W + 60, H + 60);
      if (vid) {
        g.fillStyle = `rgba(0,0,0,${Math.min(0.95, this.dim * 0.75)})`;
        g.fillRect(-30, -30, W + 60, H + 60);
      } else {
        g.fillStyle = "#070912";
        g.fillRect(-30, -30, W + 60, H + 60);
      }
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
      const a1 = (0.10 + (barPulse ? 0.22 : 0.12) * pulse) * (1 - this.dim * 0.6) * (vid ? 0.55 : 1);
      rg.addColorStop(0, `rgba(120,90,255,${a1 + 0.05})`);
      rg.addColorStop(0.45, `rgba(255,120,110,${a1 * 0.5})`);
      rg.addColorStop(1, "rgba(7,9,18,0)");
      g.fillStyle = rg;
      g.fillRect(-30, -30, W + 60, H + 60);

      const x0 = this.fx0, lw = this.lw, fw = this.fw, lineY = this.lineY;
      const lx = mk > 0 ? (l) => x0 + (l + (this.lanes - 1 - 2 * l) * mk) * lw : (l) => x0 + l * lw;    // 줄 l 의 왼쪽 끝
      // 줄 바탕 (노트 창 투명도만큼 비침: 0% = 뒤가 전혀 안 보임, 100% = 다 비침)
      g.fillStyle = `rgba(12,16,34,${1 - this.fieldAlpha})`;
      g.fillRect(x0, -30, fw, H + 60);
      const edge = g.createLinearGradient(0, 0, 0, H);
      edge.addColorStop(0, "rgba(140,160,255,0.05)");
      edge.addColorStop(0.85, "rgba(140,160,255,0.35)");
      edge.addColorStop(1, "rgba(140,160,255,0.05)");
      g.fillStyle = edge;
      g.fillRect(x0 - 2, -30, 2, H + 60);
      g.fillRect(x0 + fw, -30, 2, H + 60);
      g.fillStyle = `rgba(255,255,255,${0.05 + 0.04 * this.fieldAlpha})`;
      for (let l = 1; l < this.lanes; l++) g.fillRect(x0 + l * lw - 0.5, -30, 1, H + 60);

      // 치는 곳 색 (줄마다, 기본이면 줄 색)
      const hcs = this.hcs || (this.hcs = []);
      for (let l = 0; l < this.lanes; l++) hcs[l] = (this.hitCols && this.hitCols[l]) || this.colors[l];
      // 누른 줄 빛 (치는 곳 색)
      const ons = this.ons || (this.ons = []);
      for (let l = 0; l < this.lanes; l++) {
        const since = (p - this.pressT[l]) / 1000;
        const on = this.pressed[l] ? 1 : Math.max(0, 1 - since / 0.15);
        ons[l] = on;
        if (on > 0) {
          const lg = g.createLinearGradient(0, lineY, 0, lineY - H * 0.45);
          lg.addColorStop(0, hexA(hcs[l], 0.32 * on));
          lg.addColorStop(1, hexA(hcs[l], 0));
          g.fillStyle = lg;
          g.fillRect(lx(l), lineY - H * 0.45, lw, H * 0.45);
        }
      }

      // 박·마디 선 (tTop·tBot·노트 자리는 '내려오는 자리' 단위: 효과가 없으면 시간과 같음)
      const tTop = sv + travel * 1.05, tBot = sv - (H - lineY) / pps;
      const bS = this.beatS && this.beatS.length === this.beats.length ? this.beatS : this.beats;
      for (let k = 0; k < bS.length; k++) {
        const bs = bS[k];
        if (bs < tBot) continue;
        if (bs > tTop) break;
        const y = lineY - (bs - sv) * pps;
        const bar = this.bars.has(this.beats[k].toFixed(3));
        g.fillStyle = bar ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.06)";
        g.fillRect(x0, Math.round(y), fw, bar ? 2 : 1);
      }

      // 치는 곳 (원·사각형): 판정선 자리에 노트와 같은 크기의 빈 칸 → 노트가 칸에 딱 겹칠 때 치면 완벽 (노트보다 밑에 그림)
      const rec = this.recShape !== "line", rbox = rec ? noteBox(this.recShape, lw) : null;
      if (rec) {
        g.fillStyle = `rgba(255,255,255,${(0.05 + 0.08 * pulse) * (1 - this.fieldAlpha * 0.5)})`;
        g.fillRect(x0, lineY, fw, H - lineY + 30);
        g.fillStyle = "rgba(255,255,255,0.2)";
        g.fillRect(x0, lineY - 0.5, fw, 1);
        for (let l = 0; l < this.lanes; l++) paintReceptor(g, this.recShape, lx(l) + lw / 2, lineY, rbox.w, rbox.h, hcs[l], ons[l], pulse);
      }

      // 노트 (모양: 막대·원·사각형, 사진이 있으면 머리에 사진 — 모두 같게·줄마다·노트마다)
      const nh = Math.max(12, lw * 0.26);
      const shp = this.shape, box = noteBox(shp, lw), hw = box.w, hh = box.h;
      for (let l = 0; l < this.lanes; l++) {
        const arr = this.byLane[l];
        const col = this.colors[l];
        const nx = lx(l) + 3, nw = lw - 6;
        const hx = nx + (nw - hw) / 2;
        let i = Math.max(0, this.ptr[l] - 8);
        for (; i < arr.length; i++) {
          const n = arr[i];
          if (n.sp > tTop + hh / pps) break;
          const done = n.hit && n.hit !== "miss";
          if (n.end) {
            if (n.tail) continue;
            const yHead = n.holding ? lineY : lineY - (n.sp - sv) * pps;
            const yTail = lineY - (n.spe - sv) * pps;
            if (yTail > H + hh) continue;
            const missed = n.hit === "miss";
            const bw = hw * 0.62, bx = nx + (nw - bw) / 2;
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
            // 끝 표시 (사진 없이 줄 색 모양만)
            if (shp === "bar") this.tailShape(shp, nx + nw * 0.12, yTail - nh * 0.3, nw * 0.76, nh * 0.55, col, missed ? 0.25 : 0.8);
            else { const tw = hw * 0.55, th = hh * 0.55; this.tailShape(shp, nx + (nw - tw) / 2, yTail - th / 2, tw, th, col, missed ? 0.25 : 0.8); }
            if (!done || n.holding) this.noteShape(hx, yHead - hh / 2, hw, hh, col, missed ? 0.3 : 1, n.holding, this.picOf(n, l), this.borders[l]);
            continue;
          }
          if (done) continue;
          const y = lineY - (n.sp - sv) * pps;
          if (y > H + hh) continue;
          this.noteShape(hx, y - hh / 2, hw, hh, col, n.hit === "miss" ? 0.3 : 1, false, this.picOf(n, l), this.borders[l]);
        }
      }

      // 대결 방해 '커튼': 노트가 내려오는 길 가운데를 가림 (위쪽과 판정선 바로 위는 보임)
      if (bf && bf.curtain > 0.01) this.paintCurtain(g, Math.min(1, bf.curtain), x0, fw, lineY, H, p);
      // 대결 '총' (1.7.0): 맞은 줄이 잠김 (눌러도 안 쳐짐)
      if (bf && bf.block >= 0 && bf.block < this.lanes) this.paintBlock(g, lx(bf.block), lw, lineY, H, p, bf.blockK || 1, bf.block);

      // 판정선 (치는 곳이 선일 때 — 기본은 예전 그대로, 색을 고르면 그 색 · 거울이면 색도 자리 따라)
      if (!rec) {
        paintHitLine(g, x0, lineY, lw, this.lanes, 4, this.hitCm === "auto" ? null : (this.mirOn ? hcs.slice(0, this.lanes).reverse() : hcs), pulse);
        g.fillStyle = `rgba(255,255,255,${(0.05 + 0.08 * pulse) * (1 - this.fieldAlpha * 0.5)})`;
        g.fillRect(x0, lineY + 2, fw, H - lineY + 30);
      }
      // 칠 때 판정선이 번쩍
      if (this.lineFlash > 0.02) {
        const lf = Math.min(1, this.lineFlash);
        const fl = g.createLinearGradient(0, lineY - 26, 0, lineY + 26);
        fl.addColorStop(0, "rgba(255,255,255,0)");
        fl.addColorStop(0.5, `rgba(255,255,255,${0.45 * lf})`);
        fl.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = fl;
        g.fillRect(x0 - 6, lineY - 26, fw + 12, 52);
      }

      // 키 표시 (처음 몇 초, 또는 누를 때)
      g.textAlign = "center";
      g.textBaseline = "middle";
      const showKeys = st < 6 || this.paused;
      const kfs = Math.round(Math.min(22, lw * 0.26));
      // 치는 곳이 원·사각형이면 글자가 칸에 겹치지 않게 칸 아래로
      const ky = rec ? Math.min(H - kfs * 0.8, Math.max(lineY + (H - lineY) / 2, lineY + rbox.h / 2 + kfs * 0.8)) : lineY + (H - lineY) / 2;
      for (let l = 0; l < this.lanes && !this.touch; l++) {
        const kx = x0 + l * lw + lw / 2;
        const a = this.pressed[this.mirOn ? this.lanes - 1 - l : l] ? 0.95 : (showKeys ? 0.75 : 0.22);
        g.fillStyle = `rgba(255,255,255,${a})`;
        g.font = `600 ${kfs}px "Malgun Gothic", sans-serif`;
        g.fillText(keyLabel(this.keys[l]), kx, ky);
      }

      // 맞춘 효과 (치는 곳이 원·사각형이면 그 모양으로 퍼짐)
      this.fx = this.fx.filter(f => p - f.p < 380);
      for (const f of this.fx) {
        const k = (p - f.p) / 380;
        const fx = lx(f.lane) + lw / 2;
        g.strokeStyle = hexA(f.color, (1 - k) * 0.9);
        g.lineWidth = f.big ? 4 * (1 - k) + 1 : 2;
        if (rec) {
          const sc = 1 + 0.45 * k, ew = rbox.w * sc, eh = rbox.h * sc;
          shapePath(g, this.recShape, fx - ew / 2, lineY - eh / 2, ew, eh);
          g.stroke();
          if (f.big) {
            g.fillStyle = hexA("#ffffff", (1 - k) * 0.3);
            shapePath(g, this.recShape, fx - rbox.w / 2, lineY - rbox.h / 2, rbox.w, rbox.h);
            g.fill();
          }
          continue;
        }
        g.beginPath();
        g.ellipse(fx, lineY, lw * (0.3 + 0.55 * k), nh * (0.6 + 1.4 * k), 0, 0, Math.PI * 2);
        g.stroke();
        if (f.big) {
          g.fillStyle = hexA("#ffffff", (1 - k) * 0.35);
          g.fillRect(lx(f.lane) + 2, lineY - nh * 0.6, lw - 4, nh * 1.2 * (1 - k));
        }
      }
      // 불꽃 조각 (빛을 더하듯 밝게)
      if (this.parts.length) {
        g.globalCompositeOperation = "lighter";
        let keep = 0;
        for (const q of this.parts) {
          const age = (p - q.born) / 1000;
          if (age >= q.life) continue;
          this.parts[keep++] = q;
          const k = age / q.life;
          const px = q.x + q.vx * age, py = q.y + q.vy * age + 1100 * age * age;
          g.globalAlpha = (1 - k) * 0.9;
          g.fillStyle = q.col;
          g.fillRect(px - q.size / 2, py - q.size, q.size, q.size * 2.2);
        }
        this.parts.length = keep;
        g.globalAlpha = 1;
        g.globalCompositeOperation = "source-over";
      }
      // 콤보 고비: 판정선에서 퍼지는 빛 물결
      const ms = this.milestone;
      const msAge = ms ? (p - ms.p) / 1000 : 9;
      if (ms && msAge < 0.9 && this.fxPow > 0) {
        const k = msAge / 0.9;
        g.strokeStyle = `rgba(255,226,122,${(1 - k) * 0.8})`;
        g.lineWidth = 6 * (1 - k) + 1;
        g.beginPath();
        g.ellipse(x0 + fw / 2, lineY, fw * (0.3 + 0.9 * k), 40 + 260 * k, 0, 0, Math.PI * 2);
        g.stroke();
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
        const pop = 1 + 0.2 * this.comboPop * Math.min(1.5, this.fxPow);     // 칠 때마다 콤보 숫자가 톡 튐
        g.save();
        g.translate(midX, H * 0.36);
        g.scale(pop, pop);
        g.fillStyle = "rgba(255,255,255,0.92)";
        g.font = `800 ${Math.round(Math.min(64, lw * 0.7))}px "Malgun Gothic", sans-serif`;
        g.fillText(String(this.combo), 0, 0);
        g.restore();
        g.fillStyle = "rgba(200,210,255,0.6)";
        g.font = `600 ${Math.round(Math.min(18, lw * 0.2))}px "Malgun Gothic", sans-serif`;
        g.fillText("콤보", midX, H * 0.36 + Math.min(44, lw * 0.5));
      }
      if (ms && msAge < 1.1 && this.fxPow > 0) {
        const k = msAge / 1.1;
        const sc2 = 1 + 0.35 * Math.max(0, 1 - msAge / 0.12);
        g.save();
        g.translate(midX, H * 0.24);
        g.scale(sc2, sc2);
        g.fillStyle = `rgba(255,226,122,${k < 0.7 ? 1 : (1 - k) / 0.3})`;
        g.shadowColor = "rgba(255,200,90,0.7)";
        g.shadowBlur = 20;
        g.font = `900 ${Math.round(Math.min(52, lw * 0.6))}px "Malgun Gothic", sans-serif`;
        g.fillText(ms.n + " 콤보!", 0, 0);
        g.restore();
      }
      // 놓치면 화면 가장자리가 붉게
      if (this.missFlash > 0.03) {
        const vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
        vg.addColorStop(0, "rgba(255,60,90,0)");
        vg.addColorStop(1, `rgba(255,60,90,${0.32 * this.missFlash})`);
        g.fillStyle = vg;
        g.fillRect(-30, -30, W + 60, H + 60);
      }

      // 위쪽 정보 (대결 아이템으로 더하거나 뺀 점수 scoreAdj 도 같이 · 점수 두 배 동안은 scoreCol 색)
      const sc = Math.max(0, this.score() + (this.scoreAdj || 0));
      this.shownScore += (sc - this.shownScore) * 0.25;
      g.textAlign = "right";
      g.textBaseline = "top";
      g.fillStyle = this.scoreCol || "#fff";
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
        if (this.o.countdown && left > 0.5 && left <= 3.5) {
          // 대결: 3 · 2 · 1 (숫자가 바뀔 때 크게 나왔다가 줄어듦)
          const k = (left - 0.5) % 1;
          g.font = `900 ${Math.round(78 + 34 * k)}px "Malgun Gothic", sans-serif`;
          g.fillText(String(Math.ceil(left - 0.5)), midX, H * 0.45);
        } else {
          g.font = '800 40px "Malgun Gothic", sans-serif';
          g.fillText(left > (this.o.countdown ? 3.5 : 1.2) ? "준비" : "시작!", midX, H * 0.45);
        }
        if (this.touch) {
          g.font = '600 15px "Malgun Gothic", sans-serif';
          g.fillStyle = "rgba(200,210,255,0.8)";
          g.fillText("줄 아래쪽을 눌러서 쳐요 · 맨 위를 누르면 멈춤", midX, H * 0.45 + 40);
        }
      }
      if (this.paused && this.resumeAt) {
        const left = Math.max(0, this.countLeft);
        g.fillStyle = "rgba(255,255,255,0.95)";
        g.font = '800 72px "Malgun Gothic", sans-serif';
        g.fillText(String(Math.max(1, Math.ceil(left / 0.5))), midX, H * 0.45);
      }
      // 대결: 친구들의 작은 노트 창·순위·공격 막대를 그 위에 (흔들림 없이 화면 좌표 그대로)
      if (this.o.onDraw) {
        g.save();
        g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        g.textAlign = "left";
        g.textBaseline = "alphabetic";
        try { this.o.onDraw(g, st, p, this); } catch (e) { console.error(e); }
        g.restore();
      }
      // 모드가 그 위에 그림 (흔들림 없이 화면 좌표 그대로)
      const MODS = window.DudrimMods;
      if (MODS && MODS.has("frame")) {
        g.save();
        g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        g.textAlign = "left";
        g.textBaseline = "alphabetic";
        MODS.emit("frame", g, this, {
          t: st, w: W, h: H, paused: !!this.paused, combo: this.combo, score: this.score(),
          field: { x: this.fx0, w: this.fw, laneW: this.lw, lineY: this.lineY, lanes: this.lanes },
        });
        g.restore();
      }
    }

    // 노트 머리: 줄 색·크기·사진마다 한 번 그려 둔 그림을 찍음 (사진이 있으면 모양대로 자른 사진)
    // pic 을 안 주면 (예전처럼) 모두 같게의 사진 · bc = 테두리 색 (안 주면 줄 색, null = 없음)
    noteShape(x, y, w, h, col, alpha, glow, pic, bc) {
      const g = this.g;
      if (pic === undefined) pic = this.picSame;
      if (bc === undefined) bc = col;
      // 그림 이름: 줄 색:너비:높이[:테두리]:사진 이름 (사진 이름이 맨 끝)
      const key = col + ":" + w.toFixed(2) + ":" + h.toFixed(2) + (pic ? ":" + (bc === null ? "none" : bc) : "") + ":" + (pic ? pic.k : "");
      let sp = this.sprites.get(key);
      if (!sp) {
        sp = noteSprite(this.shape, w, h, col, pic ? pic.img : null, pic ? pic.crop : null, this.dpr || 1, bc);
        this.sprites.set(key, sp);
      }
      g.globalAlpha = alpha;
      if (glow) { g.shadowColor = col; g.shadowBlur = 18; }
      g.drawImage(sp, x, y, w, h);
      g.shadowBlur = 0;
      g.globalAlpha = 1;
    }

    // 대결 방해 '커튼' (k = 0~1 세기): 노트 길 가운데를 두꺼운 천처럼 가림 · 천 주름이 천천히 흔들림
    paintCurtain(g, k, x0, fw, lineY, H, p) {
      const top = lineY - H * 0.58, bot = lineY - H * 0.17;
      g.save();
      g.globalAlpha = k;
      const cg = g.createLinearGradient(0, top - 26, 0, bot + 18);
      cg.addColorStop(0, "rgba(22,14,40,0)");
      cg.addColorStop(0.06, "rgba(22,14,40,0.97)");
      cg.addColorStop(0.94, "rgba(30,14,36,0.98)");
      cg.addColorStop(1, "rgba(30,14,36,0)");
      g.fillStyle = cg;
      g.fillRect(x0 - 4, top - 26, fw + 8, bot - top + 44);
      // 주름
      const folds = Math.max(4, Math.round(fw / 34));
      for (let i = 0; i < folds; i++) {
        const fx = x0 + (i + 0.5) * fw / folds + Math.sin(p * 0.0021 + i * 1.7) * 3;
        const fg = g.createLinearGradient(fx - fw / folds / 2, 0, fx + fw / folds / 2, 0);
        fg.addColorStop(0, "rgba(255,255,255,0)");
        fg.addColorStop(0.5, "rgba(183,120,255,0.13)");
        fg.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = fg;
        g.fillRect(fx - fw / folds / 2, top, fw / folds, bot - top);
      }
      g.fillStyle = "rgba(255,120,170,0.55)";
      g.fillRect(x0 - 4, bot - 2, fw + 8, 2);
      g.restore();
    }

    // 대결 '총' (1.7.0, k = 0~1 세기): 맞은 줄을 어둡게 + 붉은 빗금 + 자물쇠 · 그 줄을 누르면 붉게 번쩍
    paintBlock(g, x, lw, lineY, H, p, k, lane) {
      g.save();
      g.globalAlpha = Math.max(0, Math.min(1, k));
      g.fillStyle = "rgba(24,4,12,0.74)";
      g.fillRect(x, -30, lw, H + 60);
      g.beginPath();
      g.rect(x, -30, lw, H + 60);
      g.clip();
      g.strokeStyle = "rgba(255,80,110,0.32)";
      g.lineWidth = 7;
      const off = (p * 0.05) % 30;
      for (let y = -60 - lw; y < H + 60; y += 30) {
        g.beginPath();
        g.moveTo(x - 6, y + off);
        g.lineTo(x + lw + 6, y + off + lw * 0.6);
        g.stroke();
      }
      const bh = this.blockHit;
      if (bh && bh.lane === lane && p - bh.p < 260) {
        g.fillStyle = `rgba(255,70,100,${0.45 * (1 - (p - bh.p) / 260)})`;
        g.fillRect(x, -30, lw, H + 60);
      }
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `${Math.round(Math.min(34, lw * 0.42))}px "Segoe UI Emoji", "Malgun Gothic", sans-serif`;
      g.fillText("🔒", x + lw / 2, lineY - Math.min(70, lw * 0.8));
      g.fillStyle = "#ffb4c2";
      g.font = `800 ${Math.round(Math.min(15, lw * 0.2))}px "Malgun Gothic", sans-serif`;
      g.fillText("막힘", x + lw / 2, lineY - Math.min(70, lw * 0.8) + Math.min(30, lw * 0.4));
      g.restore();
    }
    // 줄 l 의 왼쪽 끝 (거울이 바뀌는 중이면 그 사이 자리)
    laneX(l) { return this.fx0 + (l + (this.lanes - 1 - 2 * l) * (this.mk || 0)) * this.lw; }

    // 긴 노트 끝 표시 (사진 없이 줄 색 모양)
    tailShape(shape, x, y, w, h, col, alpha) {
      const g = this.g;
      g.globalAlpha = alpha;
      paintNote(g, shape, x, y, w, h, col, null, null);
      g.globalAlpha = 1;
    }
  }

  window.Dudrim = { Game, keyLabel, PALETTE, J, MISS, LEAD, HIT_MODES, hitSlots, defaultHit, FX_SLOTS,
    NOTE_SHAPES, shapeOf, noteBox, shapePath, cropView, drawCrop, paintNote, setCustomShape, withCustomShape, customOf,
    HIT_SHAPES, hitShapeOf, paintReceptor, NIMG_MODES, NIMG_ORDERS, NIMG_SET_MAX, BORDER_MODES, colorOk, borderColor,
    HIT_COLOR_MODES, hitColorMode, hitColorOf, paintHitLine, hexA, FX_KINDS, fxOf, makeScroll };
})();
