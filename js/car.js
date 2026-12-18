/* Car model: engine, clutch, gearbox, drag, brakes, battery, tyres and lap timing. */
(function () {
  'use strict';
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const TOPS = { 8: [98, 134, 168, 203, 240, 277, 314, 356], 7: [112, 150, 190, 230, 270, 310, 352] };
  const LAP = 5000;
  // Made-up circuit for the demo driver: [distance of corner (m), minimum speed (km/h), length (m)]
  const CORNERS = [[620, 92, 60], [860, 150, 70], [1480, 215, 90], [1980, 78, 50], [2280, 170, 80], [2950, 245, 110], [3380, 110, 60], [3560, 124, 50], [4480, 84, 50], [4660, 130, 60]];

  class Car {
    constructor(spec, hooks) { this.lapLen = LAP; this.ext = false; this.hooks = hooks || {}; this.auto = true; this.best = null; this.last = null; this.setEngine(spec); }
    setEngine(spec) { this.spec = spec; this.tops = TOPS[spec.gears]; this.reset(); }
    reset() {
      Object.assign(this, { rpm: 0, v: 0, gear: 0, on: false, startT: 0, thr: 0, brk: 0, load: 0, spool: 0, cutT: 0, lastShift: 9, soc: 0.82, boost: false, drs: false,
        dist: 0, lapT: 0, lapOn: false, delta: null, g: 0, overrunT: 0, harvest: 0, slip: 0, limT: 0, tyres: [82, 82, 80, 80], trace: [], bestTrace: this.bestTrace || null });
    }
    start() { if (!this.on && !this.startT) { this.startT = 0.001; this.gear = 0; } }
    stop() { this.on = false; this.startT = 0; this.gear = 0; this.boost = false; }
    wheelRpm(g) { return this.v * 3.6 / this.tops[g - 1] * this.spec.max; }

    shift(d) {
      if (!this.on) return false;
      const n = this.gear + d; if (n < 0 || n > this.spec.gears || this.lastShift < 0.07) return false;
      if (d < 0 && n > 0 && this.wheelRpm(n) > this.spec.max * 1.01) { if (this.hooks.refuse) this.hooks.refuse(); return false; }  // would over-rev
      const was = this.gear; this.gear = n; this.lastShift = 0;
      if (d > 0 && was > 0) this.cutT = 0.045;
      if (was > 0 && n > 0 && this.hooks.shift) this.hooks.shift(d > 0);
      return true;
    }
    neutral() { this.gear = 0; }

    step(dt, inp) {
      const e = this.spec; this.lastShift += dt; this.cutT = Math.max(0, this.cutT - dt);
      this.thr += (inp.thr - this.thr) * Math.min(1, dt * 28); this.brk += (inp.brk - this.brk) * Math.min(1, dt * 28);
      if (this.startT) {                                                       // external starter spins the crank, then it fires
        this.startT += dt; this.rpm = Math.min(2600, this.rpm + 3200 * dt);
        if (this.startT > 1.0) { this.startT = 0; this.on = true; this.rpm = 2600; this.flare = 0.35; if (this.hooks.fire) this.hooks.fire(); }
      }
      this.flare = Math.max(0, (this.flare || 0) - dt);
      let want = this.on ? Math.max(this.thr, this.flare > 0 ? 0.5 : 0) : 0;
      this.limT = Math.max(0, this.limT - dt);
      if (this.on && this.rpm >= e.max * 0.995 && this.limT <= 0) this.limT = 0.055;  // limiter: short ignition cuts
      const cut = this.cutT > 0 || this.limT > 0.025; this.cut = cut;

      const g = this.gear, kmh = this.v * 3.6; let drive = 0, slip = 0;
      if (g === 0 || !this.on) {
        if (this.on) {
          const x = this.rpm / e.max, torque = (cut ? 0 : want) * (0.75 + 0.6 * x), fric = 0.10 + 0.50 * x;
          this.rpm += (torque * 2.5 - fric * (1 - want * 0.8) * 1.75) * e.max * dt;
          if (want < 0.05 && this.rpm < e.idle * 1.15) this.rpm += (e.idle * (1 + 0.012 * Math.sin(performance.now() / 70)) - this.rpm) * Math.min(1, dt * 40);
          this.rpm = clamp(this.rpm, e.idle * 0.9, e.max * 1.002);
        } else if (!this.startT) this.rpm = Math.max(0, this.rpm - (this.rpm * 2.2 + 900) * dt);
      } else {
        const wr = this.wheelRpm(g), bite = e.idle + want * (e.max * 0.78 - e.idle);
        const target = g === 1 && wr < bite ? bite : Math.max(wr, e.idle);
        this.rpm += (Math.min(target, e.max * 1.004) - this.rpm) * Math.min(1, dt * (g === 1 && wr < bite ? 9 : 45));
        const x = this.rpm / e.max, curve = 0.62 + 0.38 * Math.sin(Math.min(1, x) * Math.PI * 0.56);
        const ers = this.boost && this.soc > 0.005 && want > 0.4 ? 120e3 : 0;
        const power = (cut ? 0 : want) * 620e3 * curve + ers, grip = 800 * (12.5 + 0.0042 * this.v * this.v) * (inp.surf || 1);
        drive = wr > e.max ? 0 : Math.min(power / Math.max(7, this.v), grip * 1.02); slip = this.v < 32 && want > 0.6 ? clamp(want * (1 - this.v / 32), 0, 1) * 0.7 : 0;
        drive -= (1 - want) * 1500 * x * Math.min(1, this.v / 8);
      }
      const drag = (this.drs ? 0.70 : 0.86) * (inp.tow || 1) * this.v * this.v + (this.v > 0.3 ? 130 + (inp.drag || 0) : 0);
      const brake = this.brk * 800 * (17 + 0.0040 * this.v * this.v) * (inp.surf || 1);
      const a = (drive - drag - (this.v > 0.05 ? brake : 0)) / 800;
      this.v = Math.max(0, this.v + a * dt); this.g += ((this.v > 0.1 || a > 0 ? a / 9.81 : 0) - this.g) * Math.min(1, dt * 10);
      if (this.brk > 0.92 && this.v > 4 && this.v < 45) slip = Math.max(slip, (this.brk - 0.92) * 9);
      this.slip += (slip - this.slip) * Math.min(1, dt * 40);

      if (this.auto && this.on && g > 0 && this.lastShift > 0.13) {
        const x = this.rpm / e.max, up = 0.70 + 0.265 * Math.pow(this.thr, 1.5);
        if (x > up && g < e.gears && this.brk < 0.1 && (g > 1 || kmh > 45)) this.shift(1);
        else if (g > 1 && this.lastShift > 0.16) { const after = this.wheelRpm(g - 1) / e.max; if (after < (this.brk > 0.1 ? 0.93 : 0.55 + 0.28 * this.thr)) this.shift(-1); }
      }
      if (this.auto && this.on && g === 0 && inp.launch) { this.gear = 1; this.lastShift = 0; }

      const lt = this.on ? (cut ? 0.15 : want) : 0; this.load += (lt - this.load) * Math.min(1, dt * 40);
      const st = this.on ? clamp(0.18 + 0.82 * this.load * clamp(this.rpm / e.max * 1.15, 0, 1) + 0.25 * (this.rpm / e.max - 0.3) * (1 - this.load), 0, 1) : 0;
      this.spool += (st - this.spool) * Math.min(1, dt * (st > this.spool ? 4.5 : 2.2));
      if (this.load > 0.5 && this.rpm > e.max * 0.6) this.overrunT = 1; else if (this.load < 0.12) this.overrunT = Math.max(0, this.overrunT - dt * 0.8);
      this.overrun = this.load < 0.12 && this.rpm > e.max * 0.42 ? this.overrunT : 0;
      this.harvest = this.v > 8 && this.on ? clamp(this.brk * 1.1 + (this.thr < 0.05 ? 0.25 : 0), 0, 1) : 0;
      if (e.ers) { if (this.boost && want > 0.4 && g) this.soc -= dt * 0.055; this.soc = clamp(this.soc + dt * 0.075 * this.harvest, 0, 1); if (this.soc <= 0.005) this.boost = false; }
      if (this.brk > 0.06 || kmh < 60) this.drs = false;
      const heat = [this.brk * 60, this.brk * 60, this.slip * 70 + this.brk * 30, this.slip * 70 + this.brk * 30];
      this.tyres = this.tyres.map((t, i) => t + ((78 + kmh * 0.075 + heat[i] + (i % 2 ? 2 : 0)) - t) * dt * 0.22);

      if (!this.ext) {                                                         // on the track screen the game measures distance instead
        if (!this.lapOn && this.v > 1 && g) { this.lapOn = true; this.lapT = 0; this.dist = 0; this.trace = []; }
        this.lapStep(dt, this.v * dt);
      }
    }

    lapStep(dt, ds) {
      if (!this.lapOn) return;
      this.lapT += dt; this.dist += ds;
      const k = Math.floor(this.dist / 50);
      if (k >= 0 && this.trace[k] === undefined) { for (let j = this.trace.length; j <= k; j++) this.trace[j] = this.lapT; if (this.bestTrace && this.bestTrace[k] !== undefined) this.delta = this.lapT - this.bestTrace[k]; }
      if (this.dist >= this.lapLen) {
        this.last = this.lapT; if (!this.best || this.lapT < this.best) { this.best = this.lapT; this.bestTrace = this.trace; }
        this.dist -= this.lapLen; this.lapT = 0; this.trace = []; if (this.hooks.lap) this.hooks.lap(this.last);
      }
    }

    // Demo driver: full throttle until it is time to brake for the next corner.
    driver() {
      const v = this.v; let thr = 1, brk = 0, straight = true;
      for (const lap of [0, LAP]) for (const [d, k, len] of CORNERS) {
        const gap = d + lap - this.dist, vc = k / 3.6; if (gap < -len || gap > 420) continue;
        if (gap > 0) { const need = (v * v - vc * vc) / (2 * Math.max(1, gap)), can = 15 + 0.0040 * v * v * 0.8; if (need > can * 0.82) { brk = Math.max(brk, clamp(need / (can * 1.1), 0.3, 1)); thr = 0; } if (gap < 260) straight = false; }
        else { straight = false; thr = Math.min(thr, v > vc + 1 ? 0.1 : clamp(0.35 + (vc - v) * 0.2, 0.2, 0.7)); }
      }
      if (straight && thr === 1 && v > 55) { this.drs = true; this.boost = this.spec.ers && this.soc > 0.35; } else this.boost = false;
      return { thr, brk, launch: true };
    }
  }
  Car.LAP = LAP; window.Car = Car;
})();
