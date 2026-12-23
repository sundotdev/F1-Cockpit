/* Web Audio graph: engine loops + turbo, hybrid motor, gearbox whine, wind, exhaust bangs, reverb. */
(function () {
  'use strict';
  const S = window.EngineSynth;

  const VIEWS = {
    cockpit:   { name: 'ในค็อกพิต', engine: 0.95, lp: 7500,  hp: 70,  wet: 0.07, wind: 1.0, whine: 1.0 },
    onboard:   { name: 'กล้องบนรถ', engine: 1.0,  lp: 13000, hp: 110, wet: 0.16, wind: 0.7, whine: 0.7 },
    trackside: { name: 'ข้างสนาม',  engine: 1.0,  lp: 18000, hp: 95,  wet: 0.55, wind: 0.1, whine: 0.25 }
  };

  class EngineAudio {
    constructor() {
      this.ctx = null; this.sets = {}; this.layers = []; this.view = 'onboard'; this.muted = false;
      this.mix = { master: 0.8, engine: 1, turbo: 0.7, gear: 0.6, wind: 0.6, pops: 0.8 };
      this.pops = []; this.nextPop = 0; this.blipT = 0; this.wob = 0;
    }
    get state() { return this.ctx ? this.ctx.state : 'off'; }

    // Must be called from a tap, click or key press: browsers block sound before that.
    async unlock() {
      if (!this.ctx) this.build();
      if (this.ctx.state !== 'running') { try { await this.ctx.resume(); } catch (e) { /* tried again on the next tap */ } }
      return this.ctx.state === 'running';
    }

    build() {
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* not supported */ }
      const AC = window.AudioContext || window.webkitAudioContext;
      const c = this.ctx = new AC({ latencyHint: 'interactive' }), gain = v => { const g = c.createGain(); g.gain.value = v; return g; };
      const filt = (type, f, q) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q || 0.7; return b; };
      const buf = data => { const b = c.createBuffer(1, data.length, c.sampleRate); b.getChannelData(0).set(data); return b; };
      this.buf = buf; this.gain = gain;

      // master: limiter -> volume -> analyser -> speakers
      this.limiter = c.createDynamicsCompressor();
      Object.entries({ threshold: -9, knee: 6, ratio: 14, attack: 0.002, release: 0.09 }).forEach(([k, v]) => { this.limiter[k].value = v; });
      this.master = gain(this.muted ? 0 : this.mix.master); this.analyser = c.createAnalyser(); this.analyser.fftSize = 2048; this.analyser.smoothingTimeConstant = 0.6;
      this.limiter.connect(this.master).connect(this.analyser).connect(c.destination);

      // engine path: loops -> ignition cut -> throttle filter -> view filter
      this.bus = gain(0); this.cut = gain(1); this.thr = filt('lowpass', 4000, 0.8); this.low = filt('lowshelf', 230); this.low.gain.value = 7;
      this.vHp = filt('highpass', 90); this.vLp = filt('lowpass', 12000); this.engineOut = gain(1);
      this.bus.connect(this.cut).connect(this.thr).connect(this.low).connect(this.vHp).connect(this.vLp).connect(this.engineOut).connect(this.limiter);

      const osc = (type, out) => { const o = c.createOscillator(); o.type = type; o.frequency.value = 200; o.connect(out); o.start(); return o; };
      this.reverb = c.createConvolver();
      const ir = c.createBuffer(2, Math.round(c.sampleRate * 1.5), c.sampleRate);
      for (let i = 0; i < 2; i++) ir.getChannelData(i).set(S.renderImpulse(c.sampleRate, 1.5, 11 + i * 8));
      this.reverb.buffer = ir; this.wet = gain(0.1);
      this.engineOut.connect(this.reverb).connect(this.wet).connect(this.limiter);

      // looping noise for wind, turbo air and tyres
      const nb = new Float32Array(c.sampleRate * 3); for (let i = 0; i < nb.length; i++) nb[i] = Math.random() * 2 - 1;
      const noise = c.createBufferSource(); noise.buffer = buf(nb); noise.loop = true; noise.start();

      // growl: the engine again, overdriven and kept to the chest-and-throat range that phone speakers can still play
      const sat = c.createWaveShaper(), sc = new Float32Array(1025); for (let i = 0; i < 1025; i++) sc[i] = Math.tanh((i - 512) / 512 * 5 + 0.35) - Math.tanh(0.35); sat.curve = sc;
      const gh = filt('highpass', 130); this.grF = filt('lowpass', 1100, 1.1); this.grG = gain(0); this.cut.connect(sat).connect(gh).connect(this.grF).connect(this.grG).connect(this.low);
      // sub: half the firing rate, the beat felt under the note
      this.subG = gain(0); const sl = filt('lowpass', 420); this.sub = osc('sawtooth', sl); sl.connect(this.subG).connect(this.cut);

      // combustion roar: live noise opened by every exhaust pulse, so it never repeats like a loop does
      const abs = c.createWaveShaper(), curve = new Float32Array(257); for (let i = 0; i < 257; i++) curve[i] = Math.pow(Math.abs(i - 128) / 128, 1.5); abs.curve = curve;
      this.roarF = filt('bandpass', 900, 0.55); this.roarD = gain(0); const roarG = gain(0);
      this.thr.connect(abs).connect(this.roarD).connect(roarG.gain); noise.connect(this.roarF).connect(roarG).connect(this.low);

      this.turboG = gain(0); this.turboA = osc('sine', this.turboG); const t2 = gain(0.35); t2.connect(this.turboG); this.turboB = osc('sine', t2);
      this.airF = filt('bandpass', 4000, 3.5); this.airG = gain(0); noise.connect(this.airF).connect(this.airG);
      this.mguG = gain(0); const mf = filt('bandpass', 2200, 0.8); this.mgu = osc('sawtooth', mf); mf.connect(this.mguG);
      this.gearG = gain(0); const g2 = gain(0.4); g2.connect(this.gearG); this.gearA = osc('triangle', this.gearG); this.gearB = osc('sine', g2);
      this.whine = gain(1); [this.turboG, this.airG, this.mguG, this.gearG].forEach(n => n.connect(this.whine)); this.whine.connect(this.limiter);

      this.windF = filt('bandpass', 500, 0.5); this.windG = gain(0); noise.connect(this.windF).connect(this.windG).connect(this.limiter);
      this.tyreF = filt('bandpass', 950, 5); this.tyreG = gain(0); noise.connect(this.tyreF).connect(this.tyreG).connect(this.limiter);

      this.starterG = gain(0); const sf = filt('lowpass', 2400); this.starter = osc('sawtooth', sf); sf.connect(this.starterG).connect(this.limiter);
      // track screen: kerb rumble and the nearest rival
      this.rumG = gain(0); const rf = filt('lowpass', 260); this.rum = osc('square', rf); rf.connect(this.rumG).connect(this.limiter);
      this.rivG = gain(0); this.rivF = filt('lowpass', 3000); this.rivP = c.createStereoPanner ? c.createStereoPanner() : gain(1); this.rivF.connect(this.rivG).connect(this.rivP).connect(this.limiter); this.rivG.connect(this.reverb);
      this.popBus = gain(1); this.popBus.connect(this.vHp);
      for (let i = 0; i < 8; i++) this.pops.push(buf(S.renderPop(100 + i, c.sampleRate, i / 7)));
      this.setView(this.view);
      if (this.kind) this.setEngine(this.kind);
    }

    setEngine(kind) {
      this.kind = kind; this.spec = S.ENGINES[kind];
      if (!this.ctx) return;
      const c = this.ctx, old = this.layers, now = c.currentTime;
      if (!this.sets[kind]) this.sets[kind] = S.anchors(this.spec).map(rpm => {
        const on = S.renderLoop(this.spec, rpm, true, c.sampleRate), off = S.renderLoop(this.spec, rpm, false, c.sampleRate);
        return { rpm: on.rpm, on: this.buf(on), off: this.buf(off) };
      });
      old.forEach(l => ['on', 'off'].forEach(k => { l[k].g.gain.setTargetAtTime(0, now, 0.03); l[k].src.stop(now + 0.2); }));
      const start = c.currentTime + 0.03;
      this.layers = this.sets[kind].map(s => {
        const mk = b => { const src = c.createBufferSource(), g = this.gain(0); src.buffer = b; src.loop = true; src.playbackRate.value = this.spec.idle / s.rpm; src.connect(g).connect(this.bus); src.start(start); return { src, g }; };
        return { rpm: s.rpm, on: mk(s.on), off: mk(s.off) };
      });
    }

    setView(v) {
      this.view = v; if (!this.ctx) return; const p = VIEWS[v], t = this.ctx.currentTime, set = (a, x) => a.setTargetAtTime(x, t, 0.05);
      set(this.vHp.frequency, p.hp); set(this.vLp.frequency, p.lp); set(this.wet.gain, p.wet); set(this.engineOut.gain, p.engine); set(this.whine.gain, p.whine);
    }
    setMix(k, v) { this.mix[k] = v; if (k === 'master') this.applyMaster(); }
    setMuted(m) { this.muted = m; this.applyMaster(); }
    applyMaster() { if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.mix.master, this.ctx.currentTime, 0.02); }

    // Called every frame with the state of the car.
    update(s) {
      if (!this.ctx || !this.layers.length) return;
      const t = this.ctx.currentTime, e = this.spec, m = this.mix, p = VIEWS[this.view], set = (a, v, k) => a.setTargetAtTime(v, t, k || 0.012);
      const load = t < this.blipT ? Math.max(s.load, 0.95) : s.load;                       // throttle blip on a downshift
      this.wob += (Math.random() - 0.5 - this.wob) * 0.25;                                 // a petrol engine never holds one exact speed
      const rpm = Math.max(300, s.rpm) * (1 + this.wob * (0.004 + 0.012 * (1 - load) * Math.max(0, 1 - s.rpm / e.max * 1.6))), x = rpm / e.max, L = this.layers;
      let i = 0; while (i < L.length - 2 && rpm > L[i + 1].rpm) i++;
      const f = Math.min(1, Math.max(0, (rpm - L[i].rpm) / (L[i + 1].rpm - L[i].rpm)));
      const on = Math.sin(load * Math.PI / 2), off = Math.cos(load * Math.PI / 2);
      L.forEach((l, k) => {
        const w = k === i ? Math.cos(f * Math.PI / 2) : k === i + 1 ? Math.sin(f * Math.PI / 2) : 0;
        const rate = Math.min(4, rpm / l.rpm);
        set(l.on.src.playbackRate, rate); set(l.off.src.playbackRate, rate);
        set(l.on.g.gain, w * on); set(l.off.g.gain, w * off);
      });
      set(this.bus.gain, s.running ? m.engine * (0.72 + 0.70 * Math.pow(x, 1.3)) * (0.75 + 0.5 * load) : 0, s.running ? 0.015 : 0.12);
      set(this.cut.gain, s.cut ? 0.10 : 1, 0.004);
      set(this.thr.frequency, 1700 + 3800 * x + 15000 * Math.pow(load, 1.4) * x, 0.02);
      set(this.grF.frequency, 800 + 900 * x, 0.03); set(this.grG.gain, s.running ? m.engine * (0.10 + 0.22 * load) : 0, 0.02);
      set(this.sub.frequency, rpm / 120 * e.fire.length / 2, 0.012); set(this.subG.gain, s.running ? m.engine * (0.05 + 0.11 * load) : 0, 0.03);
      set(this.roarF.frequency, 520 + 1500 * x, 0.03); set(this.roarD.gain, s.running ? 0.5 + 0.9 * load : 0, 0.02);

      const turbo = e.turbo && s.running ? m.turbo : 0, tf = 1300 + 5600 * s.spool;       // compressor whistle follows turbine speed
      set(this.turboA.frequency, tf, 0.03); set(this.turboB.frequency, tf * 1.494, 0.03); set(this.turboG.gain, turbo * 0.011 * Math.pow(s.spool, 1.6), 0.04);
      set(this.airF.frequency, tf * 0.9, 0.04); set(this.airG.gain, turbo * 0.075 * Math.pow(s.spool, 2) * (0.5 + 0.5 * s.load), 0.04);
      const mg = e.ers && s.running ? m.turbo * (s.boost ? 0.016 : s.harvest * 0.014) : 0;
      set(this.mgu.frequency, 500 + 2100 * x, 0.02); set(this.mguG.gain, mg, 0.05);
      const v = s.speed / 95, gf = rpm / 60 * 11.4;                                        // straight-cut gears
      set(this.gearA.frequency, gf); set(this.gearB.frequency, gf * 1.62); set(this.gearG.gain, s.gear > 0 ? m.gear * 0.017 * Math.min(1, v * 1.6) * (0.45 + 0.55 * Math.max(s.load, s.harvest)) : 0, 0.03);
      set(this.windF.frequency, 260 + 900 * v, 0.08); set(this.windG.gain, m.wind * p.wind * 0.42 * v * v, 0.08);
      set(this.tyreF.frequency, 700 + 500 * s.slip, 0.04); set(this.tyreG.gain, m.wind * 0.30 * s.slip, 0.05);
      set(this.starter.frequency, 90 + rpm * 0.16, 0.03); set(this.starterG.gain, s.starting ? 0.09 : 0, 0.04);

      if (s.running && s.overrun > 0 && t > this.nextPop) {                                // crackle on lift-off
        this.pop(0.22 + Math.random() * 0.75 * s.overrun, 0, Math.random() < 0.35); if (Math.random() < 0.4) this.pop(0.12 + Math.random() * 0.25, 0.022 + Math.random() * 0.03);   // unburnt fuel often goes off in pairs
        this.nextPop = t + 0.04 + Math.random() * (0.30 - 0.2 * s.overrun);
      }
    }

    pop(level, delay, big) {
      if (!this.ctx || !this.mix.pops) return;
      const c = this.ctx, src = c.createBufferSource(), g = this.gain(level * this.mix.pops);
      src.buffer = this.pops[big ? 5 + Math.floor(Math.random() * 3) : Math.floor(Math.random() * this.pops.length)]; src.playbackRate.value = (big ? 0.62 : 0.85) + Math.random() * (big ? 0.25 : 0.5);
      src.connect(g).connect(this.popBus); src.start(c.currentTime + (delay || 0));
    }
    shift(up) { if (!up && this.ctx) this.blipT = this.ctx.currentTime + 0.13; this.pop(up ? 0.95 : 0.65, up ? 0.028 : 0.01, true); if (up) this.pop(0.4, 0.075); else { this.pop(0.5, 0.085, true); if (Math.random() < 0.6) this.pop(0.35, 0.15); } }

    // Rival car passing by: dist in metres, pan -1..1, rate includes the Doppler shift.
    rival(dist, pan, rpm, doppler) {
      if (!this.ctx || !this.layers.length) return; const t = this.ctx.currentTime, set = (a, v, k) => a.setTargetAtTime(v, t, k);
      const mid = this.sets[this.kind][Math.floor(this.sets[this.kind].length * 0.7)];
      if (this.rivKind !== this.kind) { if (this.rivSrc) this.rivSrc.stop(); this.rivKind = this.kind; const s = this.rivSrc = this.ctx.createBufferSource(); s.buffer = mid.on; s.loop = true; s.connect(this.rivF); s.start(); }
      set(this.rivG.gain, this.mix.engine * 0.9 / (1 + Math.pow(dist / 9, 1.6)), 0.04); set(this.rivSrc.playbackRate, rpm / mid.rpm * doppler, 0.04); set(this.rivF.frequency, 900 + 9000 / (1 + dist / 15), 0.05); if (this.rivP.pan) set(this.rivP.pan, pan, 0.05);
    }
    rumble(level, speed) { if (!this.ctx) return; const t = this.ctx.currentTime; this.rum.frequency.setTargetAtTime(18 + speed * 0.9, t, 0.03); this.rumG.gain.setTargetAtTime(level * 0.3, t, 0.02); }
    tone(f, len) { if (!this.ctx) return; const c = this.ctx, o = c.createOscillator(), g = this.gain(0), t = c.currentTime; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.22, t + 0.01); g.gain.setValueAtTime(0.22, t + len); g.gain.linearRampToValueAtTime(0, t + len + 0.04); o.connect(g).connect(this.limiter); o.start(t); o.stop(t + len + 0.06); }
    quiet() { if (!this.ctx) return; const t = this.ctx.currentTime; [this.rivG, this.rumG].forEach(g => g.gain.setTargetAtTime(0, t, 0.05)); }

    // Speaker test: left, then right.
    beep() {
      const c = this.ctx; [-1, 1].forEach((pan, i) => {
        const o = c.createOscillator(), g = this.gain(0), t = c.currentTime + 0.05 + i * 0.45; o.frequency.value = i ? 880 : 660;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.35, t + 0.01); g.gain.setValueAtTime(0.35, t + 0.25); g.gain.linearRampToValueAtTime(0, t + 0.3);
        if (c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; o.connect(g).connect(p).connect(this.master); } else o.connect(g).connect(this.master);
        o.start(t); o.stop(t + 0.35);
      });
    }
  }
  window.EngineAudio = EngineAudio; window.AUDIO_VIEWS = VIEWS;
})();
