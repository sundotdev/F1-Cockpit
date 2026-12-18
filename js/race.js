/* Track, steering physics, rivals and race rules. No drawing here, so it also runs in Node.
 * World is flat: x, z in metres. heading 0 points to +z. Positive curvature and steer = right. */
(function (root) {
  'use strict';
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), STEP = 4, HALF = 7, RUNOFF = 13;
  const POINTS = [[0, 0], [0, 300], [0, 570], [-50, 720], [-190, 770], [-330, 700], [-480, 690], [-610, 790], [-790, 800], [-900, 690], [-880, 540], [-760, 450], [-620, 390], [-600, 280], [-700, 190], [-860, 140], [-950, 10], [-900, -150], [-730, -220], [-560, -150], [-440, -20], [-300, -30], [-230, -170], [-240, -330], [-150, -450], [-40, -400], [0, -260]];

  class Track {
    constructor() {
      const P = POINTS, n = P.length, raw = [], cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
      for (let i = 0; i < n; i++) for (let j = 0; j < 60; j++) { const q = [-1, 0, 1, 2].map(k => P[(i + k + n) % n]); raw.push([0, 1].map(d => cr(q[0][d], q[1][d], q[2][d], q[3][d], j / 60))); }
      const acc = [0]; for (let i = 1; i <= raw.length; i++) { const a = raw[i - 1], b = raw[i % raw.length]; acc.push(acc[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
      this.len = acc[raw.length]; this.n = Math.round(this.len / STEP); this.ds = this.len / this.n;
      const N = this.n; this.x = new Float64Array(N); this.z = new Float64Array(N); this.h = new Float64Array(N);
      for (let i = 0, k = 0; i < N; i++) { const s = i * this.ds; while (acc[k + 1] < s) k++; const f = (s - acc[k]) / (acc[k + 1] - acc[k]), a = raw[k], b = raw[(k + 1) % raw.length]; this.x[i] = a[0] + (b[0] - a[0]) * f; this.z[i] = a[1] + (b[1] - a[1]) * f; }
      for (let i = 0; i < N; i++) { const a = this.w(i - 1), b = this.w(i + 1); this.h[i] = Math.atan2(this.x[b] - this.x[a], this.z[b] - this.z[a]); }
      this.k = this.curve(this.x, this.z);
      // racing line: pull each point towards the straight line between its neighbours, inside the track
      const o = new Float64Array(N), lim = HALF - 1.9;
      for (const gap of [24, 12, 6, 3]) for (let it = 0; it < 160; it++) for (let i = 0; i < N; i++) {
        const a = this.w(i - gap), b = this.w(i + gap), A = this.at(a, o[a]), B = this.at(b, o[b]);
        const want = ((A.x + B.x) / 2 - this.x[i]) * -Math.cos(this.h[i]) + ((A.z + B.z) / 2 - this.z[i]) * Math.sin(this.h[i]);
        o[i] += (clamp(want, -lim, lim) - o[i]) * 0.5;
      }
      this.line = o; this.lx = new Float64Array(N); this.lz = new Float64Array(N);
      for (let i = 0; i < N; i++) { const p = this.at(i, o[i]); this.lx[i] = p.x; this.lz[i] = p.z; }
      const lk = this.curve(this.lx, this.lz), v = new Float64Array(N);
      for (let i = 0; i < N; i++) { const k = Math.abs(lk[i]); v[i] = Math.min(98, k > 0.0075 ? Math.sqrt(15.2 / (k - 0.0068)) : 98, Math.sqrt(40 / Math.max(k, 1e-5))); }
      for (let p = 0; p < 2; p++) for (let i = N - 1; i >= 0; i--) { const q = v[this.w(i + 1)]; v[i] = Math.min(v[i], Math.sqrt(q * q + 2 * (15 + 0.0034 * q * q) * 0.82 * this.ds)); }
      this.v = v; this.lk = lk;
    }
    w(i) { return ((i % this.n) + this.n) % this.n; }
    at(i, off) { i = this.w(i); return { x: this.x[i] - Math.cos(this.h[i]) * off, z: this.z[i] + Math.sin(this.h[i]) * off, h: this.h[i] }; }
    // smooth position from distance and sideways offset
    pos(s, off) { const f = s / this.ds, i = Math.floor(f), t = f - i, a = this.at(i, off), b = this.at(i + 1, off); let d = b.h - a.h; d = Math.atan2(Math.sin(d), Math.cos(d)); return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, h: a.h + d * t }; }
    val(arr, s) { const f = s / this.ds, i = Math.floor(f), t = f - i; return arr[this.w(i)] * (1 - t) + arr[this.w(i + 1)] * t; }
    curve(x, z) { const N = this.n, k = new Float64Array(N), g = 3; for (let i = 0; i < N; i++) { const a = this.w(i - g), b = this.w(i + g), h1 = Math.atan2(x[i] - x[a], z[i] - z[a]), h2 = Math.atan2(x[b] - x[i], z[b] - z[i]); k[i] = -Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1)) / (Math.hypot(x[b] - x[a], z[b] - z[a]) / 2); } return k; }
    locate(x, z, hint) {
      let best = -1, bd = 1e12; const scan = hint === undefined ? this.n : 12;
      for (let j = hint === undefined ? 0 : -scan; j < scan; j++) { const i = this.w((hint || 0) + j), d = (x - this.x[i]) ** 2 + (z - this.z[i]) ** 2; if (d < bd) { bd = d; best = i; } }
      const h = this.h[best], dx = x - this.x[best], dz = z - this.z[best], al = dx * Math.sin(h) + dz * Math.cos(h);
      return { i: best, s: best * this.ds + al, lat: -dx * Math.cos(h) + dz * Math.sin(h) };
    }
  }

  const LEVELS = {
    easy: { name: 'มือใหม่', hint: 'ช่วยเลี้ยวและช่วยเบรก แค่คุมคันเร่งก็ขับได้', steer: 0.85, brake: true, line: true, ai: 0.86 },
    mid: { name: 'ปกติ', hint: 'ช่วยเลี้ยวเล็กน้อย ต้องเบรกเองตามเส้นสีแดง', steer: 0.45, brake: false, line: true, ai: 0.93 },
    pro: { name: 'โปร', hint: 'ไม่มีตัวช่วยและไม่มีเส้นนำทาง', steer: 0, brake: false, line: false, ai: 1.0 }
  };
  const NAMES = ['KAI', 'MIRA', 'JUNO', 'OTTO', 'LEO', 'NOVA', 'REX'];

  class Race {
    constructor(track, car, hooks) { this.t = track; this.car = car; this.hooks = hooks || {}; this.level = 'easy'; this.mode = 'race'; this.laps = 3; this.rivals = []; this.state = 'menu'; this.grid(); }
    grid() {
      const T = this.t, n = this.mode === 'race' ? 7 : 0, start = -(12 + n * 9);
      this.rivals = NAMES.slice(0, n).map((name, i) => ({ name, id: i, prog: -(12 + i * 9), off: i % 2 ? 3 : -3, v: 0, pace: 1 + (3 - i) * 0.012, bias: 0, done: 0 }));
      const p = T.pos(start, n % 2 ? 3 : -3); Object.assign(this, { x: p.x, z: p.z, h: p.h, prog: start, steer: 0, yaw: 0, lat: 3, idx: T.w(Math.round(start / T.ds)), surf: 1, off: false, kerb: false, hit: 0, lights: 0, clock: 0, auto: false, finish: null, wrong: false });
      const c = this.car; c.v = 0; c.gear = 0; c.dist = start; c.lapT = 0; c.lapOn = false; c.trace = []; c.delta = null; c.soc = 0.9; c.drs = false; c.lapLen = T.len;
    }
    start() { this.grid(); this.state = 'lights'; this.clock = 0; this.hold = 5.6 + Math.random() * 1.6; }
    respawn() { const p = this.t.pos(this.prog, 0); this.x = p.x; this.z = p.z; this.h = p.h; this.car.v = Math.min(this.car.v, 12); this.steer = 0; }
    get lap() { return Math.max(1, Math.min(this.laps, Math.floor(this.prog / this.t.len) + 1)); }
    get place() { return 1 + this.rivals.filter(r => (r.done && (!this.finish || r.done < this.finish)) || (!r.done && r.prog > this.prog)).length; }

    // Curvature that steers towards the racing line ahead.
    pursue() {
      const L = 9 + this.car.v * 0.34, s = this.prog + L; let off = this.t.val(this.t.line, s), near = 1e9;
      for (const r of this.rivals) { const d = r.prog - this.prog; if (d > -4 && d < 10 + this.car.v * 0.5 && d < near && Math.abs(r.off - this.lat) < 2.9) { near = d; off = clamp(r.off + (r.off > 0 ? -3.5 : 3.5), -5.6, 5.6); } }
      const p = this.t.pos(s, off), dx = p.x - this.x, dz = p.z - this.z;
      const al = Math.atan2(dx, dz) - this.h; return -2 * Math.sin(al) / Math.hypot(dx, dz);
    }
    assist(inp) {                                                              // returns pedals after help
      const lv = LEVELS[this.level], v = this.car.v, full = this.auto; let { thr, brk } = inp;
      if (this.state === 'lights') return { thr, brk: 0, launch: false };
      if (full) thr = 1;
      if (full || lv.brake) { const lim = this.t.val(this.t.v, this.prog + v * 0.16) * (full ? 0.97 : 0.95); if (v > lim) { thr = 0; brk = Math.max(brk, clamp((v - lim) * 0.22, 0.1, 1)); } else if (v > lim - 2) thr *= 0.6; }
      return { thr, brk, launch: true, surf: this.surf, drag: this.off ? 1500 + 70 * v : 0 };
    }
    step(dt, wish) {
      const T = this.t, c = this.car, v = c.v; this.clock += dt; this.hit = Math.max(0, this.hit - dt * 3);
      if (this.state === 'lights') {
        const n = clamp(Math.floor(this.clock - 0.6), 0, 5); if (n !== this.lights) { this.lights = n; if (this.hooks.light) this.hooks.light(n); }
        if (this.clock > this.hold) { this.state = 'run'; this.clock = 0; this.lights = 0; c.gear = 1; c.lastShift = 0; c.lapOn = true; c.lapT = 0; if (this.hooks.go) this.hooks.go(); }
        this.steer += (wish - this.steer) * Math.min(1, dt * 9); return;
      }
      if (this.state !== 'run' && this.state !== 'done') return;

      // steering: full lock always asks for a little more than the tyres can give at this speed
      const lv = LEVELS[this.level], help = this.auto ? 1 : lv.steer; this.steer += (wish - this.steer) * Math.min(1, dt * 9);
      const grip = Math.min(46, 16.5 + 0.0078 * v * v) * this.surf * (1 - 0.28 * c.brk * c.brk), kMax = Math.min(0.11, grip / Math.max(9, v * v));
      let k = this.steer * kMax * 1.12 * (this.auto ? 0 : 1 - help * 0.35); if (help) k += clamp(this.pursue(), -kMax, kMax) * help;
      const over = Math.max(0, Math.abs(k) / kMax - 1); k = clamp(k, -kMax * 1.02, kMax * 1.02);
      if (v > 8) { c.slip = Math.max(c.slip, clamp(over * 5, 0, 0.8)); c.v = Math.max(0, c.v - over * 22 * dt); }
      this.yaw += (k * v - this.yaw) * Math.min(1, dt * 14); this.wheel = clamp(k / 0.02, -1, 1) * 0.5 + this.steer * 0.5; this.latG = this.yaw * v / 9.81;
      this.h -= this.yaw * dt; this.x += Math.sin(this.h) * v * dt; this.z += Math.cos(this.h) * v * dt;

      const q = T.locate(this.x, this.z, this.idx); let dsp = q.s - ((this.prog % T.len) + T.len) % T.len; if (dsp > T.len / 2) dsp -= T.len; if (dsp < -T.len / 2) dsp += T.len;
      this.idx = q.i; this.lat = q.lat; this.prog += dsp; if (this.state === 'run') c.lapStep(dt, dsp);
      const out = Math.abs(q.lat), rel = Math.atan2(Math.sin(this.h - T.h[q.i]), Math.cos(this.h - T.h[q.i])); this.wrong = Math.abs(rel) > 2 && v > 3;
      this.kerb = out > HALF - 0.9 && out < HALF + 1.3 && Math.abs(T.k[q.i]) > 0.004; this.off = out > HALF + 1.2; this.surf = this.off ? 0.5 : 1;
      const wall = HALF + RUNOFF - 1.1;
      if (out > wall) {
        const sg = Math.sign(q.lat), p = T.at(q.i, sg * wall), al = q.s - q.i * T.ds; this.x = p.x + Math.sin(p.h) * al; this.z = p.z + Math.cos(p.h) * al;
        const into = v * Math.max(0, -Math.sin(rel) * sg); if (into > 0.5) { if (into > 3) this.bang(into / 18); if (Math.abs(rel) < 1.6) this.h = T.h[q.i] + sg * 0.03; c.v *= clamp(1 - into * 0.022, 0.35, 1); this.yaw = 0; } }      this.drive(dt);
      if (this.state === 'run' && this.mode === 'race' && this.prog >= this.laps * T.len) { this.finish = this.clock; this.place0 = this.place; this.rivals.forEach(r => { r.gap = r.done ? r.done - this.finish : (this.prog - r.prog) / 66; }); this.state = 'done'; this.auto = true; c.lapOn = false; if (this.hooks.finish) this.hooks.finish(this.place0); }
    }
    bang(f) { f = clamp(f, 0.15, 1); if (this.clock - (this.lastHit || -9) > 0.35 || this.clock < (this.lastHit || 0)) { this.lastHit = this.clock; if (this.hooks.hit) this.hooks.hit(f); this.hit = Math.max(this.hit, f); } }

    drive(dt) {
      const T = this.t, me = { prog: this.prog, off: this.lat, v: this.car.v, me: true }, all = this.rivals.concat(me), pace = LEVELS[this.level].ai;
      for (const r of this.rivals) {
        let lim = T.val(T.v, r.prog + r.v * 0.12) * pace * r.pace; const line = T.val(T.line, r.prog + 8); let want = line + r.bias;
        // race position keeps the field together a little
        const gap = this.prog - r.prog; if (this.state === 'run') lim *= 1 + clamp(gap / 1600, -0.07, 0.06);
        let blocked = false;
        for (const o of all) { if (o === r) continue; const d = o.prog - r.prog; if (d > 0 && d < 7 + r.v * 0.35 && Math.abs(o.off - r.off) < 2.5) { blocked = true; if (d < 6.5 + Math.max(0, r.v - o.v) * 0.7) lim = Math.min(lim, o.v * 0.97); r.side = r.side || (o.off > 0 ? -1 : 1); want = clamp(o.off + r.side * 3.6, -5.2, 5.2); } }
        if (!blocked) r.side = 0;
        if (this.clock < 3.5) want = r.off;
        const a = r.v < lim ? Math.min(12.2, 690 / Math.max(8, r.v)) - 0.00108 * r.v * r.v : -Math.min(38, (r.v - lim) * 8 + 4);
        r.v = Math.max(0, r.v + a * dt); r.prog += r.v * dt; const mv = clamp(want - r.off, -1, 1) * Math.min(4.5, r.v * 0.1) * dt; r.off = clamp(r.off + mv, -HALF + 1.1, HALF - 1.1); r.slide = mv / dt; r.brk = a < -6;
        if (!r.done && r.prog >= this.laps * T.len) r.done = this.clock;
        const d = r.prog - this.prog, l = r.off - this.lat;                    // contact with the player
        if (Math.abs(d) < 5 && Math.abs(l) < 1.95) {
          const c = this.car, side = Math.abs(d) < 3.6 || Math.abs(l) > 1.5;
          if (side) { const push = (1.95 - Math.abs(l)) * (l > 0 ? -1 : 1) * 0.5; this.x -= Math.cos(this.h) * push; this.z += Math.sin(this.h) * push; r.off = clamp(r.off - push, -HALF - 1, HALF + 1); this.bang(0.2); }
          else if (d > 0 && c.v > r.v) { this.bang((c.v - r.v) / 14); const m = r.v; r.v = Math.max(r.v, c.v * 0.97); c.v = m * 0.94; }
          else if (d < 0 && r.v > c.v) { this.bang((r.v - c.v) / 20); r.v = c.v * 0.9; }
        }
      }
    }
  }
  const api = { Track, Race, LEVELS, HALF, RUNOFF };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RaceCore = api;
})(typeof self !== 'undefined' ? self : this);
