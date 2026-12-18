/* Draws the track screen with three.js. Every model and texture is generated here. */
(function () {
  'use strict';
  const { HALF, RUNOFF } = window.RaceCore, WHEEL_R = 0.36;
  const rand = (s => () => { s = (s * 16807) % 2147483647; return s / 2147483647; })(4242);

  function tex(w, h, draw, rx, ry) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; if (rx) t.repeat.set(rx, ry); t.anisotropy = 8; return t;
  }
  const speckle = (c, w, h, n, cols) => { for (let i = 0; i < n; i++) { c.fillStyle = cols[i % cols.length]; c.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2); } };

  // Collects flat-shaded, coloured triangles into one mesh.
  class Bag {
    constructor() { this.p = []; this.c = []; this.n = []; }
    quad(a, b, c, d, col) { const k = new THREE.Color(col).convertSRGBToLinear(); const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], h = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], l = [e[1] * h[2] - e[2] * h[1], e[2] * h[0] - e[0] * h[2], e[0] * h[1] - e[1] * h[0]], m = Math.hypot(...l) || 1; for (const v of [a, b, c, a, c, d]) { this.n.push(l[0] / m, l[1] / m, l[2] / m); this.p.push(v[0], v[1], v[2]); this.c.push(k.r, k.g, k.b); } }
    box(x, y, z, w, h, d, col) { this.loft([[z - d / 2, w, y - h / 2, y + h / 2, 0, x], [z + d / 2, w, y - h / 2, y + h / 2, 0, x]], () => col); }
    // sections: [z, width, yBottom, yTop, chamfer, x]
    loft(S, colour) {
      const ring = ([z, w, b, t, ch, x]) => { const a = w / 2, k = Math.min(ch || 0, a * 0.9, (t - b) * 0.45), X = x || 0; return [[X - a, b, z], [X - a, t - k, z], [X - a + k, t, z], [X + a - k, t, z], [X + a, t - k, z], [X + a, b, z]]; };
      const R = S.map(ring); for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < 6; j++) { const n = (j + 1) % 6; this.quad(R[i][j], R[i + 1][j], R[i + 1][n], R[i][n], colour(j, i)); }
      for (const [r, f] of [[R[0], 1], [R[R.length - 1], -1]]) { const c = colour(2, 0); const q = (a, b, d, e) => f > 0 ? this.quad(a, b, d, e, c) : this.quad(e, d, b, a, c); q(r[0], r[1], r[4], r[5]); q(r[1], r[2], r[3], r[4]); }
    }
    // Curved skin through a grid of points: smooth to the light, with a sharp colour per cell.
    skin(P, colour, closed) {
      const n = P.length, m = P[0].length, sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], J = j => closed ? (j + m) % m : Math.max(0, Math.min(m - 1, j));
      const N = P.map((r, i) => r.map((_, j) => { const u = sub(P[Math.min(n - 1, i + 1)][j], P[Math.max(0, i - 1)][j]), v = sub(r[J(j + 1)], r[J(j - 1)]), c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...c) || 1; return [c[0] / l, c[1] / l, c[2] / l]; }));
      const k = new THREE.Color(); for (let i = 0; i < n - 1; i++) for (let j = 0; j < (closed ? m : m - 1); j++) { const g = J(j + 1); k.set(colour(i / (n - 1), j / m, P[i][j])).convertSRGBToLinear(); for (const [a, b] of [[i, j], [i + 1, j], [i + 1, g], [i, j], [i + 1, g], [i, g]]) { this.p.push(...P[a][b]); this.n.push(...N[a][b]); this.c.push(k.r, k.g, k.b); } }
    }
    // Body along z through rounded sections [z, x, y, width, height, squareness], eased between them.
    body(K, colour, cap) {
      const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t), R = [], step = this.lite ? 2 : 4, seg = this.lite ? 12 : 18;
      for (let i = 0; i < K.length - 1; i++) for (let s = 0; s < step + (i === K.length - 2 ? 1 : 0); s++) { const q = K[i].map((_, d) => cr((K[i - 1] || K[i])[d], K[i][d], K[i + 1][d], (K[i + 2] || K[i + 1])[d], s / step)); R.push(Array.from({ length: seg }, (_, j) => { const a = j / seg * Math.PI * 2 + Math.PI / seg, c = Math.cos(a), w = Math.sin(a), e = 2 / q[5]; return [q[1] + q[3] / 2 * Math.sign(c) * Math.abs(c) ** e, q[2] + q[4] / 2 * Math.sign(w) * Math.abs(w) ** e, q[0]]; })); }
      this.skin(R, colour, true); for (const [r, on] of [[R[0], cap && cap[0]], [R[R.length - 1], cap && cap[1]]]) if (on) for (let j = 1; j < seg - 1; j += 2) this.quad(r[0], r[j], r[j + 1], r[Math.min(seg - 1, j + 2)], on);
    }
    // Cambered wing across x. f(u) with u from -1 to 1 gives [z of leading edge, y, chord, angle].
    wing(span, f, camber, thick, colour) {
      const R = []; const m = this.lite ? 6 : 12; for (let i = 0; i <= m; i++) { const u = i / m * 2 - 1, [z, y, c, a] = f(u), r = []; for (let j = 0; j < 12; j++) { const t = j < 6 ? j / 5.5 : (11.5 - j) / 5.5, top = j < 6 ? 1 : -1, s = Math.max(0, Math.min(1, t)), h = -camber * 4 * s * (1 - s) * c + top * thick * Math.sqrt(s) * (1 - s) * 2.6 * c; r.push([u * span / 2, y + Math.sin(a) * s * c + Math.cos(a) * h, z - Math.cos(a) * s * c + Math.sin(a) * h]); } R.push(r); } this.skin(R, colour, true);
    }
    tube(pts, r, col, flat) { const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), pts.length > 2 ? (this.lite ? 12 : 22) : 1, r, flat ? 4 : 6); this.geo(g, col); }
    geo(g, col) { g = g.index ? g.toNonIndexed() : g; const k = new THREE.Color(col).convertSRGBToLinear(), P = g.attributes.position.array, N = g.attributes.normal.array; for (let i = 0; i < P.length; i++) { this.p.push(P[i]); this.n.push(N[i]); } for (let i = 0; i < P.length / 3; i++) this.c.push(k.r, k.g, k.b); }
    // Flat plate with thickness, outlined in the z-y plane, standing at x.
    plate(x, pts, t, col) { const n = pts.length; for (const s of [-1, 1]) for (let i = 1; i < n - 1; i += 2) { const q = [0, i, i + 1, Math.min(n - 1, i + 2)].map(k => [x + s * t / 2, pts[k][1], pts[k][0]]); this.quad(...q, col); } for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; this.quad([x - t / 2, a[1], a[0]], [x + t / 2, a[1], a[0]], [x + t / 2, b[1], b[0]], [x - t / 2, b[1], b[0]], col); } }
    mesh(mat) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); return new THREE.Mesh(g, mat || paint); }
  }
  const THEMES = {
    sunset: { sky: [[0, '#12495a'], [0.45, '#3f8c95'], [0.72, '#a8bfae'], [0.9, '#f0c48f'], [1, '#e3b48e']], sun: '255,221,160', cloud: '255,236,214', fog: ['#e0b48c', 200, 1250], light: ['#ffc58a', 1.45], hemi: ['#a9cdd3', '#5a4a38', 0.68], grass: ['#62733b', '#566733', ['#6f8045', '#4c5c2e', '#7f8d50']], hills: ['#a89c86', '#6f7d62'], green: ['#4a6433', '#5b7038', '#3d5634', '#7a7c3a'] }
  };
  let paint, gloss, rubber, wheelGeo, rimGeo, rimMat;

  // An open-wheel car of our own design, nose towards +z. The driver's own car leaves out what would block the view.
  function makeCar(body, accent, own, no, lite) {
    const g = new THREE.Group(), b = new Bag(); b.lite = lite; const K = '#111517', C = '#1c2225', sides = [-1, 1];
    // floor with a narrow waist and a rising diffuser
    const plan = [[1.25, 0.30, 0.07], [1.02, 0.58, 0.07], [0.75, 0.86, 0.07], [0.3, 0.96, 0.07], [-0.9, 0.96, 0.07], [-1.32, 0.86, 0.075], [-1.5, 0.56, 0.08], [-1.95, 0.54, 0.12], [-2.28, 0.54, 0.23]];
    for (let i = 0; i < plan.length - 1; i++) { const [z, w, y] = plan[i], [Z, W, Y] = plan[i + 1]; b.quad([-w, y, z], [w, y, z], [W, Y, Z], [-W, Y, Z], K); b.quad([-w, y - 0.03, z], [w, y - 0.03, z], [W, Y - 0.03, Z], [-W, Y - 0.03, Z], K); for (const s of sides) b.quad([s * w, y - 0.03, z], [s * w, y, z], [s * W, Y, Z], [s * W, Y - 0.03, Z], i > 2 && i < 5 ? accent : K); }
    for (const x of [-0.5, -0.25, 0, 0.25, 0.5]) b.plate(x, [[-1.7, 0.06], [-1.7, 0.1], [-2.3, 0.23], [-2.3, 0.07]], 0.012, K);
    // nose and chassis: painted above, bare carbon below
    b.body([[2.86, 0, 0.205, 0.14, 0.07, 2.6], [2.72, 0, 0.225, 0.22, 0.11, 2.6], [2.3, 0, 0.29, 0.27, 0.19, 2.8], [1.75, 0, 0.375, 0.34, 0.28, 3], [1.2, 0, 0.43, 0.46, 0.35, 3.2], [0.72, 0, own ? 0.40 : 0.43, 0.62, own ? 0.36 : 0.42, 3.4]], (u, v, p) => p[1] < 0.3 - u * 0.02 ? C : u < 0.16 ? accent : Math.abs(p[0]) < 0.045 ? (own ? C : accent) : own && u > 0.55 && p[1] > 0.5 ? C : body, [accent, C]);
    for (const s of sides) {
      b.body([[0.74, s * 0.31, 0.36, 0.10, own ? 0.46 : 0.50, 3], [0.2, s * 0.335, 0.35, 0.12, own ? 0.48 : 0.56, 3], [-0.3, s * 0.33, 0.36, 0.13, own ? 0.5 : 0.62, 3], [-0.62, s * 0.26, 0.38, 0.22, own ? 0.5 : 0.62, 2.6]], (u, v, p) => p[1] > 0.56 ? C : body, [body, body]);                            // cockpit sides
      // sidepod: open inlet, undercut, tapering in to the rear
      b.body([[0.40, s * 0.60, 0.44, 0.42, 0.25, 4], [0.30, s * 0.61, 0.43, 0.48, 0.29, 4], [-0.15, s * 0.60, 0.40, 0.50, 0.32, 3.4], [-0.75, s * 0.51, 0.35, 0.46, 0.32, 2.8], [-1.35, s * 0.33, 0.28, 0.30, 0.26, 2.4], [-1.95, s * 0.17, 0.25, 0.14, 0.17, 2.2]], (u, v, p) => p[1] < 0.29 ? C : u < 0.07 ? accent : u > 0.2 && u < 0.62 && p[1] < 0.385 && Math.abs(p[0]) > 0.5 ? accent : body, ['#050708', C]);
      b.plate(s * 0.82, [[1.02, 0.07], [0.98, 0.36], [0.62, 0.30], [0.55, 0.07]], 0.012, K);                                                             // turning vane
      // suspension arms
      const hx = s * 0.66; for (const [z0, z1, y0, y1, x0] of [[2.02, 1.74, 0.43, 0.46, 0.17], [1.42, 1.70, 0.47, 0.46, 0.2], [2.05, 1.74, 0.24, 0.22, 0.14], [1.38, 1.70, 0.26, 0.22, 0.2], [1.5, 1.72, 0.52, 0.24, 0.2]]) b.tube([[s * x0, y0, z0], [hx, y1, z1]], 0.014, K, true);
      for (const [z0, z1, y0, y1] of [[-1.3, -1.70, 0.42, 0.46], [-2.0, -1.74, 0.40, 0.46], [-1.3, -1.70, 0.2, 0.22], [-2.0, -1.74, 0.2, 0.22]]) b.tube([[s * 0.13, y0, z0], [s * 0.64, y1, z1]], 0.015, K, true);
      // mirrors
      b.body([[0.74, s * 0.60, 0.725, 0.17, 0.085, 3], [0.70, s * 0.60, 0.725, 0.19, 0.095, 3], [0.64, s * 0.60, 0.725, 0.185, 0.09, 3]], () => body, [body, '#9cc3c6']); b.tube([[s * 0.36, 0.58, 0.66], [s * 0.53, 0.70, 0.69]], 0.010, K, true);
      // wing end plates
      b.plate(s * 0.955, [[2.86, 0.06], [2.80, 0.20], [2.42, 0.30], [2.28, 0.28], [2.26, 0.06]], 0.016, accent);
      b.plate(s * 0.52, [[-2.06, 0.52], [-2.02, 0.80], [-2.10, 0.99], [-2.56, 0.99], [-2.56, 0.66], [-2.40, 0.46]], 0.016, body); b.plate(s * 0.53, [[-2.03, 0.80], [-2.10, 0.99], [-2.56, 0.99], [-2.56, 0.88]], 0.012, accent);
    }
    // front wing: main plane and three flaps, swept back towards the tips
    [[2.90, 0.085, 0.24, 0.05, K], [2.71, 0.115, 0.15, 0.24, body], [2.58, 0.155, 0.13, 0.38, body], [2.47, 0.205, 0.11, 0.52, accent]].forEach(([z, y, c, a, col], i) => b.wing(1.9, u => [z - 0.16 * Math.abs(u) ** 1.5, y + 0.03 * u * u, c * (i ? 0.55 + 0.45 * Math.min(1, Math.abs(u) * 2.2) : 1), a], 0.06, 0.10, () => col));
    // rear wing, lower wing and mount
    b.wing(1.03, u => [-2.10, 0.83 + 0.045 * u * u, 0.30, 0.12], 0.11, 0.10, () => K); b.wing(1.03, u => [-2.37, 0.885 + 0.03 * u * u, 0.19, 0.62], 0.08, 0.09, () => accent); b.wing(0.98, () => [-2.12, 0.50, 0.17, 0.30], 0.08, 0.10, () => K);
    b.plate(0, [[-1.95, 0.40], [-2.0, 0.60], [-2.2, 0.86], [-2.27, 0.84], [-2.14, 0.58], [-2.14, 0.36]], 0.022, K); b.body([[-1.7, 0, 0.27, 0.22, 0.24, 2.6], [-2.2, 0, 0.29, 0.15, 0.17, 2.6], [-2.4, 0, 0.30, 0.11, 0.13, 2.6]], () => K, [K, K]); b.tube([[0, 0.43, -1.6], [0, 0.44, -2.32]], 0.045, '#5d666a');
    if (!own) {
      // engine cover with air intake and fin
      b.body([[-0.40, 0, 0.60, 0.46, 0.50, 2.6], [-0.75, 0, 0.56, 0.48, 0.52, 2.4], [-1.2, 0, 0.47, 0.36, 0.42, 2.2], [-1.7, 0, 0.38, 0.20, 0.30, 2.2], [-2.1, 0, 0.34, 0.10, 0.18, 2.2]], (u, v, p) => p[1] < 0.36 ? C : u > 0.12 && u < 0.34 && p[1] < 0.62 ? accent : body, [C, C]);
      b.body([[-0.24, 0, 0.885, 0.24, 0.17, 2.6], [-0.30, 0, 0.88, 0.28, 0.21, 2.6], [-0.70, 0, 0.80, 0.22, 0.24, 2.4], [-1.25, 0, 0.64, 0.09, 0.20, 2.2], [-1.6, 0, 0.52, 0.04, 0.12, 2.2]], (u, v, p) => u < 0.1 ? C : p[1] > 0.84 ? accent : body, ['#050708', C]);
      b.plate(0, [[-1.0, 0.72], [-1.15, 0.80], [-2.02, 0.74], [-2.06, 0.50], [-1.6, 0.46]], 0.014, body);
      // driver and halo
      const hd = new THREE.SphereGeometry(0.135, 18, 14); hd.scale(0.92, 1, 1.12); hd.translate(0, 0.745, 0.02); b.geo(hd, accent); const vs = new THREE.SphereGeometry(0.139, 16, 6, 0.35, Math.PI - 0.7, 1.22, 0.5); vs.scale(0.93, 1, 1.13); vs.translate(0, 0.745, 0.02); b.geo(vs, '#07090a'); const st = new THREE.SphereGeometry(0.137, 14, 3, 0, 7, 0.2, 0.28); st.scale(0.92, 1, 1.12); st.translate(0, 0.745, 0.02); b.geo(st, '#f3f7f7');
      b.tube([[-0.31, 0.66, -0.42], [-0.33, 0.83, -0.22], [-0.31, 0.885, 0.12], [-0.17, 0.895, 0.44], [0, 0.89, 0.54], [0.17, 0.895, 0.44], [0.31, 0.885, 0.12], [0.33, 0.83, -0.22], [0.31, 0.66, -0.42]], 0.027, C); b.tube([[0, 0.885, 0.54], [0, 0.78, 0.72], [0, 0.62, 0.88]], 0.022, C);
      // race number on the fin and nose
      const num = tex(128, 64, (c, w, h) => { c.font = 'italic 800 60px "Saira Semi Condensed",Arial,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 7; c.strokeStyle = '#0b0e0f'; c.strokeText(no, w / 2, h / 2 + 3); c.fillStyle = '#ffffff'; c.fillText(no, w / 2, h / 2 + 3); }), nm = new THREE.MeshBasicMaterial({ map: num, transparent: true, alphaTest: 0.3 }), dec = new THREE.BufferGeometry(), P = [], U = [];
      const card = (o, r, u) => { const at = (x, y) => [o[0] + r[0] * x + u[0] * y, o[1] + r[1] * x + u[1] * y, o[2] + r[2] * x + u[2] * y], q = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], t = [[0, 0], [1, 0], [1, 1], [0, 1]]; for (const k of [0, 1, 2, 0, 2, 3]) { P.push(...q[k]); U.push(...t[k]); } };
      card([0.012, 0.635, -1.66], [0, 0, -0.24], [0, 0.10, 0]); card([-0.012, 0.635, -1.66], [0, 0, 0.24], [0, 0.10, 0]); card([0, 0.515, 1.95], [-0.15, 0, 0], [0, 0.028, -0.15]); dec.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); dec.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); nm.side = THREE.DoubleSide; g.userData.num = new THREE.Mesh(dec, nm);
    }
    g.add(b.mesh(gloss)); if (g.userData.num) g.add(g.userData.num);
    g.wheels = [[-0.83, 1.72, 0.31], [0.83, 1.72, 0.31], [-0.80, -1.72, 0.40], [0.80, -1.72, 0.40]].map(([x, z, w]) => ({ x, z, w })); g.spin = 0; g.turn = 0; g.lit = false;
    g.accent = new THREE.Color(accent).lerp(new THREE.Color('#ffffff'), 0.2).convertSRGBToLinear(); return g;                                              // wheels, shadows and lamps are drawn together in Scene.parts()
  }

  class Scene {
    constructor(canvas) {
      this.canvas = canvas; this.cam = 'cockpit'; this.shake = 0; this.lean = 0; this.fov = 70;
      const R = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); R.outputEncoding = THREE.sRGBEncoding; this.ratio = Math.min(2, window.devicePixelRatio || 1); R.setPixelRatio(this.ratio);
      this.c = new THREE.PerspectiveCamera(70, 1, 0.12, 3600);
      paint = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }); gloss = new THREE.MeshPhongMaterial({ vertexColors: true, side: THREE.DoubleSide, combine: THREE.MixOperation, reflectivity: 0.15, specular: '#6a6458', shininess: 70 }); rubber = new THREE.MeshPhongMaterial({ vertexColors: true, side: THREE.DoubleSide, specular: '#1c1c1c', shininess: 18 }); rimMat = new THREE.MeshPhongMaterial({ specular: '#555555', shininess: 50, map: tex(128, 128, (c, w) => { c.fillStyle = '#2b3134'; c.fillRect(0, 0, w, w); c.translate(64, 64); for (let i = 0; i < 10; i++) { c.rotate(Math.PI / 5); c.fillStyle = '#59646a'; c.beginPath(); c.moveTo(-3, 14); c.lineTo(3, 14); c.lineTo(9, 54); c.lineTo(2, 54); c.fill(); } c.strokeStyle = '#ffffff'; c.lineWidth = 5; c.beginPath(); c.arc(0, 0, 59, 0, 7); c.stroke(); c.fillStyle = '#c9d1d3'; c.beginPath(); c.arc(0, 0, 9, 0, 7); c.fill(); }) });
      { const b = new Bag(), pr = [[0.215, -0.40], [0.235, -0.50], [0.285, -0.505], [0.298, -0.505], [0.335, -0.48], [0.352, -0.43], [0.36, -0.33], [0.36, 0], [0.36, 0.33], [0.352, 0.43], [0.335, 0.48], [0.298, 0.505], [0.285, 0.505], [0.235, 0.50], [0.215, 0.40]]; b.skin(pr.map(([r, x]) => Array.from({ length: 22 }, (_, k) => [x, Math.cos(k / 11 * Math.PI) * r, Math.sin(k / 11 * Math.PI) * r])), u => { const k = Math.round(u * 14); return k === 2 || k === 11 ? '#f2c14e' : k > 5 && k < 8 ? '#26292b' : '#1b1e20'; }, true); wheelGeo = b.mesh(rubber).geometry; }
      rimGeo = new THREE.BufferGeometry(); { const a = new THREE.CircleGeometry(0.222, 26); const p = [], u = [], n = []; const P = a.attributes.position, U = a.attributes.uv, I = a.index.array; for (const s of [1, -1]) for (let i = 0; i < I.length; i++) { const k = I[s > 0 ? i : I.length - 1 - i]; p.push(s * 0.44, P.getY(k), -P.getX(k)); u.push(U.getX(k), U.getY(k)); n.push(s, 0, 0); } rimGeo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); rimGeo.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); rimGeo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); }
    }
    build(track) {
      if (this.s) this.s.traverse(o => { if (o.geometry && o.geometry !== wheelGeo && o.geometry !== rimGeo) o.geometry.dispose(); const m = o.material; if (m && ![paint, gloss, rubber, rimMat].includes(m)) { if (m.map) m.map.dispose(); m.dispose(); } });
      this.t = track; const K = this.k = THEMES[track.def.theme], S = this.s = new THREE.Scene(); S.fog = new THREE.Fog(...K.fog); this.mid = [(Math.min(...track.x) + Math.max(...track.x)) / 2, (Math.min(...track.z) + Math.max(...track.z)) / 2];
      S.add(new THREE.HemisphereLight(...K.hemi)); const sun = new THREE.DirectionalLight(...K.light); sun.position.set(440, 400, 900); S.add(sun);
      const face = (a, b, c) => { const e = document.createElement('canvas'); e.width = e.height = 32; const x = e.getContext('2d'), q = x.createLinearGradient(0, 0, 0, 32); q.addColorStop(0, a); q.addColorStop(0.46, b); q.addColorStop(0.54, c); q.addColorStop(1, c); x.fillStyle = q; x.fillRect(0, 0, 32, 32); return e; }, top = K.sky[0][1], hz = K.sky[K.sky.length - 1][1], side = face(top, hz, '#1c1f20');
      if (gloss.envMap) gloss.envMap.dispose(); gloss.envMap = new THREE.CubeTexture([side, side, face(top, top, top), face('#2a2d2c', '#2a2d2c', '#2a2d2c'), side, side]); gloss.envMap.encoding = THREE.sRGBEncoding; gloss.envMap.needsUpdate = true; gloss.needsUpdate = true;
      this.sky(); this.ground(); this.road(); this.props(); this.cars(); this.guide(); this.effects();
    }

    sky() {
      const K = this.k, g = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 20), new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, depthWrite: false, map: tex(1024, 512, (c, w, h) => {
        const q = c.createLinearGradient(0, 0, 0, h * 0.52); K.sky.forEach(([p, k]) => q.addColorStop(p, k)); c.fillStyle = q; c.fillRect(0, 0, w, h);
        if (K.sun) { const s = c.createRadialGradient(330, 226, 2, 330, 226, 130); s.addColorStop(0, '#fffdf0'); s.addColorStop(0.09, '#fff0c8'); s.addColorStop(0.2, `rgba(${K.sun},.55)`); s.addColorStop(1, `rgba(${K.sun},0)`); c.fillStyle = s; c.fillRect(150, 60, 360, 220); }
        if (K.cloud) for (let i = 0; i < 46; i++) { const x = rand() * w, y = 60 + rand() * 135, l = 50 + rand() * 130; c.fillStyle = `rgba(${K.cloud},${0.06 + rand() * 0.12})`; for (let k = 0; k < 5; k++) { const X = x + (rand() - 0.5) * l, Y = y + (rand() - 0.5) * 8, rx = l * (0.3 + rand() * 0.3), ry = 3 + rand() * 5; for (const d of [-w, 0, w]) { c.beginPath(); c.ellipse(X + d, Y, rx, ry, 0, 0, 7); c.fill(); } } }
      }) })); g.renderOrder = -1; this.skyMesh = g; this.s.add(g);
      const b = new Bag(), N = 72; [[2300, 250], [1750, 130]].forEach(([r, hgt], z) => { const H = Array.from({ length: N }, (_, i) => hgt * (0.35 + 0.65 * Math.abs(Math.sin(i * 0.7) * Math.cos(i * 0.23 + r)))); for (let i = 0; i < N; i++) { const p = (k, y) => { const a = k / N * Math.PI * 2; return [Math.sin(a) * r + this.mid[0], y, Math.cos(a) * r + this.mid[1]]; }; b.quad(p(i, -20), p(i + 1, -20), p(i + 1, H[(i + 1) % N]), p(i, H[i]), K.hills[z]); } });
      this.s.add(b.mesh(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false })));
    }
    ground() {
      const G = this.k.grass, m = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshLambertMaterial({ map: tex(256, 256, (c, w, h) => { c.fillStyle = G[0]; c.fillRect(0, 0, w, h); c.fillStyle = G[1]; c.fillRect(0, 0, w / 2, h); speckle(c, w, h, 2600, G[2]); }, 260, 260) })); m.rotation.x = -Math.PI / 2; m.position.set(-2920, -0.06, this.mid[1]); this.s.add(m);
      // the bay beside the main straight: sand, then water
      const flat = (x0, x1, y, mat) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, 6000), mat); p.rotation.x = -Math.PI / 2; p.position.set((x0 + x1) / 2, y, this.mid[1]); this.s.add(p); };
      flat(78, 104, -0.08, new THREE.MeshLambertMaterial({ color: '#d9b98a' }));
      const sea = tex(256, 256, (c, w, h) => { c.fillStyle = '#3d8c96'; c.fillRect(0, 0, w, h); for (let i = 0; i < 900; i++) { c.fillStyle = ['rgba(255,214,160,.5)', 'rgba(22,84,100,.5)', 'rgba(120,190,190,.45)'][i % 3]; c.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 6 + rand() * 26); } }, 46, 92); this.sea = sea; flat(104, 3000, -0.1, new THREE.MeshBasicMaterial({ map: sea }));
    }
    // Strip that follows the track between two sideways offsets.
    strip(o1, o2, y1, y2, uv, mat) {
      const T = this.t, p = [], u = [], ix = []; for (let i = 0; i <= T.n; i++) { const L = T.line[T.w(i)], a = T.at(i, typeof o1 === 'function' ? o1(L) : o1), b = T.at(i, typeof o2 === 'function' ? o2(L) : o2); p.push(a.x, y1, a.z, b.x, y2, b.z); const v = i * T.ds / uv; u.push(0, v, 1, v); if (i < T.n) { const k = i * 2; ix.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(ix); g.computeVertexNormals(); const m = new THREE.Mesh(g, mat); this.s.add(m); return m;
    }
    road() {
      const T = this.t, D = THREE.DoubleSide, L = o => new THREE.MeshLambertMaterial(Object.assign({ side: D }, o));
      this.strip(-HALF, HALF, 0, 0, 16, L({ map: tex(512, 512, (c, w, h) => { c.fillStyle = '#4b4f52'; c.fillRect(0, 0, w, h); const gr = ['#54585b', '#43474a', '#5d6163', '#3d4144']; for (let i = 0; i < 5200; i++) { c.fillStyle = gr[i % 4]; c.fillRect(rand() * w, rand() * h, 1, 8 + rand() * 24); } c.fillStyle = '#34383b'; c.fillRect(0, 0, w, 3); c.fillRect(0, h / 2, w, 3); const q = c.createLinearGradient(0, 0, w, 0); [[0.1, 0], [0.32, 0.30], [0.5, 0.12], [0.68, 0.30], [0.9, 0]].forEach(([p, a]) => q.addColorStop(p, `rgba(20,22,24,${a})`)); c.fillStyle = q; c.fillRect(0, 0, w, h); c.fillStyle = '#eef1f0'; c.fillRect(4, 0, 9, h); c.fillRect(w - 13, 0, 9, h); }) }));
      const rub = this.strip(o => o - 1.7, o => o + 1.7, 0.008, 0.008, 20, new THREE.MeshBasicMaterial({ color: '#15181a', transparent: true, opacity: 0.3, side: D, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })); rub.renderOrder = 1;
      for (const s of [-1, 1]) {
        const wall = HALF + RUNOFF;
        this.strip(s * wall, s * wall, 0, 1.0, 16, L({ map: tex(64, 256, (c, w, h) => { c.fillStyle = '#d3dadc'; c.fillRect(0, 0, w, h); c.fillStyle = '#232b2e'; c.fillRect(0, 0, w, h / 2); c.fillStyle = '#00b8a9'; c.fillRect(w * 0.78, 0, w * 0.22, h); }) }));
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
      const spots = []; for (let i = 0; i < 3600 && spots.length < 420; i++) { const x = this.mid[0] + (rand() - 0.5) * 1900, z = this.mid[1] + (rand() - 0.5) * 2100; let d = 1e9; for (let j = 0; j < T.n; j += 4) d = Math.min(d, Math.hypot(x - T.x[j], z - T.z[j])); if (d > 48 && d < 260 && x < 62) spots.push([x, z, 0.7 + rand() * 0.9]); }
      const crown = new THREE.IcosahedronGeometry(3.4, 1), trunk = new THREE.CylinderGeometry(0.3, 0.45, 4, 6), A = new THREE.InstancedMesh(crown, new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }), spots.length), B = new THREE.InstancedMesh(trunk, new THREE.MeshLambertMaterial({ color: '#5a4634' }), spots.length), green = this.k.green;
      spots.forEach(([x, z, k], i) => { m.makeScale(k, k * 1.35, k).setPosition(x, 6.4 * k, z); A.setMatrixAt(i, m); A.setColorAt(i, new THREE.Color(green[i % 4]).convertSRGBToLinear()); m.makeScale(k, k, k).setPosition(x, 2 * k, z); B.setMatrixAt(i, m); }); A.frustumCulled = B.frustumCulled = false; S.add(A, B);
      for (let s = 0; s < T.len; s += 95) { const p = put(s, (s / 95 % 2 ? 1 : -1) * (HALF + RUNOFF + 2.5)); b.box(p.x, 7, p.z, 0.3, 14, 0.3, '#8f9b9f'); b.box(p.x, 14.2, p.z, 2.6, 0.5, 0.9, '#f3f7f7'); } S.add(b.mesh());
      const post = new Bag(); post.box(0, 0.4, 0, 0.12, 0.8, 0.12, '#dfe5e6'); post.box(0, 0.86, 0, 0.13, 0.14, 0.13, '#e02433'); const pg = post.mesh(), np = Math.floor(T.len / 12) * 2, PM = new THREE.InstancedMesh(pg.geometry, paint, np); for (let i = 0; i < np; i++) { const p = put((i >> 1) * 12, (i % 2 ? 1 : -1) * (HALF + 2.4)); m.makeRotationY(p.h).setPosition(p.x, 0, p.z); PM.setMatrixAt(i, m); } PM.frustumCulled = false; S.add(PM);
    }
    // Everything that repeats on every car is drawn in four calls.
    parts() {
      const I = (g, m, n) => { const x = new THREE.InstancedMesh(g, m, n); x.frustumCulled = false; this.s.add(x); return x; }; this.slots = [this.me, ...this.riv];
      this.iTyre = I(wheelGeo, rubber, 32); this.iRim = I(rimGeo, rimMat, 32); this.iLamp = I(new THREE.BoxGeometry(0.16, 0.2, 0.03), new THREE.MeshBasicMaterial({ color: '#ffffff' }), 8);
      const pl = new THREE.PlaneGeometry(2.7, 6.6); pl.rotateX(-Math.PI / 2); this.iShadow = I(pl, new THREE.MeshBasicMaterial({ map: tex(64, 64, c => { const q = c.createRadialGradient(32, 32, 8, 32, 32, 32); q.addColorStop(0, 'rgba(0,0,0,.78)'); q.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = q; c.fillRect(0, 0, 64, 64); }), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }), 8);
      this.on = new THREE.Color('#ff2030'); this.dim = new THREE.Color('#3a0004'); this.zero = new THREE.Matrix4().makeScale(0, 0, 0); this.ma = new THREE.Matrix4(); this.mb = new THREE.Matrix4(); this.eu = new THREE.Euler();
      this.slots.forEach((c, i) => { for (let k = 0; k < 4; k++) this.iRim.setColorAt(i * 4 + k, c.accent); this.iLamp.setColorAt(i, this.dim); });
    }
    placeParts() {
      const a = this.ma, b = this.mb; this.slots.forEach((slot, i) => {
        const c = i === 0 && !this.me.visible ? this.chaseMe : slot, vis = c.visible; c.updateMatrix();
        for (let k = 0; k < 4; k++) { if (!vis) { this.iTyre.setMatrixAt(i * 4 + k, this.zero); this.iRim.setMatrixAt(i * 4 + k, this.zero); continue; } const w = c.wheels[k]; b.makeRotationFromEuler(this.eu.set(c.spin, k < 2 ? c.turn : 0, 0, 'YXZ')); b.scale(this.v3.set(w.w, 1, 1)); b.setPosition(w.x, WHEEL_R, w.z); a.multiplyMatrices(c.matrix, b); this.iTyre.setMatrixAt(i * 4 + k, a); b.scale(this.v3.set(1.02, 1, 1)); a.multiplyMatrices(c.matrix, b); this.iRim.setMatrixAt(i * 4 + k, a); }
        if (!vis) { this.iShadow.setMatrixAt(i, this.zero); this.iLamp.setMatrixAt(i, this.zero); return; }
        b.makeTranslation(0, 0.03, 0); a.multiplyMatrices(c.matrix, b); this.iShadow.setMatrixAt(i, a); b.makeTranslation(0, 0.36, -2.42); a.multiplyMatrices(c.matrix, b); this.iLamp.setMatrixAt(i, a); this.iLamp.setColorAt(i, c.lit ? this.on : this.dim);
      });
      for (const x of [this.iTyre, this.iRim, this.iShadow, this.iLamp]) x.instanceMatrix.needsUpdate = true; this.iLamp.instanceColor.needsUpdate = true;
    }
    // Air streaks, and one pool of small squares for dust, sparks and confetti.
    effects() {
      const B = (n, g, o) => { const x = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial(Object.assign({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }, o)), n); x.frustumCulled = false; this.s.add(x); return x; };
      this.air = B(34, new THREE.BoxGeometry(0.018, 0.018, 4), { color: '#ffffff', opacity: 0 }); this.airP = Array.from({ length: 34 }, () => ({ f: rand() * 60, x: 0, y: 0 })); this.airP.forEach(p => this.airNew(p));
      this.fx = B(72, new THREE.PlaneGeometry(1, 1), { opacity: 0.85 }); this.fxP = Array.from({ length: 72 }, () => ({ t: 0 })); this.fxP.forEach((p, i) => { this.fx.setColorAt(i, this.on); this.fx.setMatrixAt(i, this.zero); }); this.fxN = 0; this.q = new THREE.Quaternion(); this.v3 = this.v3 || new THREE.Vector3();
    }
    airNew(p) { const a = Math.random() * Math.PI, r = 2.2 + Math.random() * 5; p.x = Math.cos(a) * r; p.y = 0.5 + Math.sin(a) * r * 0.8; }
    burst(kind, x, y, z, vx, vz, n) {
      const C = { dust: ['#8a7550', '#6b5a3a'], spark: ['#ffd27a', '#ff8a3a'], party: ['#00d7c3', '#ffffff', '#ff2b3a', '#f2c14e'] }[kind];
      for (let i = 0; i < n; i++) { const k = this.fxN = (this.fxN + 1) % 72, p = this.fxP[k], s = kind === 'party' ? 5 : 2.4; Object.assign(p, { kind, life: kind === 'dust' ? 0.6 : kind === 'spark' ? 0.35 : 2.6, t: kind === 'dust' ? 0.6 : kind === 'spark' ? 0.35 : 2.6, x: x + (Math.random() - 0.5) * (kind === 'party' ? 12 : 1.4), y: y + Math.random() * (kind === 'party' ? 3 : 0.2), z: z + (Math.random() - 0.5) * (kind === 'party' ? 12 : 1.4), vx: vx + (Math.random() - 0.5) * s, vy: kind === 'party' ? 2 + Math.random() * 3 : 1 + Math.random() * 2.5, vz: vz + (Math.random() - 0.5) * s }); this.fx.setColorAt(k, new THREE.Color(C[i % C.length]).convertSRGBToLinear()); } this.fx.instanceColor.needsUpdate = true;
    }
    stepEffects(race, dt, still) {
      const v = race.car.v, m = this.ma, sh = Math.sin(race.h), ch = Math.cos(race.h), op = still ? 0 : Math.max(0, Math.min(0.3, (v - 50) / 130)); this.air.visible = op > 0.01; this.air.material.opacity = op;
      if (this.air.visible) { this.airP.forEach((p, i) => { p.f -= v * dt; if (p.f < 2) { p.f += 58; this.airNew(p); } m.makeRotationY(race.h).setPosition(race.x + sh * p.f - ch * p.x, p.y, race.z + ch * p.f + sh * p.x); this.air.setMatrixAt(i, m); }); this.air.instanceMatrix.needsUpdate = true; }
      if (race.off && v > 8 && !still && Math.random() < dt * 40) this.burst('dust', race.x - sh * 1.8, 0.2, race.z - ch * 1.8, sh * v * 0.5, ch * v * 0.5, 2);
      this.fxP.forEach((p, i) => { if (p.t <= 0) return; p.t -= dt; p.vy -= (p.kind === 'party' ? 2.4 : p.kind === 'spark' ? 9 : 1) * dt; p.x += p.vx * dt; p.y = Math.max(0.05, p.y + p.vy * dt); p.z += p.vz * dt; const k = p.t <= 0 ? 0 : p.kind === 'dust' ? 0.4 + (1 - p.t / p.life) * 1.6 : p.kind === 'spark' ? 0.035 : 0.16; m.compose(this.v3.set(p.x, p.y, p.z), this.c.quaternion, new THREE.Vector3(k, k, k)); this.fx.setMatrixAt(i, m); }); this.fx.instanceMatrix.needsUpdate = true;
    }
    cars() {
      this.v3 = new THREE.Vector3();
      const [LB, LA] = this.livery || ['#d3dadc', '#00b8a9']; this.me = makeCar(LB, LA, true); this.chaseMe = makeCar(LB, LA, false, '7'); this.s.add(this.me, this.chaseMe);
      const cols = [['#c62a36', '#f2c14e'], ['#1f3fa8', '#ff5b66'], ['#f08a24', '#22303a'], ['#1e6b4a', '#d8e36a'], ['#e9e6dc', '#c62a36'], ['#5a2d82', '#f3f7f7'], ['#2b8fd6', '#f3f7f7']]; this.riv = cols.map((c, i) => { const k = makeCar(c[0], c[1], false, ['11', '24', '5', '33', '88', '19', '46'][i], true); k.paint = c[0]; this.s.add(k); return k; });
      // cockpit: halo and steering wheel with a live screen
      const dark = new THREE.MeshLambertMaterial({ color: '#1b2123' }), C = new THREE.Group(), pillar = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.46, 0.07), dark); pillar.position.set(0, 0.78, 0.80); pillar.rotation.x = -0.35;
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.40, 0.017, 10, 40, Math.PI), dark); halo.rotation.x = Math.PI / 2; halo.scale.set(0.95, 1.65, 1); halo.position.set(0, 1.0, 0.06); C.add(pillar, halo);
      const W = this.sw = new THREE.Group(), c = this.dash = document.createElement('canvas'); c.width = 384; c.height = 216; this.dashTex = new THREE.CanvasTexture(c); this.dashTex.encoding = THREE.sRGBEncoding;
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.145, 0.025), dark), scr = new THREE.Mesh(new THREE.PlaneGeometry(0.165, 0.093), new THREE.MeshBasicMaterial({ map: this.dashTex, fog: false })); scr.rotation.y = Math.PI; scr.position.set(0, 0.014, -0.0135); W.add(plate, scr);
      const grip = new THREE.MeshLambertMaterial({ color: '#2b3336' }), glove = new THREE.MeshLambertMaterial({ color: '#e3e9ea' }), cuff = new THREE.MeshLambertMaterial({ color: '#1b2022' }), band = new THREE.MeshLambertMaterial({ color: '#00d7c3' }), knob = ['#ff2b3a', '#00d7c3', '#f2c14e', '#3f7bff'];
      for (const s of [-1, 1]) { const h = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.16, 12), grip); h.position.set(s * 0.14, 0, 0); h.rotation.z = -s * 0.12; const f = new THREE.Mesh(new THREE.SphereGeometry(0.037, 14, 10), glove); f.scale.set(0.9, 1.35, 1.1); f.position.set(s * 0.148, -0.005, 0.008); const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.05, 0.34, 14), cuff); arm.position.set(s * 0.18, -0.13, -0.13); arm.rotation.x = 0.85; arm.rotation.z = s * 0.2; const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.0345, 0.0355, 0.02, 14), band); ring.position.y = 0.145; arm.add(ring); W.add(h, f, arm); for (let i = 0; i < 2; i++) { const k = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.012, 12), new THREE.MeshLambertMaterial({ color: knob[(s + 1) + i] })); k.rotation.x = Math.PI / 2; k.position.set(s * 0.102, 0.035 - i * 0.032, -0.016); W.add(k); } }
      W.position.set(0, 0.665, 0.50); W.rotation.x = 0.30; C.add(W); this.me.add(C); this.cock = C; this.parts();
      const mc = this.mirror = document.createElement('canvas'); mc.width = 256; mc.height = 48; this.mirrorTex = new THREE.CanvasTexture(mc); this.mirrorTex.encoding = THREE.sRGBEncoding; for (const s of [-1, 1]) { const q = new THREE.PlaneGeometry(0.155, 0.066), u = q.attributes.uv; for (let i = 0; i < 4; i++) u.setX(i, (s > 0 ? 0 : 0.5) + u.getX(i) * 0.5); const m = new THREE.Mesh(q, new THREE.MeshBasicMaterial({ map: this.mirrorTex, fog: false })); m.rotation.y = Math.PI; m.position.set(s * 0.60, 0.725, 0.634); C.add(m); }
      this.mark = new THREE.Mesh(new THREE.OctahedronGeometry(0.3), new THREE.MeshBasicMaterial({ color: '#ff2b3a', fog: false })); this.mark.scale.y = 1.5; this.mark.visible = false; this.s.add(this.mark);
      this.ghost = makeCar('#00d7c3', '#bffaf3', false, ''); this.ghost.children[0].material = new THREE.MeshBasicMaterial({ color: '#00d7c3', transparent: true, opacity: 0.28, depthWrite: false }); this.ghost.visible = false; this.s.add(this.ghost);
    }
    guide() {
      const s = new THREE.Shape(); s.moveTo(-0.55, 0); s.lineTo(0, 0.95); s.lineTo(0.55, 0); s.lineTo(0.55, 0.7); s.lineTo(0, 1.65); s.lineTo(-0.55, 0.7); const g = new THREE.ShapeGeometry(s); g.rotateX(Math.PI / 2); // points to +z
      this.gm = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }), 44); this.gm.frustumCulled = false; this.gm.setColorAt(0, new THREE.Color()); this.s.add(this.gm); this.mm = new THREE.Matrix4(); this.cols = ['#00e0cb', '#f2c14e', '#ff2b3a'].map(k => new THREE.Color(k).convertSRGBToLinear());
    }

    // What is behind, as simple shapes: sky, road, and a block for each car.
    drawMirror(race) {
      const c = this.mirror.getContext('2d'), K = this.k.sky; c.fillStyle = K[K.length - 2][1]; c.fillRect(0, 0, 256, 20); c.fillStyle = this.k.grass[0]; c.fillRect(0, 20, 256, 28);
      for (const o of [0, 128]) { c.fillStyle = '#4b4f52'; c.beginPath(); c.moveTo(o + 58, 20); c.lineTo(o + 70, 20); c.lineTo(o + 120, 48); c.lineTo(o + 8, 48); c.fill(); }
      this.riv.forEach((m, i) => { const r = race.rivals[i]; if (!r) return; const d = race.prog - r.prog; if (d < 2 || d > 70) return; const w = Math.min(90, 260 / d), y = 20 + Math.min(22, 70 / d), side = (r.off - race.lat) * 60 / d; for (const o of [0, 128]) { c.save(); c.beginPath(); c.rect(o, 0, 128, 48); c.clip(); c.fillStyle = '#111'; c.fillRect(o + 64 - side - w / 2, y - w * 0.22, w, w * 0.26); c.fillStyle = m.paint; c.fillRect(o + 64 - side - w * 0.28, y - w * 0.36, w * 0.56, w * 0.32); c.restore(); } }); this.mirrorTex.needsUpdate = true;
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
      const show = this.show, cock = this.cam === 'cockpit' && !show, G = cock ? this.me : this.chaseMe; this.me.visible = cock; this.chaseMe.visible = !cock;
      const bump = still ? 0 : (race.kerb ? 0.018 : race.off ? 0.028 : 0.0022) * Math.min(1, v / 25); const jy = (Math.random() - 0.5) * bump * 2;
      for (const M of [this.me, this.chaseMe]) { M.position.set(race.x, 0.0, race.z); M.rotation.y = race.h; M.spin += v / WHEEL_R * dt; M.turn = -race.wheel * 0.32 || 0; M.lit = car.harvest > 0.3 || car.brk > 0.1; }
      this.sw.rotation.z = (race.wheel || 0) * 1.7 * (1); if (cock && frame % 3 === 0) this.drawDash(car); if (cock && frame % 6 === 1) this.drawMirror(race);
      this.riv.forEach((m, i) => { const r = race.rivals[i]; m.visible = !!r; if (!r) return; const p = T.pos(r.prog, r.off); m.position.set(p.x, 0, p.z); m.rotation.y = p.h - Math.atan2(r.slide || 0, Math.max(12, r.v)); m.spin += r.v / WHEEL_R * dt; m.lit = r.brk; });
      const gh = race.ghostAt; this.ghost.visible = !!gh; if (gh) { const p = T.pos(gh[0], gh[1]); this.ghost.position.set(p.x, 0.02, p.z); this.ghost.rotation.y = p.h; } if (this.sea && !still) this.sea.offset.y = (this.sea.offset.y + dt * 0.004) % 1; const fo = race.rivals[race.foe]; this.mark.visible = !!fo && !show && Math.abs(fo.prog - race.prog) > 5; if (this.mark.visible) { const p = T.pos(fo.prog, fo.off); this.mark.position.set(p.x, 1.9, p.z); this.mark.rotation.y += dt * 2; } this.placeParts(); this.stepEffects(race, dt, still);
      this.lamps.forEach((l, i) => l.material.color.set(race.state === 'lights' && i < race.lights ? '#ff2233' : '#2a0508'));

      const sh = Math.sin(race.h), ch = Math.cos(race.h); this.lean += ((race.latG || 0) - this.lean) * Math.min(1, dt * 6); this.shake *= Math.exp(-dt * 7); const k = still ? 0 : this.shake * 0.12, rx = (Math.random() - 0.5) * k, C = this.c, port = this.w < this.h;
      const at = (f, u, r) => [race.x + sh * f - ch * r, u, race.z + ch * f + sh * r];
      if (cock) { const look = this.lean * 0.012, g = Math.max(-0.05, Math.min(0.06, car.g * 0.012)); C.position.set(...at(-0.10 - g, 0.885 + jy + rx, -this.lean * 0.004)); const L = at(20, 0.35 + (port ? -2.6 : 0) + rx * 8, (race.wheel || 0) * 1.6 + look * 20); C.up.set(0, 1, 0); C.lookAt(...L); C.rotateZ(-this.lean * 0.006); }
      else { C.position.set(...at(-6.6 - car.g * 0.18, 2.25 + jy + rx, this.lean * 0.10)); C.up.set(0, 1, 0); C.lookAt(...at(9, 0.9 + rx * 4, 0)); }
      if (show) { this.orbit = (this.orbit || 0) + (still ? 0 : dt * 0.14); const a = race.h + 0.5 + this.orbit, d = port ? 7.6 : 6.4; C.position.set(race.x + Math.sin(a) * d, 1.7, race.z + Math.cos(a) * d); C.up.set(0, 1, 0); const sx = port ? 0 : 1.9, r = [Math.cos(a), -Math.sin(a)]; C.lookAt(race.x - r[0] * sx, port ? -1.1 : 0.45, race.z - r[1] * sx); }
      const base = show ? (port ? 62 : 48) : port ? (cock ? 82 : 74) : (cock ? 62 : 56); this.fov += (base + (still ? 0 : show ? 0 : 20 * (v / 98) ** 2 + (car.boost ? 6 : 0)) - this.fov) * Math.min(1, dt * 4); C.fov = this.fov; C.updateProjectionMatrix(); this.skyMesh.position.set(C.position.x, 0, C.position.z);

      this.gm.visible = race.showLine && !show; if (this.gm.visible) { const s0 = Math.ceil((race.prog + 7) / 5) * 5; for (let i = 0; i < 44; i++) { const s = s0 + i * 5, p = T.pos(s, T.val(T.line, s)), lim = T.val(T.v, s), can = Math.sqrt(lim * lim + 2 * 30 * 0.8 * Math.max(0, s - race.prog - v * 0.15)); this.mm.makeRotationY(p.h).setPosition(p.x, 0.035, p.z); this.gm.setMatrixAt(i, this.mm); this.gm.setColorAt(i, this.cols[v > can + 1 ? 2 : v > can - 7 ? 1 : 0]); } this.gm.instanceMatrix.needsUpdate = true; this.gm.instanceColor.needsUpdate = true; }
      this.r.render(this.s, C);
      if (dt < 0.2) { this.avg = (this.avg || 0.016) * 0.96 + dt * 0.04; if (this.avg > 0.026 && this.ratio > 0.75 && frame % 60 === 0) { this.ratio = Math.max(0.75, this.ratio - 0.25); this.avg = 0.018; } }   // slower phones get fewer pixels, not fewer frames
    }
  }
  window.TrackScene = Scene;
})();
