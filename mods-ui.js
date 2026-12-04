/* 두드림 모드 칸 (1.4): 내 모드(켜고 끄기·설정·편집·파일로 저장·지우기) · 새 모드·파일로 넣기 · AI 설명서 · 게임 소스 받기 · 창작마당
   돌아가는 것(불러오기·API·저장)은 mods.js(DudrimMods). 이 파일은 화면만. 바꾼 것은 '다시 켜기'(새로 고침) 뒤에 적용. */
(function () {
  "use strict";
  const M = window.DudrimMods;
  if (!M) return;
  const $ = (s) => document.querySelector(s);
  let S = null;                        // 화면 상태 (app.js 의 S)
  let tab = "mine", wsData = null, wsErr = "", wsBusy = false, editId = null, editSaved = "", escWarn = false;
  let askDone = null, backScreen = "home";

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function toast(msg, ms) { if (S && S.toast) S.toast(msg, ms); else M.toast(msg, ms); }

  const TEMPLATE = `// ==두드림 모드==
// @이름 새 모드
// @버전 1.0
// @만든이 나
// @설명 무엇을 하는 모드인지 적어 주세요
// ==/두드림 모드==

// 쓸 수 있는 것은 모드 칸의 'AI 에게 줄 설명서 복사' 를 눌러서 보세요.
// 예: 완벽을 칠 때마다 수를 세서 게임이 끝나면 알려 줘요.
let perfect = 0;
dudrim.on("start", () => { perfect = 0; });
dudrim.on("hit", (h) => { if (h.judge === "perfect") perfect++; });
dudrim.on("end", (res) => { dudrim.toast("이번 판 완벽 " + perfect + "번!"); });
`;

  // ── 상태 글 ──
  function statusOf(m) {
    if (M.safe && m.rec.on) return { cls: "warn", text: "이번엔 모드 없이 켰어요" };
    if (m.status === "on") {
      const bits = [];
      if (m.files && m.files.length) bits.push("깊은 개조: " + m.files.join(", "));
      if (m.errors) bits.push("오류 " + m.errors + "번");
      return { cls: m.errors ? "warn" : "ok", text: "켜짐" + (bits.length ? " · " + bits.join(" · ") : "") };
    }
    if (m.status === "error") return { cls: "bad", text: "오류로 꺼짐 — " + m.msg };
    if (m.status === "mismatch") return { cls: "bad", text: "맞지 않아 꺼짐 — " + m.msg };
    if (m.status === "old") return { cls: "bad", text: m.msg };
    if (m.rec.on) return { cls: "warn", text: "다시 켜면 켜져요" };
    return { cls: "", text: "꺼짐" };
  }

  // ── 내 모드 ──
  function renderMine() {
    const list = M.mods.slice().sort((a, b) => (b.rec.on - a.rec.on) || ((a.rec.added || 0) - (b.rec.added || 0)));
    $("#mdCount").textContent = list.length ? `(${list.length})` : "";
    if (!list.length) {
      $("#mdList").innerHTML = `<div class="modEmpty">아직 모드가 없어요. '새 모드 만들기'로 직접 만들거나, AI 에게 설명서를 주고 받은 코드를 붙여 넣거나, 창작마당에서 받아 보세요.</div>`;
      return;
    }
    $("#mdList").innerHTML = list.map((m) => {
      const st = statusOf(m), meta = m.meta;
      const sets = m.status === "on" && m.settings.length ? `<div class="modSets">${m.settings.map((s) => settingHtml(m, s)).join("")}</div>` : "";
      const err = m.status === "on" && m.lastErr ? `<div class="modErr">마지막 오류: ${esc(m.lastErr)}</div>` : "";
      const ws = m.rec.src === "workshop" ? `<span class="modTag">창작마당</span>` : m.rec.src === "file" ? `<span class="modTag">파일</span>` : "";
      return `<div class="modCard${m.rec.on ? " on" : ""}" data-id="${esc(m.rec.id)}">
        <label class="modSw" title="${m.rec.on ? "끄기" : "켜기"}"><input type="checkbox" data-act="on"${m.rec.on ? " checked" : ""}><span></span></label>
        <div class="modBody">
          <div class="modName">${esc(meta.name)} <span class="dim">${esc(meta.version ? "v" + meta.version : "")}${meta.author ? " · " + esc(meta.author) : ""}</span> ${ws}</div>
          ${meta.desc ? `<div class="modDesc">${esc(meta.desc)}</div>` : ""}
          <div class="modSt ${st.cls}">${esc(st.text)}</div>
          ${err}${sets}
        </div>
        <div class="modActs">
          <button class="small" data-act="edit">편집</button>
          <button class="small" data-act="export" title="모드 파일로 저장해서 친구에게 줄 수 있어요">파일로 저장</button>
          <button class="small danger" data-act="del">지우기</button>
        </div>
      </div>`;
    }).join("");
    for (const card of $("#mdList").querySelectorAll(".modCard")) {
      const id = card.dataset.id;
      card.querySelector('[data-act="on"]').onchange = (e) => toggle(id, e.target.checked, e.target);
      card.querySelector('[data-act="edit"]').onclick = () => openEdit(id);
      card.querySelector('[data-act="export"]').onclick = () => exportMod(id);
      card.querySelector('[data-act="del"]').onclick = () => delMod(id);
      for (const el of card.querySelectorAll("[data-key]")) bindSetting(id, el);
    }
  }
  function settingHtml(m, s) {
    const v = M.getValue(m, s.key), k = esc(s.key), lab = `<span class="msLab">${esc(s.label)}${s.hint ? ` <span class="dim">(${esc(s.hint)})</span>` : ""}</span>`;
    if (s.type === "toggle") return `<label class="msRow">${lab}<input type="checkbox" data-key="${k}" data-type="toggle"${v ? " checked" : ""}></label>`;
    if (s.type === "range" || s.type === "number") {
      const min = s.min != null ? s.min : 0, max = s.max != null ? s.max : 100, step = s.step != null ? s.step : 1;
      return `<label class="msRow">${lab}<input type="${s.type === "range" ? "range" : "number"}" data-key="${k}" data-type="num" min="${min}" max="${max}" step="${step}" value="${esc(v != null ? v : min)}"><b class="msVal">${esc(v != null ? v : "")}</b></label>`;
    }
    if (s.type === "choice") {
      const ch = Array.isArray(s.choices) ? s.choices.map((c) => (Array.isArray(c) ? c : [c, c])) : [];
      return `<div class="msRow">${lab}<div class="seg" data-key="${k}" data-type="choice">${ch.map(([cv, cl]) => `<button class="small${String(cv) === String(v) ? " on" : ""}" data-v="${esc(JSON.stringify(cv))}">${esc(cl)}</button>`).join("")}</div></div>`;
    }
    if (s.type === "color") return `<label class="msRow">${lab}<input type="color" data-key="${k}" data-type="color" value="${esc(/^#[0-9a-f]{6}$/i.test(v) ? v : "#ffffff")}"></label>`;
    return `<label class="msRow">${lab}<input type="text" data-key="${k}" data-type="text" value="${esc(v != null ? v : "")}"></label>`;
  }
  function bindSetting(id, el) {
    const key = el.dataset.key, type = el.dataset.type;
    if (type === "toggle") el.onchange = () => M.setValue(id, key, el.checked);
    else if (type === "num") {
      el.oninput = () => {
        const v = Number(el.value);
        const out = el.parentElement.querySelector(".msVal");
        if (out) out.textContent = el.value;
        if (Number.isFinite(v)) M.setValue(id, key, v);
      };
    } else if (type === "color") el.oninput = () => M.setValue(id, key, el.value);
    else if (type === "text") el.oninput = () => M.setValue(id, key, el.value);
    else if (type === "choice") {
      for (const b of el.querySelectorAll("button")) {
        b.onclick = () => {
          let v = b.dataset.v;
          try { v = JSON.parse(v); } catch (e) { /* 글 그대로 */ }
          M.setValue(id, key, v);
          for (const x of el.querySelectorAll("button")) x.classList.toggle("on", x === b);
        };
      }
    }
  }

  async function toggle(id, on, input) {
    const m = M.mods.find((x) => x.rec.id === id);
    if (!m) return;
    if (on && m.rec.src !== "workshop" && !m.rec.trusted) {
      const yes = await ask("모드를 켤까요?",
        `'${m.meta.name}' 은 창작마당에서 확인한 모드가 아니에요. 모드는 게임 안에서 프로그램처럼 돌아가서, 노래를 지우거나 다른 사이트에 무언가를 보낼 수도 있어요. 내가 만들었거나 믿을 수 있는 사람이 만든 모드만 켜 주세요.`, "켜기");
      if (!yes) { if (input) input.checked = false; return; }
    }
    try { await M.setOn(id, on); } catch (e) { toast("바꾸지 못했어요: " + e.message); if (input) input.checked = !on; }
  }
  async function delMod(id) {
    const m = M.mods.find((x) => x.rec.id === id);
    if (!m) return;
    const yes = await ask("모드를 지울까요?", `'${m.meta.name}' 을 지워요.` + (M.EDITION === "pc" ? " 모드 파일은 휴지통으로 가요." : " 다시 쓰려면 다시 넣어야 해요."), "지우기");
    if (!yes) return;
    try { await M.remove(id); toast("모드를 지웠어요"); } catch (e) { toast("지우지 못했어요: " + e.message); }
  }
  function download(name, text, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: type || "text/javascript;charset=utf-8" }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    S && (S.lastDownload = { name, size: text.length });
  }
  const safeName = (s) => String(s || "모드").replace(/[\\/:*?"<>|\x00-\x1f]+/g, " ").trim().slice(0, 60) || "모드";
  function exportMod(id) {
    const m = M.mods.find((x) => x.rec.id === id);
    if (!m) return;
    download(safeName(m.meta.name) + ".js", m.rec.code);
    toast("모드 파일을 저장했어요 (받은 파일 폴더)");
  }

  // ── 넣기: 파일 · 끌어다 놓기 ──
  async function addFiles(files) {
    const list = Array.from(files || []).filter((f) => /\.(js|txt)$/i.test(f.name || "") || /javascript|text\/plain/.test(f.type || ""));
    if (!list.length) { toast("모드 파일(.js)을 넣어 주세요"); return; }
    let n = 0, upd = 0;
    for (const f of list) {
      if (f.size > 1024 * 1024) { toast(`'${f.name}' 은 너무 커요 (1MB 까지)`); continue; }
      const code = await f.text();
      if (!/dudrim\s*\.|==두드림 모드==/.test(code)) { toast(`'${f.name}' 은 두드림 모드가 아닌 것 같아요`); continue; }
      const meta = M.parseMeta(code);
      const same = M.mods.find((m) => m.rec.src !== "workshop" && m.meta.name === meta.name && (m.meta.author || "") === (meta.author || ""));
      try {
        if (same) { await M.save({ id: same.rec.id, code }); upd++; }
        else { await M.save({ code, on: false, src: "file", trusted: false }); n++; }
      } catch (e) { toast("넣지 못했어요: " + e.message); }
    }
    if (n || upd) toast((n ? `모드 ${n}개를 넣었어요. 켜려면 스위치를 눌러 주세요` : "") + (upd ? (n ? " · " : "") + `같은 모드 ${upd}개는 새 코드로 바꿨어요` : ""), 5000);
    if (tab !== "mine") setTab("mine");
  }

  // ── 설명서 · 소스 ──
  let guideText = null;
  async function guide() {
    if (guideText) return guideText;
    const r = await fetch("mod-guide.md", { cache: "no-store" });
    if (!r.ok) throw new Error("설명서를 읽지 못했어요");
    guideText = (await r.text()).replace(/\{\{버전\}\}/g, M.VERSION).replace(/\{\{판\}\}/g, M.EDITION === "pc" ? "내 PC 판" : M.EDITION === "site" ? "사이트판" : "친구 PC 프로그램");
    return guideText;
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* 아래로 */ }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }
  async function copyGuide() {
    try {
      const g = await guide();
      const ok = await copyText(g);
      S && (S.lastCopy = g.length);
      toast(ok ? "설명서를 복사했어요. AI 에게 붙여 넣고 '이런 모드 만들어 줘' 라고 말해 보세요" : "복사하지 못했어요. '설명서 파일로 저장'을 써 주세요", 5500);
    } catch (e) { toast(e.message); }
  }
  async function saveGuide() {
    try { download("두드림 모드 설명서 " + M.VERSION + ".md", await guide(), "text/markdown;charset=utf-8"); toast("설명서를 저장했어요 (받은 파일 폴더)"); } catch (e) { toast(e.message); }
  }
  function renderSrc() {
    const used = M.usedFiles();
    const files = M.FILES.filter((f) => used.has(f));
    $("#mdSrcList").innerHTML = `<div class="dim small">깊은 개조(dudrim.patch)는 이 파일들의 글을 찾아서 바꿔요. 필요한 파일만 AI 에게 주세요.</div>` +
      files.map((f) => `<button class="small" data-f="${esc(f)}">${esc(f)}</button>`).join("") +
      `<button class="small primary" data-f="*">전부 한 파일로</button>`;
    for (const b of $("#mdSrcList").querySelectorAll("button")) b.onclick = () => getSrc(b.dataset.f, files);
  }
  async function getSrc(f, files) {
    try {
      if (f === "*") {
        let out = `두드림 ${M.VERSION} 게임 소스 (${files.join(", ")})\n깊은 개조: dudrim.patch("파일 이름", "찾을 글", "바꿀 글")\n`;
        for (const x of files) out += `\n\n===== 파일: ${x} =====\n` + (await M.fetchText(x));
        download(`두드림 소스 ${M.VERSION}.txt`, out, "text/plain;charset=utf-8");
      } else download(f, await M.fetchText(f), "text/plain;charset=utf-8");
      toast("소스를 저장했어요 (받은 파일 폴더)");
    } catch (e) { toast("소스를 받지 못했어요: " + e.message); }
  }

  // ── 창작마당 ──
  async function loadWs(force) {
    if (wsBusy || (wsData && !force)) { renderWs(); return; }
    wsBusy = true; wsErr = "";
    renderWs();
    try {
      const r = await fetch(M.wsBase() + "index.json", { cache: "no-store" });
      if (!r.ok) throw new Error("오류 " + r.status);
      const j = await r.json();
      wsData = Array.isArray(j.mods) ? j.mods.filter((x) => x && x.id && x.file) : [];
    } catch (e) { wsErr = "창작마당을 불러오지 못했어요. 인터넷 연결을 확인해 주세요. (" + (e.message || e) + ")"; }
    wsBusy = false;
    renderWs();
  }
  function renderWs() {
    const el = $("#mdWsList");
    if (wsBusy) { el.innerHTML = `<div class="dim">불러오는 중…</div>`; return; }
    if (wsErr) { el.innerHTML = `<div class="modErr">${esc(wsErr)}</div><button id="mdWsRetry" class="small">다시 불러오기</button>`; $("#mdWsRetry").onclick = () => loadWs(true); return; }
    if (!wsData) { el.innerHTML = ""; return; }
    if (!wsData.length) { el.innerHTML = `<div class="modEmpty">아직 올라온 모드가 없어요.</div>`; return; }
    el.innerHTML = wsData.map((w) => {
      const have = M.mods.find((m) => m.rec.src === "workshop" && m.rec.ws === w.id);
      const newer = have && M.verCmp(w.version, have.rec.wsVer) > 0;
      const needGame = w.game && M.verCmp(w.game, M.VERSION) > 0;
      const btn = needGame ? `<span class="dim small">두드림 ${esc(w.game)} 이상 필요</span>`
        : !have ? `<button class="small primary" data-act="get">받기</button>`
          : newer ? `<button class="small primary" data-act="get">업데이트 (v${esc(w.version)})</button>`
            : `<span class="modGot">받음 ✓</span>`;
      return `<div class="modCard ws" data-ws="${esc(w.id)}">
        <div class="modBody">
          <div class="modName">${esc(w.name || w.id)} <span class="dim">${esc(w.version ? "v" + w.version : "")}${w.author ? " · " + esc(w.author) : ""}</span>${w.deep ? ` <span class="modTag">깊은 개조</span>` : ""}</div>
          ${w.desc ? `<div class="modDesc">${esc(w.desc)}</div>` : ""}
        </div>
        <div class="modActs">${btn}</div>
      </div>`;
    }).join("");
    for (const card of el.querySelectorAll(".modCard")) {
      const b = card.querySelector('[data-act="get"]');
      if (b) b.onclick = () => getWs(card.dataset.ws, b);
    }
  }
  async function getWs(wid, btn) {
    const w = (wsData || []).find((x) => x.id === wid);
    if (!w) return;
    if (btn) btn.disabled = true;
    try {
      if (!/^[A-Za-z0-9._-]+\.js$/.test(w.file)) throw new Error("이상한 파일 이름");
      const r = await fetch(M.wsBase() + w.file, { cache: "no-store" });
      if (!r.ok) throw new Error("오류 " + r.status);
      const code = await r.text();
      const have = M.mods.find((m) => m.rec.src === "workshop" && m.rec.ws === w.id);
      if (have) await M.save({ id: have.rec.id, code, wsVer: w.version || "" });
      else await M.save({ code, on: true, src: "workshop", ws: w.id, wsVer: w.version || "" });
      toast(have ? `'${w.name}' 을 업데이트했어요. 다시 켜면 적용돼요` : `'${w.name}' 을 받았어요. 다시 켜면 켜져요`, 5000);
    } catch (e) { toast("받지 못했어요: " + e.message); if (btn) btn.disabled = false; }
    renderWs();
  }

  // ── 편집 ──
  function openEdit(id) {
    editId = id || null;
    const m = id ? M.mods.find((x) => x.rec.id === id) : null;
    const code = m ? m.rec.code : TEMPLATE;
    $("#meTitle").textContent = m ? `모드 편집 — ${m.meta.name}` : "새 모드";
    $("#meCode").value = code;
    editSaved = m ? code : "";
    escWarn = false;
    $("#meInfo").innerHTML = m && m.rec.src === "workshop" ? `<span class="dim">창작마당 모드를 고치면, 업데이트를 받을 때 고친 것이 사라져요.</span>` : "";
    $("#dlgModEdit").hidden = false;
    S.screen = "modedit";
    const ta = $("#meCode");
    ta.focus({ preventScroll: true });
    if (!m) { ta.setSelectionRange(0, ta.value.length); }
  }
  function closeEdit(force) {
    const cur = $("#meCode").value;
    if (!force && cur !== editSaved && cur.trim() && cur !== TEMPLATE) {
      if (!escWarn) { escWarn = true; $("#meInfo").innerHTML = `<span class="warnT">저장하지 않은 것이 있어요. 한 번 더 닫으면 저장하지 않고 닫혀요.</span>`; return; }
    }
    $("#dlgModEdit").hidden = true;
    S.screen = "mods";
  }
  async function runCheck() {
    const code = $("#meCode").value;
    $("#meInfo").innerHTML = `<span class="dim">확인하는 중…</span>`;
    const r = await M.check(code);
    $("#meInfo").innerHTML = checkHtml(r);
    return r;
  }
  function checkHtml(r) {
    const bits = [`<b>${esc(r.meta.name)}</b>${r.meta.version ? " v" + esc(r.meta.version) : ""}`];
    if (r.err && !r.patches.length) return bits[0] + ` · <span class="warnT">${esc(r.err)}</span>`;
    if (r.events.length) bits.push("이벤트: " + r.events.map(esc).join(", "));
    if (r.settings) bits.push(`설정 ${r.settings}개`);
    if (r.buttons) bits.push(`단추 ${r.buttons}개`);
    if (r.patches.length) {
      bits.push("깊은 개조 " + r.patches.length + "곳: " + r.patches.map((p) => p.ok ? `<span class="okT">${esc(p.file)} 맞음</span>`
        : p.unused ? `<span class="dim">${esc(p.file)} (이 판엔 없는 파일)</span>` : `<span class="warnT">${esc(p.file)} — ${esc(p.err)}</span>`).join(", "));
    }
    if (!r.events.length && !r.patches.length && !r.settings && !r.buttons) bits.push(`<span class="warnT">아무것도 하지 않는 모드예요 (dudrim.on · dudrim.patch 가 없음)</span>`);
    else if (r.ok) bits.push(`<span class="okT">문제 없어요</span>`);
    else if (r.err) bits.push(`<span class="warnT">${esc(r.err)}</span>`);
    return bits.join(" · ");
  }
  async function saveEdit(andRun) {
    const code = $("#meCode").value;
    if (!code.trim()) { $("#meInfo").innerHTML = `<span class="warnT">코드가 비었어요</span>`; return; }
    const r = await runCheck();
    try {
      let id = editId;
      if (id) await M.save({ id, code });
      else {
        id = await M.save({ code, on: !!andRun, src: "new", trusted: true });
        editId = id;
      }
      editSaved = code;
      escWarn = false;
      $("#meTitle").textContent = `모드 편집 — ${r.meta.name}`;
      if (andRun) {
        const m = M.mods.find((x) => x.rec.id === id);
        if (m && !m.rec.on) await M.setOn(id, true);
        location.reload();
        return;
      }
      $("#meInfo").innerHTML = checkHtml(r) + ` · <span class="okT">저장했어요</span>`;
    } catch (e) { $("#meInfo").innerHTML = `<span class="warnT">저장하지 못했어요: ${esc(e.message)}</span>`; }
  }
  // 편집 칸: Tab = 띄어쓰기 두 칸, Ctrl+S = 저장
  function editKey(e) {
    const ta = $("#meCode");
    if ((e.ctrlKey || e.metaKey) && e.code === "KeyS") { e.preventDefault(); saveEdit(false); return true; }
    if (e.code === "Tab" && document.activeElement === ta && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      const s = ta.selectionStart, en = ta.selectionEnd;
      if (e.shiftKey) {
        const ls = ta.value.lastIndexOf("\n", s - 1) + 1;
        if (ta.value.slice(ls, ls + 2) === "  ") { ta.setRangeText("", ls, ls + 2, "end"); ta.setSelectionRange(Math.max(ls, s - 2), Math.max(ls, en - 2)); }
      } else ta.setRangeText("  ", s, en, "end");
      return true;
    }
    return false;
  }

  // ── 묻기 창 ──
  function ask(title, text, yes) {
    return new Promise((resolve) => {
      const prev = S.screen;
      $("#maTitle").textContent = title;
      $("#maText").textContent = text;
      $("#maYes").textContent = yes || "예";
      $("#dlgModAsk").hidden = false;
      S.screen = "modask";
      askDone = (v) => { $("#dlgModAsk").hidden = true; S.screen = prev; askDone = null; resolve(v); };
      $("#maYes").focus();
    });
  }

  // ── 창 열고 닫기 ──
  function setTab(t) {
    tab = t;
    $("#mdTabMine").classList.toggle("on", t === "mine");
    $("#mdTabWs").classList.toggle("on", t === "ws");
    $("#mdMine").hidden = t !== "mine";
    $("#mdWs").hidden = t !== "ws";
    if (t === "ws") loadWs(false); else renderMine();
  }
  function render() {
    if ($("#dlgMods").hidden) return;
    $("#mdDirty").hidden = !M.dirty;
    const sf = $("#mdSafe");
    if (M.safe) { sf.hidden = false; sf.textContent = "이번에는 모드 없이 켰어요. 문제가 된 모드를 끄거나 고친 뒤 다시 켜 주세요."; } else sf.hidden = true;
    if (tab === "mine") renderMine(); else renderWs();
  }
  function open(t) {
    if (!S) return;
    if (S.screen === "game" || S.screen === "pause") return;
    backScreen = S.screen === "settings" ? "settings" : "home";
    $("#dlgMods").hidden = false;
    S.screen = "mods";
    renderSrc();
    setTab(t || tab);
    render();
    $("#mdClose").focus({ preventScroll: true });
  }
  function close() {
    $("#dlgMods").hidden = true;
    S.screen = backScreen === "settings" && !$("#dlgSettings").hidden ? "settings" : "home";
  }

  // app.js 의 onKey 가 넘겨줌 (모드 칸이 열려 있을 때)
  function onKey(e) {
    if (S.screen === "modask") {
      if (e.code === "Escape") { e.preventDefault(); askDone && askDone(false); }
      else if (e.code === "Enter" || e.code === "NumpadEnter") {
        const ae = document.activeElement;
        if (ae && ae.id === "maNo") return;
        e.preventDefault(); askDone && askDone(true);
      }
      return;
    }
    if (S.screen === "modedit") {
      if (editKey(e)) return;
      if (e.code === "Escape") { e.preventDefault(); closeEdit(false); }
      return;
    }
    if (S.screen === "mods" && e.code === "Escape") { e.preventDefault(); close(); }
  }

  // 모드가 만든 단추 (dudrim.button)
  function renderButtons() {
    for (const el of document.querySelectorAll(".modBtn")) el.remove();
    const where = { home: $("#top .actions"), song: $("#btnAuto") && $("#btnAuto").parentElement, pause: $("#pause .card") };
    for (const m of M.active) {
      for (const b of m.buttons) {
        const box = where[b.where];
        if (!box) continue;
        const el = document.createElement("button");
        el.className = "modBtn" + (b.where === "song" ? " small" : "");
        el.textContent = b.label;
        el.title = b.title || `모드: ${m.meta.name}`;
        el.onclick = (e) => { e.preventDefault(); try { b.onClick(e); } catch (err) { console.error(err); toast(`모드 '${m.meta.name}' 단추에서 오류: ${err.message}`); } };
        if (b.where === "home") box.insertBefore(el, $("#btnMods")); else box.appendChild(el);
      }
    }
  }

  function init(app) {
    if (S) return;
    S = app;
    $("#btnMods").onclick = () => open();
    $("#mdClose").onclick = close;
    $("#mdTabMine").onclick = () => setTab("mine");
    $("#mdTabWs").onclick = () => setTab("ws");
    $("#mdReload").onclick = () => location.reload();
    $("#mdNew").onclick = () => openEdit(null);
    $("#mdFile").onclick = () => $("#mdFilePick").click();
    $("#mdFilePick").onchange = () => { const f = Array.from($("#mdFilePick").files); $("#mdFilePick").value = ""; addFiles(f); };
    $("#mdGuide").onclick = copyGuide;
    $("#mdGuideSave").onclick = saveGuide;
    $("#mdFolder").onclick = async () => {
      try {
        const r = await fetch("/api/open-folder", { method: "POST", headers: { "X-Dudrim": "1", "Content-Type": "application/json" }, body: JSON.stringify({ which: "mods" }) });
        if (!r.ok) throw new Error("오류 " + r.status);
      } catch (e) { toast("폴더를 열지 못했어요: " + e.message); }
    };
    $("#meClose").onclick = () => closeEdit(false);
    $("#meCancel").onclick = () => closeEdit(false);
    $("#meCheck").onclick = runCheck;
    $("#meSave").onclick = () => saveEdit(false);
    $("#meSaveRun").onclick = () => saveEdit(true);
    $("#meCode").addEventListener("input", () => { escWarn = false; });
    $("#maYes").onclick = () => askDone && askDone(true);
    $("#maNo").onclick = () => askDone && askDone(false);
    M.onChange(() => { render(); renderButtons(); });
    renderButtons();
    // 고장 난 모드가 있으면 한 번 알림
    const bad = M.mods.filter((m) => m.rec.on && (m.status === "error" || m.status === "mismatch" || m.status === "old"));
    if (bad.length) setTimeout(() => toast(`모드 ${bad.length}개가 문제가 있어서 꺼졌어요 (모드 칸에서 볼 수 있어요): ${bad.map((m) => m.meta.name).join(", ")}`, 7000), 800);
    if (M.safe) setTimeout(() => toast("이번에는 모드 없이 켰어요. 모드 칸에서 문제가 된 모드를 끄거나 고쳐 주세요", 7000), 900);
  }

  M.ui = { init, open, close, onKey, onDrop: addFiles, openEdit, setTab, loadWs, render };
  if (M.readyApp) init(M.readyApp);       // 화면이 먼저 다 켜졌으면 바로
})();
