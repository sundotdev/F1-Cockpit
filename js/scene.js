/* Draws the track screen with three.js. Every model and texture is generated here. */
(function () {
  'use strict';
  const { HALF, RUNOFF } = window.RaceCore, WHEEL_R = 0.34;
  const rand = (s => () => { s = (s * 16807) % 2147483647; return s / 2147483647; })(4242);

  function tex(w, h, draw, rx, ry) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; if (rx) t.repeat.set(rx, ry); t.anisotropy = 8; return t;
  }
  const speckle = (c, w, h, n, cols) => { for (let i = 0; i < n; i++) { c.fillStyle = cols[i % cols.length]; c.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2); } };

  // Collects flat-shaded, coloured triangles into one mesh.
  class Bag {
    constructor() { this.p = []; this.c = []; }
    quad(a, b, c, d, col) { const k = new THREE.Color(col).convertSRGBToLinear(); for (const v of [a, b, c, a, c, d]) { this.p.push(v[0], v[1], v[2]); this.c.push(k.r, k.g, k.b); } }
    box(x, y, z, w, h, d, col) { this.loft([[z - d / 2, w, y - h / 2, y + h / 2, 0, x], [z + d / 2, w, y - h / 2, y + h / 2, 0, x]], () => col); }
    // sections: [z, width, yBottom, yTop, chamfer, x]
    loft(S, colour) {
      const ring = ([z, w, b, t, ch, x]) => { const a = w / 2, k = Math.min(ch || 0, a * 0.9, (t - b) * 0.45), X = x || 0; return [[X - a, b, z], [X - a, t - k, z], [X - a + k, t, z], [X + a - k, t, z], [X + a, t - k, z], [X + a, b, z]]; };
      const R = S.map(ring); for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < 6; j++) { const n = (j + 1) % 6; this.quad(R[i][j], R[i + 1][j], R[i + 1][n], R[i][n], colour(j, i)); }
      for (const [r, f] of [[R[0], 1], [R[R.length - 1], -1]]) { const c = colour(2, 0); const q = (a, b, d, e) => f > 0 ? this.quad(a, b, d, e, c) : this.quad(e, d, b, a, c); q(r[0], r[1], r[4], r[5]); q(r[1], r[2], r[3], r[4]); }
    }
    mesh(mat) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.computeVertexNormals(); return new THREE.Mesh(g, mat || paint); }
  }
  let paint, rubber, wheelGeo, rimGeo, rimMat;

  // An open-wheel car of our own design, nose towards +z.
  function makeCar(body, accent, own) {
    const g = new THREE.Group(), b = new Bag(), dark = '#14181a';
    b.loft([[-2.3, 1.1, 0.06, 0.12], [-0.6, 1.5, 0.05, 0.11], [1.0, 1.25, 0.05, 0.10], [1.5, 0.5, 0.05, 0.1]], () => dark);                        // floor
    b.loft([[0.62, 0.66, 0.12, 0.62, 0.08], [1.3, 0.50, 0.15, 0.56, 0.09], [2.1, 0.32, 0.17, 0.42, 0.08], [2.75, 0.22, 0.15, 0.28, 0.05]], j => j === 2 ? accent : body);  // nose
    b.loft([[-0.55, 0.74, 0.1, own ? 0.36 : 0.58, 0.05], [0.62, 0.70, 0.1, own ? 0.36 : 0.60, 0.06]], j => j === 2 || own ? dark : body);                                              // tub
    for (const s of [-1, 1]) {
      b.loft([[-1.75, 0.30, 0.1, 0.30, 0.06, s * 0.28], [-0.9, 0.58, 0.1, 0.46, 0.1, s * 0.50], [0.05, 0.54, 0.16, 0.56, 0.08, s * 0.60], [0.22, 0.46, 0.22, 0.54, 0.06, s * 0.60]], (j, i) => i === 1 && (j === 1 || j === 3) ? accent : body);  // sidepods
      b.box(s * 0.36, 0.60, 0.1, 0.05, 0.08, 1.1, dark);                                                                                        // cockpit edge
      b.box(s * 0.92, 0.20, 2.62, 0.03, 0.24, 0.62, accent); b.box(s * 0.50, 0.62, -2.25, 0.03, 0.72, 0.5, body);                                   // wing ends
      b.box(s * 0.50, 0.40, 1.72, 0.55, 0.03, 0.06, dark); b.box(s * 0.50, 0.26, 1.60, 0.55, 0.03, 0.06, dark); b.box(s * 0.52, 0.36, -1.7, 0.5, 0.04, 0.07, dark);
      b.box(s * 0.66, 0.72, 1.0, 0.17, 0.075, 0.05, body); b.box(s * 0.66, 0.72, 0.972, 0.145, 0.052, 0.01, '#8fb4b8'); b.box(s * 0.49, 0.66, 1.0, 0.2, 0.014, 0.03, dark);                                     // mirrors
    }
    if (!own) b.loft([[-2.1, 0.12, 0.3, 0.50, 0.04], [-1.2, 0.36, 0.3, 0.80, 0.12], [-0.62, 0.34, 0.5, 0.98, 0.12], [-0.5, 0.26, 0.6, 0.96, 0.1]], j => j === 2 ? accent : body);      // engine cover
    b.loft([[2.35, 1.84, 0.10, 0.13], [2.9, 1.84, 0.08, 0.11]], () => dark); b.loft([[2.3, 1.80, 0.19, 0.215], [2.6, 1.80, 0.14, 0.165]], () => body);      // front wing
    b.loft([[-2.45, 1.0, 0.93, 0.96], [-2.1, 1.0, 0.86, 0.89]], () => accent); b.box(0, 0.5, -2.3, 0.05, 0.75, 0.2, dark);
    if (!own) { b.box(0, 0.72, -0.12, 0.26, 0.25, 0.28, accent); b.box(0, 0.75, 0.03, 0.22, 0.09, 0.04, '#050607'); b.box(0, 0.80, 0.42, 0.04, 0.34, 0.06, dark); b.box(-0.3, 0.95, 0.05, 0.05, 0.05, 0.8, dark); b.box(0.3, 0.95, 0.05, 0.05, 0.05, 0.8, dark); b.box(0, 0.95, 0.45, 0.62, 0.05, 0.05, dark); }
    g.add(b.mesh());
    const wheels = []; for (const [x, z, w] of [[-0.82, 1.72, 0.32], [0.82, 1.72, 0.32], [-0.80, -1.72, 0.40], [0.80, -1.72, 0.40]]) {
      const hub = new THREE.Group(), spin = new THREE.Group(), t = new THREE.Mesh(wheelGeo, rubber), r = new THREE.Mesh(rimGeo, rimMat); t.scale.set(w, 1, 1); r.scale.set(w * 1.02, 1, 1); spin.add(t, r); hub.add(spin); hub.position.set(x, WHEEL_R, z); hub.spin = spin; g.add(hub); wheels.push(hub);
    }
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 6), new THREE.MeshBasicMaterial({ map: tex(64, 128, (c, w, h) => { const q = c.createRadialGradient(32, 32, 8, 32, 32, 32); q.addColorStop(0, 'rgba(0,0,0,.75)'); q.addColorStop(1, 'rgba(0,0,0,0)'); c.scale(1, 2); c.fillStyle = q; c.fillRect(0, 0, w, 64); }), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.03; g.add(sh);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.03), new THREE.MeshBasicMaterial({ color: '#3a0004' })); lamp.position.set(0, 0.36, -2.42); g.add(lamp);
    g.wheels = wheels; g.lamp = lamp; return g;
  }

  class Scene {
    constructor(canvas, track) {
      this.canvas = canvas; this.t = track; this.cam = 'cockpit'; this.shake = 0; this.lean = 0; this.fov = 70;
      const R = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); R.outputEncoding = THREE.sRGBEncoding; this.ratio = Math.min(2, window.devicePixelRatio || 1); R.setPixelRatio(this.ratio);
      const S = this.s = new THREE.Scene(); S.fog = new THREE.Fog('#d9b79a', 260, 1500); this.c = new THREE.PerspectiveCamera(70, 1, 0.12, 3600);
      S.add(new THREE.HemisphereLight('#cfe9ff', '#4d5a3c', 0.85)); const sun = new THREE.DirectionalLight('#ffd9a8', 1.15); sun.position.set(-600, 420, 500); S.add(sun);
      paint = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }); rubber = new THREE.MeshLambertMaterial({ color: '#17191a' }); rimMat = new THREE.MeshLambertMaterial({ map: tex(64, 64, (c, w) => { c.fillStyle = '#20282a'; c.fillRect(0, 0, w, w); c.translate(32, 32); c.fillStyle = '#9fb0b3'; for (let i = 0; i < 7; i++) { c.rotate(Math.PI * 2 / 7); c.fillRect(-2, 4, 4, 22); } c.strokeStyle = '#00d7c3'; c.lineWidth = 4; c.beginPath(); c.arc(0, 0, 28, 0, 7); c.stroke(); }) });
      wheelGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 1, 26, 1, true); wheelGeo.rotateZ(Math.PI / 2); rimGeo = new THREE.BufferGeometry(); { const a = new THREE.CircleGeometry(WHEEL_R, 26); const p = [], u = [], n = []; const P = a.attributes.position, U = a.attributes.uv, I = a.index.array; for (const s of [1, -1]) for (let i = 0; i < I.length; i++) { const k = I[s > 0 ? i : I.length - 1 - i]; p.push(s * 0.5, P.getY(k), -P.getX(k)); u.push(U.getX(k), U.getY(k)); n.push(s, 0, 0); } rimGeo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); rimGeo.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); rimGeo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); }
      this.sky(); this.ground(); this.road(); this.props(); this.cars(); this.guide();
    }

    sky() {
      const g = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 20), new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, depthWrite: false, map: tex(1024, 512, (c, w, h) => {
        const q = c.createLinearGradient(0, 0, 0, h * 0.52); [[0, '#12495a'], [0.45, '#3f8c95'], [0.72, '#a8bfae'], [0.9, '#f0c48f'], [1, '#e3b48e']].forEach(([p, k]) => q.addColorStop(p, k)); c.fillStyle = q; c.fillRect(0, 0, w, h);
        const sun = c.createRadialGradient(330, 226, 2, 330, 226, 130); sun.addColorStop(0, '#fffdf0'); sun.addColorStop(0.09, '#fff0c8'); sun.addColorStop(0.2, 'rgba(255,221,160,.55)'); sun.addColorStop(1, 'rgba(255,214,160,0)'); c.fillStyle = sun; c.fillRect(150, 60, 360, 220);
        for (let i = 0; i < 46; i++) { const x = rand() * w, y = 60 + rand() * 135, l = 50 + rand() * 130; c.fillStyle = `rgba(255,${226 + rand() * 25 | 0},${200 + rand() * 30 | 0},${0.06 + rand() * 0.12})`; for (let k = 0; k < 5; k++) { c.beginPath(); c.ellipse(x + (rand() - 0.5) * l, y + (rand() - 0.5) * 8, l * (0.3 + rand() * 0.3), 3 + rand() * 5, 0, 0, 7); c.fill(); } }
      }) })); g.renderOrder = -1; this.skyMesh = g; this.s.add(g);
      const b = new Bag(), N = 72; for (const [r, hgt, col] of [[2300, 250, '#9fa79a'], [1750, 130, '#6f8a74']]) { const H = Array.from({ length: N }, (_, i) => hgt * (0.35 + 0.65 * Math.abs(Math.sin(i * 0.7) * Math.cos(i * 0.23 + r)))); for (let i = 0; i < N; i++) { const p = (k, y) => { const a = k / N * Math.PI * 2; return [Math.sin(a) * r - 470, y, Math.cos(a) * r + 180]; }; b.quad(p(i, -20), p(i + 1, -20), p(i + 1, H[(i + 1) % N]), p(i, H[i]), col); } }
      this.s.add(b.mesh(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false })));
    }
    ground() {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshLambertMaterial({ map: tex(256, 256, (c, w, h) => { c.fillStyle = '#5c7d3f'; c.fillRect(0, 0, w, h); c.fillStyle = '#527238'; c.fillRect(0, 0, w / 2, h); speckle(c, w, h, 2600, ['#6b8d4b', '#4a6833', '#7a9455']); }, 260, 260) })); m.rotation.x = -Math.PI / 2; m.position.set(-470, -0.06, 180); this.s.add(m);
    }
    // Strip that follows the track between two sideways offsets.
    strip(o1, o2, y1, y2, uv, mat) {
      const T = this.t, p = [], u = [], ix = []; for (let i = 0; i <= T.n; i++) { const a = T.at(i, o1), b = T.at(i, o2); p.push(a.x, y1, a.z, b.x, y2, b.z); const v = i * T.ds / uv; u.push(0, v, 1, v); if (i < T.n) { const k = i * 2; ix.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(ix); g.computeVertexNormals(); const m = new THREE.Mesh(g, mat); this.s.add(m); return m;
    }
    road() {
      const T = this.t, D = THREE.DoubleSide, L = o => new THREE.MeshLambertMaterial(Object.assign({ side: D }, o));
      this.strip(-HALF, HALF, 0, 0, 16, L({ map: tex(512, 512, (c, w, h) => { c.fillStyle = '#4b4f52'; c.fillRect(0, 0, w, h); speckle(c, w, h, 9000, ['#54585b', '#43474a', '#5d6163', '#3d4144']); const q = c.createLinearGradient(0, 0, w, 0); [[0.1, 0], [0.32, 0.30], [0.5, 0.12], [0.68, 0.30], [0.9, 0]].forEach(([p, a]) => q.addColorStop(p, `rgba(20,22,24,${a})`)); c.fillStyle = q; c.fillRect(0, 0, w, h); c.fillStyle = '#eef1f0'; c.fillRect(4, 0, 9, h); c.fillRect(w - 13, 0, 9, h); }) }));
      for (const s of [-1, 1]) {
        const wall = HALF + RUNOFF;
        this.strip(s * wall, s * wall, 0, 1.0, 24, L({ map: tex(512, 64, (c, w, h) => { c.fillStyle = '#c9d1d3'; c.fillRect(0, 0, w, h); c.fillStyle = '#9aa5a8'; for (let i = 0; i < 3; i++) c.fillRect(0, 12 + i * 18, w, 4); }) }));
        this.strip(s * (wall + 0.1), s * (wall + 0.1), 1.0, 2.6, 8, new THREE.MeshBasicMaterial({ side: D, transparent: true, alphaTest: 0.15, map: tex(128, 128, (c, w) => { c.strokeStyle = 'rgba(190,205,208,.55)'; c.lineWidth = 1.5; for (let i = -w; i < w * 2; i += 16) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + w, w); c.moveTo(i + w, 0); c.lineTo(i, w); c.stroke(); } c.fillStyle = '#8f9b9f'; c.fillRect(0, 0, w, 5); c.fillRect(0, 0, 5, w); }) }));
      }
      const b = new Bag(); for (let i = 0; i < T.n; i++) { if (Math.abs(T.k[i]) < 0.0035) continue; for (const s of [-1, 1]) { const P = (j, o, y) => { const q = T.at(j, s * o); return [q.x, y, q.z]; }; b.quad(P(i, HALF, 0.01), P(i + 1, HALF, 0.01), P(i + 1, HALF + 1.2, 0.07), P(i, HALF + 1.2, 0.07), i % 2 ? '#e02433' : '#f1f3f2'); } }
      const P = (s, o) => { const q = T.pos(s, o); return [q.x, 0.012, q.z]; }, cell = HALF * 2 / 20; for (let r = 0; r < 4; r++) for (let k = 0; k < 20; k++) b.quad(P(r * cell, -HALF + k * cell), P((r + 1) * cell, -HALF + k * cell), P((r + 1) * cell, -HALF + (k + 1) * cell), P(r * cell, -HALF + (k + 1) * cell), (r + k) % 2 ? '#101314' : '#f4f6f6');
      for (let i = 0; i < 8; i++) { const s = -(12 + i * 9) + 2.9, o = i % 2 ? 3 : -3; b.quad(P(s, o - 1.2), P(s + 0.2, o - 1.2), P(s + 0.2, o + 1.2), P(s, o + 1.2), '#f4f6f6'); }
      this.s.add(b.mesh());
    }
    props() {
      const T = this.t, b = new Bag(), S = this.s, m = new THREE.Matrix4(), put = (s, o) => T.pos(s, o);
      const add = (mesh, p, y, turn) => { mesh.position.set(p.x, y || 0, p.z); mesh.rotation.y = p.h + (turn || 0); S.add(mesh); return mesh; };
      // start gantry with five lights
      const g = new Bag(); for (const s of [-1, 1]) g.box(s * 10, 4, 0, 0.5, 8, 0.5, '#2a3235'); g.box(0, 7.4, 0, 20.5, 1.5, 0.7, '#0c1011'); g.box(0, 8.25, 0, 20.5, 0.16, 0.8, '#00d7c3'); add(g.mesh(), put(16, 0));
      this.lamps = Array.from({ length: 5 }, (_, i) => { const l = new THREE.Mesh(new THREE.CircleGeometry(0.52, 20), new THREE.MeshBasicMaterial({ color: '#2a0508' })); const o = new THREE.Group(); l.rotation.y = Math.PI; l.position.set(-(i - 2) * 1.7, 7.4, -0.4); o.add(l); add(o, put(16, 0)); return l; });
      // grandstands with a crowd
      const crowd = tex(512, 128, (c, w, h) => { c.fillStyle = '#26303a'; c.fillRect(0, 0, w, h); const cols = ['#f3f7f7', '#00d7c3', '#ff5b66', '#f2c14e', '#7fa4ff', '#c9d1d3', '#2e8f86']; for (let y = 4; y < h; y += 8) for (let x = 2; x < w; x += 6) if (rand() > 0.16) { c.fillStyle = cols[rand() * cols.length | 0]; c.fillRect(x, y + 2, 4, 5); c.fillStyle = '#d9a982'; c.fillRect(x + 1, y, 2, 2); } });
      for (const [s, side] of [[70, 1], [140, 1], [210, 1], [-90, -1], [-160, -1], [880, -1], [2150, 1], [3100, -1]]) { const o = side * (HALF + RUNOFF + 11), p = put(s, o), seat = new THREE.Mesh(new THREE.PlaneGeometry(60, 15), new THREE.MeshLambertMaterial({ map: crowd, side: THREE.DoubleSide })); const G = new THREE.Group(); seat.rotation.set(0, side * Math.PI / 2, 0, 'YXZ'); seat.rotateX(-0.62); seat.position.y = 6.4; G.add(seat); const f = new Bag(); f.box(-side * 6, 6.5, 0, 0.4, 13, 60, '#47565a'); f.box(-side * 1, 14.2, 0, 13, 0.3, 62, '#e6ebec'); f.box(side * 4.6, 14.2, 0, 0.35, 0.8, 62, '#00a89a'); for (let i = -2; i < 3; i++) f.box(-side * 5.6, 10, i * 14, 0.4, 8, 0.4, '#8f9b9f'); G.add(f.mesh()); add(G, p); }
      // pit building on the right of the straight, clear of the stands
      { const f = new Bag(); f.box(0, 3.5, 0, 9, 7, 120, '#dfe5e6'); f.box(0, 7.3, 0, 11, 0.5, 124, '#1d2527'); for (let i = -7; i < 8; i++) f.box(4.55, 1.7, i * 7.8, 0.1, 3.2, 5.6, '#141a1c'); f.box(4.6, 5.3, 0, 0.1, 1.5, 118, '#0b5c57'); add(f.mesh(), put(90, -(HALF + RUNOFF + 12)), 0, Math.PI); }
      // distance boards and corner arrows
      const board = (txt, bg, fg, w, h) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, map: tex(256, 128, (c, W, H) => { c.fillStyle = bg; c.fillRect(0, 0, W, H); c.fillStyle = fg; if (txt === '>' || txt === '<') { for (let i = 0; i < 3; i++) { const x = 40 + i * 75, d = txt === '>' ? 1 : -1; c.beginPath(); c.moveTo(x - 20 * d + 10, 14); c.lineTo(x + 8 * d + 10, 14); c.lineTo(x + 38 * d + 10, 64); c.lineTo(x + 8 * d + 10, 114); c.lineTo(x - 20 * d + 10, 114); c.lineTo(x + 10 * d + 10, 64); c.fill(); } } else { c.font = '700 104px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, W / 2, H / 2 + 6); } }) }));
      let last = -999; for (let i = 0; i < T.n; i++) { const v = T.v[i], prev = T.v[T.w(i - 30)]; if (Math.abs(T.k[i]) > 0.006 && prev - v > 14 && v < 62 && T.v[T.w(i + 2)] >= v && i * T.ds - last > 140) { last = i * T.ds; const right = T.k[i] > 0; let on = i; while (Math.abs(T.k[T.w(on)]) > 0.004 && i - on < 40) on--; for (const d of [150, 100, 50]) { const q = board(String(d), '#f4f6f6', '#101314', 2.2, 1.1); const G = new THREE.Group(); q.rotation.y = Math.PI; q.position.y = 1.5; G.add(q); add(G, put(on * T.ds - d, (right ? -1 : 1) * (HALF + 4))); } const a = board(right ? '>' : '<', '#e02433', '#ffffff', 9, 2.2), G = new THREE.Group(); a.rotation.y = Math.PI; a.position.y = 2.1; G.add(a); add(G, put(on * T.ds + 42, (right ? -1 : 1) * (HALF + RUNOFF - 0.5))); } }
      // trees and light poles
      const spots = []; for (let i = 0; i < 2600 && spots.length < 620; i++) { const x = -1250 + rand() * 1550, z = -800 + rand() * 1950; let d = 1e9; for (let j = 0; j < T.n; j += 4) d = Math.min(d, Math.hypot(x - T.x[j], z - T.z[j])); if (d > 48 && d < 260) spots.push([x, z, 0.7 + rand() * 0.9]); }
      const crown = new THREE.IcosahedronGeometry(3.4, 1), trunk = new THREE.CylinderGeometry(0.3, 0.45, 4, 6), A = new THREE.InstancedMesh(crown, new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }), spots.length), B = new THREE.InstancedMesh(trunk, new THREE.MeshLambertMaterial({ color: '#5a4634' }), spots.length), green = ['#3c5f34', '#4c7038', '#2f5236', '#6a7c3a'];
      spots.forEach(([x, z, k], i) => { m.makeScale(k, k * 1.35, k).setPosition(x, 6.4 * k, z); A.setMatrixAt(i, m); A.setColorAt(i, new THREE.Color(green[i % 4]).convertSRGBToLinear()); m.makeScale(k, k, k).setPosition(x, 2 * k, z); B.setMatrixAt(i, m); }); A.frustumCulled = B.frustumCulled = false; S.add(A, B);
      for (let s = 0; s < T.len; s += 95) { const p = put(s, (s / 95 % 2 ? 1 : -1) * (HALF + RUNOFF + 2.5)); b.box(p.x, 7, p.z, 0.3, 14, 0.3, '#8f9b9f'); b.box(p.x, 14.2, p.z, 2.6, 0.5, 0.9, '#f3f7f7'); } S.add(b.mesh());
    }
    cars() {
      this.me = makeCar('#d3dadc', '#00b8a9', true); this.chaseMe = makeCar('#d3dadc', '#00b8a9', false); this.s.add(this.me, this.chaseMe);
      const cols = [['#c62a36', '#f2c14e'], ['#1f3fa8', '#ff5b66'], ['#f08a24', '#22303a'], ['#1e6b4a', '#d8e36a'], ['#e9e6dc', '#c62a36'], ['#5a2d82', '#f3f7f7'], ['#2b8fd6', '#f3f7f7']]; this.riv = cols.map(c => { const k = makeCar(c[0], c[1]); this.s.add(k); return k; });
      // cockpit: halo and steering wheel with a live screen
      const dark = new THREE.MeshLambertMaterial({ color: '#1b2123' }), C = new THREE.Group(), pillar = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.46, 0.07), dark); pillar.position.set(0, 0.78, 0.80); pillar.rotation.x = -0.35;
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.40, 0.017, 10, 40, Math.PI), dark); halo.rotation.x = Math.PI / 2; halo.scale.set(0.95, 1.65, 1); halo.position.set(0, 1.0, 0.06); C.add(pillar, halo);
      const W = this.sw = new THREE.Group(), c = this.dash = document.createElement('canvas'); c.width = 384; c.height = 216; this.dashTex = new THREE.CanvasTexture(c); this.dashTex.encoding = THREE.sRGBEncoding;
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.145, 0.025), dark), scr = new THREE.Mesh(new THREE.PlaneGeometry(0.165, 0.093), new THREE.MeshBasicMaterial({ map: this.dashTex, fog: false })); scr.rotation.y = Math.PI; scr.position.set(0, 0.014, -0.0135); W.add(plate, scr);
      const grip = new THREE.MeshLambertMaterial({ color: '#2b3336' }), glove = new THREE.MeshLambertMaterial({ color: '#e3e9ea' }), cuff = new THREE.MeshLambertMaterial({ color: '#0b4a47' }), knob = ['#ff2b3a', '#00d7c3', '#f2c14e', '#3f7bff'];
      for (const s of [-1, 1]) { const h = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.16, 12), grip); h.position.set(s * 0.14, 0, 0); h.rotation.z = -s * 0.12; const f = new THREE.Mesh(new THREE.SphereGeometry(0.037, 14, 10), glove); f.scale.set(0.9, 1.35, 1.1); f.position.set(s * 0.148, -0.005, 0.008); const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.05, 0.34, 14), cuff); arm.position.set(s * 0.18, -0.13, -0.13); arm.rotation.x = 0.85; arm.rotation.z = s * 0.2; W.add(h, f, arm); for (let i = 0; i < 2; i++) { const k = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.012, 12), new THREE.MeshLambertMaterial({ color: knob[(s + 1) + i] })); k.rotation.x = Math.PI / 2; k.position.set(s * 0.102, 0.035 - i * 0.032, -0.016); W.add(k); } }
      W.position.set(0, 0.665, 0.50); W.rotation.x = 0.30; C.add(W); this.me.add(C); this.cock = C;
    }
    guide() {
      const s = new THREE.Shape(); s.moveTo(-0.55, 0); s.lineTo(0, 0.95); s.lineTo(0.55, 0); s.lineTo(0.55, 0.7); s.lineTo(0, 1.65); s.lineTo(-0.55, 0.7); const g = new THREE.ShapeGeometry(s); g.rotateX(Math.PI / 2); // points to +z
      this.gm = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }), 44); this.gm.frustumCulled = false; this.gm.setColorAt(0, new THREE.Color()); this.s.add(this.gm); this.mm = new THREE.Matrix4(); this.cols = ['#00e0cb', '#f2c14e', '#ff2b3a'].map(k => new THREE.Color(k).convertSRGBToLinear());
    }

    resize() { const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (w !== this.w || h !== this.h || this.q !== this.ratio) { this.w = w; this.h = h; this.q = this.ratio; this.r.setPixelRatio(this.ratio); this.r.setSize(w, h, false); this.c.aspect = w / Math.max(1, h); } }
    drawDash(car) {
      const c = this.dash.getContext('2d'), x = car.rpm / car.spec.max; c.fillStyle = '#000'; c.fillRect(0, 0, 384, 216);
      for (let i = 0; i < 12; i++) { c.fillStyle = x > 0.7 + i * 0.022 ? (i < 4 ? '#19e27a' : i < 8 ? '#ff2b3a' : '#3f7bff') : '#20282a'; c.fillRect(8 + i * 31, 6, 26, 14); }
      c.fillStyle = '#1b2224'; c.fillRect(8, 28, 368, 12); c.fillStyle = '#00d7c3'; c.fillRect(8, 28, 368 * Math.min(1, x), 12); c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = '700 140px "Saira Semi Condensed",sans-serif'; c.fillText(car.gear || 'N', 192, 168);
      c.font = '600 50px "Saira Semi Condensed",sans-serif'; c.textAlign = 'left'; c.fillText(Math.round(car.v * 3.6), 14, 100); c.textAlign = 'right'; c.fillText((car.rpm / 1000).toFixed(1), 370, 100); c.fillStyle = '#8f9b9f'; c.font = '24px sans-serif'; c.fillText('x1000', 370, 130); c.textAlign = 'left'; c.fillText('km/h', 14, 130);
      c.fillStyle = '#1b2224'; c.fillRect(8, 188, 368, 18); c.fillStyle = car.spec.ers ? '#00d7c3' : '#1b2224'; c.fillRect(8, 188, 368 * car.soc, 18); this.dashTex.needsUpdate = true;
    }
    render(race, dt, frame) {
      this.resize(); const car = race.car, v = car.v, T = this.t, still = matchMedia('(prefers-reduced-motion:reduce)').matches;
      const cock = this.cam === 'cockpit', G = cock ? this.me : this.chaseMe; this.me.visible = cock; this.chaseMe.visible = !cock;
      const bump = still ? 0 : (race.kerb ? 0.018 : race.off ? 0.028 : 0.0022) * Math.min(1, v / 25); const jy = (Math.random() - 0.5) * bump * 2;
      for (const M of [this.me, this.chaseMe]) { M.position.set(race.x, 0.0, race.z); M.rotation.y = race.h; M.wheels.forEach((w, i) => { w.spin.rotation.x += v / WHEEL_R * dt; if (i < 2) w.rotation.y = -race.wheel * 0.32 || 0; }); M.lamp.material.color.set(car.harvest > 0.3 || car.brk > 0.1 ? '#ff2030' : '#3a0004'); }
      this.sw.rotation.z = (race.wheel || 0) * 1.7 * (1); if (cock && frame % 3 === 0) this.drawDash(car);
      this.riv.forEach((m, i) => { const r = race.rivals[i]; m.visible = !!r; if (!r) return; const p = T.pos(r.prog, r.off); m.position.set(p.x, 0, p.z); m.rotation.y = p.h - Math.atan2(r.slide || 0, Math.max(12, r.v)); if (Math.abs(r.prog - race.prog) < 120) m.wheels.forEach(w => { w.spin.rotation.x += r.v / WHEEL_R * dt; }); m.lamp.material.color.set(r.brk ? '#ff2030' : '#3a0004'); });
      this.lamps.forEach((l, i) => l.material.color.set(race.state === 'lights' && i < race.lights ? '#ff2233' : '#2a0508'));

      const sh = Math.sin(race.h), ch = Math.cos(race.h); this.lean += ((race.latG || 0) - this.lean) * Math.min(1, dt * 6); this.shake *= Math.exp(-dt * 7); const k = still ? 0 : this.shake * 0.12, rx = (Math.random() - 0.5) * k, C = this.c, port = this.w < this.h;
      const at = (f, u, r) => [race.x + sh * f - ch * r, u, race.z + ch * f + sh * r];
      if (cock) { const look = this.lean * 0.012, g = Math.max(-0.05, Math.min(0.06, car.g * 0.012)); C.position.set(...at(-0.10 - g, 0.885 + jy + rx, -this.lean * 0.004)); const L = at(20, 0.35 + (port ? -1.2 : 0) + rx * 8, (race.wheel || 0) * 1.6 + look * 20); C.up.set(0, 1, 0); C.lookAt(...L); C.rotateZ(-this.lean * 0.006); }
      else { C.position.set(...at(-6.6 - car.g * 0.18, 2.25 + jy + rx, this.lean * 0.10)); C.up.set(0, 1, 0); C.lookAt(...at(9, 0.9 + rx * 4, 0)); }
      const base = port ? (cock ? 82 : 74) : (cock ? 62 : 56); this.fov += (base + (still ? 0 : v * 0.13 + (car.boost ? 4 : 0)) - this.fov) * Math.min(1, dt * 4); C.fov = this.fov; C.updateProjectionMatrix(); this.skyMesh.position.set(C.position.x, 0, C.position.z);

      this.gm.visible = race.showLine; if (race.showLine) { const s0 = Math.ceil((race.prog + 7) / 5) * 5; for (let i = 0; i < 44; i++) { const s = s0 + i * 5, p = T.pos(s, T.val(T.line, s)), lim = T.val(T.v, s), can = Math.sqrt(lim * lim + 2 * 30 * 0.8 * Math.max(0, s - race.prog - v * 0.15)); this.mm.makeRotationY(p.h).setPosition(p.x, 0.035, p.z); this.gm.setMatrixAt(i, this.mm); this.gm.setColorAt(i, this.cols[v > can + 1 ? 2 : v > can - 7 ? 1 : 0]); } this.gm.instanceMatrix.needsUpdate = true; this.gm.instanceColor.needsUpdate = true; }
      this.r.render(this.s, C);
      if (dt < 0.2) { this.avg = (this.avg || 0.016) * 0.96 + dt * 0.04; if (this.avg > 0.026 && this.ratio > 0.75 && frame % 60 === 0) { this.ratio = Math.max(0.75, this.ratio - 0.25); this.avg = 0.018; } }   // slower phones get fewer pixels, not fewer frames
    }
  }
  window.TrackScene = Scene;
})();
