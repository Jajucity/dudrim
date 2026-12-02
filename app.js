/* 두드림 화면: 노래 목록 · 넣기 · 설정 · 박자 맞추기 · 게임 · 결과
   저장·분석은 연결(DudrimBackend)이 맡음: 내 PC 판 = backend-server.js(도우미), 사이트판 = backend-web.js(브라우저 안) */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const D = window.Dudrim;
  const BE = window.DudrimBackend;
  const DIFFS = [["easy", "쉬움"], ["normal", "보통"], ["hard", "어려움"], ["expert", "매우 어려움"]];
  const DEFAULT_KEYS = {
    4: ["KeyD", "KeyF", "KeyJ", "KeyK"], 5: ["KeyD", "KeyF", "Space", "KeyJ", "KeyK"],
    6: ["KeyS", "KeyD", "KeyF", "KeyJ", "KeyK", "KeyL"], 7: ["KeyS", "KeyD", "KeyF", "Space", "KeyJ", "KeyK", "KeyL"],
  };

  const S = {
    settings: null, songs: [], sel: 0, diff: "normal", jobs: [], actx: null,
    buf: null, bufId: null, game: null, screen: "home", play: null, lastResult: null, web: BE.kind === "web",
  };

  function toast(msg, ms) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.hidden = true; }, ms || 3500);
  }

  function fmtTime(s) {
    s = Math.round(s || 0);
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }
  function fmtBpm(b) {
    if (!b) return "-";
    return Math.abs(b - Math.round(b)) < 0.06 ? String(Math.round(b)) : b.toFixed(1);
  }
  function hueOf(str) {
    let h = 0;
    for (const c of str) h = (h * 31 + c.charCodeAt(0)) % 360;
    return h;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function fmtBytes(n) {
    if (n == null) return "";
    if (n > 1e9) return (n / 1e9).toFixed(1) + "GB";
    return Math.round(n / 1e6) + "MB";
  }

  // ── 목록 ──
  async function loadSongs(selectId) {
    const lanes = S.settings.lanes;
    const curId = selectId || (S.songs[S.sel] && S.songs[S.sel].id);
    S.songs = await BE.listSongs(lanes);
    S.sel = 0;
    if (curId) {
      const i = S.songs.findIndex((s) => s.id === curId);
      if (i >= 0) S.sel = i;
    }
    renderList();
  }

  function visibleSongs() {
    const q = ($("#search").value || "").trim().toLowerCase();
    return S.songs.map((s, i) => [s, i]).filter(([s]) => !q || (s.title + " " + (s.artist || "")).toLowerCase().includes(q));
  }

  function renderList() {
    const list = $("#list");
    const vis = visibleSongs();
    $("#empty").hidden = S.songs.length > 0;
    $("#listTitle").textContent = S.songs.length ? `내 노래 ${S.songs.length}곡` : "내 노래";
    list.innerHTML = vis.map(([s, i]) => {
      const chips = DIFFS.map(([k]) => {
        const b = s.best && s.best[k];
        return `<span class="chip ${k} ${b ? "done" : ""}" title="${esc(DIFFS.find(d => d[0] === k)[1])}">${s.levels && s.levels[k] != null ? s.levels[k] : "-"}</span>`;
      }).join("");
      return `<div class="song ${i === S.sel ? "sel" : ""}" data-i="${i}">
        <div class="stripe" style="background:hsl(${hueOf(s.title)},70%,62%)"></div>
        <div style="min-width:0"><div class="t">${esc(s.title)}</div>
          <div class="a">${esc(s.artist || "")}${s.artist ? " · " : ""}${fmtTime(s.dur)} · ${fmtBpm(s.bpm)} BPM</div></div>
        <div class="lv">${chips}</div></div>`;
    }).join("");
    for (const el of list.querySelectorAll(".song")) {
      el.onclick = () => { S.sel = +el.dataset.i; renderList(); };
      el.ondblclick = () => { S.sel = +el.dataset.i; startPlay(false); };
    }
    const selEl = list.querySelector(".song.sel");
    if (selEl) selEl.scrollIntoView({ block: "nearest" });
    renderDetail();
  }

  function renderDetail() {
    const s = S.songs[S.sel];
    $("#dEmpty").hidden = !!s;
    $("#dBody").hidden = !s;
    if (!s) return;
    $("#dTitle").textContent = s.title;
    $("#dArtist").textContent = s.artist || "";
    const src = s.source && s.source.type === "link" ? "링크로 넣음" : "파일로 넣음";
    $("#dMeta").textContent = `${fmtTime(s.dur)} · ${fmtBpm(s.bpm)} BPM · ${S.settings.lanes}키 · ${src} · ${String(s.added || "").slice(0, 10)}`;
    $("#dDiffs").innerHTML = DIFFS.map(([k, name]) => {
      const b = s.best && s.best[k];
      const bt = b ? `최고 ${Number(b.score).toLocaleString()} · ${esc(b.grade)}${b.full ? " · 풀 콤보" : ""}` : "아직 안 함";
      return `<button class="diff ${k} ${k === S.diff ? "sel" : ""}" data-k="${k}"><span class="lvl">${s.levels && s.levels[k] != null ? s.levels[k] : "-"}</span>
        <div class="n">${name}</div><div class="b">${bt}</div></button>`;
    }).join("");
    for (const b of $("#dDiffs").querySelectorAll(".diff")) {
      b.onclick = () => { S.diff = b.dataset.k; saveSettings({ diff: S.diff }); renderDetail(); };
      b.ondblclick = () => { S.diff = b.dataset.k; startPlay(false); };
    }
    const cnt = s.counts && s.counts[S.diff];
    $("#dBest").textContent = cnt ? `노트 ${cnt}개 (긴 노트 끝도 하나로 셈)` : "";
    drawGraph(s);
  }

  const chartCache = new Map();
  async function getChart(id) {
    const key = id + ":" + S.settings.lanes;
    if (!chartCache.has(key)) chartCache.set(key, await BE.getChart(id, S.settings.lanes));
    return chartCache.get(key);
  }

  async function drawGraph(s) {
    const cv = $("#dGraph");
    const g = cv.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth || 420, h = cv.clientHeight || 70;
    cv.width = w * dpr; cv.height = h * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    let ch;
    try { ch = await getChart(s.id); } catch (e) { return; }
    if (S.songs[S.sel] !== s) return;
    const c = ch.chart.charts[S.diff];
    if (!c) return;
    const n = 90, bins = new Array(n).fill(0), dur = ch.chart.dur || 1;
    for (const x of c.notes) bins[Math.min(n - 1, Math.floor(x[0] / dur * n))]++;
    const mx = Math.max(1, ...bins);
    const col = { easy: "#5ee7c8", normal: "#ffd166", hard: "#ff8a6b", expert: "#b79cff" }[S.diff];
    g.fillStyle = col;
    const bw = w / n;
    bins.forEach((v, i) => {
      const bh = (v / mx) * (h - 10);
      g.globalAlpha = 0.35 + 0.65 * (v / mx);
      g.fillRect(i * bw + 1, h - 4 - bh, bw - 2, bh);
    });
    g.globalAlpha = 1;
    g.fillStyle = "rgba(200,210,255,.6)";
    g.font = "11px Malgun Gothic";
    g.fillText("노트가 몰린 곳", 8, 14);
  }

  // ── 소리 ──
  function ensureAudio() {
    if (!S.actx) S.actx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" });
    if (S.actx.state === "suspended") S.actx.resume();
    return S.actx;
  }

  async function loadBuffer(id) {
    if (S.bufId === id && S.buf) return S.buf;
    const ab = await BE.getAudio(id);
    const buf = await ensureAudio().decodeAudioData(ab);
    S.buf = buf;
    S.bufId = id;
    return buf;
  }

  // ── 게임 ──
  async function startPlay(auto, from) {
    const s = S.songs[S.sel];
    if (!s) return;
    ensureAudio();
    $("#loading").hidden = false;
    $("#loadingText").textContent = "노래 불러오는 중…";
    try {
      const [ch, buf] = await Promise.all([getChart(s.id), loadBuffer(s.id)]);
      const c = ch.chart.charts[S.diff];
      S.play = { song: s, chart: ch, c, buf, auto, from: from || 0 };
      runGame();
    } catch (e) {
      toast("시작하지 못했어요: " + e.message, 6000);
    } finally {
      $("#loading").hidden = true;
    }
  }

  function runGame() {
    const { song, chart, c, buf, auto } = S.play;
    const lanes = S.settings.lanes;
    const keys = (S.settings.keys && S.settings.keys[String(lanes)]) || DEFAULT_KEYS[lanes];
    const cv = $("#stage");
    cv.hidden = false;
    $("#result").hidden = true;
    $("#pause").hidden = true;
    S.screen = "game";
    if (!S.game) S.game = new D.Game(cv, ensureAudio());
    const g = S.game;
    g.load({
      notes: c.notes, beats: chart.chart.beats, bars: chart.chart.bars, buffer: buf, gain: (chart.info && chart.info.gain) || 1,
      settings: S.settings, lanes, keys, title: song.title, diffName: c.name, level: c.level, autoplay: auto,
      onEnd: (res) => showResult(res),
      onPause: () => { $("#pause").hidden = false; S.screen = "pause"; },
      onEscPaused: () => resumeGame(),
    });
    g.start(S.play.from || 0);
    S.play.from = 0;
    cv.focus();
  }

  function resumeGame() {
    $("#pause").hidden = true;
    S.screen = "game";
    S.game.resume();
  }

  function quitGame() {
    if (S.game) S.game.quit();
    $("#stage").hidden = true;
    $("#pause").hidden = true;
    $("#result").hidden = true;
    S.screen = "home";
    loadSongs();
  }

  async function showResult(res) {
    S.lastResult = res;
    const { song, c, auto } = S.play;
    $("#stage").hidden = true;
    S.screen = "result";
    $("#result").hidden = false;
    $("#rTitle").textContent = song.title;
    $("#rSub").textContent = `${c.name} ${c.level} · ${S.settings.lanes}키` + (auto ? " · 자동 연주 (기록 안 남김)" : "");
    $("#rGrade").textContent = res.grade;
    $("#rGrade").className = res.gradeCls;
    $("#rScore").textContent = res.score.toLocaleString();
    $("#rAcc").textContent = `정확도 ${(res.acc * 100).toFixed(2)}% · 최대 콤보 ${res.combo}` + (res.allperfect ? " · 모두 완벽!" : res.full ? " · 풀 콤보!" : "");
    $("#rNew").hidden = true;
    const names = [["perfect", "완벽", "#78f0ff"], ["good", "좋음", "#8effa9"], ["ok", "아쉬움", "#ffd479"], ["miss", "놓침", "#ff6f8d"]];
    $("#rCounts").innerHTML = names.map(([k, n, col]) => `<div class="cnt"><b style="color:${col}">${res.counts[k]}</b>${n}</div>`).join("")
      + `<div class="cnt"><b>${res.total}</b>전체</div>`;
    drawHist(res);
    const t = $("#rTimingText"), fix = $("#rFix");
    fix.hidden = true;
    if (res.nHits >= 20) {
      const m = Math.round(res.medMs);
      t.textContent = Math.abs(m) <= 6 ? `키를 누르는 때가 노래와 잘 맞아요 (가운데 값 ${m >= 0 ? "+" : ""}${m}ms)`
        : `대체로 ${Math.abs(m)}ms ${m > 0 ? "늦게" : "빠르게"} 눌렀어요`;
      if (Math.abs(m) > 6 && !auto) {
        const nv = Math.round((S.settings.offset || 0) + m);
        fix.textContent = `판정 보정을 ${nv >= 0 ? "+" : ""}${nv}ms 로 바꾸기`;
        fix.hidden = false;
        fix.onclick = () => { saveSettings({ offset: nv }); fix.hidden = true; t.textContent = `판정 보정을 ${nv}ms 로 바꿨어요. 다음 판부터 적용돼요.`; };
      }
    } else t.textContent = "맞힌 노트가 적어서 빠르기·늦기는 보여 주지 않아요";
    if (!auto) {
      try {
        const r = await BE.saveScore(song.id, {
          lanes: S.settings.lanes, diff: S.diff, score: res.score, acc: Math.round(res.acc * 10000) / 100, combo: res.combo,
          grade: res.grade, full: res.full, allperfect: res.allperfect, counts: res.counts,
        });
        $("#rNew").hidden = !r.newRecord;
      } catch (e) { toast("기록을 저장하지 못했어요: " + e.message); }
    }
  }

  function drawHist(res) {
    const cv = $("#rHist");
    const g = cv.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth || 520, h = cv.clientHeight || 90;
    cv.width = w * dpr; cv.height = h * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const n = res.hist.length, mx = Math.max(1, ...res.hist), bw = w / n;
    for (let i = 0; i < n; i++) {
      const ms = (i - 12) * 10;
      const col = Math.abs(ms) <= 40 ? "#78f0ff" : Math.abs(ms) <= 80 ? "#8effa9" : "#ffd479";
      const bh = (res.hist[i] / mx) * (h - 26);
      g.fillStyle = col;
      g.fillRect(i * bw + 2, h - 18 - bh, bw - 4, bh);
    }
    g.fillStyle = "rgba(255,255,255,.5)";
    g.fillRect(w / 2 - 1, 0, 2, h - 18);
    g.fillStyle = "rgba(200,210,255,.7)";
    g.font = "12px Malgun Gothic";
    g.textAlign = "left"; g.fillText("← 빠르게", 4, h - 4);
    g.textAlign = "center"; g.fillText("딱 맞음", w / 2, h - 4);
    g.textAlign = "right"; g.fillText("늦게 →", w - 4, h - 4);
  }

  // ── 설정 ──
  let saveTimer = null;
  function saveSettings(part) {
    Object.assign(S.settings, part);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => Promise.resolve(BE.saveSettings(S.settings)).catch(() => toast("설정을 저장하지 못했어요")), 300);
  }

  let waitKey = -1;
  function renderSettings() {
    const st = S.settings;
    $("#sLanes").innerHTML = [4, 5, 6, 7].map((n) => `<button class="${st.lanes === n ? "on" : ""}" data-n="${n}">${n}키</button>`).join("");
    for (const b of $("#sLanes").querySelectorAll("button")) {
      b.onclick = () => { saveSettings({ lanes: +b.dataset.n }); chartCache.clear(); renderSettings(); loadSongs(); };
    }
    const keys = (st.keys && st.keys[String(st.lanes)]) || DEFAULT_KEYS[st.lanes];
    $("#sKeys").innerHTML = keys.map((k, i) => `<button class="${waitKey === i ? "wait" : ""}" data-i="${i}">${waitKey === i ? "키를 누르세요" : esc(D.keyLabel(k))}</button>`).join("");
    for (const b of $("#sKeys").querySelectorAll("button")) b.onclick = () => { waitKey = +b.dataset.i; renderSettings(); };
    const pairs = [["sSpeed", "speed", (v) => (+v).toFixed(1)], ["sOffset", "offset", (v) => (v > 0 ? "+" : "") + v + "ms"],
      ["sVisual", "visual", (v) => (v > 0 ? "+" : "") + v + "ms"], ["sMusic", "music", (v) => Math.round(v * 100) + "%"],
      ["sHit", "hit", (v) => (+v === 0 ? "끔" : Math.round(v * 100) + "%")], ["sDim", "dim", (v) => Math.round(v * 100) + "%"],
      ["sLaneW", "laneW", (v) => Math.round(v * 100) + "%"]];
    for (const [id, key, fmt] of pairs) {
      const el = $("#" + id);
      el.value = st[key];
      $("#v" + id.slice(1)).textContent = fmt(st[key]);
      el.oninput = () => { const v = +el.value; $("#v" + id.slice(1)).textContent = fmt(v); saveSettings({ [key]: v }); };
    }
    $("#sFastSlow").checked = st.fastslow !== false;
    $("#sFastSlow").onchange = () => saveSettings({ fastslow: $("#sFastSlow").checked });
    $("#sFolder").hidden = !BE.features.folder;
    if (BE.usage) BE.usage().then((u) => { $("#sPath").textContent = u == null ? "" : `노래·판은 이 브라우저에만 저장돼요 (지금 ${fmtBytes(u)} 씀)`; });
  }

  function setKey(code) {
    const st = S.settings;
    const keys = ((st.keys && st.keys[String(st.lanes)]) || DEFAULT_KEYS[st.lanes]).slice();
    const other = keys.indexOf(code);
    if (other >= 0 && other !== waitKey) keys[other] = keys[waitKey];      // 겹치면 서로 바꿈
    keys[waitKey] = code;
    const all = Object.assign({}, st.keys, { [String(st.lanes)]: keys });
    waitKey = -1;
    saveSettings({ keys: all });
    renderSettings();
  }

  // ── 박자 맞추기 ──
  const CAL = { running: false };
  function openCalib() {
    ensureAudio();
    $("#calib").hidden = false;
    S.screen = "calib";
    $("#cApply").hidden = true;
    $("#cText").textContent = "아래 '시작'을 누르면 소리가 나요";
  }
  function calibStart() {
    const a = ensureAudio();
    const bpm = 100, n = 24, P = 60 / bpm;
    const t0 = a.currentTime + 1.0;
    CAL.running = true;
    CAL.clicks = [];
    CAL.taps = [];
    CAL.off = null;
    const sr = a.sampleRate, len = Math.floor(sr * 0.04);
    const b = a.createBuffer(1, len, sr);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.sin(2 * Math.PI * 1500 * i / sr) * Math.exp(-i / sr / 0.008) * 0.9;
    const gain = a.createGain();
    gain.gain.value = Math.max(0.3, S.settings.music || 0.85);
    gain.connect(a.destination);
    for (let i = 0; i < n; i++) {
      const s = a.createBufferSource();
      s.buffer = b;
      s.connect(gain);
      s.start(t0 + i * P);
      CAL.clicks.push(t0 + i * P);
    }
    CAL.end = t0 + n * P + 0.5;
    $("#cText").textContent = "'똑' 소리에 맞춰 누르세요…";
    $("#cStart").disabled = true;
    const loop = () => {
      if (!CAL.running) return;
      // 소리 장치 시계 (게임과 같은 방식)
      let est = null;
      if (a.getOutputTimestamp) {
        const ts = a.getOutputTimestamp();
        if (ts && ts.performanceTime > 0 && ts.contextTime > 0) est = ts.contextTime - ts.performanceTime / 1000;
      }
      if (est === null) est = a.currentTime - (a.outputLatency || a.baseLatency || 0) - performance.now() / 1000;
      CAL.off = CAL.off === null || Math.abs(est - CAL.off) > 0.04 ? est : CAL.off + (est - CAL.off) * 0.06;
      const now = performance.now() / 1000 + CAL.off;
      const last = CAL.clicks.filter((c) => c <= now).pop();
      $("#cDot").classList.toggle("on", last != null && now - last < 0.1);
      if (now > CAL.end) { calibFinish(); return; }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  function calibTap(e) {
    if (!CAL.running || CAL.off === null) return;
    const t = (e.timeStamp || performance.now()) / 1000 + CAL.off;
    const near = CAL.clicks.reduce((b, c) => (Math.abs(c - t) < Math.abs(b - t) ? c : b), 1e9);
    if (Math.abs(near - t) < 0.25) CAL.taps.push(t - near);
    $("#cText").textContent = `${CAL.taps.length}번 눌렀어요`;
  }
  function calibFinish() {
    CAL.running = false;
    $("#cStart").disabled = false;
    $("#cDot").classList.remove("on");
    const taps = CAL.taps.slice(2).sort((x, y) => x - y);
    if (taps.length < 8) {
      $("#cText").textContent = "누른 횟수가 너무 적어요. 다시 해 볼까요?";
      return;
    }
    const med = taps[Math.floor(taps.length / 2)] * 1000;
    const spread = (taps[Math.floor(taps.length * 0.8)] - taps[Math.floor(taps.length * 0.2)]) * 1000;
    const nv = Math.round(med);
    const how = Math.abs(nv) <= 3 ? "소리와 거의 딱 맞게" : (nv > 0 ? "소리보다 늦게" : "소리보다 빠르게");
    $("#cText").innerHTML = `가운데 값 <b>${nv >= 0 ? "+" : ""}${nv}ms</b> (${how} 눌렀어요, 흔들림 ±${Math.round(spread / 2)}ms)<br>지금 판정 보정: ${S.settings.offset || 0}ms`;
    const ap = $("#cApply");
    ap.hidden = false;
    ap.className = "primary";
    ap.textContent = `판정 보정을 ${nv >= 0 ? "+" : ""}${nv}ms 로`;
    ap.onclick = () => { saveSettings({ offset: nv }); ap.hidden = true; $("#cText").textContent = `판정 보정을 ${nv}ms 로 바꿨어요.`; };
  }
  function closeCalib() {
    CAL.running = false;
    $("#calib").hidden = true;
    $("#cStart").disabled = false;
    S.screen = "home";
  }

  // ── 노래 넣기 ──
  function openAdd() { $("#dlgAdd").hidden = false; S.screen = "add"; renderJobs(); }
  function closeAdd() { $("#dlgAdd").hidden = true; S.screen = "home"; renderJobs(); }

  function addFiles(files) {
    if (!files || !files.length) return;
    if ($("#dlgAdd").hidden) openAdd();
    BE.addFiles(files);
  }

  async function addLink() {
    const inp = $("#linkInput");
    if (!inp) return;
    const url = inp.value.trim();
    if (!url) { toast("링크 주소를 넣어 주세요"); return; }
    try {
      await BE.addLink(url);
      inp.value = "";
    } catch (e) { toast(e.message, 6000); }
  }

  function renderJobs() {
    const html = S.jobs.map((j) => {
      const st = j.state === "done" ? "done" : j.state === "fail" ? "fail" : "";
      const btn = j.state === "wait" || j.state === "run" ? (j.local ? "" : `<button class="small" data-c="${j.id}">그만두기</button>`)
        : `<button class="small" data-f="${j.id}">지우기</button>`;
      return `<div class="job ${st}"><div class="l">${esc(j.label)}</div>${btn}<div class="m">${esc(j.msg || "")}</div><div></div>
        ${j.state === "run" || j.state === "wait" ? `<div class="bar"><i style="width:${Math.round((j.p || 0) * 100)}%"></i></div>` : ""}</div>`;
    }).join("");
    $("#jobList").innerHTML = html;
    for (const b of document.querySelectorAll("#jobList [data-c]")) b.onclick = () => BE.cancel(b.dataset.c);
    for (const b of document.querySelectorAll("#jobList [data-f]")) b.onclick = () => BE.forget(b.dataset.f);
    const act = S.jobs.filter((j) => j.state === "wait" || j.state === "run");
    $("#jobsBar").innerHTML = $("#dlgAdd").hidden ? act.map((j) => `<div class="jobMini">${esc(j.label.length > 40 ? j.label.slice(0, 39) + "…" : j.label)} — ${esc(j.msg)}
      <div class="bar"><i style="width:${Math.round((j.p || 0) * 100)}%"></i></div></div>`).join("") : "";
    const note = $("#linkNote");
    if (note) note.textContent = BE.features.link ? "받은 소리는 이 컴퓨터에만 저장돼요 (내가 듣고 즐기는 용도로만)." : "링크 받기 도구가 없어서 지금은 링크를 넣을 수 없어요.";
  }

  // ── 키 ──
  function onKey(e) {
    if (S.screen === "game") return;      // 게임 엔진이 처리
    if (S.screen === "pause") {
      if (e.code === "Escape" || e.code === "Enter") { e.preventDefault(); resumeGame(); }
      else if (e.code === "KeyR") { e.preventDefault(); S.game.quit(); runGame(); }
      else if (e.code === "KeyQ") { e.preventDefault(); quitGame(); }
      return;
    }
    if (S.screen === "result") {
      if (e.code === "KeyR" || e.code === "Enter") { e.preventDefault(); runGame(); }
      else if (e.code === "Escape") { e.preventDefault(); quitGame(); }
      return;
    }
    if (S.screen === "settings") {
      if (waitKey >= 0) {
        e.preventDefault();
        if (e.code === "Escape") { waitKey = -1; renderSettings(); return; }
        setKey(e.code);
        return;
      }
      if (e.code === "Escape") { $("#dlgSettings").hidden = true; S.screen = "home"; loadSongs(); }
      return;
    }
    if (S.screen === "calib") {
      if (e.code === "Escape") { closeCalib(); return; }
      if (!e.repeat && CAL.running) { e.preventDefault(); calibTap(e); }
      return;
    }
    if (S.screen === "add") {
      if (e.code === "Escape") closeAdd();
      else if (e.code === "Enter" && $("#linkInput") && document.activeElement === $("#linkInput")) addLink();
      return;
    }
    if (document.activeElement === $("#search")) {
      if (e.code === "Escape") { $("#search").value = ""; renderList(); $("#search").blur(); }
      if (e.code !== "ArrowDown" && e.code !== "ArrowUp" && e.code !== "Enter") return;
    }
    const vis = visibleSongs().map(([, i]) => i);
    if (e.code === "ArrowDown" || e.code === "ArrowUp") {
      e.preventDefault();
      if (!vis.length) return;
      let k = vis.indexOf(S.sel);
      k = e.code === "ArrowDown" ? Math.min(vis.length - 1, k + 1) : Math.max(0, k - 1);
      S.sel = vis[k < 0 ? 0 : k];
      renderList();
    } else if (e.code === "ArrowLeft" || e.code === "ArrowRight") {
      e.preventDefault();
      const ks = DIFFS.map((d) => d[0]);
      let k = ks.indexOf(S.diff) + (e.code === "ArrowRight" ? 1 : -1);
      S.diff = ks[Math.max(0, Math.min(ks.length - 1, k))];
      saveSettings({ diff: S.diff });
      renderDetail();
    } else if (e.code === "Enter") {
      e.preventDefault();
      startPlay(false);
    }
  }

  // ── 시작 ──
  async function init() {
    try {
      S.settings = await BE.init();
    } catch (e) {
      document.body.innerHTML = '<div style="padding:40px;font-size:20px;line-height:1.6">' +
        (S.web ? "이 브라우저 저장소를 열지 못했어요. 사생활 보호(시크릿) 창이면 일반 창으로 열어 주세요." : "도우미에 연결하지 못했어요. 바탕화면의 '두드림 리듬 게임'으로 다시 열어 주세요.") + "</div>";
      return;
    }
    S.diff = S.settings.diff || "normal";
    BE.onJobs = (jobs) => { S.jobs = jobs; renderJobs(); };
    BE.onDone = async (j) => {
      toast(j.msg === "이미 넣은 노래예요" ? "이미 넣은 노래예요: " + j.label : "노래를 넣었어요! 이제 할 수 있어요");
      chartCache.clear();
      await loadSongs(j.song);
    };
    BE.onNotice = (msg, ms) => toast(msg, ms);
    if (S.web) document.body.classList.add("web");
    await loadSongs();
    window.addEventListener("keydown", onKey);
    $("#search").oninput = renderList;
    $("#btnAdd").onclick = openAdd;
    $("#addClose").onclick = closeAdd;
    $("#btnPick").onclick = () => $("#filePick").click();
    $("#filePick").onchange = () => { addFiles(Array.from($("#filePick").files)); $("#filePick").value = ""; };
    if ($("#btnLink")) $("#btnLink").onclick = addLink;
    $("#btnSettings").onclick = () => { $("#dlgSettings").hidden = false; S.screen = "settings"; renderSettings(); };
    $("#setClose").onclick = () => { $("#dlgSettings").hidden = true; S.screen = "home"; loadSongs(); };
    $("#sKeysReset").onclick = () => {
      const all = Object.assign({}, S.settings.keys, { [String(S.settings.lanes)]: DEFAULT_KEYS[S.settings.lanes] });
      saveSettings({ keys: all }); renderSettings();
    };
    $("#sFolder").onclick = () => BE.openFolder && BE.openFolder();
    $("#sCalib").onclick = () => { $("#dlgSettings").hidden = true; openCalib(); };
    $("#btnCalib").onclick = openCalib;
    $("#cStart").onclick = calibStart;
    $("#cClose").onclick = closeCalib;
    $("#btnPlay").onclick = () => startPlay(false);
    $("#btnAuto").onclick = () => startPlay(true);
    $("#btnRename").onclick = async () => {
      const s = S.songs[S.sel];
      if (!s) return;
      const t = prompt("노래 이름", s.title);
      if (t === null) return;
      const a = prompt("부른 사람 (없으면 비워 두세요)", s.artist || "");
      await BE.rename(s.id, t, a === null ? s.artist : a);
      loadSongs();
    };
    $("#btnDelete").onclick = async () => {
      const s = S.songs[S.sel];
      if (!s) return;
      const how = BE.features.recycle ? "(휴지통으로 가요. 점수 기록도 함께 가요.)" : "(이 브라우저에서 지워요. 되돌릴 수 없어요. 노래 파일 원본은 그대로예요.)";
      if (!confirm(`'${s.title}' 을(를) 지울까요?\n${how}`)) return;
      try { await BE.remove(s.id); toast(BE.features.recycle ? "휴지통으로 보냈어요" : "지웠어요"); } catch (e) { toast(e.message); }
      chartCache.clear();
      if (S.bufId === s.id) { S.buf = null; S.bufId = null; }
      loadSongs();
    };
    $("#pResume").onclick = resumeGame;
    $("#pRetry").onclick = () => { S.game.quit(); runGame(); };
    $("#pQuit").onclick = quitGame;
    $("#rRetry").onclick = runGame;
    $("#rBack").onclick = quitGame;
    window.addEventListener("blur", () => { if (S.screen === "game" && S.game && !S.play.auto) S.game.pause(); });
    document.addEventListener("visibilitychange", () => { if (document.hidden && S.screen === "game" && S.game && !S.play.auto) S.game.pause(); });
    // 끌어다 놓기
    let dragN = 0;
    window.addEventListener("dragenter", (e) => { if (S.screen !== "game" && e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) { dragN++; $("#drop").hidden = false; } });
    window.addEventListener("dragleave", () => { dragN = Math.max(0, dragN - 1); if (!dragN) $("#drop").hidden = true; });
    window.addEventListener("dragover", (e) => e.preventDefault());
    window.addEventListener("drop", (e) => {
      e.preventDefault();
      dragN = 0;
      $("#drop").hidden = true;
      if (S.screen === "game") return;
      addFiles(Array.from(e.dataTransfer.files || []));
    });
    window.__dudrim = S;     // 시험용
    S.startPlay = startPlay;
    S.cal = CAL;
    S.renderList = renderList;
    S.loadSongs = loadSongs;
    S.BE = BE;
  }

  init();
})();
