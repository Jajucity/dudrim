/* 두드림 노트 코드 (1.5.1): 노래마다 12글자 코드 → 친구가 같은 노래에 넣으면 같은 노트로 할 수 있음
   - 코드에 담는 것: 판 만드는 방식 번호 · 분석 종류(악기를 나눠 분석했는지) · 키 수 · '노트 다시 만들기' 설정과 씨앗 · 효과(1.6.0) · 그 판의 노트 지문
   - 넣는 쪽은 내 분석 자료로 같은 설정의 판을 브라우저 안에서 만들어 보고(engine.js) 노트 지문이 같은지 확인 → 같으면 그 설정으로 바꿈
   - 다르면(내 PC 판은 악기를 나눠 분석하고 사이트는 안 나눔 · 노래 파일이 다름 · 버전이 다름) 까닭과 할 수 있는 방법을 알려 줌
   - 서버·인터넷 없이 코드만으로 됨 (노래·노트 자료는 코드에 안 들어감) */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const APP = () => window.DudrimApp;
  const S = () => (window.DudrimApp ? window.DudrimApp.S : {});
  const cls = document.body.classList;
  const ED = cls.contains("site") ? "site" : cls.contains("friend") ? "friend" : "pc";
  const GEN = 1;            // 판 만드는 방식 번호: rg_chart.make_charts · engine.js makeCharts 를 바꾸면 올림
  // 코드 번호 칸(2비트): 1 = 방식 1 · 효과 없음 / 2 = 방식 1 · 효과 있음 (1.6.0: 효과는 노트 지문 칸 위 2비트, 지문은 16비트) / 0·3 = 앞으로 쓸 자리 (= 더 새 버전)
  // → GEN 을 올리면 이 번호도 새로 정해야 함 (12글자가 꽉 차서 코드 길이를 늘려야 할 수도). 1.5.1 은 번호 2 코드를 '친구가 더 새 버전' 으로 알려 줌
  const VER_PLAIN = 1, VER_FX = 2;
  const FXS = ["none", "rush", "stop", "pulse", "mix"];      // 효과 (game.js FX_KINDS 와 같은 차례 — 바꾸면 안 됨)
  const fxName = (k) => { const f = ((window.Dudrim && window.Dudrim.FX_KINDS) || []).find(([v]) => v === k); return f ? f[1] : k; };
  const AL = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";             // 초대 코드와 같은 글자 31개 (0·O·1·I·L 안 씀)
  const OPTS = [["amount", ["less", "normal", "more"]], ["focus", ["all", "drum", "melody"]], ["holds", ["none", "few", "normal", "many"]],
    ["chords", ["none", "few", "normal", "many"]], ["tempo", ["keep", "half", "double"]]];
  const DEF = { amount: "normal", focus: "all", holds: "normal", chords: "normal", tempo: "keep" };   // 값이 없을 때 (engine.js OPT_DEFAULT 와 같음)
  const optVal = (o, k, ch) => (ch.includes(o[k]) ? o[k] : DEF[k]);
  const DIFF_NAME = { easy: "쉬움", normal: "보통", hard: "어려움", expert: "매우 어려움" };
  const NC = { id: null, mine: null, busy: false, res: null, prev: undefined };

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function toast(m, ms) { const A = APP(); if (A) A.toast(m, ms); }

  // ── 코드 ↔ 값 ──
  // 53비트 = [코드 번호 2 · 나눈 분석 1 · 키 수 2 · 설정 5×2 · 씨앗 20 (0 = 처음 판)] 35비트 ⊕ 섞개(노트 지문 칸) · 노트 지문 칸 18 (효과가 있으면 효과 2 + 지문 16)
  // (섞개: 처음 판끼리도 노래마다 코드 모양이 달라 보이게) → ×59 (글자 하나를 잘못 적거나 이웃한 두 글자를 바꿔 적으면 늘 알아챔) → 31진수 12글자 "XXXX-XXXX-XXXX"
  const M64 = (1n << 64n) - 1n, M35 = (1n << 35n) - 1n;
  function mix(sig) {       // splitmix64 끝손질 → 35비트
    let x = (BigInt(sig) + 0x9E3779B97F4A7C15n) & M64;
    x = ((x ^ (x >> 30n)) * 0xBF58476D1CE4E5B9n) & M64;
    x = ((x ^ (x >> 27n)) * 0x94D049BB133111EBn) & M64;
    return (x ^ (x >> 31n)) & M35;
  }
  function encode(c) {
    const fx = Math.max(0, FXS.indexOf(c.fx));
    let h = 0n;
    const put = (v, bits) => { h = (h << BigInt(bits)) | BigInt(v); };
    put(fx ? VER_FX : VER_PLAIN, 2);
    put(c.sep ? 1 : 0, 1);
    put((c.lanes - 4) & 3, 2);
    const o = c.seed ? c.opts : null;
    for (const [k, ch] of OPTS) put(o ? ch.indexOf(optVal(o, k, ch)) : 0, 2);
    put(c.seed || 0, 20);
    const sig = fx ? (c.sig & 0xffff) | ((fx - 1) << 16) : c.sig & 0x3ffff;
    const d = ((h ^ mix(sig)) << 18n) | BigInt(sig);
    let v = d * 59n, s = "";
    for (let i = 0; i < 12; i++) { s = AL[Number(v % 31n)] + s; v /= 31n; }
    return s.slice(0, 4) + "-" + s.slice(4, 8) + "-" + s.slice(8);
  }
  // 글 속에서 코드 찾기 (친구가 보낸 글을 통째로 붙여 넣어도 됨) → 값 또는 { bad: 까닭 }
  function decode(text) {
    const t = String(text || "").toUpperCase();
    const C = "[2-9A-HJKMNP-Z]";
    const m = new RegExp(`(${C}{4})[-\\s.]+(${C}{4})[-\\s.]+(${C}{4})`).exec(t) || new RegExp(`(?:^|[^0-9A-Z])(${C}{12})(?![0-9A-Z])`).exec(t);
    if (!m) return { bad: t.replace(/[^0-9A-Z]/g, "").length ? "chars" : "empty" };
    const s = m.slice(1).join("");
    let v = 0n;
    for (const ch of s) v = v * 31n + BigInt(AL.indexOf(ch));
    if (v % 59n) return { bad: "typo" };
    const d = v / 59n;
    if (d >= 1n << 53n) return { bad: "typo" };
    const s18 = Number(d & 0x3ffffn);
    let h = (d >> 18n) ^ mix(s18);
    const get = (bits) => { const x = Number(h & ((1n << BigInt(bits)) - 1n)); h >>= BigInt(bits); return x; };
    const seed = get(20), ov = [];
    for (let i = OPTS.length - 1; i >= 0; i--) ov[i] = get(2);
    const lanes = get(2) + 4, sep = !!get(1), ver = get(2);
    if (seed > 999999 || OPTS.some(([, ch], i) => ov[i] >= ch.length)) return { bad: "typo" };
    const known = ver === VER_PLAIN || ver === VER_FX;
    const fx = ver === VER_FX ? FXS[(s18 >> 16) + 1] : "none";
    const sigBits = ver === VER_FX ? 16 : 18, sig = s18 & ((1 << sigBits) - 1);
    // opts = 친구 판 설정 (null = 처음 판 · seed 0 + 효과 = 처음 판 노트 + 효과)
    let opts = null;
    if (seed) { opts = { seed, fx }; OPTS.forEach(([k, ch], i) => { opts[k] = ch[ov[i]]; }); }
    else if (fx !== "none") opts = Object.assign({}, DEF, { seed: 0, fx });
    return { code: s.slice(0, 4) + "-" + s.slice(4, 8) + "-" + s.slice(8), ver, gen: known ? GEN : GEN + 1, fx, sep, lanes, opts, seed, sig, sigBits };
  }
  // 노트 지문: 난이도마다 노트 수 + 노트 차례대로 (줄 · 긴 노트인지) → SHA-256 앞 18비트
  // (시간은 넣지 않음: 파이썬 판과 브라우저 판의 아주 작은 소수점 차이에 흔들리지 않게 · 차례·줄·긴 노트가 같으면 같은 판)
  async function sigOf(chart) {
    const cs = (chart && chart.charts) || {};
    const parts = Object.keys(cs).sort().map((k) => {
      const ns = (cs[k].notes || []).slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      return k + ":" + ns.length + ":" + ns.map((n) => String.fromCharCode(65 + (n[1] | 0) * 2 + (n[2] ? 1 : 0))).join("");
    });
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts.join("|"))));
    return ((h[0] << 10) | (h[1] << 2) | (h[2] >> 6)) & 0x3ffff;
  }
  // 내 판 지문이 친구 코드의 지문과 같은지 (효과가 든 코드는 지문 16비트)
  const sigMatch = (mine, c) => (mine & ((1 << c.sigBits) - 1)) === c.sig;
  const optsOf = (s) => (s && s.chartOpts && s.chartOpts.seed ? s.chartOpts : null);       // 다시 만든 판 설정 (씨앗 있음)
  const fxOfSong = (s) => (s && s.chartOpts && FXS.includes(s.chartOpts.fx) ? s.chartOpts.fx : "none");
  // 판 설정 견주기 (null = 처음 판 · seed 0 + 효과 = 처음 판 노트 + 효과)
  function normC(o) {
    if (!o) return null;
    const fx = FXS.includes(o.fx) ? o.fx : "none", seed = o.seed | 0;
    return !seed && fx === "none" ? null : { seed, fx, o };
  }
  function sameOpts(a, b) {
    const x = normC(a), y = normC(b);
    if (!x || !y) return !x && !y;
    return x.seed === y.seed && x.fx === y.fx && (!x.seed || OPTS.every(([k, ch]) => optVal(x.o, k, ch) === optVal(y.o, k, ch)));
  }
  const RM_DESC = {
    amount: { less: "노트 적게", more: "노트 많이" }, focus: { drum: "드럼 따라", melody: "노래 따라" },
    holds: { none: "긴 노트 없음", few: "긴 노트 적게", many: "긴 노트 많이" },
    chords: { none: "동시 치기 없음", few: "동시 치기 적게", many: "동시 치기 많이" }, tempo: { half: "박자 절반", double: "박자 두 배" },
  };
  function optDesc(o) {           // o = 판 설정 (chartOpts) 또는 null
    const n = normC(o);
    if (!n) return "처음 판";
    const d = n.seed ? OPTS.map(([k]) => RM_DESC[k][n.o[k]]).filter(Boolean).join(" · ") : "";
    const f = n.fx !== "none" ? "효과 " + fxName(n.fx) : "";
    return (n.seed ? "다시 만든 판" : "처음 판") + [d, f].filter(Boolean).map((x) => " · " + x).join("");
  }

  // 브라우저 안 엔진 (사이트·친구판은 이미 있음, 내 PC 판은 처음 쓸 때 불러옴)
  let engP = null;
  function engine() {
    if (window.DudrimEngine) return Promise.resolve(window.DudrimEngine);
    if (!engP) {
      engP = new Promise((res, rej) => {
        const sc = document.createElement("script");
        sc.src = "engine.js";
        sc.onload = () => (window.DudrimEngine ? res(window.DudrimEngine) : rej(new Error("엔진을 불러오지 못했어요")));
        sc.onerror = () => { engP = null; rej(new Error("엔진을 불러오지 못했어요")); };
        document.head.appendChild(sc);
      });
    }
    return engP;
  }

  // ── 내 노래의 코드 ──
  async function mineOf(s) {
    const A = APP(), lanes = A.S.settings.lanes;
    const [ch, an] = await Promise.all([A.BE.getChart(s.id, lanes), A.BE.getAnalysis ? A.BE.getAnalysis(s.id).catch(() => null) : Promise.resolve(null)]);
    if (!an) throw new Error(NO_A());
    const o = optsOf(s), fx = fxOfSong(s);
    const sep = !!an.separated;
    const sig = await sigOf(ch.chart);
    return { code: encode({ gen: GEN, sep, lanes, opts: o, seed: o ? o.seed : 0, sig, fx }), sep, lanes, o: s.chartOpts || null, sig, fx };
  }
  // 분석 자료가 없을 때 (내 PC 판 도우미가 1.5.0 보다 예전 판이면 분석 자료를 못 줌 → 악기를 나눴는지 몰라서 코드를 만들지 않음)
  const NO_A = () => (ED === "pc" ? "도우미가 예전 판이에요. 게임 창을 닫고 5분쯤 뒤에 두드림을 다시 켜 주세요 (도우미가 새 판으로 바뀜)" : "이 노래의 분석 자료를 찾지 못했어요");
  // 이 코드가 누구와 똑같은지
  function whoSame(sep) {
    return sep ? "내 PC 판 · 정밀 분석을 켠 PC 프로그램 · 대결에서 받아 남긴 노래" : "사이트 · 정밀 분석을 끈 PC 프로그램";
  }

  // ── 창 열기·닫기 ──
  async function open() {
    const A = APP();
    const s = A && A.S.songs[A.S.sel];
    if (!s) return;
    NC.id = s.id;
    NC.mine = null;
    NC.res = null;
    NC.prev = undefined;
    $("#ncSong").textContent = s.title + (s.artist ? " · " + s.artist : "");
    $("#ncMine").textContent = "만드는 중…";
    $("#ncMineInfo").textContent = "";
    $("#ncIn").value = "";
    setMsg("");
    $("#dlgCode").hidden = false;
    A.S.screen = "code";
    setTimeout(() => $("#ncIn").focus({ preventScroll: true }), 30);
    try {
      const m = await mineOf(s);
      if (NC.id !== s.id) return;
      NC.mine = m;
      renderMine();
    } catch (e) {
      $("#ncMine").textContent = "—";
      $("#ncMineInfo").textContent = "코드를 만들지 못했어요: " + (e.message || e);
    }
  }
  function close() {
    if (NC.busy) return;
    $("#dlgCode").hidden = true;
    const A = APP();
    if (A && A.S.screen === "code") A.S.screen = "home";
  }
  function renderMine() {
    const m = NC.mine, A = APP();
    if (!m) return;
    $("#ncMine").textContent = m.code;
    $("#ncMineInfo").innerHTML = `${m.lanes}키 · ${esc(optDesc(m.o))}<br>같은 노래 파일이면 노트가 똑같아요: <b>${esc(whoSame(m.sep))}</b>` +
      (m.sep ? "<br><span class='dim'>사이트에서 하는 친구와는 분석 방식이 달라서 똑같지 않아요. 그 친구와는 '대결' 방에서 이 노래를 보내 주세요 (받은 노래를 남기면 노트까지 그대로예요).</span>" : "");
  }
  function shareText() {
    const A = APP(), m = NC.mine, s = A.S.songs.find((x) => x.id === NC.id);
    if (!m || !s) return "";
    return `두드림 노트 코드: ${m.code}\n노래: ${s.title}${s.artist ? " - " + s.artist : ""} (${m.lanes}키 · ${optDesc(m.o)})\n` +
      "두드림(https://jajucity.github.io/dudrim/)에서 같은 노래를 고르고 '노트 코드' → '친구 코드 넣기'에 붙여 넣으면 같은 노트로 할 수 있어요.";
  }
  async function copy(t, ok) {
    if (!t) return;
    try { await navigator.clipboard.writeText(t); toast(ok); }
    catch (e) { window.prompt("아래 글을 복사해 주세요", t); }
  }

  // ── 친구 코드 넣기 ──
  function setMsg(html, kind, acts) {
    const el = $("#ncMsg");
    el.innerHTML = html || "";
    el.className = "ncMsg" + (kind ? " " + kind : "");
    const box = $("#ncActs");
    box.innerHTML = "";
    box.hidden = !acts || !acts.length;
    for (const [label, fn, primary] of acts || []) {
      const b = document.createElement("button");
      b.className = "small" + (primary ? " primary" : "");
      b.textContent = label;
      b.onclick = fn;
      box.appendChild(b);
    }
  }
  const BAD = {
    empty: "친구가 보낸 노트 코드를 넣어 주세요 (예: K7M2-QX4P-9RTA).",
    chars: "노트 코드는 숫자·영어 12글자예요. 다시 확인해 주세요 (0·O·1·I·L 은 안 써요).",
    typo: "코드가 맞지 않아요. 한 글자가 틀렸거나 빠진 것 같아요. 친구가 보낸 글을 그대로 복사해서 붙여 넣어 주세요.",
  };
  async function check() {
    if (NC.busy || !NC.id) return;
    const A = APP();
    const c = decode($("#ncIn").value);
    if (c.bad) { setMsg(BAD[c.bad], "bad"); $("#ncIn").focus(); return; }
    $("#ncIn").value = c.code;
    const s = A.S.songs.find((x) => x.id === NC.id);
    if (!s) return;
    NC.busy = true;
    $("#ncApply").disabled = true;
    setMsg("확인하는 중… (친구 설정으로 노트를 만들어 보고 있어요)");
    let res = null;
    try {
      const an = A.BE.getAnalysis ? await A.BE.getAnalysis(s.id) : null;
      if (!an) throw new Error(NO_A());
      let same = false;
      if (c.gen === GEN) {           // 모르는 코드 번호(더 새 버전)는 만들어 보지 않음
        const E = await engine();
        const chart = E.makeCharts(an, c.lanes, 0, c.opts);     // 효과는 노트를 안 바꿈 (판 설정에만 들어감)
        same = sigMatch(await sigOf(chart), c);
      }
      res = { c, s, same, sep: !!an.separated };
    } catch (e) {
      setMsg("확인하지 못했어요: " + esc(e.message || e), "bad");
    } finally {
      NC.busy = false;              // show → apply 가 바로 이어서 바꿀 수 있게 먼저 풂
      $("#ncApply").disabled = false;
    }
    if (res && NC.id === s.id) { NC.res = res; await show(); }
  }
  // 확인한 결과 보여 주기 (같으면 바로 바꿈)
  async function show() {
    const r = NC.res, A = APP();
    if (!r) return;
    const { c, s } = r;
    const lanes = A.S.settings.lanes;
    const lanesNote = c.lanes !== lanes ? [`친구는 <b>${c.lanes}키</b>로 했어요. 지금은 ${lanes}키라서 노트가 달라요.`, [[`${c.lanes}키로 바꾸기`, () => setLanes(c.lanes), true]]] : null;
    if (r.same) {
      if (sameOpts(s.chartOpts, c.opts)) {
        setMsg((lanesNote ? "✓ 친구와 같은 판이에요." : "✓ 이미 친구와 똑같은 노트예요.") + (lanesNote ? "<br>" + lanesNote[0] : ""), "ok", lanesNote ? lanesNote[1] : null);
        return;
      }
      await apply(c.opts, lanesNote ? "친구와 같은 판 설정으로 바꿨어요" : "친구와 똑같은 노트로 바꿨어요" + (c.fx !== "none" ? ` (효과 ${fxName(c.fx)}도 같이)` : ""), lanesNote, lanesNote ? null : c);
      return;
    }
    if (c.gen > GEN) {               // 모르는 코드 번호: 친구가 더 새 버전 (설정을 읽을 수 없어서 '그래도 만들기' 도 없음)
      setMsg("친구 두드림이 더 새 버전이라 이 코드를 읽을 수 없어요.<ul><li>" + esc("두드림을 최신으로 바꾼 다음 코드를 다시 넣어 주세요" + (ED === "site" ? " (이 화면을 새로 고치면 돼요)." : ".")) +
        "</li><li>" + esc("친구가 '대결' 방을 열고 이 노래를 고르면 노트까지 그대로 받을 수 있어요 (받은 노래는 남길 수 있어요).") + "</li></ul>", "bad");
      return;
    }
    // 다를 때: 까닭 + 방법
    const why = [];
    if (c.gen !== GEN) {
      why.push(newer(c.gen) ? "친구 두드림이 더 새 버전이에요. 두드림을 최신으로 바꾸면 같은 노트가 나올 수 있어요" + (ED === "site" ? " (이 화면을 새로 고치면 돼요)." : ".")
        : "친구 두드림이 예전 버전이에요. 친구가 두드림을 최신으로 바꾸고 코드를 다시 보내 주면 돼요.");
    }
    if (c.sep && !r.sep) {
      why.push("친구는 악기를 나눠 분석하는 판(내 PC 판·정밀 분석)에서 만든 코드예요. " +
        (ED === "friend" ? "설정에서 '정밀 분석'을 켜면 노래를 악기별로 나눠 다시 분석해서 똑같아질 수 있어요." : "사이트에서는 악기를 나누지 않아서 똑같은 노트를 만들 수 없어요."));
    } else if (!c.sep && r.sep) {
      why.push("친구는 사이트(또는 정밀 분석을 끈 PC 프로그램)에서 만든 코드라, 악기를 나눠 분석한 내 노래와 분석이 달라요.");
    } else if (c.gen === GEN) {
      why.push("노래 파일이 친구 것과 다른 것 같아요 (다른 곳에서 받았거나 음질·길이가 다른 파일). 친구와 같은 파일을 넣으면 똑같아요.");
    }
    if (window.DudrimMods && (window.DudrimMods.active || []).length) why.push("모드를 켜 두었으면 노트가 달라질 수도 있어요.");
    why.push("친구가 '대결' 방을 열고 이 노래를 고르면 노트까지 그대로 받을 수 있어요 (받은 노래는 남길 수 있어요).");
    setMsg("친구와 똑같은 노트를 만들 수 없어요.<ul>" + why.map((w) => "<li>" + esc(w) + "</li>").join("") + "</ul>", "bad",
      [["그래도 같은 설정으로 만들기 (노트는 조금 달라요)", () => apply(c.opts, "친구와 같은 설정으로 만들었어요 (노트는 조금 달라요)", lanesNote), false]]);
  }
  function newer(g) { return g > GEN; }
  // 판 설정 바꾸기 (opts = null → 처음 판 · seed 0 + 효과 → 처음 판 노트 + 효과) · 전 노트로 되돌리기 단추
  // expect: 친구와 똑같다고 확인한 코드 → 바꾼 뒤 내 판도 정말 같은지 노트 지문을 다시 확인
  async function apply(opts, okMsg, lanesNote, expect) {
    const A = APP(), id = NC.id, s = A.S.songs.find((x) => x.id === id);
    if (!s || NC.busy) return;
    const prev = s.chartOpts ? Object.assign({}, s.chartOpts) : null;
    // 내 PC 판 도우미가 예전 판이면 효과를 몰라서 노트가 달라짐 → 바꾸지 않고 알려 줌
    if (opts && opts.fx && opts.fx !== "none" && A.S.oldHelper) {
      setMsg("이 코드에는 효과가 들어 있는데, 도우미가 예전 판이라 넣지 못해요. 게임 창을 닫고 5분쯤 뒤에 두드림을 다시 켠 다음(도우미가 새 판으로 바뀜) 코드를 다시 넣어 주세요.", "bad");
      return;
    }
    NC.busy = true;
    setMsg("바꾸는 중…");
    try {
      await A.BE.remake(id, opts ? Object.assign({}, opts) : null, A.S.settings.lanes, opts ? opts.seed | 0 : 0);
      A.clearCharts();
      await A.loadSongs(id);
      NC.prev = prev;
      const s2 = A.S.songs.find((x) => x.id === id) || s, cnt = s2.counts && s2.counts[A.S.diff];
      NC.mine = await mineOf(s2);
      renderMine();
      const acts = [["전 노트로 되돌리기", undo, false]];
      if (lanesNote) acts.unshift(...lanesNote[1]);
      if (!sameOpts(s2.chartOpts, opts)) {
        // 씨앗·효과가 안 들어감 = 내 PC 판 도우미가 예전 판 (1.5.0 까지는 다시 만들 때 늘 새 씨앗 · 1.5.1 까지는 효과를 모름)
        setMsg("판은 바꿨지만 친구 설정이 그대로 들어가지 않아서 노트가 달라요. " +
          (ED === "pc" ? "게임 창을 닫고 5분쯤 뒤에 두드림을 다시 켠 다음(도우미가 새 판으로 바뀜) 코드를 다시 넣어 주세요." : "화면을 새로 고친 다음 코드를 다시 넣어 주세요."), "bad", acts);
        return;
      }
      if (expect && !sigMatch(NC.mine.sig, expect)) {
        setMsg("친구와 같은 설정으로 바꿨지만, 이 컴퓨터에서 만든 노트가 친구 것과 조금 달라요. 똑같이 하려면 친구가 '대결' 방에서 이 노래를 보내 주세요.", "bad", acts);
        return;
      }
      toast(okMsg + (cnt ? ` · ${DIFF_NAME[A.S.diff] || ""} 노트 ${cnt}개` : ""), 5000);
      setMsg("✓ " + esc(okMsg) + "." + (lanesNote ? "<br>" + lanesNote[0] : ""), "ok", acts);
    } catch (e) {
      setMsg("바꾸지 못했어요: " + esc(e.message || e), "bad");
    } finally {
      NC.busy = false;
    }
  }
  async function undo() {
    const A = APP(), id = NC.id;
    if (NC.prev === undefined || NC.busy) return;
    const p = NC.prev;
    NC.busy = true;
    try {
      await A.BE.remake(id, p ? Object.assign({}, p) : null, A.S.settings.lanes, p ? p.seed | 0 : 0);
      A.clearCharts();
      await A.loadSongs(id);
      NC.prev = undefined;
      setMsg("전 노트로 되돌렸어요.", "");
      toast("전 노트로 되돌렸어요");
      const s2 = A.S.songs.find((x) => x.id === id);
      if (s2) { NC.mine = await mineOf(s2); renderMine(); }
    } catch (e) {
      setMsg("되돌리지 못했어요: " + esc(e.message || e), "bad");
    } finally {
      NC.busy = false;
    }
  }
  async function setLanes(n) {
    const A = APP();
    if (NC.busy) return;
    NC.busy = true;
    try {
      A.setLanes(n);
      toast(n + "키로 바꿨어요");
      await A.loadSongs(NC.id);
      const s = A.S.songs.find((x) => x.id === NC.id);
      if (s) { NC.mine = await mineOf(s); renderMine(); }
      const r = NC.res, want = r && r.same && r.c.lanes === n ? r.c : null;
      if (want && NC.mine && !sigMatch(NC.mine.sig, want)) setMsg(n + "키로 바꿨지만 노트가 친구 것과 조금 달라요. 똑같이 하려면 친구가 '대결' 방에서 이 노래를 보내 주세요.", "bad");
      else setMsg("✓ " + n + "키로 바꿨어요." + (want ? " 이제 친구와 똑같은 노트예요." : ""), "ok");
    } catch (e) {
      setMsg("바꾸지 못했어요: " + esc(e.message || e), "bad");
    } finally {
      NC.busy = false;
    }
  }

  function onKey(e) {
    if (e.code === "Escape") { e.preventDefault(); close(); return; }
    if (e.code === "Enter" || e.code === "NumpadEnter") {
      const ae = document.activeElement;
      if (ae && ae.tagName === "BUTTON" && ae.id !== "ncApply") return;    // 다른 단추는 그 단추대로
      e.preventDefault();
      check();
    }
  }
  let wired = false;
  function ready() {
    if (wired || !$("#dlgCode")) return;
    wired = true;
    $("#btnCode").onclick = open;
    $("#ncClose").onclick = close;
    $("#ncApply").onclick = check;
    $("#ncCopy").onclick = () => NC.mine && copy(NC.mine.code, "노트 코드를 복사했어요: " + NC.mine.code);
    $("#ncCopyMsg").onclick = () => copy(shareText(), "보낼 글을 복사했어요. 친구에게 붙여 넣어 보내 주세요");
    $("#ncIn").oninput = () => { if (!NC.busy) setMsg(""); };
  }

  window.DudrimCode = { open, close, ready, onKey, encode, decode, sigOf, engine, get state() { return NC; }, GEN };     // engine: 대결 악기 나누기(1.7.0)도 씀
})();
