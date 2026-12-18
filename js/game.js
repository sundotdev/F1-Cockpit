/* Track screen: menu, touch controls, HUD and the link between race.js (rules) and scene.js (drawing). */
(function () {
  'use strict';
  const $ = id => document.getElementById(id), { Track, Race, LEVELS, HALF } = window.RaceCore;
  const load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error(src)); document.body.append(s); });
  const time = t => t === null || t === undefined ? '-:--.--' : Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0');
  const put = (el, v) => { v = String(v); if (el.textContent !== v) el.textContent = v; };

  class Game {
    // o: { car, audio, cfg, save, unlock, boost, steer, exit }
    constructor(o) { Object.assign(this, o); this.active = false; this.paused = false; this.keys = { l: false, r: false }; this.pad = 0; this.extra = 0; this.frame = 0; this.bind(); }

    async open() {
      this.active = true; this.menu('title');
      if (!this.scene) {
        $('go').disabled = true; $('go').textContent = 'กำลังโหลดสนาม';
        try { if (!window.THREE) await load('lib/three.min.js'); if (!window.TrackScene) await load('js/scene.js'); await new Promise(r => setTimeout(r, 30)); this.track = new Track(); this.scene = new window.TrackScene($('view'), this.track); }
        catch (e) { console.error(e); $('gmsg').textContent = 'เปิดฉาก 3D ไม่ได้ เบราว์เซอร์นี้อาจปิด WebGL อยู่'; $('go').textContent = 'เล่นไม่ได้'; return; }
        this.race = new Race(this.track, this.car, { light: n => n && this.audio.tone(440, 0.16), go: () => { this.audio.tone(880, 0.5); this.flash('ไป!'); }, hit: f => { this.hit(); this.audio.pop(0.5 + f * 0.8); this.scene.shake = Math.max(this.scene.shake, f); if (navigator.vibrate) try { navigator.vibrate(30 + f * 90); } catch (e) { /* not allowed */ } }, finish: p => this.finish(p) });
        this.mapPath();
      }
      if (!this.active) return; const c = this.car; c.ext = true; this.keep = { best: c.best, last: c.last, trace: c.bestTrace }; c.hooks.lap = t => this.onLap(t);
      this.setup(); $('go').disabled = false; $('go').textContent = 'เริ่มแข่ง';
    }
    close() {
      this.active = false; this.audio.quiet(); this.keys.l = this.keys.r = false;
      const c = this.car; c.stop(); c.reset(); c.ext = false; c.lapLen = window.Car.LAP; c.hooks.lap = null; if (this.keep) { c.best = this.keep.best; c.last = this.keep.last; c.bestTrace = this.keep.trace; } this.race && (this.race.state = 'menu');
    }
    setup() { const r = this.race, c = this.car; r.level = this.cfg.level; r.mode = this.cfg.gmode; r.auto = false; r.state = 'menu'; c.reset(); c.bestTrace = null; c.best = this.record(); r.grid(); r.showLine = LEVELS[r.level].line; this.paused = false; }
    record() { return (this.cfg.records || {})[this.cfg.engine] || null; }
    onLap(t) {
      const old = this.record(); if (!this.race.auto && (!old || t < old)) { this.cfg.records = Object.assign({}, this.cfg.records, { [this.cfg.engine]: t }); this.save(); this.flash('สถิติใหม่ ' + time(t)); } else this.flash(time(t));
    }
    begin() { this.unlock(); this.setup(); const c = this.car; c.on = true; c.startT = 0; c.rpm = c.spec.idle; this.race.start(); $('menu').hidden = true; $('view').focus({ preventScroll: true }); }
    menu(kind, p) {
      $('menu').hidden = false; $('menu').scrollTop = 0; const T = { title: ['ลงสนาม', 'สนามจำลอง 4.6 กม. ขับจากในค็อกพิต'], pause: ['พักเกม', ''], end: [p === 1 ? 'ชนะแล้ว!' : 'จบที่อันดับ ' + p, ''] }[kind];
      put($('mtitle'), T[0]); put($('gmsg'), T[1]); $('resume').hidden = kind !== 'pause'; $('menu').dataset.kind = kind; put($('go'), kind === 'title' ? 'เริ่มแข่ง' : kind === 'end' ? 'แข่งอีกครั้ง' : 'เริ่มใหม่');
      $('result').innerHTML = ''; if (kind === 'end') { const r = this.race, all = r.rivals.map(x => ({ n: x.name, g: x.gap })).concat({ n: 'คุณ', g: 0, me: 1 }).sort((a, b) => a.g - b.g); $('result').innerHTML = all.map((x, i) => `<li${x.me ? ' class="me"' : ''}><b>${i + 1}</b><span>${x.n}</span><output>${x.me ? time(r.finish) : (x.g < 0 ? '−' : '+') + Math.abs(x.g).toFixed(1)}</output></li>`).join(''); }
    }
    finish(p) { this.flash(p === 1 ? 'P1' : 'P' + p); setTimeout(() => { if (this.active && this.race.state === 'done') { this.menu('end', p); } }, 2600); }
    pause(on, why) { if (!this.race || !['run', 'lights'].includes(this.race.state)) return; this.paused = on; if (on) { this.menu('pause'); if (why) put($('gmsg'), why); this.audio.quiet(); } else { $('menu').hidden = true; this.unlock(); } }
    flash(t) { const f = $('flash'); f.textContent = t; f.classList.remove('show'); void f.offsetWidth; f.classList.add('show'); }
    // Start button on a linked wheel: begins, pauses or resumes, whichever fits.
    press() { if (!this.race) return; if (!$('menu').hidden) { if (!$('go').disabled) (this.paused ? $('resume') : $('go')).click(); } else this.pause(true); }
    camera() { this.cfg.cam = this.scene.cam = this.scene.cam === 'cockpit' ? 'chase' : 'cockpit'; this.audio.setView(this.scene.cam === 'cockpit' ? 'cockpit' : 'onboard'); this.save(); }

    bind() {
      $('go').onclick = () => this.begin(); $('resume').onclick = () => this.pause(false); $('quit').onclick = () => this.exit(); $('gback').onclick = () => { if (this.race && ['run', 'lights'].includes(this.race.state) && !this.paused) this.pause(true); else this.exit(); };
      $('cam').onclick = () => this.scene && this.camera(); $('respawn').onclick = () => { if (this.race && this.race.state === 'run') this.race.respawn(); };
      $('gup').onclick = () => this.car.shift(1); $('gdown').onclick = () => this.car.shift(-1); $('gdrs').onclick = () => { this.car.drs = !this.car.drs && this.car.v > 17; };
      const b = $('gboost'); b.addEventListener('pointerdown', e => { this.boost(true); try { b.setPointerCapture(e.pointerId); } catch (x) { /* synthetic */ } }); ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => b.addEventListener(n, () => this.boost(false))); b.addEventListener('contextmenu', e => e.preventDefault());
      window.addEventListener('blur', () => { this.keys.l = this.keys.r = false; }); document.addEventListener('visibilitychange', () => { if (document.hidden && this.active) this.pause(true); });
      
    }
    key(e, down) {                                                             // true when the key was used
      if (!this.active) return false; const k = e.code;
      if (k === 'KeyA' || k === 'ArrowLeft') this.keys.l = down; else if (k === 'KeyD' || k === 'ArrowRight') this.keys.r = down;
      else if (!down) return false; else if (k === 'KeyC') this.scene && this.camera(); else if (k === 'KeyR') $('respawn').click(); else if (k === 'Escape' || k === 'KeyP') this.pause(!this.paused);
      else if (k === 'KeyF') $('gdrs').click(); else if (k === 'Enter' && e.target.tagName !== 'BUTTON') { if (!$('menu').hidden && !$('go').disabled) (this.paused ? $('resume') : $('go')).click(); } else return false; return true;
    }

    // Called by the main loop. thr/brk are the pedals.
    step(dt, thr, brk) {
      const r = this.race, c = this.car; if (!r || this.paused || r.state === 'menu') return; const key = (this.keys.r ? 1 : 0) - (this.keys.l ? 1 : 0);
      this.kv = (this.kv || 0) + (key - (this.kv || 0)) * Math.min(1, dt * (key ? 5 : 9)); const wish = Math.max(-1, Math.min(1, this.kv + this.steer() + this.pad + this.extra));
      const n = Math.ceil(dt / 0.005); for (let i = 0; i < n; i++) { const p = r.assist({ thr, brk }); c.step(dt / n, p); r.step(dt / n, wish); this.wish = wish; }
    }
    sound() {
      const r = this.race; if (!r || this.paused || r.state === 'menu') return; this.audio.rumble(r.kerb ? 1 : r.off && this.car.v > 2 ? 0.5 : 0, this.car.v);
      let best = null, bd = 1e9; for (const x of r.rivals) { const d = Math.hypot(x.prog - r.prog, x.off - r.lat); if (d < bd) { bd = d; best = x; } }
      if (best && bd < 160) { const ahead = best.prog - r.prog, rel = (best.v - this.car.v) * Math.sign(ahead || 1), g = best.v * 3.6 % 46 / 46; this.audio.rival(Math.max(3, bd), Math.max(-1, Math.min(1, (best.off - r.lat) / Math.max(4, Math.abs(ahead)))), this.car.spec.max * (r.state === 'lights' ? 0.5 : 0.76 + 0.2 * g), 340 / (340 + rel)); } else this.audio.rivG && this.audio.rivG.gain.setTargetAtTime(0, this.audio.ctx.currentTime, 0.1);
    }

    mapPath() { const T = this.track, X = [...T.x], Z = [...T.z], a = Math.min(...X), b = Math.max(...X), c = Math.min(...Z), d = Math.max(...Z), k = 88 / Math.max(b - a, d - c); this.mp = p => [50 + ((a + b) / 2 - p.x) * k, 50 - (p.z - (c + d) / 2) * k]; $('map').innerHTML = `<path d="M${X.filter((_, i) => i % 6 === 0).map((x, i) => this.mp({ x, z: Z[i * 6] }).map(v => v.toFixed(1)).join(' ')).join('L')}Z"/>` + '<circle class="r" r="2.6"/>'.repeat(7) + '<circle class="me" r="4"/>'; this.dots = [...$('map').querySelectorAll('circle')]; }
    draw(dt, gv, bv, led) {
      const r = this.race, c = this.car; if (!r || !this.scene) return; this.frame++; this.scene.render(r, this.paused ? 0.0001 : dt, this.frame);
      led($('gleds')); put($('ggear'), c.gear || 'N'); put($('gspeed'), Math.round(c.v * 3.6)); 
      if (this.frame % 4) return; const race = r.mode === 'race';
      put($('gpos'), race ? 'P' + (r.state === 'done' ? r.place0 : r.place) : 'จับเวลา'); put($('gof'), race ? '/' + (r.rivals.length + 1) : ''); put($('glap'), race ? `รอบ ${r.lap}/${r.laps}` : `รอบที่ ${r.lap === 0 ? 1 : Math.max(1, Math.floor(r.prog / r.t.len) + 1)}`); put($('gtime'), time(c.lapT)); put($('gbest'), time(c.best));
      const d = $('gdelta'); put(d, c.delta === null ? '' : (c.delta < 0 ? '−' : '+') + Math.abs(c.delta).toFixed(2)); d.className = c.delta <= 0 ? 'up' : 'dn'; $('gsoc').style.transform = `scaleX(${c.spec.ers ? c.soc : 0})`;
      $('gdrs').setAttribute('aria-pressed', c.drs); $('gboost').setAttribute('aria-pressed', c.boost); $('gboost').disabled = !c.spec.ers; document.body.classList.toggle('manual', !c.auto); $('warn').hidden = !r.wrong || r.state !== 'run';
      const set = (el, p) => { const q = this.mp(p); el.setAttribute('cx', q[0]); el.setAttribute('cy', q[1]); }; r.rivals.forEach((x, i) => set(this.dots[i], this.track.pos(x.prog, 0))); this.dots.forEach((x, i) => { if (i < 7) x.style.display = r.rivals[i] ? '' : 'none'; }); set(this.dots[7], r);
    }
  }
  window.Game = Game;
})();
