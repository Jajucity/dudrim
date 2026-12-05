/* 두드림 대결 (1.5): 초대 코드로 최대 6명이 같은 노래·같은 노트로 점수 싸움
   - 연결은 battle-net.js (방장을 가운데 둔 별 모양 · 컴퓨터끼리 바로 · 만남 장소엔 잠근 연결 정보만)
   - 방장이 노래를 고르면 판(노트)·소리·분석 자료를 친구에게 보냄 → 모두 같은 노트 · 끝나면 받은 노래를 남기거나 지움
   - 게임 중엔 1초에 10번 점수·판정을 주고받아 친구들의 작은 노트 창을 그림 (0.4초 늦게 보여 줘서 판정이 도착한 뒤라 정확)
   - 방해 공격(방장이 켜고 끔): 맞힐수록 공격 막대가 차고, 다 차면 앞서는 친구에게 커튼·빨라지기·흔들기 */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const APP = () => window.DudrimApp;
  const NET = () => window.DudrimNet;
  const S = () => (window.DudrimApp ? window.DudrimApp.S : {});
  const cls = document.body.classList;
  const ED = cls.contains("site") ? "site" : cls.contains("friend") ? "friend" : "pc";
  const ED_NAME = { pc: "내 PC 판", site: "사이트", friend: "PC 프로그램" };
  const COLORS = ["#ff8a6b", "#5ee7c8", "#b79cff", "#ffd166", "#78f0ff", "#ff9ad5"];
  const JCODE = { perfect: 1, good: 2, ok: 3, miss: 4 };
  const JCOL = ["", "#78f0ff", "#8effa9", "#ffd479", "#ff6f8d"];
  const DIFF_NAME = { easy: "쉬움", normal: "보통", hard: "어려움", expert: "매우 어려움" };
  const ATK = {
    curtain: { name: "커튼", desc: "노트 길 가운데가 가려져요", color: "#b79cff" },
    speed: { name: "빨라지기", desc: "노트가 빨리 내려와요", color: "#ff8a6b" },
    wobble: { name: "흔들기", desc: "노트 창이 흔들려요", color: "#ffd166" },
  };
  const ATK_KINDS = Object.keys(ATK);
  const WARN = 1.3, DUR = 4.5;              // 공격: 경고(초) → 효과(초)
  const MINI_DELAY = 0.4, MINI_T = 1.5;     // 친구 노트 창: 늦게 보여 주는 초 · 위에서 판정선까지 걸리는 초
  const START_LEAD = 3800;                  // 방장이 '시작'을 누르고 노래가 나오기까지(ms): 준비 → 3 · 2 · 1
  const SITE = "https://jajucity.github.io/dudrim/";
  const NICK_KEY = "dudrim.battle.name";
  const MAGIC = 0x44444231;                 // 노래 꾸러미 머리표 'DDB1'

  const B = {
    room: null, role: null, me: null, code: "", hostId: null, busy: false,
    phase: "out",               // 방의 때: out · lobby · game (방장이 정해서 알림)
    view: "out",                // 내 화면: out · lobby · game · result
    players: new Map(),         // id → { id, name, ed, ver, mods, color, host, have, recv, view, rtt }
    order: [],                  // 들어온 차례
    song: null,                 // 방 노래 { key, title, artist, dur, bpm, lanes, size, levels, counts, opts, from }
    diff: "normal",
    opts: { atk: true },
    pack: null,                 // 지금 방 노래 꾸러미 { key, meta, chart, A, audio, buf, mine, songId, blob }
    lastPack: null,             // 지난 판에 한 노래 (받은 사람이 남기기·지우기를 고름)
    keep: null,                 // 남기기 상태: null · busy · done · dup · dropped
    recv: null,                 // 받는 중 { key, f, dec }
    round: 0,
    rd: null,                   // 이번 판
    pickId: null, preparing: null, pickT: 0, roomT: 0, roomLast: 0, tick: 0, syncT: 0, syncing: false,
  };

  // ── 작은 도우미 ──
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function toast(m, ms) { const A = APP(); if (A) A.toast(m, ms); }
  const VER = () => (window.DudrimMods && window.DudrimMods.VERSION) || "";
  const modCount = () => ((window.DudrimMods && window.DudrimMods.active) || []).length;
  function fmtTime(s) { s = Math.round(s || 0); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }
  function fmtBytes(n) { return n > 1e9 ? (n / 1e9).toFixed(1) + "GB" : n > 1e6 ? Math.round(n / 1e6) + "MB" : Math.max(1, Math.round(n / 1e3)) + "KB"; }
  function cleanName(s) { return String(s || "").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 12); }
  function randomName() {
    const a = ["빠른", "신난", "용감한", "졸린", "반짝이는", "씩씩한", "느긋한", "수줍은", "배고픈", "춤추는"];
    const b = ["고양이", "여우", "토끼", "펭귄", "수달", "곰", "판다", "다람쥐", "부엉이", "고래"];
    const r = crypto.getRandomValues(new Uint8Array(2));
    return a[r[0] % a.length] + " " + b[r[1] % b.length];
  }
  function myName() {
    let n = "";
    try { n = cleanName(localStorage.getItem(NICK_KEY)); } catch (e) { /* 없음 */ }
    if (!n) { n = randomName(); try { localStorage.setItem(NICK_KEY, n); } catch (e) { /* 없음 */ } }
    return n;
  }
  async function sha(buf) {
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
    return Array.from(h.slice(0, 10), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  function sniff(ab) {
    const u = new Uint8Array(ab, 0, Math.min(12, ab.byteLength));
    const s = (a, b) => String.fromCharCode.apply(null, Array.from(u.slice(a, b)));
    if (s(0, 4) === "fLaC") return "audio/flac";
    if (s(0, 4) === "OggS") return "audio/ogg";
    if (s(0, 4) === "RIFF") return "audio/wav";
    if (s(4, 8) === "ftyp") return "audio/mp4";
    if (u[0] === 0x1a && u[1] === 0x45 && u[2] === 0xdf) return "audio/webm";
    return "audio/mpeg";
  }
  const extOf = (mime) => ({ "audio/flac": ".flac", "audio/ogg": ".ogg", "audio/wav": ".wav", "audio/mp4": ".m4a", "audio/webm": ".webm" }[mime] || ".mp3");
  function levelsOf(chart) { const lv = {}, cnt = {}; for (const k in chart.charts) { lv[k] = chart.charts[k].level; cnt[k] = chart.charts[k].count; } return { lv, cnt }; }
  function palette(lanes) { const D = window.Dudrim; return (D && D.PALETTE && (D.PALETTE[lanes] || D.PALETTE[4])) || COLORS; }
  function freePack(pk) { if (pk) { pk.audio = null; pk.buf = null; pk.blob = null; } }

  // ── 창 열고 닫기 ──
  function open() {
    if (!NET()) { toast("대결 기능을 불러오지 못했어요"); return; }
    if (B.view === "result") { $("#bResult").hidden = false; S().screen = "b-result"; return; }
    $("#dlgBattle").hidden = false;
    B.view = B.room ? "lobby" : "out";
    S().screen = B.room ? "b-lobby" : "b-out";
    if (!B.room) { $("#bNick").value = myName(); }
    render();
    if (!B.room) setTimeout(() => { const c = $("#bCode"); (c.value ? $("#bJoin") : $("#bCreate")).focus(); }, 30);
  }
  function close() {
    if (B.busy) B.abort = true;       // 연결하는 중에 닫으면: 이어지는 대로 바로 나감
    if (B.room) {
      if (!confirm(B.role === "host" ? "방을 닫을까요? 들어온 친구들도 모두 나가게 돼요." : "방에서 나갈까요?")) return;
      leaveRoom();
    }
    $("#dlgBattle").hidden = true;
    B.view = "out";
    S().screen = "home";
  }
  function setOutMsg(m, bad) {
    const el = $("#bOutMsg");
    if (!el) return;
    el.textContent = m || "";
    el.classList.toggle("bad", !!bad);
  }

  // ── 방 만들기 · 들어가기 ──
  async function create() {
    if (B.room || B.busy) return;
    saveNick();
    APP().ensureAudio();      // 누른 김에 소리 장치를 켜 둠 (시작은 친구 신호로 되어서 그때는 못 켤 수 있음)
    B.busy = true;
    renderOutBusy();
    setOutMsg("방을 만드는 중… (만남 장소에 연결하는 중)");
    B.abort = false;
    try {
      const R = await NET().host();
      if (B.abort) { B.abort = false; R.close(true); setOutMsg(""); return; }
      setupRoom(R, "host");
      addPlayer(R.me, { name: myName(), ed: ED, ver: VER(), mods: modCount(), host: true, view: "lobby" });
      B.phase = "lobby";
      B.view = "lobby";
      S().screen = "b-lobby";
      setOutMsg("");
      render();
      renderPick();
      toast("방을 만들었어요. 초대 코드 " + R.code + " 를 친구에게 알려 주세요", 6000);
    } catch (e) {
      setOutMsg(e.message || "방을 만들지 못했어요", true);
    } finally { B.busy = false; renderOutBusy(); }
  }
  async function join() {
    if (B.room || B.busy) return;
    saveNick();
    const code = NET().cleanCode($("#bCode").value);
    if (!code) { setOutMsg("초대 코드는 숫자·영어 6글자예요. 다시 확인해 주세요. (0·O·1·I·L 은 안 써요)", true); return; }
    APP().ensureAudio();
    B.busy = true;
    renderOutBusy();
    setOutMsg("만남 장소에 연결하는 중…");
    B.abort = false;
    try {
      const R = await NET().join(code, { onStatus: (s) => setOutMsg(s) });
      if (B.abort) { B.abort = false; R.close(true); setOutMsg(""); return; }
      setupRoom(R, "guest");
      B.hostId = R.hostId;
      R.send(null, { t: "hello", name: myName(), ed: ED, ver: VER(), mods: modCount(), rtt: Math.round(R.rtt || 0) });
      B.phase = "lobby";
      B.view = "lobby";
      S().screen = "b-lobby";
      setOutMsg("");
      render();
      B.syncT = setInterval(() => { if (B.view === "lobby") resync(); }, 30000);
    } catch (e) {
      setOutMsg(e.message || "들어가지 못했어요", true);
    } finally { B.busy = false; renderOutBusy(); }
  }
  function saveNick() {
    const n = cleanName($("#bNick").value) || myName();
    $("#bNick").value = n;
    try { localStorage.setItem(NICK_KEY, n); } catch (e) { /* 없음 */ }
    return n;
  }
  function onNick() {
    const n = cleanName($("#bNick").value);
    if (!n) return;
    try { localStorage.setItem(NICK_KEY, n); } catch (e) { /* 없음 */ }
    if (!B.room) return;
    if (B.role === "guest") B.room.send(null, { t: "name", name: n });
    else { const me = B.players.get(B.me); if (me) { me.name = n; sendRoom(); } }
  }
  async function resync() {
    if (!B.room || B.role !== "guest" || B.syncing) return;
    B.syncing = true;
    try { await B.room.syncClock(); } catch (e) { /* 다음에 */ }
    B.syncing = false;
  }

  function setupRoom(R, role) {
    B.room = R; B.role = role; B.me = R.me; B.code = R.code;
    R.on("msg", (id, m) => { try { if (role === "host") hostMsg(id, m); else guestMsg(m); } catch (e) { console.error(e); } });
    R.on("blob", (id, h, blob) => onBlob(h, blob));
    R.on("progress", (id, h, f) => {
      if (role !== "guest" || !h || h.kind !== "song") return;
      B.recv = { key: h.key, f };
      renderSong();
    });
    R.on("close", (why) => onClosed(why));
    if (role === "host") R.on("leave", (id, why) => onLeave(id, why));
  }
  function addPlayer(id, o) {
    const used = new Set([...B.players.values()].map((p) => p.color));
    const color = COLORS.find((c) => !used.has(c)) || COLORS[B.order.length % COLORS.length];
    B.players.set(id, Object.assign({ id, color, have: null, recv: 0, view: "lobby", rtt: 0 }, o));
    if (!B.order.includes(id)) B.order.push(id);
  }
  // 이름이 같으면 뒤에 (2)
  function dispName(id) {
    const p = B.players.get(id);
    if (!p) return "";
    let k = 0;
    for (const x of B.order) { const q = B.players.get(x); if (!q) continue; if (q.name === p.name) k++; if (x === id) break; }
    return k > 1 ? `${p.name} (${k})` : p.name;
  }

  // ── 방장: 친구가 보낸 글 ──
  function hostMsg(id, m) {
    const p = B.players.get(id);
    if (m.t === "hello") {
      if (p) return;
      const ed = ["pc", "site", "friend"].includes(m.ed) ? m.ed : "site";
      addPlayer(id, { name: cleanName(m.name) || "친구", ed, ver: String(m.ver || "").slice(0, 12), mods: Math.max(0, m.mods | 0), host: false,
        view: B.phase === "lobby" ? "lobby" : "wait", rtt: Math.max(0, m.rtt | 0) });
      toast(dispName(id) + " 님이 들어왔어요");
      sendRoom(true);
      if (B.pack && B.pack.mine) sendPack(id);
      return;
    }
    if (!p) return;
    if (m.t === "name") { p.name = cleanName(m.name) || p.name; sendRoom(); }
    else if (m.t === "have") { if (B.pack && m.key === B.pack.key) { p.have = m.key; p.recv = 1; } sendRoom(true); }
    else if (m.t === "bad") { p.have = null; p.recv = 0; toast(dispName(id) + " 님 컴퓨터에서 노래를 열지 못했어요"); sendRoom(true); }
    else if (m.t === "drop") { if (p.have === m.key) { p.have = null; p.recv = 0; } sendRoom(true); }
    else if (m.t === "view") {
      if (p.view === "wait" && B.phase !== "lobby") return;
      p.view = m.v === "result" ? "result" : "lobby";
      if (p.view === "lobby") sendPack(id);
      sendRoom(true);
    } else if (m.t === "st") onSt(id, m);
    else if (m.t === "atk") onAtkReq(id, m);
    else if (m.t === "fin") { const rd = B.rd; if (rd && m.r === rd.round) hostFin(id, cleanRes(m.res), !!m.quit); }
  }
  // 방 모습을 모두에게 (짧은 시간에 여러 번 바뀌면 한 번만)
  function snapshot() {
    return {
      t: "room", code: B.code, phase: B.phase, round: B.round, diff: B.diff, opts: B.opts, song: B.song,
      players: B.order.filter((id) => B.players.has(id)).map((id) => {
        const p = B.players.get(id);
        return { id, name: dispName(id), ed: p.ed, mods: p.mods, color: p.color, host: !!p.host, have: p.have || null, recv: Math.round((p.recv || 0) * 100) / 100, view: p.view };
      }),
    };
  }
  function sendRoom(now) {
    if (B.role !== "host" || !B.room) return;
    clearTimeout(B.roomT);
    const go = () => { B.roomLast = performance.now(); if (B.room) B.room.broadcast(snapshot()); render(); };
    const wait = now ? 60 : Math.max(60, 400 - (performance.now() - B.roomLast));
    B.roomT = setTimeout(go, wait);
  }

  // ── 친구: 방장이 보낸 글 ──
  function guestMsg(m) {
    if (m.t === "room") applyRoom(m);
    else if (m.t === "start") beginRound(m);
    else if (m.t === "sts") onSts(m);
    else if (m.t === "atk") onAtk(m);
    else if (m.t === "fin") onFinMsg(m);
    else if (m.t === "end") onEndMsg(m);
  }
  function applyRoom(m) {
    const oldKey = B.song && B.song.key;
    B.players = new Map((m.players || []).map((p) => [p.id, Object.assign({}, p, { name: cleanName(p.name) || "친구" })]));
    B.order = (m.players || []).map((p) => p.id);
    B.song = m.song || null;
    B.diff = DIFF_NAME[m.diff] ? m.diff : "normal";
    B.opts = m.opts || { atk: true };
    B.phase = m.phase || "lobby";
    B.round = m.round | 0;
    if (B.song && B.song.key !== oldKey) resync();     // 새 노래 = 곧 시작 → 시계를 다시 맞춰 둠
    render();
  }

  // ── 방장: 노래 고르기 → 꾸러미 만들어 보내기 ──
  function pickSong(id) {
    if (B.role !== "host" || B.phase === "game") return;
    B.pickId = id;
    renderPick();
    clearTimeout(B.pickT);
    B.pickT = setTimeout(() => usePick(id), 450);      // 이것저것 눌러 보는 동안은 안 보냄
  }
  async function usePick(id) {
    if (B.role !== "host" || B.pickId !== id || !B.room) return;
    if (B.pack && B.pack.songId === id && B.pack.lanes === S().settings.lanes) return;
    const s = S().songs.find((x) => x.id === id);
    if (!s) return;
    B.preparing = id;
    renderSong();
    try {
      const pk = await makePack(s);
      if (B.pickId !== id || !B.room) return;
      if (B.room.cancelBlobs) B.room.cancelBlobs((h) => h.kind === "song" && h.key !== pk.key);    // 보내던 옛 노래는 그만
      if (B.pack && B.pack !== B.lastPack) freePack(B.pack);
      B.pack = pk;
      const L = levelsOf(pk.chart);
      B.song = { key: pk.key, title: pk.meta.title, artist: pk.meta.artist, dur: pk.meta.dur, bpm: pk.meta.bpm, lanes: pk.meta.lanes, size: pk.blob.size,
        levels: L.lv, counts: L.cnt, opts: !!(pk.meta.chartOpts && pk.meta.chartOpts.seed), fx: (pk.meta.chartOpts && pk.meta.chartOpts.fx) || "none", from: myName() };
      if (!pk.chart.charts[B.diff]) B.diff = "normal";
      for (const p of B.players.values()) { if (p.host) { p.have = pk.key; p.recv = 1; } else { p.have = null; p.recv = 0; p.sending = null; } }
      sendRoom(true);
      for (const p of B.players.values()) if (!p.host && p.view === "lobby") sendPack(p.id);
    } catch (e) {
      toast("노래를 준비하지 못했어요: " + (e.message || e), 6000);
    } finally {
      if (B.preparing === id) B.preparing = null;
      render();
    }
  }
  async function makePack(s) {
    const A = APP(), lanes = A.S.settings.lanes;
    const [ch, audio, an] = await Promise.all([A.BE.getChart(s.id, lanes), A.BE.getAudio(s.id),
      A.BE.getAnalysis ? A.BE.getAnalysis(s.id).catch(() => null) : Promise.resolve(null)]);
    const meta = { title: s.title, artist: s.artist || "", dur: s.dur, bpm: s.bpm, gain: (ch.info && ch.info.gain) || 1, lanes, chartOpts: s.chartOpts || null, mime: sniff(audio) };
    const json = new TextEncoder().encode(JSON.stringify({ v: 1, meta, chart: ch.chart, A: an }));
    const head = new Uint8Array(8);
    const dv = new DataView(head.buffer);
    dv.setUint32(0, MAGIC);
    dv.setUint32(4, json.length, true);
    const blob = new Blob([head, json, audio]);
    const key = await sha(await blob.slice(8).arrayBuffer());
    const buf = await A.ensureAudio().decodeAudioData(audio.slice(0));
    return { key, meta, chart: ch.chart, A: an, audio, buf, mine: true, songId: s.id, lanes, blob };
  }
  function sendPack(id) {
    const pk = B.pack, p = B.players.get(id);
    if (!B.room || !pk || !pk.mine || !p || p.host || p.have === pk.key || p.sending === pk.key) return;
    p.sending = pk.key;
    p.recv = 0;
    B.room.sendBlob(id, { kind: "song", key: pk.key }, pk.blob, (f) => { if (B.pack === pk && p.have !== pk.key) { p.recv = Math.min(0.99, f); sendRoom(); } })
      .catch((e) => { if (e && e.code !== "cancel" && B.players.has(id)) p.recv = 0; })
      .finally(() => { if (p.sending === pk.key) p.sending = null; sendRoom(); });
  }

  // ── 친구: 노래 꾸러미 받기 ──
  async function onBlob(h, blob) {
    if (B.role !== "guest" || !h || h.kind !== "song") return;
    B.recv = { key: h.key, f: 1, dec: true };
    renderSong();
    try {
      const pk = await openPack(blob);
      if (pk.key !== h.key) throw new Error("받은 노래가 깨졌어요");
      if (B.pack && B.pack !== B.lastPack) freePack(B.pack);
      B.pack = pk;
      if (B.recv && B.recv.key === h.key) B.recv = null;
      if (B.room) B.room.send(null, { t: "have", key: pk.key });
    } catch (e) {
      if (B.recv && B.recv.key === h.key) B.recv = null;
      toast("받은 노래를 열지 못했어요: " + (e.message || e), 6000);
      if (B.room) B.room.send(null, { t: "bad", key: h.key });
    }
    render();
  }
  async function openPack(blob) {
    const ab = await blob.arrayBuffer();
    const dv = new DataView(ab);
    if (ab.byteLength < 8 || dv.getUint32(0) !== MAGIC) throw new Error("모양이 달라요");
    const n = dv.getUint32(4, true);
    if (8 + n > ab.byteLength) throw new Error("모자라요");
    const body = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 8, n)));
    if (!body || !body.meta || !body.chart || !body.chart.charts) throw new Error("판이 없어요");
    const key = await sha(ab.slice(8));
    const audio = ab.slice(8 + n);
    const buf = await APP().ensureAudio().decodeAudioData(audio.slice(0));
    const meta = body.meta;
    meta.lanes = [4, 5, 6, 7].includes(meta.lanes) ? meta.lanes : (body.chart.lanes || 4);
    return { key, meta, chart: body.chart, A: body.A || null, audio, buf, mine: false, lanes: meta.lanes };
  }

  // ── 시작 ──
  function readyState() {
    if (B.role !== "host") return { ok: false, why: "" };
    if (B.phase === "game") return { ok: false, why: "대결 중이에요" };
    if (B.preparing) return { ok: false, why: "노래 준비 중…" };
    if (!B.pack || !B.song) return { ok: false, why: "노래를 골라 주세요" };
    const ps = B.order.map((id) => B.players.get(id)).filter(Boolean);
    if (ps.length < 2) return { ok: false, why: "친구가 들어오면 시작할 수 있어요" };
    const notHave = ps.filter((p) => p.have !== B.pack.key);
    if (notHave.length) return { ok: false, why: notHave.map((p) => dispName(p.id)).join(", ") + " 님이 노래 받는 중" };
    const away = ps.filter((p) => p.view !== "lobby");
    if (away.length) return { ok: false, why: away.map((p) => dispName(p.id)).join(", ") + " 님이 " + (away[0].view === "result" ? "결과를 보는 중" : "기다리는 중") };
    return { ok: true, why: "" };
  }
  function startRound() {
    const chk = readyState();
    if (!chk.ok) { if (chk.why) toast(chk.why); return; }
    B.round++;
    const roster = B.order.filter((id) => B.players.has(id)).map((id) => { const p = B.players.get(id); return { id, name: dispName(id), color: p.color, mods: p.mods }; });
    const m = { t: "start", round: B.round, key: B.pack.key, diff: B.diff, at: B.room.hostNow() + START_LEAD, atk: !!B.opts.atk, roster };
    B.phase = "game";
    for (const p of B.players.values()) p.view = "game";
    B.room.broadcast(m);
    sendRoom(true);
    beginRound(m);
  }
  async function beginRound(m) {
    const pk = B.pack;
    if (B.view === "game") return;
    if (!pk || pk.key !== m.key || !pk.buf) {
      toast("노래를 다 받지 못해서 이번 판에는 못 들어갔어요", 6000);
      if (B.room && B.role === "guest") B.room.send(null, { t: "fin", r: m.round, quit: true, res: null });
      return;
    }
    const c = pk.chart.charts[m.diff];
    if (!c) { toast("이 난이도의 판이 없어요"); return; }
    // 지난 판 노래를 안 남겼으면 이제 지움 (남기기는 판이 끝난 뒤 · 다음 판이 시작하면 지워짐)
    if (B.lastPack && B.lastPack !== pk) freePack(B.lastPack);
    B.lastPack = pk;
    B.keep = null;
    const notes = c.notes;
    const n = notes.length;
    const ord = Array.from({ length: n }, (_, i) => i).sort((a, b) => notes[a][0] - notes[b][0]);
    const ts = Float64Array.from(ord, (i) => notes[i][0]);
    let maxHold = 0, tails = 0;
    for (const x of notes) if (x[2]) { tails++; maxHold = Math.max(maxHold, x[2] - x[0]); }
    const rd = B.rd = {
      round: m.round, key: m.key, diff: m.diff, at: m.at, localAt: B.room ? B.room.toLocal(m.at) : performance.now() + START_LEAD,
      atk: !!m.atk, c, notes, n, ord, ts, maxHold: Math.min(10, maxHold), lanes: pk.lanes, title: pk.meta.title, artist: pk.meta.artist,
      // 공격 막대: 완벽 3·좋음 2·아쉬움 1 (긴 노트 끝 완벽 +1) → 모두 완벽이면 한 곡에 6번쯤 공격
      roster: m.roster.map((r) => r.id), rp: new Map(), pend: new Map(), gauge: 0, gaugeMax: Math.max(30, Math.round((n + tails) * 0.5)),
      fx: [], shots: [], ev: [], atkN: 0, fin: false, ended: false, gaugeFlash: 0, lay: null, closedMsg: "",
      from: (B.song && B.song.from) || hostNameOf() || "",
    };
    for (const r of m.roster) {
      rd.rp.set(r.id, { id: r.id, name: cleanName(r.name) || "친구", color: r.color || COLORS[0], mods: r.mods | 0, s: 0, c: 0, mc: 0, j: 0, a: 1,
        jd: new Int8Array(n), td: new Int8Array(n), fin: false, quit: false, gone: false, res: null, sent: 0, got: 0, hitAt: 0, fxUntil: 0 });
      rd.pend.set(r.id, []);
    }
    B.view = "game";
    $("#dlgBattle").hidden = true;
    $("#bResult").hidden = true;
    $("#bQuit").hidden = true;
    try {
      const ok = await APP().startBattleGame({
        title: pk.meta.title, chart: pk.chart, diff: m.diff, buf: pk.buf, gain: pk.meta.gain, lanes: pk.lanes,
        fx: (pk.meta.chartOpts && pk.meta.chartOpts.fx) || "none",          // 노트 효과 (1.6.0): 방장 판 그대로 → 모두 같은 효과
        lead: () => (rd.localAt - performance.now()) / 1000,
        onEnd: (res) => myEnd(res, false), onEsc: askQuit, onJudge, onDraw,
      });
      if (!ok) throw new Error("다른 게임이 돌고 있어요");
    } catch (e) {
      toast("대결을 시작하지 못했어요: " + (e.message || e), 6000);
      myEnd(null, true);
      return;
    }
    clearInterval(B.tick);
    B.tick = setInterval(tick, 100);
  }

  // ── 게임 중 ──
  function onJudge(key, i, tail) {
    const rd = B.rd;
    if (!rd || rd.fin) return;
    const code = JCODE[key] || 4;
    if (i >= 0 && i < rd.n) {
      rd.ev.push(tail ? -(i + 1) : i, code);
      const me = rd.rp.get(B.me);
      if (me) (tail ? me.td : me.jd)[i] = code;
    }
    if (rd.atk) {
      rd.gauge += tail ? (code === 1 ? 1 : 0) : (code === 1 ? 3 : code === 2 ? 2 : code === 3 ? 1 : 0);
      if (rd.gauge >= rd.gaugeMax) { rd.gauge = 0; fireAttack(); }
    }
  }
  function myNumbers(rd) {
    const me = rd.rp.get(B.me), g = S().game;
    if (me && g && !rd.fin) { me.s = g.score(); me.c = g.combo; me.mc = g.maxCombo; me.j = g.judged; me.a = g.acc(); }
    return me;
  }
  function tick() {
    const rd = B.rd;
    if (!rd || !B.room) return;
    if (B.role === "guest") {
      if (rd.fin) return;
      const me = myNumbers(rd);
      const ev = rd.ev;
      rd.ev = [];
      if (me) B.room.send(null, { t: "st", r: rd.round, s: me.s, c: me.c, mc: me.mc, j: me.j, a: Math.round(me.a * 1e4), ev });
      return;
    }
    // 방장: 내 점수를 넣고 모두의 점수를 모두에게 (내가 먼저 끝나도 판이 끝날 때까지 계속 전함)
    if (!rd.fin) {
      myNumbers(rd);
      const ev = rd.ev;
      rd.ev = [];
      if (ev.length) { const pe = rd.pend.get(B.me); if (pe) for (const x of ev) pe.push(x); }
    }
    if (rd.ended) return;
    const a = {};
    for (const [id, p] of rd.rp) {
      if (p.gone) continue;
      const pe = rd.pend.get(id) || [];
      a[id] = { s: p.s, c: p.c, mc: p.mc, j: p.j, a: Math.round(p.a * 1e4), ev: pe };
      rd.pend.set(id, []);
    }
    B.room.broadcast({ t: "sts", r: rd.round, a });
  }
  function applyEv(p, ev, rd) {
    if (!Array.isArray(ev)) return;
    for (let k = 0; k + 1 < ev.length; k += 2) {
      let i = ev[k] | 0;
      const code = ev[k + 1] | 0;
      if (code < 1 || code > 4) continue;
      if (i < 0) { i = -i - 1; if (i < rd.n) p.td[i] = code; } else if (i < rd.n) p.jd[i] = code;
    }
  }
  function setNums(p, x) { p.s = Math.max(0, x.s | 0); p.c = Math.max(0, x.c | 0); p.mc = Math.max(0, x.mc | 0); p.j = Math.max(0, x.j | 0); p.a = Math.max(0, Math.min(1, (x.a | 0) / 1e4)); }
  function onSt(id, m) {          // 방장: 친구의 점수·판정
    const rd = B.rd;
    if (!rd || m.r !== rd.round) return;
    const p = rd.rp.get(id);
    if (!p || p.fin) return;
    setNums(p, m);
    applyEv(p, m.ev, rd);
    const pe = rd.pend.get(id);
    if (pe && Array.isArray(m.ev)) for (const x of m.ev.slice(0, 4000)) pe.push(x);
  }
  function onSts(m) {             // 친구: 모두의 점수·판정
    const rd = B.rd;
    if (!rd || m.r !== rd.round || !m.a) return;
    for (const id in m.a) {
      if (id === B.me) continue;
      const p = rd.rp.get(id), x = m.a[id];
      if (!p || !x || p.fin) continue;
      setNums(p, x);
      applyEv(p, x.ev, rd);
    }
  }

  // ── 방해 공격 ──
  function targetOf(rd) {
    const now = performance.now();
    const cand = [...rd.rp.values()].filter((p) => p.id !== B.me && !p.fin && !p.gone && !p.quit).sort((a, b) => b.s - a.s);
    if (!cand.length) return null;
    // 앞서는 친구부터 · 이미 공격받는 중이면 그다음 사람 (한 사람만 몰매 맞지 않게)
    return (cand.find((p) => p.fxUntil < now) || cand[0]).id;
  }
  function fireAttack() {
    const rd = B.rd;
    if (!rd || !rd.atk || !B.room) return;
    const to = targetOf(rd);
    if (!to) return;
    const k = ATK_KINDS[crypto.getRandomValues(new Uint8Array(1))[0] % ATK_KINDS.length];
    rd.gaugeFlash = performance.now();
    if (B.role === "host") hostAttack(B.me, to, k);
    else B.room.send(null, { t: "atk", r: rd.round, to, k });
  }
  function onAtkReq(id, m) {      // 방장: 친구가 쏜 공격 → 확인하고 모두에게
    const rd = B.rd;
    if (!rd || m.r !== rd.round || !rd.atk || !ATK[m.k] || m.to === id || !rd.rp.has(id)) return;
    hostAttack(id, m.to, m.k);
  }
  function hostAttack(from, to, k) {
    const rd = B.rd;
    const t = rd && rd.rp.get(to), f = rd && rd.rp.get(from);
    if (!t || t.fin || t.gone || !f) return;
    const p = performance.now();
    if (f.lastAtk && p - f.lastAtk < 3000) return;      // 한 사람이 너무 자주 쏘지 못하게 (3초에 한 번)
    f.lastAtk = p;
    const msg = { t: "atk", r: rd.round, id: ++rd.atkN, from, to, k };
    if (B.room) B.room.broadcast(msg);
    onAtk(msg);
  }
  function onAtk(m) {             // 모두: 공격이 날아감 (맞는 사람은 경고 → 효과)
    const rd = B.rd;
    if (!rd || m.r !== rd.round || !ATK[m.k]) return;
    const p = performance.now();
    const f = rd.rp.get(m.from), t = rd.rp.get(m.to);
    if (f) f.sent++;
    if (t) { t.got++; t.hitAt = p + 650; t.fxUntil = p + (WARN + DUR) * 1000; t.fxK = m.k; }
    rd.shots.push({ from: m.from, to: m.to, k: m.k, t0: p });
    if (m.to === B.me && !rd.fin) rd.fx.push({ k: m.k, name: f ? f.name : "친구", w0: p, t0: p + WARN * 1000, t1: p + (WARN + DUR) * 1000 });
  }
  function effects(rd, p) {
    let speed = 0, curtain = 0, wobble = 0;
    rd.fx = rd.fx.filter((f) => p < f.t1 + 300);
    for (const f of rd.fx) {
      if (p < f.t0) continue;
      const k = Math.min(1, (p - f.t0) / 250) * Math.max(0, Math.min(1, (f.t1 - p) / 400));
      if (f.k === "speed") speed = Math.max(speed, k);
      else if (f.k === "curtain") curtain = Math.max(curtain, k);
      else wobble = Math.max(wobble, k);
    }
    return speed || curtain || wobble ? { speed: 1 + 0.65 * speed, curtain, wobble } : null;
  }

  // ── 끝 ──
  function cleanRes(r) {
    if (!r || typeof r !== "object") return null;
    const c = r.counts || {};
    return { score: Math.max(0, Math.min(1e6, r.score | 0)), acc: Math.max(0, Math.min(1, +r.acc || 0)), combo: Math.max(0, r.combo | 0),
      counts: { perfect: c.perfect | 0, good: c.good | 0, ok: c.ok | 0, miss: c.miss | 0 }, grade: String(r.grade || "").slice(0, 8),
      gradeCls: /^g-[a-es]$/.test(r.gradeCls) ? r.gradeCls : "", full: !!r.full, allperfect: !!r.allperfect, total: Math.max(0, r.total | 0) };
  }
  function myEnd(res, quit) {
    const rd = B.rd;
    if (!rd || rd.fin) return;
    const g = S().game;
    if (!res && g && g.running) { try { res = g.result(); } catch (e) { res = null; } }
    if (g && !quit) myNumbers(rd);
    const r = cleanRes(res);
    if (r && quit) { r.full = false; r.allperfect = false; }      // 그만두면 남은 노트를 안 쳤으니 풀 콤보 아님
    const ev = rd.ev;
    rd.ev = [];
    rd.fin = true;
    if (B.role !== "host" || !B.room) { clearInterval(B.tick); B.tick = 0; }     // 방장은 판이 끝날 때까지 계속 전함
    const me = rd.rp.get(B.me);
    if (B.room && B.role === "host") {
      // 방장: 끝 표시는 hostFin 이 함 (먼저 표시하면 hostFin 이 넘어가서, 방장이 가장 늦게 끝난 판이 끝나지 않았음)
      const pe = rd.pend.get(B.me);
      if (pe) for (const x of ev) pe.push(x);
      if (me && r) me.s = r.score;
      tickHostFinal();
      hostFin(B.me, r, !!quit);
    } else {
      if (me) { me.fin = true; me.quit = !!quit; me.res = r; if (r) me.s = r.score; }
      if (B.room) {
        if (me) B.room.send(null, { t: "st", r: rd.round, s: me.s, c: me.c, mc: me.mc, j: me.j, a: Math.round(me.a * 1e4), ev });
        B.room.send(null, { t: "fin", r: rd.round, res: r, quit: !!quit });
      }
    }
    $("#bQuit").hidden = true;
    APP().endBattleGame();
    showResult();
  }
  function tickHostFinal() {       // 방장이 끝날 때 남은 판정을 한 번 더 보냄
    const rd = B.rd;
    if (!rd || !B.room) return;
    const a = {};
    for (const [id, p] of rd.rp) { if (p.gone) continue; a[id] = { s: p.s, c: p.c, mc: p.mc, j: p.j, a: Math.round(p.a * 1e4), ev: rd.pend.get(id) || [] }; rd.pend.set(id, []); }
    B.room.broadcast({ t: "sts", r: rd.round, a });
  }
  function hostFin(id, res, quit) {
    const rd = B.rd;
    const p = rd && rd.rp.get(id);
    if (!p || p.fin) return;
    p.fin = true; p.quit = quit; p.res = res;
    if (res) p.s = res.score;
    const pl = B.players.get(id);
    if (pl && pl.view === "game") pl.view = "result";
    if (B.room) B.room.broadcast({ t: "fin", r: rd.round, id, res, quit });
    renderResult();
    checkEnd();
    sendRoom();
  }
  function checkEnd() {
    const rd = B.rd;
    if (!rd || rd.ended) return;
    for (const p of rd.rp.values()) if (!p.fin && !p.gone) return;
    rd.ended = true;
    clearInterval(B.tick);
    B.tick = 0;
    B.phase = "lobby";
    // 판 중간에 들어와 기다리던 친구는 이제 방에 있는 것으로
    for (const p of B.players.values()) if (p.view === "wait") { p.view = "lobby"; sendPack(p.id); }
    const rank = ranking(rd).map((p) => ({ id: p.id, sent: p.sent, got: p.got }));
    if (B.room) B.room.broadcast({ t: "end", r: rd.round, rank });
    sendRoom(true);
    renderResult();
  }
  function onFinMsg(m) {
    const rd = B.rd;
    if (!rd || m.r !== rd.round || m.id === B.me) return;
    const p = rd.rp.get(m.id);
    if (!p) return;
    p.fin = true; p.quit = !!m.quit; p.res = cleanRes(m.res);
    if (p.res) p.s = p.res.score;
    renderResult();
  }
  function onEndMsg(m) {
    const rd = B.rd;
    if (!rd || m.r !== rd.round) return;
    rd.ended = true;
    for (const x of m.rank || []) { const p = rd.rp.get(x.id); if (p) { p.sent = x.sent | 0; p.got = x.got | 0; } }
    for (const p of rd.rp.values()) if (!p.fin) { p.fin = true; p.gone = true; }
    renderResult();
  }
  function ranking(rd) {
    const st = (p) => (p.gone && !p.res ? 2 : p.quit ? 1 : 0);
    return [...rd.rp.values()].sort((a, b) => st(a) - st(b) || b.s - a.s || ((b.res && b.res.acc) || 0) - ((a.res && a.res.acc) || 0));
  }
  // 게임 중 순위: 같은 점수면 같은 순위 (처음에 모두 0점이면 모두 1위 — 예전엔 들어온 차례대로 '3위 / 3명' 처럼 보였음)
  function rankMap(rank) {
    const m = new Map();
    let prev = null, r = 0;
    rank.forEach((x, i) => {
      const k = (x.gone && !x.res ? 2 : x.quit ? 1 : 0) + ":" + x.s;
      if (k !== prev) { r = i + 1; prev = k; }
      m.set(x.id, r);
    });
    return m;
  }

  // ── 그만하기 묻기 (게임은 계속 흘러감) ──
  function askQuit() {
    const rd = B.rd;
    if (!rd || rd.fin) return;
    if (!$("#bQuit").hidden) { closeQuit(); return; }
    $("#bQuit").hidden = false;
    const g = S().game;
    if (g) g.inputOff = true;
    S().screen = "b-quit";
  }
  function closeQuit() {
    $("#bQuit").hidden = true;
    const g = S().game;
    if (g) {
      g.inputOff = false;
      for (let l = 0; l < (g.lanes || 0); l++) if (g.pressed[l]) { g.pressed[l] = false; try { g.release(l, g.now()); } catch (e) { /* 없음 */ } }
    }
    if (B.rd && !B.rd.fin) { S().screen = "game"; const st = $("#stage"); if (st) st.focus({ preventScroll: true }); }
  }
  function doQuit() { $("#bQuit").hidden = true; myEnd(null, true); }

  // ── 방장: 친구가 나감 · 친구: 방이 닫힘 ──
  function onLeave(id, why) {
    if (!B.players.has(id)) return;           // 인사(hello) 전에 끊긴 연결
    const name = dispName(id) || "친구";
    B.players.delete(id);
    B.order = B.order.filter((x) => x !== id);
    const rd = B.rd;
    if (rd && rd.rp.has(id) && !rd.ended) {
      const q = rd.rp.get(id);
      if (!q.fin) {
        q.gone = true; q.fin = true; q.quit = true;
        if (B.room) B.room.broadcast({ t: "fin", r: rd.round, id, res: q.res, quit: true });
      }
      checkEnd();
    }
    toast(name + (why === "kick" ? " 님을 내보냈어요" : why === "lost" || why === "timeout" ? " 님과 연결이 끊겼어요" : " 님이 나갔어요"));
    sendRoom(true);
    renderResult();
  }
  function onClosed(why) {
    const msg = why === "kick" ? "방장이 방에서 내보냈어요" : why === "bye" ? "방장이 방을 닫았어요" : why === "me" ? "" : "방과 연결이 끊겼어요";
    const v = B.view;
    cleanupRoom();
    if (msg) toast(msg, 6000);
    if (B.rd) B.rd.closedMsg = msg;
    if (v === "game" || v === "result") { renderResult(); return; }
    B.phase = "out";
    B.view = "out";
    if (!$("#dlgBattle").hidden) { S().screen = "b-out"; setOutMsg(msg, !!msg); $("#bNick").value = myName(); }
    render();
  }
  function leaveRoom() {
    const R = B.room;
    if (R) R.close();
    cleanupRoom();
    if (B.view !== "game" && B.view !== "result") { freePack(B.lastPack); B.lastPack = null; }
    B.phase = "out";
    if (B.view === "lobby") B.view = "out";
    render();
  }
  function cleanupRoom() {
    clearInterval(B.syncT);
    clearTimeout(B.roomT);
    clearTimeout(B.pickT);
    B.room = null; B.role = null; B.hostId = null; B.recv = null; B.preparing = null; B.pickId = null;
    B.players.clear();
    B.order = [];
    B.song = null;
    if (B.pack && B.pack !== B.lastPack) freePack(B.pack);
    B.pack = null;
  }
  function kick(id) {
    if (B.role !== "host" || !B.room) return;
    if (!confirm(dispName(id) + " 님을 방에서 내보낼까요?")) return;
    B.room.kick(id);
  }

  // ── 결과 ──
  function showResult() {
    B.view = "result";
    $("#dlgBattle").hidden = true;
    $("#bResult").hidden = false;
    S().screen = "b-result";
    if (B.room && B.role === "guest") B.room.send(null, { t: "view", v: "result" });
    renderResult();
    // 다른 사람이 아직 하는 중이면 점수가 바뀌는 대로 보여 줌
    clearInterval(B.resT);
    B.resT = setInterval(() => {
      if (B.view !== "result" || $("#bResult").hidden) { clearInterval(B.resT); return; }
      if (B.rd && !B.rd.ended) renderResult();
    }, 500);
    setTimeout(() => { const b = $("#brBack"); if (b && !$("#bResult").hidden) b.focus(); }, 50);
  }
  function backToLobby() {
    $("#bResult").hidden = true;
    if (!B.room) {
      if (B.lastPack && B.keep !== "busy") { freePack(B.lastPack); B.lastPack = null; }
      B.view = "out";
      B.phase = "out";
      $("#dlgBattle").hidden = false;
      S().screen = "b-out";
      $("#bNick").value = myName();
      setOutMsg(B.rd && B.rd.closedMsg ? B.rd.closedMsg : "", false);
      render();
      return;
    }
    B.view = "lobby";
    if (B.role === "guest") B.room.send(null, { t: "view", v: "lobby" });
    else { const me = B.players.get(B.me); if (me) me.view = "lobby"; sendRoom(true); }
    $("#dlgBattle").hidden = false;
    S().screen = "b-lobby";
    render();
    renderPick();
  }
  function leaveFromResult() {
    if (B.room && !confirm(B.role === "host" ? "방을 닫을까요? 들어온 친구들도 모두 나가게 돼요." : "방에서 나갈까요?")) return;
    if (B.room) { B.room.close(); cleanupRoom(); }
    if (B.lastPack && B.keep !== "busy") { freePack(B.lastPack); B.lastPack = null; }
    $("#bResult").hidden = true;
    B.view = "out";
    B.phase = "out";
    S().screen = "home";
    render();
  }
  async function keepSong() {
    const pk = B.lastPack;
    if (!pk || pk.mine || !pk.audio || B.keep === "busy" || B.keep === "done" || B.keep === "dup") return;
    const BE = APP().BE;
    if (!BE.importShared || !pk.A) { toast("이 노래는 남길 수 없어요 (분석 자료가 없어요)"); return; }
    B.keep = "busy";
    renderKeep();
    try {
      const r = await BE.importShared({
        title: pk.meta.title, artist: pk.meta.artist, dur: pk.meta.dur, bpm: pk.meta.bpm, gain: pk.meta.gain, chartOpts: pk.meta.chartOpts,
        A: pk.A, audio: pk.audio, mime: pk.meta.mime, name: pk.meta.title + extOf(pk.meta.mime), from: (B.rd && B.rd.key === pk.key && B.rd.from) || hostNameOf() || "",
      });
      B.keep = r && r.dup ? "dup" : "done";
      toast(B.keep === "dup" ? "이미 내 노래에 있는 노래예요" : "내 노래로 남겼어요: " + pk.meta.title, 5000);
      if (S().screen !== "game") APP().loadSongs();
    } catch (e) {
      B.keep = null;
      toast("남기지 못했어요: " + (e.message || e), 6000);
    }
    renderKeep();
  }
  function hostNameOf() {
    for (const p of B.players.values()) if (p.host) return p.name;
    const rd = B.rd;
    return rd && rd.rp.get(B.hostId) ? rd.rp.get(B.hostId).name : "";
  }
  function dropSong() {
    const pk = B.lastPack;
    if (!pk || pk.mine || B.keep === "busy") return;
    B.keep = "dropped";
    if (B.room && B.role === "guest") B.room.send(null, { t: "drop", key: pk.key });
    if (B.pack === pk) B.pack = null;
    freePack(pk);
    B.lastPack = null;
    toast("받은 노래를 지웠어요");
    renderKeep();
    render();
  }

  // ── 그리기 (게임 화면 위): 친구 노트 창 · 공격 막대 · 순위 · 경고 · 날아가는 공격 ──
  function onDraw(g, st, p, game) {
    const rd = B.rd;
    if (!rd) return;
    game.bfx = rd.fin ? null : effects(rd, p);
    const lay = layout(rd, game);
    const rank = ranking(rd);
    const rankOf = rankMap(rank);
    if (lay.boards.length) for (const b of lay.boards) drawBoard(g, b, rd, st, p, rankOf.get(b.id), game);
    else drawMiniRank(g, rd, rank, game, rankOf);
    if (rd.atk) drawGauge(g, rd, game, p);
    // 내 순위 (오른쪽 위 점수 아래)
    const myR = rankOf.get(B.me);
    if (myR) {
      g.textAlign = "right";
      g.textBaseline = "top";
      g.font = '800 18px "Malgun Gothic", sans-serif';
      g.fillStyle = myR === 1 ? "#ffe27a" : "#eef0ff";
      g.fillText(`${myR}위 / ${rd.rp.size}명`, game.W - 28, 90);
      if (rd.closedMsg) { g.font = '600 13px "Malgun Gothic", sans-serif'; g.fillStyle = "#ff9ab0"; g.fillText(rd.closedMsg, game.W - 28, 114); }
    }
    drawWarn(g, rd, game, p);
    drawShots(g, rd, lay, game, p);
  }
  function layout(rd, game) {
    const W = game.W, H = game.H, fx0 = game.fx0, fw = game.fw;
    const key = W + "x" + H + ":" + Math.round(fx0) + ":" + Math.round(fw);
    if (rd.lay && rd.lay.key === key) return rd.lay;
    const others = rd.roster.filter((id) => id !== B.me);
    const gw = rd.atk ? 40 : 0;
    const boards = [];
    const left = others.filter((_, i) => i % 2 === 0), right = others.filter((_, i) => i % 2 === 1);
    let fits = true;
    const place = (ids, x0, x1, toLeft) => {
      if (!ids.length) return;
      const avail = x1 - x0, gap = 12;
      let cols = ids.length, rows = 1;
      let bw = Math.min(158, (avail - (cols - 1) * gap) / cols);
      if (bw < 92 && ids.length > 1) { rows = 2; cols = Math.ceil(ids.length / 2); bw = Math.min(158, (avail - (cols - 1) * gap) / cols); }
      if (bw < 70) { fits = false; return; }
      const top = 132, bottom = H - 24;
      const bh = Math.min((bottom - top - (rows - 1) * 14) / rows, Math.max(190, bw * 2.7));
      if (bh < 120) { fits = false; return; }
      const totH = rows * bh + (rows - 1) * 14;
      const y0 = top + Math.max(0, (bottom - top - totH) / 2);
      ids.forEach((id, i) => {
        const r = Math.floor(i / cols), c = i % cols;
        const x = toLeft ? x1 - (c + 1) * bw - c * gap : x0 + c * (bw + gap);
        boards.push({ id, x, y: y0 + r * (bh + 14), w: bw, h: bh });
      });
    };
    place(left, 14, fx0 - 14, true);
    place(right, fx0 + fw + gw + 14, W - 14, false);
    rd.lay = { key, boards: fits ? boards : [] };
    return rd.lay;
  }
  function rrect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  function fit(g, s, w) {
    if (g.measureText(s).width <= w) return s;
    while (s.length > 1 && g.measureText(s + "…").width > w) s = s.slice(0, -1);
    return s + "…";
  }
  function lowerBound(ts, t) { let lo = 0, hi = ts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ts[m] < t) lo = m + 1; else hi = m; } return lo; }
  // 노트 효과 이름 (방 정보에 실어 보냄 · 1.5 판 방장은 없음)
  function fxLabel(fx) {
    const f = fx && fx !== "none" && ((window.Dudrim && window.Dudrim.FX_KINDS) || []).find(([k]) => k === fx);
    return f ? " · 효과 " + f[1] : "";
  }
  function drawBoard(g, b, rd, st, p, rank, game) {
    const pl = rd.rp.get(b.id);
    if (!pl) return;
    const { x, y, w, h } = b;
    const hit = pl.hitAt && p > pl.hitAt - 650 && p - pl.hitAt < 700 ? Math.max(0, 1 - Math.abs(p - pl.hitAt) / 700) : 0;
    g.save();
    g.fillStyle = "rgba(9,12,28,0.82)";
    rrect(g, x, y, w, h, 12);
    g.fill();
    g.lineWidth = hit > 0 ? 2 + 2 * hit : 1.5;
    g.strokeStyle = hit > 0 ? `rgba(255,90,120,${0.5 + 0.5 * hit})` : pl.color + "99";
    g.stroke();
    // 머리: 순위 · 이름 · 점수 · 콤보
    const medal = ["#ffe27a", "#d8def5", "#ffb27a"][rank - 1] || "#3a4270";
    g.fillStyle = medal;
    g.beginPath();
    g.arc(x + 15, y + 16, 10, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = rank <= 3 ? "#151a33" : "#eef0ff";
    g.font = '900 12px "Malgun Gothic", sans-serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(rank || "-"), x + 15, y + 16.5);
    g.textAlign = "left";
    g.fillStyle = pl.color;
    g.font = '800 13px "Malgun Gothic", sans-serif';
    g.fillText(fit(g, pl.name + (pl.mods ? " 🔧" : ""), w - 34), x + 30, y + 16.5);
    g.fillStyle = "#eef0ff";
    g.font = '700 12px "Malgun Gothic", sans-serif';
    g.fillText(String(pl.s).padStart(7, "0"), x + 9, y + 36);
    g.textAlign = "right";
    g.fillStyle = "#9aa3cc";
    g.fillText(pl.c >= 2 ? pl.c + " 콤보" : "", x + w - 9, y + 36);
    g.textAlign = "left";
    // 노트 창 (0.4초 늦게: 그 사이에 판정이 도착)
    const fx = x + 7, fy = y + 48, fwid = w - 14, fh = h - 55;
    g.beginPath();
    g.rect(fx, fy, fwid, fh);
    g.clip();
    g.fillStyle = "rgba(14,18,40,0.95)";
    g.fillRect(fx, fy, fwid, fh);
    const L = rd.lanes, lw = fwid / L, lineY = fy + fh - 14, pps = (lineY - fy) / MINI_T, vt = st - MINI_DELAY;
    // 노트 효과 (1.6.0): 친구도 같은 판·같은 효과라 내 게임의 '내려오는 자리' 를 그대로 씀
    const at = game && game.scroll ? (t) => game.scroll.at(t) : (t) => t, sv = at(vt);
    g.fillStyle = "rgba(255,255,255,0.05)";
    for (let l = 1; l < L; l++) g.fillRect(fx + l * lw - 0.5, fy, 1, fh);
    const cols = palette(L), notes = rd.notes, ord = rd.ord, nh = Math.max(4, Math.min(9, lw * 0.3));
    const k0 = lowerBound(rd.ts, vt - 0.5 - rd.maxHold), tTop = sv + MINI_T + 0.1;
    for (let k = k0; k < ord.length; k++) {
      const i = ord[k], nt = notes[i], t = nt[0], ts = at(t);
      if (ts > tTop) break;
      const lane = nt[1], end = nt[2] || 0;
      if (lane >= L) continue;
      const code = pl.jd[i], tcode = pl.td[i], col = cols[lane];
      const nx = fx + lane * lw + 1.5, nw = lw - 3;
      const hitDone = code >= 1 && code <= 3 && t <= vt;
      if (end) {
        if (!(tcode && end <= vt)) {
          const yh = hitDone ? lineY : lineY - (ts - sv) * pps, ye = lineY - (at(end) - sv) * pps;
          if (yh > ye) {
            g.globalAlpha = code === 4 || tcode === 4 ? 0.25 : hitDone ? 0.75 : 0.45;
            g.fillStyle = code === 4 || tcode === 4 ? "#ff6f8d" : col;
            g.fillRect(nx + nw * 0.25, Math.max(fy - 5, ye), nw * 0.5, Math.min(fy + fh, yh) - Math.max(fy - 5, ye));
            g.globalAlpha = 1;
          }
        }
      }
      if (hitDone) {
        const age = vt - t;
        if (age < 0.16) {           // 맞힌 순간 반짝
          g.globalAlpha = 1 - age / 0.16;
          g.fillStyle = JCOL[code];
          g.fillRect(nx - 1, lineY - nh, nw + 2, nh * 2);
          g.globalAlpha = 1;
        }
        continue;
      }
      const yy = lineY - (ts - sv) * pps;
      if (yy < fy - nh || yy > fy + fh + nh) continue;
      const missed = code === 4 && t <= vt + 0.02;
      g.fillStyle = missed ? "rgba(255,111,141,0.55)" : col;
      g.fillRect(nx, yy - nh / 2, nw, nh);
    }
    // 판정선
    g.fillStyle = "rgba(255,255,255,0.55)";
    g.fillRect(fx, lineY, fwid, 2);
    // 공격받는 중
    if (pl.fxUntil > p && !pl.fin) {
      g.fillStyle = (ATK[pl.fxK] || ATK.curtain).color;
      g.globalAlpha = 0.85;
      g.font = '800 11px "Malgun Gothic", sans-serif';
      g.textAlign = "center";
      g.fillText("⚡ " + (ATK[pl.fxK] || ATK.curtain).name, fx + fwid / 2, fy + 12);
      g.globalAlpha = 1;
    }
    // 끝남 · 나감
    if (pl.fin || pl.gone) {
      g.fillStyle = "rgba(6,8,18,0.66)";
      g.fillRect(fx, fy, fwid, fh);
      g.textAlign = "center";
      g.fillStyle = pl.gone ? "#ff9ab0" : pl.quit ? "#9aa3cc" : "#5ee7c8";
      g.font = '800 14px "Malgun Gothic", sans-serif';
      g.fillText(pl.gone ? "연결 끊김" : pl.quit ? "나감" : "끝!", fx + fwid / 2, fy + fh / 2 - 8);
      if (pl.res && !pl.gone) {
        g.fillStyle = "#eef0ff";
        g.font = '700 12px "Malgun Gothic", sans-serif';
        g.fillText((pl.res.acc * 100).toFixed(1) + "%", fx + fwid / 2, fy + fh / 2 + 12);
      }
    }
    g.restore();
  }
  // 친구 노트 창이 들어갈 자리가 없을 때 (좁은 화면): 왼쪽 위에 순위만
  function drawMiniRank(g, rd, rank, game, rankOf) {
    g.textAlign = "left";
    g.textBaseline = "top";
    let y = 84;
    for (let i = 0; i < rank.length; i++) {
      const p = rank[i];
      g.font = (p.id === B.me ? "800 " : "600 ") + '13px "Malgun Gothic", sans-serif';
      g.fillStyle = p.id === B.me ? "#ffe27a" : p.color;
      g.fillText(fit(g, `${(rankOf && rankOf.get(p.id)) || i + 1}. ${p.name}  ${p.s.toLocaleString()}${p.quit ? " (나감)" : ""}`, Math.max(120, game.fx0 - 40)), 28, y);
      y += 18;
    }
  }
  function drawGauge(g, rd, game, p) {
    const gx = game.fx0 + game.fw + 14, y1 = game.lineY, y0 = game.lineY - game.H * 0.5, gw = 12;
    if (gx + gw > game.W - 4) return;
    const f = Math.max(0, Math.min(1, rd.gauge / rd.gaugeMax));
    g.save();
    g.fillStyle = "rgba(255,255,255,0.08)";
    rrect(g, gx, y0, gw, y1 - y0, 6);
    g.fill();
    const fl = rd.gaugeFlash && p - rd.gaugeFlash < 700 ? 1 - (p - rd.gaugeFlash) / 700 : 0;
    const gr = g.createLinearGradient(0, y1, 0, y0);
    gr.addColorStop(0, "#5ee7c8");
    gr.addColorStop(0.6, "#b79cff");
    gr.addColorStop(1, "#ff8a6b");
    g.fillStyle = gr;
    const hh = (y1 - y0) * f;
    if (hh > 1) { rrect(g, gx, y1 - hh, gw, hh, 6); g.fill(); }
    if (f > 0.85 || fl > 0) {
      g.shadowColor = "#ff8a6b";
      g.shadowBlur = 18 * Math.max(fl, (f - 0.85) / 0.15 * (0.6 + 0.4 * Math.sin(p * 0.012)));
      g.strokeStyle = "rgba(255,200,170,0.9)";
      g.lineWidth = 2;
      rrect(g, gx, y0, gw, y1 - y0, 6);
      g.stroke();
      g.shadowBlur = 0;
    }
    g.textAlign = "center";
    g.textBaseline = "top";
    g.font = '700 11px "Malgun Gothic", sans-serif';
    g.fillStyle = fl > 0 ? "#ffb08f" : "rgba(200,210,255,0.75)";
    g.fillText(fl > 0 ? "발사!" : "공격", gx + gw / 2, y1 + 6);
    g.restore();
  }
  function drawWarn(g, rd, game, p) {
    const cx = game.fx0 + game.fw / 2;
    let y = game.H * 0.15;
    for (const f of rd.fx) {
      const a = ATK[f.k];
      g.save();
      g.textAlign = "center";
      g.textBaseline = "middle";
      if (p < f.t0) {
        // 경고: 곧 공격이 와요
        const k = (p - f.w0) / (f.t0 - f.w0);
        const bw = Math.min(game.fw + 120, 420), bh = 46;
        g.globalAlpha = Math.min(1, k * 4);
        g.fillStyle = "rgba(60,12,30,0.88)";
        rrect(g, cx - bw / 2, y - bh / 2, bw, bh, 12);
        g.fill();
        g.strokeStyle = `rgba(255,90,120,${0.6 + 0.4 * Math.sin(p * 0.03)})`;
        g.lineWidth = 2;
        g.stroke();
        g.fillStyle = "#ffd9e1";
        g.font = '800 16px "Malgun Gothic", sans-serif';
        g.fillText(fit(g, `⚠ ${f.name} 님의 공격! · ${a.name}`, bw - 20), cx, y - 4);
        g.fillStyle = a.color;
        g.fillRect(cx - bw / 2 + 12, y + bh / 2 - 9, (bw - 24) * (1 - k), 3);
        y += bh + 8;
      } else if (p < f.t1) {
        const left = (f.t1 - p) / 1000;
        g.fillStyle = a.color;
        g.font = '800 15px "Malgun Gothic", sans-serif';
        g.fillText(`${a.name} ${left.toFixed(1)}초`, cx, y);
        y += 24;
      }
      g.restore();
    }
  }
  function boardCenter(lay, game, id) {
    if (id === B.me) return { x: game.fx0 + game.fw / 2, y: game.lineY - game.H * 0.35 };
    const b = lay.boards.find((x) => x.id === id);
    return b ? { x: b.x + b.w / 2, y: b.y + b.h * 0.4 } : null;
  }
  function drawShots(g, rd, lay, game, p) {
    rd.shots = rd.shots.filter((s) => p - s.t0 < 700);
    for (const s of rd.shots) {
      const a = boardCenter(lay, game, s.from) || (s.from === B.me ? null : { x: game.W / 2, y: 40 }), b = boardCenter(lay, game, s.to);
      if (!a || !b) continue;
      const col = ATK[s.k].color;
      const cx = (a.x + b.x) / 2, cy = Math.min(a.y, b.y) - 120;
      g.save();
      g.globalCompositeOperation = "lighter";
      for (let k = 0; k < 7; k++) {
        const t = Math.max(0, Math.min(1, (p - s.t0) / 650 - k * 0.035));
        const x = (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * cx + t * t * b.x;
        const y = (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * cy + t * t * b.y;
        g.globalAlpha = (1 - k / 7) * 0.9;
        g.fillStyle = col;
        g.beginPath();
        g.arc(x, y, 9 - k, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }
  }

  // ── 화면 (대결 창) ──
  function renderOutBusy() {
    for (const id of ["#bCreate", "#bJoin"]) { const b = $(id); if (b) b.disabled = !!B.busy; }
  }
  function render() {
    const inRoom = !!B.room;
    $("#bOut").hidden = inRoom;
    $("#bIn").hidden = !inRoom;
    $("#bTitle").textContent = inRoom ? (B.role === "host" ? "대결 방 (방장)" : "대결 방") : "대결";
    if (!inRoom) return;
    $("#bCodeTxt").textContent = B.code;
    renderPlayers();
    renderSong();
    renderHostPick();
    renderKeep();
    renderStart();
  }
  function renderPlayers() {
    const ps = B.order.map((id) => B.players.get(id)).filter(Boolean);
    $("#bCount").textContent = `${ps.length} / 6명`;
    const key = B.song && B.song.key;
    $("#bList").innerHTML = ps.map((p) => {
      const me = p.id === B.me;
      let st;
      if (p.view === "game") st = "<span class='bSt play'>대결 중</span>";
      else if (p.view === "result") st = "<span class='bSt'>결과 보는 중</span>";
      else if (p.view === "wait") st = "<span class='bSt'>다음 판을 기다리는 중</span>";
      else if (!key) st = "<span class='bSt'>준비됨</span>";
      else if (p.have === key) st = "<span class='bSt ok'>노래 받음 ✓</span>";
      else st = `<span class='bSt'>노래 받는 중 ${Math.round((p.recv || 0) * 100)}%</span>`;
      const tags = (p.host ? "<span class='bTag'>방장</span>" : "") + (me ? "<span class='bTag me'>나</span>" : "") +
        (p.mods ? `<span class='bTag mod' title='모드를 켜고 있어요 (${p.mods}개)'>🔧 모드</span>` : "");
      const kickBtn = B.role === "host" && !p.host ? `<button class="small bKick" data-k="${esc(p.id)}" title="방에서 내보내기">내보내기</button>` : "";
      return `<div class="bP${me ? " me" : ""}"><i style="background:${esc(p.color)}"></i><div class="bPn"><b>${esc(B.role === "host" ? dispName(p.id) : p.name)}</b>${tags}
        <div class="dim small">${esc(ED_NAME[p.ed] || "")}</div></div>${st}${kickBtn}</div>`;
    }).join("");
    for (const b of document.querySelectorAll("#bList .bKick")) b.onclick = () => kick(b.dataset.k);
  }
  function renderSong() {
    const box = $("#bSong");
    if (!box || !B.room) return;
    const s = B.song;
    let html = "";
    if (B.role === "host" && B.preparing) html = "<div class='dim'>노래 준비 중…</div>";
    else if (!s) html = B.role === "host" ? "<div class='dim'>아래 내 노래에서 고르면 친구들에게 노래와 노트를 보내요</div>" : "<div class='dim'>방장이 노래를 고르기를 기다리는 중…</div>";
    else {
      const lv = s.levels || {};
      html = `<div class="bSongT">${esc(s.title)}</div><div class="dim small">${esc(s.artist || "")}${s.artist ? " · " : ""}${fmtTime(s.dur)} · ${s.lanes}키${s.opts ? " · 다시 만든 판" : ""}${fxLabel(s.fx)} · ${fmtBytes(s.size || 0)}</div>`;
      if (B.role === "guest") {
        if (B.pack && B.pack.key === s.key) html += "<div class='bRecv ok'>노래와 노트를 받았어요 ✓</div>";
        else if (B.recv && B.recv.key === s.key) html += B.recv.dec ? "<div class='bRecv'>받은 노래 여는 중…</div>"
          : `<div class="bRecv">노래와 노트 받는 중 ${Math.round(B.recv.f * 100)}%<div class="bar"><i style="width:${Math.round(B.recv.f * 100)}%"></i></div></div>`;
        else html += "<div class='bRecv'>노래를 받을 준비 중…</div>";
      }
      html += `<div class="bDiffs">${Object.keys(DIFF_NAME).map((k) => `<button class="diff ${k}${k === B.diff ? " sel" : ""}" data-d="${k}"${B.role !== "host" ? " disabled" : ""}><span class="lvl">${lv[k] != null ? lv[k] : "-"}</span><div class="n">${DIFF_NAME[k]}</div></button>`).join("")}</div>`;
    }
    if (B.phase === "game" && B.view !== "game") html += "<div class='note small'>지금 대결 중이에요. 이번 판이 끝나면 같이 할 수 있어요.</div>";
    html += `<div class="dim small bAtkNow">방해 공격: <b>${B.opts.atk ? "켜짐" : "꺼짐"}</b></div>`;
    box.innerHTML = html;
    for (const b of box.querySelectorAll(".bDiffs .diff")) b.onclick = () => { if (B.role !== "host" || B.phase === "game") return; B.diff = b.dataset.d; sendRoom(true); render(); };
    renderStart();
  }
  function renderHostPick() {
    const host = B.role === "host";
    $("#bHostPick").hidden = !host;
    $("#bHostPick").parentElement.classList.toggle("host", host);
    if (!host) return;
    $("#bAtk").checked = !!B.opts.atk;
    renderPick();
  }
  function renderPick() {
    const box = $("#bSongs");
    if (!box || B.role !== "host") return;
    const q = ($("#bSearch").value || "").trim().toLowerCase();
    const songs = (S().songs || []).filter((s) => !q || (s.title + " " + (s.artist || "")).toLowerCase().includes(q));
    const cur = B.pickId || (B.pack && B.pack.songId);
    if (!songs.length) {
      box.innerHTML = `<div class="dim small bEmpty">${(S().songs || []).length ? "찾는 노래가 없어요" : "아직 노래가 없어요. ＋ 노래 넣기로 넣어 주세요."}</div>`;
      return;
    }
    box.innerHTML = songs.map((s) => `<div class="bS${s.id === cur ? " sel" : ""}" data-id="${esc(s.id)}"><div class="t">${esc(s.title)}</div>
      <div class="a">${esc(s.artist || "")}${s.artist ? " · " : ""}${fmtTime(s.dur)}</div><span class="chip ${B.diff}">${s.levels && s.levels[B.diff] != null ? s.levels[B.diff] : "-"}</span></div>`).join("");
    for (const el of box.querySelectorAll(".bS")) el.onclick = () => pickSong(el.dataset.id);
  }
  function renderStart() {
    const btn = $("#bStart"), why = $("#bWhy");
    if (!btn) return;
    if (B.role !== "host") {
      btn.hidden = true;
      why.textContent = B.phase === "game" ? "" : B.song ? "방장이 시작하기를 기다리는 중…" : "";
      return;
    }
    btn.hidden = false;
    const r = readyState();
    btn.disabled = !r.ok;
    why.textContent = r.why;
  }
  function renderKeep() {
    const pk = B.lastPack, box = $("#brKeep");
    const show = !!pk && !pk.mine && B.keep !== "dropped";
    let html = "";
    if (show) {
      const t = esc(pk.meta.title);
      if (B.keep === "busy") html = `<div>받은 노래 <b>${t}</b> 를 내 노래로 남기는 중…</div>`;
      else if (B.keep === "done") html = `<div class="okT">받은 노래 <b>${t}</b> 를 내 노래로 남겼어요 ✓ (노래 목록에 있어요)</div>`;
      else if (B.keep === "dup") html = `<div class="okT">받은 노래 <b>${t}</b> 는 이미 내 노래에 있어요</div>`;
      else html = `<div>받은 노래 <b>${t}</b> 를 어떻게 할까요? <span class="dim small">(남기지 않으면 다음 판이 시작되거나 방을 나갈 때 지워져요)</span></div>
        <div class="row tight"><button class="primary small bKeepYes">내 노래로 남기기</button><button class="small bKeepNo">지우기</button></div>`;
    } else if (B.keep === "dropped") html = "<div class='dim'>받은 노래를 지웠어요</div>";
    for (const el of [box, $("#bKeepRow")]) {
      if (!el) continue;
      el.hidden = !html || (el.id === "bKeepRow" && (!show || B.keep === "done" || B.keep === "dup"));
      el.innerHTML = html;
      for (const b of el.querySelectorAll(".bKeepYes")) b.onclick = keepSong;
      for (const b of el.querySelectorAll(".bKeepNo")) b.onclick = dropSong;
    }
  }
  function renderResult() {
    if ($("#bResult").hidden) return;
    const rd = B.rd;
    if (!rd) return;
    const c = rd.c;
    $("#brTitle").textContent = rd.title;
    $("#brSub").textContent = `${DIFF_NAME[rd.diff] || ""} ${c.level} · ${rd.lanes}키 · ${rd.rp.size}명` +
      (rd.ended ? " · 최종 순위" : !B.room ? " · 방과 연결이 끊겨서 마지막으로 받은 점수예요" : " · 다른 사람이 끝나기를 기다리는 중…");
    const rank = ranking(rd);
    const medal = ["🥇", "🥈", "🥉"];
    $("#brRank").classList.toggle("atk", !!rd.atk);
    $("#brRank").innerHTML = `<div class="brRow brHead"><span>순위</span><span>이름</span><span>점수</span><span>정확도</span><span>최대 콤보</span><span>완벽 · 좋음 · 아쉬움 · 놓침</span>${rd.atk ? "<span>공격 보냄 · 받음</span>" : ""}</div>` +
      rank.map((p, i) => {
        const r = p.res;
        const playing = !p.fin && !p.gone;
        const st = p.gone ? "<span class='dim'>연결 끊김</span>" : p.quit ? "<span class='dim'>나감</span>" : playing ? "<span class='dim'>하는 중…</span>" : "";
        const cnt = r ? `${r.counts.perfect} · ${r.counts.good} · ${r.counts.ok} · ${r.counts.miss}` : "";
        return `<div class="brRow${p.id === B.me ? " me" : ""}"><span class="brRk">${rd.ended && !p.quit && !p.gone ? (medal[i] || i + 1) : i + 1}</span>
          <span class="brNm"><i style="background:${esc(p.color)}"></i>${esc(p.name)}${p.id === B.me ? " <span class='bTag me'>나</span>" : ""}${p.mods ? " <span class='bTag mod'>🔧</span>" : ""} ${st}</span>
          <span class="brSc">${(r ? r.score : p.s).toLocaleString()}</span><span>${r ? (r.acc * 100).toFixed(2) + "%" : (p.a * 100).toFixed(1) + "%"}</span>
          <span>${r ? r.combo : p.mc}${r && r.allperfect ? " 모두 완벽" : r && r.full ? " 풀 콤보" : ""}</span><span class="dim">${cnt}</span>${rd.atk ? `<span class="dim">${p.sent} · ${p.got}</span>` : ""}</div>`;
      }).join("");
    const me = rd.rp.get(B.me);
    $("#brMine").innerHTML = me && me.res ? `<span class="brGrade ${me.quit ? "g-e" : esc(me.res.gradeCls)}">${me.quit ? "나감" : esc(me.res.grade)}</span> 내 점수 <b>${me.res.score.toLocaleString()}</b> · 정확도 ${(me.res.acc * 100).toFixed(2)}%${me.quit ? " · 중간에 그만둠" : ""}` : "";
    $("#brBack").innerHTML = B.room ? "방으로 <small>Enter</small>" : "닫기 <small>Enter</small>";
    $("#brLeave").hidden = !B.room;
    renderKeep();
  }

  // ── 키 (대결 창이 떠 있을 때) ──
  function onKey(e) {
    const sc = S().screen;
    const ae = document.activeElement;
    const typing = ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA");
    const enter = e.code === "Enter" || e.code === "NumpadEnter";
    if (sc === "b-out") {
      if (e.code === "Escape") { e.preventDefault(); close(); }
      else if (enter && ae === $("#bCode")) { e.preventDefault(); join(); }
      return;
    }
    if (sc === "b-lobby") {
      if (e.code === "Escape") {
        e.preventDefault();
        if (ae && ae.id === "bSearch" && ae.value) { ae.value = ""; renderPick(); return; }
        close();
      } else if (enter && !typing && B.role === "host" && !(ae && ae.tagName === "BUTTON")) { e.preventDefault(); startRound(); }
      return;
    }
    if (sc === "b-quit") {
      if (e.code === "Escape") { e.preventDefault(); closeQuit(); }
      else if (enter) { e.preventDefault(); doQuit(); }
      return;
    }
    if (sc === "b-result") {
      if (e.code === "Escape" || (enter && !(ae && ae.tagName === "BUTTON"))) { e.preventDefault(); backToLobby(); }
    }
  }
  function onDrop(files) {
    if (S().screen === "b-lobby" && B.role === "host" && files.length) { S().addBack = "b-lobby"; APP().addFiles(files); }
    else if (files.length) toast("대결 방에서는 방장만 노래를 넣을 수 있어요");
  }
  function onSongs() { if (B.role === "host" && B.view === "lobby") renderPick(); }

  // ── 처음 한 번: 단추 연결 · 초대 링크(#join=코드) ──
  let wired = false;
  function wire() {
    if (wired) return;
    wired = true;
    $("#bClose").onclick = close;
    $("#bCreate").onclick = create;
    $("#bJoin").onclick = join;
    $("#bNick").onchange = onNick;
    $("#bNick").onblur = onNick;
    $("#bCode").oninput = () => setOutMsg("");
    $("#bLeave").onclick = close;
    $("#bStart").onclick = startRound;
    $("#bSearch").oninput = renderPick;
    $("#bAtk").onchange = () => { if (B.role !== "host") return; B.opts = { atk: $("#bAtk").checked }; sendRoom(true); render(); };
    $("#bAddSong").onclick = () => { S().addBack = "b-lobby"; APP().openAdd(); };
    $("#bCopy").onclick = () => copyText(B.code, "초대 코드를 복사했어요: " + B.code);
    $("#bCopyInv").onclick = () => copyText(`두드림 대결 방에 들어와 줘! 초대 코드: ${B.code}\n두드림 위쪽의 '대결' → '코드로 들어가기'에 넣으면 돼요.\n${SITE}#join=${B.code}`, "초대 글을 복사했어요. 친구에게 붙여 넣어 보내 주세요");
    $("#bQuitNo").onclick = closeQuit;
    $("#bQuitYes").onclick = doQuit;
    $("#brBack").onclick = backToLobby;
    $("#brLeave").onclick = leaveFromResult;
  }
  async function copyText(t, ok) {
    try { await navigator.clipboard.writeText(t); toast(ok); }
    catch (e) { window.prompt("아래 글을 복사해서 친구에게 보내 주세요", t); }
  }
  // 초대 링크: 처음 열 때 + 이미 열린 창에 링크를 붙여 넣었을 때(주소 # 뒤만 바뀌면 새로 고치지 않음)
  function joinFromHash() {
    const m = /[#&]join=([0-9A-Za-z-]{6,9})/.exec(location.hash || "");
    if (!m) return;
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* 없음 */ }
    const c = NET() && NET().cleanCode(m[1]);
    if (!c) return;
    if (B.room || B.busy) { if (c !== B.code) toast("이미 대결 방에 있어요. 지금 방에서 나간 다음 초대 코드 " + c + " 를 넣어 주세요"); return; }
    $("#bCode").value = c;
    const sc = S().screen;
    if (sc !== "home" && sc !== "b-out") { toast("초대 코드 " + c + " 를 받아 두었어요. 지금 화면을 닫고 위쪽 '대결'을 눌러 주세요"); return; }
    open();
    setOutMsg("받은 초대 코드를 넣어 두었어요. 내 이름을 확인하고 '들어가기'를 눌러 주세요.");
    setTimeout(() => $("#bJoin").focus(), 60);
  }
  function ready() {
    wire();
    window.addEventListener("hashchange", joinFromHash);
    joinFromHash();
  }

  window.DudrimBattle = {
    open, ready, onKey, onDrop, onSongs,
    get state() { return B; },        // 시험용
    _t: { startRound, pickSong, keepSong, dropSong, backToLobby, askQuit, doQuit, closeQuit, myEnd, fireAttack, ranking, effects, leaveRoom },
  };
})();
