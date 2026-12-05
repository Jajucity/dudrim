/* 두드림 모드 (1.4): 모드 불러오기 · 깊은 개조(찾아 바꾸기) · 모드 API · 저장 · 안전하게 켜기
   index.html 에서 가장 먼저 불러옴. 게임 파일(<script type="dudrim/core">)은 boot() 가 차례로 불러옴:
     켜 둔 모드를 먼저 읽고(등록: dudrim.on·patch·css·setting) → 깊은 개조가 있는 파일은 글로 받아 바꾼 뒤 → 게임 파일을 차례로 실행.
   모드 하나가 고장 나거나(오류) 새 판과 맞지 않으면(찾을 글이 없음) 그 모드만 끄고 나머지는 그대로 켬.
   켜다가 멈추면 다음에 켤 때 '모드 끄고 켜기'를 물음. 저장: 사이트판·친구판 = 이 브라우저, 내 PC 판 = 자료 폴더 '모드'. */
(function () {
  "use strict";
  const VERSION = "1.6.0";
  const cls = document.body.classList;
  const EDITION = cls.contains("site") ? "site" : cls.contains("friend") ? "friend" : "pc";
  const WEB = EDITION !== "pc";
  // 깊은 개조로 바꿀 수 있는 파일 (이 판에서 쓰는 것만 실제로 바뀜)
  const FILES = ["index.html", "style.css", "game.js", "app.js", "mods-ui.js", "engine.js", "backend-web.js", "backend-server.js", "link-local.js", "battle.js", "battle-net.js", "notecode.js", "notedraw.js"];
  const EVENTS = ["ready", "songs", "chart", "start", "frame", "hit", "pause", "resume", "end", "quit", "key", "setting"];
  const LSK = "dudrim.mods", BOOTK = "dudrim.boot", DATAK = "dudrim.mod.";
  const WS_DEFAULT = EDITION === "site" ? "mods/" : "https://jajucity.github.io/dudrim/mods/";

  // ── 모드 머리말: "// ==두드림 모드==" 와 "// ==/두드림 모드==" 사이의 "// @이름 값" 줄 ──
  const META_KEYS = {
    "이름": "name", name: "name", "버전": "version", version: "version", "만든이": "author", author: "author",
    "설명": "desc", description: "desc", desc: "desc", "게임": "game", game: "game", "순서": "order", order: "order",
  };
  function parseMeta(code) {
    const m = { name: "", version: "", author: "", desc: "", game: "", order: 0 };
    code = String(code || "");
    const a = code.indexOf("==두드림 모드=="), b = code.indexOf("==/두드림 모드==");
    const head = a >= 0 && b > a ? code.slice(a, b) : code.slice(0, 3000);
    for (const line of head.split(/\r?\n/)) {
      const r = /^\s*\/\/\s*@(\S+)[ \t]+(.*?)\s*$/.exec(line);
      if (!r) continue;
      const k = META_KEYS[r[1]] || META_KEYS[r[1].toLowerCase()];
      if (k && !m[k]) m[k] = r[2];
    }
    m.order = Number(m.order) || 0;
    if (!m.name) m.name = "이름 없는 모드";
    return m;
  }
  // "1.10.2" 처럼 숫자 버전 견주기 (a < b 면 음수)
  function verCmp(a, b) {
    const x = String(a || "0").split(/[^0-9]+/).filter(Boolean).map(Number), y = String(b || "0").split(/[^0-9]+/).filter(Boolean).map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; }
    return 0;
  }
  function newId() {
    const d = new Date(), p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${Math.random().toString(16).slice(2, 6)}`;
  }

  // ── 저장 ── 기록 하나 = { id, code, on, src(new·file·workshop), ws, wsVer, added, trusted }
  const WebStore = {
    async list() {
      let a = [];
      try { a = JSON.parse(localStorage.getItem(LSK) || "[]"); } catch (e) { a = []; }
      if (!Array.isArray(a)) a = [];
      for (const r of a) { try { r.data = JSON.parse(localStorage.getItem(DATAK + r.id) || "{}") || {}; } catch (e) { r.data = {}; } }
      return a;
    },
    _all() { try { const a = JSON.parse(localStorage.getItem(LSK) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } },
    _put(a) { localStorage.setItem(LSK, JSON.stringify(a.map(({ data, ...r }) => r))); },
    async save(rec) {
      const a = this._all(), r = { ...rec };
      delete r.data;
      if (!r.id) r.id = newId();
      const i = a.findIndex((x) => x.id === r.id);
      if (i >= 0) a[i] = { ...a[i], ...r }; else a.push({ added: Date.now(), ...r });
      this._put(a);
      return r.id;
    },
    async state(id, part) { const a = this._all(), r = a.find((x) => x.id === id); if (r) { Object.assign(r, part); this._put(a); } },
    async remove(id) { this._put(this._all().filter((x) => x.id !== id)); localStorage.removeItem(DATAK + id); },
    async setData(id, data) { localStorage.setItem(DATAK + id, JSON.stringify(data || {})); },
  };
  const PcStore = {
    async _post(path, body) {
      const r = await fetch(path, { method: "POST", headers: { "X-Dudrim": "1", "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
      let j = null;
      try { j = await r.json(); } catch (e) { /* 없음 */ }
      if (!r.ok) throw new Error((j && j.error) || ("오류 " + r.status));
      return j;
    },
    async list() {
      const r = await fetch("/api/mods", { cache: "no-store" });
      if (!r.ok) throw new Error("모드 목록을 읽지 못했어요");
      const j = await r.json();
      PcStore.dir = j.dir || "";
      return Array.isArray(j.mods) ? j.mods : [];
    },
    async save(rec) { const { data, ...r } = rec; return (await this._post("/api/mods/save", r)).id; },
    async state(id, part) { await this._post(`/api/mods/${encodeURIComponent(id)}/state`, part); },
    async remove(id) { await this._post(`/api/mods/${encodeURIComponent(id)}/delete`, {}); },
    async setData(id, data) { await this._post(`/api/mods/${encodeURIComponent(id)}/data`, { data: data || {} }); },
  };
  const Store = WEB ? WebStore : PcStore;

  // ── 모드 하나가 돌 때의 상태 ──
  // status: off(꺼짐) · on(켜짐) · error(오류) · mismatch(새 판과 맞지 않음) · old(게임이 더 새 판이어야 함) · safe(이번엔 모드 없이 켬)
  const mods = [];            // 모든 기록 (켜짐·꺼짐 다)
  let active = [];            // 이번에 켜진 모드 (차례대로)
  const patched = {};         // 바뀐 파일 → 글
  let workerText = null;      // engine-worker.js (engine.js 를 바꾼 때만)
  let readyApp = null, booted = false, safeRun = false, dirty = false;
  const listeners = new Set();     // 모드 칸이 상태 바뀜을 듣는 곳

  function entry(rec) {
    return {
      rec, meta: parseMeta(rec.code), status: "off", msg: "", handlers: {}, patches: [], css: [], settings: [], buttons: [],
      data: rec.data && typeof rec.data === "object" ? rec.data : {}, errors: 0, lastErr: "", files: [],
    };
  }
  function changed() { for (const f of listeners) { try { f(); } catch (e) { console.error(e); } } }

  // 오류 글에서 모드 파일 몇 번째 줄인지 (blob 주소:줄:칸)
  function lineOf(err, url) {
    const s = String((err && err.stack) || "");
    if (!url) return 0;
    const i = s.indexOf(url);
    if (i < 0) return 0;
    const r = /^:(\d+):\d+/.exec(s.slice(i + url.length));
    return r ? Math.max(1, Number(r[1]) - 1) : 0;
  }
  function errText(e, line) {
    const msg = (e && e.message) || String(e);
    return (line ? `${line}번째 줄: ` : "") + msg;
  }

  // 모드 하나에게 주는 dudrim 도구
  function makeApi(m, dry) {
    const api = {
      id: m.rec.id,
      get name() { return m.meta.name; },
      game: { version: VERSION, edition: EDITION },
      on(ev, fn) {
        if (!EVENTS.includes(ev)) throw new Error(`모르는 이벤트 '${ev}' (쓸 수 있는 것: ${EVENTS.join(", ")})`);
        if (typeof fn !== "function") throw new Error(`dudrim.on('${ev}', …): 두 번째는 함수여야 해요`);
        (m.handlers[ev] = m.handlers[ev] || []).push(fn);
        return api;
      },
      patch(file, find, replace, opt) {
        if (!FILES.includes(file)) throw new Error(`dudrim.patch: '${file}' 은 바꿀 수 없는 파일이에요 (바꿀 수 있는 것: ${FILES.join(", ")})`);
        if (!(typeof find === "string" && find) && !(find instanceof RegExp)) throw new Error("dudrim.patch: 찾을 글(문자열이나 정규식)이 비었어요");
        if (typeof replace !== "string" && typeof replace !== "function") throw new Error("dudrim.patch: 바꿀 글은 문자열이나 함수여야 해요");
        m.patches.push({ file, find, replace, all: !!(opt && opt.all) });
        return api;
      },
      css(text) { m.css.push(String(text || "")); return api; },
      setting(key, o) {
        o = o || {};
        if (!key || typeof key !== "string") throw new Error("dudrim.setting: 이름(key)이 필요해요");
        const type = ["toggle", "number", "range", "choice", "color", "text"].includes(o.type) ? o.type : "toggle";
        m.settings = m.settings.filter((s) => s.key !== key);
        m.settings.push({ key, type, label: String(o.label || key), def: o.default, min: o.min, max: o.max, step: o.step, choices: o.choices, hint: o.hint ? String(o.hint) : "" });
        return api;
      },
      get(key, def) {
        if (Object.prototype.hasOwnProperty.call(m.data, key)) return m.data[key];
        const s = m.settings.find((x) => x.key === key);
        return s && s.def !== undefined ? s.def : def;
      },
      set(key, v) {
        if (dry) return api;
        m.data[key] = v;
        saveData(m);
        return api;
      },
      toast(msg, ms) { if (!dry) toast(msg, ms); return api; },
      button(o) {
        o = o || {};
        if (typeof o.onClick !== "function") throw new Error("dudrim.button: onClick 함수가 필요해요");
        m.buttons.push({ label: String(o.label || m.meta.name), where: ["home", "song", "pause"].includes(o.where) ? o.where : "home", onClick: o.onClick, title: o.title ? String(o.title) : "" });
        if (!dry && readyApp) changed();
        return api;
      },
      get app() { return window.__dudrim; },
      get Dudrim() { return window.Dudrim; },
      log(...a) { console.log(`[모드 ${m.meta.name}]`, ...a); },
    };
    return api;
  }

  let dataTimers = new Map();
  function saveData(m) {
    clearTimeout(dataTimers.get(m.rec.id));
    dataTimers.set(m.rec.id, setTimeout(() => { Store.setData(m.rec.id, m.data).catch((e) => console.warn("모드 값 저장 못 함", e)); }, 300));
  }
  function toast(msg, ms) {
    const t = document.getElementById("toast");
    if (!t) return;
    t.textContent = String(msg);
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.hidden = true; }, ms || 3500);
  }

  // 모드 코드를 함수로 (blob 스크립트로 불러서 문법 오류의 줄 번호를 알 수 있게)
  window.__dudrimModFn = window.__dudrimModFn || {};
  let modSeq = 0;
  function compile(code) {
    return new Promise((resolve) => {
      const key = "m" + (++modSeq);
      const src = "window.__dudrimModFn[" + JSON.stringify(key) + "] = function (dudrim) {\n" + String(code) + "\n};\n";
      const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
      let synErr = null;
      const onErr = (ev) => { if (ev.filename === url) { synErr = ev; ev.preventDefault(); } };
      window.addEventListener("error", onErr);
      const s = document.createElement("script");
      const done = () => {
        window.removeEventListener("error", onErr);
        s.remove();
        const fn = window.__dudrimModFn[key];
        delete window.__dudrimModFn[key];
        if (synErr || typeof fn !== "function") {
          const line = synErr ? Math.max(1, (synErr.lineno || 2) - 1) : 0;
          resolve({ err: errText(synErr ? (synErr.error || synErr.message) : "모드를 읽지 못했어요", line), url });
        } else resolve({ fn, url });
      };
      s.onload = done;
      s.onerror = done;
      s.src = url;
      document.head.appendChild(s);
    });
  }

  // 모드 등록 (맨 위 코드 실행) → 성공하면 true
  async function register(m, dry) {
    m.handlers = {}; m.patches = []; m.css = []; m.settings = []; m.buttons = [];
    const c = await compile(m.rec.code);
    if (c.err) { m.status = "error"; m.msg = "문법 오류 — " + c.err; return false; }
    m.url = c.url;
    try {
      c.fn.call(window, makeApi(m, dry));
    } catch (e) {
      m.status = "error";
      m.msg = errText(e, lineOf(e, c.url));
      m.handlers = {}; m.patches = []; m.css = []; m.buttons = [];
      return false;
    }
    return true;
  }

  // ── 깊은 개조: 찾아 바꾸기 ──
  const norm = (s) => String(s).replace(/\r\n/g, "\n");
  function patchOne(text, p) {
    if (typeof p.find === "string") {
      const f = norm(p.find);
      let n = 0, i = -1;
      while ((i = text.indexOf(f, i + 1)) >= 0) { n++; if (n > 1 && !p.all) break; }
      if (!n) return { err: `'${short(f)}' 를 찾지 못했어요` };
      if (n > 1 && !p.all) return { err: `'${short(f)}' 가 여러 곳에 있어요 (앞뒤 글을 더 넣어서 한 곳만 찾게 하거나 { all: true })` };
      const rep = (found) => (typeof p.replace === "function" ? String(p.replace(found)) : norm(p.replace));
      if (p.all) return { text: text.split(f).join(rep(f)) };
      i = text.indexOf(f);
      return { text: text.slice(0, i) + rep(f) + text.slice(i + f.length) };
    }
    const re = p.all && !p.find.global ? new RegExp(p.find.source, p.find.flags + "g") : p.find;
    re.lastIndex = 0;
    if (!re.test(text)) return { err: `${p.find} 와 맞는 곳을 찾지 못했어요` };
    re.lastIndex = 0;
    return { text: text.replace(re, typeof p.replace === "function" ? p.replace : norm(p.replace)) };
  }
  function short(s) { s = String(s).replace(/\s+/g, " ").trim(); return s.length > 40 ? s.slice(0, 38) + "…" : s; }

  // 이 판에서 실제로 쓰는 파일
  function coreList() { return Array.from(document.querySelectorAll('script[type="dudrim/core"]')).map((s) => s.getAttribute("src")); }
  function usedFiles() {
    const u = new Set(["index.html", "style.css", ...coreList()]);
    if (WEB) u.add("engine.js");
    return u;
  }
  const texts = {};
  async function fetchText(f) {
    if (texts[f] !== undefined) return texts[f];
    const r = await fetch(f, { cache: "no-store" });
    if (!r.ok) throw new Error(f + " 을 읽지 못했어요");
    return (texts[f] = norm(await r.text()));
  }

  // 켜진 모드들의 패치를 차례로 (모드마다 다 되거나 하나도 안 되거나)
  async function applyPatches(list) {
    const used = usedFiles();
    const need = new Set();
    for (const m of list) for (const p of m.patches) if (used.has(p.file)) need.add(p.file);
    const cur = {};
    for (const f of need) {
      try { cur[f] = await fetchText(f); } catch (e) { cur[f] = null; }
    }
    for (const m of list) {
      const mine = m.patches.filter((p) => used.has(p.file));
      m.files = [];
      if (!mine.length) continue;
      const work = { ...cur };
      let fail = null;
      for (const p of mine) {
        if (work[p.file] == null) { fail = `${p.file}: 파일을 읽지 못했어요`; break; }
        const r = patchOne(work[p.file], p);
        if (r.err) { fail = `${p.file}: ${r.err}`; break; }
        work[p.file] = r.text;
      }
      if (fail) {
        m.status = "mismatch";
        m.msg = fail + " — 게임이 새 판으로 바뀌어서 이 모드가 맞지 않아요. 모드를 고쳐야 해요";
        continue;
      }
      Object.assign(cur, work);
      m.files = Array.from(new Set(mine.map((p) => p.file)));
    }
    for (const f of need) if (cur[f] != null && cur[f] !== texts[f]) patched[f] = cur[f];
    if (patched["engine.js"]) { try { workerText = norm(await (await fetch("engine-worker.js", { cache: "no-store" })).text()); } catch (e) { workerText = null; } }
  }

  // ── 불러오기 ── 한꺼번에 받되(async=false) 적힌 차례대로 실행
  function loadScripts(srcs) {
    return Promise.all(srcs.map((src) => new Promise((res) => {
      const s = document.createElement("script");
      s.async = false;
      s.src = patched[src] != null ? URL.createObjectURL(new Blob([patched[src]], { type: "text/javascript" })) : src;
      s.dataset.core = src;
      s.onload = () => res(true);
      s.onerror = () => { console.error("불러오지 못함:", src); res(false); };
      document.body.appendChild(s);
    })));
  }
  function applyHtml(text) {
    const doc = new DOMParser().parseFromString(text, "text/html");
    for (const s of Array.from(doc.body.querySelectorAll("script"))) s.remove();
    for (const el of Array.from(document.body.childNodes)) if (!(el.nodeType === 1 && el.tagName === "SCRIPT")) el.remove();
    const frag = document.createDocumentFragment();
    for (const el of Array.from(doc.body.childNodes)) frag.appendChild(document.importNode(el, true));
    document.body.insertBefore(frag, document.body.firstChild);
    for (const c of Array.from(doc.body.classList)) document.body.classList.add(c);
  }
  function applyCss(text) {
    const link = document.querySelector('link[rel="stylesheet"][href="style.css"]');
    const st = document.createElement("style");
    st.id = "dudrimCoreCss";
    st.textContent = text;
    if (link) { link.after(st); link.remove(); } else document.head.appendChild(st);
  }

  // 켜다가 멈췄던 적이 있으면 묻기 (모드 끄고 켜기 / 그대로 켜기)
  function askSafe(names) {
    return new Promise((resolve) => {
      const box = document.createElement("div");
      box.id = "modSafe";
      box.className = "overlay";
      box.innerHTML = `<div class="card modSafeCard"><h2>지난번에 두드림이 끝까지 켜지지 않았어요</h2>
        <p>켜 둔 모드 때문일 수 있어요. 모드를 끄고 켜면 모드 칸에서 하나씩 다시 켜 볼 수 있어요.</p>
        <p class="dim small">켜 둔 모드: ${names.map((n) => n.replace(/[<>&"]/g, "")).join(", ")}</p>
        <div class="crFoot"><button id="msKeep">그대로 켜기</button><button id="msOff" class="primary">모드 끄고 켜기 <small>Enter</small></button></div></div>`;
      document.body.appendChild(box);
      const done = (off) => { window.removeEventListener("keydown", onKey, true); box.remove(); resolve(off); };
      const onKey = (e) => { if (e.code === "Enter" || e.code === "NumpadEnter") { e.preventDefault(); e.stopPropagation(); done(true); } };
      window.addEventListener("keydown", onKey, true);
      box.querySelector("#msOff").onclick = () => done(true);
      box.querySelector("#msKeep").onclick = () => done(false);
      box.querySelector("#msOff").focus();
    });
  }
  // 켜는 중에 오류가 나면 바로 알림 (켜진 모드가 있을 때만)
  let bootErrs = [], rescueShown = false;
  function onBootError(ev) {
    if (readyApp || !active.length) return;
    const msg = ev.reason ? String((ev.reason && ev.reason.message) || ev.reason) : String(ev.message || "");
    bootErrs.push(msg);
    setTimeout(showRescue, 600);
  }
  function showRescue() {
    if (readyApp || rescueShown || !active.length) return;
    rescueShown = true;
    const box = document.createElement("div");
    box.id = "modRescue";
    box.className = "overlay";
    box.innerHTML = `<div class="card modSafeCard"><h2>모드 때문에 두드림이 제대로 켜지지 않았을 수 있어요</h2>
      <p>켜 둔 모드: ${active.map((m) => m.meta.name.replace(/[<>&"]/g, "")).join(", ")}</p>
      <p class="dim small">${bootErrs.slice(0, 2).map((x) => x.replace(/[<>&"]/g, "")).join("<br>")}</p>
      <div class="crFoot"><button id="mrKeep">그대로 두기</button><button id="mrOff" class="primary">모드 모두 끄고 다시 켜기</button></div></div>`;
    document.body.appendChild(box);
    box.querySelector("#mrKeep").onclick = () => box.remove();
    box.querySelector("#mrOff").onclick = async () => {
      for (const m of mods) if (m.rec.on) { m.rec.on = false; try { await Store.state(m.rec.id, { on: false }); } catch (e) { /* 다음에 */ } }
      try { localStorage.removeItem(BOOTK); } catch (e) { /* 없음 */ }
      location.reload();
    };
  }

  async function boot() {
    if (booted) return;
    booted = true;
    const cores = coreList();
    window.addEventListener("error", onBootError);
    window.addEventListener("unhandledrejection", onBootError);
    let recs = [];
    try { recs = await Store.list(); } catch (e) { console.warn("모드 목록을 읽지 못했어요", e); }
    for (const r of recs) if (r && r.id && typeof r.code === "string") mods.push(entry(r));
    let want = mods.filter((m) => m.rec.on);
    if (/[?&]safe\b/.test(location.search)) {          // 주소 끝에 ?safe = 이번엔 모드 없이 (켜 둔 것은 그대로)
      safeRun = true; want = [];
      for (const m of mods) if (m.rec.on) m.status = "safe";
    }
    // 지난번에 끝까지 켜지지 않았으면 묻기
    let pending = null;
    try { pending = localStorage.getItem(BOOTK); } catch (e) { /* 없음 */ }
    if (pending && want.length && !/[?&]keepmods\b/.test(location.search)) {
      const off = await askSafe(want.map((m) => m.meta.name));
      if (off) {
        for (const m of want) { m.rec.on = false; try { await Store.state(m.rec.id, { on: false }); } catch (e) { /* 다음에 */ } }
        want = [];
        safeRun = true;
      }
    }
    // 순서: @순서 숫자 → 넣은 차례
    want.sort((a, b) => (a.meta.order - b.meta.order) || ((a.rec.added || 0) - (b.rec.added || 0)));
    for (const m of want) {
      if (m.meta.game && verCmp(m.meta.game, VERSION) > 0) { m.status = "old"; m.msg = `두드림 ${m.meta.game} 이상에서 돌아가요 (지금 ${VERSION})`; continue; }
      if (await register(m, false)) m.status = "on";
    }
    let ok = want.filter((m) => m.status === "on");
    await applyPatches(ok);
    active = ok.filter((m) => m.status === "on");
    try { if (active.length) localStorage.setItem(BOOTK, String(Date.now())); else localStorage.removeItem(BOOTK); } catch (e) { /* 없음 */ }
    // 모드의 CSS · 바꾼 화면(index.html) · 바꾼 CSS
    if (patched["index.html"]) { try { applyHtml(patched["index.html"]); } catch (e) { console.error("index.html 개조 실패", e); } }
    if (patched["style.css"]) applyCss(patched["style.css"]);
    for (const m of active) for (const c of m.css) {
      const st = document.createElement("style");
      st.dataset.mod = m.rec.id;
      st.textContent = c;
      document.head.appendChild(st);
    }
    await loadScripts(cores);
  }

  // 화면이 다 켜짐 (app.js 가 부름)
  function ready(app) {
    if (readyApp) return;
    readyApp = app;
    window.removeEventListener("error", onBootError);
    window.removeEventListener("unhandledrejection", onBootError);
    try { localStorage.removeItem(BOOTK); } catch (e) { /* 없음 */ }
    const r = document.getElementById("modRescue");
    if (r) r.remove();
    // 키: 게임·화면보다 먼저 모드에게 (true 를 돌려주면 그 키는 거기서 끝)
    window.addEventListener("keydown", (e) => {
      if (!has("key")) return;
      if (emit("key", e, (readyApp && readyApp.screen) || "")) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
    if (api.ui && api.ui.init) { try { api.ui.init(app); } catch (e) { console.error("모드 칸을 열지 못함", e); } }
    emit("ready", app);
    changed();
  }

  // ── 알리기 ──
  function fault(m, ev, e) {
    m.errors++;
    m.lastErr = `${ev}: ${errText(e, lineOf(e, m.url))}`;
    console.error(`[두드림 모드] ${m.meta.name} (${ev})`, e);
    if (m.errors === 1) toast(`모드 '${m.meta.name}' 에서 오류가 났어요 (모드 칸에서 볼 수 있어요)`, 4500);
    if ((ev === "frame" || ev === "hit") && m.errors >= 30 && m.handlers[ev]) {
      delete m.handlers[ev];
      m.lastErr += ` — 오류가 너무 많아서 이 모드의 '${ev}' 는 이번에 껐어요`;
    }
    changed();
  }
  function emit(ev, ...args) {
    let stop = false;
    for (const m of active) {
      const hs = m.handlers[ev];
      if (!hs) continue;
      for (const fn of hs.slice()) {
        try { if (fn.apply(null, args) === true) stop = true; } catch (e) { fault(m, ev, e); }
      }
    }
    return stop;
  }
  // 값 고치기 (판 등): 함수가 객체를 돌려주면 그것으로, 아니면 고친 그대로
  function filter(ev, val, ...args) {
    for (const m of active) {
      const hs = m.handlers[ev];
      if (!hs) continue;
      for (const fn of hs.slice()) {
        try { const r = fn.call(null, val, ...args); if (r && typeof r === "object") val = r; } catch (e) { fault(m, ev, e); }
      }
    }
    return val;
  }
  function has(ev) { for (const m of active) if (m.handlers[ev] && m.handlers[ev].length) return true; return false; }
  // 모드 하나에게만 (설정이 바뀜)
  function emitTo(m, ev, ...args) {
    if (!m || m.status !== "on" || !m.handlers[ev]) return;
    for (const fn of m.handlers[ev].slice()) { try { fn.apply(null, args); } catch (e) { fault(m, ev, e); } }
  }

  // ── 모드 칸이 쓰는 것 ──
  // 편집할 때 확인: 문법 · 등록 · 깊은 개조가 지금 판에 맞는지 (실제로 켜지는 않음)
  async function check(code) {
    const m = entry({ id: "__check", code });
    const out = { meta: m.meta, ok: false, err: "", events: [], patches: [], settings: 0, buttons: 0 };
    if (!(await register(m, true))) { out.err = m.msg; return out; }
    out.events = Object.keys(m.handlers);
    out.settings = m.settings.length;
    out.buttons = m.buttons.length;
    const used = usedFiles();
    let all = true;
    const work = {};
    for (const p of m.patches) {
      const row = { file: p.file, find: typeof p.find === "string" ? short(p.find) : String(p.find), ok: false, err: "", unused: !used.has(p.file) };
      try {
        if (work[p.file] === undefined) work[p.file] = await fetchText(p.file);
        const r = patchOne(work[p.file], p);
        if (r.err) { row.err = r.err; all = false; } else { row.ok = true; work[p.file] = r.text; }
      } catch (e) { row.err = row.unused ? "이 판에는 없는 파일" : String(e.message || e); if (!row.unused) all = false; }
      out.patches.push(row);
    }
    if (m.meta.game && verCmp(m.meta.game, VERSION) > 0) { out.err = `두드림 ${m.meta.game} 이상에서 돌아가요 (지금 ${VERSION})`; return out; }
    out.ok = all;
    if (!all) out.err = "깊은 개조 중에 지금 판과 맞지 않는 곳이 있어요";
    return out;
  }
  async function save(rec) {
    const id = await Store.save(rec);
    const i = mods.findIndex((m) => m.rec.id === id);
    const r = { ...(i >= 0 ? mods[i].rec : {}), ...rec, id };
    if (i >= 0) {
      const old = mods[i];
      const e = entry({ ...r, data: old.data });
      e.status = old.status; e.msg = old.msg; e.handlers = old.handlers; e.settings = old.settings; e.buttons = old.buttons;
      e.errors = old.errors; e.lastErr = old.lastErr; e.files = old.files; e.url = old.url;
      mods[i] = e;
      const k = active.indexOf(old);
      if (k >= 0) active[k] = e;
      if (old.rec.code !== r.code) dirty = true;
    } else {
      mods.push(entry({ ...r, data: {} }));
      if (r.on) dirty = true;
    }
    changed();
    return id;
  }
  async function setOn(id, on) {
    const m = mods.find((x) => x.rec.id === id);
    if (!m) return;
    const part = { on: !!on };
    if (on && m.rec.src !== "workshop") part.trusted = true;
    await Store.state(id, part);
    Object.assign(m.rec, part);
    dirty = true;
    changed();
  }
  async function remove(id) {
    await Store.remove(id);
    const i = mods.findIndex((x) => x.rec.id === id);
    if (i >= 0) { if (mods[i].status === "on") dirty = true; mods.splice(i, 1); }
    changed();
  }
  function setValue(id, key, v) {
    const m = mods.find((x) => x.rec.id === id);
    if (!m) return;
    m.data[key] = v;
    saveData(m);
    emitTo(m, "setting", key, v);
  }
  function getValue(m, key) {
    if (Object.prototype.hasOwnProperty.call(m.data, key)) return m.data[key];
    const s = m.settings.find((x) => x.key === key);
    return s ? s.def : undefined;
  }
  // 분석 일꾼 주소: engine.js 를 바꿨으면 바꾼 엔진으로 만든 일꾼
  let workerUrl = null;
  function workerURL(name) {
    if (!patched["engine.js"] || !workerText) return name;
    if (!workerUrl) workerUrl = URL.createObjectURL(new Blob([patched["engine.js"] + "\n;\n" + workerText.replace(/importScripts\([^)]*\);?/, "")], { type: "text/javascript" }));
    return workerUrl;
  }
  function wsBase() {
    let u = "";
    try { u = localStorage.getItem("dudrim.wsurl") || ""; } catch (e) { /* 없음 */ }
    return u || WS_DEFAULT;
  }

  const api = {
    VERSION, EDITION, FILES, EVENTS,
    boot, ready, emit, filter, has, check, save, setOn, remove, setValue, getValue, parseMeta, verCmp, newId, workerURL, wsBase,
    get mods() { return mods; },
    get active() { return active; },
    get dirty() { return dirty; },
    set dirty(v) { dirty = !!v; },
    get safe() { return safeRun; },
    get readyApp() { return readyApp; },
    get patchedFiles() { return Object.keys(patched); },
    get pcDir() { return PcStore.dir || ""; },
    usedFiles, fetchText,
    onChange(f) { listeners.add(f); return () => listeners.delete(f); },
    toast,
    ui: null,          // 모드 칸 (mods-ui.js 가 채움)
  };
  window.DudrimMods = api;
})();
