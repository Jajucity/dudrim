/* 두드림 대결 (1.5): 초대 코드로 최대 6명이 같은 노래·같은 노트로 점수 싸움
   - 연결은 battle-net.js (방장을 가운데 둔 별 모양 · 컴퓨터끼리 바로 · 만남 장소엔 잠근 연결 정보만)
   - 방장이 노래를 고르면 판(노트)·소리·분석 자료를 친구에게 보냄 → 모두 같은 노트 · 끝나면 받은 노래를 남기거나 지움
   - 게임 중엔 1초에 10번 점수·판정을 주고받아 친구들의 작은 노트 창을 그림 (0.4초 늦게 보여 줘서 판정이 도착한 뒤라 정확)
   - 1.7.0 방식: 개인전 · 팀전(빨강·파랑, 팀 점수 = 팀원 점수 평균) · 파티(모두 한 편, 파티 점수 = 모두의 합 → 순위표)
     · 아이템(방장이 켜고 끔): 콤보를 이으면 하나 생김(하나만) → 스페이스로 씀 (방패·총·커튼·빨라지기·흔들기·점수 두 배·거울·점수 뺏기·점수 바꾸기)
       점수 두 배·뺏기·바꾸기로 바뀐 점수는 방장이 셈한 '더한 점수(x)' → 순위·팀·파티 점수는 게임 점수 + x
     · 악기 나누기(팀전·파티): 각자 드럼·베이스·기타·보컬·전체 중 고름 → 방장이 악기마다 판을 만들어 노래와 같이 보냄
     · 파티 순위표: 노래·키 수·난이도마다 10개, 내 컴퓨터에 남고 방에 들어온 사람끼리 합쳐서 나눔
   - 예전 방해 공격(1.5~1.6.0 방장의 방): 맞힐수록 공격 막대가 차고, 다 차면 앞서는 친구에게 커튼·빨라지기·흔들기 */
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
  // 1.7.0 아이템 (kind: self = 나에게 · atk = 앞서는 상대(팀전은 상대 팀)에게 · now = 바로)
  const ITEMS = {
    shield: { icon: "🛡️", name: "방패", desc: "5초 동안 노트를 모두 완벽으로 쳐 주고 그동안 오는 공격을 막아요", color: "#78f0ff", kind: "self", dur: 5 },
    gun: { icon: "🔫", name: "총", desc: "앞서는 상대의 줄 하나를 4초 동안 못 치게 해요", color: "#ff6f8d", kind: "atk", dur: 4 },
    curtain: { icon: "🎭", name: "커튼", desc: "앞서는 상대의 노트 길 가운데를 가려요", color: "#b79cff", kind: "atk", dur: DUR },
    speed: { icon: "⏩", name: "빨라지기", desc: "앞서는 상대의 노트가 빨리 내려와요", color: "#ff8a6b", kind: "atk", dur: DUR },
    wobble: { icon: "🌀", name: "흔들기", desc: "앞서는 상대의 노트 창이 흔들려요", color: "#ffd166", kind: "atk", dur: DUR },
    double: { icon: "×2", name: "점수 두 배", desc: "8초 동안 얻는 점수가 두 배예요", color: "#ffe27a", kind: "self", dur: 8, txt: true },
    mirror: { icon: "↔️", name: "거울", desc: "앞서는 상대의 노트 줄을 5초 동안 좌우로 뒤집어요", color: "#9ad8ff", kind: "atk", dur: 5 },
    steal: { icon: "🧲", name: "점수 뺏기", desc: "6초 동안 칠 때마다 앞서는 상대의 점수를 뺏어 와요 (잘 칠수록 많이)", color: "#ff9ad5", kind: "self", dur: 6 },
    swap: { icon: "🔀", name: "점수 바꾸기", desc: "무작위로 두 사람의 점수를 서로 바꿔요 (나도 걸릴 수 있어요)", color: "#5ee7c8", kind: "now" },
  };
  const ITEM_KINDS = Object.keys(ITEMS);
  const PARTY_ITEMS = ["shield", "double"];             // 파티는 모두 한 편이라 돕는 아이템만
  const ITEM_KS = [25, 40, 60];                         // 아이템이 생기는 콤보 (방장이 고름)
  const ITEM_GAP = 1500;                                // 한 사람이 아이템을 너무 자주 못 쓰게 (ms)
  const MODES = { ffa: "개인전", team: "팀전", party: "파티" };
  const MODE_HELP = {
    ffa: "모두 같은 노트로 점수 싸움을 해요.",
    team: "빨강 팀과 파랑 팀으로 나눠 팀 점수(팀원 점수 평균)로 겨뤄요. 팀 안에서 악기를 나눠 치고, 공격·점수 뺏기는 상대 팀에게만 가요.",
    party: "모두 한 편이에요. 각자 악기를 골라 나눠 치고 모두의 점수를 더한 파티 점수로 순위표에 올라요. 아이템은 방패·점수 두 배만 나와요.",
  };
  const TEAMS = [{ name: "빨강 팀", short: "빨강", color: "#ff6f8d" }, { name: "파랑 팀", short: "파랑", color: "#6fa8ff" }];
  const PARTS = {
    drum: { icon: "🥁", name: "드럼" }, bass: { icon: "🎶", name: "베이스" }, other: { icon: "🎸", name: "기타·건반" },
    vocal: { icon: "🎤", name: "보컬" }, all: { icon: "🎵", name: "전체" },
  };
  const PART_KEYS = ["drum", "bass", "other", "vocal", "all"];
  const AUTO_PARTS = ["drum", "vocal", "other", "bass"];       // 안 고른 사람에게 나눠 주는 차례 (둘이면 드럼·보컬)
  const NEW_VER = "1.7.0";                              // 아이템·팀전·파티는 모두 이 판 이상이어야 함
  const RANK_KEY = "dudrim.partyRank.v1";               // 파티 순위표 (내 컴퓨터)
  const OPTS_KEY = "dudrim.battle.opts";                // 방장이 고른 방식·아이템 (다음에 방을 만들 때 그대로)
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
    song: null,                 // 방 노래 { key, title, artist, dur, bpm, lanes, size, levels, counts, opts, fx, from, parts(악기마다 lv·cnt), rk(소리 지문), seed }
    diff: "normal",
    opts: { atk: false, items: true, ik: 40, mode: "ffa" },     // 1.7.0 방장: 아이템 · 몇 콤보마다 · 방식 (예전 방장은 { atk })
    board: null,                // 파티 순위표 { key, list, new }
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

  // ── 1.7.0 도우미: 판 번호 · 점수 · 아이템 키 · 악기 · 팀 · 순위표 ──
  function verLess(a, b) {        // "1.6.0" < "1.7.0" (번호를 모르면 예전 판으로 봄)
    const x = String(a || "0").split(".").map((v) => parseInt(v, 10) || 0), y = String(b).split(".").map((v) => parseInt(v, 10) || 0);
    for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d < 0; }
    return false;
  }
  const total = (p) => Math.max(0, (p.s || 0) + (p.x || 0));      // 순위 점수 = 게임 점수 + 아이템으로 더한 점수
  const fmtN = (n) => Math.round(n || 0).toLocaleString();
  const rnd = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  const usesParts = () => B.opts.mode === "party" || B.opts.mode === "team";
  const needsNew = () => !!B.opts.items || (!!B.opts.mode && B.opts.mode !== "ffa");
  // 아이템 쓰는 키: 스페이스 (스페이스가 줄 키면 Enter → 오른쪽 Shift → B → N → V)
  function itemKeyOf(keys) { return ["Space", "Enter", "ShiftRight", "KeyB", "KeyN", "KeyV"].find((k) => !keys.includes(k)) || "Space"; }
  function myKeys(lanes) {
    const st = S().settings || {};
    return (st.keys && st.keys[String(lanes)]) || (APP() && APP().DEFAULT_KEYS && APP().DEFAULT_KEYS[lanes]) || [];
  }
  function keyName(code) { const D = window.Dudrim; return D && D.keyLabel ? D.keyLabel(code) : code; }
  // 악기 판 → 방 정보 { drum: { lv: {easy: 3, …}, cnt: {…} }, … }
  function partsInfo(parts) {
    if (!parts) return null;
    const out = {};
    for (const k of PART_KEYS) if (k !== "all" && parts[k]) out[k] = levelsOf({ charts: parts[k] });
    return Object.keys(out).length ? out : null;
  }
  // 이 악기 · 이 난이도의 노트 수 (전체 = 원래 판)
  function partCount(k, diff) {
    const s = B.song, d = diff || B.diff;
    if (!s || !PARTS[k]) return 0;
    if (k === "all") return (s.counts && s.counts[d]) || 1;
    const p = s.parts && s.parts[k];
    return p && p.cnt ? p.cnt[d] | 0 : 0;
  }
  function partLevel(k, diff) {
    const s = B.song, d = diff || B.diff;
    if (!s) return null;
    if (k === "all") return s.levels ? s.levels[d] : null;
    const p = s.parts && s.parts[k];
    return p && p.lv ? p.lv[d] : null;
  }
  const partOk = (k) => !!PARTS[k] && partCount(k) > 0;
  const availParts = () => PART_KEYS.filter(partOk);
  const partName = (k) => (PARTS[k] ? PARTS[k].icon + " " + PARTS[k].name : "");
  // 방장: 직접 고르지 않은 사람에게 악기를 나눠 줌 (팀전은 팀 안에서 · 덜 쓰인 악기부터 · 악기 판이 없는 노래는 '전체')
  // 직접 고른 악기(picked)는 이 노래·난이도에 있는 동안 그대로
  function autoParts() {
    if (B.role !== "host" || !usesParts()) return;
    const ps = B.order.map((id) => B.players.get(id)).filter(Boolean);
    const groups = B.opts.mode === "team" ? [0, 1].map((t) => ps.filter((p) => p.team === t)) : [ps];
    const inst = AUTO_PARTS.filter(partOk);
    const pool = inst.length ? inst : availParts();
    for (const grp of groups) {
      const used = {};
      for (const p of grp) if (p.picked && partOk(p.part)) used[p.part] = (used[p.part] || 0) + 1;
      for (const p of grp) {
        if (p.picked && partOk(p.part)) continue;
        let best = pool[0] || "all", bu = 1e9;
        for (const k of pool) { const u = used[k] || 0; if (u < bu) { bu = u; best = k; } }
        p.part = best;
        p.picked = false;
        used[best] = (used[best] || 0) + 1;
      }
    }
  }
  // 방장: 팀 나누기 (all = 들어온 차례대로 번갈아 · 아니면 팀이 없는 사람만 적은 쪽으로)
  function balanceTeams(all) {
    const ps = B.order.map((id) => B.players.get(id)).filter(Boolean);
    if (all) { ps.forEach((p, i) => { p.team = i % 2; }); return; }
    for (const p of ps) {
      if (p.team === 0 || p.team === 1) continue;
      const n0 = ps.filter((q) => q.team === 0).length, n1 = ps.filter((q) => q.team === 1).length;
      p.team = n0 <= n1 ? 0 : 1;
    }
  }
  // 파티 순위표: 내 컴퓨터(localStorage)에 노래(소리 지문)·키 수·난이도·판 씨앗마다 10개 · 방에 들어온 사람끼리 합쳐서 나눔
  function boardKey() {
    const s = B.song;
    return s && s.rk ? `${s.rk}:${s.lanes}:${B.diff}:${s.seed || 0}` : "";
  }
  function loadBoards() { try { const o = JSON.parse(localStorage.getItem(RANK_KEY) || "{}"); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; } }
  function cleanEntry(e) {
    if (!e || typeof e !== "object") return null;
    const s = Math.max(0, Math.min(2e7, Math.round(+e.s || 0))), d = Math.max(0, Math.round(+e.d || 0));
    const n = (Array.isArray(e.n) ? e.n : []).slice(0, 6).map((x) => cleanName(x) || "친구");
    const p = (Array.isArray(e.p) ? e.p : []).slice(0, 6).map((x) => (PARTS[x] ? x : "all"));
    if (!s || !d || !n.length) return null;
    return { s, d, n, p, t: String(e.t || "").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 40) };
  }
  function mergeBoard(a, b) {
    const m = new Map();
    for (const e of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) { const c = cleanEntry(e); if (c) m.set(c.d + ":" + c.s, c); }
    return [...m.values()].sort((x, y) => y.s - x.s || x.d - y.d).slice(0, 10);
  }
  function myBoard(key) { return key ? mergeBoard(loadBoards()[key], []) : []; }
  function saveBoard(key, list) {
    if (!key) return;
    const all = loadBoards();
    all[key] = mergeBoard(all[key], list);
    const keys = Object.keys(all);
    if (keys.length > 200) {        // 오래된 노래부터 지움
      const last = (k) => Math.max(0, ...(all[k] || []).map((e) => e.d || 0));
      keys.sort((x, y) => last(x) - last(y));
      for (const k of keys.slice(0, keys.length - 200)) delete all[k];
    }
    try { localStorage.setItem(RANK_KEY, JSON.stringify(all)); } catch (e) { /* 저장 칸이 꽉 참 */ }
  }
  function loadOpts() {
    let o = {};
    try { o = JSON.parse(localStorage.getItem(OPTS_KEY) || "{}") || {}; } catch (e) { o = {}; }
    return { atk: false, items: o.items !== false, ik: ITEM_KS.includes(o.ik) ? o.ik : 40, mode: MODES[o.mode] ? o.mode : "ffa" };
  }
  function saveOpts() {
    try { localStorage.setItem(OPTS_KEY, JSON.stringify({ items: !!B.opts.items, ik: B.opts.ik, mode: B.opts.mode })); } catch (e) { /* 없음 */ }
  }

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
      B.opts = loadOpts();
      B.board = null;
      addPlayer(R.me, { name: myName(), ed: ED, ver: VER(), mods: modCount(), host: true, view: "lobby", team: null, part: null });
      if (B.opts.mode === "team") balanceTeams(true);
      autoParts();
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
        view: B.phase === "lobby" ? "lobby" : "wait", rtt: Math.max(0, m.rtt | 0), team: null, part: null });
      if (B.opts.mode === "team") balanceTeams(false);
      autoParts();
      toast(dispName(id) + " 님이 들어왔어요");
      sendRoom(true);
      if (B.pack && B.pack.mine) sendPack(id);
      if (B.opts.mode === "party" && B.board && B.room && !verLess(m.ver, NEW_VER)) B.room.send(id, { t: "rq", key: B.board.key });    // 새 친구의 기록도 순위표에
      return;
    }
    if (!p) return;
    if (m.t === "name") { p.name = cleanName(m.name) || p.name; sendRoom(); }
    else if (m.t === "pick") { if (PARTS[m.part] && B.phase !== "game") { p.part = m.part; p.picked = true; autoParts(); sendRoom(true); } }
    else if (m.t === "team") { if (B.opts.mode === "team" && (m.v === 0 || m.v === 1) && B.phase !== "game") { p.team = m.v; autoParts(); sendRoom(true); } }
    else if (m.t === "item") onItemReq(id, m);
    else if (m.t === "rk") onRk(m);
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
        return { id, name: dispName(id), ed: p.ed, ver: p.ver || "", mods: p.mods, color: p.color, host: !!p.host, have: p.have || null, recv: Math.round((p.recv || 0) * 100) / 100, view: p.view,
          team: p.team === 0 || p.team === 1 ? p.team : null, part: p.part || null };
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

  // ── 1.7.0 방장: 방식 · 아이템 · 팀 · 악기 ──
  function setMode(m) {
    if (B.role !== "host" || B.phase === "game" || !MODES[m] || B.opts.mode === m) return;
    B.opts = Object.assign({}, B.opts, { mode: m });
    saveOpts();
    if (m === "team") balanceTeams(true);
    autoParts();
    sendRoom(true);
    render();
    askBoards();
  }
  function setItems(on) {
    if (B.role !== "host" || B.phase === "game") return;
    B.opts = Object.assign({}, B.opts, { items: !!on, atk: false });
    saveOpts();
    sendRoom(true);
    render();
  }
  function setIk(k) {
    if (B.role !== "host" || B.phase === "game" || !ITEM_KS.includes(k)) return;
    B.opts = Object.assign({}, B.opts, { ik: k });
    saveOpts();
    sendRoom(true);
    render();
  }
  function shuffleTeams() {
    if (B.role !== "host" || B.phase === "game" || B.opts.mode !== "team") return;
    const ps = B.order.map((id) => B.players.get(id)).filter(Boolean);
    for (let i = ps.length - 1; i > 0; i--) { const j = rnd(i + 1); const t = ps[i]; ps[i] = ps[j]; ps[j] = t; }
    ps.forEach((p, i) => { p.team = i % 2; });
    autoParts();
    sendRoom(true);
    render();
    toast("팀을 섞었어요");
  }
  // 나: 악기 · 팀 고르기 (방장은 바로, 친구는 방장에게 알림)
  function pickPart(k) {
    if (!B.room || !PARTS[k] || B.phase === "game" || !usesParts()) return;
    if (!partOk(k)) { toast("이 노래·난이도에는 " + PARTS[k].name + " 노트가 없어요"); return; }
    const me = B.players.get(B.me);
    if (me) { me.part = k; me.picked = true; }
    if (B.role === "host") { autoParts(); sendRoom(true); }
    else B.room.send(null, { t: "pick", part: k });
    render();
  }
  function pickTeam(t) {
    if (!B.room || (t !== 0 && t !== 1) || B.phase === "game" || B.opts.mode !== "team") return;
    const me = B.players.get(B.me);
    if (me) me.team = t;
    if (B.role === "host") { autoParts(); sendRoom(true); }
    else B.room.send(null, { t: "team", v: t });
    render();
  }

  // ── 파티 순위표 나누기: 방장이 묻고(rq) 친구가 내 기록을 보내면(rk) 합쳐서 모두에게(rb) → 모두 내 컴퓨터에 합쳐 둠 ──
  function askBoards() {
    if (B.role !== "host" || B.opts.mode !== "party") return;
    const key = boardKey();
    if (!key) return;
    B.board = { key, list: myBoard(key), new: null };
    if (B.room) for (const p of B.players.values()) if (!p.host && !verLess(p.ver, NEW_VER)) B.room.send(p.id, { t: "rq", key });
    sendBoard();
  }
  function sendBoard() {
    if (B.role !== "host" || !B.board) return;
    saveBoard(B.board.key, B.board.list);
    if (B.room) B.room.broadcast({ t: "rb", key: B.board.key, list: B.board.list, new: B.board.new || null });
    renderBoard();
  }
  function onRq(m) { if (B.room && typeof m.key === "string" && m.key.length < 80) B.room.send(null, { t: "rk", key: m.key, list: myBoard(m.key) }); }
  function onRk(m) {
    if (!B.board || m.key !== B.board.key) return;
    B.board.list = mergeBoard(B.board.list, m.list);
    clearTimeout(B.boardT);
    B.boardT = setTimeout(sendBoard, 150);
  }
  function onRb(m) {
    if (typeof m.key !== "string" || m.key.length > 80) return;
    const list = mergeBoard([], m.list);
    const nw = m.new && typeof m.new === "string" ? m.new.slice(0, 40) : null;
    B.board = { key: m.key, list, new: nw };
    saveBoard(m.key, list);
    renderBoard();
    if (!$("#bResult").hidden) renderResult();
  }

  // ── 친구: 방장이 보낸 글 ──
  function guestMsg(m) {
    if (m.t === "room") applyRoom(m);
    else if (m.t === "start") beginRound(m);
    else if (m.t === "sts") onSts(m);
    else if (m.t === "atk") onAtk(m);
    else if (m.t === "iu") onIu(m);
    else if (m.t === "fin") onFinMsg(m);
    else if (m.t === "end") onEndMsg(m);
    else if (m.t === "rq") onRq(m);
    else if (m.t === "rb") onRb(m);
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
        levels: L.lv, counts: L.cnt, opts: !!(pk.meta.chartOpts && pk.meta.chartOpts.seed), fx: (pk.meta.chartOpts && pk.meta.chartOpts.fx) || "none", from: myName(),
        parts: partsInfo(pk.parts), rk: pk.meta.rk || "", seed: (pk.meta.chartOpts && pk.meta.chartOpts.seed) || 0 };
      if (!pk.chart.charts[B.diff]) B.diff = "normal";
      for (const p of B.players.values()) { if (p.host) { p.have = pk.key; p.recv = 1; } else { p.have = null; p.recv = 0; p.sending = null; } }
      autoParts();
      sendRoom(true);
      for (const p of B.players.values()) if (!p.host && p.view === "lobby") sendPack(p.id);
      askBoards();
    } catch (e) {
      toast("노래를 준비하지 못했어요: " + (e.message || e), 6000);
    } finally {
      if (B.preparing === id) B.preparing = null;
      render();
    }
  }
  // 악기 판 (1.7.0): 분석 자료로 드럼·베이스·기타·보컬 판을 브라우저 안 엔진으로 만듦 (내 PC 판은 엔진을 처음 쓸 때 불러옴)
  // → { drum: { easy: {name, level, notes, count}, … }, … } · 노트가 하나도 없는 악기는 뺌 · 못 만들면 null (그래도 대결은 '전체' 로)
  async function makeParts(A, lanes, chartOpts) {
    if (!A || !Array.isArray(A.beats) || A.beats.length < 8) return null;
    let E = window.DudrimEngine;
    if (!E || !E.makePartCharts) {
      try { E = await (window.DudrimCode && window.DudrimCode.engine ? window.DudrimCode.engine() : Promise.reject(new Error("없음"))); } catch (e) { return null; }
    }
    if (!E || !E.makePartCharts) return null;
    const out = {};
    for (const k of PART_KEYS) {
      if (k === "all") continue;
      try {
        const r = E.makePartCharts(A, lanes, chartOpts || null, k);
        if (r && r.charts && Object.values(r.charts).some((c) => c.notes.length)) out[k] = r.charts;
      } catch (e) { console.error(e); }
      await new Promise((res) => setTimeout(res, 0));      // 화면이 멈추지 않게 악기마다 숨 돌리기
    }
    return Object.keys(out).length ? out : null;
  }
  async function makePack(s) {
    const A = APP(), lanes = A.S.settings.lanes;
    const [ch, audio, an] = await Promise.all([A.BE.getChart(s.id, lanes), A.BE.getAudio(s.id),
      A.BE.getAnalysis ? A.BE.getAnalysis(s.id).catch(() => null) : Promise.resolve(null)]);
    const meta = { title: s.title, artist: s.artist || "", dur: s.dur, bpm: s.bpm, gain: (ch.info && ch.info.gain) || 1, lanes, chartOpts: s.chartOpts || null, mime: sniff(audio),
      rk: await sha(audio) };       // 소리 지문 (파티 순위표의 노래 이름표)
    const parts = await makeParts(an, lanes, s.chartOpts || null);
    const json = new TextEncoder().encode(JSON.stringify({ v: 1, meta, chart: ch.chart, A: an, parts }));
    const head = new Uint8Array(8);
    const dv = new DataView(head.buffer);
    dv.setUint32(0, MAGIC);
    dv.setUint32(4, json.length, true);
    const blob = new Blob([head, json, audio]);
    const key = await sha(await blob.slice(8).arrayBuffer());
    const buf = await A.ensureAudio().decodeAudioData(audio.slice(0));
    return { key, meta, chart: ch.chart, A: an, parts, audio, buf, mine: true, songId: s.id, lanes, blob };
  }
  // 받은 악기 판 확인 (모양이 이상한 악기는 뺌)
  function cleanParts(parts) {
    if (!parts || typeof parts !== "object") return null;
    const out = {};
    for (const k of PART_KEYS) {
      const c = parts[k];
      if (k === "all" || !c || typeof c !== "object") continue;
      const ok = Object.keys(DIFF_NAME).every((d) => c[d] && Array.isArray(c[d].notes) && c[d].notes.every((n) => Array.isArray(n) && n.length >= 2 && isFinite(n[0])));
      if (ok) out[k] = c;
    }
    return Object.keys(out).length ? out : null;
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
    return { key, meta, chart: body.chart, A: body.A || null, parts: cleanParts(body.parts), audio, buf, mine: false, lanes: meta.lanes };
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
    if (needsNew()) {
      // 아이템·팀전·파티는 1.7.0 부터 (예전 판 친구는 아이템을 끄고 개인전으로)
      const old = ps.filter((p) => verLess(p.ver, NEW_VER));
      if (old.length) {
        const what = [B.opts.mode !== "ffa" ? MODES[B.opts.mode] : "", B.opts.items ? "아이템" : ""].filter(Boolean).join("·");
        return { ok: false, why: old.map((p) => dispName(p.id)).join(", ") + ` 님의 두드림이 예전 판(${old[0].ver || "1.6 이하"})이라 ${what}을 못 해요. ` +
          "새 판을 받거나(사이트는 새로 고침, PC 프로그램은 다시 켜기) 아이템을 끄고 개인전으로 해 주세요" };
      }
    }
    if (B.opts.mode === "team") {
      for (const t of [0, 1]) if (!ps.some((p) => p.team === t)) return { ok: false, why: TEAMS[t].name + "에 한 명 이상 있어야 해요" };
    }
    if (usesParts()) {
      const no = ps.filter((p) => !partOk(p.part));
      if (no.length) return { ok: false, why: no.map((p) => dispName(p.id)).join(", ") + " 님이 악기를 골라야 해요" };
    }
    return { ok: true, why: "" };
  }
  function startRound() {
    const chk = readyState();
    if (!chk.ok) { if (chk.why) toast(chk.why); return; }
    B.round++;
    const parts = usesParts(), team = B.opts.mode === "team";
    const roster = B.order.filter((id) => B.players.has(id)).map((id) => {
      const p = B.players.get(id);
      return { id, name: dispName(id), color: p.color, mods: p.mods, team: team ? p.team : null, part: parts ? p.part : "all" };
    });
    // 1.7.0: atk 는 늘 꺼짐 (예전 방해 공격은 아이템으로 바뀜 · 예전 판 친구는 아이템이 꺼진 개인전에만 들어옴)
    const m = { t: "start", round: B.round, key: B.pack.key, diff: B.diff, at: B.room.hostNow() + START_LEAD, atk: false, roster,
      items: !!B.opts.items, ik: ITEM_KS.includes(B.opts.ik) ? B.opts.ik : 40, mode: MODES[B.opts.mode] ? B.opts.mode : "ffa" };
    B.phase = "game";
    for (const p of B.players.values()) p.view = "game";
    B.room.broadcast(m);
    sendRoom(true);
    beginRound(m);
  }
  // 판 하나 → 친구 노트 창·판정 표에 쓸 자료 (노트를 시간 차례로 · 긴 노트 수 · 가장 긴 노트)
  function prepChart(c) {
    const notes = c.notes, n = notes.length;
    const ord = Array.from({ length: n }, (_, i) => i).sort((a, b) => notes[a][0] - notes[b][0]);
    const ts = Float64Array.from(ord, (i) => notes[i][0]);
    let maxHold = 0, tails = 0;
    for (const x of notes) if (x[2]) { tails++; maxHold = Math.max(maxHold, x[2] - x[0]); }
    return { c, notes, n, ord, ts, tails, maxHold: Math.min(10, maxHold) };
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
    const mode = MODES[m.mode] ? m.mode : "ffa", items = !!m.items;
    // 악기마다 판 (1.7.0 팀전·파티: 각자 고른 악기의 판 · 없으면 전체 판)
    const chs = { all: prepChart(c) };
    const chOf = (part) => {
      if (!part || part === "all" || !pk.parts || !pk.parts[part] || !pk.parts[part][m.diff]) return chs.all;
      if (!chs[part]) chs[part] = prepChart(pk.parts[part][m.diff]);
      return chs[part];
    };
    const meR = (m.roster || []).find((r) => r.id === B.me);
    const myPart = meR && chOf(meR.part) !== chs.all ? meR.part : "all";
    const myCh = chOf(myPart);
    const bkey = mode === "party" ? boardKey() : "";
    const best = bkey ? ((B.board && B.board.key === bkey ? B.board.list : myBoard(bkey))[0] || {}).s || 0 : 0;
    const rd = B.rd = {
      round: m.round, key: m.key, diff: m.diff, at: m.at, localAt: B.room ? B.room.toLocal(m.at) : performance.now() + START_LEAD,
      atk: !!m.atk && !items, items, ik: ITEM_KS.includes(m.ik) ? m.ik : 40, mode, part: myPart, bkey, best,
      c: myCh.c, ch: myCh, notes: myCh.notes, lanes: pk.lanes, title: pk.meta.title, artist: pk.meta.artist,
      // 예전 공격 막대: 완벽 3·좋음 2·아쉬움 1 (긴 노트 끝 완벽 +1) → 모두 완벽이면 한 곡에 6번쯤 공격
      roster: m.roster.map((r) => r.id), rp: new Map(), pend: new Map(), gauge: 0, gaugeMax: Math.max(30, Math.round((myCh.n + myCh.tails) * 0.5)),
      fx: [], shots: [], ev: [], atkN: 0, iuN: 0, fin: false, ended: false, gaugeFlash: 0, lay: null, closedMsg: "",
      pops: [], banner: null, lost: null, gain: null, pe: null, iuLog: [],      // iuLog = 이번 판에 쓴 아이템 (방장이 확인한 것, 최근 40개)
      from: (B.song && B.song.from) || hostNameOf() || "",
      // 내 아이템: 가진 것(하나) · 쓴 수 · 켜진 효과 · 점수 두 배로 더한 점수(누적) · 뺏은 점수(누적) · 지난 점수 · 쓰는 키
      it: items ? { held: null, n: 0, my: [], bxc: 0, sxc: 0, last: 0, grantP: 0, key: itemKeyOf(myKeys(pk.lanes)), msg: null } : null,
    };
    for (const r of m.roster) {
      const ch = chOf(r.part);
      rd.rp.set(r.id, { id: r.id, name: cleanName(r.name) || "친구", color: r.color || COLORS[0], mods: r.mods | 0,
        team: mode === "team" && (r.team === 0 || r.team === 1) ? r.team : null, part: ch === chs.all ? "all" : r.part, ch,
        s: 0, c: 0, mc: 0, j: 0, a: 1, x: 0, jd: new Int8Array(ch.n), td: new Int8Array(ch.n), fin: false, quit: false, gone: false, res: null,
        sent: 0, got: 0, used: 0, hitAt: 0, fxUntil: 0, fxs: {}, bxc: 0, sxc: 0, bce: 0, sce: 0, lastItem: 0, itemN: 0, lostT: 0, lostBy: "", lostSeen: 0 });
      rd.pend.set(r.id, []);
    }
    B.view = "game";
    $("#dlgBattle").hidden = true;
    $("#bResult").hidden = true;
    $("#bQuit").hidden = true;
    try {
      const ok = await APP().startBattleGame({
        title: pk.meta.title, chart: pk.chart, diff: m.diff, buf: pk.buf, gain: pk.meta.gain, lanes: pk.lanes,
        c: myCh === chs.all ? null : { name: (DIFF_NAME[m.diff] || "") + " · " + PARTS[myPart].name, level: myCh.c.level, notes: myCh.c.notes, count: myCh.c.count },
        fx: (pk.meta.chartOpts && pk.meta.chartOpts.fx) || "none",          // 노트 효과 (1.6.0): 방장 판 그대로 → 모두 같은 효과
        lead: () => (rd.localAt - performance.now()) / 1000,
        onEnd: (res) => myEnd(res, false), onEsc: askQuit, onJudge, onDraw,
        onOtherKey: items ? onOtherKey : null, onTap: items ? onTap : null,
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
    if (i >= 0 && i < rd.ch.n) {
      rd.ev.push(tail ? -(i + 1) : i, code);
      const me = rd.rp.get(B.me);
      if (me) (tail ? me.td : me.jd)[i] = code;
    }
    if (rd.atk) {
      rd.gauge += tail ? (code === 1 ? 1 : 0) : (code === 1 ? 3 : code === 2 ? 2 : code === 3 ? 1 : 0);
      if (rd.gauge >= rd.gaugeMax) { rd.gauge = 0; fireAttack(); }
    }
    if (rd.it) itemJudge(rd, key);
  }

  // ── 1.7.0 아이템 ──
  const selfOn = (rd, k, p) => !!(rd.it && rd.it.my.some((f) => f.k === k && p >= f.t0 && p < f.t1));
  // 판정마다: 점수 두 배 · 점수 뺏기 · 콤보로 아이템 얻기
  function itemJudge(rd, key) {
    const g = S().game, it = rd.it;
    if (!g) return;
    const p = performance.now();
    const sc = g.score(), d = sc - it.last;
    it.last = sc;
    if (d > 0 && selfOn(rd, "double", p)) {           // 점수 두 배: 이번에 얻은 만큼 한 번 더
      it.bxc += d;
      if (B.role === "host") { const me = rd.rp.get(B.me); if (me) me.x += d; }
    }
    if (key !== "miss" && selfOn(rd, "steal", p)) {   // 점수 뺏기: 칠 때마다 정확도만큼 (완벽 = 노트 하나 값)
      const w = key === "perfect" ? 1 : key === "good" ? 0.65 : 0.3;
      const amt = Math.round(0.9e6 * w / Math.max(1, g.total));
      it.sxc += amt;
      rd.gain = { sum: ((rd.gain && p - rd.gain.p < 1200) ? rd.gain.sum : 0) + amt, p };
      if (B.role === "host") hostSteal(B.me, amt);
    }
    if (key !== "miss" && g.combo > 0 && g.combo % rd.ik === 0 && !it.held) grant(rd, p);
  }
  function grant(rd, p, k) {
    const kinds = rd.mode === "party" ? PARTY_ITEMS : ITEM_KINDS;
    rd.it.held = k && kinds.includes(k) ? k : kinds[rnd(kinds.length)];
    rd.it.grantP = p || performance.now();
    chime(880, 1320);
  }
  // 상대 (아직 하는 중 · 팀전은 상대 팀 · 파티는 없음)
  function foes(rd, id) {
    if (rd.mode === "party") return [];
    const me = rd.rp.get(id);
    return [...rd.rp.values()].filter((p) => p.id !== id && !p.fin && !p.gone && !p.quit && (rd.mode !== "team" || !me || p.team !== me.team));
  }
  // 점수 바꾸기 두 사람 (하는 중인 사람 가운데 무작위 · 팀전은 팀마다 한 명)
  function swapPair(rd) {
    const act = [...rd.rp.values()].filter((p) => !p.fin && !p.gone && !p.quit);
    if (rd.mode === "team") {
      const a = act.filter((p) => p.team === 0), b = act.filter((p) => p.team === 1);
      return a.length && b.length ? [a[rnd(a.length)], b[rnd(b.length)]] : null;
    }
    if (act.length < 2) return null;
    const i = rnd(act.length);
    let j = rnd(act.length - 1);
    if (j >= i) j++;
    return [act[i], act[j]];
  }
  // 아이템 쓰기 (스페이스 · 아이템 칸 누르기)
  function useItem() {
    const rd = B.rd;
    if (!rd || !rd.it || rd.fin) return false;
    const it = rd.it, k = it.held, p = performance.now();
    if (!k) { it.msg = { t: `아이템이 없어요 · ${rd.ik} 콤보마다 하나 생겨요`, p0: p }; return true; }
    const info = ITEMS[k];
    if ((info.kind === "atk" || k === "steal") && !foes(rd, B.me).length) { it.msg = { t: "지금은 " + (rd.mode === "team" ? "상대 팀에 " : "") + "칠 상대가 없어요 (아이템은 그대로)", p0: p }; return true; }
    if (k === "swap" && !swapPair(rd)) { it.msg = { t: "점수를 바꿀 사람이 모자라요 (아이템은 그대로)", p0: p }; return true; }
    it.held = null;
    it.n++;
    it.useP = p;
    it.usedK = k;
    if (info.kind === "self") {
      it.my = it.my.filter((f) => f.k !== k);
      it.my.push({ k, t0: p, t1: p + info.dur * 1000 });
      if (k === "shield") {
        // 맞고 있던 공격은 바로 끝 · 오는 중(경고)인 공격은 닿을 때 막음 ('막음!' 알림)
        for (const f of rd.fx) if (p >= f.t0) { f.chk = true; f.blocked = true; f.t1 = Math.min(f.t1, p); }
        rd.pops.push({ t: "🛡️ 방패! 5초 동안 자동으로 완벽", c: ITEMS.shield.color, p0: p });
      }
      else rd.pops.push({ t: info.icon + " " + info.name + "!", c: info.color, p0: p });
    }
    if (B.role === "host") hostItem(B.me, k, it.n);
    else if (B.room) B.room.send(null, { t: "item", r: rd.round, k, n: it.n });
    chime(660, 990);
    return true;
  }
  function onOtherKey(e) {
    const rd = B.rd;
    if (!rd || !rd.it || rd.fin || e.code !== rd.it.key) return false;
    if (!e.repeat) useItem();
    return true;
  }
  function onTap(x, y) {
    const rd = B.rd, g = S().game;
    if (!rd || !rd.it || rd.fin || !g) return false;
    const r = slotRect(g);
    if (x < r.x - 8 || x > r.x + r.w + 8 || y < r.y - 8 || y > r.y + r.h + 36) return false;
    useItem();
    return true;
  }
  function onItemReq(id, m) {        // 방장: 친구가 아이템을 씀
    const rd = B.rd;
    if (!rd || !rd.items || m.r !== rd.round || !ITEMS[m.k]) return;
    hostItem(id, m.k, m.n | 0);
  }
  // 방장: 아이템 확인 → 공격은 과녁, 점수 바꾸기는 두 사람을 정해서 모두에게
  function hostItem(from, k, n) {
    const rd = B.rd, f = rd && rd.rp.get(from);
    if (!f || f.fin || f.gone || !ITEMS[k]) return;
    if (rd.mode === "party" && !PARTY_ITEMS.includes(k)) return;
    if (n && n <= f.itemN) return;                       // 같은 것을 두 번 받음
    const p = performance.now();
    if (from !== B.me && f.lastItem && p - f.lastItem < ITEM_GAP) return;
    f.itemN = n || f.itemN + 1;
    f.lastItem = p;
    const info = ITEMS[k], msg = { t: "iu", r: rd.round, id: ++rd.iuN, from, k };
    if (info.kind === "atk") {
      const to = pickTarget(rd, from);
      if (!to) return;
      msg.to = to;
    } else if (k === "swap") {
      const pr = swapPair(rd);
      if (!pr) return;
      const [a, b] = pr, ta = total(a), tb = total(b);
      a.x += tb - ta;
      b.x += ta - tb;
      Object.assign(msg, { a: a.id, b: b.id, ta, tb });
    }
    if (B.room) B.room.broadcast(msg);
    onIu(msg);
  }
  // 과녁: 앞서는 상대부터 · 방패를 든 사람·이미 공격받는 사람은 되도록 피함
  function pickTarget(rd, from) {
    const p = performance.now();
    const cand = foes(rd, from).sort((a, b) => total(b) - total(a));
    if (!cand.length) return null;
    const shielded = (q) => q.fxs.shield > p;
    return (cand.find((q) => !shielded(q) && q.fxUntil < p) || cand.find((q) => !shielded(q)) || cand[0]).id;
  }
  // 방장: 점수 뺏기 (앞서는 상대 · 방패를 든 사람은 못 뺏음 · 0점 밑으로는 안 내려감)
  function hostSteal(id, amt) {
    const rd = B.rd, f = rd && rd.rp.get(id);
    if (!f || !(amt > 0)) return;
    const p = performance.now();
    const v = foes(rd, id).filter((q) => !(q.fxs.shield > p)).sort((a, b) => total(b) - total(a))[0];
    if (!v) return;
    const take = Math.min(amt, total(v));
    if (take <= 0) return;
    f.x += take;
    v.x -= take;
    v.lostT += take;
    v.lostBy = id;
    if (v.id === B.me) lostPop(rd, take, f.name, p);
  }
  function lostPop(rd, amt, by, p) {
    rd.lost = { sum: (rd.lost && p - rd.lost.p < 1200 ? rd.lost.sum : 0) + amt, by, p };
  }
  // 모두: 누가 아이템을 씀 (방장이 확인한 것)
  function onIu(m) {
    const rd = B.rd;
    if (!rd || m.r !== rd.round || !ITEMS[m.k]) return;
    const info = ITEMS[m.k], p = performance.now(), f = rd.rp.get(m.from);
    rd.iuLog.push({ id: m.id, from: m.from, k: m.k, to: m.to || null, a: m.a || null, b: m.b || null, p });
    if (rd.iuLog.length > 40) rd.iuLog.shift();
    if (f) f.used++;
    if (info.kind === "self") {
      if (f) f.fxs[m.k] = p + info.dur * 1000;
    } else if (info.kind === "atk") {
      const t = rd.rp.get(m.to);
      if (f) f.sent++;
      if (t) { t.got++; t.hitAt = p + 650; t.fxUntil = p + (WARN + info.dur) * 1000; t.fxK = m.k; }
      rd.shots.push({ from: m.from, to: m.to, k: m.k, t0: p });
      if (m.to === B.me && !rd.fin) rd.fx.push({ k: m.k, name: f ? f.name : "친구", w0: p, t0: p + WARN * 1000, t1: p + (WARN + info.dur) * 1000 });
    } else if (m.k === "swap") {
      const a = rd.rp.get(m.a), b = rd.rp.get(m.b);
      rd.banner = { a: a ? a.name : "?", b: b ? b.name : "?", ta: +m.ta || 0, tb: +m.tb || 0, from: f ? f.name : "", p0: p, me: m.a === B.me || m.b === B.me };
      if (a && b) {
        rd.shots.push({ from: m.a, to: m.b, k: "swap", t0: p }, { from: m.b, to: m.a, k: "swap", t0: p });
        if (B.role !== "host") { const ta = total(a), tb = total(b); a.x += tb - ta; b.x += ta - tb; }    // 방장의 다음 알림 전까지 미리 바꿔 보여 줌
      }
    }
  }
  // 내 화면에 보일 아이템 점수 (방장 셈 + 아직 방장에게 닿지 않은 내 점수 두 배·뺏기)
  function myAdj(rd) {
    const me = rd.rp.get(B.me);
    if (!me) return 0;
    if (B.role === "host" || !rd.it) return me.x || 0;
    return (me.x || 0) + Math.max(0, rd.it.bxc - me.bce) + Math.max(0, rd.it.sxc - me.sce);
  }
  // 총: 맞는 순간 앞으로 4초 동안 노트가 가장 많은 줄
  function gunLane() {
    const g = S().game;
    if (!g || !g.byLane) return 0;
    const st = g.now() - g.offset, t1 = st + ITEMS.gun.dur + 0.3;
    let best = [], bn = 0, nextT = 1e9, nextL = 0;
    for (let l = 0; l < g.lanes; l++) {
      let n = 0;
      for (const x of g.byLane[l]) {
        if (x.hit || x.t < st - 0.05) continue;
        if (x.t < nextT) { nextT = x.t; nextL = l; }
        if (x.t <= t1) n++;
      }
      if (n > bn) { bn = n; best = [l]; } else if (n === bn && n > 0) best.push(l);
    }
    return bn > 0 ? best[rnd(best.length)] : nextL;
  }
  // 아이템 소리 (딩동 · 효과음 크기로)
  function chime(f1, f2) {
    const g = S().game;
    if (!g || !g.fxGain || !g.actx || !(g.fxVol > 0)) return;
    try {
      const a = g.actx, t = a.currentTime;
      [[f1, 0], [f2, 0.07]].forEach(([f, d]) => {
        const o = a.createOscillator(), v = a.createGain();
        o.type = "triangle";
        o.frequency.value = f;
        v.gain.setValueAtTime(0.0001, t + d);
        v.gain.exponentialRampToValueAtTime(0.3, t + d + 0.01);
        v.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.22);
        o.connect(v);
        v.connect(g.fxGain);
        o.start(t + d);
        o.stop(t + d + 0.25);
      });
    } catch (e) { /* 소리 없이 */ }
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
      if (me) B.room.send(null, stMsg(rd, me, ev));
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
    B.room.broadcast(stsMsg(rd));
  }
  // 친구 → 방장: 내 점수·판정 (+ 1.7.0 점수 두 배·뺏기 누적)
  function stMsg(rd, me, ev) {
    const m = { t: "st", r: rd.round, s: me.s, c: me.c, mc: me.mc, j: me.j, a: Math.round(me.a * 1e4), ev };
    if (rd.it) { m.bxc = rd.it.bxc; m.sxc = rd.it.sxc; }
    return m;
  }
  // 방장 → 모두: 모두의 점수·판정 (+ 아이템 점수 x · 받은 누적 bc·sc · 뺏긴 누적 l·누구에게 lb)
  function stsMsg(rd) {
    const a = {};
    for (const [id, p] of rd.rp) {
      if (p.gone) continue;
      a[id] = { s: p.s, c: p.c, mc: p.mc, j: p.j, a: Math.round(p.a * 1e4), ev: rd.pend.get(id) || [] };
      if (rd.items || rd.mode !== "ffa") Object.assign(a[id], { x: Math.round(p.x), bc: p.bxc, sc: p.sxc, l: p.lostT, lb: p.lostBy });
      rd.pend.set(id, []);
    }
    return { t: "sts", r: rd.round, a };
  }
  function applyEv(p, ev) {
    if (!Array.isArray(ev)) return;
    const n = p.ch.n;
    for (let k = 0; k + 1 < ev.length; k += 2) {
      let i = ev[k] | 0;
      const code = ev[k + 1] | 0;
      if (code < 1 || code > 4) continue;
      if (i < 0) { i = -i - 1; if (i < n) p.td[i] = code; } else if (i < n) p.jd[i] = code;
    }
  }
  function setNums(p, x) { p.s = Math.max(0, x.s | 0); p.c = Math.max(0, x.c | 0); p.mc = Math.max(0, x.mc | 0); p.j = Math.max(0, x.j | 0); p.a = Math.max(0, Math.min(1, (x.a | 0) / 1e4)); }
  function onSt(id, m) {          // 방장: 친구의 점수·판정
    const rd = B.rd;
    if (!rd || m.r !== rd.round) return;
    const p = rd.rp.get(id);
    if (!p || p.fin) return;
    setNums(p, m);
    applyEv(p, m.ev);
    const pe = rd.pend.get(id);
    if (pe && Array.isArray(m.ev)) for (const x of m.ev.slice(0, 4000)) pe.push(x);
    if (rd.items) {               // 점수 두 배·뺏기 (누적 값이라 한 번 빠져도 다음에 맞춰짐)
      const bc = Math.max(0, Math.round(+m.bxc || 0)), sc = Math.max(0, Math.round(+m.sxc || 0));
      if (bc > p.bxc) { p.x += Math.min(bc - p.bxc, 3e5); p.bxc = bc; }
      if (sc > p.sxc) { const d = Math.min(sc - p.sxc, 3e5); p.sxc = sc; hostSteal(id, d); }
    }
  }
  function onSts(m) {             // 친구: 모두의 점수·판정
    const rd = B.rd;
    if (!rd || m.r !== rd.round || !m.a) return;
    for (const id in m.a) {
      const p = rd.rp.get(id), x = m.a[id];
      if (!p || !x) continue;
      if (typeof x.x === "number" && isFinite(x.x)) p.x = Math.round(x.x);
      if (id === B.me) {
        if (typeof x.bc === "number") p.bce = x.bc;
        if (typeof x.sc === "number") p.sce = x.sc;
        if (typeof x.l === "number" && x.l > p.lostSeen) {      // 누가 내 점수를 뺏음
          const by = rd.rp.get(x.lb);
          lostPop(rd, x.l - p.lostSeen, by ? by.name : "상대", performance.now());
          p.lostSeen = x.l;
        }
        continue;
      }
      if (p.fin) continue;
      setNums(p, x);
      applyEv(p, x.ev);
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
  // 지금 내 게임에 걸린 효과 → game.bfx (빨라지기 배 · 커튼 · 흔들기 · 거울 0~1 · 총 맞은 줄 · 방패 자동 치기)
  function effects(rd, p) {
    let speed = 0, curtain = 0, wobble = 0, mirror = 0, block = -1, blockK = 0;
    rd.fx = rd.fx.filter((f) => p < f.t1 + 300);
    const sh = selfOn(rd, "shield", p);
    for (const f of rd.fx) {
      if (p < f.t0) continue;
      if (!f.chk) {                // 막 닿음: 방패를 들고 있으면 막음 · 총은 이때 줄을 정함
        f.chk = true;
        if (sh) { f.blocked = true; rd.pops.push({ t: `🛡️ 막음! (${f.name} 님의 ${(ITEMS[f.k] || ATK[f.k] || ATK.curtain).name})`, c: ITEMS.shield.color, p0: p }); }
        else if (f.k === "gun") f.lane = gunLane();
      }
      if (f.blocked) continue;
      const k = Math.min(1, (p - f.t0) / 250) * Math.max(0, Math.min(1, (f.t1 - p) / 400));
      if (f.k === "speed") speed = Math.max(speed, k);
      else if (f.k === "curtain") curtain = Math.max(curtain, k);
      else if (f.k === "mirror") mirror = Math.max(mirror, k);
      else if (f.k === "gun") { if (f.lane >= 0 && p < f.t1) { block = f.lane; blockK = Math.max(blockK, k); } }
      else wobble = Math.max(wobble, k);
    }
    const auto = sh && !rd.fin;
    return speed || curtain || wobble || mirror || block >= 0 || auto ? { speed: 1 + 0.65 * speed, curtain, wobble, mirror, block, blockK, auto } : null;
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
        if (me) B.room.send(null, stMsg(rd, me, ev));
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
    B.room.broadcast(stsMsg(rd));
  }
  function hostFin(id, res, quit) {
    const rd = B.rd;
    const p = rd && rd.rp.get(id);
    if (!p || p.fin) return;
    p.fin = true; p.quit = quit; p.res = res;
    if (res) p.s = res.score;
    const pl = B.players.get(id);
    if (pl && pl.view === "game") pl.view = "result";
    if (B.room) B.room.broadcast({ t: "fin", r: rd.round, id, res, quit, x: Math.round(p.x || 0) });     // x = 끝날 때의 아이템 점수 (끝난 사람은 더 안 바뀜)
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
    const rank = ranking(rd).map((p) => ({ id: p.id, sent: p.sent, got: p.got, x: Math.round(p.x || 0), used: p.used }));
    const msg = { t: "end", r: rd.round, rank };
    // 파티: 파티 점수를 순위표에 올림 (모두에게 나눠서 각자 컴퓨터에도 남음)
    if (rd.mode === "party" && rd.bkey) {
      const e = cleanEntry({ s: partyScore(rd), d: Date.now(), n: [...rd.rp.values()].map((p) => p.name), p: [...rd.rp.values()].map((p) => p.part), t: rd.title });
      if (e) {
        rd.pe = e;
        msg.pe = e;
        const base = B.board && B.board.key === rd.bkey ? B.board.list : myBoard(rd.bkey);
        B.board = { key: rd.bkey, list: mergeBoard(base, [e]), new: e.d + ":" + e.s };
      }
    }
    if (B.room) B.room.broadcast(msg);
    if (rd.pe) sendBoard();
    sendRoom(true);
    renderResult();
  }
  function onFinMsg(m) {
    const rd = B.rd;
    if (!rd || m.r !== rd.round) return;
    const p = rd.rp.get(m.id);
    if (!p) return;
    if (typeof m.x === "number" && isFinite(m.x)) p.x = Math.round(m.x);
    if (m.id === B.me) { renderResult(); return; }
    p.fin = true; p.quit = !!m.quit; p.res = cleanRes(m.res);
    if (p.res) p.s = p.res.score;
    renderResult();
  }
  function onEndMsg(m) {
    const rd = B.rd;
    if (!rd || m.r !== rd.round) return;
    rd.ended = true;
    for (const x of m.rank || []) {
      const p = rd.rp.get(x.id);
      if (!p) continue;
      p.sent = x.sent | 0; p.got = x.got | 0;
      if (typeof x.x === "number" && isFinite(x.x)) p.x = Math.round(x.x);
      if (typeof x.used === "number") p.used = x.used | 0;
    }
    if (m.pe) rd.pe = cleanEntry(m.pe);
    for (const p of rd.rp.values()) if (!p.fin) { p.fin = true; p.gone = true; }
    renderResult();
  }
  function ranking(rd) {
    const st = (p) => (p.gone && !p.res ? 2 : p.quit ? 1 : 0);
    return [...rd.rp.values()].sort((a, b) => st(a) - st(b) || total(b) - total(a) || ((b.res && b.res.acc) || 0) - ((a.res && a.res.acc) || 0));
  }
  // 게임 중 순위: 같은 점수면 같은 순위 (처음에 모두 0점이면 모두 1위 — 예전엔 들어온 차례대로 '3위 / 3명' 처럼 보였음)
  function rankMap(rank) {
    const m = new Map();
    let prev = null, r = 0;
    rank.forEach((x, i) => {
      const k = (x.gone && !x.res ? 2 : x.quit ? 1 : 0) + ":" + total(x);
      if (k !== prev) { r = i + 1; prev = k; }
      m.set(x.id, r);
    });
    return m;
  }
  // 팀 점수 = 팀원 점수(아이템 점수 포함)의 평균 · 파티 점수 = 모두의 합
  function teamScores(rd) {
    const sum = [0, 0], cnt = [0, 0];
    for (const p of rd.rp.values()) if (p.team === 0 || p.team === 1) { sum[p.team] += total(p); cnt[p.team]++; }
    return sum.map((v, i) => (cnt[i] ? Math.round(v / cnt[i]) : 0));
  }
  function partyScore(rd) { let s = 0; for (const p of rd.rp.values()) s += total(p); return s; }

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
    clearTimeout(B.boardT);
    B.room = null; B.role = null; B.hostId = null; B.recv = null; B.preparing = null; B.pickId = null;
    B.board = null;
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
    game.scoreAdj = myAdj(rd);                                   // 아이템으로 더하거나 뺀 점수까지 내 점수에
    game.scoreCol = selfOn(rd, "double", p) ? ITEMS.double.color : null;
    const lay = layout(rd, game);
    const rank = ranking(rd);
    const rankOf = rankMap(rank);
    if (lay.boards.length) for (const b of lay.boards) drawBoard(g, b, rd, st, p, rankOf.get(b.id), game);
    else drawMiniRank(g, rd, rank, game, rankOf);
    if (rd.atk) drawGauge(g, rd, game, p);
    if (rd.it) { drawShield(g, rd, game, p); drawItemSlot(g, rd, game, p); }
    drawHeader(g, rd, game, p, rankOf);
    drawWarn(g, rd, game, p);
    drawPops(g, rd, game, p);
    drawShots(g, rd, lay, game, p);
  }
  // 오른쪽 위 점수 아래: 개인전 = 내 순위 · 팀전 = 두 팀 점수 · 파티 = 파티 점수 (+ 순위표 1위)
  function drawHeader(g, rd, game, p, rankOf) {
    const R = game.W - 28;
    let y = 90;
    g.save();
    g.textAlign = "right";
    g.textBaseline = "top";
    if (rd.mode === "team") {
      const ts = teamScores(rd), me = rd.rp.get(B.me), mt = me ? me.team : null, lead = ts[0] === ts[1] ? -1 : ts[0] > ts[1] ? 0 : 1;
      for (const t of [0, 1]) {
        g.font = (t === mt ? "900 " : "700 ") + '16px "Malgun Gothic", sans-serif';
        g.fillStyle = TEAMS[t].color;
        g.fillText(`${t === lead ? "👑 " : ""}${TEAMS[t].name}${t === mt ? " (우리)" : ""}  ${fmtN(ts[t])}`, R, y);
        y += 22;
      }
      const sum = ts[0] + ts[1], bw = 180, f = sum > 0 ? ts[0] / sum : 0.5;      // 줄다리기 막대
      g.fillStyle = TEAMS[1].color;
      g.fillRect(R - bw, y + 2, bw, 5);
      g.fillStyle = TEAMS[0].color;
      g.fillRect(R - bw, y + 2, bw * f, 5);
      y += 14;
    } else if (rd.mode === "party") {
      const ps = partyScore(rd);
      g.font = '800 18px "Malgun Gothic", sans-serif';
      g.fillStyle = "#5ee7c8";
      g.fillText(`파티 점수 ${fmtN(ps)}`, R, y);
      y += 24;
      if (rd.best) {
        g.font = '600 13px "Malgun Gothic", sans-serif';
        g.fillStyle = ps > rd.best ? "#ffe27a" : "#9aa3cc";
        g.fillText(ps > rd.best ? "🏆 순위표 1위를 넘었어요!" : `순위표 1위 ${fmtN(rd.best)}`, R, y);
        y += 20;
      }
    } else {
      const myR = rankOf.get(B.me);
      if (myR) {
        g.font = '800 18px "Malgun Gothic", sans-serif';
        g.fillStyle = myR === 1 ? "#ffe27a" : "#eef0ff";
        g.fillText(`${myR}위 / ${rd.rp.size}명`, R, y);
        y += 24;
      }
    }
    if (rd.part && rd.part !== "all") {
      g.font = '700 13px "Malgun Gothic", sans-serif';
      g.fillStyle = "#b9c2ef";
      g.fillText("내 악기 " + partName(rd.part), R, y);
      y += 20;
    }
    if (rd.closedMsg) { g.font = '600 13px "Malgun Gothic", sans-serif'; g.fillStyle = "#ff9ab0"; g.fillText(rd.closedMsg, R, y); }
    g.restore();
  }
  // 아이템 칸: 노트 길 오른쪽 아래 (자리가 없으면 오른쪽 위)
  function slotRect(game) {
    const right = game.fx0 + game.fw;
    if (game.W - right >= 112) return { x: right + 26, y: game.lineY - 80, w: 66, h: 66, side: true };
    return { x: game.W - 94, y: 170, w: 66, h: 66, side: false };
  }
  function drawItemSlot(g, rd, game, p) {
    const it = rd.it, r = slotRect(game), info = it.held ? ITEMS[it.held] : null, gm = S().game;
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    g.save();
    const pop = it.grantP && p - it.grantP < 360 ? 1 + 0.28 * Math.sin((p - it.grantP) / 360 * Math.PI) : 1;
    g.translate(cx, cy);
    g.scale(pop, pop);
    g.translate(-cx, -cy);
    g.fillStyle = "rgba(9,12,28,0.88)";
    rrect(g, r.x, r.y, r.w, r.h, 14);
    g.fill();
    g.lineWidth = info ? 2.5 : 1.5;
    g.strokeStyle = info ? info.color : "rgba(160,170,220,0.35)";
    if (info) { g.shadowColor = info.color; g.shadowBlur = 12 + 6 * Math.sin(p * 0.008); }
    g.stroke();
    g.shadowBlur = 0;
    g.textAlign = "center";
    g.textBaseline = "middle";
    if (info) {
      g.font = info.txt ? '900 28px "Malgun Gothic", sans-serif' : '31px "Segoe UI Emoji", "Apple Color Emoji", "Malgun Gothic", sans-serif';
      g.fillStyle = info.color;
      g.fillText(info.icon, cx, cy + 1);
    } else if (gm) {                 // 다음 아이템까지: 콤보 고리
      const c = gm.combo % rd.ik, f = gm.combo > 0 ? c / rd.ik : 0;
      g.strokeStyle = "rgba(120,240,255,0.7)";
      g.lineWidth = 3;
      g.beginPath();
      g.arc(cx, cy, r.w / 2 - 9, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2);
      g.stroke();
      g.fillStyle = "rgba(200,210,255,0.75)";
      g.font = '800 13px "Malgun Gothic", sans-serif';
      g.fillText(`${gm.combo > 0 ? c : 0}/${rd.ik}`, cx, cy);
    }
    g.restore();
    g.save();
    g.textAlign = "center";
    g.textBaseline = "top";
    if (info) {
      g.font = '800 13px "Malgun Gothic", sans-serif';
      g.fillStyle = info.color;
      g.fillText(info.name, cx, r.y + r.h + 6);
      g.font = '600 11px "Malgun Gothic", sans-serif';
      g.fillStyle = "rgba(200,210,255,0.8)";
      g.fillText(game.touch ? "눌러서 쓰기" : keyName(it.key) + " 로 쓰기", cx, r.y + r.h + 23);
    } else {
      g.font = '600 11px "Malgun Gothic", sans-serif';
      g.fillStyle = "rgba(200,210,255,0.55)";
      g.fillText(`${rd.ik} 콤보마다 아이템`, cx, r.y + r.h + 6);
    }
    // 켜진 내 효과 (방패·점수 두 배·점수 뺏기): 남은 초
    it.my = it.my.filter((f) => p < f.t1);
    let y = r.side ? r.y - 30 : r.y + r.h + 42;
    for (const f of it.my) {
      const inf = ITEMS[f.k], left = Math.max(0, (f.t1 - p) / 1000), fr = left / inf.dur;
      g.fillStyle = "rgba(9,12,28,0.8)";
      rrect(g, cx - 50, y, 100, 24, 8);
      g.fill();
      g.fillStyle = inf.color;
      g.globalAlpha = 0.35;
      rrect(g, cx - 50, y, 100 * fr, 24, 8);
      g.fill();
      g.globalAlpha = 1;
      g.font = '800 12px "Malgun Gothic", sans-serif';
      g.textBaseline = "middle";
      g.fillText(fit(g, `${inf.icon} ${inf.name} ${left.toFixed(1)}`, 94), cx, y + 12.5);
      g.textBaseline = "top";
      y += r.side ? -28 : 28;
    }
    // 알림 (아이템이 없어요 · 칠 상대가 없어요)
    if (it.msg && p - it.msg.p0 < 1800) {
      g.globalAlpha = Math.min(1, (1800 - (p - it.msg.p0)) / 300);
      g.font = '700 13px "Malgun Gothic", sans-serif';
      g.fillStyle = "#ffd9e1";
      g.textAlign = r.side ? "left" : "right";
      g.fillText(fit(g, it.msg.t, 260), r.side ? r.x : r.x + r.w, r.y + r.h + 42);
      g.globalAlpha = 1;
    }
    g.restore();
  }
  // 방패를 든 동안: 노트 길 둘레가 하늘색으로 빛남
  function drawShield(g, rd, game, p) {
    const f = rd.it.my.find((x) => x.k === "shield" && p >= x.t0 && p < x.t1);
    if (!f) return;
    const k = Math.min(1, (p - f.t0) / 200) * Math.min(1, (f.t1 - p) / 300);
    g.save();
    g.globalAlpha = k * (0.55 + 0.25 * Math.sin(p * 0.01));
    g.strokeStyle = ITEMS.shield.color;
    g.lineWidth = 4;
    g.shadowColor = ITEMS.shield.color;
    g.shadowBlur = 22;
    g.strokeRect(game.fx0 - 7, 6, game.fw + 14, game.H - 12);
    g.restore();
  }
  // 떠오르는 글 (막음! · 방패! 등) · 점수 바꾸기 알림 · 점수 뺏기(뺏음 / 뺏김)
  function drawPops(g, rd, game, p) {
    const cx = game.fx0 + game.fw / 2;
    g.save();
    g.textAlign = "center";
    g.textBaseline = "middle";
    rd.pops = rd.pops.filter((q) => p - q.p0 < 1400).slice(-4);
    rd.pops.forEach((q, i) => {
      const k = (p - q.p0) / 1400;
      g.globalAlpha = k < 0.75 ? 1 : (1 - k) / 0.25;
      g.font = '900 20px "Malgun Gothic", sans-serif';
      g.fillStyle = q.c || "#fff";
      g.shadowColor = "rgba(0,0,0,0.7)";
      g.shadowBlur = 8;
      g.fillText(fit(g, q.t, Math.max(240, game.fw + 120)), cx, game.H * 0.52 - 70 * k - i * 28);
    });
    g.shadowBlur = 0;
    g.globalAlpha = 1;
    const bn = rd.banner;
    if (bn && p - bn.p0 < 2600) {
      const k = (p - bn.p0) / 2600, bw = Math.min(game.W - 40, 560), bh = 64, y = game.H * 0.3;
      g.globalAlpha = k < 0.85 ? Math.min(1, (p - bn.p0) / 160) : (1 - k) / 0.15;
      g.fillStyle = "rgba(8,30,28,0.92)";
      rrect(g, cx - bw / 2, y - bh / 2, bw, bh, 14);
      g.fill();
      g.strokeStyle = ITEMS.swap.color;
      g.lineWidth = 2;
      g.stroke();
      g.fillStyle = ITEMS.swap.color;
      g.font = '900 19px "Malgun Gothic", sans-serif';
      g.fillText(fit(g, `🔀 점수 바꾸기! ${bn.a} ↔ ${bn.b}`, bw - 24), cx, y - 11);
      g.fillStyle = "#dffaf3";
      g.font = '700 13px "Malgun Gothic", sans-serif';
      g.fillText(fit(g, `${fmtN(bn.ta)} ↔ ${fmtN(bn.tb)}${bn.from ? " · " + bn.from + " 님이 썼어요" : ""}`, bw - 24), cx, y + 15);
      g.globalAlpha = 1;
    }
    const R = game.W - 28;
    g.textAlign = "right";
    g.textBaseline = "top";
    if (rd.gain && p - rd.gain.p < 1200) {
      g.globalAlpha = Math.min(1, (1200 - (p - rd.gain.p)) / 300);
      g.font = '800 15px "Malgun Gothic", sans-serif';
      g.fillStyle = ITEMS.steal.color;
      g.fillText(`🧲 +${fmtN(rd.gain.sum)} 뺏는 중`, R - 230, 30);
      g.globalAlpha = 1;
    }
    if (rd.lost && p - rd.lost.p < 1400) {
      g.globalAlpha = Math.min(1, (1400 - (p - rd.lost.p)) / 300);
      g.font = '800 15px "Malgun Gothic", sans-serif';
      g.fillStyle = "#ff8fa8";
      g.fillText(fit(g, `🧲 ${rd.lost.by} 님이 점수를 뺏는 중 −${fmtN(rd.lost.sum)}`, 340), R - 230, 52);
      g.globalAlpha = 1;
    }
    g.restore();
  }
  function layout(rd, game) {
    const W = game.W, H = game.H, fx0 = game.fx0, fw = game.fw;
    const key = W + "x" + H + ":" + Math.round(fx0) + ":" + Math.round(fw);
    if (rd.lay && rd.lay.key === key) return rd.lay;
    const others = rd.roster.filter((id) => id !== B.me);
    const gw = rd.items ? 112 : rd.atk ? 40 : 0;          // 노트 길 오른쪽: 아이템 칸 · 예전 공격 막대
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
    const tcol = pl.team === 0 || pl.team === 1 ? TEAMS[pl.team].color : null;      // 팀전: 팀 색 테두리
    const shOn = pl.fxs && pl.fxs.shield > p && !pl.fin;
    g.save();
    g.fillStyle = "rgba(9,12,28,0.82)";
    rrect(g, x, y, w, h, 12);
    g.fill();
    g.lineWidth = hit > 0 ? 2 + 2 * hit : tcol ? 2.5 : 1.5;
    g.strokeStyle = hit > 0 ? `rgba(255,90,120,${0.5 + 0.5 * hit})` : shOn ? ITEMS.shield.color : tcol || pl.color + "99";
    if (shOn) { g.shadowColor = ITEMS.shield.color; g.shadowBlur = 14; }
    g.stroke();
    g.shadowBlur = 0;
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
    const tag = (pl.part && pl.part !== "all" ? PARTS[pl.part].icon + " " : "") + (pl.mods ? " 🔧" : "");
    g.fillText(fit(g, pl.name + (tag ? " " + tag : ""), w - 34), x + 30, y + 16.5);
    g.fillStyle = "#eef0ff";
    g.font = '700 12px "Malgun Gothic", sans-serif';
    g.fillText(String(total(pl)).padStart(7, "0"), x + 9, y + 36);
    g.textAlign = "right";
    g.fillStyle = "#9aa3cc";
    g.fillText(pl.c >= 2 ? pl.c + " 콤보" : "", x + w - 9, y + 36);
    g.textAlign = "left";
    if (tcol) { g.fillStyle = tcol; g.fillRect(x + 12, y + 2, w - 24, 3); }
    // 노트 창 (0.4초 늦게: 그 사이에 판정이 도착)
    const fx = x + 7, fy = y + 48, fwid = w - 14, fh = h - 55;
    g.beginPath();
    g.rect(fx, fy, fwid, fh);
    g.clip();
    g.fillStyle = "rgba(14,18,40,0.95)";
    g.fillRect(fx, fy, fwid, fh);
    const ch = pl.ch || rd.ch;
    const L = rd.lanes, lw = fwid / L, lineY = fy + fh - 14, pps = (lineY - fy) / MINI_T, vt = st - MINI_DELAY;
    // 노트 효과 (1.6.0): 친구도 같은 판·같은 효과라 내 게임의 '내려오는 자리' 를 그대로 씀 (악기가 달라 판이 다르면 효과 없이)
    const at = game && game.scroll && ch === rd.ch ? (t) => game.scroll.at(t) : (t) => t, sv = at(vt);
    g.fillStyle = "rgba(255,255,255,0.05)";
    for (let l = 1; l < L; l++) g.fillRect(fx + l * lw - 0.5, fy, 1, fh);
    const cols = palette(L), notes = ch.notes, ord = ch.ord, nh = Math.max(4, Math.min(9, lw * 0.3));
    const k0 = lowerBound(ch.ts, vt - 0.5 - ch.maxHold), tTop = sv + MINI_T + 0.1;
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
    // 공격받는 중 · 켠 아이템 (방패·점수 두 배·점수 뺏기)
    if (!pl.fin) {
      const tags = [];
      if (pl.fxUntil > p) { const a = ITEMS[pl.fxK] || ATK[pl.fxK] || ATK.curtain; tags.push(["⚡ " + a.name, a.color]); }
      for (const k of ["shield", "double", "steal"]) if (pl.fxs && pl.fxs[k] > p) tags.push([ITEMS[k].icon + " " + ITEMS[k].name, ITEMS[k].color]);
      g.globalAlpha = 0.9;
      g.font = '800 11px "Malgun Gothic", sans-serif';
      g.textAlign = "center";
      tags.slice(0, 3).forEach(([t, c], i) => { g.fillStyle = c; g.fillText(fit(g, t, fwid - 4), fx + fwid / 2, fy + 12 + i * 14); });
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
      g.fillStyle = p.id === B.me ? "#ffe27a" : p.team === 0 || p.team === 1 ? TEAMS[p.team].color : p.color;
      g.fillText(fit(g, `${(rankOf && rankOf.get(p.id)) || i + 1}. ${p.name}  ${fmtN(total(p))}${p.quit ? " (나감)" : ""}`, Math.max(120, game.fx0 - 40)), 28, y);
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
      const a = ITEMS[f.k] || ATK[f.k] || ATK.curtain;
      if (f.blocked) continue;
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
      const col = (ITEMS[s.k] || ATK[s.k] || ATK.curtain).color;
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
    renderMe();
    renderBoard();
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
        (p.mods ? `<span class='bTag mod' title='모드를 켜고 있어요 (${p.mods}개)'>🔧 모드</span>` : "") +
        (B.opts.mode === "team" && (p.team === 0 || p.team === 1) ? `<span class='bTag bTeamTag' style='background:${TEAMS[p.team].color}'>${TEAMS[p.team].short}</span>` : "") +
        (usesParts() && p.part && PARTS[p.part] ? `<span class='bTag bPartTag'>${esc(partName(p.part))}</span>` : "");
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
    html += optsHtml();
    box.innerHTML = html;
    for (const b of box.querySelectorAll(".bDiffs .diff")) b.onclick = () => {
      if (B.role !== "host" || B.phase === "game") return;
      B.diff = b.dataset.d;
      autoParts();                 // 난이도마다 악기 노트가 없을 수 있어서
      sendRoom(true);
      render();
      askBoards();
    };
    renderStart();
  }
  // 방 설정 글 (모두에게 보임): 방식 · 아이템 · 아이템 목록 (예전 방장의 방은 '방해 공격')
  function optsHtml() {
    const o = B.opts || {};
    if (o.items === undefined && !o.mode) return `<div class="dim small bAtkNow">방해 공격: <b>${o.atk ? "켜짐" : "꺼짐"}</b></div>`;
    const mode = MODES[o.mode] ? o.mode : "ffa";
    let h = `<div class="dim small bAtkNow">방식: <b>${MODES[mode]}</b> · 아이템: <b>${o.items ? `켜짐 (${o.ik || 40} 콤보마다)` : "꺼짐"}</b></div>`;
    if (mode !== "ffa") h += `<div class="dim small bModeNow">${esc(MODE_HELP[mode])}</div>`;
    if (o.items) {
      const ks = mode === "party" ? PARTY_ITEMS : ITEM_KINDS;
      h += `<div class="bItemList">${ks.map((k) => `<span title="${esc(ITEMS[k].desc)}"><b style="color:${ITEMS[k].color}">${ITEMS[k].icon}</b> ${ITEMS[k].name}</span>`).join(" · ")}` +
        `<div class="dim">콤보를 이으면 아이템이 하나 생겨요 (하나만 가질 수 있어요). <b>스페이스</b>로 써요 (스페이스가 줄 키면 Enter). 아이템에 마우스를 올리면 설명이 나와요.</div></div>`;
    }
    return h;
  }
  // 내 팀 · 내 악기 (팀전·파티)
  function renderMe() {
    const box = $("#bMe");
    if (!box) return;
    const team = B.opts.mode === "team", parts = usesParts();
    box.hidden = !B.room || !(team || parts);
    if (box.hidden) { box.innerHTML = ""; return; }
    const me = B.players.get(B.me) || {}, lock = B.phase === "game";
    let h = "";
    if (team) {
      h += `<div class="bOptRow"><span class="bOptK">내 팀</span><div class="seg bTeams">${[0, 1].map((t) =>
        `<button data-t="${t}" class="${me.team === t ? "on" : ""}" style="--tc:${TEAMS[t].color}"${lock ? " disabled" : ""}>${TEAMS[t].name}</button>`).join("")}</div>` +
        (B.role === "host" ? `<button class="small bShuffle"${lock ? " disabled" : ""} title="팀을 무작위로 섞어요">🔀 팀 섞기</button>` : "") + "</div>";
    }
    if (parts) {
      h += `<div class="bOptRow"><span class="bOptK">내 악기</span><div class="seg bParts">${PART_KEYS.map((k) => {
        const n = partCount(k), lv = partLevel(k), ok = !!B.song && n > 0;
        return `<button data-p="${k}" class="${me.part === k ? "on" : ""}"${!ok || lock ? " disabled" : ""} title="${ok ? `${PARTS[k].name} 노트 ${n}개` : "이 노래·난이도에는 이 악기 노트가 없어요"}">${PARTS[k].icon} ${PARTS[k].name}${ok && lv != null ? ` <small>${lv}</small>` : ""}</button>`;
      }).join("")}</div></div>`;
      if (!B.song) h += "<div class='dim small'>노래를 고르면 악기마다 노트가 생겨요.</div>";
      else if (!B.song.parts) h += "<div class='dim small'>이 노래는 악기를 나눌 분석 자료가 없어서 모두 '전체' 판으로 해요.</div>";
      else h += `<div class='dim small'>같은 악기를 여럿이 골라도 돼요. 아무도 안 고른 악기는 노래 소리로만 나와요.${B.song.parts.bass ? "" : " 베이스는 악기를 나눠 분석한 노래(내 PC 판·정밀 분석)에만 있어요."}</div>`;
    }
    box.innerHTML = h;
    for (const b of box.querySelectorAll(".bTeams button")) b.onclick = () => pickTeam(+b.dataset.t);
    for (const b of box.querySelectorAll(".bParts button")) b.onclick = () => pickPart(b.dataset.p);
    const sh = box.querySelector(".bShuffle");
    if (sh) sh.onclick = shuffleTeams;
  }
  // 파티 순위표 (로비 · 결과)
  function boardHtml(list, nw) {
    if (!list || !list.length) return "<div class='dim small'>아직 기록이 없어요. 첫 기록을 남겨 보세요!</div>";
    const medal = ["🥇", "🥈", "🥉"];
    return list.map((e, i) => `<div class="bbRow${nw && nw === e.d + ":" + e.s ? " new" : ""}"><span class="rk">${medal[i] || i + 1}</span>` +
      `<span class="nm">${esc(e.n.map((n, j) => (PARTS[e.p[j]] ? PARTS[e.p[j]].icon : "") + n).join(" · "))}</span>` +
      `<span class="dt dim">${esc(new Date(e.d).toLocaleDateString())}</span><span class="sc">${fmtN(e.s)}</span></div>`).join("");
  }
  function renderBoard() {
    const box = $("#bBoard");
    if (!box) return;
    box.hidden = !B.room || B.opts.mode !== "party" || !B.song;
    if (box.hidden) return;
    const key = boardKey(), list = B.board && B.board.key === key ? B.board.list : myBoard(key);
    box.innerHTML = `<div class="niSub">🏆 파티 순위표 <span class="dim small">(${esc(DIFF_NAME[B.diff] || "")} · ${B.song.lanes}키 · 방에 있는 사람들의 기록을 합쳐서 보여 줘요)</span></div>` +
      boardHtml(list, B.board && B.board.key === key ? B.board.new : null);
  }
  function renderHostPick() {
    const host = B.role === "host";
    $("#bHostPick").hidden = !host;
    $("#bHostPick").parentElement.classList.toggle("host", host);
    if (!host) return;
    const lock = B.phase === "game", o = B.opts;
    $("#bMode").innerHTML = Object.keys(MODES).map((m) => `<button data-m="${m}" class="${o.mode === m ? "on" : ""}"${lock ? " disabled" : ""}>${MODES[m]}</button>`).join("");
    for (const b of $("#bMode").querySelectorAll("button")) b.onclick = () => setMode(b.dataset.m);
    $("#bModeHelp").textContent = MODE_HELP[o.mode] || MODE_HELP.ffa;
    $("#bItems").checked = !!o.items;
    $("#bItems").disabled = lock;
    $("#bIkRow").hidden = !o.items;
    $("#bIk").innerHTML = ITEM_KS.map((k) => `<button data-k="${k}" class="${o.ik === k ? "on" : ""}"${lock ? " disabled" : ""}>${k} 콤보</button>`).join("");
    for (const b of $("#bIk").querySelectorAll("button")) b.onclick = () => setIk(+b.dataset.k);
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
    $("#brSub").textContent = `${rd.mode !== "ffa" ? MODES[rd.mode] + " · " : ""}${DIFF_NAME[rd.diff] || ""} ${c.level}${rd.part !== "all" ? " (" + PARTS[rd.part].name + ")" : ""} · ${rd.lanes}키 · ${rd.rp.size}명` +
      (rd.ended ? " · 최종 순위" : !B.room ? " · 방과 연결이 끊겨서 마지막으로 받은 점수예요" : " · 다른 사람이 끝나기를 기다리는 중…");
    // 팀전: 이긴 팀 · 파티: 파티 점수와 순위표 자리
    let th = "";
    if (rd.mode === "team") {
      const ts = teamScores(rd), w = ts[0] === ts[1] ? -1 : ts[0] > ts[1] ? 0 : 1, me = rd.rp.get(B.me);
      th = `<div class="brTeamWin">${rd.ended ? (w < 0 ? "무승부!" : `🏆 ${TEAMS[w].name} 승리!${me && me.team === w ? " (우리 팀)" : ""}`) : "팀 점수 (아직 하는 사람이 있어요…)"}</div>` +
        `<div class="brTeams">${[0, 1].map((t) => `<div class="brTeamBox${rd.ended && t === w ? " win" : ""}" style="--tc:${TEAMS[t].color}"><b>${TEAMS[t].name}</b><span class="sc">${fmtN(ts[t])}</span>` +
        `<small>${[...rd.rp.values()].filter((p) => p.team === t).map((p) => esc(p.name)).join(" · ")}</small></div>`).join("")}</div>` +
        "<div class='dim small'>팀 점수 = 팀원 점수(아이템 점수 포함)의 평균</div>";
    } else if (rd.mode === "party") {
      const ps = rd.pe && rd.ended ? rd.pe.s : partyScore(rd);
      let place = "";
      if (rd.pe && B.board && B.board.key === rd.bkey) {
        const i = B.board.list.findIndex((e) => e.d === rd.pe.d && e.s === rd.pe.s);
        place = i >= 0 ? ` · 순위표 <b>${i + 1}위</b>${i === 0 ? " 🏆" : ""}` : " · 순위표 10위 밖";
      }
      th = `<div class="brTeamWin">🎉 파티 점수 <b>${fmtN(ps)}</b>${place}</div><div class="dim small">파티 점수 = 모두의 점수를 더한 것${rd.ended ? "" : " (아직 하는 사람이 있어요…)"}</div>`;
    }
    $("#brTeam").hidden = !th;
    $("#brTeam").innerHTML = th;
    const rank = ranking(rd);
    const medal = ["🥇", "🥈", "🥉"], extra = rd.atk || rd.items;
    $("#brRank").classList.toggle("atk", !!extra);
    $("#brRank").innerHTML = `<div class="brRow brHead"><span>순위</span><span>이름</span><span>점수</span><span>정확도</span><span>최대 콤보</span><span>완벽 · 좋음 · 아쉬움 · 놓침</span>${rd.atk ? "<span>공격 보냄 · 받음</span>" : rd.items ? (rd.mode === "party" ? "<span>아이템 씀</span>" : "<span title=\"쓴 아이템 수 · 맞은 공격 수\">아이템 씀 · 맞음</span>") : ""}</div>` +
      rank.map((p, i) => {
        const r = p.res;
        const playing = !p.fin && !p.gone;
        const st = p.gone ? "<span class='dim'>연결 끊김</span>" : p.quit ? "<span class='dim'>나감</span>" : playing ? "<span class='dim'>하는 중…</span>" : "";
        const cnt = r ? `${r.counts.perfect} · ${r.counts.good} · ${r.counts.ok} · ${r.counts.miss}` : "";
        const tags = (p.team === 0 || p.team === 1 ? ` <span class='bTag bTeamTag' style='background:${TEAMS[p.team].color}'>${TEAMS[p.team].short}</span>` : "") +
          (p.part && p.part !== "all" ? ` <span class='bTag bPartTag'>${esc(partName(p.part))}</span>` : "");
        const xs = p.x ? `<small class="brX ${p.x > 0 ? "up" : "down"}">아이템 ${p.x > 0 ? "+" : "−"}${fmtN(Math.abs(p.x))}</small>` : "";
        return `<div class="brRow${p.id === B.me ? " me" : ""}"><span class="brRk">${rd.ended && !p.quit && !p.gone && rd.mode !== "party" ? (medal[i] || i + 1) : i + 1}</span>
          <span class="brNm"><i style="background:${esc(p.color)}"></i>${esc(p.name)}${p.id === B.me ? " <span class='bTag me'>나</span>" : ""}${p.mods ? " <span class='bTag mod'>🔧</span>" : ""}${tags} ${st}</span>
          <span class="brSc">${fmtN(total(p))}${xs}</span><span>${r ? (r.acc * 100).toFixed(2) + "%" : (p.a * 100).toFixed(1) + "%"}</span>
          <span>${r ? r.combo : p.mc}${r && r.allperfect ? " 모두 완벽" : r && r.full ? " 풀 콤보" : ""}</span><span class="dim">${cnt}</span>${rd.atk ? `<span class="dim">${p.sent} · ${p.got}</span>` : rd.items ? `<span class="dim">${rd.mode === "party" ? p.used : p.used + " · " + p.got}</span>` : ""}</div>`;
      }).join("");
    const me = rd.rp.get(B.me);
    const myX = me && me.x ? ` (게임 ${fmtN(me.res ? me.res.score : me.s)} ${me.x > 0 ? "+" : "−"} 아이템 ${fmtN(Math.abs(me.x))})` : "";
    $("#brMine").innerHTML = me && me.res ? `<span class="brGrade ${me.quit ? "g-e" : esc(me.res.gradeCls)}">${me.quit ? "나감" : esc(me.res.grade)}</span> 내 점수 <b>${fmtN(total(me))}</b>${myX} · 정확도 ${(me.res.acc * 100).toFixed(2)}%${me.quit ? " · 중간에 그만둠" : ""}` : "";
    const showB = rd.mode === "party" && !!rd.bkey;
    $("#brBoard").hidden = !showB;
    if (showB) {
      const list = B.board && B.board.key === rd.bkey ? B.board.list : myBoard(rd.bkey);
      $("#brBoard").innerHTML = "<div class='niSub'>🏆 파티 순위표</div>" + boardHtml(list, rd.pe ? rd.pe.d + ":" + rd.pe.s : null);
    }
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
    $("#bItems").onchange = () => setItems($("#bItems").checked);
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
    _t: { startRound, pickSong, keepSong, dropSong, backToLobby, askQuit, doQuit, closeQuit, myEnd, fireAttack, ranking, effects, leaveRoom,
      // 1.7.0
      useItem, give: (k) => { const rd = B.rd; if (rd && rd.it) grant(rd, performance.now(), k); return !!(rd && rd.it && rd.it.held); },
      setMode, setItems, setIk, pickPart, pickTeam, shuffleTeams, teamScores, partyScore, total, boardKey, loadBoards, slotRect, ITEMS, PARTS },
  };
})();
