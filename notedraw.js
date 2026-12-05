/* 두드림 노트 모양 그리기 (1.6.0): 붓 · 지우개 · 채우기 · 좌우 똑같이 · 본보기 · 되돌리기 → 테두리 다각형으로 바꿔 설정(noteDraw)에 저장
   - 그림판 256×256 (투명도만 씀) → 64×64 로 줄여 등고선(0.5) → 단순하게 → 그림이 든 네모 기준 0~1000 정수 + 가로세로 비
   - 노트 = 이 모양을 줄 색으로 칠함 (사진도 이 모양대로 자름) · 치는 곳 모양이 '노트 따라' 면 치는 곳도 이 모양 (game.js shapePath)
   - 저장하는 것은 모양(점 몇백 개)뿐이라 설정 파일에 그대로 들어감. 다시 열면 저장한 모양을 그림판에 다시 칠해서 고칠 수 있음 */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const APP = () => window.DudrimApp;
  const D = () => window.Dudrim;
  const P = 256, G = 64;                  // 그림판 크기 · 등고선 칸 수 (한 칸 = 4px)
  const UNDO_MAX = 40;
  const DW = { tool: "brush", size: 18, mirror: false, undo: [], redo: [], down: false, last: null, dirty: false, orig: null, data: null, wired: false, open: false, timer: 0 };
  let pad = null, pg = null;

  // ── 그림 → 테두리 다각형 ──
  // 결과: { v: 1, ar, p } · 아무것도 없으면 null · 너무 가늘면 { bad: "thin" } · 너무 작으면 { bad: "small" }
  function vectorize(cv) {
    const src = cv.getContext("2d").getImageData(0, 0, P, P).data, k = P / G, M = G + 2;
    const f = new Float32Array(M * M);              // 가장자리 한 칸씩 비워 둠 (테두리가 늘 닫히게)
    let ink = 0;                                    // 가장 진한 칸 (조금이라도 그렸는지)
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
      let s = 0;
      for (let dy = 0; dy < k; dy++) { const row = (y * k + dy) * P; for (let dx = 0; dx < k; dx++) s += src[(row + x * k + dx) * 4 + 3]; }
      f[(y + 1) * M + x + 1] = s / (k * k * 255);
      if (f[(y + 1) * M + x + 1] > ink) ink = f[(y + 1) * M + x + 1];
    }
    // 네모 칸마다 0.5 등고선 조각 (모서리 넷의 안·밖으로 16가지, 엇갈린 두 가지는 가운데 값으로 정함)
    const ISO = 0.5, segs = [], pts = new Map();
    const hId = (i, j) => (j * M + i) * 2, vId = (i, j) => (j * M + i) * 2 + 1;
    const lerp = (a, b) => (ISO - a) / (b - a);
    for (let j = 0; j + 1 < M; j++) for (let i = 0; i + 1 < M; i++) {
      const tl = f[j * M + i], tr = f[j * M + i + 1], br = f[(j + 1) * M + i + 1], bl = f[(j + 1) * M + i];
      const c = (tl > ISO ? 8 : 0) | (tr > ISO ? 4 : 0) | (br > ISO ? 2 : 0) | (bl > ISO ? 1 : 0);
      if (c === 0 || c === 15) continue;
      const E = {
        T: () => { const id = hId(i, j); if (!pts.has(id)) pts.set(id, [i + lerp(tl, tr), j]); return id; },
        R: () => { const id = vId(i + 1, j); if (!pts.has(id)) pts.set(id, [i + 1, j + lerp(tr, br)]); return id; },
        B: () => { const id = hId(i, j + 1); if (!pts.has(id)) pts.set(id, [i + lerp(bl, br), j + 1]); return id; },
        L: () => { const id = vId(i, j); if (!pts.has(id)) pts.set(id, [i, j + lerp(tl, bl)]); return id; },
      };
      const add = (a, b) => segs.push([E[a](), E[b]()]);
      const mid = (tl + tr + br + bl) / 4 > ISO;
      switch (c) {
        case 1: case 14: add("L", "B"); break;
        case 2: case 13: add("B", "R"); break;
        case 3: case 12: add("L", "R"); break;
        case 4: case 11: add("T", "R"); break;
        case 6: case 9: add("T", "B"); break;
        case 7: case 8: add("T", "L"); break;
        case 5: if (mid) { add("T", "L"); add("B", "R"); } else { add("T", "R"); add("L", "B"); } break;
        case 10: if (mid) { add("T", "R"); add("L", "B"); } else { add("T", "L"); add("B", "R"); } break;
      }
    }
    // 조각 잇기 → 닫힌 테두리들
    const adj = new Map();
    segs.forEach(([a, b], s) => { for (const e of [a, b]) { const l = adj.get(e); if (l) l.push(s); else adj.set(e, [s]); } });
    const used = new Uint8Array(segs.length), loops = [];
    for (let s0 = 0; s0 < segs.length; s0++) {
      if (used[s0]) continue;
      used[s0] = 1;
      const start = segs[s0][0];
      let cur = segs[s0][1], guard = 0;
      const loop = [pts.get(start)];
      while (cur !== start && guard++ < 200000) {
        loop.push(pts.get(cur));
        const nx = (adj.get(cur) || []).find((s) => !used[s]);
        if (nx === undefined) break;
        used[nx] = 1;
        cur = segs[nx][0] === cur ? segs[nx][1] : segs[nx][0];
      }
      if (loop.length >= 3) loops.push(loop.map(([x, y]) => [x - 1, y - 1]));
    }
    // 작은 티끌은 빼고, 큰 것부터 24개까지 · 안쪽(구멍)은 반대 방향으로
    let L = loops.map((p) => ({ raw: p, a: Math.abs(area(p)) })).filter((o) => o.a >= 1.5).sort((a, b) => b.a - a.a).slice(0, 24);
    for (const o of L) o.p = simplify(o.raw, 0.42);
    L = L.filter((o) => o.p.length >= 3);
    if (!L.length) return ink > 0.05 ? { bad: "small" } : null;      // 그렸지만 너무 작아서 테두리가 안 생김
    for (const o of L) o.depth = L.filter((q) => q !== o && q.a > o.a && inside(o.raw[0], q.raw)).length;
    for (const o of L) { const want = o.depth % 2 === 0 ? 1 : -1; if (Math.sign(area(o.p)) !== want) o.p.reverse(); }
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const o of L) if (o.depth % 2 === 0) for (const [x, y] of o.p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const bw = x1 - x0, bh = y1 - y0;
    if (bw < 2 || bh < 2) return { bad: "small" };
    const ar = bw / bh;
    if (ar < 0.16 || ar > 6.5) return { bad: "thin" };
    const p = L.map((o) => {
      const q = [];
      for (const [x, y] of o.p) q.push(Math.round(((x - x0) / bw) * 1000), Math.round(((y - y0) / bh) * 1000));
      return q;
    });
    return { v: 1, ar: Math.round(ar * 1000) / 1000, p };
  }
  function area(p) {
    let a = 0;
    for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; }
    return a / 2;
  }
  function inside(pt, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  // 점 줄이기 (더글러스-포이커): 닫힌 테두리는 가장 먼 두 점으로 나눠 양쪽을 따로
  function rdp(pts, eps) {
    if (pts.length < 3) return pts.slice();
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const st = [[0, pts.length - 1]];
    while (st.length) {
      const [a, b] = st.pop();
      const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
      let md = -1, mi = -1;
      for (let i = a + 1; i < b; i++) {
        const d = len > 1e-9 ? Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / len : Math.hypot(pts[i][0] - ax, pts[i][1] - ay);
        if (d > md) { md = d; mi = i; }
      }
      if (md > eps) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }
  function simplify(loop, eps) {
    let far = 0, fd = -1;
    for (let i = 1; i < loop.length; i++) { const d = (loop[i][0] - loop[0][0]) ** 2 + (loop[i][1] - loop[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }
    if (far < 1) return loop.slice();
    const A = rdp(loop.slice(0, far + 1), eps), B = rdp(loop.slice(far).concat([loop[0]]), eps);
    return A.slice(0, -1).concat(B.slice(0, -1));
  }

  // ── 본보기 (그리기 시작용) ──
  const TPL = [["circle", "원"], ["square", "사각형"], ["heart", "하트"], ["star", "별"], ["diamond", "다이아몬드"], ["drop", "물방울"], ["arrow", "화살표"]];
  function tplPath(g, k, cx, cy, s) {
    g.beginPath();
    const poly = (arr) => { arr.forEach(([x, y], i) => (i ? g.lineTo(cx + x * s, cy + y * s) : g.moveTo(cx + x * s, cy + y * s))); g.closePath(); };
    if (k === "circle") g.arc(cx, cy, s, 0, Math.PI * 2);
    else if (k === "square") {
      const r = s * 0.3, x = cx - s, y = cy - s, w = 2 * s;
      g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + w, r); g.arcTo(x + w, y + w, x, y + w, r); g.arcTo(x, y + w, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    } else if (k === "heart") {
      g.moveTo(cx, cy + s * 0.92);
      g.bezierCurveTo(cx - s * 0.32, cy + s * 0.62, cx - s * 1.02, cy + s * 0.22, cx - s * 1.02, cy - s * 0.3);
      g.bezierCurveTo(cx - s * 1.02, cy - s * 0.78, cx - s * 0.62, cy - s * 0.98, cx - s * 0.42, cy - s * 0.98);
      g.bezierCurveTo(cx - s * 0.18, cy - s * 0.98, cx - s * 0.04, cy - s * 0.82, cx, cy - s * 0.62);
      g.bezierCurveTo(cx + s * 0.04, cy - s * 0.82, cx + s * 0.18, cy - s * 0.98, cx + s * 0.42, cy - s * 0.98);
      g.bezierCurveTo(cx + s * 0.62, cy - s * 0.98, cx + s * 1.02, cy - s * 0.78, cx + s * 1.02, cy - s * 0.3);
      g.bezierCurveTo(cx + s * 1.02, cy + s * 0.22, cx + s * 0.32, cy + s * 0.62, cx, cy + s * 0.92);
      g.closePath();
    } else if (k === "star") {
      const a = [];
      for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.45 : 1, t = -Math.PI / 2 + (i * Math.PI) / 5; a.push([Math.cos(t) * r, Math.sin(t) * r + 0.08]); }
      poly(a);
    } else if (k === "diamond") poly([[0, -1], [0.72, 0], [0, 1], [-0.72, 0]]);
    else if (k === "drop") {
      g.moveTo(cx, cy - s);
      g.bezierCurveTo(cx + s * 0.2, cy - s * 0.55, cx + s * 0.72, cy - s * 0.1, cx + s * 0.72, cy + s * 0.3);
      g.arc(cx, cy + s * 0.3, s * 0.72, 0, Math.PI, false);
      g.bezierCurveTo(cx - s * 0.72, cy - s * 0.1, cx - s * 0.2, cy - s * 0.55, cx, cy - s);
      g.closePath();
    } else if (k === "arrow") poly([[-0.3, -1], [0.3, -1], [0.3, -0.12], [0.86, -0.12], [0, 1], [-0.86, -0.12], [-0.3, -0.12]]);
  }

  // ── 그림판 ──
  function snap() { return pg.getImageData(0, 0, P, P); }
  function pushUndo() {
    DW.undo.push(snap());
    if (DW.undo.length > UNDO_MAX) DW.undo.shift();
    DW.redo = [];
  }
  function changed() {
    DW.dirty = true;
    clearTimeout(DW.timer);
    DW.timer = setTimeout(update, 60);
    renderBtns();
  }
  function posOf(e) {
    const r = pad.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * P, ((e.clientY - r.top) / r.height) * P];
  }
  function ink(fn) {
    pg.save();
    pg.globalCompositeOperation = DW.tool === "erase" ? "destination-out" : "source-over";
    pg.strokeStyle = pg.fillStyle = "#ffffff";
    pg.lineWidth = DW.size;
    pg.lineCap = pg.lineJoin = "round";
    fn(false);
    if (DW.mirror) fn(true);
    pg.restore();
  }
  const mx = (p, m) => (m ? [P - p[0], p[1]] : p);
  function dot(p) { ink((m) => { const q = mx(p, m); pg.beginPath(); pg.arc(q[0], q[1], DW.size / 2, 0, Math.PI * 2); pg.fill(); }); }
  function line(a, b) { ink((m) => { const p = mx(a, m), q = mx(b, m); pg.beginPath(); pg.moveTo(p[0], p[1]); pg.lineTo(q[0], q[1]); pg.stroke(); }); }
  // 채우기: 누른 곳과 이어진 빈 곳(투명도 반 아래)을 흰색으로
  function flood(fx, fy, img) {
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    if (x0 < 0 || y0 < 0 || x0 >= P || y0 >= P) return false;
    const d = img.data, empty = (i) => d[i * 4 + 3] < 128;
    if (!empty(y0 * P + x0)) return false;
    const seen = new Uint8Array(P * P), st = [y0 * P + x0];
    seen[y0 * P + x0] = 1;
    while (st.length) {
      const i = st.pop();
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = d[i * 4 + 3] = 255;
      const x = i % P;
      const nb = [x > 0 ? i - 1 : -1, x < P - 1 ? i + 1 : -1, i >= P ? i - P : -1, i < P * (P - 1) ? i + P : -1];
      for (const j of nb) if (j >= 0 && !seen[j] && empty(j)) { seen[j] = 1; st.push(j); }
    }
    return true;
  }
  function fillAt(p) {
    const img = snap();
    let did = flood(p[0], p[1], img);
    if (DW.mirror && flood(P - 1 - p[0], p[1], img)) did = true;
    if (did) pg.putImageData(img, 0, 0);
    return did;
  }
  function onDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    const p = posOf(e);
    if (DW.tool === "fill") {
      const before = snap();
      if (fillAt(p)) { DW.undo.push(before); if (DW.undo.length > UNDO_MAX) DW.undo.shift(); DW.redo = []; changed(); }
      return;
    }
    pushUndo();
    DW.down = true;
    DW.last = p;
    try { pad.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
    dot(p);
    changed();
  }
  function onMove(e) {
    if (!DW.down) return;
    e.preventDefault();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of evs.length ? evs : [e]) {
      const p = posOf(ev);
      line(DW.last, p);
      DW.last = p;
    }
    changed();
  }
  function onUp() {
    if (!DW.down) return;
    DW.down = false;
    DW.last = null;
    changed();
  }
  function undo() {
    if (!DW.undo.length) return;
    DW.redo.push(snap());
    pg.putImageData(DW.undo.pop(), 0, 0);
    changed();
  }
  function redo() {
    if (!DW.redo.length) return;
    DW.undo.push(snap());
    pg.putImageData(DW.redo.pop(), 0, 0);
    changed();
  }
  function clearPad() {
    pushUndo();
    pg.clearRect(0, 0, P, P);
    changed();
  }
  function useTpl(k) {
    pushUndo();
    pg.clearRect(0, 0, P, P);
    pg.fillStyle = "#ffffff";
    tplPath(pg, k, P / 2, P / 2, 96);
    pg.fill();
    changed();
  }
  // 저장한 모양을 그림판에 다시 칠함 (긴 쪽 200px, 가운데)
  function paintData(data) {
    pg.clearRect(0, 0, P, P);
    if (!data) return;
    const ar = data.ar, w = ar >= 1 ? 200 : 200 * ar, h = ar >= 1 ? 200 / ar : 200;
    D().withCustomShape(data, (ok) => {
      if (!ok) return;
      pg.fillStyle = "#ffffff";
      D().shapePath(pg, "custom", (P - w) / 2, (P - h) / 2, w, h);
      pg.fill();
    });
  }

  // ── 미리 보기 · 안내 ──
  function update() {
    if (!DW.open) return;
    const data = DW.dirty ? vectorize(pad) : DW.orig;
    DW.data = data;
    const ok = !!(data && !data.bad);
    $("#dwSave").disabled = !ok;
    const msg = !data ? "아직 아무것도 안 그렸어요. 붓으로 그리거나 아래 본보기를 눌러 시작해 보세요."
      : data.bad === "thin" ? "너무 가늘거나 길어요. 조금 더 두툼하게 그려 주세요."
        : data.bad === "small" ? "너무 작아요. 조금 더 크게 그려 주세요."
          : "그린 모양이 노트가 돼요. 그림이 든 네모에 맞춰 줄 너비만큼 커지고, 노트 색은 줄 색이에요.";
    $("#dwMsg").textContent = msg;
    $("#dwMsg").className = "dim small" + (data && data.bad ? " dwBad" : "");
    drawPrev(ok ? data : null);
  }
  function drawPrev(data) {
    const cv = $("#dwPrev"), A = APP();
    const W = cv.clientWidth || 240, H = cv.clientHeight || 150, dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    g.fillStyle = "rgba(12,16,34,0.9)";
    g.fillRect(0, 0, W, H);
    const st = A.S.settings, L = D().PALETTE[st.lanes] ? st.lanes : 4, cols = D().PALETTE[L];
    const hs = D().HIT_SHAPES.some(([k]) => k === st.hitShape) ? st.hitShape : "auto";
    $("#dwHitNote").textContent = hs === "auto" ? "치는 곳 모양이 '노트 따라' 라서 치는 곳도 이 모양이에요."
      : `치는 곳 모양은 '${D().HIT_SHAPES.find(([k]) => k === hs)[1]}' 그대로예요. 설정에서 치는 곳 모양을 '노트 따라' 로 하면 치는 곳도 이 모양이 돼요.`;
    const lw = Math.min(58, (W - 16) / L), x0 = (W - lw * L) / 2;
    for (let i = 0; i < L; i++) { g.fillStyle = i % 2 ? "rgba(255,255,255,0.025)" : "rgba(255,255,255,0.05)"; g.fillRect(x0 + i * lw, 0, lw, H); }
    if (!data) {
      g.fillStyle = "rgba(255,255,255,0.4)";
      g.font = '600 13px "Malgun Gothic", sans-serif';
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("여기에 노트 모양이 보여요", W / 2, H / 2);
      return;
    }
    D().withCustomShape(data, () => {
      const box = D().noteBox("custom", lw);
      const rs = D().hitShapeOf(st.hitShape, "custom"), hcs = cols.map((c, i) => D().hitColorOf(st, i, c));
      if (rs === "line") D().paintHitLine(g, x0, H - 11, lw, L, 3, D().hitColorMode(st) === "auto" ? null : hcs, 0);
      else {
        const rb = D().noteBox(rs, lw), ly = H - 6 - rb.h / 2;
        g.fillStyle = "rgba(255,255,255,0.2)";
        g.fillRect(x0, ly - 0.5, lw * L, 1);
        for (let i = 0; i < L; i++) D().paintReceptor(g, rs, x0 + i * lw + lw / 2, ly, rb.w, rb.h, hcs[i], i === 1 ? 0.8 : 0, 0);
      }
      const top = 6 + box.h / 2, bot = H - 22 - box.h * 1.2, at = [0.15, 0.75, 0.4, 0.98, 0.25, 0.85, 0.55];
      for (let i = 0; i < L; i++) {
        const cy = top + at[i] * Math.max(0, bot - top);
        D().paintNote(g, "custom", x0 + i * lw + (lw - box.w) / 2, cy - box.h / 2, box.w, box.h, cols[i], null, null);
      }
    });
  }
  function renderBtns() {
    for (const b of $("#dwTools").querySelectorAll("button")) b.classList.toggle("on", b.dataset.t === DW.tool);
    $("#dwMirror").checked = DW.mirror;
    $("#dwSize").value = DW.size;
    $("#dwSizeV").textContent = DW.size + "px";
    $("#dwUndo").disabled = !DW.undo.length;
    $("#dwRedo").disabled = !DW.redo.length;
    $("#dwPadBox").classList.toggle("mirror", DW.mirror);
    pad.style.cursor = DW.tool === "fill" ? "cell" : "crosshair";
  }

  // ── 창 열기·닫기·저장 ──
  function open() {
    const A = APP();
    if (!A || !pad) return;
    const st = A.S.settings;
    DW.orig = D().customOf(st.noteDraw) ? st.noteDraw : null;
    DW.dirty = false;
    DW.undo = [];
    DW.redo = [];
    DW.down = false;
    paintData(DW.orig);
    DW.open = true;
    DW.back = A.S.screen;
    $("#dlgDraw").hidden = false;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    A.S.screen = "draw";
    renderBtns();
    update();
  }
  function close() {
    if (!DW.open) return;
    const A = APP();
    DW.open = false;
    DW.down = false;
    $("#dlgDraw").hidden = true;
    if (A && A.S.screen === "draw") A.S.screen = DW.back && DW.back !== "draw" ? DW.back : "settings";
  }
  async function save() {
    const A = APP();
    const data = DW.dirty ? vectorize(pad) : DW.orig;
    if (!data || data.bad) { update(); return; }
    // 내 PC 판 도우미가 예전 판이면 그린 모양을 저장하지 못함 → 창은 그대로 두고 알려 줌
    if (A.S.oldHelper) {
      A.toast("그린 모양을 저장하지 못해요: 도우미가 예전 판이에요. 게임 창을 닫고 5분쯤 뒤에 두드림을 다시 켠 다음 그려 주세요 (도우미가 새 판으로 바뀜).", 9000);
      return;
    }
    Object.assign(A.S.settings, { noteDraw: data, noteShape: "custom" });
    D().setCustomShape(data);
    close();
    if (A.renderNoteSet) A.renderNoteSet();
    let r = null;
    try { r = await A.BE.saveSettings(A.S.settings); } catch (e) { A.toast("설정을 저장하지 못했어요", 5000); return; }
    // 내 PC 판: 도우미가 예전 판이면 그린 모양(noteDraw)을 모르고 버림 → 다시 켜면 사라짐
    if (!A.S.web && r && typeof r === "object" && !r.noteDraw) {
      A.toast("그린 모양을 저장하지 못했어요: 도우미가 예전 판이에요. 게임 창을 닫고 5분쯤 뒤에 두드림을 다시 켠 다음 다시 그려 주세요 (도우미가 새 판으로 바뀜).", 9000);
      return;
    }
    const hs = D().HIT_SHAPES.some(([k]) => k === A.S.settings.hitShape) ? A.S.settings.hitShape : "auto";
    A.toast("노트 모양을 바꿨어요" + (hs === "auto" ? " · 치는 곳도 같은 모양" : ""), 4000);
  }
  function onKey(e) {
    if (e.code === "Escape") { e.preventDefault(); close(); return; }
    if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.code === "KeyY") { e.preventDefault(); redo(); return; }
    if (e.code === "Enter" || e.code === "NumpadEnter") {
      const ae = document.activeElement;
      if (ae && ae.tagName === "BUTTON" && ae.id !== "dwSave" && ae.closest("#dlgDraw")) return;    // 창 안에서 초점 있는 단추는 그 단추대로
      e.preventDefault();
      save();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const t = { KeyB: "brush", KeyE: "erase", KeyF: "fill" }[e.code];
    if (t) { e.preventDefault(); DW.tool = t; renderBtns(); }
    else if (e.code === "KeyM") { e.preventDefault(); DW.mirror = !DW.mirror; renderBtns(); }
  }
  function ready() {
    if (DW.wired || !$("#dlgDraw")) return;
    DW.wired = true;
    pad = $("#dwPad");
    pad.width = P;
    pad.height = P;
    pg = pad.getContext("2d", { willReadFrequently: true });
    pad.addEventListener("pointerdown", onDown);
    pad.addEventListener("pointermove", onMove);
    pad.addEventListener("pointerup", onUp);
    pad.addEventListener("pointercancel", onUp);
    pad.addEventListener("lostpointercapture", onUp);
    pad.addEventListener("contextmenu", (e) => e.preventDefault());
    $("#dwTools").innerHTML = [["brush", "✏️ 붓", "B"], ["erase", "🧽 지우개", "E"], ["fill", "🪣 채우기", "F"]]
      .map(([k, name, key]) => `<button class="small" data-t="${k}" title="${name.slice(3)} (${key})">${name}</button>`).join("");
    for (const b of $("#dwTools").querySelectorAll("button")) b.onclick = () => { DW.tool = b.dataset.t; renderBtns(); };
    $("#dwSize").oninput = () => { DW.size = Math.max(2, Math.min(48, +$("#dwSize").value || 18)); renderBtns(); };
    $("#dwMirror").onchange = () => { DW.mirror = $("#dwMirror").checked; renderBtns(); };
    $("#dwUndo").onclick = undo;
    $("#dwRedo").onclick = redo;
    $("#dwClear").onclick = clearPad;
    $("#dwTpl").innerHTML = TPL.map(([k, name]) => `<button class="dwTplBtn" data-k="${k}" title="${name}에서 시작 (지금 그림은 되돌리기로 살릴 수 있어요)"><canvas width="68" height="68"></canvas><span>${name}</span></button>`).join("");
    for (const b of $("#dwTpl").querySelectorAll("button")) {
      const g = b.querySelector("canvas").getContext("2d");
      g.fillStyle = "#eef0ff";
      tplPath(g, b.dataset.k, 34, 34, 26);
      g.fill();
      b.onclick = () => useTpl(b.dataset.k);
    }
    $("#dwClose").onclick = close;
    $("#dwCancel").onclick = close;
    $("#dwSave").onclick = save;
    // 마우스로 누른 단추(붓·지우기·본보기 …)는 초점을 놓음 → 그다음 Enter 는 늘 '이 모양 쓰기' (키보드로 고른 단추는 그대로 Enter 로 누름)
    $("#dlgDraw").addEventListener("click", (e) => {
      const b = e.target.closest && e.target.closest("button");
      if (b && e.detail > 0 && b.id !== "dwSave") b.blur();
    });
  }

  window.DudrimDraw = { open, close, onKey, ready, vectorize, tplPath, TPL, get state() { return DW; } };
})();
