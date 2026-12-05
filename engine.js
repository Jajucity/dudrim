/* 두드림 분석·판 만들기 엔진 (자바스크립트판) — 파이썬 rg_analyze.py · rg_chart.py 를 그대로 옮김.
   사이트판(친구용)은 악기를 나누지 않은 원곡 소리만으로 분석한다 (파이썬의 '나누기 없이' 길과 같음).
   브라우저 화면과 일꾼(Web Worker) 양쪽에서 쓸 수 있게 DOM 을 쓰지 않음. */
(function (G) {
  "use strict";
  const ASR = 24000, HOP = 120, FPS = ASR / HOP;

  // ───────────────────────── 작은 도구 ─────────────────────────
  function rint(x) {             // numpy·파이썬 반올림 (딱 .5 면 짝수 쪽)
    const f = Math.floor(x), d = x - f;
    if (d > 0.5) return f + 1;
    if (d < 0.5) return f;
    return f % 2 === 0 ? f : f + 1;
  }
  const clip = (x, a, b) => (x < a ? a : x > b ? b : x);
  function sortedCopy(a) { return Float64Array.from(a).sort(); }
  function percentile(a, q) {
    if (!a.length) return NaN;
    const s = sortedCopy(a);
    const pos = (s.length - 1) * q / 100, lo = Math.floor(pos), hi = Math.min(s.length - 1, lo + 1);
    return s[lo] + (s[hi] - s[lo]) * (pos - lo);
  }
  const median = (a) => percentile(a, 50);
  function mean(a) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : NaN; }
  function std(a) { const m = mean(a); let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m); return Math.sqrt(s / a.length); }
  function argmax(a, from, to) { let k = from, v = -Infinity; for (let i = from; i < to; i++) if (a[i] > v) { v = a[i]; k = i; } return k; }
  // k번째로 작은 값 (배열을 바꿈)
  function select(arr, k) {
    let lo = 0, hi = arr.length - 1;
    while (hi > lo) {
      const pivot = arr[(lo + hi) >> 1];
      let i = lo, j = hi;
      while (i <= j) {
        while (arr[i] < pivot) i++;
        while (arr[j] > pivot) j--;
        if (i <= j) { const t = arr[i]; arr[i] = arr[j]; arr[j] = t; i++; j--; }
      }
      if (k <= j) hi = j; else if (k >= i) lo = i; else return arr[k];
    }
    return arr[k];
  }
  function quantileFast(src, q, step) {   // torch.quantile(선형) 을 고르기 알고리즘으로
    const n = Math.ceil(src.length / step);
    const a = new Float32Array(n);
    for (let i = 0, j = 0; j < n; i += step, j++) a[j] = src[i];
    const pos = (n - 1) * q, lo = Math.floor(pos);
    const vlo = select(a, lo);
    let vhi = vlo;
    if (lo + 1 < n) { let m = Infinity; for (let i = lo + 1; i < n; i++) if (a[i] < m) m = a[i]; vhi = Math.min(m, Infinity); }
    return vlo + (vhi - vlo) * (pos - lo);
  }
  function interp(x, xp, fp) {   // np.interp (xp 오름차순, 밖은 끝 값)
    const n = xp.length;
    if (x <= xp[0]) return fp[0];
    if (x >= xp[n - 1]) return fp[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xp[m] <= x) lo = m; else hi = m; }
    const t = (x - xp[lo]) / (xp[hi] - xp[lo]);
    return fp[lo] + (fp[hi] - fp[lo]) * t;
  }
  function searchsorted(a, v, right) {
    let lo = 0, hi = a.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (right ? a[m] <= v : a[m] < v) lo = m + 1; else hi = m; }
    return lo;
  }
  function movmax(x, a, b) {
    const n = x.length, out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let m = -Infinity;
      for (let j = i - a; j <= i + b; j++) { const v = x[j < 0 ? 0 : j >= n ? n - 1 : j]; if (v > m) m = v; }
      out[i] = m;
    }
    return out;
  }
  function movmean(x, a, b) {
    const n = x.length, w = a + b + 1, out = new Float64Array(n);
    const c = new Float64Array(n + a + b + 1);
    for (let i = 0; i < n + a + b; i++) { const j = i - a; c[i + 1] = c[i] + x[j < 0 ? 0 : j >= n ? n - 1 : j]; }
    for (let i = 0; i < n; i++) out[i] = (c[i + w] - c[i]) / w;
    return out;
  }
  function linfit(x, y, w) {
    let W = 0, mx = 0, my = 0;
    for (let i = 0; i < x.length; i++) { const wi = w ? w[i] : 1; W += wi; mx += wi * x[i]; my += wi * y[i]; }
    mx /= W; my /= W;
    let vx = 0, cxy = 0;
    for (let i = 0; i < x.length; i++) { const wi = w ? w[i] : 1; vx += wi * (x[i] - mx) * (x[i] - mx); cxy += wi * (x[i] - mx) * (y[i] - my); }
    if (vx <= 0) return [my, 0];
    const k = cxy / vx;
    return [my - k * mx, k];
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ───────────────────────── FFT ─────────────────────────
  class CFFT {       // 2의 거듭제곱 크기 복소 FFT
    constructor(n) {
      this.n = n;
      let bits = 0;
      while ((1 << bits) < n) bits++;
      this.rev = new Uint32Array(n);
      for (let i = 0; i < n; i++) { let r = 0, x = i; for (let b = 0; b < bits; b++) { r = (r << 1) | (x & 1); x >>= 1; } this.rev[i] = r; }
      this.cs = new Float64Array(n >> 1);
      this.sn = new Float64Array(n >> 1);
      for (let k = 0; k < (n >> 1); k++) { this.cs[k] = Math.cos(2 * Math.PI * k / n); this.sn[k] = Math.sin(2 * Math.PI * k / n); }
    }
    run(re, im, inverse) {
      const n = this.n, rev = this.rev, cs = this.cs, sn = this.sn, sg = inverse ? -1 : 1;
      for (let i = 0; i < n; i++) {
        const j = rev[i];
        if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
      }
      for (let size = 2; size <= n; size <<= 1) {
        const half = size >> 1, step = n / size;
        for (let i = 0; i < n; i += size) {
          for (let j = 0, k = 0; j < half; j++, k += step) {
            const c = cs[k], s = sg * sn[k];
            const p = i + j, q = p + half;
            const tr = re[q] * c + im[q] * s, ti = im[q] * c - re[q] * s;
            re[q] = re[p] - tr; im[q] = im[p] - ti;
            re[p] += tr; im[p] += ti;
          }
        }
      }
    }
  }
  class RFFT {       // 실수 N점 → 힘(|X|²) N/2+1 개
    constructor(N) {
      this.N = N;
      const n = N >> 1;
      this.n = n;
      this.c = new CFFT(n);
      this.re = new Float64Array(n);
      this.im = new Float64Array(n);
      this.wc = new Float64Array(n + 1);
      this.ws = new Float64Array(n + 1);
      for (let k = 0; k <= n; k++) { this.wc[k] = Math.cos(2 * Math.PI * k / N); this.ws[k] = Math.sin(2 * Math.PI * k / N); }
    }
    // x 의 off 부터 N 개에 창 win 을 곱해서 → out[0..n] = |X|²
    power(x, off, win, out) {
      const n = this.n, re = this.re, im = this.im;
      for (let m = 0; m < n; m++) {
        re[m] = x[off + 2 * m] * win[2 * m];
        im[m] = x[off + 2 * m + 1] * win[2 * m + 1];
      }
      this.c.run(re, im, false);
      for (let k = 0; k <= n; k++) {
        const k1 = k === n ? 0 : k, k2 = (n - k) % n;
        const a = re[k1], b = im[k1], c = re[k2], d = im[k2];
        const er = (a + c) / 2, ei = (b - d) / 2;
        const or_ = (b + d) / 2, oi = -(a - c) / 2;
        const wr = this.wc[k], wi = -this.ws[k];
        const xr = er + wr * or_ - wi * oi, xi = ei + wr * oi + wi * or_;
        out[k] = xr * xr + xi * xi;
      }
      return out;
    }
  }
  const _rfft = {};
  const rfft = (N) => (_rfft[N] || (_rfft[N] = new RFFT(N)));
  function hannPeriodic(N) { const w = new Float64Array(N); for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N); return w; }
  function hannSym(N) { const w = new Float64Array(N); for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)); return w; }
  function reflectPad(x, p) {
    const L = x.length, out = new Float32Array(L + 2 * p);
    for (let i = 0; i < out.length; i++) {
      let j = i - p;
      if (j < 0) j = -j;
      if (j >= L) j = 2 * (L - 1) - j;
      out[i] = x[j];
    }
    return out;
  }

  // ───────────────────────── 소리 시작(온셋) ─────────────────────────
  const _fb = {};
  function melfb(nfft, fmin, fmax, nm) {
    const key = [nfft, fmin, fmax, nm].join(",");
    if (_fb[key]) return _fb[key];
    const nf = nfft / 2 + 1;
    const hz2mel = (f) => 2595 * Math.log10(1 + f / 700), mel2hz = (m) => 700 * (Math.pow(10, m / 2595) - 1);
    const m0 = hz2mel(fmin), m1 = hz2mel(fmax);
    const fp = new Float64Array(nm + 2);
    for (let i = 0; i < nm + 2; i++) fp[i] = mel2hz(m0 + (m1 - m0) * i / (nm + 1));
    const bands = [];
    for (let m = 0; m < nm; m++) {
      const idx = [], w = [];
      for (let k = 0; k < nf; k++) {
        const f = k * (ASR / 2) / (nf - 1);
        const down = (f - fp[m]) / (fp[m + 1] - fp[m]), up = (fp[m + 2] - f) / (fp[m + 2] - fp[m + 1]);
        const v = Math.max(0, Math.min(down, up));
        if (v > 0) { idx.push(k); w.push(v); }
      }
      bands.push({ idx: Int32Array.from(idx), w: Float64Array.from(w) });
    }
    const cf = new Float64Array(nm);
    for (let m = 0; m < nm; m++) cf[m] = fp[m + 1];
    return (_fb[key] = { bands, cf });
  }

  // → { odf(Float64Array T), D(Float32Array T*nm, 칸마다), cf, nm, T }
  function logflux(x, nfft, fmin, fmax, nm = 80, lag = 2, maxSize = 3) {
    const pad = nfft / 2, xp = reflectPad(x, pad);
    const T = 1 + Math.floor(x.length / HOP);
    const win = hannPeriodic(nfft), F = rfft(nfft), pw = new Float64Array(nfft / 2 + 1);
    const { bands, cf } = melfb(nfft, fmin, fmax, nm);
    const M = new Float32Array(T * nm);
    for (let t = 0; t < T; t++) {
      F.power(xp, t * HOP, win, pw);
      for (let k = 0; k < pw.length; k++) pw[k] = Math.sqrt(pw[k]);
      const o = t * nm;
      for (let m = 0; m < nm; m++) {
        const b = bands[m];
        let s = 0;
        for (let q = 0; q < b.idx.length; q++) s += b.w[q] * pw[b.idx[q]];
        M[o + m] = s;
      }
    }
    const step = Math.max(1, Math.floor(M.length / 4000000));
    const ref = quantileFast(M, 0.999, step) + 1e-9;
    const Lg = new Float32Array(T * nm);
    for (let i = 0; i < M.length; i++) Lg[i] = Math.log1p(100 * M[i] / ref);
    const R = new Float32Array(T * nm);
    const h = maxSize >> 1;
    for (let t = 0; t < T; t++) {
      const o = t * nm;
      for (let m = 0; m < nm; m++) {
        let v = -Infinity;
        for (let j = m - h; j <= m + h; j++) if (j >= 0 && j < nm && Lg[o + j] > v) v = Lg[o + j];
        R[o + m] = maxSize > 1 ? v : Lg[o + m];
      }
    }
    const D = new Float32Array(T * nm);
    const odf = new Float64Array(T);
    for (let t = lag; t < T; t++) {
      const o = t * nm, p = (t - lag) * nm;
      let s = 0;
      for (let m = 0; m < nm; m++) { const v = Lg[o + m] - R[p + m]; const r = v > 0 ? v : 0; D[o + m] = r; s += r; }
      odf[t] = s / nm;
    }
    return { odf, D, cf, nm, T };
  }

  function peakPick(odf, delta, wait) {
    const k1 = Math.trunc(0.03 * FPS), k2 = Math.trunc(0.03 * FPS), a1 = Math.trunc(0.10 * FPS), a2 = Math.trunc(0.10 * FPS);
    const mx = movmax(odf, k1, k2), mn = movmean(odf, a1, a2);
    const w = Math.trunc(wait * FPS), out = [];
    for (let i = 0; i < odf.length; i++) {
      if (!(odf[i] >= mx[i] && odf[i] >= mn[i] + delta && odf[i] > 0)) continue;
      if (out.length && i - out[out.length - 1] <= w) {
        if (odf[i] > odf[out[out.length - 1]]) out[out.length - 1] = i;
        continue;
      }
      out.push(i);
    }
    return out;
  }

  function parabolic(odf, i) {
    const n = odf.length;
    const y0 = odf[clip(i - 1, 0, n - 1)], y1 = odf[i], y2 = odf[clip(i + 1, 0, n - 1)];
    const den = y0 - 2 * y1 + y2;
    let sh = Math.abs(den) > 1e-12 ? 0.5 * (y0 - y2) / den : 0;
    if (!isFinite(sh)) sh = 0;
    return i + clip(sh, -0.5, 0.5);
  }

  const BANDS = { low: [20, 180], high: [3000, 12000], mid: [180, 3000], all: [20, 12000] };
  function refineOne(xp, pad0, t, band, n, F, win, step, offs, pw) {
    const half = n >> 1, K = offs.length;
    const [lo, hi] = BANDS[band];
    const k0 = Math.ceil(lo * n / ASR), k1 = Math.ceil(hi * n / ASR);   // freqs >= lo, < hi
    const E = new Float64Array(K);
    const frame = new Float64Array(n);
    const c0 = rint(t * ASR) + pad0;
    for (let k = 0; k < K; k++) {
      const c = c0 + offs[k];
      for (let i = 0; i < n; i++) { let j = c - half + i; j = j < 0 ? 0 : j >= xp.length ? xp.length - 1 : j; frame[i] = xp[j]; }
      F.power(frame, 0, win, pw);
      let s = 0;
      for (let q = Math.max(0, k0); q < Math.min(pw.length, k1); q++) s += pw[q];
      E[k] = s;
    }
    const d = new Float64Array(K - 1);
    for (let k = 0; k < K - 1; k++) d[k] = E[k + 1] - E[k];
    const k = argmax(d, 0, d.length);
    const kk = clip(k, 1, d.length - 2);
    const y0 = d[kk - 1], y1 = d[kk], y2 = d[kk + 1], den = y0 - 2 * y1 + y2;
    let sh = Math.abs(den) > 1e-20 ? 0.5 * (y0 - y2) / den : 0;
    if (!isFinite(sh)) sh = 0;
    sh = clip(sh, -0.5, 0.5);
    const pos = offs[0] + (kk + 0.5 + sh) * step;
    const ok = d[k] > 0 && k > 0 && k < d.length - 1;
    return ok ? t + pos / ASR : t;
  }
  function refine(x, times, bands, n, search = 0.022, step = 24) {
    const half = n >> 1, S = Math.trunc(search * ASR);
    const offs = [];
    for (let o = -S; o <= S; o += step) offs.push(o);
    const pad0 = S + half + step + 2;
    const xp = new Float32Array(x.length + 2 * pad0);
    xp.set(x, pad0);
    const F = rfft(n), win = hannSym(n), pw = new Float64Array(n / 2 + 1);
    return times.map((t, i) => refineOne(xp, pad0, t, bands[i], n, F, win, step, offs, pw));
  }

  function dbEnv(x, hop = HOP, win = 600) {
    const n = Math.floor(x.length / hop) + 1, h = win >> 1;
    const L = x.length + h + h + hop;
    const c = new Float64Array(L + 1);
    for (let i = 0; i < L; i++) { const j = i - h; const v = j >= 0 && j < x.length ? x[j] : 0; c[i + 1] = c[i] + v * v; }
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) { const a = i * hop; out[i] = 10 * Math.log10((c[a + win] - c[a]) / win + 1e-12); }
    return out;
  }

  const KIND = { mix: { nfft: 1024, fmin: 30, fmax: 11000, delta: 0.045, wait: 0.030, ref: true, lagfix: 0.005 } };

  function onsets(x, kind, mixRef) {
    const P = KIND[kind];
    const { odf, D, cf, nm, T } = logflux(x, P.nfft, P.fmin, P.fmax);
    const nz = [];
    for (let i = 0; i < odf.length; i++) if (odf[i] > 0) nz.push(odf[i]);
    const norm = nz.length > 100 ? percentile(nz, 99) : 1.0;
    const odfN = new Float64Array(odf.length);
    for (let i = 0; i < odf.length; i++) odfN[i] = odf[i] / (norm + 1e-12);
    const pk = peakPick(odfN, P.delta, P.wait);
    const res = { odf: odfN, t: [], s: [], band: [], low: [], mid: [], high: [], cent: [] };
    if (!pk.length) return res;
    let t = pk.map((i) => parabolic(odfN, i) / FPS + P.lagfix);
    const bandsum = (lo, hi) => {
      const ms = [];
      for (let m = 0; m < nm; m++) if (cf[m] >= lo && cf[m] < hi) ms.push(m);
      return pk.map((p) => {
        if (!ms.length) return 0;
        let best = -Infinity;
        for (const d of [-1, 0, 1]) {
          const f = clip(p + d, 0, T - 1);
          let s = 0;
          for (const m of ms) s += D[f * nm + m];
          best = Math.max(best, s / ms.length);
        }
        return best;
      });
    };
    const low = bandsum(20, 180), mid = bandsum(180, 3000), high = bandsum(3000, 12000);
    const pl = percentile(low, 98) + 1e-12, pm = percentile(mid, 98) + 1e-12, ph = percentile(high, 98) + 1e-12;
    const lowN = low.map((v) => v / pl), midN = mid.map((v) => v / pm), highN = high.map((v) => v / ph);
    const band = lowN.map((l, i) => (l >= 0.45 ? "low" : midN[i] >= 0.40 ? "mid" : "high"));
    if (P.ref) {
      const rb = band.map((b) => (b === "low" ? "low" : "high"));
      const i256 = [], i512 = [];
      rb.forEach((b, i) => (b === "low" ? i256 : i512).push(i));
      const t2 = t.slice();
      if (i256.length) { const r = refine(x, i256.map((i) => t[i]), i256.map((i) => rb[i]), 256); i256.forEach((i, k) => { t2[i] = r[k]; }); }
      if (i512.length) { const r = refine(x, i512.map((i) => t[i]), i512.map((i) => rb[i]), 512); i512.forEach((i, k) => { t2[i] = r[k]; }); }
      t = t.map((v, i) => (Math.abs(t2[i] - v) < 0.014 ? t2[i] : v));
    }
    const pv = pk.map((i) => odfN[i]);
    const p95 = pv.length > 5 ? percentile(pv, 95) : Math.max(...pv);
    const s = pv.map((v) => clip(v / (p95 + 1e-12), 0, 1.5));
    const db = dbEnv(x);
    const aud = t.map((tt) => {
      const j = clip(rint(tt * FPS) + 5, 0, db.length - 1);
      let loud = -Infinity;
      for (let d = 0; d < 8; d += 2) loud = Math.max(loud, db[clip(j + d, 0, db.length - 1)]);
      return clip((loud - (mixRef - 34.0)) / 22.0, 0, 1);
    });
    // 소리 무게중심 음높이 (150~3000Hz)
    const cms = [];
    for (let m = 0; m < nm; m++) if (cf[m] >= 150 && cf[m] <= 3000) cms.push(m);
    const cmidi = cms.map((m) => 69 + 12 * Math.log2(cf[m] / 440));
    const cent = pk.map((p) => {
      let ws = 0, wm = 0;
      cms.forEach((m, q) => {
        let v = -Infinity;
        for (const d of [-1, 0, 1]) v = Math.max(v, D[clip(p + d, 0, T - 1) * nm + m]);
        ws += v; wm += v * cmidi[q];
      });
      return ws > 1e-9 ? wm / Math.max(ws, 1e-12) : NaN;
    });
    res.t = t;
    res.s = s.map((v, i) => v * aud[i]);
    res.band = band;
    res.low = lowN.map((v) => clip(v, 0, 1.5));
    res.mid = midN.map((v) => clip(v, 0, 1.5));
    res.high = highN.map((v) => clip(v, 0, 1.5));
    res.cent = cent;
    return res;
  }

  // ───────────────────────── 박자 ─────────────────────────
  function tempoCandidates(odf, fps, loBpm = 50, hiBpm = 230, prior = 118, priorStd = 0.9) {
    const mm = movmean(odf, Math.trunc(fps), Math.trunc(fps));
    const n = odf.length;
    let N = 1;
    while (N < 2 * n) N <<= 1;
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < n; i++) re[i] = Math.max(odf[i] - mm[i], 0);
    const F = new CFFT(N);
    F.run(re, im, false);
    for (let i = 0; i < N; i++) { re[i] = re[i] * re[i] + im[i] * im[i]; im[i] = 0; }
    F.run(re, im, true);
    const ac = new Float64Array(n);
    for (let i = 0; i < n; i++) ac[i] = re[i] / N;
    const a0 = ac[0] + 1e-12;
    for (let i = 0; i < n; i++) ac[i] /= a0;
    const lmin = Math.trunc(fps * 60 / hiBpm), lmax = Math.trunc(fps * 60 / loBpm) + 1;
    const lags = [];
    for (let L = lmin; L < Math.min(lmax, n - 1); L++) lags.push(L);
    const acv = (L) => { let i = Math.floor(L); const f = L - i; i = clip(i, 0, n - 2); return ac[i] * (1 - f) + ac[i + 1] * f; };
    const score = lags.map((L) => {
      const sc = acv(L) + 0.5 * acv(Math.min(L * 2, n - 2)) + 0.25 * acv(Math.min(L * 4, n - 2));
      const bpm = 60 * fps / L;
      return sc * Math.exp(-0.5 * Math.pow((Math.log2(bpm) - Math.log2(prior)) / priorStd, 2));
    });
    const order = score.map((v, i) => i).sort((a, b) => score[b] - score[a]);
    const out = [];
    for (const i of order) {
      let L = lags[i];
      if (i > 0 && i < lags.length - 1) {
        const y0 = score[i - 1], y1 = score[i], y2 = score[i + 1], den = y0 - 2 * y1 + y2;
        const sh = Math.abs(den) > 1e-12 ? 0.5 * (y0 - y2) / den : 0;
        L += clip(sh, -0.5, 0.5);
      }
      const b = 60 * fps / L;
      if (out.every((o) => Math.abs(b - o[0]) / o[0] > 0.04)) out.push([b, score[i]]);
      if (out.length >= 6) break;
    }
    return out;
  }

  function dpBeats(odf, fps, period, tightness = 120) {
    const n = odf.length, sd = std(odf) + 1e-12;
    const o = new Float64Array(n);
    for (let i = 0; i < n; i++) o[i] = odf[i] / sd;
    const w = [];
    for (let v = -period; v < period + 1; v += 1) w.push(Math.exp(-0.5 * Math.pow(v * 32 / period, 2)));
    const K = w.length, c0 = (K - 1) >> 1;
    const local = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = 0; j < K; j++) { const k = i + c0 - j; if (k >= 0 && k < n) s += w[j] * o[k]; }
      local[i] = s;
    }
    const lo = Math.max(1, rint(period / 2)), hi = rint(2 * period);
    const Lw = hi - lo + 1;
    const tx = new Float64Array(Lw);
    for (let j = 0; j < Lw; j++) { const win = -hi + j; tx[j] = -tightness * Math.pow(Math.log(-win / period), 2); }
    const cum = new Float64Array(n), back = new Int32Array(n).fill(-1);
    let lmax = -Infinity;
    for (let i = 0; i < n; i++) if (local[i] > lmax) lmax = local[i];
    const thr = 0.01 * lmax;
    let started = false;
    for (let i = 0; i < n; i++) {
      const z = Math.max(0, hi - i);
      if (z >= Lw) { cum[i] = local[i]; continue; }
      let best = -Infinity, bk = z;
      for (let j = z; j < Lw; j++) { const v = tx[j] + cum[i - hi + j]; if (v > best) { best = v; bk = j; } }
      cum[i] = local[i] + best;
      if (!started && local[i] < thr) back[i] = -1;
      else { back[i] = i - hi + bk; started = true; }
    }
    const mx = movmax(cum, 1, 1);
    const peaks = [];
    for (let i = 1; i < n - 1; i++) if (cum[i] >= mx[i]) peaks.push(i);
    if (!peaks.length) return { beats: [], local };
    const med = median(peaks.map((i) => cum[i]));
    const good = peaks.filter((i) => cum[i] >= 0.5 * med);
    const last = good.length ? good[good.length - 1] : peaks[peaks.length - 1];
    let beats = [last];
    while (back[beats[beats.length - 1]] >= 0 && beats.length < 100000) beats.push(back[beats[beats.length - 1]]);
    beats.reverse();
    if (beats.length) {
      const ls = beats.map((b) => local[b]);
      const th = 0.35 * Math.sqrt(mean(ls.map((v) => v * v)));
      const idx = [];
      ls.forEach((v, i) => { if (v >= th) idx.push(i); });
      if (idx.length) beats = beats.slice(idx[0], idx[idx.length - 1] + 1);
    }
    return { beats, local };
  }

  function piecewiseFit(b, minLen = 8, penalty = 0.012) {
    const n = b.length;
    if (n < 2 * minLen) return [[0, n]];
    const c1 = new Float64Array(n + 1), ci = new Float64Array(n + 1), cii = new Float64Array(n + 1);
    const cb = new Float64Array(n + 1), cib = new Float64Array(n + 1), cbb = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      c1[i + 1] = c1[i] + 1; ci[i + 1] = ci[i] + i; cii[i + 1] = cii[i] + i * i;
      cb[i + 1] = cb[i] + b[i]; cib[i + 1] = cib[i] + i * b[i]; cbb[i + 1] = cbb[i] + b[i] * b[i];
    }
    const sse = (a, c) => {
      const m = c1[c] - c1[a], si = ci[c] - ci[a], sii = cii[c] - cii[a];
      const sb = cb[c] - cb[a], sib = cib[c] - cib[a], sbb = cbb[c] - cbb[a];
      const vi = sii - si * si / m, cov = sib - si * sb / m, vb = sbb - sb * sb / m;
      const r = vb - (vi > 0 ? cov * cov / vi : 0);
      return Math.max(r, 0);
    };
    const best = new Float64Array(n + 1).fill(Infinity), arg = new Int32Array(n + 1);
    best[0] = 0;
    for (let c = minLen; c <= n; c++) {
      let bv = Infinity, ba = -1;
      for (let a = 0; a <= c - minLen; a++) {
        if (!isFinite(best[a])) continue;
        const v = best[a] + sse(a, c) + penalty;
        if (v < bv) { bv = v; ba = a; }
      }
      if (ba >= 0) { best[c] = bv; arg[c] = ba; }
    }
    const segs = [];
    let c = n;
    while (c > 0) { const a = arg[c]; segs.push([a, c]); c = a; }
    return segs.reverse();
  }

  function refineGrid(t0, P, refT, refW, tFrom, tTo, sub = 4, iters = 4) {
    const tt = [], ww = [];
    for (let i = 0; i < refT.length; i++) if (refT[i] >= tFrom - P && refT[i] <= tTo + P) { tt.push(refT[i]); ww.push(refW[i]); }
    if (tt.length < 8) return [t0, P, null, 0];
    let resMs = null, used = 0;
    for (let it = 0; it < iters; it++) {
      const k = tt.map((t) => rint((t - t0) / P * sub));
      const d = tt.map((t, i) => t - (t0 + k[i] * P / sub));
      const lim = it === 0 ? Math.min(0.030, P / sub * 0.35) : Math.min(0.022, P / sub * 0.3);
      const m = [];
      d.forEach((v, i) => { if (Math.abs(v) < lim) m.push(i); });
      if (m.length < 8) break;
      const dm = m.map((i) => d[i]);
      const md = median(dm);
      const mad = median(dm.map((v) => Math.abs(v - md))) + 1e-4;
      const hub = dm.map((v) => Math.min(1, 2.5 * mad / (Math.abs(v - md) + 1e-9)));
      const [a, b] = linfit(m.map((i) => k[i] / sub), m.map((i) => tt[i]), m.map((i, q) => ww[i] * hub[q]));
      if (!(0.7 * P < b && b < 1.3 * P)) break;
      t0 = a; P = b;
      let sw = 0, sd2 = 0;
      for (const i of m) { const e = tt[i] - (t0 + k[i] * P / sub); sd2 += ww[i] * e * e; sw += ww[i]; }
      resMs = Math.sqrt(sd2 / sw) * 1000;
      used = m.length;
    }
    return [t0, P, resMs, used];
  }

  function onsetGridPos(beats, refT, tol = 0.025) {
    const bi = beats.map((v, i) => i);
    const q = [], d = [], ok = [];
    for (let i = 0; i < refT.length; i++) {
      const u = interp(refT[i], beats, bi);
      const qq = rint(u * 4) / 4;
      const tq = interp(qq, bi, beats);
      q.push(qq);
      d.push(refT[i] - tq);
      ok.push(refT[i] > beats[0] && refT[i] < beats[beats.length - 1] && Math.abs(refT[i] - tq) < tol);
    }
    return { q, d, ok };
  }
  function gridResid(beats, refT, refW, tFrom, tTo) {
    const { d, ok } = onsetGridPos(beats, refT);
    let sw = 0, s = 0, n = 0;
    for (let i = 0; i < refT.length; i++) if (ok[i] && refT[i] >= tFrom && refT[i] <= tTo) { sw += refW[i]; s += refW[i] * d[i] * d[i]; n++; }
    if (n < 6) return null;
    return Math.sqrt(s / sw);
  }
  function localRefine(beats, refT, refW, sigma = 1.5, half = 3.0) {
    let out = beats.slice();
    for (let it = 0; it < 2; it++) {
      const { q, ok } = onsetGridPos(out, refT);
      const items = [];
      for (let i = 0; i < refT.length; i++) if (ok[i]) items.push([q[i], refT[i], refW[i]]);
      items.sort((a, b) => a[0] - b[0]);
      const U = items.map((x) => x[0]), Tt = items.map((x) => x[1]), Wt = items.map((x) => x[2]);
      const nw = out.slice();
      for (let i = 0; i < out.length; i++) {
        const a = searchsorted(U, i - half, false), b = searchsorted(U, i + half, true);
        if (b - a < 6) continue;
        const x = [], y = [], w = [];
        for (let j = a; j < b; j++) { const xx = U[j] - i; x.push(xx); y.push(Tt[j]); w.push(Wt[j] * Math.exp(-0.5 * (xx / sigma) * (xx / sigma))); }
        const [c0, c1] = linfit(x, y, w);
        if (Math.abs(c0 - out[i]) < 0.04 && c1 > 0) nw[i] = c0;
      }
      out = nw;
    }
    return out;
  }
  function beatsScore(beats, refT, refW, tFrom, tTo, tol = 0.012) {
    if (beats.length < 2) return 0;
    const bi = beats.map((v, i) => i);
    let sw = 0, sg = 0;
    for (let i = 0; i < refT.length; i++) {
      const t = refT[i];
      if (t < Math.max(tFrom, beats[0]) || t > Math.min(tTo, beats[beats.length - 1])) continue;
      const u = interp(t, beats, bi);
      let best = Infinity;
      for (const sub of [4, 3]) { const q = rint(u * sub) / sub; best = Math.min(best, Math.abs(t - interp(q, bi, beats))); }
      sw += refW[i];
      if (best < tol) sg += refW[i];
    }
    return sw > 0 ? sg / (sw + 1e-12) : 0;
  }
  function smoothDp(bt) {
    bt = bt.slice();
    if (bt.length >= 5) {
      const sm = bt.slice(), x = [-2, -1, 0, 1, 2];
      for (let q = 2; q < bt.length - 2; q++) sm[q] = linfit(x, bt.slice(q - 2, q + 3))[0];
      bt = sm;
    }
    return bt;
  }
  function segBeats(s, tFrom, tTo, ext = 1) {
    if (s.free) return smoothDp(s.dp);
    const a = tFrom == null ? s.from : tFrom, b = tTo == null ? s.to : tTo;
    const k0 = Math.floor((a - s.t0) / s.P) - ext, k1 = Math.ceil((b - s.t0) / s.P) + ext;
    const out = [];
    for (let k = k0; k <= k1; k++) out.push(s.t0 + k * s.P);
    return out;
  }
  function assemble(segs) {
    let beats = [];
    for (const s of segs) {
      if (s.free) beats.push(...smoothDp(s.dp));
      else {
        const k0 = Math.ceil((s.from - s.t0) / s.P - 0.5), k1 = Math.floor((s.to - s.t0) / s.P + 0.5);
        for (let k = k0; k <= k1; k++) beats.push(s.t0 + k * s.P);
      }
    }
    beats.sort((a, b) => a - b);
    if (beats.length > 1) {
      const diffs = [];
      for (let i = 1; i < beats.length; i++) diffs.push(beats[i] - beats[i - 1]);
      const med = median(diffs);
      const keep = [beats[0]];
      for (let i = 1; i < beats.length; i++) { if (beats[i] - keep[keep.length - 1] < 0.45 * med) continue; keep.push(beats[i]); }
      beats = keep;
    }
    return beats;
  }
  function growFit(s, refT, refW, tStart, tEnd) {
    let t0 = s.t0, P = s.P, a = s.from, b = s.to;
    for (let it = 0; it < 40; it++) {
      if (a <= tStart && b >= tEnd) break;
      const Lw = Math.max(b - a, 8 * P);
      a = Math.max(tStart, a - 0.5 * Lw); b = Math.min(tEnd, b + 0.5 * Lw);
      const [t0n, Pn, , used] = refineGrid(t0, P, refT, refW, a, b);
      if (used < 8 || Math.abs(Pn - P) / P > 0.01) return null;
      t0 = t0n; P = Pn;
    }
    return [t0, P];
  }
  function swingFeel(t0, P, refT, refW, tFrom, tTo) {
    const u = [], w = [];
    for (let i = 0; i < refT.length; i++) if (refT[i] >= tFrom && refT[i] <= tTo) { let v = ((refT[i] - t0) / P) % 1; if (v < 0) v += 1; u.push(v); w.push(refW[i]); }
    if (u.length < 16) return 4;
    const mass = (pos, tol = 0.045) => {
      let s = 0;
      for (let i = 0; i < u.length; i++) for (const p of pos) { let dd = ((u[i] - p) + 0.5) % 1; if (dd < 0) dd += 1; if (Math.abs(dd - 0.5) < tol) s += w[i]; }
      return s;
    };
    const trip = mass([1 / 3, 2 / 3]), six = mass([0.25, 0.75]), half = mass([0.5]);
    const tot = w.reduce((a, b) => a + b, 0);
    return trip > 1.3 * six && trip > 0.6 * half && trip > 0.12 * tot ? 3 : 4;
  }

  function buildGrid(btimes, refT, refW, dur) {
    let segs = [];
    for (const [a, c] of piecewiseFit(btimes)) {
      const idx = [], y = btimes.slice(a, c);
      for (let i = a; i < c; i++) idx.push(i - a);
      const [t0, P] = linfit(idx, y);
      let ss = 0;
      for (let i = 0; i < y.length; i++) { const r = y[i] - (t0 + idx[i] * P); ss += r * r; }
      const fitMs = Math.sqrt(ss / y.length) * 1000;
      segs.push({ from: btimes[a], to: btimes[c - 1], t0, P, fit_ms: Math.round(fitMs * 100) / 100, free: fitMs > 28.0, dp: y });
    }
    const refit = (s) => {
      if (s.free) { s.res_ms = null; s.used = 0; return s; }
      let [t0r, Pr, resMs, used] = refineGrid(s.t0, s.P, refT, refW, s.from, s.to);
      let ph = ((t0r - s.t0) / s.P + 0.5) % 1; if (ph < 0) ph += 1;
      if (Math.abs(Pr - s.P) / s.P > 0.02 || Math.abs(ph - 0.5) * s.P > 0.06) { t0r = s.t0; Pr = s.P; resMs = null; used = 0; }
      s.t0 = t0r; s.P = Pr; s.res_ms = resMs == null ? null : Math.round(resMs * 100) / 100; s.used = used;
      // 빠르기가 흔들리는 구간: 일정한 박이 동적 계획법 박보다 소리에 덜 붙으면 자유 구간(곳곳 맞춤)으로
      if (s.dp.length >= 8) {
        const scGrid = beatsScore(segBeats(s), refT, refW, s.from, s.to);
        const scDp = beatsScore(smoothDp(s.dp), refT, refW, s.from, s.to);
        if (scDp > scGrid + 0.05) { s.free = true; s.used = 0; }
      }
      return s;
    };
    segs = segs.map(refit);
    const nref = (a, b) => { let n = 0; for (const t of refT) if (t >= a && t <= b) n++; return n; };
    const mergePass = (seq) => {
      const out = [seq[0]];
      for (const s of seq.slice(1)) {
        const m = out[out.length - 1];
        if (!m.free) {
          const own = beatsScore(segBeats(s), refT, refW, s.from, s.to);
          const cont = beatsScore(segBeats(m, s.from, s.to), refT, refW, s.from, s.to);
          const nS = nref(s.from, s.to);
          if (cont >= 0.85 * own || (cont >= 0.6 * own && nS < 30)) {
            let j = { from: Math.min(m.from, s.from), to: Math.max(m.to, s.to), t0: m.t0, P: m.P, free: false, fit_ms: m.fit_ms,
              dp: m.dp.concat(s.dp).sort((a, b) => a - b) };
            j = refit(j);
            if (j.used > 0) {
              const nM = nref(m.from, m.to);
              const sep = (beatsScore(segBeats(m), refT, refW, m.from, m.to) * nM + own * nS) / Math.max(1, nM + nS);
              const js = beatsScore(segBeats(j), refT, refW, j.from, j.to);
              if (js >= 0.92 * sep) { out[out.length - 1] = j; continue; }
            }
          }
        }
        out.push(s);
      }
      return out;
    };
    segs = mergePass(segs);
    segs = mergePass(segs.slice().reverse()).reverse();
    const fixed = segs.filter((s) => !s.free);
    if (segs.length > 1 && fixed.length) {
      const lg = fixed.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a));
      const tStart = segs[0].from, tEnd = segs[segs.length - 1].to;
      const g = growFit(lg, refT, refW, tStart, tEnd);
      if (g) {
        let gs = { from: tStart, to: tEnd, t0: g[0], P: g[1], free: false, fit_ms: lg.fit_ms, dp: [].concat(...segs.map((s) => s.dp)) };
        gs = refit(gs);
        const scG = beatsScore(segBeats(gs), refT, refW, tStart, tEnd);
        const scP = beatsScore(assemble(segs), refT, refW, tStart, tEnd);
        if (gs.used > 0 && scG >= 0.95 * scP) segs = [gs];
      }
    }
    let beats = assemble(segs);
    for (const s of segs) s.n = s.dp.length;
    const first = segs[0], last = segs[segs.length - 1];
    const pre = [], post = [];
    if (beats.length) {
      let t = beats[0] - first.P;
      while (t > -0.02 && pre.length < 400) { pre.push(t); t -= first.P; }
      t = beats[beats.length - 1] + last.P;
      while (t < dur + 0.02 && post.length < 400) { post.push(t); t += last.P; }
    }
    beats = pre.concat(beats, post).sort((a, b) => a - b);
    if (beats.length > 8) {
      const loc = localRefine(beats, refT, refW);
      for (const s of segs) {
        const m = [];
        beats.forEach((b, i) => { if (b >= s.from - 0.01 && b <= s.to + 0.01) m.push(i); });
        if (m.length < 4) continue;
        const rC = gridResid(beats, refT, refW, s.from, s.to), rL = gridResid(loc, refT, refW, s.from, s.to);
        const scC = beatsScore(beats, refT, refW, s.from, s.to), scL = beatsScore(loc, refT, refW, s.from, s.to);
        s.local = !!(s.free || scL > scC + 0.03 || (rL != null && rC != null && rL < 0.8 * rC && scL >= scC - 0.01));
        if (s.local) for (const i of m) beats[i] = loc[i];
        s.resid_ms = rC == null ? null : Math.round(1000 * (s.local ? rL : rC) * 100) / 100;
      }
    }
    for (const s of segs) {
      s.sub = s.free ? 4 : swingFeel(s.t0, s.P, refT, refW, s.from, s.to);
      delete s.dp;
      s.from = Math.round(s.from * 1e4) / 1e4; s.to = Math.round(s.to * 1e4) / 1e4;
    }
    return { segs, beats };
  }

  function chromaBeats(x, beats) {
    const nfft = 4096, hop = 1200, pad = nfft / 2, xp = reflectPad(x, pad);
    const T = 1 + Math.floor(x.length / hop);
    const win = hannPeriodic(nfft), F = rfft(nfft), pw = new Float64Array(nfft / 2 + 1);
    const bins = [];
    for (let k = 0; k <= nfft / 2; k++) {
      const f = k * ASR / nfft;
      if (f >= 55 && f <= 2000) { let pc = rint(12 * Math.log2(f / 440)) % 12; if (pc < 0) pc += 12; bins.push([k, pc]); }
    }
    const Cm = new Float64Array(12 * T);
    for (let t = 0; t < T; t++) {
      F.power(xp, t * hop, win, pw);
      const acc = new Float64Array(12);
      for (const [k, pc] of bins) acc[pc] += Math.sqrt(pw[k]);
      for (let p = 0; p < 12; p++) Cm[p * T + t] = Math.log1p(acc[p]);
    }
    const fps = ASR / hop, out = [];
    for (let i = 0; i + 1 < beats.length; i++) {
      const i0 = Math.trunc(beats[i] * fps), i1 = Math.max(i0 + 1, Math.trunc(beats[i + 1] * fps));
      const v = new Float64Array(12);
      if (i1 <= T && i0 >= 0) for (let p = 0; p < 12; p++) { let s = 0; for (let t = i0; t < i1; t++) s += Cm[p * T + t]; v[p] = s / (i1 - i0); }
      let nrm = 0;
      for (let p = 0; p < 12; p++) nrm += v[p] * v[p];
      nrm = Math.sqrt(nrm) + 1e-9;
      out.push(Array.from(v, (a) => a / nrm));
    }
    return out;
  }
  function downbeatPhase(beats, feats, chroma) {
    const n = beats.length;
    if (n < 16) return [0, 0];
    const nov = new Float64Array(n);
    if (chroma && chroma.length > 1) {
      for (let i = 1; i < chroma.length; i++) { let c = 0; for (let p = 0; p < 12; p++) c += chroma[i][p] * chroma[i - 1][p]; nov[i] = 1 - c; }
    }
    const z = (v) => { const m = mean(v), s = std(v) + 1e-9; return Array.from(v, (a) => (a - m) / s); };
    const zn = z(nov), zf = z(feats);
    const score = zn.map((v, i) => v * 1.5 + zf[i]);
    const ph = [0, 1, 2, 3].map((k) => { const a = []; for (let i = k; i < n; i += 4) a.push(score[i]); return mean(a); });
    const k = argmax(ph, 0, 4);
    const srt = ph.slice().sort((a, b) => a - b);
    return [k, srt[3] - srt[2]];
  }
  function strengthNear(times, evT, evS, tol = 0.04) {
    const out = new Float64Array(times.length);
    if (!evT.length) return out;
    const order = evT.map((v, i) => i).sort((a, b) => evT[a] - evT[b]);
    const et = order.map((i) => evT[i]), es = order.map((i) => evS[i]);
    times.forEach((t, i) => {
      const a = searchsorted(et, t - tol, false), b = searchsorted(et, t + tol, false);
      let m = 0;
      for (let j = a; j < b; j++) m = Math.max(m, es[j]);
      if (b > a) out[i] = m;
    });
    return out;
  }
  function runs(mask, maxGap) {
    const idx = [];
    for (let i = 0; i < mask.length; i++) if (mask[i]) idx.push(i);
    if (!idx.length) return [];
    const out = [];
    let s = idx[0], p = idx[0];
    for (const i of idx.slice(1)) { if (i - p > maxGap + 1) { out.push([s, p + 1]); s = i; } p = i; }
    out.push([s, p + 1]);
    return out;
  }

  // ───────────────────────── 원곡의 주된 가락 (rg_analyze.melody_notes) ─────────────────────────
  // 악기를 나누지 않아서 목소리 음을 따로 못 보니, 원곡에서 가장 두드러진 가락(대개 노래)을 찾아 음표로 만든다.
  // → 길게 끄는 음 = 긴 노트, 음이 오르내림 = 줄 이동
  const MEL_VERSION = 1;
  const MN = 2048, MHOP = 240;
  const M_LO = 45, M_HI = 84, M_BC = 20;
  const M_NB = Math.round((M_HI - M_LO) * 100 / M_BC) + 1;
  const M_NH = 8, M_ALPHA = 0.8;

  // 2048점 창·10ms 마다 스펙트럼 봉우리 → 음 높이 칸(20센트)마다 배음 8개까지 더한 세기
  function melodySalience(x) {
    let xx = x;
    if (xx.length < MN) { const p = new Float32Array(MN); p.set(xx); xx = p; }
    const n = 1 + Math.floor((xx.length - MN) / MHOP);
    const win = hannPeriodic(MN), F = rfft(MN), pw = new Float64Array(MN / 2 + 1);
    const kmin = Math.ceil(80 * MN / ASR), kmax = Math.floor(5000 * MN / ASR);
    const ldb = new Float64Array(kmax + 2);
    const sal = new Float64Array(n * M_NB);
    const hw = new Float64Array(M_NH);
    for (let h = 0; h < M_NH; h++) hw[h] = Math.pow(M_ALPHA, h);
    for (let t = 0; t < n; t++) {
      F.power(xx, t * MHOP, win, pw);
      for (let k = kmin - 1; k <= kmax + 1; k++) ldb[k] = 20 * Math.log10(Math.sqrt(pw[k]) + 1e-10);
      let mx = -Infinity;
      for (let k = kmin; k <= kmax; k++) if (ldb[k] > mx) mx = ldb[k];
      const row = t * M_NB;
      for (let k = kmin; k <= kmax; k++) {
        const y0 = ldb[k - 1], y1 = ldb[k], y2 = ldb[k + 1];
        if (!(y1 > y0 && y1 >= y2 && y1 > mx - 40)) continue;
        const den = y0 - 2 * y1 + y2;
        const d = clip(Math.abs(den) > 1e-9 ? 0.5 * (y0 - y2) / den : 0, -0.5, 0.5);
        const f = (k + d) * ASR / MN;
        const amp = Math.pow(10, (y1 - 0.25 * (y0 - y2) * d) / 20) * Math.min(1, Math.pow(f / 100, 2));
        for (let h = 1; h <= M_NH; h++) {
          const pos = (69 + 12 * Math.log2(f / h / 440) - M_LO) * 100 / M_BC;
          if (!(pos > -5 && pos < M_NB + 4)) continue;
          const w0 = amp * hw[h - 1], base = Math.floor(pos);
          for (let off = -4; off <= 5; off++) {
            const b = base + off;
            if (b < 0 || b >= M_NB) continue;
            const dd = Math.abs(b - pos) / 5;
            if (dd >= 1) continue;
            const c = Math.cos(0.5 * Math.PI * dd);
            sal[row + b] += w0 * c * c;
          }
        }
      }
    }
    return { sal, n };
  }

  // 비터비: 음이 조금씩 움직이면 싸고 크게 뛰면 비싼 길 + '가락 없음' 상태 → 칸 번호 (-1 = 없음)
  function melodyPath(E, n, theta, lam = 0.02, lamMax = 0.35, kappa = 0.25) {
    const nb = M_NB;
    let D = new Float64Array(nb), ND = new Float64Array(nb);
    for (let j = 0; j < nb; j++) D[j] = E[j];
    let U = theta;
    const bp = new Int16Array(n * nb), fromU = new Uint8Array(n * nb), bpu = new Int32Array(n).fill(-1);
    const g = new Float64Array(nb), gi = new Int32Array(nb);
    for (let t = 1; t < n; t++) {
      for (let j = 0; j < nb; j++) {         // ±1 칸은 공짜
        let v = D[j], vi = j;
        if (j > 0 && D[j - 1] > v) { v = D[j - 1]; vi = j - 1; }
        if (j + 1 < nb && D[j + 1] > v) { v = D[j + 1]; vi = j + 1; }
        g[j] = v; gi[j] = vi;
      }
      for (let j = 1; j < nb; j++) if (g[j - 1] - lam > g[j]) { g[j] = g[j - 1] - lam; gi[j] = gi[j - 1]; }
      for (let j = nb - 2; j >= 0; j--) if (g[j + 1] - lam > g[j]) { g[j] = g[j + 1] - lam; gi[j] = gi[j + 1]; }
      let am = 0;
      for (let j = 1; j < nb; j++) if (D[j] > D[am]) am = j;
      const cap = D[am] - lamMax, fu = U - kappa, row = t * nb;
      for (let j = 0; j < nb; j++) {
        if (cap > g[j]) { g[j] = cap; gi[j] = am; }
        if (fu > g[j]) { g[j] = fu; fromU[row + j] = 1; }
        bp[row + j] = gi[j];
        ND[j] = g[j] + E[row + j];
      }
      const cu = D[am] - kappa;
      if (cu > U) { U = cu; bpu[t] = am; } else bpu[t] = -1;
      U += theta;
      const tmp = D; D = ND; ND = tmp;
    }
    const path = new Int32Array(n).fill(-1);
    let am = 0;
    for (let j = 1; j < nb; j++) if (D[j] > D[am]) am = j;
    let state = D[am] > U ? am : -1;
    for (let t = n - 1; t >= 0; t--) {
      path[t] = state;
      if (t === 0) break;
      if (state === -1) state = bpu[t];
      else if (fromU[t * nb + state]) state = -1;
      else state = bp[t * nb + state];
    }
    return path;
  }

  // 원곡(24kHz) → [[시작, 끝, MIDI(소수), 세기 0~1]] (파이썬 vocal_notes 와 같은 꼴)
  function melodyNotes(x, evT, evS) {
    const { sal, n } = melodySalience(x);
    const nb = M_NB;
    const mx = new Float64Array(n);
    for (let t = 0; t < n; t++) { let m = -Infinity; for (let j = 0; j < nb; j++) if (sal[t * nb + j] > m) m = sal[t * nb + j]; mx[t] = m; }
    const ref = percentile(mx, 95) + 1e-12;
    const E = new Float64Array(n * nb);
    for (let i = 0; i < E.length; i++) E[i] = Math.sqrt(sal[i] / ref);
    const sq = new Float64Array(n);
    for (let t = 0; t < n; t++) sq[t] = Math.sqrt(mx[t] / ref);
    const theta = percentile(sq, 50);
    const path = melodyPath(E, n, theta);
    const midi = new Float64Array(n).fill(NaN), st = new Float64Array(n);
    for (let t = 0; t < n; t++) {
      if (path[t] < 0) continue;
      const pi = clip(path[t], 1, nb - 2), r = t * nb;
      const y0 = E[r + pi - 1], y1 = E[r + pi], y2 = E[r + pi + 1], den = y0 - 2 * y1 + y2;
      const d = clip(Math.abs(den) > 1e-9 ? 0.5 * (y0 - y2) / den : 0, -0.5, 0.5);
      midi[t] = M_LO + (pi + d) * M_BC / 100;
      st[t] = E[r + path[t]];
    }
    const tt = (i) => (i * MHOP + MN / 2) / ASR;
    const notes = [];
    for (const [s, e] of runs(Array.from(path, (p) => p >= 0), 3)) {
      const L = e - s, seg = new Float64Array(L), gx = [], gy = [];
      for (let i = 0; i < L; i++) { seg[i] = midi[s + i]; if (!isNaN(seg[i])) { gx.push(i); gy.push(seg[i]); } }
      if (gx.length < 8) continue;
      for (let i = 0; i < L; i++) if (isNaN(seg[i])) seg[i] = interp(i, gx, gy);
      let cur = median(seg.subarray(0, Math.min(6, L)));
      const cuts = [];
      let pend = null;
      for (let t = 0; t < L; t++) {
        if (Math.abs(seg[t] - cur) > 0.7) {
          if (pend === null) pend = t;
          if (t - pend + 1 >= 5) { cuts.push(pend); cur = median(seg.subarray(pend, t + 1)); pend = null; }
        } else pend = null;
      }
      const pts = [0].concat(cuts, [L]);
      for (let q = 0; q + 1 < pts.length; q++) {
        const a = pts[q], b = pts[q + 1];
        if (b - a < 8) continue;          // 80ms 미만은 버림
        const p = median(seg.subarray(a, b));
        const lv = clip((median(st.subarray(s + a, s + b)) - 0.2) / 0.6, 0, 1);
        let t0 = tt(s + a);
        const t1 = tt(Math.min(s + b, n - 1));
        // 시작을 가까운 또렷한 소리 시작에 맞춤 (가락을 보는 창이 길어서 시작이 흐림)
        const j0 = searchsorted(evT, t0 - 0.08, false), j1 = searchsorted(evT, t0 + 0.05, false);
        if (j1 > j0) {
          const k = argmax(evS, j0, j1);
          if (evS[k] >= 0.1) t0 = evT[k];
        }
        if (t1 - t0 >= 0.06) notes.push([t0, t1, p, lv]);
      }
    }
    return notes;
  }

  // ───────────────────────── 전체 분석 ─────────────────────────
  // mix: Float32Array (24kHz 모노), dur: 초  →  파이썬 analyze(stems=None) 와 같은 모양의 결과
  function analyze(mix, dur, progress) {
    const prog = (f, m) => progress && progress(f, m);
    const r4 = (v) => Math.round(v * 1e4) / 1e4;
    const mixDb = dbEnv(mix);
    const mixRef = percentile(mixDb, 95);
    prog(0.05, "소리가 나는 순간 찾는 중");
    const ev = onsets(mix, "mix", mixRef);
    const bodf = ev.odf;
    const m2 = Math.floor(bodf.length / 2);
    const o100 = new Float64Array(m2);
    for (let i = 0; i < m2; i++) o100[i] = Math.max(bodf[2 * i], bodf[2 * i + 1]);
    prog(0.45, "박자 찾는 중");
    const cands = tempoCandidates(o100, 100);
    let bpm0 = cands.length ? cands[0][0] : 120;
    if (cands.length) {
      const bestS = cands[0][1];
      for (const [b, s] of cands.slice(1)) {
        if (s < 0.5 * bestS) continue;
        if (bpm0 < 88 && Math.abs(b / bpm0 - 2) < 0.06 && b <= 178) { bpm0 = b; break; }
        if (bpm0 > 178 && Math.abs(bpm0 / b - 2) < 0.06 && b >= 88) { bpm0 = b; break; }
      }
    }
    const P100 = 100 * 60 / bpm0;
    const { beats: bidx } = dpBeats(o100, 100, P100);
    const btimes = bidx.map((i) => i / 100);
    const refItems = [];
    ev.t.forEach((t, i) => { if (ev.s[i] > 0.25) refItems.push([t, ev.s[i]]); });
    refItems.sort((a, b) => a[0] - b[0]);
    const refT = refItems.map((x) => x[0]), refW = refItems.map((x) => x[1]);
    prog(0.6, "박자 맞추는 중");
    let segs, beats;
    if (btimes.length >= 8) ({ segs, beats } = buildGrid(btimes, refT, refW, dur));
    else {
      const P = 60 / bpm0;
      beats = [];
      for (let t = 0; t < dur; t += P) beats.push(t);
      segs = [{ from: 0, to: r4(dur), t0: 0, P, n: beats.length, fit_ms: null, res_ms: null, used: 0, free: true, sub: 4 }];
    }
    const main = segs.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a));
    const bpm = 60 / main.P;
    prog(0.75, "마디 찾는 중");
    const lowStr = strengthNear(beats, ev.t, ev.s.map((s, i) => s * ev.low[i]));
    const chroma = beats.length > 2 ? chromaBeats(mix, beats) : null;
    const [dphase, dconf] = downbeatPhase(beats, lowStr, chroma);
    // 박마다 세기
    const bi = beats.map((b) => clip(Math.trunc(b * FPS), 0, mixDb.length - 1));
    const edges = bi.concat([mixDb.length - 1]);
    const edb = [];
    for (let i = 0; i + 1 < edges.length; i++) {
      const a = edges[i], b = Math.max(edges[i + 1], a + 1);
      let s = 0;
      for (let j = a; j < b; j++) s += Math.pow(10, (mixDb[j] || -120) / 10);
      edb.push(10 * Math.log10(s / (b - a) + 1e-12));
    }
    const lo_ = percentile(edb, 10), hi_ = percentile(edb, 97);
    const en = edb.map((v) => clip((v - lo_) / Math.max(hi_ - lo_, 1e-6), 0, 1));
    const events = [];
    ev.t.forEach((t, i) => {
      if (ev.s[i] < 0.04) return;
      const c = ev.cent[i];
      events.push([r4(t), Math.round(ev.s[i] * 1000) / 1000, { low: 0, mid: 1, high: 2, all: 3 }[ev.band[i]],
        Math.round(ev.low[i] * 100) / 100, Math.round(ev.mid[i] * 100) / 100, Math.round(ev.high[i] * 100) / 100,
        isFinite(c) ? Math.round(c * 10) / 10 : null]);
    });
    prog(0.8, "가락 찾는 중");
    const rd = (v, k) => rint(v * Math.pow(10, k)) / Math.pow(10, k);
    const vnotes = melodyNotes(mix, ev.t, ev.s).map(([a, b, p, l]) => [rd(a, 3), rd(b, 3), rd(p, 2), rd(l, 2)]);
    const quiet = Array.from(mixDb, (v) => v < mixRef - 45);
    const silent = runs(quiet, 10).filter(([a, b]) => (b - a) / FPS > 1.0).map(([a, b]) => [Math.round(a / FPS * 1000) / 1000, Math.round(b / FPS * 1000) / 1000]);
    prog(0.85, "분석 끝");
    return {
      version: 2, engine: "js", dur: r4(dur), bpm: Math.round(bpm * 1000) / 1000,
      bpm_cands: cands.map(([b, s]) => [Math.round(b * 100) / 100, Math.round(s * 1e4) / 1e4]),
      beats: beats.map((b) => Math.round(b * 1e5) / 1e5), downbeat: dphase, downbeat_conf: Math.round(dconf * 1000) / 1000,
      segments: segs, energy: en.map((v) => Math.round(v * 1000) / 1000), levels: {}, events: { mix: events }, vnotes,
      silent, separated: false, melody: MEL_VERSION,
    };
  }

  // ───────────────────────── 판 만들기 (rg_chart.py) ─────────────────────────
  const DIFFS = [
    { key: "easy", name: "쉬움", nps: [0.9, 2.1], gap: 0.30, depth: 2, min_score: 0.30, chord: 0.0, hold_beats: 1.5, jack: 0.55, chord_max: 1 },
    { key: "normal", name: "보통", nps: [1.8, 3.9], gap: 0.165, depth: 2, min_score: 0.22, chord: 0.05, hold_beats: 1.0, jack: 0.30, chord_max: 2 },
    { key: "hard", name: "어려움", nps: [3.2, 6.6], gap: 0.105, depth: 3, min_score: 0.16, chord: 0.10, hold_beats: 0.75, jack: 0.17, chord_max: 2 },
    { key: "expert", name: "매우 어려움", nps: [5.0, 10.5], gap: 0.068, depth: 4, min_score: 0.11, chord: 0.16, hold_beats: 0.5, jack: 0.11, chord_max: 3 },
  ];
  const W = { kick: 1.0, snare: 0.95, hat: 0.32, bass: 0.55, other: 0.62, vocal: 0.9, vonset: 0.5, mix: 0.9 };
  const CLS = { kick: "k", snare: "s", hat: "h", bass: "b", other: "o", vocal: "v", vonset: "v", mix: "m" };
  function por(vals) { let p = 1; for (const v of vals) p *= 1 - Math.min(0.98, Math.max(0, v)); return 1 - p; }

  class Slot {
    constructor(t, beat, frac, level, free) {
      this.t = t; this.beat = beat; this.frac = frac; this.level = level; this.free = !!free;
      this.src = {}; this.vp = null; this.cp = null; this.vdur = 0; this.score = 0; this.tol = 0.03;
    }
    add(k, s) { if (s > (this.src[k] || 0)) this.src[k] = s; }
    cls() {
      const ks = Object.keys(this.src);
      if (!ks.length) return "-";
      let best = ks[0];
      for (const k of ks) if ((W[k] || 0.5) * this.src[k] > (W[best] || 0.5) * this.src[best]) best = k;
      return CLS[best];
    }
  }

  function allEvents(A) {
    const items = [];
    const wts = [["drums", 1.0], ["bass", 0.6], ["other", 0.7], ["vocals", 0.5], ["mix", 1.0]];
    for (const [k, w] of wts) for (const e of (A.events || {})[k] || []) items.push([e[0], e[1] * w]);
    for (const v of A.vnotes || []) items.push([v[0], 0.5 + 0.5 * v[3]]);
    items.sort((a, b) => a[0] - b[0]);
    return [items.map((x) => x[0]), items.map((x) => x[1])];
  }

  function buildSlots(A) {
    const beats = A.beats, segs = A.segments || [], dph = A.downbeat || 0;
    const [et, ew] = allEvents(A);
    const slots = [];
    for (let i = 0; i + 1 < beats.length; i++) {
      const b0 = beats[i], b1 = beats[i + 1], P = b1 - b0;
      let segSub = 4;
      for (const s of segs) if (s.from - P <= b0 && b0 <= s.to + P) segSub = s.sub || 4;
      const a = searchsorted(et, b0 - 0.08 * P, false), b = searchsorted(et, b1 - 0.08 * P, false);
      let e16 = 0, e3 = 0;
      for (let j = a; j < b; j++) {
        const f = (et[j] - b0) / P;
        if (Math.abs(f - 0.25) < 0.06 || Math.abs(f - 0.75) < 0.06) e16 += ew[j];
        if (Math.abs(f - 1 / 3) < 0.06 || Math.abs(f - 2 / 3) < 0.06) e3 += ew[j];
      }
      const swing = segSub === 3 ? !(e16 > 1.3 * e3 + 0.2) : e3 > 1.5 * e16 + 0.3;
      const fr = [[0, (((i - dph) % 4) + 4) % 4 ? 1 : 0]];
      if (swing) fr.push([1 / 3, 2], [2 / 3, 2], [1 / 6, 4], [0.5, 3], [5 / 6, 4]);
      else {
        fr.push([0.5, 2], [0.25, 3], [0.75, 3]);
        if (P > 0.6) fr.push([0.125, 4], [0.375, 4], [0.625, 4], [0.875, 4]);
      }
      fr.sort((x, y) => x[0] - y[0]);
      for (const [f, lv] of fr) slots.push(new Slot(b0 + f * P, i, f, lv));
    }
    if (slots.length > 1) {
      for (let i = 0; i < slots.length; i++) {
        const left = i > 0 ? slots[i].t - slots[i - 1].t : slots[1].t - slots[0].t;
        const right = i + 1 < slots.length ? slots[i + 1].t - slots[i].t : slots[i].t - slots[i - 1].t;
        slots[i].tol = Math.min(0.036, 0.42 * Math.min(left, right));
      }
    }
    return { slots, beats };
  }

  function placeEvents(A, slots) {
    const times = slots.map((s) => s.t);
    const extra = [];
    const snap = (t, scale = 1.0) => {
      const j = searchsorted(times, t, false);
      let best = null, bd = 1e9;
      for (const k of [j - 1, j]) if (k >= 0 && k < slots.length) { const d = Math.abs(slots[k].t - t); if (d < bd) { best = slots[k]; bd = d; } }
      if (!best) return null;
      return bd <= best.tol * scale ? best : null;
    };
    const put = (kind, t, s, scale = 1.0, cent = null) => {
      const sl = snap(t, scale);
      if (!sl) {
        if (s >= 0.55) { const ns = new Slot(t, -1, 0, 3, true); ns.add(kind, s); if (cent != null) ns.cp = cent; extra.push(ns); }
        return null;
      }
      if (cent != null && s >= (sl.src[kind] || 0)) sl.cp = cent;
      sl.add(kind, s);
      return sl;
    };
    const ev = A.events || {};
    const c6 = (e) => (e.length > 6 ? e[6] : null);
    if (A.separated) {
      for (const e of ev.drums || []) {
        const [t, s, band, lo, mi] = e;
        if (band === 0) { put("kick", t, s); if (mi > 0.6) put("snare", t, s * 0.8); }
        else if (band === 1) put("snare", t, s);
        else put("hat", t, s);
      }
      for (const e of ev.bass || []) put("bass", e[0], e[1]);
      for (const e of ev.other || []) put("other", e[0], e[1], 1.0, c6(e));
      for (const e of ev.vocals || []) put("vonset", e[0], e[1], 1.25);
    } else {
      // 세기는 밴드마다 따로 맞춤 (악기를 나눴을 때처럼 작은 하이햇도 제 몫만큼)
      const mixev = ev.mix || [], bnorm = {};
      for (const b of [0, 1, 2]) { const vals = mixev.filter((e) => e[2] === b).map((e) => e[1]); bnorm[b] = vals.length >= 8 ? percentile(vals, 95) : 1.0; }
      for (const e of mixev) {
        const [t, s0, band, lo, mi, hi] = e;
        const s = Math.min(1.5, s0 / Math.max(bnorm[band] == null ? 1.0 : bnorm[band], 0.05)) * 0.9;
        if (band === 0) { put("kick", t, s); if (mi > 0.6 && hi > 0.5) put("snare", t, s * 0.8); }
        else if (band === 1) { if (hi > 0.5) put("snare", t, s * 0.9); put("other", t, s, 1.0, c6(e)); }
        else put("hat", t, s);
      }
    }
    for (const [a, b, p, lv] of A.vnotes || []) {
      const sl = snap(a, 1.3);
      if (!sl) continue;
      const v = 0.35 + 0.65 * lv;
      if (v >= (sl.src.vocal || 0)) { sl.add("vocal", v); sl.vp = p; sl.vdur = b - a; }
    }
    extra.sort((x, y) => x.t - y.t);
    const merged = [];
    for (const s of extra) {
      if (merged.length && s.t - merged[merged.length - 1].t < 0.04) { for (const k in s.src) merged[merged.length - 1].add(k, s.src[k]); continue; }
      merged.push(s);
    }
    return slots.concat(merged).sort((x, y) => x.t - y.t);
  }

  function scoreSlots(slots, w) {
    w = w || W;
    const bonus = { 0: 0.16, 1: 0.10, 2: 0.03, 3: 0.0, 4: -0.06 };
    for (const s of slots) {
      const ks = Object.keys(s.src);
      if (!ks.length) { s.score = 0; continue; }
      s.score = por(ks.map((k) => w[k] * s.src[k])) + (bonus[s.level] || 0);
    }
  }
  function energyAt(A, bi) {
    const en = A.energy || [];
    if (!en.length) return 0.5;
    const i = Math.min(Math.max(bi, 0), en.length - 1);
    return mean(en.slice(Math.max(0, i - 3), Math.min(en.length, i + 4)));
  }

  function selectSlots(A, slots, D, beats) {
    const [loN, hiN] = D.nps, nb = beats.length;
    const chosen = [];
    let carry = 0;
    const byBar = new Map();
    // 나누지 않은 분석은 찾는 소리가 적어서 문턱을 낮춤 (실제 노래로 PC 판과 단계를 맞춘 값)
    const minScore = D.min_score * (A.separated ? 1.0 : (D.depth >= 3 ? 0.6 : 0.7));
    for (const s of slots) {
      if (s.score < minScore) continue;
      if (s.level > D.depth && !(s.level === 4 && D.depth >= 4)) {
        if (s.level > D.depth + 1 || s.score < minScore + 0.45) continue;
      }
      const bi = s.beat >= 0 ? s.beat : searchsorted(beats, s.t, false) - 1;
      const bar = Math.floor(Math.max(bi, 0) / 4);
      if (!byBar.has(bar)) byBar.set(bar, []);
      byBar.get(bar).push(s);
    }
    for (const bar of Array.from(byBar.keys()).sort((a, b) => a - b)) {
      let cand = byBar.get(bar);
      const b0 = beats[Math.min(bar * 4, nb - 1)];
      const b1 = bar * 4 + 4 < nb ? beats[Math.min(bar * 4 + 4, nb - 1)] : b0 + 4 * (beats[nb - 1] - beats[nb - 2]);
      const dur = Math.max(0.2, b1 - b0);
      const e = energyAt(A, bar * 4 + 2);
      const target = (loN + (hiN - loN) * Math.pow(e, 1.25)) * dur + carry;
      const key = (s) => -(s.score + (s.level <= 1 && D.key === "easy" ? 0.12 : 0));
      cand = cand.slice().sort((x, y) => key(x) - key(y) || x.t - y.t);
      const picked = [];
      const want = rint(target);
      for (const s of cand) {
        if (picked.length >= want) break;
        if (picked.some((p) => Math.abs(s.t - p.t) < D.gap)) continue;
        if (chosen.length && Math.abs(s.t - chosen[chosen.length - 1].t) < D.gap) continue;
        picked.push(s);
      }
      carry = Math.max(-1.5, Math.min(1.5, target - picked.length));
      picked.sort((x, y) => x.t - y.t);
      while (picked.length && chosen.length && picked[0].t - chosen[chosen.length - 1].t < D.gap) picked.shift();
      chosen.push(...picked);
    }
    return chosen;
  }

  function snapEnd(t, beats) {
    const i = searchsorted(beats, t, false) - 1;
    if (i < 0 || i + 1 >= beats.length) return t;
    const P = beats[i + 1] - beats[i];
    const f = rint((t - beats[i]) / P * 2) / 2;
    return beats[i] + f * P;
  }

  function quantile(a, q) { return percentile(a, q * 100); }

  // 같은 (씨앗, 자리, 번째) 면 어느 PC·어느 엔진에서도 같은 0~1 값 (rg_chart._h01 과 같은 32비트 셈)
  function h01(seed, key, k) {
    let x = (Math.imul(seed | 0, 0x9E3779B1) + Math.imul(key | 0, 0x85EBCA77) + Math.imul(k | 0, 0xC2B2AE3D) + 0x27D4EB2F) >>> 0;
    x = (x ^ (x >>> 15)) >>> 0;
    x = Math.imul(x, 0x2C1B3C6D) >>> 0;
    x = (x ^ (x >>> 12)) >>> 0;
    x = Math.imul(x, 0x297A2D39) >>> 0;
    x = (x ^ (x >>> 15)) >>> 0;
    return x / 4294967296;
  }
  // 노트 자리 = 몇 번째 박의 어느 칸(1/48 박)인지 (rg_chart._slot_key 와 같게)
  function slotKey(s, beats) {
    const bi = s.beat >= 0 ? s.beat : searchsorted(beats, s.t, false) - 1;
    if (bi >= 0 && bi < beats.length - 1) return bi * 64 + Math.floor((s.t - beats[bi]) / (beats[bi + 1] - beats[bi]) * 48 + 0.5) + 1;
    return 1073741824 + Math.floor(s.t * 100 + 0.5);
  }
  // 노래 씨앗: 노래 내용(박 수·마디 위상)으로 → 같은 노래면 누구 PC 에서든 같은 줄 배치 (rg_chart.song_seed)
  function songSeed(A) { return (A.beats || []).length * 4 + ((A.downbeat || 0) | 0); }

  function lanesAssign(A, chosen, D, L, seed, beats) {
    const mid = (L - 1) / 2, dph = A.downbeat || 0;
    const hand = (ln) => (ln < mid - 0.01 ? 0 : ln > mid + 0.01 ? 1 : 2);
    const diffs = [];
    for (let i = 1; i < beats.length; i++) diffs.push(beats[i] - beats[i - 1]);
    const beatLen = beats.length > 1 ? median(diffs) : 0.5;
    const scores = chosen.map((s) => s.score);
    const chordThr = D.chord > 0 && scores.length > 20 ? quantile(scores, 1 - D.chord) : 9;
    const tripThr = scores.length > 20 ? quantile(scores, 0.985) : 9;
    const plan = [];
    let prevT = -1e9;
    const chordLv = D.chord_lv || 1;
    for (const s of chosen) {
      let n = 1;
      if (s.score >= chordThr && s.level <= chordLv && s.t - prevT >= D.gap * 1.5) {
        n = 2;
        if (D.chord_max >= 3 && L >= 6 && s.score >= tripThr) n = 3;
      }
      plan.push([s, n]);
      prevT = s.t;
    }
    const st = { lastLane: null, lastT: -1e9, lastPitch: null, lastCp: null };
    const laneLastT = new Array(L).fill(-1e9), busyUntil = new Array(L).fill(-1e9);
    const recent = [], notes = [];
    const r4 = (v) => Math.round(v * 1e4) / 1e4;
    const barOf = (s) => { const bi = s.beat >= 0 ? s.beat : searchsorted(beats, s.t, false) - 1; return Math.floor((bi - dph) / 2); };
    const okLanes = (cand, t) => {
      if (new Set(cand).size !== cand.length) return false;
      for (const ln of cand) if (!(ln >= 0 && ln < L) || busyUntil[ln] > t - 0.02 || t - laneLastT[ln] < D.jack) return false;
      return true;
    };
    const count = (arr, v) => { let c = 0; for (const x of arr) if (x === v) c++; return c; };
    const choose = (s, n) => {
      const t = s.t, gap = t - st.lastT, src = s.src;
      const key = slotKey(s, beats);
      const uniform = (a, b) => a + (b - a) * h01(seed, key, 0);
      const voc = (src.vocal || 0) + 0.5 * (src.vonset || 0);
      const drum = Math.max(src.kick || 0, src.snare || 0);
      let target = null;
      if (s.vp != null && voc >= 0.6 * Math.max(drum, src.other || 0, 0.01)) {
        if (st.lastPitch != null && st.lastLane != null) {
          const dp = s.vp - st.lastPitch;
          const step = Math.abs(dp) < 0.8 ? 0 : Math.abs(dp) < 4.5 ? 1 : 2;
          target = st.lastLane + (dp > 0 ? step : -step);
        }
      } else if (s.cp != null && (src.other || 0) >= 0.6 * Math.max(drum, 0.01)) {
        if (st.lastCp != null && st.lastLane != null) {
          const dp = s.cp - st.lastCp;
          const step = Math.abs(dp) < 1.5 ? 0 : Math.abs(dp) < 6 ? 1 : 2;
          target = st.lastLane + (dp > 0 ? step : -step);
        }
      } else if (drum > 0.3 && (src.kick || 0) >= (src.snare || 0)) target = uniform(0, mid - 0.5);
      else if (drum > 0.3) target = uniform(mid + 0.5, L - 1);
      if (target == null) target = uniform(0, L - 1);
      const rec = recent.slice(-12);
      const expect = rec.length / L;
      const cand = [];
      for (let ln = 0; ln < L; ln++) {
        if (busyUntil[ln] > t - 0.02) continue;
        let c = Math.abs(ln - target);
        const dt = t - laneLastT[ln];
        if (dt < D.jack) c += 8.0;
        else if (st.lastLane === ln) c += gap < 0.45 ? 1.2 : 0.4;
        if (st.lastLane != null && gap < 0.22 && hand(ln) === hand(st.lastLane) && hand(ln) !== 2) c += 1.5;
        c += 0.7 * (count(rec, ln) - expect);
        c += h01(seed, key, 1 + ln) * 0.6;
        cand.push([c, ln]);
      }
      if (!cand.length) return null;
      cand.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
      const pick = [cand[0][1]];
      if (n >= 2) {
        let others = cand.slice(1).filter(([, ln]) => hand(ln) !== hand(pick[0])).map(([, ln]) => ln);
        if (!others.length) others = cand.slice(1).map(([, ln]) => ln);
        if (others.length) pick.push(others[0]);
        if (n >= 3) { const rest = cand.slice(1).map(([, ln]) => ln).filter((ln) => !pick.includes(ln)); if (rest.length) pick.push(rest[0]); }
      }
      return pick;
    };
    const apply = (s, pick, nxtT) => {
      const t = s.t, src = s.src;
      const voc = (src.vocal || 0) + 0.5 * (src.vonset || 0);
      let end = 0;
      const holdMin = Math.max(0.32, D.hold_beats * beatLen);
      const hm = D.holds || "normal";              // 노트 다시 만들기의 긴 노트: none · few · normal · many
      if (hm === "none") { /* 긴 노트 없음 */ }
      else if (pick.length === 1 && s.vp != null && s.vdur >= holdMin && voc >= (hm === "many" ? 0.45 : 0.6)) end = t + s.vdur;
      else if (hm !== "few" && pick.length === 1 && D.key !== "easy" && s.level <= (hm === "many" ? 2 : 1)
        && nxtT - t >= (hm === "many" ? 1.5 : 2.0) * beatLen && energyAt(A, s.beat) >= (hm === "many" ? 0.35 : 0.45)) end = nxtT - 0.5 * beatLen;
      if (end) {
        if (D.key === "easy") end = Math.min(end, nxtT - 0.5 * beatLen);
        else if (D.key === "normal") end = Math.min(end, nxtT - 0.12);
        end = snapEnd(end, beats);
        if (end - t < holdMin * 0.8) end = 0;
      }
      pick.forEach((ln, k) => {
        const e = end && k === 0 ? end : 0;
        notes.push([r4(t), ln, r4(e)]);
        laneLastT[ln] = e || t;
        if (e) busyUntil[ln] = e;
        recent.push(ln);
      });
      st.lastLane = pick[0];
      st.lastT = t;
      if (s.vp != null) st.lastPitch = s.vp;
      if (s.cp != null) st.lastCp = s.cp;
    };
    const bars = new Map(), order = [];
    for (const [s, n] of plan) { const b = barOf(s); if (!bars.has(b)) { bars.set(b, []); order.push(b); } bars.get(b).push([s, n]); }
    const flatT = plan.map(([s]) => s.t);
    const memory = new Map();
    let gi = 0;
    for (const b of order) {
      const items = bars.get(b);
      const bstart = beats[Math.min(Math.max(b * 2 + dph, 0), beats.length - 1)];
      const sig = items.map(([s, n]) => rint((s.t - bstart) / beatLen * 12) + ":" + n).join(",");
      let reuse = null;
      if (items.length >= 2 && memory.has(sig)) {
        const [prev, cnt] = memory.get(sig);
        reuse = cnt % 2 === 0 ? prev : prev.map((g) => g.map((x) => L - 1 - x));
        memory.set(sig, [prev, cnt + 1]);
      }
      const assigned = [];
      items.forEach(([s, n], idx) => {
        const nxtT = gi + 1 < flatT.length ? flatT[gi + 1] : s.t + 8 * beatLen;
        gi++;
        let pick = null;
        if (reuse && idx < reuse.length && okLanes(reuse[idx], s.t)) pick = reuse[idx].slice();
        if (!pick) pick = choose(s, n);
        if (!pick || !pick.length) { assigned.push([]); return; }
        apply(s, pick, nxtT);
        assigned.push(pick);
      });
      if (!memory.has(sig) && assigned.every((a) => a.length)) memory.set(sig, [assigned, 1]);
    }
    return notes;
  }

  function fixOverlaps(notes, D) {
    notes.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const out = [], laneFree = {}, holds = [];
    for (const [t, ln, end] of notes) {
      if ((laneFree[ln] == null ? -1e9 : laneFree[ln]) > t - 0.05) continue;
      if (D.key === "easy" && holds.some(([a, b]) => a - 0.01 <= t && t <= b + 0.05)) continue;
      out.push([t, ln, end]);
      laneFree[ln] = end || t;
      if (end) holds.push([t, end]);
    }
    return out;
  }
  function levelOf(notes) {
    if (!notes.length) return 1;
    const t = notes.map((n) => n[0]);
    const span = Math.max(10, t[t.length - 1] - t[0]);
    const avg = notes.length / span;
    let peak = 0, j = 0;
    for (let i = 0; i < t.length; i++) { while (t[i] - t[j] > 4.0) j++; peak = Math.max(peak, (i - j + 1) / 4.0); }
    const holds = notes.filter((n) => n[2]).length / notes.length;
    return Math.max(1, Math.min(20, rint(0.6 + 1.1 * avg + 0.38 * peak + 1.5 * holds)));
  }
  // ───────── 노트 다시 만들기 (1.3.1): 노래마다 고른 설정 + 새 씨앗 → 다른 판 (rg_chart.py 와 같은 셈) ─────────
  const OPT_CHOICES = {
    amount: ["less", "normal", "more"],            // 노트 양
    focus: ["all", "drum", "melody"],              // 따라갈 소리: 골고루 · 드럼 · 노래(가락)
    holds: ["none", "few", "normal", "many"],      // 긴 노트
    chords: ["none", "few", "normal", "many"],     // 동시에 치기
    tempo: ["keep", "half", "double"],             // 박자 빠르기: 그대로 · 절반 · 두 배
    fx: ["none", "rush", "stop", "pulse", "mix"],  // 효과 (1.6.0): 노트가 내려오는 모습만 (판은 그대로 · game.js makeScroll 이 그림)
  };
  const OPT_DEFAULT = { amount: "normal", focus: "all", holds: "normal", chords: "normal", tempo: "keep", fx: "none" };
  const NOTE_KEYS = ["amount", "focus", "holds", "chords", "tempo"];      // 노트를 바꾸는 설정 (효과는 노트를 안 바꿈)
  const W_FOCUS = {
    drum: { kick: 1.0, snare: 1.0, hat: 0.45, bass: 0.5, other: 0.4, vocal: 0.45, vonset: 0.25, mix: 0.9 },
    melody: { kick: 0.6, snare: 0.55, hat: 0.15, bass: 0.5, other: 0.8, vocal: 1.0, vonset: 0.7, mix: 0.9 },
  };
  // 노래마다 판 설정 → 고를 수 있는 값만 남긴 것 (설정이 아니면 null). seed = 1~999999 (0 이면 노래 씨앗)
  function normOpts(o) {
    if (!o || typeof o !== "object" || Array.isArray(o)) return null;
    const out = {};
    for (const k in OPT_CHOICES) out[k] = OPT_CHOICES[k].includes(o[k]) ? o[k] : OPT_DEFAULT[k];
    const sd = o.seed;
    out.seed = Number.isInteger(sd) && sd > 0 && sd < 1000000 ? sd : 0;
    return out;
  }
  // 박자 빠르기 바꾸기: half = 박을 하나 걸러 (느리게), double = 박 사이에 박 하나 더 (빠르게). 마디 위상·박마다 세기도 같이
  function retempo(A, how) {
    const beats = (A.beats || []).slice();
    if ((how !== "half" && how !== "double") || beats.length < 4) return A;
    const A2 = Object.assign({}, A);
    const dph = (A.downbeat || 0) | 0, en = (A.energy || []).slice();
    let nb = [];
    if (how === "half") {
      const p = dph % 2;
      for (let j = p; j < beats.length; j += 2) nb.push(beats[j]);
      A2.downbeat = Math.floor((dph - p) / 2) % 4;
      A2.energy = [];
      if (en.length) for (let j = p; j < beats.length; j += 2) A2.energy.push(en[Math.min(j, en.length - 1)]);
      A2.bpm = A.bpm / 2.0;
    } else {
      for (let i = 0; i + 1 < beats.length; i++) { nb.push(beats[i]); nb.push((beats[i] + beats[i + 1]) / 2.0); }
      nb.push(beats[beats.length - 1]);
      A2.downbeat = (dph * 2) % 4;
      A2.energy = en.length ? nb.map((_, i) => en[Math.min(Math.floor(i / 2), en.length - 1)]) : [];
      A2.bpm = A.bpm * 2.0;
    }
    A2.beats = nb;
    return A2;
  }
  // 난이도 값을 '노트 다시 만들기' 설정에 맞게 바꾼 복사본
  function tune(D, o) {
    D = Object.assign({}, D);
    if (o.amount === "less") { D.nps = [D.nps[0] * 0.7, D.nps[1] * 0.7]; D.min_score = D.min_score * 1.15; }
    else if (o.amount === "more") { D.nps = [D.nps[0] * 1.35, D.nps[1] * 1.35]; D.min_score = D.min_score * 0.85; D.gap = D.gap * 0.9; }
    D.holds = o.holds;
    if (o.holds === "few") D.hold_beats = D.hold_beats * 1.6;
    else if (o.holds === "many") D.hold_beats = D.hold_beats * 0.6;
    if (o.chords === "none") D.chord = 0.0;
    else if (o.chords === "few") D.chord = D.chord * 0.5;
    else if (o.chords === "many") { D.chord = Math.min(0.3, D.chord * 2.0); D.chord_lv = 2; }
    return D;
  }

  // opts = 노래마다 '노트 다시 만들기' 설정 (normOpts). 씨앗이 있으면 그 씨앗으로 줄 배치 + 리듬도 조금씩 다르게
  function makeCharts(A, lanes = 4, seed = 7, opts = null) {
    const o = normOpts(opts);
    if (o) A = retempo(A, o.tempo);
    seed = o && o.seed ? o.seed : songSeed(A);      // 넘겨받은 씨앗은 쓰지 않음: 노래 내용으로 (같은 노래면 어디서든 같은 판)
    const { slots: s0, beats } = buildSlots(A);
    const slots = placeEvents(A, s0);
    scoreSlots(slots, o ? W_FOCUS[o.focus] : null);
    if (o && o.seed) {                               // 비슷한 세기의 칸 가운데 무엇을 고를지가 씨앗마다 조금씩 달라짐
      for (const s of slots) if (Object.keys(s.src).length) s.score += (h01(o.seed, slotKey(s, beats), 11) - 0.5) * 0.08;
    }
    const charts = {};
    for (let D of DIFFS) {
      if (o) D = tune(D, o);
      const chosen = selectSlots(A, slots, D, beats);
      let notes = lanesAssign(A, chosen, D, lanes, seed * 1000 + D.key.length * 31 + lanes, beats);
      notes = fixOverlaps(notes, D);
      charts[D.key] = { name: D.name, level: levelOf(notes), notes, count: notes.length + notes.filter((n) => n[2]).length };
    }
    const dph = A.downbeat || 0;
    const bars = [];
    for (let i = ((dph % 4) + 4) % 4; i < beats.length; i += 4) bars.push(Math.round(beats[i] * 1e4) / 1e4);
    return { version: 1, lanes, bpm: A.bpm, dur: A.dur, beats: beats.map((b) => Math.round(b * 1e4) / 1e4), bars, charts };
  }

  // ───────── 악기 나누기 (1.7.0 대결 파티·팀전): 한 악기 소리만 따라가는 판 ─────────
  // 방장이 만들어 친구에게 보냄 (노트 코드·남기기와는 상관없음 → makeCharts·GEN 은 그대로)
  // 악기를 나눈 분석(내 PC 판·정밀 분석)은 드럼·베이스·기타·보컬, 나누지 않은 분석은 베이스가 없음(낮은 소리는 드럼으로)
  const PART_SRC = { drum: ["kick", "snare", "hat"], bass: ["bass"], other: ["other"], vocal: ["vocal", "vonset"] };
  const W_PART = { kick: 1.0, snare: 0.95, hat: 0.5, bass: 1.0, other: 1.0, vocal: 1.0, vonset: 0.6 };
  function makePartCharts(A, lanes = 4, opts = null, part = "drum") {
    const keep = PART_SRC[part];
    if (!keep || !A || !(A.beats || []).length) return null;
    const o = normOpts(opts);
    if (o) A = retempo(A, o.tempo);
    const seed = (o && o.seed ? o.seed : songSeed(A)) + 7919 * (1 + Object.keys(PART_SRC).indexOf(part));
    const { slots: s0, beats } = buildSlots(A);
    const slots = [];
    for (const s of placeEvents(A, s0)) {
      const src = {};
      for (const k of keep) if (s.src[k]) src[k] = s.src[k];
      if (!Object.keys(src).length) continue;
      const ns = new Slot(s.t, s.beat, s.frac, s.level, s.free);
      ns.src = src;
      ns.tol = s.tol;
      if (part === "vocal") { ns.vp = s.vp; ns.vdur = s.vdur; }     // 노래 가락을 따라 줄·긴 노트
      if (part === "other") ns.cp = s.cp;                          // 악기 가락을 따라 줄
      slots.push(ns);
    }
    scoreSlots(slots, W_PART);
    const charts = {};
    for (let D of DIFFS) {
      if (o) D = tune(D, o);
      const chosen = selectSlots(A, slots, D, beats);
      let notes = lanesAssign(A, chosen, D, lanes, seed * 1000 + D.key.length * 31 + lanes, beats);
      notes = fixOverlaps(notes, D);
      charts[D.key] = { name: D.name, level: levelOf(notes), notes, count: notes.length + notes.filter((n) => n[2]).length };
    }
    return { part, charts };
  }

  G.DudrimEngine = { analyze, makeCharts, makePartCharts, PART_SRC, normOpts, OPT_CHOICES, OPT_DEFAULT, NOTE_KEYS, ASR, MEL_VERSION, _t: { onsets, tempoCandidates, dpBeats, buildGrid, rint, percentile, RFFT, melodyNotes } };
})(typeof self !== "undefined" ? self : window);
