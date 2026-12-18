/* Track screen: menu, touch controls, HUD and the link between race.js (rules) and scene.js (drawing). */
(function () {
  'use strict';
  const $ = id => document.getElementById(id), { Track, Race, LEVELS, TRACKS, medal } = window.RaceCore;
  const load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error(src)); document.body.append(s); });
  const time = t => t === null || t === undefined ? '-:--.--' : Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0');
  const put = (el, v) => { v = String(v); if (el.textContent !== v) el.textContent = v; };

  const MEDAL = ['', 'เหรียญทองแดง', 'เหรียญเงิน', 'เหรียญทอง'], COL = ['#c62a36', '#1f3fa8', '#f08a24', '#1e6b4a', '#e9e6dc', '#5a2d82', '#2b8fd6'];

  const LIVERY = [['เงินทะเล', '#b4bcbf', '#00a89a', 0], ['ราตรี', '#1d2329', '#ff2b3a', 3], ['ส้มอาทิตย์', '#f08a24', '#10324a', 6], ['น้ำเงินขาว', '#eef1f2', '#2456d6', 10], ['ม่วงนีออน', '#45247e', '#ff4fa3', 15], ['ทองแชมป์', '#caa23f', '#14181a', 21]];
  // Three goals are drawn for every race. s: what happened, l: level number 0..2
  const GOALS = [
    { t: l => `แซงให้ได้ ${3 + l} คัน`, ok: (s, l) => s.pass >= 3 + l }, { t: l => `เข้าโค้งเพอร์เฟกต์ ${4 + l * 2} ครั้ง`, ok: (s, l) => s.perfect >= 4 + l * 2 }, { t: () => 'ไม่หลุดสนามเลย', ok: s => s.out < 0.4 },
    { t: () => 'จบ 3 อันดับแรก', ok: s => s.p <= 3 }, { t: () => 'ใช้ ERS รวม 12 วินาที', ok: s => s.ers >= 12 }, { t: (l, m) => `ทำรอบต่ำกว่า ${time(m)}`, ok: (s, l, m) => s.lap && s.lap < m },
    { t: (l, m, f) => `จบก่อนคู่ปรับ ${f}`, ok: s => s.foe }, { t: () => 'ชนะการแข่ง', ok: s => s.p === 1 }, { t: () => 'ดูดลมคันหน้ารวม 6 วินาที', ok: s => s.tow >= 6 }];
  const NAMES = ['KAI', 'MIRA', 'JUNO', 'OTTO', 'LEO', 'NOVA', 'REX'], TAUNT = ['ตามให้ทันนะ', 'วันนี้ฉันไม่ยอม', 'ดูไฟท้ายฉันไว้', 'เจอกันที่เส้นชัย'];

  class Game {
    // o: { car, audio, cfg, save, unlock, boost, steer, exit }
    constructor(o) { Object.assign(this, o); this.active = false; this.paused = false; this.keys = { l: false, r: false }; this.pad = 0; this.extra = 0; this.frame = 0; this.bind(); }

    async open() {
      this.active = true; this.menu('title'); const c = this.car;
      if (!this.scene) {
        $('go').disabled = true; $('go').textContent = 'กำลังโหลด';
        try { if (!window.THREE) await load('lib/three.min.js'); if (!window.SKY) await load('lib/sky.js'); if (!window.Looks) await load('js/looks.js'); if (!window.TrackScene) await load('js/scene.js'); await new Promise(r => setTimeout(r, 30)); this.scene = new window.TrackScene($('view')); this.scene.livery = LIVERY[this.cfg.car].slice(1, 3); this.useTrack(this.cfg.track); }
        catch (e) { console.error(e); $('gmsg').textContent = 'เปิดฉาก 3D ไม่ได้ เบราว์เซอร์นี้อาจปิด WebGL อยู่'; $('go').textContent = 'เล่นไม่ได้'; return; }
      }
      if (!this.active) return; c.ext = true; this.keep = { best: c.best, last: c.last, trace: c.bestTrace }; c.hooks.lap = t => this.onLap(t); this.setup(); if (!$('menu').hidden) this.scene.show = 'title'; $('go').disabled = false; $('go').textContent = 'แข่งเลย';
    }
    useTrack(id) {
      this.track = new Track(id); this.scene.build(this.track); const A = this.audio;
      this.race = new Race(this.track, this.car, {
        light: n => n && A.tone(440, 0.16), go: () => { A.tone(880, 0.5); this.flash('ไป!'); this.place = 0; }, finish: p => this.finish(p),
        hit: f => { this.hit(); this.glitch = 0.45 + f * 0.5; const r = this.race; A.pop(0.5 + f * 0.8); this.scene.shake = Math.max(this.scene.shake, f); this.edge('hit'); this.scene.burst('spark', r.x + Math.sin(r.h) * 2.6, 0.3, r.z + Math.cos(r.h) * 2.6, Math.sin(r.h) * this.car.v * 0.7, Math.cos(r.h) * this.car.v * 0.7, 10); if (navigator.vibrate) try { navigator.vibrate(30 + f * 90); } catch (e) { /* not allowed */ } } });
      this.race.hooks.perfect = () => { this.st.perfect++; this.event('โค้งเพอร์เฟกต์ +5% แบต', 'good'); };
      this.mapPath();
    }
    goals() { const n = this.cfg.races || 0, l = ['easy', 'mid', 'pro'].indexOf(this.cfg.level), m = LEVELS[this.cfg.level].medal[1] * TRACKS[this.cfg.track].ref, foe = NAMES[this.cfg.foe]; const pick = [[0, 2, 6], [1, 3, 8], [4, 5, 7], [1, 2, 0], [4, 6, 3], [5, 8, 7], [1, 6, 4], [2, 3, 5], [0, 8, 7]][n % 9]; return [0, 1, 2].map(k => { const g = GOALS[pick[k]]; return { text: g.t(l, m, foe), ok: s => !!g.ok(s, l, m) }; }); }
    close() {
      this.active = false; this.audio.quiet(); this.keys.l = this.keys.r = false;
      const c = this.car; c.stop(); c.reset(); c.ext = false; c.lapLen = window.Car.LAP; c.hooks.lap = null; if (this.keep) { c.best = this.keep.best; c.last = this.keep.last; c.bestTrace = this.keep.trace; } this.race && (this.race.state = 'menu');
    }
    setup() { const r = this.race, c = this.car; r.level = this.cfg.level; r.mode = this.cfg.gmode; r.foe = this.cfg.foe; r.auto = false; r.state = 'menu'; c.reset(); c.bestTrace = null; c.best = this.record(); r.grid(); r.showLine = LEVELS[r.level].line; this.paused = false; this.resumeT = 0; this.lap1 = null; this.towed = false; this.ghost = r.mode === 'time' ? this.loadGhost() : null; r.ghostAt = null; this.rec = []; this.st = { pass: 0, perfect: 0, out: 0, ers: 0, tow: 0 }; this.drawGoals(); }
    get slot() { return this.cfg.track + '-' + this.cfg.level; }
    record() { return (this.cfg.records || {})[this.slot] || null; }
    loadGhost() { try { return JSON.parse(localStorage.getItem('f1-ghost-' + this.slot)); } catch (e) { return null; } }
    onLap(t) {
      const old = this.record(), was = medal(this.cfg.track, this.cfg.level, old).got, rec = this.rec; this.rec = []; if (this.race.auto) return; this.lap1 = this.lap1 ? Math.min(this.lap1, t) : t;
      if (!old || t < old) {
        this.cfg.records = Object.assign({}, this.cfg.records, { [this.slot]: t }); this.save(); const now = medal(this.cfg.track, this.cfg.level, t).got; this.event(now > was ? `ได้${MEDAL[now]} ${time(t)}` : 'สถิติใหม่ ' + time(t), 'good');
        if (this.race.mode === 'time') { this.ghost = rec; try { localStorage.setItem('f1-ghost-' + this.slot, JSON.stringify(rec)); } catch (e) { /* storage full or blocked */ } }
      } else if (this.race.state === 'run' && this.race.mode === 'race' && this.race.lap === this.race.laps) this.event('รอบสุดท้าย', 'last'); else this.event(time(t));
    }
    begin() { this.unlock(); this.setup(); const c = this.car; c.on = true; c.startT = 0; c.rpm = c.spec.idle; this.race.start(); this.hideMenu(); if (this.race.mode === 'race') this.event(`${NAMES[this.cfg.foe]}: ${TAUNT[(this.cfg.races || 0) % 4]}`, 'bad'); $('view').focus({ preventScroll: true }); }
    hideMenu() { if (this.scene.dr) this.scene.dr = null; $('menu').hidden = true; this.scene.show = null; $('drive').classList.add('racing'); }
    menu(kind, p) {
      const m = $('menu'), r = this.race; m.hidden = false; m.scrollTop = 0; m.dataset.kind = kind; $('drive').classList.toggle('racing', kind === 'pause'); if (this.scene) this.scene.show = kind === 'pause' ? null : kind;
      put($('mtitle'), { title: 'F1 cockpit', pause: 'พักเกม', end: r && r.mode === 'race' ? 'จบการแข่ง' : 'จบรอบ' }[kind]); put($('gmsg'), ''); put($('go'), { title: 'แข่งเลย', pause: 'เริ่มใหม่', end: 'แข่งอีกครั้ง' }[kind]); put($('toTitle'), kind === 'pause' ? 'ออกจากการแข่ง' : 'เมนูหลัก'); this.drawTracks();
      if (kind !== 'end') { $('result').innerHTML = ''; put($('reward'), ''); return; } put($('endpos'), 'P' + p); const md = medal(this.cfg.track, this.cfg.level, this.record()), up = 8 - p;
      put($('endnote'), `${up ? `แซงได้ ${up} อันดับ` : 'จบอันดับเดิม'}${this.lap1 ? ', รอบเร็วสุด ' + time(this.lap1) : ''}. ${md.next ? `อีก ${(this.record() - md.next).toFixed(2)} วิ ได้${MEDAL[md.got + 1]}` : 'สนามนี้ได้เหรียญทองแล้ว ลองระดับถัดไป'}`);
      const all = r.rivals.map(x => ({ n: x.name, g: x.gap, c: COL[x.id] })).concat({ n: 'คุณ', g: 0, me: 1, c: '#d3dadc' }).sort((a, b) => a.g - b.g); $('result').innerHTML = all.map((x, i) => `<li${x.me ? ' class="me"' : ''}><b>${i + 1}</b><i style="background:${x.c}"></i><span>${x.n}</span><output>${i === 0 ? time(r.finish + x.g) : '+' + (x.g - all[0].g).toFixed(1)}</output></li>`).join('');
    }
    drawTracks() {
      const K = { bay: '#3f6f8f', bangsaen: '#c98d5c' };
      $('tracks').innerHTML = Object.entries(TRACKS).map(([id, t]) => { const X = t.points.map(p => -p[0]), Y = t.points.map(p => -p[1]), a = Math.min(...X), b = Math.max(...X), c = Math.min(...Y), d = Math.max(...Y), s = 52 / Math.max(b - a, d - c), best = (this.cfg.records || {})[id + '-' + this.cfg.level], m = medal(id, this.cfg.level, best).got;
        return `<button data-t="${id}" aria-pressed="${id === this.cfg.track}" style="--c:${K[id]}"><svg viewBox="0 0 60 60"><path d="M${X.map((x, i) => ((x - (a + b) / 2) * s + 30).toFixed(1) + ' ' + ((Y[i] - (c + d) / 2) * s + 30).toFixed(1)).join('L')}Z"/></svg><span><b>${t.name}</b><small>${t.note}</small><em class="m${m}">${best ? time(best) : 'ยังไม่มีสถิติ'}</em></span></button>`; }).join('');
    }
    drawGoals(done) {
      const race = this.cfg.gmode === 'race'; $('goals').hidden = !race; $('goals').innerHTML = !race ? '' : this.goals().map((g, i) => `<li class="${done ? (done[i] ? 'yes' : 'no') : ''}"><svg viewBox="0 0 24 24"><path d="M12 2l3 7 7 .6-5.300 4.700 1.700 7.200L12 17.600 5.600 21.500l1.700-7.200L2 9.600 9 9z"/></svg>${g.text}</li>`).join('');
      const st = this.cfg.stars || 0; $('cars').innerHTML = LIVERY.map((c, i) => `<button data-c="${i}" aria-pressed="${i === this.cfg.car}" ${st < c[3] ? 'disabled' : ''} aria-label="${c[0]}${st < c[3] ? ' ต้องมี ' + c[3] + ' ดาว' : ''}" style="--a:${c[1]};--b:${c[2]}">${st < c[3] ? c[3] : ''}</button>`).join(''); put($('stars'), st); put($('duel'), `คู่ปรับ ${NAMES[this.cfg.foe]}  ชนะ ${this.cfg.won || 0} แพ้ ${this.cfg.lost || 0}`);
    }
    // After the flag: score the goals, pay the stars, settle the duel and choose the next rival.
    settle(p) {
      const r = this.race, f = r.rivals[this.cfg.foe], s = Object.assign(this.st, { p, lap: this.lap1, foe: !!f && f.gap > 0 }), G = this.goals(), done = G.map(g => g.ok(s)), got = done.filter(Boolean).length, was = this.cfg.stars || 0; this.cfg.stars = was + got; this.cfg[s.foe ? 'won' : 'lost'] = (this.cfg[s.foe ? 'won' : 'lost'] || 0) + 1;
      this.drawGoals(done); const c = LIVERY.find(x => x[3] > was && x[3] <= this.cfg.stars), next = LIVERY.find(x => x[3] > this.cfg.stars);
      put($('reward'), c ? `ได้ ${got} ดาว ปลดล็อกสี "${c[0]}" แล้ว!` : `ได้ ${got} ดาว${next ? ` อีก ${next[3] - this.cfg.stars} ดาวปลดล็อกสี "${next[0]}"` : ''}`);
      const ahead = r.rivals.filter(x => x.gap < 0).sort((a, b) => b.gap - a.gap)[0], behind = r.rivals.slice().sort((a, b) => a.gap - b.gap)[0]; this.cfg.foe = (ahead || behind).id; this.cfg.races = (this.cfg.races || 0) + 1; this.save();
    }
    finish(p) { this.event(p === 1 ? 'ชนะ!' : 'เข้าเส้นชัย P' + p, p <= 3 ? 'good' : ''); const r = this.race; if (p <= 3) this.scene.burst('party', r.x + Math.sin(r.h) * 26, 3, r.z + Math.cos(r.h) * 26, 0, 0, 60); setTimeout(() => { if (this.active && this.race.state === 'done') { this.settle(p); this.menu('end', p); } }, 3200); }
    pause(on, why) {
      if (!this.race || !['run', 'lights'].includes(this.race.state)) return; this.paused = on; this.resumeT = 0;
      if (on) { this.menu('pause'); if (why) put($('gmsg'), why); this.audio.quiet(); } else { this.hideMenu(); this.unlock(); if (this.race.state === 'run') this.resumeT = 2.4; }
    }
    anim(f, t, cls) { f.textContent = t; f.className = cls || ''; void f.offsetWidth; f.classList.add('show'); }
    flash(t) { this.anim($('flash'), t); } event(t, cls) { $('eventt').textContent = t; this.note = { n: ((this.note && this.note.n) || 0) + 1, t, c: cls || '' }; { const q = $('event'); q.className = cls || ''; void q.offsetWidth; q.classList.add('show'); } this.audio.tone(cls === 'bad' ? 300 : 1250, 0.035); if (cls === 'good') { this.audio.tone(660, 0.08); setTimeout(() => this.audio.tone(990, 0.12), 110); } }
    edge(cls) { this.anim($('edge'), '', cls); }
    // Start button on a linked wheel: begins, pauses or resumes, whichever fits.
    press() { if (!this.race) return; if (!$('menu').hidden) { if (!$('go').disabled) (this.paused ? $('resume') : $('go')).click(); } else this.pause(true); }
    camera() { const L = ['cockpit', 'chase', 'drone']; this.cfg.cam = this.scene.cam = L[(L.indexOf(this.scene.cam) + 1) % 3]; this.event({ cockpit: 'กล้องในค็อกพิต', chase: 'กล้องท้ายรถ', drone: 'กล้องโดรน FPV' }[this.cfg.cam]); this.audio.setView(this.scene.cam === 'cockpit' ? 'cockpit' : 'onboard'); this.save(); }

    bind() {
      $('go').onclick = () => this.begin(); $('resume').onclick = () => this.pause(false); $('gback').onclick = () => this.pause(true);
      $('toTitle').onclick = () => { this.setup(); this.menu('title'); }; $('topair').onclick = () => this.exit('pair'); $('towheel').onclick = () => this.exit('wheel');
      $('cars').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || !this.scene) return; this.cfg.car = +b.dataset.c; this.save(); this.scene.livery = LIVERY[this.cfg.car].slice(1, 3); this.scene.build(this.track); this.drawGoals(); });
      $('tracks').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || !this.race || b.dataset.t === this.cfg.track) return; this.cfg.track = b.dataset.t; this.save(); this.drawTracks(); $('go').disabled = true; setTimeout(() => { this.useTrack(this.cfg.track); this.setup(); $('go').disabled = false; }, 30); });
      $('cam').onclick = () => this.scene && this.camera(); $('respawn').onclick = () => { if (this.race && this.race.state === 'run') this.race.respawn(); };
      $('gup').onclick = () => this.car.shift(1); $('gdown').onclick = () => this.car.shift(-1); $('gdrs').onclick = () => { this.car.drs = !this.car.drs && this.car.v > 17; };
      $('gboost').onclick = () => this.boost();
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
      const r = this.race, c = this.car; if (!r || this.paused || r.state === 'menu') return; if (this.resumeT > 0) { const was = Math.ceil(this.resumeT / 0.8); this.resumeT -= dt; const n = Math.ceil(this.resumeT / 0.8); if (was !== n || this.resumeT + dt >= 2.39) { if (n > 0) this.flash(String(n)); else this.flash('ไป!'); } return; } const key = (this.keys.r ? 1 : 0) - (this.keys.l ? 1 : 0);
      this.kv = (this.kv || 0) + (key - (this.kv || 0)) * Math.min(1, dt * (key ? 5 : 9)); const wish = Math.max(-1, Math.min(1, this.kv + this.steer() + this.pad + this.extra));
      const n = Math.ceil(dt / 0.005); for (let i = 0; i < n; i++) { const p = r.assist({ thr, brk }); c.step(dt / n, p); r.step(dt / n, wish); this.wish = wish; }
      if (r.state === 'run' && !r.auto) this.watch(r, c, dt);
    }
    // Notices worth telling the player about, and the lap recording for the ghost.
    watch(r, c, dt) {
      if (r.mode === 'race' && r.clock > 4) { const p = r.place; if (!this.place) this.place = p; if (p !== this.place) { this.held = (this.held || 0) + dt; if (this.held > 0.4) { this.st.pass = Math.max(this.st.pass, r.rivals.length + 1 - p); this.event(p < this.place ? `แซงได้! P${p}` : `โดนแซง P${p}`, p < this.place ? 'good' : 'bad'); this.place = p; this.held = 0; } } else this.held = 0; }
      const s = this.st; if (r.off) s.out += dt; if (r.tow) s.tow += dt; if (c.boost) { s.ers += dt; this.knowErs = true; } if (c.drs) this.knowDrs = true;
      const clear = c.v > 58 && !this.turning; $('gboost').classList.toggle('hint', clear && !this.knowErs && c.spec.ers); $('gdrs').classList.toggle('hint', clear && !this.knowDrs); this.drsReady = clear && !c.drs;
      if (clear && !this.knowErs && !this.told && r.clock > 5) { this.told = true; this.event('แตะ ERS เร่งพิเศษ, DRS เปิดปีกวิ่งเร็วขึ้น'); }
      if (r.tow && !this.towed) { this.event('ดูดลมคันหน้า เร็วขึ้น'); this.towed = true; } this.out = r.off || r.wrong ? (this.out || 0) + dt : 0;
      if (r.mode !== 'time') return; const k = Math.floor(c.lapT * 10); if (this.rec.length < 2400 && k >= this.rec.length) this.rec.push([Math.round(c.dist * 10) / 10, Math.round(r.lat * 10) / 10]);
      const g = this.ghost, a = g && g[k], b = g && g[k + 1]; if (a && b) { const f = c.lapT * 10 - k; r.ghostAt = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; } else r.ghostAt = null;
    }
    sound() {
      const r = this.race; if (!r || this.paused || r.state === 'menu') return; this.audio.rumble(r.kerb ? 1 : r.off && this.car.v > 2 ? 0.5 : 0, this.car.v);
      let best = null, bd = 1e9; for (const x of r.rivals) { const d = Math.hypot(x.prog - r.prog, x.off - r.lat); if (d < bd) { bd = d; best = x; } }
      if (best && bd < 160) { const ahead = best.prog - r.prog, rel = (best.v - this.car.v) * Math.sign(ahead || 1), g = best.v * 3.6 % 46 / 46; this.audio.rival(Math.max(3, bd), Math.max(-1, Math.min(1, (best.off - r.lat) / Math.max(4, Math.abs(ahead)))), this.car.spec.max * (r.state === 'lights' ? 0.5 : 0.76 + 0.2 * g), 340 / (340 + rel)); } else this.audio.rivG && this.audio.rivG.gain.setTargetAtTime(0, this.audio.ctx.currentTime, 0.1);
    }

    // The drone's picture arrives by radio: on-screen figures, and static that grows when the link weakens.
    fpv(r, c, dt) {
      const on = this.scene.cam === 'drone' && !this.scene.show; if (on !== this.fpvOn) { this.fpvOn = on; $('drive').classList.toggle('fpv', on); } if (!on) return;
      const t = r.clock, D = this.scene.dr; this.glitch = Math.max(0, (this.glitch || 0) - dt * 0.9); const fade = Math.max(0, Math.sin(t * 0.37) * Math.sin(t * 0.23 + 1) - 0.72) * 1.6, bad = Math.min(1, fade + this.glitch), still = matchMedia('(prefers-reduced-motion:reduce)').matches;
      $('horizon').style.transform = `rotate(${(this.scene.bank || 0) * 57}deg)`; $('view').style.transform = bad > 0.35 && !still && Math.random() < 0.35 ? `translateX(${(Math.random() - 0.5) * 16 * bad}px) skewX(${(Math.random() - 0.5) * 1.6 * bad}deg)` : '';
      if (this.frame % 4 === 0) { const s = $('static'), x = s.getContext('2d'), im = this.snow || (this.snow = x.createImageData(320, 180)), d = im.data, a = still ? 0 : 16 + bad * 140, band = (t * 38 | 0) % 120; for (let y = 0, i = 0; y < 180; y++) { const tear = bad > 0.3 && Math.random() < bad * 0.10 ? 150 : 0, roll = Math.abs(y - band * 1.6) < 6 ? 26 : 0; for (let k = 0; k < 320; k++, i += 4) { const v = Math.random() * 255 | 0; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = Math.random() * a * 0.55 + (Math.random() < 0.5 ? tear : 0) + roll; } } x.putImageData(im, 0, 0); }
      if (this.frame % 8) return; const z = n => String(Math.floor(n)).padStart(2, '0'); put($('fpvrec'), `REC ${z(t / 60)}:${z(t % 60)}`); put($('fpvlink'), `RSSI ${Math.round(99 - bad * 70 - Math.random() * 3)}\n5.8G CH4\nLQ ${Math.round(100 - bad * 55)}%`); put($('fpvbat'), `${(14.2 + c.soc * 2.5).toFixed(1)}V\n${Math.round(22 + c.v * 0.5)}A\nALT ${D ? D.y.toFixed(1) : '4.0'}m`); put($('fpvspd'), `${Math.round(c.v * 3.6)} KM/H   GEAR ${c.gear || 'N'}   DST ${Math.max(0, Math.round(r.prog))}m`); $('fpvlink').classList.toggle('low', bad > 0.35);
    }
    mapPath() { const T = this.track, X = [...T.x], Z = [...T.z], a = Math.min(...X), b = Math.max(...X), c = Math.min(...Z), d = Math.max(...Z), k = 88 / Math.max(b - a, d - c); this.mp = p => [50 + ((a + b) / 2 - p.x) * k, 50 - (p.z - (c + d) / 2) * k]; $('map').innerHTML = `<path d="M${X.filter((_, i) => i % 6 === 0).map((x, i) => this.mp({ x, z: Z[i * 6] }).map(v => v.toFixed(1)).join(' ')).join('L')}Z"/>` + '<circle class="r" r="2.6"/>'.repeat(7) + '<circle class="me" r="4"/>'; this.dots = [...$('map').querySelectorAll('circle')]; }
    draw(dt, gv, bv, led) {
      const r = this.race, c = this.car; if (!r || !this.scene) return; this.frame++; this.scene.render(r, this.paused ? 0.0001 : dt, this.frame);
      led($('gleds')); put($('ggear'), c.gear || 'N'); put($('gspeed'), Math.round(c.v * 3.6)); 
      this.fpv(r, c, dt);
      const T0 = r.state === 'lights'; $('lights').hidden = !T0 || this.paused; if (T0) [...$('lights').children].forEach((l, i) => l.classList.toggle('on', i < r.lights));
      if (this.frame % 4) return; $('glap').classList.toggle('last', r.mode === 'race' && r.lap === r.laps); const race = r.mode === 'race';
      put($('gpos'), race ? 'P' + (r.state === 'done' ? r.place0 : r.place) : 'จับเวลา'); put($('gof'), race ? '/' + (r.rivals.length + 1) : ''); put($('glap'), race ? `รอบ ${r.lap}/${r.laps}` : `รอบที่ ${r.lap === 0 ? 1 : Math.max(1, Math.floor(r.prog / r.t.len) + 1)}`); put($('gtime'), time(c.lapT)); put($('gbest'), time(c.best));
      const d = $('gdelta'); put(d, c.delta === null ? '' : (c.delta < 0 ? '−' : '+') + Math.abs(c.delta).toFixed(2)); d.className = c.delta <= 0 ? 'up' : 'dn'; $('gsoc').style.transform = `scaleX(${c.spec.ers ? c.soc : 0})`;
      $('gdrs').setAttribute('aria-pressed', c.drs); $('gboost').setAttribute('aria-pressed', c.boost); $('gboost').disabled = !c.spec.ers; document.body.classList.toggle('manual', !c.auto); $('respawn').hidden = !(r.state === 'run' && (this.out || 0) > 1.6); $('gdrs').classList.toggle('dim', c.v * 3.6 < 60); $('edge').classList.toggle('boost', c.boost && c.v > 15 && !this.paused);
      const L = r.t.len, at = ((r.prog % L) + L) % L, tn = r.state === 'run' && r.level !== 'pro' && r.t.turns.find(q => { const d = (q.at - at + L) % L; return d < 60 + c.v * 2.4 || (q.apex - at + L) % L < (q.apex - q.at); }); $('turn').hidden = !tn; this.turning = !!tn;
      if (tn) { $('turn').classList.toggle('left', !tn.right); const d = (tn.apex - at + L) % L, can = Math.sqrt(tn.v ** 2 + 2 * 26 * d); $('turn').dataset.s = c.v > can ? 'hot' : c.v > can - 12 ? 'warm' : ''; put($('turnv'), Math.round(tn.v * 0.36) * 10); }
      if (race && this.frame % 16 === 0) { const s = r.rivals.slice().sort((a, b) => b.prog - a.prog), f = s.filter(x => x.prog > r.prog).pop(), b = s.find(x => x.prog <= r.prog); this.near = f ? [f.id, (f.prog - r.prog) / Math.max(20, c.v)] : b ? [b.id, (b.prog - r.prog) / Math.max(20, c.v)] : null; const g = (x, k) => x ? `<span>${x.name} ${k}${(Math.abs(x.prog - r.prog) / Math.max(20, c.v)).toFixed(1)}</span>` : ''; $('gaps').innerHTML = g(f, '−') + g(b, '+'); } else if (!race) $('gaps').textContent = '';
      const set = (el, p) => { const q = this.mp(p); el.setAttribute('cx', q[0]); el.setAttribute('cy', q[1]); }; r.rivals.forEach((x, i) => set(this.dots[i], this.track.pos(x.prog, 0))); this.dots.forEach((x, i) => { if (i < 7) x.style.display = r.rivals[i] ? '' : 'none'; }); set(this.dots[7], r);
    }
  }
  window.Game = Game;
})();
