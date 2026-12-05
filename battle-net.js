/* 두드림 대결 연결 (1.5): 초대 코드 → '만남 장소'(무료 공개 MQTT 중계 몇 곳)에서 서로 찾기 → 컴퓨터끼리 바로 연결(WebRTC)
   - 만남 장소에는 코드로 만든 이름표(해시)와, 코드로 잠근 연결 정보만 오감. 코드·이름·노래·점수는 만남 장소로 안 감
   - 연결된 뒤에는 방장을 가운데 둔 별 모양: 친구 ↔ 방장. 글(ctl)과 파일(bin)이 컴퓨터끼리 바로 오감
   - 시험할 때는 localStorage 'dudrim.signal' 에 만남 장소 주소 배열(JSON)을 넣어 바꿈 */
(function () {
  "use strict";
  const PROTO = 1;                                    // 대결 연결 방식 번호 (다르면 같은 방에 못 들어감)
  const ALPHA = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";    // 헷갈리는 0·O·1·I·L 은 뺌
  const CODE_LEN = 6;
  const MAX_GUESTS = 5;                               // 방장 + 5명 = 6명
  const BROKERS = ["wss://broker.emqx.io:8084/mqtt", "wss://broker.hivemq.com:8884/mqtt", "wss://test.mosquitto.org:8081/mqtt"];
  const ICE = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }, { urls: "stun:stun.cloudflare.com:3478" }];
  const CHUNK = 64 * 1024;                            // 파일 조각 크기
  const MAX_BLOB = 400 * 1024 * 1024;                 // 받을 수 있는 파일 하나의 크기
  const enc = new TextEncoder(), dec = new TextDecoder();

  const now = () => performance.now();
  const rid = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
  const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, "0")).join("");
  function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  function unb64(s) { const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; }
  function err(msg, code) { const e = new Error(msg); e.code = code; return e; }

  // ── 초대 코드 ──
  function newCode() {
    const r = crypto.getRandomValues(new Uint8Array(CODE_LEN));
    return Array.from(r, (b) => ALPHA[b % ALPHA.length]).join("");
  }
  // 적은 코드 → 바른 코드 (띄어쓰기·- 빼고 대문자) 또는 null
  function cleanCode(s) {
    const c = String(s || "").toUpperCase().replace(/[\s\-_.]/g, "");
    if (c.length !== CODE_LEN) return null;
    for (const ch of c) if (!ALPHA.includes(ch)) return null;
    return c;
  }
  // 코드 → 만남 장소 이름표 + 잠금 열쇠 (코드를 아는 사람만 연결 정보를 읽음)
  async function roomKeys(code) {
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode("dudrim-battle-room:" + code)));
    const k = await crypto.subtle.digest("SHA-256", enc.encode("dudrim-battle-key:" + code));
    const key = await crypto.subtle.importKey("raw", k, "AES-GCM", false, ["encrypt", "decrypt"]);
    return { roomId: hex(h).slice(0, 32), key };
  }
  async function seal(key, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(obj))));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv);
    out.set(ct, 12);
    return b64(out);
  }
  async function unseal(key, s) {
    const u = unb64(s);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.subarray(0, 12) }, key, u.subarray(12));
    return JSON.parse(dec.decode(pt));
  }

  // ── 만남 장소 하나: MQTT 3.1.1 (웹소켓 위, QoS 0 만) ──
  function mqStr(s) { const b = enc.encode(s); const o = new Uint8Array(2 + b.length); o[0] = b.length >> 8; o[1] = b.length & 255; o.set(b, 2); return o; }
  function mqPacket(first, ...parts) {
    let n = 0;
    for (const p of parts) n += p.length;
    const len = [];
    let x = n;
    do { let d = x % 128; x = Math.floor(x / 128); if (x > 0) d |= 128; len.push(d); } while (x > 0);
    const out = new Uint8Array(1 + len.length + n);
    out[0] = first;
    out.set(len, 1);
    let o = 1 + len.length;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  class Mqtt {
    constructor(url, topic, onText, onState) {
      this.url = url; this.topic = topic; this.onText = onText; this.onState = onState;
      this.ready = false; this.closed = false; this.buf = new Uint8Array(0); this.tries = 0;
      this.open();
    }
    open() {
      if (this.closed) return;
      let ws;
      try { ws = new WebSocket(this.url, ["mqtt"]); } catch (e) { this.fail(); return; }
      this.ws = ws;
      ws.binaryType = "arraybuffer";
      ws.onopen = () => {
        const id = "dudrim-" + rid(6);
        const vh = new Uint8Array([0, 4, 77, 81, 84, 84, 4, 2, 0, 40]);     // "MQTT" · 3.1.1 · 새 세션 · 40초 살아 있음 확인
        ws.send(mqPacket(0x10, vh, mqStr(id)));
      };
      ws.onmessage = (e) => this.feed(new Uint8Array(e.data));
      ws.onerror = () => { /* onclose 에서 */ };
      ws.onclose = () => this.fail();
    }
    fail() {
      const was = this.ready;
      this.ready = false;
      clearInterval(this.ping);
      if (this.ws) { this.ws.onclose = null; try { this.ws.close(); } catch (e) { /* 이미 닫힘 */ } this.ws = null; }
      if (was) this.onState(this);
      if (this.closed) return;
      this.tries++;
      clearTimeout(this.retry);
      this.retry = setTimeout(() => this.open(), Math.min(15000, 1500 * this.tries));     // 다시 붙어 봄
    }
    feed(chunk) {
      const b = new Uint8Array(this.buf.length + chunk.length);
      b.set(this.buf);
      b.set(chunk, this.buf.length);
      let p = 0;
      for (;;) {
        if (b.length - p < 2) break;
        let mul = 1, len = 0, q = p + 1, ok = false;
        while (q < b.length && q < p + 5) { const d = b[q++]; len += (d & 127) * mul; mul *= 128; if (!(d & 128)) { ok = true; break; } }
        if (!ok || q + len > b.length) break;
        this.handle(b[p], b.subarray(q, q + len));
        p = q + len;
      }
      this.buf = b.slice(p);
    }
    handle(first, body) {
      const type = first >> 4;
      if (type === 2) {                                       // CONNACK
        if (body[1] !== 0) { this.fail(); return; }
        const pid = new Uint8Array([0, 1]);
        this.ws.send(mqPacket(0x82, pid, mqStr(this.topic), new Uint8Array([0])));
      } else if (type === 9) {                                // SUBACK
        this.ready = true;
        this.tries = 0;
        clearInterval(this.ping);
        this.ping = setInterval(() => { try { this.ws.send(new Uint8Array([0xc0, 0])); } catch (e) { /* 닫힘 */ } }, 20000);
        this.onState(this);
      } else if (type === 3) {                                // PUBLISH
        const tl = (body[0] << 8) | body[1];
        let o = 2 + tl;
        if ((first >> 1) & 3) o += 2;                        // QoS 1·2 면 번호
        try { this.onText(dec.decode(body.subarray(o))); } catch (e) { /* 깨진 글 */ }
      }
    }
    publish(text) {
      if (!this.ready || !this.ws) return false;
      try { this.ws.send(mqPacket(0x30, mqStr(this.topic), enc.encode(text))); return true; } catch (e) { return false; }
    }
    close() {
      this.closed = true;
      clearTimeout(this.retry);
      clearInterval(this.ping);
      if (this.ws) {
        try { if (this.ready) this.ws.send(new Uint8Array([0xe0, 0])); } catch (e) { /* 이미 닫힘 */ }
        this.ws.onclose = null;
        try { this.ws.close(); } catch (e) { /* 이미 닫힘 */ }
      }
      this.ready = false;
    }
  }

  // ── 만남 장소 묶음: 여러 곳에 같이 보내고, 같은 글은 한 번만 받음 ──
  function brokerList() {
    try {
      const v = JSON.parse(localStorage.getItem("dudrim.signal") || "null");
      if (Array.isArray(v) && v.length && v.every((x) => typeof x === "string")) return v;
    } catch (e) { /* 기본 */ }
    return BROKERS;
  }
  class Signal {
    constructor(roomId, key, me, onMsg, onState) {
      this.key = key; this.me = me; this.onMsg = onMsg; this.onState = onState;
      this.seen = new Set(); this.seenQ = [];
      const topic = "dudrim/b" + PROTO + "/" + roomId;
      this.links = brokerList().map((u) => new Mqtt(u, topic, (t) => this.recv(t), () => this.onState(this.readyCount())));
    }
    readyCount() { return this.links.filter((l) => l.ready).length; }
    async send(to, body) {
      const env = JSON.stringify({ f: this.me, t: to, m: rid(6), d: await seal(this.key, body) });
      let n = 0;
      for (const l of this.links) if (l.publish(env)) n++;
      return n;
    }
    async recv(text) {
      let env;
      try { env = JSON.parse(text); } catch (e) { return; }
      if (!env || typeof env.f !== "string" || env.f === this.me || typeof env.d !== "string") return;
      if (env.t !== "*" && env.t !== this.me) return;
      if (this.seen.has(env.m)) return;
      this.seen.add(env.m);
      this.seenQ.push(env.m);
      if (this.seenQ.length > 600) this.seen.delete(this.seenQ.shift());
      let body;
      try { body = await unseal(this.key, env.d); } catch (e) { return; }      // 다른 코드의 글 (못 읽음)
      if (body && typeof body.t === "string") this.onMsg(env.f, body);
    }
    close() { for (const l of this.links) l.close(); this.links = []; }
  }

  // 연결 정보 모으기가 끝날 때까지 (또는 ms 만큼) 기다림
  function gathered(pc, ms) {
    if (pc.iceGatheringState === "complete") return Promise.resolve();
    return new Promise((res) => {
      const t = setTimeout(done, ms);
      function done() { clearTimeout(t); pc.removeEventListener("icegatheringstatechange", chk); res(); }
      function chk() { if (pc.iceGatheringState === "complete") done(); }
      pc.addEventListener("icegatheringstatechange", chk);
    });
  }

  // ── 친구 하나와의 연결 ──
  class Peer {
    constructor(room, id) {
      this.room = room; this.id = id; this.open = false; this.dead = false;
      this.last = now(); this.queue = []; this.sending = false; this.inc = null;
      const pc = this.pc = new RTCPeerConnection({ iceServers: room.ice });
      this.ctl = pc.createDataChannel("ctl", { negotiated: true, id: 0, ordered: true });
      this.bin = pc.createDataChannel("bin", { negotiated: true, id: 1, ordered: true });
      this.bin.binaryType = "arraybuffer";
      this.bin.bufferedAmountLowThreshold = 1 << 20;
      this.ctl.onopen = () => { this.open = true; this.wasOpen = true; this.last = now(); room._opened(this); };
      this.ctl.onclose = () => this.kill("lost");
      this.ctl.onmessage = (e) => {
        this.last = now();
        let m;
        try { m = JSON.parse(e.data); } catch (x) { return; }
        if (m && typeof m.t === "string") room._ctl(this, m);
      };
      this.bin.onmessage = (e) => { this.last = now(); this._bin(e.data); };
      pc.onconnectionstatechange = () => {
        const s = pc.connectionState;
        if (s === "failed" || s === "closed") this.kill(this.open ? "lost" : "blocked");
        else if (s === "disconnected") {
          clearTimeout(this.dcT);
          this.dcT = setTimeout(() => { if (pc.connectionState === "disconnected" || pc.connectionState === "failed") this.kill("lost"); }, 7000);
        }
      };
    }
    async offer() {
      await this.pc.setLocalDescription(await this.pc.createOffer());
      await gathered(this.pc, 3500);
      return this.pc.localDescription.sdp;
    }
    async answerTo(sdp) {
      await this.pc.setRemoteDescription({ type: "offer", sdp });
      await this.pc.setLocalDescription(await this.pc.createAnswer());
      await gathered(this.pc, 3500);
      return this.pc.localDescription.sdp;
    }
    async takeAnswer(sdp) {
      if (this.answered) return;
      this.answered = true;
      await this.pc.setRemoteDescription({ type: "answer", sdp });
    }
    send(m) {
      if (!this.open || this.ctl.readyState !== "open") return false;
      try { this.ctl.send(JSON.stringify(m)); return true; } catch (e) { return false; }
    }
    // 파일 보내기 (차례대로): head = 아무 정보(JSON), data = ArrayBuffer·Blob → 다 보내면 끝나는 약속
    sendBlob(head, data, onProgress) {
      return new Promise((resolve, reject) => {
        this.queue.push({ head, data, onProgress, resolve, reject });
        this._pump();
      });
    }
    async _pump() {
      if (this.sending) return;
      this.sending = true;
      try {
        while (this.queue.length) {
          const job = this.queue[0];
          job.started = true;
          let head = false;
          try {
            const buf = job.data instanceof Blob ? await job.data.arrayBuffer() : job.data;
            if (job.cancel) throw err("그만 보냈어요", "cancel");
            const size = buf.byteLength;
            if (this.bin.readyState !== "open") throw err("연결이 끊겼어요", "lost");
            this.bin.send(JSON.stringify(Object.assign({}, job.head, { size })));
            head = true;
            let off = 0, lastP = 0;
            while (off < size) {
              if (job.cancel) throw err("그만 보냈어요", "cancel");
              if (this.bin.readyState !== "open") throw err("연결이 끊겼어요", "lost");
              if (this.bin.bufferedAmount > 8 * CHUNK * 16) {
                await this._low();
                if (job.cancel) throw err("그만 보냈어요", "cancel");
                if (this.bin.readyState !== "open") throw err("연결이 끊겼어요", "lost");
              }
              const end = Math.min(size, off + CHUNK);
              this.bin.send(new Uint8Array(buf, off, end - off));
              off = end;
              if (job.onProgress && (off === size || now() - lastP > 120)) { lastP = now(); job.onProgress(off / size); }
            }
            job.resolve(size);
          } catch (e) {
            // 보내다 그만두면 받는 쪽에 '버려' 표시 (받던 조각을 버리고 다음 파일을 기다림)
            if (head && e.code === "cancel" && this.bin.readyState === "open") { try { this.bin.send('{"abort":1}'); } catch (x) { /* 닫힘 */ } }
            job.reject(e);
          }
          this.queue.shift();
        }
      } finally { this.sending = false; }
    }
    // 보낼 파일 그만두기: pred(head) 가 참인 것 (보내는 중이면 다음 조각 전에 멈춤)
    cancel(pred) {
      let n = 0;
      this.queue = this.queue.filter((j) => {
        if (!pred(j.head)) return true;
        n++;
        if (j.started) { j.cancel = true; return true; }      // 보내는 중 → _pump 가 멈추고 뺌
        j.reject(err("그만 보냈어요", "cancel"));
        return false;
      });
      return n;
    }
    _low() {
      return new Promise((res) => {
        const t = setTimeout(done, 3000);
        const ch = this.bin;
        function done() { clearTimeout(t); ch.removeEventListener("bufferedamountlow", done); res(); }
        ch.addEventListener("bufferedamountlow", done);
      });
    }
    _bin(d) {
      if (typeof d === "string") {
        let h;
        try { h = JSON.parse(d); } catch (e) { return; }
        if (!h || !(h.size >= 0) || h.size > MAX_BLOB) { this.inc = null; return; }      // {"abort":1} 도 여기서 버림
        this.inc = { h, parts: [], got: 0, lastP: 0 };
        if (h.size === 0) this._done();
        return;
      }
      const inc = this.inc;
      if (!inc) return;
      inc.parts.push(d);
      inc.got += d.byteLength;
      if (inc.got >= inc.h.size) this._done();
      else if (now() - inc.lastP > 150) { inc.lastP = now(); this.room._emit("progress", this.id, inc.h, inc.got / inc.h.size); }
    }
    _done() {
      const inc = this.inc;
      this.inc = null;
      const blob = new Blob(inc.parts, { type: inc.h.mime || "" });
      this.room._emit("progress", this.id, inc.h, 1);
      this.room._emit("blob", this.id, inc.h, blob);
    }
    kill(why) {
      if (this.dead) return;
      if (this.kicked) why = "kick";                   // 내보낸 친구는 먼저 끊겨도 '내보냄'
      this.dead = true;
      this.open = false;
      clearTimeout(this.dcT);
      for (const j of this.queue) j.reject(err("연결이 끊겼어요", "lost"));
      this.queue = [];
      try { this.pc.close(); } catch (e) { /* 이미 닫힘 */ }
      this.room._dead(this, why);
    }
  }

  // ── 방 ──
  // 방장: DudrimNet.host({ name }) · 친구: DudrimNet.join(code)
  // 알림(on): 'status'(글) · 'peer'(id) · 'leave'(id, 까닭) · 'open' · 'close'(까닭) · 'msg'(id, 글) · 'blob'(id, head, Blob) · 'progress'(id, head, 0~1) · 'clock'
  class Room {
    constructor(role, code) {
      this.role = role; this.code = code; this.me = rid(6); this.peers = new Map(); this.h = {};
      this.ice = ICE; this.offset = 0; this.closed = false; this.joinable = true; this.status = ""; this.maxGuests = MAX_GUESTS;
    }
    on(ev, fn) { (this.h[ev] = this.h[ev] || []).push(fn); return this; }
    _emit(ev, ...a) { for (const fn of this.h[ev] || []) { try { fn(...a); } catch (e) { console.error(e); } } }
    _status(s) { this.status = s; this._emit("status", s); }
    async _signal() {
      const { roomId, key } = await roomKeys(this.code);
      this.sig = new Signal(roomId, key, this.me, (f, b) => this._sig(f, b), (n) => this._emit("signal", n));
      // 만남 장소 한 곳이라도 붙을 때까지 (12초)
      const t0 = now();
      while (!this.sig.readyCount()) {
        if (this.closed) throw err("그만두었어요", "closed");
        if (now() - t0 > 12000) { this.sig.close(); throw err("만남 장소에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.", "signal"); }
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    // 만남 장소로 온 글
    async _sig(f, b) {
      if (this.closed) return;
      if (this.role === "host") {
        if (b.t === "join") {
          let p = this.peers.get(f);
          if (p && p.offerSdp && !p.open) { this.sig.send(f, { t: "offer", sdp: p.offerSdp }); return; }     // 못 받았나 봄 → 다시
          if (p) return;
          if (b.v !== PROTO) { this.sig.send(f, { t: "no", why: "ver", v: PROTO }); return; }
          if (!this.joinable) { this.sig.send(f, { t: "no", why: "closed" }); return; }
          if ([...this.peers.values()].filter((x) => !x.dead).length >= this.maxGuests) { this.sig.send(f, { t: "no", why: "full" }); return; }
          p = new Peer(this, f);
          this.peers.set(f, p);
          try {
            p.offerSdp = await p.offer();
            if (p.dead) return;
            this.sig.send(f, { t: "offer", sdp: p.offerSdp });
            // 길에서 사라졌을 수도 있으니 답이 올 때까지 몇 번 더 · 30초 안에 안 이어지면 버림
            p.offT = setInterval(() => {
              if (!this.sig || p.answered || p.open || p.dead) { clearInterval(p.offT); return; }
              this.sig.send(f, { t: "offer", sdp: p.offerSdp });
            }, 2000);
            setTimeout(() => { clearInterval(p.offT); if (!p.open && !p.dead) p.kill("timeout"); }, 30000);
          } catch (e) { p.kill("error"); }
        } else if (b.t === "answer") {
          const p = this.peers.get(f);
          if (p && !p.dead && typeof b.sdp === "string") { try { await p.takeAnswer(b.sdp); } catch (e) { p.kill("error"); } }
        }
      } else {
        if (b.t === "offer" && typeof b.sdp === "string") {
          if (this.hostId && this.hostId !== f) return;              // 다른 방장 (같은 코드) → 무시
          if (this.host) {
            if (this.host.open) return;
            if (b.sdp === this.offerSdp) { if (this.answerSdp) this.sig.send(f, { t: "answer", sdp: this.answerSdp }); return; }
            const old = this.host;                                   // 방장이 새로 시작함 → 새 연결로 바꿈
            this.host = null;
            old.kill("restart");
          }
          this.hostId = f;
          this.offerSdp = b.sdp;
          this.answerSdp = null;
          this._status("방장과 연결하는 중…");
          const p = this.host = new Peer(this, f);
          this.peers.set(f, p);
          try {
            const sdp = await p.answerTo(b.sdp);
            if (p.dead || p !== this.host) return;
            this.answerSdp = sdp;
            this.sig.send(f, { t: "answer", sdp });
            // 답이 길에서 사라졌을 수도 있으니 이어질 때까지 몇 번 더
            clearInterval(this.ansT);
            this.ansT = setInterval(() => {
              if (!this.sig || p.open || p.dead || p !== this.host) { clearInterval(this.ansT); return; }
              this.sig.send(f, { t: "answer", sdp });
            }, 2500);
          } catch (e) { p.kill("error"); }
        } else if (b.t === "no" && !this.hostId) {
          this._fail(b.why === "full" ? err("방이 꽉 찼어요 (6명까지).", "full")
            : b.why === "ver" ? err("방장과 두드림 버전이 달라요. 둘 다 최신 버전으로 업데이트해 주세요.", "ver")
              : err("지금은 이 방에 들어갈 수 없어요.", "closed"));
        }
      }
    }
    // 글 통로가 열림
    _opened(p) {
      if (this.role === "host") { this._emit("peer", p.id); return; }
      clearInterval(this.joinT);
      clearTimeout(this.joinTO);
      this._status("연결됐어요");
      // 친구는 이어진 뒤 만남 장소를 닫음 (방장은 다른 친구를 위해 열어 둠)
      setTimeout(() => { if (this.sig) { this.sig.close(); this.sig = null; } }, 1500);
      this.syncClock().then(() => this._emit("open"));
    }
    _ctl(p, m) {
      if (m.t === "hb") return;
      if (m.t === "ping") { p.send({ t: "pong", c: m.c, h: now() }); return; }
      if (m.t === "pong") { if (this._pong) this._pong(m); return; }
      if (m.t === "bye") { p.kill(m.why === "kick" ? "kick" : "bye"); return; }
      this._emit("msg", p.id, m);
    }
    _dead(p, why) {
      if (this.peers.get(p.id) === p) this.peers.delete(p.id);
      if (this.closed) return;
      if (this.role === "host") { if (p.wasOpen) this._emit("leave", p.id, why); return; }
      if (p === this.host) {
        if (!p.open && why === "blocked") this._fail(err("친구 컴퓨터와 바로 연결되지 않았어요. 학교·회사·휴대폰 핫스팟 인터넷은 막혀 있을 수 있어요.", "blocked"));
        else this._close(why);
      }
    }
    _fail(e) {
      if (this.closed) return;
      if (this._rej) { const r = this._rej; this._rej = null; r(e); }
      this.close(true);
    }
    _close(why) {
      if (this.closed) return;
      this.close(true);
      this._emit("close", why);
    }
    // 시계 맞추기 (친구): 방장 시계와의 차이 = 가장 빨리 돌아온 핑으로
    async syncClock() {
      if (this.role === "host" || !this.host) return;
      let best = null;
      for (let i = 0; i < 6; i++) {
        const got = await new Promise((res) => {
          const t = setTimeout(() => { this._pong = null; res(null); }, 1500);
          this._pong = (m) => { clearTimeout(t); this._pong = null; res(m); };
          this.host.send({ t: "ping", c: now() });
        });
        if (got) {
          const t1 = now(), rtt = t1 - got.c;
          if (!best || rtt < best.rtt) best = { rtt, off: got.h - (got.c + t1) / 2 };
        }
        await new Promise((r) => setTimeout(r, 60));
      }
      if (best) { this.offset = best.off; this.rtt = best.rtt; }
      this._emit("clock");
    }
    hostNow() { return now() + (this.role === "host" ? 0 : this.offset); }
    toLocal(hostT) { return hostT - (this.role === "host" ? 0 : this.offset); }
    // 보내기: 방장 → id 의 친구, 친구 → 방장 (id 는 안 씀)
    send(id, m) {
      const p = this.role === "host" ? this.peers.get(id) : this.host;
      return p ? p.send(m) : false;
    }
    broadcast(m, except) {
      let n = 0;
      for (const p of this.peers.values()) if (p.open && p.id !== except && p.send(m)) n++;
      return n;
    }
    sendBlob(id, head, data, onProgress) {
      const p = this.role === "host" ? this.peers.get(id) : this.host;
      if (!p || !p.open) return Promise.reject(err("연결이 끊겼어요", "lost"));
      return p.sendBlob(head, data, onProgress);
    }
    // 보내던·보낼 파일 그만두기 (id 를 주면 그 친구에게 가는 것만)
    cancelBlobs(pred, id) {
      let n = 0;
      for (const p of this.peers.values()) if (id == null || p.id === id) n += p.cancel(pred);
      return n;
    }
    openIds() { return [...this.peers.values()].filter((p) => p.open).map((p) => p.id); }
    kick(id) {
      const p = this.peers.get(id);
      if (!p) return;
      p.kicked = true;
      p.send({ t: "bye", why: "kick" });
      setTimeout(() => p.kill("kick"), 300);
    }
    // 살아 있는지 보기 (2초마다 한 번 소식, 12초 동안 아무 소식 없으면 끊김)
    _beat() {
      this.beatT = setInterval(() => {
        const t = now();
        for (const p of [...this.peers.values()]) {
          if (!p.open) continue;
          p.send({ t: "hb" });
          if (t - p.last > 12000) p.kill("lost");
        }
      }, 2000);
    }
    close(silent) {
      if (this.closed) return;
      this.closed = true;
      clearInterval(this.joinT);
      clearTimeout(this.joinTO);
      clearInterval(this.beatT);
      clearInterval(this.ansT);
      for (const p of [...this.peers.values()]) { p.send({ t: "bye" }); }
      setTimeout(() => { for (const p of [...this.peers.values()]) p.kill("bye"); }, 200);
      if (this.sig) { this.sig.close(); this.sig = null; }
      if (!silent) this._emit("close", "me");
    }
  }

  // 방 만들기 (방장): 만남 장소에 붙으면 끝남 → room.code 를 친구에게
  async function host(opts) {
    const room = new Room("host", (opts && opts.code) || newCode());
    room._status("만남 장소에 연결하는 중…");
    await room._signal();
    room._beat();
    room._status("친구를 기다리는 중");
    return room;
  }
  // 방 들어가기 (친구): 방장과 글 통로가 열리고 시계를 맞추면 끝남
  async function join(code, opts) {
    const c = cleanCode(code);
    if (!c) throw err("초대 코드는 숫자·영어 6글자예요. 다시 확인해 주세요.", "code");
    const room = new Room("guest", c);
    if (opts && opts.onStatus) room.on("status", opts.onStatus);
    room._status("만남 장소에 연결하는 중…");
    await room._signal();
    room._status("방을 찾는 중…");
    await new Promise((resolve, reject) => {
      room._rej = reject;
      room.on("open", () => { room._rej = null; resolve(); });
      const ask = () => { if (!room.hostId) room.sig && room.sig.send("*", { t: "join", v: PROTO }); };
      ask();
      room.joinT = setInterval(ask, 2000);
      room.joinTO = setTimeout(() => {
        if (room.hostId) room._fail(err("친구 컴퓨터와 바로 연결되지 않았어요. 학교·회사·휴대폰 핫스팟 인터넷은 막혀 있을 수 있어요.", "blocked"));
        else room._fail(err("방을 찾지 못했어요. 코드를 다시 확인하거나, 방장이 방을 열어 두었는지 물어봐 주세요.", "notfound"));
      }, (opts && opts.timeout) || 40000);
    });
    room._beat();
    return room;
  }

  window.DudrimNet = { PROTO, MAX_GUESTS, CODE_LEN, newCode, cleanCode, host, join, brokers: brokerList };
})();
