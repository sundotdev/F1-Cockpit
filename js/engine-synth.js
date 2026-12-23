/* Engine sound synthesis (pure maths, no Web Audio).
 * Renders seamless loops of an engine at a fixed rpm: every cylinder firing is an
 * exhaust pulse, the pulses run through a resonating pipe, then saturate.
 * engine-audio.js crossfades between these loops, as racing games do. */
(function (root) {
  'use strict';

  // fire: crank angle (0..720) of each cylinder firing. bank: which exhaust it feeds.
  const ENGINES = {
    v6: {
      name: 'V6 Turbo Hybrid', short: 'V6', idle: 4200, max: 12800, scale: 14, gears: 8, turbo: true, ers: true,
      // 90 degree V6 with three crank pins fires unevenly (90/150), which gives its gruff growl
      fire: [0, 90, 240, 330, 480, 570], bank: [0, 1, 0, 1, 0, 1],
      pipe: [0.00205, 0.00223], collector: 0.0047, reflect: 0.58, damp: 0.34, rise: 0.00012, tail: 0.00062, thump: 0.50,
      noise: 0.46, drive: 3.2, lowpass: 7600, body: [[250, 0.9, 9], [820, 1.0, 5], [2300, 1.2, 4]]
    },
    v8: {
      name: 'V8 2.4 ลิตร', short: 'V8', idle: 5000, max: 18000, scale: 20, gears: 7, turbo: false, ers: true,
      fire: [0, 90, 180, 270, 360, 450, 540, 630], bank: [0, 1, 1, 0, 1, 0, 0, 1],
      pipe: [0.00118, 0.00127], collector: 0.0031, reflect: 0.60, damp: 0.25, rise: 0.00008, tail: 0.00036, thump: 0.40,
      noise: 0.36, drive: 3.4, lowpass: 9500, body: [[620, 1.2, 4], [1900, 1.2, 5], [4200, 1.4, 4]]
    },
    v10: {
      name: 'V10 3.0 ลิตร', short: 'V10', idle: 5000, max: 19000, scale: 20, gears: 7, turbo: false, ers: false,
      fire: [0, 72, 144, 216, 288, 360, 432, 504, 576, 648], bank: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1],
      pipe: [0.00085, 0.00091], collector: 0.0024, reflect: 0.62, damp: 0.16, rise: 0.00005, tail: 0.00021, thump: 0.35,
      noise: 0.36, drive: 3.4, lowpass: 11500, body: [[780, 1.2, 4], [2300, 1.1, 6], [5200, 1.5, 4]]
    }
  };

  function rng(seed) {
    return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  // Runs a filter over the loop twice and keeps the second pass, so the ends join up.
  function biquadLoop(x, c) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0; const n = x.length, y = new Float32Array(n);
    for (let p = 0; p < 2; p++) for (let i = 0; i < n; i++) {
      const v = c[0] * x[i] + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
    }
    return y;
  }
  function coef(type, f, q, gain, sr) {
    const w = 2 * Math.PI * Math.min(f, sr * 0.45) / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q), A = Math.pow(10, gain / 40);
    let b0, b1, b2, a0, a1 = -2 * cs, a2;
    if (type === 'lp') { b1 = 1 - cs; b0 = b2 = b1 / 2; a0 = 1 + al; a2 = 1 - al; }
    else if (type === 'hp') { b1 = -(1 + cs); b0 = b2 = -b1 / 2; a0 = 1 + al; a2 = 1 - al; }
    else { b0 = 1 + al * A; b1 = a1; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; }
    return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  }

  function renderLoop(e, rpm, onLoad, sr, seconds) {
    const cycles = Math.max(8, Math.round((seconds || 1.1) * rpm / 120));
    const n = Math.round(cycles * sr * 120 / rpm), cyc = n / cycles;
    const rand = rng(Math.round(rpm) * 2 + (onLoad ? 1 : 0)), cylRand = rng(77);
    const trim = e.fire.map(() => 1 + (cylRand() - 0.5) * 0.34);       // no two cylinders are identical
    const wander = e.fire.map(() => [1 + Math.floor(cylRand() * 3), cylRand() * 6.283]);   // each cylinder burns richer and leaner over the loop
    const banks = [new Float32Array(n), new Float32Array(n)];
    const rise = e.rise * sr * (onLoad ? 1 : 1.5), tail = e.tail * sr, slow = tail * 2.6, len = Math.ceil(slow * 8);
    for (let c = 0; c < cycles; c++) for (let k = 0; k < e.fire.length; k++) {
      const spread = onLoad ? 0.10 : 0.62;                               // combustion gets ragged off throttle
      const amp = trim[k] * (1 + 0.09 * Math.sin(6.283185307 * wander[k][0] * c / cycles + wander[k][1])) * (1 + (rand() - 0.5) * 2 * spread) * (!onLoad && rand() < 0.12 ? 0.15 : 1);
      const t0 = (c + e.fire[k] / 720) * cyc + (rand() - 0.5) * cyc * (onLoad ? 0.0022 : 0.007);
      const buf = banks[e.bank[k]], start = Math.ceil(t0);
      for (let i = 0; i < len; i++) {
        const t = start + i - t0, a = t / rise, b = t / tail, d = t / slow;
        buf[((start + i) % n + n) % n] += amp * (a * Math.exp(1 - a) - 0.42 * b * Math.exp(1 - b) + e.thump * d * Math.exp(1 - d));   // crack of the valve opening, suction, then the gas behind it
      }
    }
    let mix = new Float32Array(n);
    for (let b = 0; b < 2; b++) {                                       // exhaust pipe: inverted, damped reflection
      const x = banks[b], d = e.pipe[b] * sr, di = Math.floor(d), fr = d - di;
      const line = new Float32Array(di + 2); let w = 0, lp = 0, env = 0;
      for (let p = 0; p < 2; p++) for (let i = 0; i < n; i++) {
        const L = line.length, r0 = line[(w - di + L) % L], r1 = line[(w - di - 1 + L) % L];
        lp += (1 - e.damp) * ((r0 + (r1 - r0) * fr) - lp);
        const y = x[i] - e.reflect * lp;
        line[w] = y; w = (w + 1) % L;
        env += 0.05 * (Math.abs(x[i]) - env);
        if (p) mix[i] += y + (rand() * 2 - 1) * env * e.noise * (onLoad ? 1 : 1.5);   // gas turbulence rides the pulses
      }
    }
    const dc = Math.round(e.collector * sr), tailpipe = new Float32Array(n);                // both banks meet in one longer tailpipe
    for (let p = 0; p < 2; p++) for (let i = 0; i < n; i++) tailpipe[i] = mix[i] - 0.34 * tailpipe[(i - dc + n) % n];
    mix = tailpipe;
    mix = biquadLoop(mix, coef('hp', 55, 0.7, 0, sr));
    for (const [f, q, g] of e.body) mix = biquadLoop(mix, coef('pk', f, q, onLoad ? g : g * 0.4, sr));
    let rms = 0; for (let i = 0; i < n; i++) rms += mix[i] * mix[i]; rms = Math.sqrt(rms / n) || 1;
    const drive = (onLoad ? e.drive : e.drive * 0.55) * 0.55 / rms;
    for (let i = 0; i < n; i++) mix[i] = Math.tanh(mix[i] * drive + 0.18);             // slight asymmetry = even harmonics
    mix = biquadLoop(mix, coef('lp', onLoad ? e.lowpass : e.lowpass * 0.42, 0.7, 0, sr));
    mix = biquadLoop(mix, coef('hp', 45, 0.7, 0, sr));
    rms = 0; for (let i = 0; i < n; i++) rms += mix[i] * mix[i]; rms = Math.sqrt(rms / n) || 1;
    const g = (onLoad ? 0.22 : 0.13) / rms;
    for (let i = 0; i < n; i++) mix[i] *= g;
    mix.rpm = cycles * 120 * sr / n;                                    // exact, so loops never drift out of phase with each other
    return mix;
  }

  // One unburnt-fuel bang in the exhaust.
  function renderPop(seed, sr, size) {
    const r = rng(seed), n = Math.round(sr * (0.10 + size * 0.10)), x = new Float32Array(n); let lp = 0;
    const f = 130 + r() * 90, k = 0.25 + r() * 0.3;
    for (let i = 0; i < n; i++) {
      const t = i / sr; lp += k * ((r() * 2 - 1) - lp);
      x[i] = Math.tanh(3 * (lp * Math.exp(-t * (48 - size * 18)) + 0.7 * Math.sin(2 * Math.PI * f * t * Math.exp(-t * 9)) * Math.exp(-t * 34))) * Math.min(1, i / 12) * Math.min(1, (n - i) / 400);
    }
    return x;
  }

  function renderImpulse(sr, seconds, seed) {
    const r = rng(seed), n = Math.round(sr * seconds), x = new Float32Array(n); let lp = 0;
    for (let i = 0; i < n; i++) { const t = i / n, k = 0.75 - 0.6 * t; lp += k * ((r() * 2 - 1) - lp); x[i] = lp * Math.pow(1 - t, 3) * Math.exp(-4 * t) * 0.6; }
    for (let k = 0; k < 7; k++) x[Math.floor(sr * (0.008 + r() * 0.075))] += (r() > 0.5 ? 1 : -1) * 0.65 / (1 + k * 0.5);  // pit wall and barriers
    return x;
  }

  function anchors(e) {
    const lo = e.idle * 0.85, hi = e.max * 1.0, n = Math.ceil(Math.log(hi / lo) / Math.log(1.19));
    return Array.from({ length: n + 1 }, (_, i) => lo * Math.pow(hi / lo, i / n));
  }

  const api = { ENGINES, renderLoop, renderPop, renderImpulse, anchors };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EngineSynth = api;
})(typeof self !== 'undefined' ? self : this);
