/* 두드림 화면: 노래 목록 · 넣기 · 설정 · 박자 맞추기 · 게임 · 결과
   저장·분석은 연결(DudrimBackend)이 맡음: 내 PC 판 = backend-server.js(도우미), 사이트판 = backend-web.js(브라우저 안) */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const D = window.Dudrim;
  const BE = window.DudrimBackend;
  const MODS = window.DudrimMods || null;   // 모드 (1.4): 없으면 그냥 지나감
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
    if (MODS) MODS.emit("songs", S.songs);
    if (window.DudrimBattle && window.DudrimBattle.onSongs) window.DudrimBattle.onSongs(S.songs);   // 대결 방의 노래 고르기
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
          <div class="a">${esc(s.artist || "")}${s.artist ? " · " : ""}${fmtTime(s.dur)} · ${fmtBpm(songBpm(s))} BPM${listTag(s.chartOpts)}</div></div>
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
    const src = s.source && s.source.type === "link" ? "링크로 넣음"
      : s.source && s.source.type === "battle" ? "대결에서 받음" + (s.source.from ? ` (${s.source.from})` : "") : "파일로 넣음";
    $("#dMeta").textContent = `${fmtTime(s.dur)} · ${fmtBpm(songBpm(s))} BPM · ${S.settings.lanes}키 · ${src} · ${String(s.added || "").slice(0, 10)}`;
    // 다시 만든 판이면 무엇을 바꿨는지 (되돌리기는 '노트 다시 만들기' 창에서)
    const desc = chartDesc(s.chartOpts);
    $("#dChart").hidden = !s.chartOpts;
    $("#dChart").innerHTML = s.chartOpts ? `노트: <b>${s.chartOpts.seed ? "다시 만든 판" : "처음 판"}</b>` + (desc ? " · " + esc(desc) : "") : "";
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
    $("#dVideo").innerHTML = videoLine(s);
    drawGraph(s);
  }
  function videoLine(s) {
    const v = s.video || {}, vj = videoJobOf(s.id);
    return "배경 영상: " + (vj ? esc(vj.msg || "영상 준비 중") : v.has
      ? `<b>${v.kind === "custom" ? "바꾼 영상" : "원래 영상"}</b>${v.off ? " · 이 노래에서 끔" : ""}${S.settings.video === false ? " · 설정에서 모두 꺼 둠" : ""}`
      : (v.fail ? "없음 · " + esc(v.fail) : "없음 <span class='dim'>('영상'에서 영상 파일" + (BE.features.link ? "이나 링크" : "") + "로 넣을 수 있어요)</span>"));
  }
  function renderDetailLight() {
    const s = S.songs[S.sel];
    if (!s || $("#dBody").hidden) return;
    const h = videoLine(s);
    if ($("#dVideo").innerHTML !== h) $("#dVideo").innerHTML = h;
  }

  // 이 노래의 영상 일(받기·바꾸기) 중 하고 있는 것
  function videoJobOf(id) {
    return S.jobs.find((j) => j.song === id && String(j.kind || "").startsWith("video") && (j.state === "run" || j.state === "wait"));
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

  // 녹음하거나 파일로 넣은 치는 소리 (칸 이름 → 소리). 없으면 게임이 기본 소리를 씀
  S.hitCustom = {};
  let hitLoaded = false;
  async function loadHitSounds(force) {
    if (hitLoaded && !force) return;
    const a = ensureAudio();
    const out = {};
    let ids = [];
    try { ids = BE.listSounds ? await BE.listSounds() : []; } catch (e) { ids = []; }
    for (const id of ids) {
      try {
        const ab = await BE.getSound(id);
        if (ab) out[id] = await a.decodeAudioData(ab);
      } catch (e) { /* 깨진 소리는 건너뜀 (기본 소리로) */ }
    }
    S.hitCustom = out;
    hitLoaded = true;
  }

  // ── 게임 ──
  // 시작은 한 번에 하나만: 불러오는 중이거나 이미 게임 중이면 또 누른 것은 무시 (노래가 겹쳐 나오던 버그)
  let starting = false;
  async function startPlay(auto, from) {
    if (starting || S.screen === "game" || S.screen === "pause") return;
    const s = S.songs[S.sel];
    if (!s) return;
    starting = true;
    ensureAudio();
    $("#loading").hidden = false;
    $("#loadingText").textContent = "노래 불러오는 중…";
    try {
      const wantVid = S.settings.video !== false && s.video && s.video.has && !s.video.off;
      const [ch, buf, , vid] = await Promise.all([getChart(s.id), loadBuffer(s.id), loadHitSounds(),
        wantVid ? loadVideo(s).catch(() => { toast("영상을 열지 못해서 영상 없이 해요"); return null; }) : null, loadNoteImg()]);
      let chart = ch, c = ch.chart.charts[S.diff];
      if (MODS && MODS.has("chart")) {
        // 모드가 판을 고침 (저장된 판은 그대로 두고 사본으로)
        const copy = MODS.filter("chart", JSON.parse(JSON.stringify(ch.chart)), { song: s, diff: S.diff, lanes: S.settings.lanes, auto: !!auto });
        if (copy && copy.charts && copy.charts[S.diff] && Array.isArray(copy.charts[S.diff].notes)) { chart = { ...ch, chart: copy }; c = copy.charts[S.diff]; }
      }
      S.play = { song: s, chart, c, buf, auto, from: from || 0, video: vid };
      runGame();
    } catch (e) {
      toast("시작하지 못했어요: " + e.message, 6000);
    } finally {
      $("#loading").hidden = true;
      starting = false;
    }
  }

  function runGame() {
    const { song, chart, c, buf, auto } = S.play;
    const bt = S.play.battle || null;          // 대결 (1.5): battle.js 가 준 판·소리·알림 (키 수는 방장 판을 따름)
    const lanes = bt ? bt.lanes : S.settings.lanes;
    const keys = (S.settings.keys && S.settings.keys[String(lanes)]) || DEFAULT_KEYS[lanes];
    const cv = $("#stage");
    // 눌렀던 단추에 키보드 초점이 남아 있으면 게임 중 Enter·스페이스가 그 단추를 다시 누름 → 초점을 게임 화면으로
    if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur) document.activeElement.blur();
    cv.hidden = false;
    $("#result").hidden = true;
    $("#pause").hidden = true;
    S.screen = "game";
    BE.hold = true;           // 게임하는 동안은 뒤에서 하는 다시 분석을 쉼 (화면이 끊기지 않게)
    if (!S.game) S.game = new D.Game(cv, ensureAudio());
    const g = S.game;
    g.quit();                 // 혹시 돌고 있던 판은 먼저 완전히 멈춤
    g.inputOff = false;
    // 배경 영상 (있고 켜져 있으면): 게임 화면 뒤에서 노래 시계에 맞춰 나옴
    const vel = $("#bgVideo"), vd = S.play.video;
    cv.classList.toggle("vid", !!vd);
    vel.hidden = !vd;
    g.load({
      notes: c.notes, beats: chart.chart.beats, bars: chart.chart.bars, buffer: buf, gain: (chart.info && chart.info.gain) || 1,
      settings: S.settings, lanes, keys, title: song.title, diffName: c.name, level: c.level, autoplay: auto,
      fx: bt ? bt.fx : (song.chartOpts && song.chartOpts.fx),        // 노트 효과 (1.6.0, 노래마다 '노트 다시 만들기' 에서 고름)
      hitCustom: S.hitCustom, video: vd ? { el: vel, offset: vd.offset || 0 } : null, noteImg: S.noteImgEl, noteImgs: S.noteImgMap,
      onEnd: (res) => (bt ? bt.onEnd(res) : showResult(res)),
      onPause: () => { $("#pause").hidden = false; S.screen = "pause"; if (MODS) MODS.emit("pause", g); },
      onEscPaused: () => resumeGame(),
      // 대결: 멈추지 않음 · 3·2·1 · 판정 알림 · 친구 노트 창 그리기 · Esc = 그만하기 묻기
      noPause: !!bt, countdown: !!bt, onEsc: bt ? bt.onEsc : null, onJudge: bt ? bt.onJudge : null, onDraw: bt ? bt.onDraw : null,
      // 대결 아이템 (1.7.0): 줄 키가 아닌 키(아이템 쓰기) · 화면 누르기(아이템 칸)
      onOtherKey: bt ? bt.onOtherKey || null : null, onTap: bt ? bt.onTap || null : null,
    });
    g.bfx = null;
    let from = S.play.from || 0, lead = 0;
    if (bt) {
      // 방장이 정한 시각에 노래가 나오게 (불러오느라 늦었으면 그만큼 노래 안쪽부터 → 모두와 같은 자리)
      lead = bt.lead();
      if (lead < 0.6) { from = 0.6 - lead; lead = 0.6; }
    }
    g.start(from, lead);
    S.play.from = 0;
    cv.focus({ preventScroll: true });
    if (MODS) MODS.emit("start", g, { song, diff: bt ? bt.diff : S.diff, lanes, auto: !!auto, title: song.title, level: c.level, battle: !!bt });
  }

  // ── 대결 (1.5): battle.js 가 받은(또는 고른) 판·소리로 게임을 시작 / 끝냄 ──
  // o = { title, chart(beats·bars·charts), diff, c(내 악기 판 · 1.7.0, 없으면 charts[diff]), buf(AudioBuffer), gain, lanes, lead(): 남은 초,
  //       onEnd, onEsc, onJudge, onDraw, onOtherKey, onTap }
  async function startBattleGame(o) {
    if (S.screen === "game" || S.screen === "pause") return false;
    ensureAudio();
    await Promise.all([loadHitSounds(), loadNoteImg()]);
    const c = o.c || o.chart.charts[o.diff];
    if (!c) throw new Error("이 난이도의 판이 없어요");
    S.play = { song: { id: null, title: o.title }, chart: { chart: o.chart, info: { gain: o.gain || 1 } }, c, buf: o.buf, auto: false, from: 0, video: null, battle: o };
    runGame();
    return true;
  }
  function endBattleGame() {
    BE.hold = false;
    if (S.game) { S.game.quit(); S.game.bfx = null; }
    hideVideo();
    $("#stage").hidden = true;
    $("#pause").hidden = true;
    $("#result").hidden = true;
    if (S.play && S.play.battle) { S.play.battle = null; S.play = null; }
    if (MODS) MODS.emit("quit");
  }

  // 배경 영상 불러오기 (같은 영상이면 다시 불러오지 않음) → { offset } 또는 null
  async function loadVideo(s) {
    const el = $("#bgVideo");
    const key = s.id + ":" + (s.video.ver || "");
    if (S.vidKey !== key || !el.getAttribute("src")) {
      const r = await BE.getVideo(s.id, s.video);
      if (!r) return null;
      if (S.vidRevoke) { URL.revokeObjectURL(S.vidRevoke); S.vidRevoke = null; }
      if (r.revoke) S.vidRevoke = r.url;
      S.vidKey = key;
      el.src = r.url;
      el.load();
    }
    if (el.readyState < 2) await waitEvent(el, "loadeddata", 10000);
    const ar = el.videoWidth && el.videoHeight ? el.videoWidth / el.videoHeight : 16 / 9;
    el.style.objectFit = ar < 1.2 ? "contain" : "cover";      // 세로 영상은 잘리지 않게
    return { offset: s.video.offset || 0 };
  }

  function hideVideo() {
    const v = $("#bgVideo");
    try { v.pause(); } catch (e) { /* 없음 */ }
    v.hidden = true;
    $("#stage").classList.remove("vid");
  }

  function waitEvent(el, ev, ms) {
    return new Promise((res, rej) => {
      const done = (ok) => {
        clearTimeout(t);
        el.removeEventListener(ev, onOk);
        el.removeEventListener("error", onErr);
        if (ok) res(); else rej(new Error("영상을 열지 못했어요"));
      };
      const onOk = () => done(true), onErr = () => done(false);
      const t = setTimeout(() => done(ev === "loadeddata" ? el.readyState >= 1 : true), ms);
      el.addEventListener(ev, onOk);
      el.addEventListener("error", onErr);
    });
  }

  function resumeGame() {
    if (!S.game || !S.game.running) return;
    $("#pause").hidden = true;
    S.screen = "game";
    $("#stage").focus({ preventScroll: true });
    S.game.resume();
    if (MODS) MODS.emit("resume", S.game);
  }

  function retryGame() {
    if (!S.play) return;
    if (S.game) S.game.quit();
    runGame();
  }

  function quitGame() {
    BE.hold = false;
    if (S.game) S.game.quit();
    hideVideo();
    $("#stage").hidden = true;
    $("#pause").hidden = true;
    $("#result").hidden = true;
    S.screen = "home";
    if (MODS) MODS.emit("quit");
    loadSongs();
  }

  async function showResult(res) {
    BE.hold = false;
    S.lastResult = res;
    const { song, c, auto } = S.play;
    if (MODS) MODS.emit("end", res, { song, diff: S.diff, lanes: S.settings.lanes, auto: !!auto });
    $("#stage").hidden = true;
    hideVideo();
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
    const inGame = S.setFrom === "pause";      // 게임을 멈추고 연 설정: 키 개수·박자 맞추기는 못 바꿈
    $("#sInGame").hidden = !inGame;
    $("#sCalib").hidden = inGame;
    $("#sLanes").innerHTML = [4, 5, 6, 7].map((n) => `<button class="${st.lanes === n ? "on" : ""}" data-n="${n}" ${inGame ? "disabled" : ""}>${n}키</button>`).join("");
    for (const b of $("#sLanes").querySelectorAll("button")) {
      b.onclick = () => { if (S.setFrom === "pause") return; saveSettings({ lanes: +b.dataset.n }); chartCache.clear(); renderSettings(); loadSongs(); };
    }
    const keys = (st.keys && st.keys[String(st.lanes)]) || DEFAULT_KEYS[st.lanes];
    $("#sKeys").innerHTML = keys.map((k, i) => `<button class="${waitKey === i ? "wait" : ""}" data-i="${i}">${waitKey === i ? "키를 누르세요" : esc(D.keyLabel(k))}</button>`).join("");
    for (const b of $("#sKeys").querySelectorAll("button")) b.onclick = () => { waitKey = +b.dataset.i; renderSettings(); };
    const pairs = [["sSpeed", "speed", (v) => (+v).toFixed(1)], ["sOffset", "offset", (v) => (v > 0 ? "+" : "") + v + "ms"],
      ["sVisual", "visual", (v) => (v > 0 ? "+" : "") + v + "ms"], ["sMusic", "music", (v) => Math.round(v * 100) + "%"],
      ["sHit", "hit", (v) => (+v === 0 ? "끔" : Math.round(v * 100) + "%")], ["sDim", "dim", (v) => Math.round(v * 100) + "%"],
      ["sLaneW", "laneW", (v) => Math.round(v * 100) + "%"], ["sField", "fieldAlpha", (v) => Math.round(v * 100) + "%"],
      ["sFx", "fx", (v) => (+v === 0 ? "끔" : Math.round(v * 100) + "%")], ["sFxVol", "fxVol", (v) => (+v === 0 ? "끔" : Math.round(v * 100) + "%")]];
    const defv = { fieldAlpha: 0.3, fx: 1, fxVol: 0.5 };
    for (const [id, key, fmt] of pairs) {
      const el = $("#" + id);
      const cur = st[key] == null ? defv[key] : st[key];
      el.value = cur;
      $("#v" + id.slice(1)).textContent = fmt(cur);
      el.oninput = () => { const v = +el.value; $("#v" + id.slice(1)).textContent = fmt(v); saveSettings({ [key]: v }); };
    }
    $("#sFastSlow").checked = st.fastslow !== false;
    $("#sFastSlow").onchange = () => saveSettings({ fastslow: $("#sFastSlow").checked });
    $("#sVideo").checked = st.video !== false;
    $("#sVideo").onchange = () => saveSettings({ video: $("#sVideo").checked });
    $("#sShake").checked = st.shake !== false;
    $("#sShake").onchange = () => saveSettings({ shake: $("#sShake").checked });
    renderHits();
    renderNoteSet();
    $("#sFolder").hidden = !BE.features.folder;
    if (BE.usage) BE.usage().then((u) => { $("#sPath").textContent = u == null ? "" : `노래·판은 이 브라우저에만 저장돼요 (지금 ${fmtBytes(u)} 씀)`; });
  }

  function openSettings(fromPause) {
    S.setFrom = fromPause ? "pause" : "home";
    if (fromPause && S.game) S.game.inputOff = true;     // 설정 창이 열린 동안 키는 설정 창이 받음 (키 바꾸기·Esc)
    $("#dlgSettings").hidden = false;
    S.screen = "settings";
    renderSettings();
    loadHitSounds().then(renderHits);          // 녹음해 둔 소리 불러오기
  }

  function closeSettings() {
    closeCrop();
    closeNimg();
    closeColor();
    if (window.DudrimDraw) window.DudrimDraw.close();      // 노트 모양 그리기 창도 (그린 것은 저장하지 않음)
    if (rec) stopRec(true);
    waitKey = -1;
    $("#dlgSettings").hidden = true;
    if (S.setFrom === "pause") {
      // 멈춤 화면으로 돌아가서 바꾼 설정을 지금 판에 바로 적용
      S.setFrom = "home";
      if (S.game && S.game.running) {
        S.screen = "pause";
        applyToGame();
        S.game.inputOff = false;
        return;
      }
    }
    S.setFrom = "home";
    S.screen = "home";
    loadSongs();
  }

  function applyToGame() {
    const g = S.game;
    if (!g || !g.running) return;
    const keys = (S.settings.keys && S.settings.keys[String(g.lanes)]) || DEFAULT_KEYS[g.lanes];
    S.noteImgMap = mapNow();
    g.applySettings(S.settings, keys, S.hitCustom, S.noteImgMap);
    // 아직 못 불러온 사진이 있으면 불러온 뒤 한 번 더
    if ([...usedNow()].some((id) => !nimgCache.has(id))) {
      loadNoteImg().then((m) => { if (S.game === g && g.running) g.applySettings(S.settings, keys, S.hitCustom, m); });
    }
    // 배경 영상 켜기·끄기
    const vel = $("#bgVideo");
    const can = !!(S.play && S.play.video);
    if (S.settings.video === false && g.video) {
      g.video = null;
      g.vidT = "";
      try { vel.pause(); } catch (e) { /* 없음 */ }
      vel.style.transform = "";
      vel.hidden = true;
      $("#stage").classList.remove("vid");
    } else if (S.settings.video !== false && !g.video && can) {
      g.video = { el: vel, offset: S.play.video.offset || 0 };
      g.vidT = "";
      vel.hidden = false;
      $("#stage").classList.add("vid");
    }
  }

  // ── 노트 모양·사진 (디스코드처럼: 사진 고르기 → 사진 맞추기 → 적용하기) ──
  // 사진은 줄인 원본(긴 쪽 1024px)을 저장하고, 자르기 값 { cx, cy, z, r } 은 설정에 둠 → 모양을 바꿔도 다시 맞춰짐
  const SHAPE_ICON = {
    bar: '<svg viewBox="0 0 26 18" aria-hidden="true"><rect x="1" y="5" width="24" height="8" rx="4"/></svg>',
    circle: '<svg viewBox="0 0 26 18" aria-hidden="true"><circle cx="13" cy="9" r="8"/></svg>',
    square: '<svg viewBox="0 0 26 18" aria-hidden="true"><rect x="5" y="1" width="16" height="16" rx="3.5"/></svg>',
    custom: '<svg viewBox="0 0 26 18" aria-hidden="true"><path d="M6.2 16.6l.8-3.7 9.6-9.6 2.9 2.9-9.6 9.6z"/><path d="M17.9 2l1.4-1.4 2.9 2.9-1.4 1.4z"/></svg>',
  };
  const HIT_ICON = {
    auto: '<svg viewBox="0 0 26 18" aria-hidden="true"><circle cx="13" cy="9" r="7" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3.2 2.3"/><circle cx="13" cy="9" r="3"/></svg>',
    line: '<svg viewBox="0 0 26 18" aria-hidden="true"><rect x="1" y="7.7" width="24" height="2.6" rx="1.3"/></svg>',
    circle: '<svg viewBox="0 0 26 18" aria-hidden="true"><circle cx="13" cy="9" r="7" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>',
    square: '<svg viewBox="0 0 26 18" aria-hidden="true"><rect x="6" y="2" width="14" height="14" rx="3.2" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>',
  };
  const NIMG_MAX = 6;                       // 최근 사진: 안 쓰는 사진은 (6 - 쓰는 사진 수, 적어도 3개)까지 · 넘치면 오래된 것부터 지움(내 PC 판은 휴지통으로)
  const IMG_EXT = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;
  S.noteImgEl = null;                       // 모두 같게의 노트 사진 (풀어 둔 그림)
  S.noteImgFor = null;                      // ↑ 이 어느 사진 id 인지
  S.noteImgMap = new Map();                 // 지금 방식에서 쓰는 사진들 (사진 id → 풀어 둔 그림) → 게임에 넘김
  const nimgCache = new Map();              // 사진 id → 풀어 둔 그림 (없는 사진은 null)

  function nimgNow() { const n = S.settings.noteImg; return n && n.id ? n : null; }
  function nimgList() {
    return (Array.isArray(S.settings.noteImgs) ? S.settings.noteImgs : [])
      .map((x) => (typeof x === "string" ? { id: x } : x)).filter((x) => x && x.id);
  }
  function nimgMode() { const m = S.settings.noteImgMode; return m === "lane" || m === "each" ? m : "same"; }
  function laneList() { return Array.isArray(S.settings.noteImgLanes) ? S.settings.noteImgLanes : []; }
  function setList() { return (Array.isArray(S.settings.noteImgSet) ? S.settings.noteImgSet : []).filter((x) => x && x.id).slice(0, D.NIMG_SET_MAX); }
  // 사진을 넣을 칸: { kind: "same" } · { kind: "lane", i: 줄 } · { kind: "set", i: 몇 번째 (목록 길이 = 새로 더 넣기) }
  let NT = { kind: "same" };
  function slotEntry(t) {
    const e = t.kind === "lane" ? laneList()[t.i] : t.kind === "set" ? setList()[t.i] : nimgNow();
    return e && e.id ? e : null;
  }
  // 칸에 사진 넣기·빼기(entry = null) → 저장할 설정 조각
  function slotPart(t, entry) {
    if (t.kind === "lane") {
      const ln = laneList().slice(0, 7);
      while (ln.length <= t.i) ln.push(null);
      ln[t.i] = entry;
      return { noteImgLanes: ln };
    }
    if (t.kind === "set") {
      const set = setList();
      if (!entry) set.splice(t.i, 1);
      else if (t.i >= set.length) { if (set.length < D.NIMG_SET_MAX) set.push(entry); }
      else set[t.i] = entry;
      return { noteImgSet: set };
    }
    return { noteImg: entry };
  }
  // 어느 방식에서든 쓰고 있는 사진 (지우면 안 되는 것)
  function inUseIds() {
    const out = new Set(), n = nimgNow();
    if (n) out.add(n.id);
    for (const e of laneList()) if (e && e.id) out.add(e.id);
    for (const e of setList()) out.add(e.id);
    return out;
  }
  // 지금 방식에서 게임에 쓰는 사진
  function usedNow() {
    const m = nimgMode(), out = new Set();
    if (m === "lane") { for (const e of laneList().slice(0, S.settings.lanes || 4)) if (e && e.id) out.add(e.id); }
    else if (m === "each") { for (const e of setList()) out.add(e.id); }
    else { const n = nimgNow(); if (n) out.add(n.id); }
    return out;
  }
  // 불러 둔 그림으로 바로 만든 사진 목록 (아직 못 불러온 것은 빠짐)
  function mapNow() {
    const map = new Map();
    for (const id of usedNow()) { const img = nimgCache.get(id); if (img) map.set(id, img); }
    return map;
  }
  // 최근 사진 정리: 쓰는 사진은 늘 남기고, 안 쓰는 사진은 최근 것부터 남김 → { keep, out(지울 것) }
  function trimRecent(list) {
    const use = inUseIds();
    let room = Math.max(3, NIMG_MAX - list.filter((x) => use.has(x.id)).length);
    const keep = [], out = [];
    for (const x of list) {
      if (use.has(x.id)) keep.push(x);
      else if (room > 0) { keep.push(x); room--; }
      else out.push(x);
    }
    return { keep, out };
  }
  // 사진 파일 → 그릴 수 있는 그림 (휴대폰 사진의 돌림 정보도 따름)
  async function decodeImg(blob) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(blob, { imageOrientation: "from-image" }); } catch (e) { /* 옛 브라우저 */ }
      try { return await createImageBitmap(blob); } catch (e) { /* 아래 방법으로 */ }
    }
    const url = URL.createObjectURL(blob);
    try {
      const im = new Image();
      im.src = url;
      await im.decode();
      return im;
    } finally { URL.revokeObjectURL(url); }
  }
  async function nimgBitmap(id) {
    if (nimgCache.has(id)) return nimgCache.get(id);
    let img = null;
    try {
      const b = await BE.getNoteImg(id);
      img = b ? await decodeImg(b) : null;
    } catch (e) { return null; }           // 잠깐 못 불러옴 → 다음에 다시
    nimgCache.set(id, img);
    return img;
  }
  // 지금 방식에서 쓰는 노트 사진 모두 불러오기 (게임 시작·설정 열 때) → S.noteImgMap
  let nimgLoadN = 0;
  async function loadNoteImg() {
    const my = ++nimgLoadN;
    const ids = [...usedNow()];
    await Promise.all(ids.map((id) => nimgBitmap(id)));
    if (my !== nimgLoadN) return S.noteImgMap;        // 그 사이에 더 새로 불러오기 시작함
    S.noteImgMap = mapNow();
    const n = nimgNow(), el = n && nimgMode() === "same" ? S.noteImgMap.get(n.id) || null : null;
    S.noteImgEl = el;
    S.noteImgFor = el ? n.id : null;
    return S.noteImgMap;
  }

  // 설정 창: 모양 단추 · 사진 넣는 방식 · 사진 칸 · 치는 곳 모양 · 작은 미리 보기
  function renderNoteSet() {
    const st = S.settings, shape = D.shapeOf(st.noteShape), mode = nimgMode(), n = nimgNow();
    $("#sShape").innerHTML = D.NOTE_SHAPES.map(([k, name]) => `<button class="${k === shape ? "on" : ""}" data-s="${k}">${SHAPE_ICON[k]}${name}</button>`).join("");
    // 직접 그리기: 그린 모양이 없으면 그리기 창부터 (그리고 '이 모양 쓰기' 를 누르면 그 모양으로)
    const hasDraw = D.setCustomShape(st.noteDraw);
    for (const b of $("#sShape").querySelectorAll("button")) b.onclick = () => {
      if (b.dataset.s === "custom" && !hasDraw) { if (window.DudrimDraw) window.DudrimDraw.open(); return; }
      saveSettings({ noteShape: b.dataset.s }); renderNoteSet();
    };
    $("#sDraw").textContent = hasDraw ? "✏️ 그린 모양 고치기" : "✏️ 노트 모양 그리기";
    $("#sDraw").onclick = () => { if (window.DudrimDraw) window.DudrimDraw.open(); };
    // 사진 넣는 방식: 모두 같게 · 줄마다 · 노트마다
    $("#sNimgMode").innerHTML = D.NIMG_MODES.map(([k, name]) => `<button class="small${k === mode ? " on" : ""}" data-m="${k}">${name}</button>`).join("");
    for (const b of $("#sNimgMode").querySelectorAll("button")) b.onclick = () => { saveSettings({ noteImgMode: b.dataset.m }); renderNoteSet(); };
    $("#nSame").hidden = mode !== "same";
    $("#nMulti").hidden = mode === "same";
    $("#sNimg").textContent = n ? "사진 바꾸기" : "사진 넣기";
    $("#sNimgEdit").hidden = !n;
    $("#sNimgDel").hidden = !n;
    if (mode !== "same") renderSlots();
    let pics = "";
    if (mode === "same") pics = n ? " + 사진" : "";
    else if (mode === "lane") { const c = laneList().slice(0, st.lanes || 4).filter((e) => e && e.id).length; pics = c ? " + 줄마다 사진" : ""; }
    else { const c = setList().length; pics = c ? ` + 사진 ${c}장` : ""; }
    $("#vShape").textContent = D.NOTE_SHAPES.find(([k]) => k === shape)[1] + pics;
    // 사진 노트 테두리 (사진이 있을 때만 보임)
    $("#nBorderRow").hidden = !pics;
    renderBorder();
    // 치는 곳 모양: 노트 따라 · 선 · 원 · 사각형
    const hs = D.HIT_SHAPES.some(([k]) => k === st.hitShape) ? st.hitShape : "auto";
    $("#sHitShape").innerHTML = D.HIT_SHAPES.map(([k, name]) => `<button class="${k === hs ? "on" : ""}" data-s="${k}">${HIT_ICON[k]}${name}</button>`).join("");
    for (const b of $("#sHitShape").querySelectorAll("button")) b.onclick = () => { saveSettings({ hitShape: b.dataset.s }); renderNoteSet(); };
    // 노트 따라 → 그린 모양이면 치는 곳 이름도 '직접 그리기' (치는 곳 모양 목록에는 없는 모양)
    const rs = D.hitShapeOf(hs, shape), rsName = (D.HIT_SHAPES.find(([k]) => k === rs) || D.NOTE_SHAPES.find(([k]) => k === rs) || ["", rs])[1];
    const hcm = D.hitColorMode(st), hcName = { one: " · 한 가지 색", perlane: " · 줄마다 색" }[hcm] || "";
    $("#vHitShape").textContent = (hs === "auto" ? `노트 따라 (${rsName})` : rsName) + hcName;
    renderHitColor();
    S.noteImgMap = mapNow();
    drawNotePrev();
    const my = nimgLoadN + 1;
    loadNoteImg().then(() => {
      if (my !== nimgLoadN) return;
      drawNotePrev();
      if (nimgMode() !== "same") drawSlots();
    });
  }
  // 줄마다·노트마다: 사진 칸 (누르면 그 칸의 사진 고르기 · ✕ = 그 칸에서 빼기)
  function renderSlots() {
    const st = S.settings, mode = nimgMode();
    let html = "";
    if (mode === "lane") {
      const keys = (st.keys && st.keys[String(st.lanes)]) || DEFAULT_KEYS[st.lanes] || DEFAULT_KEYS[4], ln = laneList();
      for (let i = 0; i < (st.lanes || 4); i++) {
        const has = !!(ln[i] && ln[i].id), name = esc(D.keyLabel(keys[i]));
        html += `<div class="nSlot${has ? " has" : ""}" data-i="${i}" tabindex="0" role="button" title="${name} 줄 노트 사진 ${has ? "바꾸기 · 다시 맞추기" : "넣기"}">`
          + `<canvas></canvas><span>${name}</span>${has ? '<button class="niDel" title="이 줄 사진 빼기">✕</button>' : ""}</div>`;
      }
    } else {
      const set = setList();
      set.forEach((e, i) => {
        html += `<div class="nSlot has" data-i="${i}" tabindex="0" role="button" title="${i + 1}번째 사진 바꾸기 · 다시 맞추기">`
          + `<canvas></canvas><span>${i + 1}</span><button class="niDel" title="이 사진 빼기">✕</button></div>`;
      });
      if (set.length < D.NIMG_SET_MAX) {
        html += `<div class="nSlot add" data-i="${set.length}" tabindex="0" role="button" title="사진 더 넣기 (${D.NIMG_SET_MAX}장까지)"><b>＋</b><span>${set.length ? "더 넣기" : "사진 넣기"}</span></div>`;
      }
    }
    $("#sNimgSlots").innerHTML = html;
    const kind = mode === "lane" ? "lane" : "set";
    for (const el of $("#sNimgSlots").querySelectorAll(".nSlot")) {
      const t = { kind, i: +el.dataset.i };
      el.onclick = () => openNimg(t);
      el.onkeydown = (e) => { if (e.code === "Enter" || e.code === "Space") { e.preventDefault(); e.stopPropagation(); openNimg(t); } };
      const del = el.querySelector(".niDel");
      if (del) {
        del.onclick = (e) => { e.stopPropagation(); removeSlot(t); };
        del.onkeydown = (e) => e.stopPropagation();
      }
    }
    // 노트마다: 차례 (섞어서 · 차례대로)
    $("#nOrderRow").hidden = mode !== "each";
    if (mode === "each") {
      const ord = st.noteImgOrder === "seq" ? "seq" : "shuffle";
      $("#sNimgOrder").innerHTML = D.NIMG_ORDERS.map(([k, name]) => `<button class="small${k === ord ? " on" : ""}" data-o="${k}">${name}</button>`).join("");
      for (const b of $("#sNimgOrder").querySelectorAll("button")) b.onclick = () => { saveSettings({ noteImgOrder: b.dataset.o }); renderNoteSet(); };
    }
    drawSlots();
  }
  function drawSlots() {
    const st = S.settings, mode = nimgMode(), shape = D.shapeOf(st.noteShape), cols = D.PALETTE[st.lanes] || D.PALETTE[4];
    for (const el of $("#sNimgSlots").querySelectorAll(".nSlot:not(.add)")) {
      const i = +el.dataset.i, e = mode === "lane" ? laneList()[i] : setList()[i];
      const has = !!(e && e.id), img = has ? nimgCache.get(e.id) || null : null;
      const cv = el.querySelector("canvas");
      if (!cv) continue;
      const dpr = window.devicePixelRatio || 1, W = 52, H = 44;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      const g = cv.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const nb = D.noteBox(shape, 100), k = Math.min((shape === "bar" ? 48 : 40) / nb.w, 38 / nb.h), w = nb.w * k, h = nb.h * k;
      const col = mode === "lane" ? cols[i] : "#b79cff";
      const bm = borderMode(), bc = mode === "lane" ? borderFor(i) : bm === "none" ? null : bm === "one" ? borderFor(0) : col;
      if (!has) {                                  // 빈 줄: 흐린 노트 + ＋
        g.globalAlpha = 0.3;
        D.paintNote(g, shape, (W - w) / 2, (H - h) / 2, w, h, col, null, null);
        g.globalAlpha = 1;
        g.fillStyle = "#ffffff";
        g.font = '700 18px "Malgun Gothic", sans-serif';
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText("+", W / 2, H / 2 + 1);
        continue;
      }
      D.paintNote(g, shape, (W - w) / 2, (H - h) / 2, w, h, col, img, e, bc);
    }
  }
  function drawNotePrev() {
    const cv = $("#sNotePrev");
    const W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const st = S.settings, shape = D.shapeOf(st.noteShape), mode = nimgMode(), L = D.PALETTE[st.lanes] ? st.lanes : 4;
    const cols = D.PALETTE[L];
    const lw = Math.min(64, (W - 24) / L), x0 = (W - lw * L) / 2, box = D.noteBox(shape, lw);
    for (let i = 0; i < L; i++) {
      g.fillStyle = i % 2 ? "rgba(255,255,255,0.025)" : "rgba(255,255,255,0.05)";
      g.fillRect(x0 + i * lw, 0, lw, H);
    }
    // 치는 곳: 선 또는 노트 크기의 원·사각형 칸 (치는 곳 색: 기본 = 줄 색 · 선은 예전 판정선)
    const rs = D.hitShapeOf(st.hitShape, shape), hcs = cols.map((c, i) => D.hitColorOf(st, i, c));
    if (rs === "line") {
      D.paintHitLine(g, x0, H - 11, lw, L, 3, D.hitColorMode(st) === "auto" ? null : hcs, 0);
    } else {
      const rb = D.noteBox(rs, lw), ly = H - 6 - rb.h / 2;
      g.fillStyle = "rgba(255,255,255,0.2)";
      g.fillRect(x0, ly - 0.5, lw * L, 1);
      for (let i = 0; i < L; i++) D.paintReceptor(g, rs, x0 + i * lw + lw / 2, ly, rb.w, rb.h, hcs[i], 0, 0);
    }
    const top = 6 + box.h / 2, bot = H - 16 - box.h / 2, at = [0.12, 0.7, 0.4, 0.98, 0.25, 0.85, 0.55];
    const set = setList(), ln = laneList(), n = nimgNow();
    for (let i = 0; i < L; i++) {
      const e = mode === "lane" ? ln[i] : mode === "each" ? (set.length ? set[i % set.length] : null) : n;
      const img = e && e.id ? S.noteImgMap.get(e.id) || null : null;
      const cy = top + at[i] * (bot - top);
      D.paintNote(g, shape, x0 + i * lw + (lw - box.w) / 2, cy - box.h / 2, box.w, box.h, cols[i], img, img ? e : null, D.borderColor(st, i, cols[i]));
    }
  }

  // 사진 고르기 창: 사진 올리기 + 최근 사진. t = 사진을 넣을 칸 (없으면 모두 같게)
  function openNimg(t) {
    NT = t && t.kind ? t : { kind: "same" };
    let title = "노트 사진 고르기";
    if (NT.kind === "lane") {
      const st = S.settings, keys = (st.keys && st.keys[String(st.lanes)]) || DEFAULT_KEYS[st.lanes] || DEFAULT_KEYS[4];
      title = `${D.keyLabel(keys[NT.i])} 줄 노트 사진 고르기`;
    } else if (NT.kind === "set") {
      title = NT.i >= setList().length ? `노트 사진 더 넣기 (${NT.i + 1}번째)` : `${NT.i + 1}번째 노트 사진 고르기`;
    }
    $("#niTitle").textContent = title;
    $("#dlgNimg").hidden = false;
    S.screen = "nimg";
    renderNimg();
    $("#niUp").focus({ preventScroll: true });
  }
  function closeNimg() {
    $("#dlgNimg").hidden = true;
    $("#niUp").classList.remove("over");
    if (S.screen === "nimg") S.screen = "settings";
  }
  let nimgRenderN = 0;
  function renderNimg() {
    const list = nimgList(), cur = slotEntry(NT), use = inUseIds(), shape = D.shapeOf(S.settings.noteShape);
    $("#niRecentBox").hidden = !list.length;
    $("#niRecent").innerHTML = list.map((x) => {
      const isCur = !!(cur && cur.id === x.id), used = !isCur && use.has(x.id);
      return `<div class="niItem${isCur ? " cur" : used ? " used" : ""}" data-id="${esc(x.id)}" tabindex="0" role="button" title="${isCur ? "지금 쓰는 사진 · 눌러서 다시 맞추기" : used ? "다른 노트에도 쓰는 사진 · 이 사진 쓰기" : "이 사진 쓰기"}"><canvas></canvas>`
        + (isCur || used ? "" : `<button class="niDel" title="최근 사진에서 지우기">✕</button>`) + "</div>";
    }).join("");
    const my = ++nimgRenderN;
    for (const el of $("#niRecent").querySelectorAll(".niItem")) {
      const id = el.dataset.id;
      const x = (cur && cur.id === id) ? cur : list.find((y) => y.id === id);
      el.onclick = () => pickRecent(id);
      el.onkeydown = (e) => { if (e.code === "Enter" || e.code === "Space") { e.preventDefault(); e.stopPropagation(); pickRecent(id); } };
      const del = el.querySelector(".niDel");
      if (del) {
        del.onclick = (e) => { e.stopPropagation(); delRecent(id); };
        del.onkeydown = (e) => e.stopPropagation();
      }
      nimgBitmap(id).then((img) => { if (my === nimgRenderN) drawThumb(el.querySelector("canvas"), shape, img, x); });
    }
  }
  function drawThumb(cv, shape, img, crop) {
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1, W = 104, H = 72;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!img) {
      g.fillStyle = "#9aa3cc";
      g.font = '12px "Malgun Gothic", sans-serif';
      g.textAlign = "center";
      g.fillText("열 수 없는 사진", W / 2, H / 2 + 4);
      return;
    }
    const nb = D.noteBox(shape, 100), k = Math.min((shape === "bar" ? 96 : 62) / nb.w, (H - 8) / nb.h), w = nb.w * k, h = nb.h * k;
    D.paintNote(g, shape, (W - w) / 2, (H - h) / 2, w, h, "#b79cff", img, crop);
  }
  async function pickRecent(id) {
    const img = await nimgBitmap(id);
    if (!img) { toast("이 사진을 열 수 없어요. ✕ 로 지워 주세요"); return; }
    const cur = slotEntry(NT);
    openCrop({ img, id, crop: cur && cur.id === id ? cur : nimgList().find((y) => y.id === id) });
  }
  async function delRecent(id) {
    if (inUseIds().has(id)) { toast("노트에 쓰고 있는 사진은 지울 수 없어요. 먼저 그 칸에서 빼 주세요"); return; }
    if (!confirm("이 사진을 최근 사진에서 지울까요?" + (BE.features.recycle ? "\n(사진 파일은 휴지통으로 가요)" : ""))) return;
    try { await BE.delNoteImg(id); } catch (e) { /* 이미 없음 */ }
    nimgCache.delete(id);
    saveSettings({ noteImgs: nimgList().filter((x) => x.id !== id) });
    renderNimg();
  }
  // 고른·끌어다 놓은·붙여 넣은 사진 → 사진 맞추기 창
  async function nimgFromFile(f) {
    if (!f) return;
    if (!/^image\//.test(f.type || "") && !IMG_EXT.test(f.name || "")) { toast("사진 파일을 넣어 주세요 (jpg · png · webp · gif)"); return; }
    if (f.size > 50 * 1024 * 1024) { toast("사진이 너무 커요 (50MB 까지)"); return; }
    let img;
    try { img = await decodeImg(f); } catch (e) { toast("이 사진은 열 수 없어요. jpg · png · webp · gif 로 넣어 주세요", 5000); return; }
    if (!(img.naturalWidth || img.width)) { toast("이 사진은 열 수 없어요"); return; }
    openCrop({ img, id: null, crop: null });
  }

  // 사진 맞추기 창: 끌어서 옮기기 · 휠/막대로 크게 작게 · 90도 돌리기 · 처음대로
  const CR = { img: null, id: null, crop: null, drag: null, busy: false, raf: 0 };
  function openCrop(o) {
    const c = o.crop || {};
    CR.img = o.img;
    CR.id = o.id || null;
    CR.crop = { cx: c.cx == null ? 0.5 : +c.cx, cy: c.cy == null ? 0.5 : +c.cy, z: Math.max(1, Math.min(4, +c.z || 1)), r: (((+c.r || 0) % 4) + 4) % 4 };
    CR.drag = null;
    $("#dlgNimg").hidden = true;
    $("#niUp").classList.remove("over");
    $("#dlgCrop").hidden = false;
    S.screen = "crop";
    $("#crApply").disabled = false;
    $("#crZoom").value = CR.crop.z;
    $("#crApply").focus({ preventScroll: true });
    paintCrop();
  }
  function closeCrop() {
    $("#dlgCrop").hidden = true;
    CR.img = null;
    CR.drag = null;
    $("#crCv").classList.remove("drag");
    if (S.screen === "crop") S.screen = "settings";
  }
  function cropFrame() {
    const cv = $("#crCv"), W = cv.clientWidth, H = cv.clientHeight;
    const shape = D.shapeOf(S.settings.noteShape), nb = D.noteBox(shape, 100), A = nb.w / nb.h, m = 34;
    const fw = Math.max(10, Math.min(W - 2 * m, (H - 2 * m) * A)), fh = fw / A;
    return { W, H, shape, nb, fw, fh, fx: (W - fw) / 2, fy: (H - fh) / 2 };
  }
  // 자르기 값을 사진 안으로 (칸이 사진 밖으로 나가지 않게)
  function clampCrop(fr) {
    const v = D.cropView(CR.img, CR.crop, fr.fw, fr.fh);
    CR.crop.cx = v.px / v.rw;
    CR.crop.cy = v.py / v.rh;
    return v;
  }
  function schedulePaint() {
    if (CR.raf) return;
    CR.raf = requestAnimationFrame(() => { CR.raf = 0; paintCrop(); });
  }
  function paintCrop() {
    if (!CR.img) return;
    const cv = $("#crCv"), fr = cropFrame();
    if (!fr.W || !fr.H) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(fr.W * dpr);
    cv.height = Math.round(fr.H * dpr);
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#070912";
    g.fillRect(0, 0, fr.W, fr.H);
    const v = clampCrop(fr);
    const put = () => {
      g.save();
      g.translate(fr.W / 2, fr.H / 2);
      g.scale(v.s, v.s);
      g.translate(-v.px, -v.py);
      g.translate(v.rw / 2, v.rh / 2);
      g.rotate(v.q * Math.PI / 2);
      g.drawImage(CR.img, -v.iw / 2, -v.ih / 2);
      g.restore();
    };
    const k = fr.fw / fr.nb.w;               // 노트 모양을 칸 크기로 (둥근 정도도 같은 비율)
    const path = () => { g.save(); g.translate(fr.fx, fr.fy); g.scale(k, k); D.shapePath(g, fr.shape, 0, 0, fr.nb.w, fr.nb.h); g.restore(); };
    put();                                    // 칸 밖은 어둡게
    g.fillStyle = "rgba(7,9,18,0.62)";
    g.fillRect(0, 0, fr.W, fr.H);
    g.save(); path(); g.clip(); put(); g.restore();
    path();
    g.lineWidth = 2;
    g.strokeStyle = "rgba(255,255,255,0.92)";
    g.stroke();
    // 오른쪽 아래: 게임에서 보이는 크기 (자리가 있을 때만)
    const pw = fr.nb.w, ph = fr.nb.h;
    if (fr.W - (fr.fx + fr.fw) >= pw + 24 || fr.H - (fr.fy + fr.fh) >= ph + 34) {
      const px = fr.W - pw - 14, py = fr.H - ph - 14;
      g.fillStyle = "rgba(200,210,255,0.7)";
      g.font = '12px "Malgun Gothic", sans-serif';
      g.textAlign = "center";
      g.fillText("게임 속 크기", px + pw / 2, py - 7);
      const li = NT.kind === "lane" ? NT.i : 0;
      D.paintNote(g, fr.shape, px, py, pw, ph, laneCols()[li % laneCols().length], CR.img, CR.crop, borderFor(li));
    }
  }
  function setZoom(z) {
    if (!CR.img) return;
    CR.crop.z = Math.max(1, Math.min(4, z));
    $("#crZoom").value = CR.crop.z;
    schedulePaint();
  }
  function cropNudge(dx, dy) {               // 사진을 화면에서 (dx, dy) 만큼 옮김
    if (!CR.img) return;
    const v = clampCrop(cropFrame());
    CR.crop.cx = (v.px - dx / v.s) / v.rw;
    CR.crop.cy = (v.py - dy / v.s) / v.rh;
    schedulePaint();
  }
  function cropRotate() {
    if (!CR.img) return;
    const c = CR.crop;
    [c.cx, c.cy] = [1 - c.cy, c.cx];          // 오른쪽으로 90도 돌리면 가운데 자리도 같이 돎
    c.r = (c.r + 1) % 4;
    schedulePaint();
  }
  function cropReset() {
    if (!CR.img) return;
    CR.crop = { cx: 0.5, cy: 0.5, z: 1, r: 0 };
    $("#crZoom").value = 1;
    schedulePaint();
  }
  function cropDown(e) {
    if (!CR.img || e.button !== 0) return;
    const v = clampCrop(cropFrame());
    CR.drag = { x: e.clientX, y: e.clientY, px: v.px, py: v.py, s: v.s, rw: v.rw, rh: v.rh, id: e.pointerId };
    try { $("#crCv").setPointerCapture(e.pointerId); } catch (err) { /* 없음 */ }
    $("#crCv").classList.add("drag");
  }
  function cropMove(e) {
    const d = CR.drag;
    if (!d || e.pointerId !== d.id) return;
    CR.crop.cx = (d.px - (e.clientX - d.x) / d.s) / d.rw;
    CR.crop.cy = (d.py - (e.clientY - d.y) / d.s) / d.rh;
    schedulePaint();
  }
  function cropUp() {
    CR.drag = null;
    $("#crCv").classList.remove("drag");
  }
  function cropWheel(e) {
    if (!CR.img) return;
    e.preventDefault();
    setZoom(CR.crop.z * Math.exp(-e.deltaY * 0.0015));
  }
  // 줄인 사진 파일 만들기 (긴 쪽 1024px webp, 도우미가 받는 크기 안으로)
  async function shrinkImg(img) {
    const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
    for (const [mx, q] of [[1024, 0.9], [1024, 0.8], [768, 0.8], [512, 0.75]]) {
      const k = Math.min(1, mx / Math.max(w0, h0));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w0 * k));
      c.height = Math.max(1, Math.round(h0 * k));
      const g = c.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.drawImage(img, 0, 0, c.width, c.height);
      const b = await new Promise((res) => c.toBlob(res, "image/webp", q));
      if (b && b.size <= 900000) return b;
    }
    throw new Error("사진이 너무 커요");
  }
  async function cropApply() {
    if (!CR.img || CR.busy) return;
    CR.busy = true;
    $("#crApply").disabled = true;
    try {
      const fr = cropFrame();
      if (fr.W && fr.H) clampCrop(fr);
      const t = NT, isNew = t.kind === "set" && t.i >= setList().length;
      if (isNew && setList().length >= D.NIMG_SET_MAX) throw new Error(`사진은 ${D.NIMG_SET_MAX}장까지 넣을 수 있어요`);
      let id = CR.id, img = CR.img;
      if (!id) {                               // 새 사진: 줄여서 저장
        const blob = await shrinkImg(CR.img);
        id = await BE.putNoteImg(blob);
        try { img = await decodeImg(blob); } catch (e) { img = CR.img; }
        nimgCache.set(id, img);
      }
      const c = CR.crop;
      const entry = { id, cx: +c.cx.toFixed(4), cy: +c.cy.toFixed(4), z: +c.z.toFixed(3), r: c.r };
      saveSettings(slotPart(t, entry));            // 먼저 칸에 넣고 (그래야 바뀐 사진이 '안 쓰는 사진'으로 셈)
      const list = nimgList().filter((x) => x.id !== id);
      list.unshift(entry);
      const { keep, out } = trimRecent(list);
      for (const x of out) { nimgCache.delete(x.id); Promise.resolve(BE.delNoteImg(x.id)).catch(() => { }); }
      saveSettings({ noteImgs: keep });
      S.noteImgMap = mapNow();
      if (t.kind === "same") { S.noteImgEl = img; S.noteImgFor = id; }
      closeCrop();
      renderNoteSet();
      if (t.kind === "lane") {
        const st = S.settings, keys = (st.keys && st.keys[String(st.lanes)]) || DEFAULT_KEYS[st.lanes] || DEFAULT_KEYS[4];
        toast(`${D.keyLabel(keys[t.i])} 줄 노트 사진을 바꿨어요`);
      } else if (isNew) toast(`노트 사진을 넣었어요 (${setList().length}장)`);
      else toast("노트 사진을 바꿨어요");
    } catch (e) {
      toast("사진을 저장하지 못했어요: " + e.message, 6000);
    } finally {
      CR.busy = false;
      $("#crApply").disabled = false;
    }
  }
  function removeNoteImg() {
    S.noteImgEl = null;
    S.noteImgFor = null;
    saveSettings({ noteImg: null });
    S.noteImgMap = mapNow();
    renderNoteSet();
    toast("노트 사진을 뺐어요 (최근 사진에는 남아 있어요)");
  }
  // 줄마다·노트마다 칸에서 사진 빼기
  function removeSlot(t) {
    if (!t || t.kind === "same") { removeNoteImg(); return; }
    saveSettings(slotPart(t, null));
    S.noteImgMap = mapNow();
    renderNoteSet();
    toast((t.kind === "lane" ? "이 줄 사진을 뺐어요" : "사진을 뺐어요") + " (최근 사진에는 남아 있어요)");
  }

  // ── 사진 노트 테두리: 줄 색 · 한 가지 색 · 줄마다 · 없음 (색은 색 고르기 창에서) ──
  const COLOR_SWATCH = [["#ffffff", "흰색"], ["#111111", "검정"], ["#ff4d6d", "빨강"], ["#ff8a6b", "주황"], ["#ffd166", "노랑"], ["#8ce99a", "연두"],
    ["#5ee7c8", "민트"], ["#5cc8ff", "하늘"], ["#4d7cff", "파랑"], ["#b79cff", "보라"], ["#ff8fd6", "분홍"], ["#9aa3cc", "회색"]];
  function borderMode() { const m = S.settings.noteBorder; return D.BORDER_MODES.some(([k]) => k === m) ? m : "lane"; }
  function laneCols() { return D.PALETTE[S.settings.lanes] || D.PALETTE[4]; }
  // 줄 i 사진 노트의 테두리 색 (null = 없음)
  function borderFor(i) { const c = laneCols(); return D.borderColor(S.settings, i, c[i % c.length]); }
  function laneKeys() {
    const st = S.settings;
    return (st.keys && st.keys[String(st.lanes)]) || DEFAULT_KEYS[st.lanes] || DEFAULT_KEYS[4];
  }
  function setBorderMode(m) {
    const st = S.settings, part = { noteBorder: m };
    if (m === "one" && !D.colorOk(st.noteBorderColor)) part.noteBorderColor = "#ffffff";
    if (m === "perlane") {                       // 처음엔 지금 줄 색에서 시작
      const arr = (Array.isArray(st.noteBorderColors) ? st.noteBorderColors : []).slice(0, 7);
      const c = laneCols();
      for (let i = 0; i < (st.lanes || 4); i++) if (!D.colorOk(arr[i])) arr[i] = c[i];
      part.noteBorderColors = arr;
    }
    saveSettings(part);
    renderNoteSet();
  }
  function renderBorder() {
    const st = S.settings, bm = borderMode();
    $("#sBorder").innerHTML = D.BORDER_MODES.map(([k, name]) => `<button class="small${k === bm ? " on" : ""}" data-b="${k}">${name}</button>`).join("");
    for (const b of $("#sBorder").querySelectorAll("button")) b.onclick = () => setBorderMode(b.dataset.b);
    let html = "";
    if (bm === "one") {
      const c = D.colorOk(st.noteBorderColor) || "#ffffff";
      html = `<button class="bChip small" data-i="-1" title="테두리 색 바꾸기"><i style="background:${c}"></i>${c}</button>`;
    } else if (bm === "perlane") {
      const keys = laneKeys();
      for (let i = 0; i < (st.lanes || 4); i++) {
        const c = borderFor(i), name = esc(D.keyLabel(keys[i]));
        html += `<button class="bChip small" data-i="${i}" title="${name} 줄 테두리 색 바꾸기 (${c})"><i style="background:${c}"></i>${name}</button>`;
      }
    }
    $("#sBorderChips").innerHTML = html;
    for (const b of $("#sBorderChips").querySelectorAll(".bChip")) b.onclick = () => openColor(+b.dataset.i);
  }

  // ── 치는 곳 색: 기본(줄 색 · 선은 예전 판정선) · 한 가지 색 · 줄마다 (색은 같은 색 고르기 창에서) ──
  function hitColorFor(i) { const c = laneCols(); return D.hitColorOf(S.settings, i, c[i % c.length]); }
  function setHitColorMode(m) {
    const st = S.settings, part = { hitColor: m };
    if (m === "one" && !D.colorOk(st.hitColorOne)) part.hitColorOne = "#ffffff";
    if (m === "perlane") {                       // 처음엔 지금 줄 색에서 시작
      const arr = (Array.isArray(st.hitColors) ? st.hitColors : []).slice(0, 7);
      const c = laneCols();
      for (let i = 0; i < (st.lanes || 4); i++) if (!D.colorOk(arr[i])) arr[i] = c[i];
      part.hitColors = arr;
    }
    saveSettings(part);
    renderNoteSet();
  }
  function renderHitColor() {
    const st = S.settings, m = D.hitColorMode(st);
    $("#sHitColor").innerHTML = D.HIT_COLOR_MODES.map(([k, name]) => `<button class="small${k === m ? " on" : ""}" data-c="${k}">${name}</button>`).join("");
    for (const b of $("#sHitColor").querySelectorAll("button")) b.onclick = () => setHitColorMode(b.dataset.c);
    let html = "";
    if (m === "one") {
      const c = D.colorOk(st.hitColorOne) || "#ffffff";
      html = `<button class="bChip small" data-i="-1" title="치는 곳 색 바꾸기"><i style="background:${c}"></i>${c}</button>`;
    } else if (m === "perlane") {
      const keys = laneKeys();
      for (let i = 0; i < (st.lanes || 4); i++) {
        const c = hitColorFor(i), name = esc(D.keyLabel(keys[i]));
        html += `<button class="bChip small" data-i="${i}" title="${name} 줄 치는 곳 색 바꾸기 (${c})"><i style="background:${c}"></i>${name}</button>`;
      }
    }
    $("#sHitColorChips").innerHTML = html;
    for (const b of $("#sHitColorChips").querySelectorAll(".bChip")) b.onclick = () => openColor(+b.dataset.i, "hit");
  }

  // 색 고르기 창: 색깔 코드 직접 적기 · 색 고르기 판 · 자주 쓰는 색 · 사진 속 색 · 화면에서 찍기(스포이드)
  // kind = "border"(사진 노트 테두리) · "hit"(치는 곳), t = 줄 번호 (-1 = 한 가지 색)
  const CO = { t: -1, kind: "border", color: "#ffffff", was: "" };
  function openColor(t, kind) {
    const st = S.settings, hit = kind === "hit";
    CO.t = t;
    CO.kind = hit ? "hit" : "border";
    if (hit) CO.color = t < 0 ? (D.colorOk(st.hitColorOne) || "#ffffff") : hitColorFor(t);
    else CO.color = t < 0 ? (D.colorOk(st.noteBorderColor) || "#ffffff") : (borderFor(t) || laneCols()[t]);
    CO.was = CO.color;
    const what = hit ? "치는 곳" : "테두리";
    $("#coTitle").textContent = t < 0 ? `${what} 색 고르기` : `${D.keyLabel(laneKeys()[t])} 줄 ${what} 색 고르기`;
    $("#coPrev").title = hit ? "게임에서 보이는 치는 곳" : "게임에서 보이는 노트";
    $("#coSw").innerHTML = COLOR_SWATCH.map(([c, n]) => `<button class="coDot" data-c="${c}" title="${n} ${c}" style="background:${c}"></button>`).join("");
    for (const b of $("#coSw").querySelectorAll(".coDot")) b.onclick = () => setColor(b.dataset.c);
    $("#coDrop").hidden = !window.EyeDropper;
    $("#dlgColor").hidden = false;
    S.screen = "color";
    setColor(CO.color);
    renderPicColors();
    $("#coHex").focus({ preventScroll: true });
    $("#coHex").select();
  }
  function closeColor() {
    $("#dlgColor").hidden = true;
    if (S.screen === "color") S.screen = "settings";
  }
  // 색 바꾸기 (from = 'hex' 면 적고 있는 글자는 그대로 둠)
  function setColor(c, from) {
    const v = D.colorOk(c);
    if (!v) return false;
    CO.color = v;
    if (from !== "hex") $("#coHex").value = v;
    $("#coPick").value = v;
    $("#coErr").hidden = true;
    for (const b of $("#coSw").querySelectorAll(".coDot")) b.classList.toggle("on", b.dataset.c === v);
    for (const b of $("#coPicSw").querySelectorAll(".coDot")) b.classList.toggle("on", b.dataset.c === v);
    drawColorPrev();
    return true;
  }
  // 이 색을 넣을 노트에 쓰는 사진들 (미리 보기 · 사진 속 색)
  function colorPics() {
    const m = nimgMode(), out = [];
    const add = (e) => { const img = e && e.id ? nimgCache.get(e.id) : null; if (img && !out.some((x) => x.e.id === e.id)) out.push({ img, e }); };
    if (m === "lane") { if (CO.t >= 0) add(laneList()[CO.t]); else laneList().slice(0, S.settings.lanes || 4).forEach(add); }
    else if (m === "each") setList().forEach(add);
    else add(nimgNow());
    return out;
  }
  function drawColorPrev() {
    const cv = $("#coPrev"), W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#0b0f22";
    g.fillRect(0, 0, W, H);
    if (CO.kind === "hit") { drawHitColorPrev(g, W, H); return; }
    const shape = D.shapeOf(S.settings.noteShape), pics = colorPics(), p = pics[0];
    const nb = D.noteBox(shape, 100), k = Math.min((W - 24) / nb.w, (H - 24) / nb.h), w = nb.w * k, h = nb.h * k;
    const col = laneCols()[Math.max(0, CO.t) % laneCols().length];
    if (p) D.paintNote(g, shape, (W - w) / 2, (H - h) / 2, w, h, col, p.img, p.e, CO.color);
    else {                                         // 사진이 없으면 테두리만 보이게 빈 노트
      D.shapePath(g, shape, (W - w) / 2, (H - h) / 2, w, h);
      g.fillStyle = "#1b2140";
      g.fill();
      const bw = Math.max(2, Math.min(w, h) * (shape === "bar" ? 0.12 : 0.065));
      g.lineWidth = bw;
      g.strokeStyle = CO.color;
      D.shapePath(g, shape, (W - w) / 2 + bw / 2, (H - h) / 2 + bw / 2, w - bw, h - bw);
      g.stroke();
    }
  }
  // 치는 곳 색 미리 보기: 줄 하나 + 내려오는 노트(위) + 그 색 치는 곳(아래, 누른 빛이 조금) — 노트와 칸이 안 겹치게 줄 너비를 맞춤
  function drawHitColorPrev(g, W, H) {
    const st = S.settings, shape = D.shapeOf(st.noteShape), rs = D.hitShapeOf(st.hitShape, shape), c = CO.color;
    const top = 8, bot = 8, gap = 12;
    let lw = Math.min(W - 40, 84), box, rb;
    for (; ; lw -= 2) {
      box = D.noteBox(shape, lw);
      rb = rs === "line" ? null : D.noteBox(rs, lw);
      if (lw <= 36 || top + box.h + gap + (rb ? rb.h : 6) + bot <= H) break;
    }
    const x0 = (W - lw) / 2, li = Math.max(0, CO.t), lc = laneCols()[li % laneCols().length];
    g.fillStyle = "rgba(12,16,34,0.9)";
    g.fillRect(x0, 0, lw, H);
    g.fillStyle = "rgba(140,160,255,0.25)";
    g.fillRect(x0 - 1, 0, 1, H);
    g.fillRect(x0 + lw, 0, 1, H);
    const ly = rb ? H - bot - rb.h / 2 : H - bot - 10;
    const lg = g.createLinearGradient(0, ly, 0, ly - H * 0.6);                  // 누른 줄 빛 (조금)
    lg.addColorStop(0, D.hexA(c, 0.16));
    lg.addColorStop(1, D.hexA(c, 0));
    g.fillStyle = lg;
    g.fillRect(x0, ly - H * 0.6, lw, H * 0.6);
    const p = colorPics()[0];                                                   // 내려오는 노트 (사진이 있으면 사진 노트)
    D.paintNote(g, shape, x0 + (lw - box.w) / 2, top, box.w, box.h, lc, p ? p.img : null, p ? p.e : null, p ? borderFor(li) : undefined);
    if (rb) D.paintReceptor(g, rs, x0 + lw / 2, ly, rb.w, rb.h, c, 0.3, 0);
    else D.paintHitLine(g, x0, ly, lw, 1, 4, [c], 0);
  }
  // 사진에서 많이 보이는 색 몇 개 (비슷한 색은 하나만)
  function picColors(img, crop, shape) {
    const nb = D.noteBox(shape, 100), w = 48, h = Math.max(8, Math.round(48 * nb.h / nb.w));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true });
    D.drawCrop(g, img, crop, 0, 0, w, h);
    let d;
    try { d = g.getImageData(0, 0, w, h).data; } catch (e) { return []; }
    const bins = new Map();
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      const k = ((d[i] >> 5) << 6) | ((d[i + 1] >> 5) << 3) | (d[i + 2] >> 5);
      let b = bins.get(k);
      if (!b) bins.set(k, b = { n: 0, r: 0, g: 0, b: 0 });
      b.n++; b.r += d[i]; b.g += d[i + 1]; b.b += d[i + 2];
    }
    const arr = [...bins.values()].map((b) => ({ n: b.n, r: b.r / b.n, g: b.g / b.n, b: b.b / b.n })).sort((a, b) => b.n - a.n);
    const out = [];
    for (const b of arr) {
      if (out.length >= 6) break;
      if (out.some((o) => Math.hypot(o.r - b.r, o.g - b.g, o.b - b.b) < 64)) continue;
      out.push(b);
    }
    return out.map((b) => "#" + [b.r, b.g, b.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join(""));
  }
  function renderPicColors() {
    const shape = D.shapeOf(S.settings.noteShape), cols = [];
    for (const p of colorPics().slice(0, 4)) {
      for (const c of picColors(p.img, p.e, shape)) if (cols.length < 8 && !cols.includes(c)) cols.push(c);
    }
    $("#coPicBox").hidden = !cols.length;
    $("#coPicSw").innerHTML = cols.map((c) => `<button class="coDot" data-c="${c}" title="${c}" style="background:${c}"></button>`).join("");
    for (const b of $("#coPicSw").querySelectorAll(".coDot")) {
      b.onclick = () => setColor(b.dataset.c);
      b.classList.toggle("on", b.dataset.c === CO.color);
    }
  }
  async function colorDrop() {                   // 화면 아무 곳의 색 찍기 (크롬·엣지)
    if (!window.EyeDropper) return;
    try {
      const r = await new window.EyeDropper().open();
      if (r && r.sRGBHex) setColor(r.sRGBHex.startsWith("#") ? r.sRGBHex : rgbHex(r.sRGBHex));
    } catch (e) { /* 그만둠 */ }
  }
  function rgbHex(s) {
    const m = /rgba?\((\d+)\D+(\d+)\D+(\d+)/.exec(s || "");
    return m ? "#" + [m[1], m[2], m[3]].map((v) => (+v).toString(16).padStart(2, "0")).join("") : "";
  }
  function colorApply() {
    const v = D.colorOk($("#coHex").value);
    if (v) CO.color = v;
    else if ($("#coHex").value.trim() && $("#coHex").value.trim() !== CO.color) { $("#coErr").hidden = false; $("#coHex").focus(); return; }
    const st = S.settings, hit = CO.kind === "hit";
    const one = hit ? "hitColorOne" : "noteBorderColor", many = hit ? "hitColors" : "noteBorderColors";
    if (CO.t < 0) saveSettings({ [one]: CO.color });
    else {
      const arr = (Array.isArray(st[many]) ? st[many] : []).slice(0, 7), c = laneCols();
      for (let i = 0; i < (st.lanes || 4); i++) if (!D.colorOk(arr[i])) arr[i] = c[i];
      arr[CO.t] = CO.color;
      saveSettings({ [many]: arr });
    }
    closeColor();
    renderNoteSet();
    const what = hit ? "치는 곳" : "테두리";
    toast(CO.t < 0 ? `${what} 색을 바꿨어요` : `${D.keyLabel(laneKeys()[CO.t])} 줄 ${what} 색을 바꿨어요`);
  }

  // ── 노트 다시 만들기 (노래마다): 노트 양 · 따라갈 소리 · 긴 노트 · 동시에 치기 · 박자 빠르기 → 새 씨앗으로 새 판 ──
  // (고른 값은 '지금 설정'으로 기억해서 다음 노래에도 그대로 나옴 · 박자 빠르기·효과는 노래마다라서 기억 안 함)
  // 효과 (1.6.0): 노트가 내려오는 모습만 바꿈 (치는 때·판정은 그대로) · 효과만 바꾸면 노트는 그대로 (씨앗 그대로, 처음 판이면 처음 판 노트 + 효과)
  const RM_OPTS = [
    ["amount", [["less", "적게"], ["normal", "보통"], ["more", "많이"]]],
    ["focus", [["all", "골고루"], ["drum", "드럼"], ["melody", "노래(가락)"]]],
    ["holds", [["none", "없음"], ["few", "적게"], ["normal", "보통"], ["many", "많이"]]],
    ["chords", [["none", "없음"], ["few", "적게"], ["normal", "보통"], ["many", "많이"]]],
    ["tempo", [["keep", "그대로"], ["half", "절반"], ["double", "두 배"]]],
    ["fx", D.FX_KINDS],
  ];
  const RM_NOTE_KEYS = ["amount", "focus", "holds", "chords", "tempo"];
  const RM_DEFAULT = { amount: "normal", focus: "all", holds: "normal", chords: "normal", tempo: "keep", fx: "none" };
  const RM_FX_HELP = {
    none: "노트가 늘 같은 빠르기로 내려와요.",
    rush: "센 소리(마디 첫 박·화음·쉬었다 나오는 소리)에서 노트가 한순간 확 빨라졌다가 원래대로 돌아와요.",
    stop: "소리가 잠깐 비는 곳에서 노트가 멈칫 멈췄다가 다시 내려와요. 멈춘 동안 칠 노트는 없어요.",
    pulse: "박자에 맞춰 노트가 빨라졌다 느려졌다 출렁여요.",
    mix: "노래를 몇 마디씩 나눠서 부분마다 빨라지기·멈칫·출렁이 섞여 나와요 (쉬는 부분도 있어요).",
  };
  const RM_DESC = {
    amount: { less: "노트 적게", more: "노트 많이" }, focus: { drum: "드럼 따라", melody: "노래 따라" },
    holds: { none: "긴 노트 없음", few: "긴 노트 적게", many: "긴 노트 많이" },
    chords: { none: "동시 치기 없음", few: "동시 치기 적게", many: "동시 치기 많이" }, tempo: { half: "박자 절반", double: "박자 두 배" },
    fx: { rush: "효과 빨라지기", stop: "효과 멈칫", pulse: "효과 출렁", mix: "효과 섞어서" },
  };
  // 목록에 붙는 말: " · 다시 만든 판 · 효과 빨라지기" (처음 판 노트 + 효과면 효과만)
  function listTag(o) {
    if (!o) return "";
    const fx = o.fx && o.fx !== "none" ? (D.FX_KINDS.find(([k]) => k === o.fx) || [])[1] : "";
    const parts = [o.seed ? "다시 만든 판" : "", fx ? "효과 " + fx : ""].filter(Boolean);
    return parts.length ? " · " + parts.join(" · ") : "";
  }
  // 다시 만든 판 설명 (기본과 다른 것만): "노트 많이 · 드럼 따라 …"
  function chartDesc(o) { return o ? RM_OPTS.map(([k]) => RM_DESC[k][o[k]]).filter(Boolean).join(" · ") : ""; }
  // 판의 박자 빠르기 (다시 만든 판에서 절반·두 배로 바꿨으면 그만큼)
  function tempoMul(t) { return t === "half" ? 0.5 : t === "double" ? 2 : 1; }
  function songBpm(s) { return (s.bpm || 0) * tempoMul(s.chartOpts && s.chartOpts.tempo); }
  const RM = { id: null, o: null, busy: false };
  function openRemake() {
    const s = S.songs[S.sel];
    if (!s) return;
    RM.id = s.id;
    const from = s.chartOpts || Object.assign({}, S.settings.chartOpts || {}, { tempo: "keep" });
    RM.o = {};
    for (const [k, ch] of RM_OPTS) RM.o[k] = ch.some(([v]) => v === from[k]) ? from[k] : RM_DEFAULT[k];
    $("#rmSong").textContent = s.title + (s.artist ? " · " + s.artist : "");
    const desc = chartDesc(s.chartOpts);
    $("#rmNow").innerHTML = s.chartOpts ? `지금: <b>${s.chartOpts.seed ? "다시 만든 판" : "처음 판"}</b>` + (desc ? " · " + esc(desc) : "") : "지금: 처음 판 (노래를 넣을 때 만든 판)";
    $("#rmReset").hidden = !s.chartOpts;
    renderRemake();
    $("#dlgRemake").hidden = false;
    S.screen = "remake";
    $("#rmApply").focus({ preventScroll: true });
  }
  function renderRemake() {
    const s = S.songs.find((x) => x.id === RM.id);
    for (const [k, ch] of RM_OPTS) {
      const box = $("#rm_" + k);
      box.innerHTML = ch.map(([v, name]) => {
        const label = k === "tempo" && s && s.bpm ? `${name} (${fmtBpm(s.bpm * tempoMul(v))})` : name;
        return `<button class="small${RM.o[k] === v ? " on" : ""}" data-v="${v}">${label}</button>`;
      }).join("");
      for (const b of box.querySelectorAll("button")) b.onclick = () => { RM.o[k] = b.dataset.v; renderRemake(); };
    }
    $("#rmFxHelp").textContent = RM_FX_HELP[RM.o.fx] || "";
    rmLabel();
  }
  // 지금 판과 견줘서 효과만 바꿨는지 (노트 설정이 지금 판과 같고 효과만 다름 → 노트는 그대로 두고 효과만)
  function rmFxOnly() {
    const s = S.songs.find((x) => x.id === RM.id);
    if (!s || !RM.o) return false;
    const cur = s.chartOpts || RM_DEFAULT;
    return RM_NOTE_KEYS.every((k) => RM.o[k] === (cur[k] || RM_DEFAULT[k])) && RM.o.fx !== ((s.chartOpts && s.chartOpts.fx) || "none");
  }
  function rmLabel() { if (!RM.busy) $("#rmApplyT").textContent = rmFxOnly() ? "효과만 바꾸기" : "다시 만들기"; }
  function closeRemake() {
    if (RM.busy) return;
    $("#dlgRemake").hidden = true;
    if (S.screen === "remake") S.screen = "home";
  }
  // 다시 만들기 (reset = 처음 판으로 되돌리기)
  const OLD_HELPER = "도우미가 예전 판이에요. 게임 창을 닫고 5분쯤 뒤에 두드림을 다시 켜 주세요 (도우미가 새 판으로 바뀜).";
  async function remakeGo(reset) {
    if (RM.busy || !RM.id) return;
    // 예전 도우미는 효과를 몰라서 노트만 새로 섞어 버림 → 아무것도 바꾸지 않고 알려 줌
    if (!reset && S.oldHelper && RM.o.fx !== "none") { toast("효과를 넣지 못했어요. " + OLD_HELPER, 9000); return; }
    const id = RM.id, lanes = S.settings.lanes;
    RM.busy = true;
    const btns = Array.from($("#dlgRemake").querySelectorAll("button"));
    for (const b of btns) b.disabled = true;
    const fxOnly = !reset && rmFxOnly(), want = reset ? "none" : RM.o.fx;
    $("#rmApplyT").textContent = reset ? "되돌리는 중…" : fxOnly ? "바꾸는 중…" : "만드는 중…";
    try {
      if (!reset) saveSettings({ chartOpts: { amount: RM.o.amount, focus: RM.o.focus, holds: RM.o.holds, chords: RM.o.chords } });
      // 효과만 바꿈: 지금 씨앗 그대로 (0 = 처음 판 노트 그대로 + 효과)
      const s0 = S.songs.find((x) => x.id === id);
      const keep = fxOnly ? ((s0 && s0.chartOpts && s0.chartOpts.seed) || 0) : undefined;
      await BE.remake(id, reset ? null : Object.assign({}, RM.o), lanes, keep);
      chartCache.clear();
      RM.busy = false;
      closeRemake();
      await loadSongs(id);
      const s = S.songs.find((x) => x.id === id), cnt = s && s.counts && s.counts[S.diff];
      const cntT = cnt ? ` · ${DIFFS.find((d) => d[0] === S.diff)[1]} 노트 ${cnt}개` : "";
      if (((s && s.chartOpts && s.chartOpts.fx) || "none") !== want) {
        // 효과가 안 들어감 = 내 PC 판 도우미가 예전 판 (효과를 모름)
        toast("효과가 들어가지 않았어요. " + (S.web ? "화면을 새로 고친 다음 다시 해 주세요." : OLD_HELPER), 9000);
        return;
      }
      const fxName = (D.FX_KINDS.find(([k]) => k === want) || ["", ""])[1];
      toast((reset ? "처음 판으로 되돌렸어요" : fxOnly ? (want === "none" ? "효과를 껐어요 · 노트는 그대로" : `효과를 바꿨어요: ${fxName} · 노트는 그대로`)
        : "노트를 다시 만들었어요" + (want !== "none" ? ` · 효과 ${fxName}` : "")) + cntT, 5000);
    } catch (e) {
      toast("노트를 다시 만들지 못했어요: " + e.message, 6000);
    } finally {
      RM.busy = false;
      for (const b of btns) b.disabled = false;
      rmLabel();
    }
  }

  // ── 배경 영상 고르기 (노래마다): 영상 파일·링크로 바꾸기, 끄기, 시간 맞추기, 같이 보기 ──
  let vdId = null, prev = null;
  function vdSong() { return S.songs.find((x) => x.id === vdId); }
  function fmtOff(v) { v = +v || 0; return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(2) + "초"; }
  function videoText(s) {
    const v = s.video || {};
    let t;
    if (v.kind === "custom") t = "지금: 바꾼 영상" + (v.name ? " (" + v.name + ")" : "");
    else if (v.kind === "orig") t = v.from === "link" ? "지금: 원래 영상 (링크에서 받음)" : "지금: 원래 영상 (넣은 영상 파일)";
    else t = "지금: 영상 없음" + (v.fail ? " · " + v.fail : "");
    if (v.has && v.off) t += " · 이 노래에서는 끔";
    if (S.settings.video === false) t += " · 설정에서 배경 영상을 모두 꺼 둠";
    return t;
  }
  function openVideoDlg() {
    const s = S.songs[S.sel];
    if (!s) return;
    vdId = s.id;
    $("#dlgVideo").hidden = false;
    S.screen = "video";
    renderVideoDlg();
  }
  function closeVideoDlg() {
    stopPreview();
    $("#dlgVideo").hidden = true;
    S.screen = "home";
    vdId = null;
    loadSongs();
  }
  function renderVideoDlg() {
    const s = vdSong();
    if (!s) { closeVideoDlg(); return; }
    const v = s.video || {};
    $("#vSong").textContent = "· " + s.title;
    $("#vNow").textContent = videoText(s);
    $("#vShow").checked = !v.off;
    $("#vShow").disabled = !v.has;
    $("#vOff").value = v.offset || 0;
    $("#vOffV").textContent = fmtOff(v.offset || 0);
    $("#vOff").disabled = $("#vOffZero").disabled = $("#vTest").disabled = !v.has;
    const relink = !v.hasOrig && s.source && s.source.type === "link" && BE.features.link;
    $("#vReset").hidden = !(v.kind === "custom" || relink);
    $("#vReset").textContent = v.kind === "custom" ? "원래 영상으로" : "원래 영상 다시 받기";
    const lb = $("#vLink");
    if (lb) lb.closest(".addBox").hidden = !BE.features.link;
    renderVideoJob();
  }
  function renderVideoJob() {
    if (!vdId || $("#dlgVideo").hidden) return;
    const j = videoJobOf(vdId);
    $("#vJob").textContent = j ? (j.msg || "영상 준비 중") : "";
    for (const id of ["#vPick", "#vLinkGo", "#vReset"]) { const b = $(id); if (b) b.disabled = !!j; }
  }
  async function videoOp(fn) {
    const id = vdId;
    stopPreview();
    try {
      const r = await fn();
      if (r && r.msg) toast(r.msg, 8000);
    } catch (e) { toast((e && e.message) || "영상을 바꾸지 못했어요", 9000); }
    S.vidKey = null;            // 다음 판에는 새 영상으로
    await loadSongs(id);
    if (vdId === id) renderVideoDlg();
  }
  async function previewSync() {
    stopPreview();
    const s = vdSong();
    if (!s || !s.video || !s.video.has) return;
    const pv = $("#vPrev");
    const mine = prev = { stop: false };
    try {
      const r = await BE.getVideo(s.id, s.video);
      if (!r || mine.stop) return;
      mine.url = r.revoke ? r.url : null;
      pv.hidden = false;
      pv.src = r.url;
      const buf = await loadBuffer(s.id);
      await waitEvent(pv, "loadeddata", 10000);
      if (mine.stop) return;
      // 노래 가운데쯤 마디 첫 박부터 8초를 영상과 같이 틀어 봄
      let t0 = Math.max(0, Math.min(buf.duration - 9, buf.duration * 0.35));
      try { const ch = await getChart(s.id); const b = (ch.chart.bars || []).find((x) => x >= t0); if (b != null) t0 = b; } catch (e) { /* 그대로 */ }
      const off = +$("#vOff").value;
      const vt0 = t0 + off;
      if (vt0 < 0 || (pv.duration && vt0 > pv.duration)) toast("그 자리에는 영상이 없어요 (시간 차이가 너무 커요)");
      pv.currentTime = Math.max(0, vt0);
      await waitEvent(pv, "seeked", 4000).catch(() => { });
      if (mine.stop) return;
      const a = ensureAudio();
      const gn = a.createGain();
      gn.gain.value = S.settings.music == null ? 0.85 : S.settings.music;
      gn.connect(a.destination);
      const src = a.createBufferSource();
      src.buffer = buf;
      src.connect(gn);
      src.start(a.currentTime + 0.3, t0, 8);
      Object.assign(mine, { src, gn });
      mine.timer = setTimeout(() => pv.play().catch(() => { }), 300 + Math.round((a.outputLatency || a.baseLatency || 0) * 1000));
      mine.end = setTimeout(stopPreview, 8700);
    } catch (e) { if (!mine.stop) toast("영상을 틀지 못했어요"); }
  }
  function stopPreview() {
    const p = prev;
    if (!p) return;
    prev = null;
    p.stop = true;
    clearTimeout(p.timer);
    clearTimeout(p.end);
    try { if (p.src) p.src.stop(); } catch (e) { /* 끝남 */ }
    try { if (p.gn) p.gn.disconnect(); } catch (e) { /* 끊김 */ }
    const pv = $("#vPrev");
    try { pv.pause(); } catch (e) { /* 없음 */ }
    pv.removeAttribute("src");
    pv.load();
    pv.hidden = true;
    if (p.url) URL.revokeObjectURL(p.url);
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

  // ── 치는 소리 고르기 (설정) ──
  // 방식 3가지(모두 같게·판정마다·줄마다) × 칸마다 기본 소리 / 마이크로 녹음 / 소리 파일
  // 녹음·파일은 소리가 시작되는 곳부터 잘라서(늦게 들리지 않게) 크기를 맞춘 뒤 wav 로 저장
  const HIT_MAX = 2.0;          // 소리 길이 최대(초)
  const REC_MAX = 3000;         // 녹음은 3초면 저절로 멈춤
  let rec = null;               // 녹음 중: { id, stream, mr, chunks, timer }
  let fileFor = null;           // 파일을 고르는 칸

  function hitModeNow() {
    return D.HIT_MODES.some(([k]) => k === S.settings.hitMode) ? S.settings.hitMode : "same";
  }
  const isFx = (id) => String(id).startsWith("fx-");
  function slotName(id) {
    if (id === "same") return "모든 노트";
    if (id.startsWith("lane-")) return id.slice(5) + "번 줄";
    const f = D.FX_SLOTS.find((x) => x.id === id);
    if (f) return f.name;
    const s = D.hitSlots("judge", 4).find((x) => x.id === id);
    return s ? s.name : id;
  }

  // 소리 칸 한 줄 (치는 소리·효과음 같이 씀): 지금 소리 · 크기 · 듣기 · 녹음 · 파일 · 기본으로
  function slotRow(sl, gains) {
    const mine = S.hitCustom[sl.id];
    const recNow = rec && rec.id === sl.id;
    const gv = gains[sl.id] == null ? 1 : gains[sl.id];
    let what = esc(sl.id === "judge-miss" ? "소리 없음 (기본)" : "기본 소리"), cls = "";
    if (recNow) { what = "<span class='meter' title='마이크 소리 크기'><i></i></span> 녹음 중…"; cls = "rec"; }
    else if (mine) { what = esc(`내 소리 · ${mine.duration.toFixed(2)}초`); cls = "mine"; }
    return `<div class="hslot" data-id="${sl.id}"><span class="hn">${esc(sl.name)}</span><span class="hs ${cls}">${what}</span>
      <span class="hvol" title="이 소리만 크게·작게 (0% = 안 남)">크기 <input type="range" min="0" max="2" step="0.05" value="${gv}" data-v="${sl.id}"><b>${Math.round(gv * 100)}%</b></span>
      <button class="small" data-a="play" title="들어 보기">▶ 듣기</button>
      <button class="small ${recNow ? "recOn" : ""}" data-a="rec" title="마이크로 녹음 (3초까지)">${recNow ? "■ 멈추기" : "● 녹음"}</button>
      <button class="small" data-a="file" title="내 컴퓨터의 소리 파일로 바꾸기">파일</button>
      <button class="small" data-a="reset" ${mine ? "" : "disabled"} title="기본 소리로 되돌리기">기본으로</button></div>`;
  }
  function bindSlots(box) {
    for (const b of box.querySelectorAll("button")) b.onclick = () => hitAction(b.closest(".hslot").dataset.id, b.dataset.a);
    // 칸마다 크기: 움직이면 저장, 손을 떼면 들려줌
    for (const r of box.querySelectorAll("input[data-v]")) {
      r.oninput = () => {
        const v = +r.value;
        r.nextElementSibling.textContent = Math.round(v * 100) + "%";
        saveSettings({ hitGains: Object.assign({}, S.settings.hitGains, { [r.dataset.v]: v }) });
      };
      r.onchange = () => playSlot(r.dataset.v);
    }
  }

  function renderHits() {
    const st = S.settings;
    const mode = hitModeNow();
    $("#sHitMode").innerHTML = D.HIT_MODES.map(([k, n]) => `<button class="${mode === k ? "on" : ""}" data-m="${k}">${n}</button>`).join("");
    for (const b of $("#sHitMode").querySelectorAll("button")) {
      b.onclick = () => { if (rec) stopRec(true); saveSettings({ hitMode: b.dataset.m }); renderHits(); };
    }
    $("#sHitNote").textContent = {
      same: "모든 노트에 같은 소리가 나요.",
      judge: "맞힌 정도마다 다른 소리가 나요. '놓침'은 노트를 놓쳤을 때(기본은 소리 없음), '헛누름'은 칠 노트가 없는데 눌렀을 때 나요.",
      lane: `줄마다 다른 소리가 나요. 맨 왼쪽 줄이 1번이에요 (지금 ${st.lanes}키라서 ${st.lanes}칸).`,
    }[mode];
    const gains = st.hitGains || {};
    $("#sHitSlots").innerHTML = D.hitSlots(mode, st.lanes).map((sl) => slotRow(sl, gains)).join("");
    bindSlots($("#sHitSlots"));
    // 효과음: 센 박 울림 · 콤보 고비 · 긴 노트 끝
    $("#sFxSlots").innerHTML = D.FX_SLOTS.map((sl) => slotRow(sl, gains)).join("");
    bindSlots($("#sFxSlots"));
  }

  async function hitAction(id, act) {
    if (act === "play") { playSlot(id); return; }
    if (act === "rec") { if (rec && rec.id === id) stopRec(); else startRec(id); return; }
    if (act === "file") { if (rec) stopRec(true); fileFor = id; $("#hitFile").click(); return; }
    if (act === "reset") {
      if (rec) stopRec(true);
      try { await BE.delSound(id); } catch (e) { toast("되돌리지 못했어요: " + e.message); return; }
      delete S.hitCustom[id];
      renderHits();
      toast(BE.features.recycle ? "기본 소리로 되돌렸어요 (내 소리는 휴지통에 있어요)" : "기본 소리로 되돌렸어요");
    }
  }

  function playSlot(id) {
    const a = ensureAudio();
    const buf = S.hitCustom[id] || D.defaultHit(a, id, S.settings.lanes);
    if (!buf) { toast("기본은 소리가 없어요. 녹음하거나 파일을 넣으면 나요"); return; }
    const gains = S.settings.hitGains || {};
    const gv = gains[id] == null ? 1 : gains[id];
    if (gv <= 0) { toast("이 칸은 크기가 0% 라서 소리가 안 나요"); return; }
    const g = a.createGain();
    const master = isFx(id) ? (S.settings.fxVol > 0 ? S.settings.fxVol : 0.5) : (S.settings.hit > 0 ? S.settings.hit : 0.35);
    g.gain.value = master * gv;      // 전체 크기를 꺼 두었어도 들어 볼 수는 있게
    g.connect(a.destination);
    const s = a.createBufferSource();
    s.buffer = buf;
    s.connect(g);
    s.onended = () => { try { g.disconnect(); } catch (e) { /* 끊김 */ } };
    s.start();
  }

  async function startRec(id) {
    if (rec) stopRec(true);
    const md = navigator.mediaDevices;
    if (!md || !md.getUserMedia || !window.MediaRecorder) { toast("이 브라우저는 녹음을 못 해요. '파일'로 소리 파일을 넣어 주세요", 6000); return; }
    let stream;
    try {
      stream = await md.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (e) {
      toast("마이크를 쓰지 못했어요. 마이크가 연결돼 있는지, 브라우저가 물을 때 '허용'을 눌렀는지 확인해 주세요", 8000);
      return;
    }
    let mr;
    try { mr = new MediaRecorder(stream); } catch (e) { stream.getTracks().forEach((t) => t.stop()); toast("녹음을 시작하지 못했어요"); return; }
    const r = { id, stream, mr, chunks: [] };
    mr.ondataavailable = (e) => { if (e.data && e.data.size) r.chunks.push(e.data); };
    mr.onstop = () => finishRec(r);
    rec = r;
    mr.start();
    r.timer = setTimeout(() => { if (rec === r) stopRec(false, true); }, REC_MAX);
    renderHits();
    // 녹음하는 동안 마이크 소리 크기 막대 (작은 소리도 보이게 제곱근으로)
    try {
      const a = ensureAudio();
      const msrc = a.createMediaStreamSource(stream), an = a.createAnalyser();
      an.fftSize = 1024;
      msrc.connect(an);
      const data = new Float32Array(an.fftSize);
      r.meter = msrc;
      let hold = 0;
      const tick = () => {
        if (rec !== r) return;
        an.getFloatTimeDomainData(data);
        let pk = 0;
        for (let i = 0; i < data.length; i++) pk = Math.max(pk, Math.abs(data[i]));
        hold = Math.max(pk, hold * 0.93);          // 짧은 '탁'도 잠깐 보이게
        const el = document.querySelector(`.hslot[data-id="${r.id}"] .meter i`);
        if (el) el.style.width = Math.min(100, Math.round(Math.sqrt(hold) * 140)) + "%";
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    } catch (e) { /* 막대 없이 녹음 */ }
  }

  function stopRec(cancel, byTimer) {
    const r = rec;
    if (!r) return;
    rec = null;
    clearTimeout(r.timer);
    r.cancel = !!cancel;
    r.byTimer = !!byTimer;
    try { if (r.mr.state !== "inactive") r.mr.stop(); else finishRec(r); } catch (e) { finishRec(r); }
    renderHits();
  }

  async function finishRec(r) {
    if (r.done) return;
    r.done = true;
    r.stream.getTracks().forEach((t) => t.stop());
    if (r.meter) { try { r.meter.disconnect(); } catch (e) { /* 끊김 */ } }
    if (r.cancel) return;
    const blob = new Blob(r.chunks, { type: r.mr.mimeType || "audio/webm" });
    // '멈추기'를 눌러서 멈췄으면 그 누르는 '딸깍' 소리가 끝에 들어가니 마지막 0.2초는 버림
    await saveHitFrom(await blob.arrayBuffer(), r.id, true, r.byTimer ? 0 : 0.2);
  }

  async function saveHitFrom(ab, id, fromMic, cutEnd) {
    const a = ensureAudio();
    let buf;
    try { buf = await a.decodeAudioData(ab); } catch (e) { toast("이 소리를 읽지 못했어요. mp3·wav·m4a 같은 소리 파일로 해 주세요", 6000); return; }
    // 효과음은 '나이스!'·'와아' 처럼 조금 길고 끊기는 소리도 되게 (0.35초 쉬어도 한 소리, 3초까지)
    const r = trimHit(buf, cutEnd || 0, isFx(id) ? { gap: 0.35, max: 3.0 } : null);
    if (r.fail) {
      toast({
        silent: "마이크 소리가 전혀 들어오지 않았어요. 윈도우 소리 설정(입력)에서 쓰는 마이크가 맞는지, 음소거가 아닌지 확인해 주세요.",
        flat: fromMic ? "배경 소리와 구별되는 소리가 없어요. 마이크 가까이에서 '탁!'처럼 짧고 또렷하게 내 보세요." : "소리가 거의 없는 파일이에요.",
        short: "소리가 너무 짧아요.",
      }[r.fail], 8000);
      return;
    }
    const wav = encodeWav(r.data, buf.sampleRate);
    try { await BE.putSound(id, wav); } catch (e) { toast("소리를 저장하지 못했어요: " + e.message, 6000); return; }
    try { S.hitCustom[id] = await a.decodeAudioData(wav.slice(0)); } catch (e) { /* 저장은 됨 → 다음에 불러옴 */ }
    renderHits();
    playSlot(id);
    const how = r.gain >= 1.6 ? ` (작게 녹음돼서 ${r.gain >= 10 ? Math.round(r.gain) : r.gain.toFixed(1)}배 키웠어요)` : r.gain <= 0.7 ? " (커서 알맞게 줄였어요)" : "";
    toast(`'${slotName(id)}' 소리를 바꿨어요${how}` + (r.clipped ? " · 너무 커서 소리가 조금 찌그러졌어요. 마이크에서 조금 떨어져서 다시 해 보면 더 깨끗해요." : ""), 7000);
  }

  // 가장 센 30ms 의 크기(RMS) — 짧게 '탁' 하는 소리가 얼마나 크게 들리는지
  function loud30(x, sr) {
    const w = Math.max(1, Math.round(sr * 0.005)), m = Math.floor(x.length / w);
    const e2 = new Float64Array(Math.max(1, m));
    for (let k = 0; k < m; k++) { let s = 0; for (let i = k * w; i < (k + 1) * w; i++) s += x[i] * x[i]; e2[k] = s / w; }
    let best = 0;
    for (let k = 0; k < Math.max(1, m); k++) {
      let s = 0, c = 0;
      for (let j = k; j < Math.min(m, k + 6); j++) { s += e2[j]; c++; }
      if (c) best = Math.max(best, Math.sqrt(s / c));
    }
    return best;
  }
  let hitRef = 0;
  function hitTarget() {      // 기본 '탁' 소리의 크기 = 녹음·파일 소리를 맞출 크기
    if (!hitRef) { const b = D.defaultHit(ensureAudio(), "same", 4); hitRef = loud30(b.getChannelData(0), b.sampleRate) || 0.2; }
    return hitRef;
  }

  // 녹음·파일 소리 다듬기: 소리가 시작되는 곳부터 자르고(앞이 비면 늦게 들림), 끝의 조용한 곳을 버리고,
  // 작으면 키우고 크면 줄여서 기본 소리와 비슷하게 들리게 맞춤 (넘치지 않게).
  // 거절은 소리가 전혀 없거나 배경 소리와 구별이 안 될 때만 (마이크 소리가 작아도 됨).
  // 소리가 여러 번 나면(0.15초 넘게 조용하면 끊음) 가장 센 소리 하나만 씀. cutEnd = 끝에서 버릴 초
  function trimHit(buf, cutEnd, opt) {
    const sr = buf.sampleRate, ch = buf.numberOfChannels;
    const GAP = (opt && opt.gap) || 0.15, MAXLEN = (opt && opt.max) || HIT_MAX;
    const n = buf.length - (buf.duration > (cutEnd || 0) + 0.3 ? Math.round((cutEnd || 0) * sr) : 0);
    const x = new Float32Array(n);
    for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) x[i] += d[i] / ch; }
    const w = Math.max(1, Math.round(sr * 0.005)), m = Math.floor(n / w);
    if (m < 4) return { fail: "short" };
    const env = new Float64Array(m);
    let emax = 0, clipN = 0;
    for (let k = 0; k < m; k++) {
      let s = 0;
      for (let i = k * w; i < (k + 1) * w; i++) { s += x[i] * x[i]; if (Math.abs(x[i]) > 0.985) clipN++; }
      env[k] = Math.sqrt(s / w);
      if (env[k] > emax) emax = env[k];
    }
    const noise = Float64Array.from(env).sort()[Math.floor(m * 0.1)];     // 배경 소리 (조용한 쪽 10%)
    if (emax < 1e-6) return { fail: "silent" };
    if (emax < noise * 2.5) return { fail: "flat" };
    const thrA = Math.max(emax * 0.15, noise * 2), thrB = Math.max(emax * 0.03, noise * 1.5);
    const gapN = Math.round(GAP * sr / w);
    const events = [];
    let cur = null, quiet = 0;
    for (let k = 0; k < m; k++) {
      const v = env[k];
      if (!cur) { if (v >= thrA) { cur = { a: k, b: k, pk: v }; quiet = 0; } continue; }
      if (v >= thrB) { cur.b = k; quiet = 0; if (v > cur.pk) cur.pk = v; } else if (++quiet >= gapN) { events.push(cur); cur = null; }
    }
    if (cur) events.push(cur);
    if (!events.length) return { fail: "flat" };
    const ev = events.reduce((p, q) => (q.pk > p.pk ? q : p));
    const a = ev.a, b = ev.b;
    const i0 = Math.max(0, a * w - Math.round(sr * 0.004));
    const i1 = Math.min(n, (b + 1) * w + Math.round(sr * 0.03), i0 + Math.round(sr * MAXLEN));
    const out = x.slice(i0, i1);
    let peak = 0;
    for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
    const g = Math.min(hitTarget() / Math.max(loud30(out, sr), 1e-9), 0.95 / Math.max(peak, 1e-9));
    const fi = Math.min(out.length, Math.round(sr * 0.002)), fo = Math.min(out.length, Math.round(sr * 0.02));
    for (let i = 0; i < out.length; i++) {
      let e = g;
      if (i < fi) e *= i / fi;
      if (i > out.length - fo) e *= (out.length - i) / fo;
      out[i] *= e;
    }
    return { data: out, gain: g, clipped: clipN > sr * 0.002 };      // 2ms 넘게 꽉 참 = 찌그러짐
  }

  function encodeWav(data, sr) {
    const n = data.length, out = new ArrayBuffer(44 + n * 2), v = new DataView(out);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
    v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(data[i] * 32767))), true);
    return out;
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
  // 대결 방에서 열었으면 닫을 때 대결 방으로 (S.addBack)
  function closeAdd() { $("#dlgAdd").hidden = true; S.screen = S.addBack || "home"; S.addBack = null; renderJobs(); }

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
    // 게임 엔진이 이미 처리한 키는 다시 처리하지 않음
    // (예전엔 Esc 한 번에 '멈춤'과 '계속'이 같이 일어나서, 멈추자마자 다시 시작되고 노트가 사라졌음)
    if (e.defaultPrevented) return;
    if (S.screen === "game") return;      // 게임 엔진이 처리
    if (String(S.screen).startsWith("b-")) {   // 대결 창 (battle.js)
      if (window.DudrimBattle) window.DudrimBattle.onKey(e);
      return;
    }
    if (S.screen === "code") {             // 노트 코드 창 (notecode.js)
      if (window.DudrimCode) window.DudrimCode.onKey(e);
      return;
    }
    if (S.screen === "draw") {             // 노트 모양 그리기 창 (notedraw.js)
      if (window.DudrimDraw) window.DudrimDraw.onKey(e);
      return;
    }
    if (S.screen === "mods" || S.screen === "modedit" || S.screen === "modask") {   // 모드 칸 (mods-ui.js)
      if (MODS && MODS.ui && MODS.ui.onKey) MODS.ui.onKey(e);
      return;
    }
    if (S.screen === "pause") {
      if (e.repeat) { e.preventDefault(); return; }
      if (e.code === "Escape" || e.code === "Enter" || e.code === "NumpadEnter") { e.preventDefault(); resumeGame(); }
      else if (e.code === "KeyR") { e.preventDefault(); retryGame(); }
      else if (e.code === "KeyQ") { e.preventDefault(); quitGame(); }
      return;
    }
    if (S.screen === "result") {
      if (e.repeat) { e.preventDefault(); return; }
      if (e.code === "KeyR" || e.code === "Enter" || e.code === "NumpadEnter") { e.preventDefault(); retryGame(); }
      else if (e.code === "Escape") { e.preventDefault(); quitGame(); }
      return;
    }
    if (S.screen === "remake") {           // 노트 다시 만들기
      const ae = document.activeElement;
      if (e.code === "Escape") { e.preventDefault(); closeRemake(); return; }
      if (e.code === "Enter" || e.code === "NumpadEnter") {
        if (ae && ae.tagName === "BUTTON" && ae.id !== "rmApply") return;   // 고르기 단추는 그 단추대로
        e.preventDefault(); remakeGo(false);
      }
      return;
    }
    if (S.screen === "color") {            // 테두리·치는 곳 색 고르기
      const ae = document.activeElement;
      if (e.code === "Escape") { e.preventDefault(); closeColor(); return; }
      if (e.code === "Enter" || e.code === "NumpadEnter") {
        if (ae && (ae.tagName === "BUTTON" || ae.type === "color")) return;   // 초점 있는 단추는 그 단추대로
        e.preventDefault(); colorApply();
      }
      return;
    }
    if (S.screen === "nimg") {             // 노트 사진 고르기
      if (e.code === "Escape") { e.preventDefault(); closeNimg(); }
      return;
    }
    if (S.screen === "crop") {             // 노트 사진 맞추기
      const ae = document.activeElement;
      if (e.code === "Escape") { e.preventDefault(); closeCrop(); return; }
      if (e.code === "Enter" || e.code === "NumpadEnter") {
        if (ae && ae.tagName === "BUTTON") return;      // 초점 있는 단추는 그 단추대로
        e.preventDefault(); cropApply(); return;
      }
      if (ae && ae.id === "crZoom") return;
      const st = e.shiftKey ? 40 : 10;
      const mv = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.code];
      if (mv) { e.preventDefault(); cropNudge(mv[0], mv[1]); return; }
      if (e.key === "+" || e.key === "=") { e.preventDefault(); setZoom(CR.crop.z * 1.1); }
      else if (e.key === "-" || e.key === "_") { e.preventDefault(); setZoom(CR.crop.z / 1.1); }
      return;
    }
    if (S.screen === "settings") {
      if (waitKey >= 0) {
        e.preventDefault();
        if (e.code === "Escape") { waitKey = -1; renderSettings(); return; }
        setKey(e.code);
        return;
      }
      if (e.code === "Escape") closeSettings();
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
    if (S.screen === "video") {
      if (e.code === "Escape") closeVideoDlg();
      else if (e.code === "Enter" && $("#vLink") && document.activeElement === $("#vLink")) $("#vLinkGo").click();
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
      // 내 PC 판 도우미가 1.6.0 전 판인지 (새 판은 설정에 noteDraw 칸이 늘 있음) → 효과·그린 모양을 몰라서 저장하지 못함
      S.oldHelper = !S.web && !Object.prototype.hasOwnProperty.call(S.settings, "noteDraw");
      D.setCustomShape(S.settings.noteDraw);        // 직접 그린 노트 모양 (1.6.0)
    } catch (e) {
      document.body.innerHTML = '<div style="padding:40px;font-size:20px;line-height:1.6">' +
        (S.web ? "이 브라우저 저장소를 열지 못했어요. 사생활 보호(시크릿) 창이면 일반 창으로 열어 주세요." : "도우미에 연결하지 못했어요. 바탕화면의 '두드림 리듬 게임'으로 다시 열어 주세요.") + "</div>";
      return;
    }
    S.diff = S.settings.diff || "normal";
    const jobSeen = new Map();
    BE.onJobs = (jobs) => {
      S.jobs = jobs;
      // 영상 일이 끝나면(받음·바꿈·실패) 목록의 영상 정보를 새로
      let vidDone = false;
      for (const j of jobs) {
        const was = jobSeen.get(j.id);
        if (String(j.kind || "").startsWith("video") && was && was !== j.state && (j.state === "done" || j.state === "fail")) vidDone = true;
        jobSeen.set(j.id, j.state);
      }
      renderJobs();
      renderVideoJob();
      if (vidDone) {
        S.vidKey = null;
        if (S.screen !== "game" && S.screen !== "pause") loadSongs().then(() => { if (vdId) renderVideoDlg(); });
      } else if (S.screen === "home") renderDetailLight();
    };
    BE.onDone = async (j) => {
      if (String(j.kind || "").startsWith("video")) return;       // 영상 일은 위(onJobs)에서
      if (j.kind === "re") {                                      // 판 다시 만들기 (내 PC 판): 조용히 목록만 새로
        chartCache.clear();
        if (S.screen !== "game" && S.screen !== "pause") await loadSongs();
        return;
      }
      toast(j.msg === "이미 넣은 노래예요" ? "이미 넣은 노래예요: " + j.label : "노래를 넣었어요! 이제 할 수 있어요");
      chartCache.clear();
      await loadSongs(j.song);
    };
    BE.onNotice = (msg, ms) => toast(msg, ms);
    // 예전 판을 새 방식(긴 노트)으로 다시 만들었을 때 (사이트판·친구판)
    // (정밀 분석은 재생용 소리도 바꾸므로 불러 둔 소리도 버림 — 돌고 있는 판은 제 소리를 들고 있어서 괜찮음)
    BE.onRefresh = async () => { chartCache.clear(); S.buf = null; S.bufId = null; if (S.screen !== "game" && S.screen !== "pause") await loadSongs(); };
    if (S.web) document.body.classList.add("web");
    await loadSongs();
    if (BE.queueVideos) BE.queueVideos(S.songs);      // 링크로 넣은 예전 노래의 영상 받기 (친구판)
    window.addEventListener("keydown", onKey);
    $("#search").oninput = renderList;
    $("#btnAdd").onclick = openAdd;
    $("#addClose").onclick = closeAdd;
    $("#btnPick").onclick = () => $("#filePick").click();
    $("#filePick").onchange = () => { addFiles(Array.from($("#filePick").files)); $("#filePick").value = ""; };
    if ($("#btnLink")) $("#btnLink").onclick = addLink;
    $("#btnSettings").onclick = () => openSettings(false);
    $("#pSettings").onclick = () => { if (S.screen === "pause") openSettings(true); };
    $("#setClose").onclick = closeSettings;
    // 노트 모양·사진
    $("#sNimg").onclick = () => openNimg({ kind: "same" });
    // 미리 보기를 누르면: 모두 같게 = 사진 고르기, 줄마다 = 사진 없는 첫 줄(없으면 첫 줄), 노트마다 = 더 넣기(가득이면 첫 사진)
    $("#sNotePrev").onclick = () => {
      const m = nimgMode();
      if (m === "lane") {
        const ln = laneList(), L = S.settings.lanes || 4;
        let i = 0;
        while (i < L && ln[i] && ln[i].id) i++;
        openNimg({ kind: "lane", i: i < L ? i : 0 });
      } else if (m === "each") {
        const c = setList().length;
        openNimg({ kind: "set", i: c < D.NIMG_SET_MAX ? c : 0 });
      } else openNimg({ kind: "same" });
    };
    $("#sNimgEdit").onclick = () => { NT = { kind: "same" }; const n = nimgNow(); if (n) pickRecent(n.id); };
    $("#sNimgDel").onclick = removeNoteImg;
    $("#niClose").onclick = closeNimg;
    $("#niUp").onclick = () => $("#niFile").click();
    $("#niUp").onkeydown = (e) => { if (e.code === "Enter" || e.code === "Space") { e.preventDefault(); e.stopPropagation(); $("#niFile").click(); } };
    $("#niUp").ondragover = () => $("#niUp").classList.add("over");
    $("#niUp").ondragleave = () => $("#niUp").classList.remove("over");
    $("#niFile").onchange = () => { const f = $("#niFile").files[0]; $("#niFile").value = ""; nimgFromFile(f); };
    $("#crClose").onclick = closeCrop;
    $("#crCancel").onclick = closeCrop;
    $("#crApply").onclick = cropApply;
    $("#crReset").onclick = cropReset;
    $("#crRot").onclick = cropRotate;
    // 돌리기·처음대로를 마우스로 눌러도 초점은 그대로 → Enter 는 늘 '적용하기'
    for (const b of [$("#crRot"), $("#crReset")]) b.addEventListener("mousedown", (e) => e.preventDefault());
    $("#crZoom").oninput = () => setZoom(+$("#crZoom").value);
    const crCv = $("#crCv");
    crCv.addEventListener("pointerdown", cropDown);
    crCv.addEventListener("pointermove", cropMove);
    crCv.addEventListener("pointerup", cropUp);
    crCv.addEventListener("pointercancel", cropUp);
    crCv.addEventListener("wheel", cropWheel, { passive: false });
    // 테두리·치는 곳 색 고르기 창 (Enter = 적용하기, Esc = 그만두기 는 onKey 에서)
    $("#coHex").oninput = () => {
      const v = $("#coHex").value.trim();
      if (setColor(v, "hex")) return;
      const h = v.replace(/^#/, "");
      $("#coErr").hidden = !(/[^0-9a-f]/i.test(h) || h.length > 6);    // 적는 중(글자 모자람)엔 말 안 함
    };
    $("#coPick").oninput = () => setColor($("#coPick").value);
    $("#coDrop").onclick = colorDrop;
    $("#coApply").onclick = colorApply;
    $("#coCancel").onclick = closeColor;
    $("#coClose").onclick = closeColor;
    window.addEventListener("resize", () => {
      if (S.screen === "crop") schedulePaint();
      if (!$("#dlgSettings").hidden) drawNotePrev();
      if (!$("#dlgColor").hidden) drawColorPrev();
    });
    // Ctrl+V: 복사한 사진을 노트 사진으로 (사진 고르기·맞추기 창에서)
    window.addEventListener("paste", (e) => {
      if (S.screen !== "nimg" && S.screen !== "crop") return;
      const items = Array.from((e.clipboardData && e.clipboardData.items) || []);
      const it = items.find((x) => x.kind === "file" && /^image\//.test(x.type));
      if (!it) { toast("붙여 넣은 것에 사진이 없어요. 사진을 복사한 뒤 Ctrl+V 를 눌러 주세요"); return; }
      e.preventDefault();
      nimgFromFile(it.getAsFile());
    });
    // 노트 다시 만들기 창
    $("#btnRemake").onclick = openRemake;
    $("#rmClose").onclick = closeRemake;
    $("#rmCancel").onclick = closeRemake;
    $("#rmApply").onclick = () => remakeGo(false);
    $("#rmReset").onclick = () => remakeGo(true);
    // 배경 영상 창
    $("#btnVideo").onclick = openVideoDlg;
    $("#vClose").onclick = closeVideoDlg;
    $("#vShow").onchange = () => videoOp(() => BE.setVideoOptions(vdId, { off: !$("#vShow").checked }));
    $("#vOff").oninput = () => { $("#vOffV").textContent = fmtOff($("#vOff").value); };
    $("#vOff").onchange = () => videoOp(() => BE.setVideoOptions(vdId, { offset: Math.round(+$("#vOff").value * 100) / 100 }));
    $("#vOffZero").onclick = () => { $("#vOff").value = 0; videoOp(() => BE.setVideoOptions(vdId, { offset: 0 })); };
    $("#vTest").onclick = previewSync;
    $("#vPick").onclick = () => $("#vFile").click();
    $("#vFile").onchange = () => {
      const f = $("#vFile").files[0];
      $("#vFile").value = "";
      if (f) videoOp(() => BE.setVideoFile(vdId, f));
    };
    if ($("#vLinkGo")) {
      $("#vLinkGo").onclick = () => {
        const u = $("#vLink").value.trim();
        if (!/^https?:\/\/\S+$/i.test(u)) { toast("https:// 로 시작하는 영상 주소를 넣어 주세요"); return; }
        $("#vLink").value = "";
        videoOp(() => BE.setVideoLink(vdId, u));
      };
    }
    $("#vReset").onclick = () => videoOp(() => BE.resetVideo(vdId));
    $("#hitFile").onchange = async () => {
      const f = $("#hitFile").files[0];
      $("#hitFile").value = "";
      if (!f || !fileFor) return;
      if (f.size > 60 * 1024 * 1024) { toast("파일이 너무 커요. 짧은 소리 파일을 골라 주세요"); return; }
      await saveHitFrom(await f.arrayBuffer(), fileFor, false);
    };
    $("#sKeysReset").onclick = () => {
      const all = Object.assign({}, S.settings.keys, { [String(S.settings.lanes)]: DEFAULT_KEYS[S.settings.lanes] });
      saveSettings({ keys: all }); renderSettings();
    };
    $("#sFolder").onclick = () => BE.openFolder && BE.openFolder();
    $("#sCalib").onclick = () => { if (rec) stopRec(true); $("#dlgSettings").hidden = true; openCalib(); };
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
    $("#pRetry").onclick = retryGame;
    $("#pQuit").onclick = quitGame;
    $("#rRetry").onclick = retryGame;
    $("#rBack").onclick = quitGame;
    // 다른 창으로 가면 멈춤 (자동 연주·대결은 그대로 — 대결은 모두 같이 흘러감)
    window.addEventListener("blur", () => { if (S.screen === "game" && S.game && S.play && !S.play.auto && !S.play.battle) S.game.pause(); });
    document.addEventListener("visibilitychange", () => { if (document.hidden && S.screen === "game" && S.game && S.play && !S.play.auto && !S.play.battle) S.game.pause(); });
    // 끌어다 놓기
    let dragN = 0;
    window.addEventListener("dragenter", (e) => {
      if (S.screen !== "game" && S.screen !== "pause" && e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
        dragN++;
        $("#drop").firstElementChild.textContent = S.screen === "video" ? "여기에 놓으면 이 노래의 배경 영상으로 바꿔요"
          : S.screen === "nimg" || S.screen === "crop" ? "여기에 놓으면 노트 사진으로 써요"
          : S.screen === "mods" || S.screen === "modedit" ? "여기에 놓으면 모드를 넣어요" : "여기에 놓으면 노래를 넣어요";
        $("#drop").hidden = false;
      }
    });
    window.addEventListener("dragleave", () => { dragN = Math.max(0, dragN - 1); if (!dragN) $("#drop").hidden = true; });
    window.addEventListener("dragover", (e) => e.preventDefault());
    window.addEventListener("drop", (e) => {
      e.preventDefault();
      dragN = 0;
      $("#drop").hidden = true;
      if (S.screen === "game" || S.screen === "pause" || S.screen === "settings" || S.screen === "color" || S.screen === "remake" || S.screen === "code" || S.screen === "draw") return;
      if (S.screen === "mods" || S.screen === "modedit" || S.screen === "modask") { if (MODS && MODS.ui && MODS.ui.onDrop) MODS.ui.onDrop(Array.from(e.dataTransfer.files || [])); return; }
      if (String(S.screen).startsWith("b-")) { if (window.DudrimBattle && window.DudrimBattle.onDrop) window.DudrimBattle.onDrop(Array.from(e.dataTransfer.files || [])); return; }
      const files = Array.from(e.dataTransfer.files || []);
      if (S.screen === "nimg" || S.screen === "crop") {
        $("#niUp").classList.remove("over");
        const f = files.find((x) => /^image\//.test(x.type || "") || IMG_EXT.test(x.name || "")) || files[0];
        if (f) nimgFromFile(f); else toast("사진 파일을 끌어다 놓아 주세요");
        return;
      }
      if (S.screen === "video") { if (files[0]) videoOp(() => BE.setVideoFile(vdId, files[0])); return; }
      addFiles(files);
    });
    window.__dudrim = S;     // 시험용
    S.startPlay = startPlay;
    S.openSettings = openSettings;
    S.closeSettings = closeSettings;
    S.openVideoDlg = openVideoDlg;
    S.closeVideoDlg = closeVideoDlg;
    S.videoOp = videoOp;
    S.toast = toast;
    S.cal = CAL;
    S.renderList = renderList;
    S.loadSongs = loadSongs;
    S.BE = BE;
    S.openNimg = openNimg;
    S.nimgFromFile = nimgFromFile;
    S.pickRecent = pickRecent;
    S.cropApply = cropApply;
    S.cropRotate = cropRotate;
    S.cropNudge = cropNudge;
    S.setZoom = setZoom;
    S.CR = CR;
    S.loadNoteImg = loadNoteImg;
    S.removeNoteImg = removeNoteImg;
    S.removeSlot = removeSlot;
    S.delRecent = delRecent;
    S.renderNoteSet = renderNoteSet;
    S.nimgTarget = () => NT;
    S.mapNow = mapNow;
    S.openColor = openColor;
    S.closeColor = closeColor;
    S.colorApply = colorApply;
    S.setColor = setColor;
    S.CO = CO;
    S.setBorderMode = setBorderMode;
    S.picColors = picColors;
    S.borderFor = borderFor;
    S.setHitColorMode = setHitColorMode;
    S.hitColorFor = hitColorFor;
    S.openRemake = openRemake;
    S.closeRemake = closeRemake;
    S.remakeGo = remakeGo;
    S.RM = RM;
    S.toast = toast;
    S.esc = esc;
    S.loadSongs = loadSongs;
    // 대결 (1.5): battle.js 가 쓰는 것
    window.DudrimApp = {
      S, BE, D, DIFFS, DEFAULT_KEYS, toast, esc, fmtTime, fmtBpm, ensureAudio, loadSongs, getChart, openAdd, addFiles,
      startBattleGame, endBattleGame,
      // 노트 코드 (1.5.1): notecode.js 가 씀
      clearCharts: () => chartCache.clear(),
      setLanes: (n) => { saveSettings({ lanes: n }); chartCache.clear(); },
      // 노트 모양 그리기 (1.6.0): notedraw.js 가 씀
      saveSettings, renderNoteSet,
    };
    if ($("#btnBattle")) $("#btnBattle").onclick = () => { if (window.DudrimBattle) window.DudrimBattle.open(); };
    if (window.DudrimBattle && window.DudrimBattle.ready) window.DudrimBattle.ready();
    if (window.DudrimCode && window.DudrimCode.ready) window.DudrimCode.ready();
    if (window.DudrimDraw && window.DudrimDraw.ready) window.DudrimDraw.ready();
    loadNoteImg();           // 노트 사진은 미리 불러 둠
    if (MODS) MODS.ready(S);   // 모드 칸 · 모드의 'ready'
  }

  init();
})();
