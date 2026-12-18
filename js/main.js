/* Wires pedals, car, sound and the display together. */
{
  const $ = id => document.getElementById(id), E = window.EngineSynth.ENGINES, audio = new window.EngineAudio();
  const app = $('app'), View = window.View, Tilt = window.Tilt, inClaude = window.Link.inClaude(), link = new window.Link({ status: s => onLink(s) });
  let view = '', remote = false;
  const KEY = 'f1-cockpit', saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } })();
  const cfg = { engine: E[saved.engine] ? saved.engine : 'v6', view: window.AUDIO_VIEWS[saved.view] ? saved.view : 'onboard', mode: ['auto', 'area', 'slide', 'hold'].includes(saved.mode) ? saved.mode : 'auto', auto: saved.auto !== false, level: window.RaceCore.LEVELS[saved.level] ? saved.level : 'easy', gmode: saved.gmode === 'time' ? 'time' : 'race', cam: ['chase', 'drone'].includes(saved.cam) ? saved.cam : 'cockpit', records: Object.assign({}, saved.records), car: saved.car >= 0 && saved.car < 6 ? saved.car : 0, stars: saved.stars || 0, races: saved.races || 0, foe: saved.foe >= 0 && saved.foe < 7 ? saved.foe : 6, won: saved.won || 0, lost: saved.lost || 0, track: window.RaceCore.TRACKS[saved.track] ? saved.track : 'bay', psize: ['s', 'm', 'l'].includes(saved.psize) ? saved.psize : 'm', swap: !!saved.swap, steer: ['tilt', 'drag'].includes(saved.steer) ? saved.steer : inClaude ? 'drag' : 'tilt', sens: saved.sens >= 1 && saved.sens <= 10 ? saved.sens : 6, mix: Object.assign({}, audio.mix, saved.mix) };
  if (cfg.records.v6 && !cfg.records['bay-easy']) cfg.records['bay-easy'] = cfg.records.v6;                // older versions kept one record per engine
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* storage blocked */ } };
  Object.assign(audio.mix, cfg.mix); audio.view = cfg.view; audio.setEngine(cfg.engine);

  let msgT = 0, test = null, testT = 0, boostHeld = false;
  const say = (t, keep) => { $('msg').textContent = t; msgT = keep ? 1e9 : 2.4; };
  const car = new window.Car(E[cfg.engine], { shift: up => audio.shift(up), refuse: () => say('ลดเกียร์ไม่ได้ รอบจะเกิน'), fire: () => { audio.pop(0.8); audio.pop(0.5, 0.12); say('เครื่องติดแล้ว เหยียบคันเร่งได้เลย'); } });
  car.auto = cfg.auto;

  /* ---------- sound on / engine on ---------- */
  const unlock = () => audio.unlock().then(ok => { if (!ok) say('เบราว์เซอร์ยังบล็อกเสียง แตะหน้าจออีกครั้ง'); return ok; });
  ['pointerup', 'touchend', 'keydown'].forEach(n => window.addEventListener(n, () => { if (audio.ctx && audio.state !== 'running' && !document.hidden) audio.unlock(); }));
  const ignite = () => { unlock(); if (!car.on && !car.startT) { car.start(); say('กำลังสตาร์ท', true); } };
  const pedalDown = () => { unlock(); if (game.active || remote) return; stopTest(); if (!car.on) ignite(); };
  const gas = new window.Pedal($('gas'), { onDown: pedalDown }), brake = new window.Pedal($('brake'), { onDown: pedalDown });
  const gas2 = new window.Pedal($('ggas'), { onDown: pedalDown }), brake2 = new window.Pedal($('gbrake'), { onDown: pedalDown }), setMode = m => [gas, brake, gas2, brake2].forEach(p => { p.mode = m; }); setMode(cfg.mode);

  /* ---------- sound tests: each is a driver, given its clock ---------- */
  const N = () => car.neutral(), idle = { thr: 0, brk: 0 };
  const TESTS = [
    { id: 'beep', name: 'ลำโพงซ้าย ขวา', len: 1.1, quiet: true, begin: () => audio.beep(), run: () => idle },
    { id: 'idle', name: 'เดินเบา', len: 4, begin: N, run: () => idle },
    { id: 'blip', name: 'เบิ้ลเครื่อง', len: 5, begin: N, run: t => ({ thr: [0.2, 0.75, 1.3, 2.1].some((s, i) => t > s && t < s + (i === 3 ? 0.9 : 0.2)) ? 1 : 0, brk: 0 }) },
    { id: 'sweep', name: 'ไล่รอบช้าๆ', len: 8, begin: N, hold: t => t < 6.5 ? car.spec.idle + (car.spec.max * 0.985 - car.spec.idle) * Math.pow(t / 6.5, 1.2) : 0, run: t => ({ thr: t < 6.5 ? 0.85 : 0, brk: 0 }) },
    { id: 'pull', name: 'เร่งเกียร์ 1 ถึงสุด', len: 15, begin: () => { car.v = 0; car.gear = 1; }, run: () => ({ thr: 1, brk: 0, auto: true }) },
    { id: 'down', name: 'เบรกลดเกียร์', len: 3.4, begin: () => { car.v = 86; car.gear = car.spec.gears; car.rpm = car.wheelRpm(car.gear); }, run: t => ({ thr: t < 0.7 ? 1 : 0, brk: t < 0.7 ? 0 : 0.85, auto: true }) },
    { id: 'limit', name: 'ชนลิมิตรอบ', len: 3.2, begin: N, run: t => ({ thr: t < 2.2 ? 1 : 0, brk: 0 }) },
    { id: 'lap', name: 'วิ่งโชว์ทั้งสนาม', len: 1e9, begin: () => { car.lapOn = false; car.dist = 0; }, run: () => Object.assign(car.driver(), { auto: true }) }
  ];
  const stopTest = () => { if (!test) return; test = null; car.auto = cfg.auto; car.boost = false; drawTests(); };
  const drawTests = () => document.querySelectorAll('#tests button').forEach(b => b.setAttribute('aria-pressed', String(!!test && test.id === b.dataset.id)));
  $('tests').innerHTML = TESTS.map(t => `<button data-id="${t.id}" aria-pressed="false">${t.name}</button>`).join('');
  $('tests').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return; const t = TESTS.find(x => x.id === b.dataset.id);
    if (test === t) return stopTest(); stopTest(); await unlock();
    if (!t.quiet && !car.on) { car.on = true; car.startT = 0; car.rpm = car.spec.idle; audio.pop(0.7); }
    test = t; testT = 0; t.begin(); say(t.name); drawTests();
  });

  /* ---------- buttons ---------- */
  const pick = (id, items, get, set) => { const box = $(id), draw = () => { box.innerHTML = items.map(([k, n]) => `<button data-k="${k}" aria-pressed="${String(get()) === String(k)}">${n}</button>`).join(''); }; draw();
    box.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; set(b.dataset.k); save(); draw(); const a = box.querySelector('[aria-pressed=true]'); if (a) a.focus({ preventScroll: true }); }); return draw; };
  const useEngine = k => {
    if (k === cfg.engine) return; cfg.engine = k; stopTest(); const on = car.on; car.best = car.last = null; car.bestTrace = null; car.setEngine(E[k]); audio.setEngine(k); drawArc(); $('boost').disabled = !E[k].ers;
    if (on) { car.on = true; car.rpm = E[k].idle; } say(E[k].name);
  };
  const drawEngines = pick('engines', Object.keys(E).map(k => [k, E[k].short]), () => cfg.engine, useEngine);
  pick('views', Object.entries(window.AUDIO_VIEWS).map(([k, v]) => [k, v.name]), () => cfg.view, k => { cfg.view = k; audio.setView(k); });
  const HELP = { auto: 'แตะตรงไหนของแป้นก็ได้ แตะค้างคือเหยียบสุด เลื่อนนิ้วลงเพื่อผ่อน ถ้าเครื่องมีเซ็นเซอร์แรงกดจะใช้แรงกดจริง', area: 'กดนิ้วแรงขึ้น พื้นที่สัมผัสจะกว้างขึ้น แป้นจะจมลง ลองกดเบาแล้วกดแรงหนึ่งครั้งเพื่อให้ระบบจำระยะ', slide: 'อ่านจากตำแหน่งบนแป้น ยิ่งเลื่อนนิ้วหรือเมาส์ขึ้นสูง ยิ่งเหยียบลึก', hold: 'กดค้างนานขึ้น แป้นยิ่งจมลึก' };
  pick('modes', [['auto', 'ง่าย'], ['slide', 'ตามตำแหน่ง'], ['area', 'แรงกดจากนิ้ว'], ['hold', 'กดค้าง']], () => cfg.mode, k => { cfg.mode = k; setMode(k); $('modehelp').textContent = HELP[k]; });
  $('modehelp').textContent = HELP[cfg.mode];
  pick('boxes', [['true', 'ออโต้'], ['false', 'เปลี่ยนเอง']], () => cfg.auto, k => { cfg.auto = k === 'true'; if (!test) car.auto = cfg.auto; });
  const MIX = { master: 'เสียงรวม', engine: 'เครื่องยนต์', turbo: 'เทอร์โบ, ERS', gear: 'เกียร์หอน', wind: 'ลม, ยาง', pops: 'ท่อระเบิด' };
  $('mix').innerHTML = Object.keys(MIX).map(k => `<label for="mix-${k}">${MIX[k]}<input type="range" id="mix-${k}" min="0" max="100" value="${Math.round(cfg.mix[k] * 100)}"><output>${Math.round(cfg.mix[k] * 100)}</output></label>`).join('');
  $('mix').addEventListener('input', e => { const k = e.target.id.slice(4), v = e.target.value / 100; e.target.nextElementSibling.textContent = e.target.value; cfg.mix[k] = v; audio.setMix(k, v); save(); });

  const count = { u: 0, d: 0, r: 0, s: 0, c: 0 }, press = k => { count[k]++; };                  // button presses sent to the game screen
  const shift = d => { if (remote) return press(d > 0 ? 'u' : 'd'); stopTest(); if (!car.on) return say('สตาร์ทเครื่องก่อน'); car.shift(d); };
  $('up').onclick = () => shift(1); $('down').onclick = () => shift(-1); $('neutral').onclick = () => { if (remote) return press('c'); stopTest(); car.neutral(); };
  $('start').onclick = () => { if (remote) return press('s'); if (car.on || car.startT) { stopTest(); car.stop(); say('ดับเครื่อง'); } else ignite(); };
  $('drs').onclick = () => { if (remote) return press('r'); if (car.v * 3.6 < 60) return say('DRS เปิดได้เมื่อเร็วเกิน 60 กม./ชม.'); car.drs = !car.drs; };
  const B = $('boost'); B.disabled = !E[cfg.engine].ers;
  B.onclick = () => { boostHeld = !boostHeld; };                                              // tap on, tap off; braking also ends it
  const muteText = () => { $('mute').setAttribute('aria-pressed', String(audio.muted)); $('mute').textContent = $('gmute').textContent = audio.muted ? 'เปิดเสียง' : 'ปิดเสียง'; }, toggleMute = () => { unlock(); audio.setMuted(!audio.muted); muteText(); };
  $('mute').onclick = $('gmute').onclick = toggleMute;

  /* ---------- steering ---------- */
  const strips = [new window.Strip($('gsteer'), unlock), new window.Strip($('wsteer'), unlock)], drawSteer = [];
  const tilting = () => cfg.steer === 'tilt' && Tilt.seen, steer = () => strips[0].value + strips[1].value || (tilting() ? Tilt.value : 0);
  const layout = () => {
    app.classList.toggle('tilt', tilting()); app.classList.toggle('swap', cfg.swap); ['s', 'm', 'l'].forEach(k => app.classList.toggle('ps-' + k, cfg.psize === k));
    Tilt.range = 65 - cfg.sens * 5; strips.forEach(s => { s.reach = 170 - cfg.sens * 12; });
    $('steerhelp').textContent = cfg.steer === 'tilt' ? 'ถือเครื่องเหมือนพวงมาลัยแล้วหมุนซ้ายขวา' : 'ใช้นิ้วโป้งลากซ้ายขวา'; drawSteer.forEach(f => f());
  };
  // Asks for the motion sensor when it is wanted, and falls back to dragging when it is blocked.
  const wantTilt = async () => {
    if (cfg.steer !== 'tilt' || !View.coarse()) return layout();
    if (await Tilt.start()) return layout();
    cfg.steer = 'drag'; layout();
    const t = inClaude ? 'ลิงก์ใน Claude ใช้เซ็นเซอร์เอียงไม่ได้ ต้องเปิดผ่าน GitHub Pages ตอนนี้ใช้ลากนิ้วแทน' : 'ใช้เซ็นเซอร์เอียงไม่ได้ ถ้าเคยกดไม่อนุญาต ให้ปิดแท็บแล้วเปิดใหม่ ตอนนี้ใช้ลากนิ้วแทน';
    $('steerhelp').textContent = t; say(t);
  };
  ['steer1', 'steer2'].forEach(id => drawSteer.push(pick(id, [['tilt', 'เอียงเครื่อง'], ['drag', 'ลากนิ้ว']], () => cfg.steer, k => { cfg.steer = k; wantTilt(); })));
  pick('psize', [['s', 'เล็ก'], ['m', 'กลาง'], ['l', 'ใหญ่']], () => cfg.psize, k => { cfg.psize = k; layout(); });
  pick('pswap', [['false', 'เร่งขวา'], ['true', 'เร่งซ้าย']], () => cfg.swap, k => { cfg.swap = k === 'true'; layout(); });
  $('sensbox').innerHTML = `<label for="sens">ความไว<input type="range" id="sens" min="1" max="10" value="${cfg.sens}"><output>${cfg.sens}</output></label>`;
  $('sens').addEventListener('input', e => { cfg.sens = +e.target.value; e.target.nextElementSibling.textContent = cfg.sens; layout(); save(); });
  $('zero').onclick = $('gzero').onclick = e => { Tilt.center(); const b = e.currentTarget, t = b.textContent; b.textContent = 'ตั้งแล้ว'; setTimeout(() => { b.textContent = t; }, 1200); };
  const touchOn = () => app.classList.add('touch'); if (View.coarse()) touchOn(); window.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') touchOn(); }, true);

  /* ---------- pages: wheel, game, pair ---------- */
  const game = new window.Game({ car, audio, cfg, save, unlock, steer, boost: () => { boostHeld = !boostHeld; }, exit: v => go(v), hit: () => { hits++; } });
  const begin = $('go').onclick; $('go').onclick = async () => { unlock(); if (link.role !== 'host') await wantTilt(); Tilt.value = 0; if (tilting() && View.coarse() && View.locked === null) { autoLock = true; View.lock('current'); } begin(); };
  const LV = window.RaceCore.LEVELS, lvHelp = () => { $('lvhelp').textContent = LV[cfg.level].hint; }; lvHelp();
  pick('gmodes', [['race', 'แข่ง 3 รอบ'], ['time', 'จับเวลา']], () => cfg.gmode, k => { cfg.gmode = k; if (game.race) game.setup(); });
  pick('levels', Object.entries(LV).map(([k, v]) => [k, v.name]), () => cfg.level, k => { cfg.level = k; lvHelp(); game.drawTracks(); if (game.race) game.setup(); });
  let autoLock = false; const go = v => { history.replaceState(null, '', '#' + v); show(v); };                  // no history entry, so a swipe back cannot end a race
  const show = async v => {
    const was = view; view = v; app.dataset.view = v; $('sheet').hidden = true; document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
    if (v !== 'game' && autoLock) { autoLock = false; if (!View.full) View.unlock(); }
    if (v !== 'game' && game.active) { game.close(); audio.setView(cfg.view); }
    if (v === 'wheel' && link.role === 'host') { link.close(); hosting(); }
    if (v !== 'wheel') unlinkWheel();
    if (v === 'pair' && was !== 'pair') pairStep(link.role === 'host' ? 'hostbox' : 'roles');
    View.awake(v === 'game' || remote);
    if (v === 'game' && !game.active) {
      stopTest(); car.stop(); await game.open();
      if (game.scene && game.active) { game.scene.cam = cfg.cam; audio.setView(cfg.cam === 'cockpit' ? 'cockpit' : 'onboard'); if (link.role === 'host') $('gmsg').textContent = 'พวงมาลัยเชื่อมแล้ว กดเริ่มจากเครื่องไหนก็ได้'; }
    }
  };
  const route = () => {
    const m = /^#(wheel|game|pair)(?:-(\d{6}))?$/.exec(location.hash);
    if (m && m[2]) { show('pair'); pairStep('joinbox'); $('codein').value = m[2]; $('joinstate').textContent = 'ได้รหัสแล้ว กดปุ่มเพื่อเริ่ม'; } else show(m ? m[1] : 'game');
  };
  window.addEventListener('hashchange', route);
  $('tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { unlock(); go(b.dataset.v); } });

  /* ---------- two devices ---------- */
  const pairStep = id => ['roles', 'hostbox', 'joinbox'].forEach(k => { $(k).hidden = k !== id; }), hosting = () => app.classList.toggle('hosting', link.role === 'host' && link.up);
  const loadScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.body.append(s); });
  const WORDS = { opening: 'กำลังเตรียมการเชื่อมต่อ', waiting: 'พร้อมแล้ว รอพวงมาลัย', failed: 'เชื่อมต่อไม่ได้ เช็กอินเทอร์เน็ตแล้วลองอีกครั้ง', notfound: 'ไม่พบรหัสนี้ เช็กเลขบนจอเกมอีกครั้ง', signin: 'ในลิงก์ Claude ต้องล็อกอินบัญชีเจ้าของหน้านี้ทั้ง 2 เครื่อง หรือเล่นผ่าน GitHub Pages', slow: 'ยังไม่เจอจอเกม ให้ทั้ง 2 เครื่องต่อ Wi-Fi เดียวกัน แล้วลองใหม่', lost: 'หลุดการเชื่อมต่อ กำลังต่อใหม่', up: 'เชื่อมแล้ว' };
  let seen = null, lights = 0, hits = 0, hitSeen = null;
  const drawCode = async () => {
    $('code').textContent = link.code.slice(0, 3) + ' ' + link.code.slice(3); if (!window.qrcode) await loadScript('lib/qrcode.js');
    const q = window.qrcode(0, 'M'); q.addData(link.url); q.make(); const n = q.getModuleCount(); let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    $('qr').innerHTML = `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path d="${d}"/></svg>`;
  };
  const onLink = s => {
    const host = link.role === 'host', text = !host && s === 'waiting' ? 'กำลังหาจอเกม' : WORDS[s];
    $(host ? 'hoststate' : 'joinstate').textContent = text; $('joinbtn').disabled = !host && (s === 'opening' || s === 'waiting'); hosting(); app.classList.toggle('lost', s === 'lost');
    if (host) {
      if (s === 'opening') drawCode();
      if (s === 'up') { seen = null; if (view === 'pair') go('game'); else if (game.active) game.flash('พวงมาลัยเชื่อมแล้ว'); }
      if (s === 'lost' && game.active) game.pause(true, 'พวงมาลัยหลุดการเชื่อมต่อ กำลังรอให้กลับมา');
    } else if (s === 'up' && !remote) linkWheel(); else if (remote) $('linktext').textContent = s === 'up' ? 'เชื่อมแล้ว' : 'กำลังต่อใหม่';
  };
  const label = (id, a, b) => { $(id).children[0].textContent = a; $(id).children[1].textContent = b; };
  const linkWheel = () => {
    remote = true; stopTest(); car.stop(); car.reset(); audio.setMuted(true); muteText(); app.classList.add('remote'); label('neutral', 'CAM', 'กล้อง'); label('start', 'START', 'เริ่ม, พัก');
    history.replaceState(null, '', '#wheel'); show('wheel'); layout();
  };
  const unlinkWheel = () => {
    if (!remote) return; remote = false; link.close(); app.classList.remove('remote', 'lost', 'onrace'); $('pflash').className = ''; $('drs').classList.remove('hint'); car.stop(); car.reset(); car.best = null; lights = 0; audio.setMuted(false); muteText(); label('neutral', 'N', 'เกียร์ว่าง'); $('joinbtn').disabled = false;
  };
  $('ashost').onclick = () => { unlock(); pairStep('hostbox'); link.open('host'); };
  $('aswheel').onclick = () => { pairStep('joinbox'); $('joinstate').textContent = ''; $('codein').focus(); };
  $('joinbox').onsubmit = async e => {
    e.preventDefault(); const code = $('codein').value.replace(/\D/g, ''); if (code.length !== 6) { $('joinstate').textContent = 'รหัสต้องมี 6 หลัก'; return; }
    $('codein').blur(); unlock(); await wantTilt(); link.open('wheel', code);
  };
  document.querySelectorAll('[data-back]').forEach(b => { b.onclick = () => { link.close(); hosting(); $('joinbtn').disabled = false; pairStep('roles'); history.replaceState(null, '', '#pair'); }; });
  $('unlink').onclick = () => { const b = $('unlink'); if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'กดอีกครั้ง'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'เลิกเชื่อม'; }, 2500); return; } unlinkWheel(); go('pair'); };

  const num = (v, a, b) => typeof v === 'number' && isFinite(v) ? Math.min(b, Math.max(a, v)) : 0;       // the other device is only trusted with numbers in range
  const round = (v, k) => Math.round(v * k) / k;
  // Game screen: take pedals, steering and button presses from the wheel.
  const fromWheel = () => {
    const d = link.data, n = d && d.n; if (!d) { game.extra = 0; return { g: 0, b: 0, x: false }; }
    if (n && typeof n === 'object') {
      const now = {}; ['u', 'd', 'r', 's', 'c'].forEach(k => { now[k] = num(n[k], 0, 1e6); });
      if (seen) { const hit = k => now[k] > seen[k]; if (hit('s')) game.press(); if (hit('u')) car.shift(1); if (hit('d')) car.shift(-1); if (hit('r')) $('gdrs').click(); if (hit('c') && game.scene) game.camera(); } seen = now;
    }
    game.extra = num(d.s, -1, 1); return { g: num(d.g, 0, 1), b: num(d.b, 0, 1), x: d.x === 1 };
  };
  const toWheel = () => {
    const R = game.active && game.race; link.send({ e: cfg.engine, r: Math.round(car.rpm), v: round(car.v, 10), k: car.gear, c: round(car.soc, 100), l: round(car.lapT, 100), t: car.best ? round(car.best, 100) : 0, d: car.delta === null ? null : round(car.delta, 100), D: +car.drs, X: +!!car.boost,
      G: round(car.g, 10), T: car.tyres.map(Math.round), o: +car.on, w: round(car.load, 50), L: R ? R.lights : 0, S: !R ? 'menu' : game.paused ? 'pause' : R.state, P: R ? (R.state === 'done' ? R.place0 : R.place) : 0, N: R ? R.lap : 0, R: R && R.mode === 'race' ? R.rivals.length + 1 : 0, H: hits, V: game.note || null, A: game.near || null, Y: +!!(game.drsReady && R && R.state === 'run') });
  };
  const FOES = ['KAI', 'MIRA', 'JUNO', 'OTTO', 'LEO', 'NOVA', 'REX']; let noteSeen = null, hitAt = 0, hitN = null; const hitNow = h => { if (hitN !== null && h > hitN) hitAt = performance.now(); hitN = h; return performance.now() - hitAt < 220 && hitAt > 0; };
  // Wheel: show what the game screen sends.
  const fromGame = () => {
    const d = link.data; if (!d || !E[d.e]) return; if (d.e !== cfg.engine) { useEngine(d.e); drawEngines(); }
    const ease = (a, b) => a + (b - a) * 0.45; car.rpm = ease(car.rpm, num(d.r, 0, 22000)); car.v = ease(car.v, num(d.v, 0, 120)); car.load = num(d.w, 0, 1); car.gear = Math.round(num(d.k, 0, 8)); car.soc = num(d.c, 0, 1); car.lapT = num(d.l, 0, 1e5); car.best = d.t ? num(d.t, 0, 1e5) : null;
    car.delta = typeof d.d === 'number' ? num(d.d, -999, 999) : null; car.drs = d.D === 1; car.boost = d.X === 1; car.g = num(d.G, -9, 9); if (Array.isArray(d.T)) car.tyres = car.tyres.map((t, i) => num(d.T[i], 0, 300)); car.on = d.o === 1; lights = num(d.L, 0, 5);
    const h = num(d.H, 0, 1e9); if (hitSeen !== null && h > hitSeen && navigator.vibrate) navigator.vibrate(60); hitSeen = h;
    const go = ['run', 'lights', 'done'].includes(d.S); app.classList.toggle('onrace', go); app.classList.toggle('man2', !cfg.auto); const pf = $('pflash'); pf.className = hitNow(h) ? 'hit' : car.rpm > car.spec.max * 0.955 && d.S === 'run' ? 'shift' : d.Y === 1 ? 'drs' : ''; $('drs').classList.toggle('hint', d.Y === 1);
    if (d.V && d.V.n !== noteSeen) { const first = noteSeen === null; noteSeen = d.V.n; if (!first && typeof d.V.t === 'string') { const q = $('pnote'); q.textContent = d.V.t.slice(0, 60); q.className = ['good', 'bad', 'last'].includes(d.V.c) ? d.V.c : ''; void q.offsetWidth; q.classList.add('show'); } }
    const of = num(d.R, 0, 20), p = num(d.P, 0, 20); put($('msg'), d.S === 'run' ? (of ? `P${p}/${of}  รอบ ${num(d.N, 0, 99)}${Array.isArray(d.A) && FOES[d.A[0]] ? `  ${FOES[d.A[0]]} ${d.A[1] > 0 ? 'นำ' : 'ตาม'} ${Math.abs(num(d.A[1], -999, 999)).toFixed(1)} วิ` : ''}` : 'จับเวลา') : d.S === 'lights' ? 'เตรียมตัว รอไฟแดงดับ' : d.S === 'pause' ? 'พักอยู่ กด START เพื่อเล่นต่อ' : d.S === 'done' ? (of ? `จบการแข่ง อันดับ ${p}` : 'จบแล้ว') : 'กด START เพื่อเริ่มแข่ง');
  };

  /* ---------- screen: full, lock, settings ---------- */
  const screenText = () => {
    ['full', 'mfull'].forEach(i => { $(i).setAttribute('aria-pressed', String(View.full)); $(i).textContent = View.full ? 'ย่อจอ' : 'เต็มจอ'; });
    $('lock').setAttribute('aria-pressed', String(View.locked !== null)); $('lock').textContent = View.locked !== null ? 'ปลดล็อก' : 'ล็อกแนวนอน';
  };
  View.onchange = screenText; View.apply(); screenText();
  $('full').onclick = $('mfull').onclick = async () => {
    const on = !View.full, ok = await View.toggleFull(); if (!on || ok) return;
    const t = inClaude ? 'เบราว์เซอร์นี้ซ่อนแถบไม่ได้ แต่ล็อกแนวจอให้แล้ว' : 'ล็อกแนวจอแล้ว อยากได้เต็มจอจริงบน iPhone ให้กดแชร์ แล้วเลือกเพิ่มไปยังหน้าจอโฮม'; say(t); msgT = 7; $('gmsg').textContent = t;
  };
  $('lock').onclick = () => View.toggleLock();
  $('set').onclick = $('mset').onclick = () => { $('sheet').hidden = false; $('sheet').scrollTop = 0; }; $('setx').onclick = () => { $('sheet').hidden = true; };
  layout();

  let keySteer = 0; const TURN = { KeyA: -1, ArrowLeft: -1, KeyD: 1, ArrowRight: 1 }, held = { KeyW: gas, ArrowUp: gas, KeyS: brake, ArrowDown: brake };
  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || /^(range|text)$/.test(e.target.type)) return; if (remote && TURN[e.code]) { keySteer = TURN[e.code]; return e.preventDefault(); } if (game.key(e, true)) return e.preventDefault(); const p = held[e.code];
    if (p) { e.preventDefault(); if (!p.key) { p.key = true; pedalDown(); } return; } if (e.repeat) return;
    if (e.code === 'KeyE') shift(1); else if (e.code === 'KeyQ') shift(-1); else if (e.code === 'KeyN') { if (!game.active) $('neutral').click(); } else if (e.code === 'KeyM') toggleMute();
    else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') boostHeld = true; else if (e.code === 'Enter' && !game.active && e.target.tagName !== 'BUTTON') $('start').click();
  });
  window.addEventListener('keyup', e => { if (TURN[e.code]) keySteer = 0; game.key(e, false); if (held[e.code]) held[e.code].key = false; if (e.code.startsWith('Shift')) boostHeld = false; });
  window.addEventListener('blur', () => { boostHeld = false; });
  document.addEventListener('visibilitychange', () => { if (audio.ctx) document.hidden ? audio.ctx.suspend() : audio.ctx.resume().catch(() => {}); });

  const was = {};
  const gamepad = () => {
    let p = null; try { p = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(g => g && g.connected); } catch (e) { return; }
    if (!p) { gas.pad = brake.pad = game.pad = 0; return; } const ax = p.axes[0] || 0; game.pad = Math.abs(ax) < 0.08 ? 0 : Math.sign(ax) * Math.pow((Math.abs(ax) - 0.08) / 0.92, 1.5); const v = i => p.buttons[i] ? p.buttons[i].value : 0;
    gas.pad = v(7); brake.pad = v(6); if (test && (gas.pad > 0.1 || brake.pad > 0.1)) stopTest();
    const hit = (i, f) => { const d = v(i) > 0.5; if (d && !was[i]) f(); was[i] = d; };
    hit(5, () => shift(1)); hit(4, () => shift(-1)); hit(9, () => game.active ? (!$('menu').hidden && !game.paused ? $('go').click() : game.pause(!game.paused)) : $('start').click()); hit(3, () => $(game.active ? 'gdrs' : 'drs').click()); hit(2, () => game.active && game.scene && game.camera()); const b = v(0) > 0.5; if (b !== was.b) { boostHeld = b; was.b = b; }
  };

  /* ---------- display ---------- */
  const LED = ['#19e27a', '#19e27a', '#19e27a', '#19e27a', '#19e27a', '#ff2b3a', '#ff2b3a', '#ff2b3a', '#ff2b3a', '#ff2b3a', '#3f7bff', '#3f7bff', '#3f7bff', '#3f7bff', '#3f7bff'];
  $('leds').innerHTML = LED.map(c => `<i style="--c:${c}"></i>`).join(''); const leds = [...$('leds').children]; $('gleds').innerHTML = $('leds').innerHTML; const gleds = [...$('gleds').children];
  const D = 'M46 206 Q500 -86 954 206'; let fill;
  const drawArc = () => {
    const e = E[cfg.engine], top = e.scale, svg = $('arc');
    svg.innerHTML = `<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="40" x2="960"><stop offset="0" stop-color="#005f58"/><stop offset=".55" stop-color="#00d7c3"/><stop offset=".8" stop-color="#f3f7f7"/><stop offset=".9" stop-color="#ff2b3a"/></linearGradient></defs>
      <path id="base" d="${D}" fill="none" stroke="#1b2224" stroke-width="38"/><path id="rfill" d="${D}" fill="none" stroke="url(#g)" stroke-width="38" pathLength="1000" stroke-dasharray="0 2000"/>`;
    const path = svg.querySelector('#base'), len = path.getTotalLength(); let s = '';
    for (let k = 0; k <= top; k++) {
      const at = len * k / top, p = path.getPointAtLength(at), a = path.getPointAtLength(Math.max(0, at - 1)), b = path.getPointAtLength(Math.min(len, at + 1)), l = Math.hypot(b.x - a.x, b.y - a.y), nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l;
      const red = k * 1000 >= e.max * 0.95; s += `<path d="M${p.x - nx * 19} ${p.y - ny * 19}L${p.x + nx * 19} ${p.y + ny * 19}" stroke="#000" stroke-width="5"/>`;
      if (k % (top > 15 ? 4 : 2) === 0 && k > 0 && k < top) s += `<text x="${p.x + nx * 46}" y="${p.y + ny * 46 + 12}"${red ? ' style="fill:#ff2b3a"' : ''}>${k}</text>`;
    }
    svg.insertAdjacentHTML('beforeend', s); fill = svg.querySelector('#rfill');
  };
  drawArc();
  const time = t => t === null ? '-:--.-' : Math.floor(t / 60) + ':' + (t % 60).toFixed(1).padStart(4, '0');
  const put = (el, v) => { if (el.textContent !== v) el.textContent = v; };
  const tyres = [...document.querySelectorAll('.tyres output')], SRC = { idle: 'แตะค้าง เหยียบสุด', easy: 'เลื่อนลงเพื่อผ่อน', force: 'อ่านจากแรงกดจริง', area: 'อ่านจากพื้นที่นิ้ว', slide: 'เลื่อนขึ้นเพื่อเหยียบลึก', hold: 'กดค้างเพื่อเหยียบลึก', key: 'คีย์บอร์ด', pad: 'ไกจอยเกม' };
  const hist = new Float32Array(480); let hi = 0;
  const fit = c => { const r = Math.min(2, devicePixelRatio || 1), w = Math.round(c.clientWidth * r), h = Math.round(c.clientHeight * r); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const x = c.getContext('2d'); x.clearRect(0, 0, w, h); x.lineJoin = 'round'; return [x, w, h, r]; };
  const pedalView = (el, v, name) => { el.style.setProperty('--d', v.toFixed(3)); put(el.querySelector('output'), Math.round(v * 100) + '%'); el.setAttribute('aria-valuenow', Math.round(v * 100)); };

  let frame = 0, scopeOn = true; new IntersectionObserver(x => { scopeOn = x[0].isIntersecting; }).observe($('scope'));
  const draw = (gv, bv, now) => {
    const e = car.spec, x = car.rpm / e.max, flash = x > 0.975 && (now % 110) < 55;
    if (remote && lights) leds.forEach((l, i) => l.classList.toggle('on', i < lights * 3)); else leds.forEach((l, i) => l.classList.toggle('on', car.on && (x > 0.975 ? flash : x > 0.70 + i * 0.0175)));
    fill.setAttribute('stroke-dasharray', `${Math.min(1000, car.rpm / e.scale)} 2000`);
    put($('gear'), car.gear ? String(car.gear) : 'N'); $('gear').classList.toggle('hot', x > 0.93);
    put($('speed'), String(Math.round(car.v * 3.6))); put($('rpm'), String(Math.round(car.rpm / 50) * 50));
    put($('lap'), time(car.lapT)); put($('best'), time(car.best)); const d = $('delta');
    put(d, car.delta === null ? '-.---' : (car.delta < 0 ? '−' : '+') + Math.abs(car.delta).toFixed(2)); d.className = car.delta === null ? '' : car.delta <= 0 ? 'up' : 'dn';
    put($('soc'), e.ers ? Math.round(car.soc * 100) + '%' : 'ไม่มี'); $('socbar').style.transform = `scaleX(${e.ers ? car.soc : 0})`;
    put($('gforce'), Math.abs(car.g).toFixed(1));
    tyres.forEach((t, i) => { const c = car.tyres[i]; put(t, Math.round(c) + '°'); t.style.background = c < 85 ? '#6ea0ff' : c < 112 ? '#00d7c3' : c < 125 ? '#ffffff' : '#ff6a74'; });
    $('drs').setAttribute('aria-pressed', String(car.drs)); B.setAttribute('aria-pressed', String(car.boost || (remote && boostHeld)));
    if (!remote) put($('start').firstElementChild, car.on || car.startT ? 'STOP' : 'START'), put($('start').lastElementChild, car.on || car.startT ? 'ดับเครื่อง' : 'สตาร์ท');
    pedalView($('gas'), gv); pedalView($('brake'), bv); put($('source'), test ? 'กำลังเล่นเดโม เหยียบเพื่อขับเอง' : SRC[gas.source]);
    if (frame % 2 === 0) {
      hist[hi * 2] = gv; hist[hi * 2 + 1] = bv; hi = (hi + 1) % 240; const [c, w, h, r] = fit($('trace'));
      [['#00d7c3', 0], ['#ff2b3a', 1]].forEach(([col, o]) => { c.beginPath(); for (let i = 0; i < 240; i++) { const v = hist[((hi + i) % 240) * 2 + o]; c.lineTo(i / 239 * w, h - 3 - v * (h - 6)); } c.strokeStyle = col; c.lineWidth = 2 * r; c.stroke(); });
    }
    if (scopeOn && !$('sheet').hidden && frame % 2 === 1) {
      const [c, w, h, r] = fit($('scope')); let level = 0;
      if (audio.analyser) {
        const A = audio.analyser, n = A.frequencyBinCount, f = new Uint8Array(n), t = new Float32Array(A.fftSize); A.getByteFrequencyData(f); A.getFloatTimeDomainData(t);
        const hz = audio.ctx.sampleRate / A.fftSize, bars = Math.floor(w / (9 * r)); c.fillStyle = '#00756c';
        for (let i = 0; i < bars; i++) { const a = 60 * Math.pow(250, i / bars), b = 60 * Math.pow(250, (i + 1) / bars); let m = 0; for (let j = Math.floor(a / hz); j <= b / hz && j < n; j++) m = Math.max(m, f[j]); const y = m / 255 * h * 0.92; c.fillRect(i * w / bars, h - y, w / bars - 2 * r, y); }
        c.beginPath(); for (let i = 0; i < 1024; i++) { level = Math.max(level, Math.abs(t[i])); c.lineTo(i / 1023 * w, h / 2 - t[i] * h * 0.46); } c.strokeStyle = '#f3f7f7'; c.lineWidth = 1.6 * r; c.stroke();
      } else { c.beginPath(); c.moveTo(0, h / 2); c.lineTo(w, h / 2); c.strokeStyle = '#00756c'; c.lineWidth = 2 * r; c.stroke(); }
      if (audio.ctx && frame % 15 === 0) put($('audiostate'), audio.state !== 'running' ? 'เบราว์เซอร์พักเสียงไว้ แตะหน้าจอเพื่อเปิด' : audio.muted ? 'ปิดเสียงอยู่' : level > 0.004 ? 'มีสัญญาณเสียงออก ถ้าไม่ได้ยิน เช็กโหมดเงียบและระดับเสียงเครื่อง' : 'ระบบเสียงพร้อม');
    }
  };

  let last = performance.now();
  const tick = now => {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now; frame++;
    gamepad(); const g1 = gas.step(dt), b1 = brake.step(dt), g2 = gas2.step(dt), b2 = brake2.step(dt); if (boostHeld && Math.max(b1, b2) > 0.1) boostHeld = false;
    if (game.active) {
      const w = link.role === 'host' ? fromWheel() : { g: 0, b: 0, x: false }; if (link.role !== 'host') game.extra = 0;
      const gv = Math.max(g1, g2, w.g), bv = Math.max(b1, b2, w.b), live = game.race && !game.paused && game.race.state !== 'menu'; car.auto = cfg.auto || !!(game.race && game.race.auto);
      car.boost = (boostHeld || w.x) && car.spec.ers && car.soc > 0.02; game.step(dt, gv, bv); game.sound(); strips[0].show(steer()); if (link.role === 'host' && frame % 2 === 0) toWheel();
      audio.update({ rpm: car.rpm, load: car.load, speed: live ? car.v : 0, running: car.on && live, starting: false, cut: car.cut, spool: car.spool, boost: car.boost, harvest: car.harvest, overrun: live ? car.overrun : 0, slip: live ? car.slip : 0, gear: car.gear });
      const x = car.rpm / car.spec.max, fl = (now % 110) < 55; game.draw(dt, gv, bv, () => gleds.forEach((l, i) => l.classList.toggle('on', car.on && (x > 0.975 ? fl : x > 0.70 + i * 0.0175)))); pedalView($('ggas'), gv); pedalView($('gbrake'), bv);
      return requestAnimationFrame(tick);
    }
    if (link.role === 'host' && frame % 6 === 0) toWheel();
    if (remote) {
      const s = Math.max(-1, Math.min(1, steer() + game.pad + keySteer)); if (frame % 2 === 0) link.send({ s: round(s, 1000), g: round(g1, 100), b: round(b1, 100), x: boostHeld ? 1 : 0, n: count });
      fromGame(); strips[1].show(s); if (frame % 30 === 0 && link.up) put($('linktext'), `เชื่อมแล้ว ${Math.round(link.ms || 0)} ms`);
      audio.update({ rpm: car.rpm, load: car.load, speed: car.v, running: car.on, starting: false, cut: false, spool: car.load * car.rpm / car.spec.max, boost: car.boost, harvest: b1, overrun: 0, slip: 0, gear: car.gear });
      draw(g1, b1, now); return requestAnimationFrame(tick);
    }
    let gv = g1, bv = b1, inp = { thr: gv, brk: bv, launch: gv > 0.03 && cfg.auto };
    if (test) { testT += dt; if (testT > test.len) stopTest(); else { inp = test.run(testT); car.auto = !!inp.auto; gv = inp.thr; bv = inp.brk; } }
    if (!test) car.boost = boostHeld && car.spec.ers && car.soc > 0.02;
    const n = Math.ceil(dt / 0.004); for (let i = 0; i < n; i++) car.step(dt / n, inp);
    if (test && test.hold) { const r = test.hold(testT); if (r) car.rpm = r; }
    audio.update({ rpm: car.rpm, load: car.load, speed: car.v, running: car.on, starting: !!car.startT, cut: car.cut, spool: car.spool, boost: car.boost, harvest: car.harvest, overrun: car.overrun, slip: car.slip, gear: car.gear });
    if ((msgT -= dt) < 0 && msgT > -1) put($('msg'), car.on ? (test ? test.name : E[cfg.engine].name) : 'กดสตาร์ทเพื่อเปิดเสียง'), msgT = -2;
    draw(gv, bv, now); requestAnimationFrame(tick);
  };
  route(); requestAnimationFrame(tick);
  window.f1 = { link, cfg, steer, go, game, car, audio, gas, brake };
}
