/* Draws the track screen with three.js. Every model is generated here; materials and light come from looks.js. */
(function () {
  'use strict';
  const { HALF } = window.RaceCore, WHEEL_R = 0.36;
  const rand = (s => () => { s = (s * 16807) % 2147483647; return s / 2147483647; })(4242);

  function tex(w, h, draw, rx, ry) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; if (rx) t.repeat.set(rx, ry); t.anisotropy = 8; return t;
  }
  const speckle = (c, w, h, n, cols) => { for (let i = 0; i < n; i++) { c.fillStyle = cols[i % cols.length]; c.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2); } };

  // Collects flat-shaded, coloured triangles into one mesh.
  class Bag {
    constructor() { this.p = []; this.c = []; this.n = []; this.b = []; this.d = []; this.e = []; }
    quad(a, b, c, d, col) { const k = new THREE.Color(col).convertSRGBToLinear(); const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], h = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], l = [e[1] * h[2] - e[2] * h[1], e[2] * h[0] - e[0] * h[2], e[0] * h[1] - e[1] * h[0]], m = Math.hypot(...l) || 1; for (const v of [a, b, c, a, c, d]) { this.n.push(l[0] / m, l[1] / m, l[2] / m); this.p.push(v[0], v[1], v[2]); this.c.push(k.r, k.g, k.b); this.b.push(k.r, k.g, k.b); this.e.push(k.r, k.g, k.b); this.d.push(1, -1); } }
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
      const lin = h => { const q = new THREE.Color(h).convertSRGBToLinear(); return [q.r, q.g, q.b]; }, memo = {}, L = h => memo[h] || (memo[h] = lin(h)), Q = P.map((r, i) => r.map((p, j) => colour(i / (n - 1), j / m, p)));
      // colour() gives one colour, or { a, b, c, d1, d2 }: a where d1 > 0, else b; c on top where d2 > 0
      for (let i = 0; i < n - 1; i++) for (let j = 0; j < (closed ? m : m - 1); j++) { const g = J(j + 1); for (const [a, b] of [[i, j], [i + 1, j], [i + 1, g], [i, j], [i + 1, g], [i, g]]) { const q = Q[a][b], o = typeof q === 'string'; this.p.push(...P[a][b]); this.n.push(...N[a][b]); this.c.push(...L(o ? Q[i][j].a || Q[i][j] : q.a)); this.b.push(...L(o ? Q[i][j].b || Q[i][j] : q.b)); this.e.push(...L(o ? Q[i][j].c || Q[i][j] : q.c)); this.d.push(o ? 1 : q.d1, o ? -1 : q.d2); } }
    }
    // Body along z through rounded sections [z, x, y, width, height, squareness], eased between them.
    body(K, colour, cap) {
      const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t), R = [], step = this.lite ? 3 : 7, seg = this.lite ? 18 : 36;
      for (let i = 0; i < K.length - 1; i++) for (let s = 0; s < step + (i === K.length - 2 ? 1 : 0); s++) { const q = K[i].map((_, d) => cr((K[i - 1] || K[i])[d], K[i][d], K[i + 1][d], (K[i + 2] || K[i + 1])[d], s / step)); R.push(Array.from({ length: seg }, (_, j) => { const a = j / seg * Math.PI * 2 + Math.PI / seg, c = Math.cos(a), w = Math.sin(a), e = 2 / q[5]; return [q[1] + q[3] / 2 * Math.sign(c) * Math.abs(c) ** e, q[2] + q[4] / 2 * Math.sign(w) * Math.abs(w) ** e, q[0]]; })); }
      this.skin(R, colour, true); for (const [r, on] of [[R[0], cap && cap[0]], [R[R.length - 1], cap && cap[1]]]) if (on) for (let j = 1; j < seg - 1; j += 2) this.quad(r[0], r[j], r[j + 1], r[Math.min(seg - 1, j + 2)], on);
    }
    // Cambered wing across x. f(u) with u from -1 to 1 gives [z of leading edge, y, chord, angle].
    wing(span, f, camber, thick, colour) {
      const R = []; const m = this.lite ? 10 : 24; for (let i = 0; i <= m; i++) { const u = i / m * 2 - 1, [z, y, c, a] = f(u), r = []; for (let j = 0; j < 12; j++) { const t = j < 6 ? j / 5.5 : (11.5 - j) / 5.5, top = j < 6 ? 1 : -1, s = Math.max(0, Math.min(1, t)), h = -camber * 4 * s * (1 - s) * c + top * thick * Math.sqrt(s) * (1 - s) * 2.6 * c; r.push([u * span / 2, y + Math.sin(a) * s * c + Math.cos(a) * h, z - Math.cos(a) * s * c + Math.sin(a) * h]); } R.push(r); } this.skin(R, colour, true);
    }
    tube(pts, r, col, flat) { const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), pts.length > 2 ? (this.lite ? 16 : 40) : 1, r, flat ? (this.lite ? 4 : 8) : (this.lite ? 7 : 14)); this.geo(g, col); }
    geo(g, col) { g = g.index ? g.toNonIndexed() : g; const k = new THREE.Color(col).convertSRGBToLinear(), P = g.attributes.position.array, N = g.attributes.normal.array; for (let i = 0; i < P.length; i++) { this.p.push(P[i]); this.n.push(N[i]); } for (let i = 0; i < P.length / 3; i++) { this.c.push(k.r, k.g, k.b); this.b.push(k.r, k.g, k.b); this.e.push(k.r, k.g, k.b); this.d.push(1, -1); } }
    // Flat plate with thickness, outlined in the z-y plane, standing at x.
    plate(x, pts, t, col) { const n = pts.length; for (const s of [-1, 1]) for (let i = 1; i < n - 1; i += 2) { const q = [0, i, i + 1, Math.min(n - 1, i + 2)].map(k => [x + s * t / 2, pts[k][1], pts[k][0]]); this.quad(...q, col); } for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; this.quad([x - t / 2, a[1], a[0]], [x + t / 2, a[1], a[0]], [x + t / 2, b[1], b[0]], [x - t / 2, b[1], b[0]], col); } }
    mesh(mat) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); if (mat && mat.userData.livery) { g.setAttribute('colB', new THREE.Float32BufferAttribute(this.b, 3)); g.setAttribute('colC', new THREE.Float32BufferAttribute(this.e, 3)); g.setAttribute('cut', new THREE.Float32BufferAttribute(this.d, 2)); } return new THREE.Mesh(g, mat || paint); }
  }
  const LK = window.Looks, CARBON = '#0d0f10', std = o => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.8, metalness: 0 }, o));
  let paint, gloss, gloss2, rubber, SF, wheelGeo, rimGeo, rimMat;

  // An open-wheel car of our own design, nose towards +z. The driver's own car leaves out what would block the view.
  function makeCar(body, accent, own, no, lite) {
    const g = new THREE.Group(), b = new Bag(); b.lite = lite; const K = CARBON, C = CARBON, sides = [-1, 1];
    // floor with a narrow waist and a rising diffuser
    const plan = [[1.25, 0.30, 0.07], [1.02, 0.58, 0.07], [0.75, 0.86, 0.07], [0.3, 0.96, 0.07], [-0.9, 0.96, 0.07], [-1.32, 0.86, 0.075], [-1.5, 0.56, 0.08], [-1.95, 0.54, 0.12], [-2.28, 0.54, 0.23]];
    for (let i = 0; i < plan.length - 1; i++) { const [z, w, y] = plan[i], [Z, W, Y] = plan[i + 1]; b.quad([-w, y, z], [w, y, z], [W, Y, Z], [-W, Y, Z], K); b.quad([-w, y - 0.03, z], [w, y - 0.03, z], [W, Y - 0.03, Z], [-W, Y - 0.03, Z], K); for (const s of sides) b.quad([s * w, y - 0.03, z], [s * w, y, z], [s * W, Y, Z], [s * W, Y - 0.03, Z], i > 2 && i < 5 ? accent : K); }
    for (const x of [-0.5, -0.25, 0, 0.25, 0.5]) b.plate(x, [[-1.7, 0.06], [-1.7, 0.1], [-2.3, 0.23], [-2.3, 0.07]], 0.012, K);
    // nose and chassis: painted above, bare carbon below
    b.body([[2.86, 0, 0.205, 0.14, 0.07, 2.6], [2.72, 0, 0.225, 0.22, 0.11, 2.6], [2.3, 0, 0.29, 0.27, 0.19, 2.8], [1.75, 0, 0.375, 0.34, 0.28, 3], [1.2, 0, 0.43, 0.46, 0.35, 3.2], [0.72, 0, own ? 0.40 : 0.43, 0.62, own ? 0.36 : 0.42, 3.4]], (u, v, p) => ({ a: body, b: C, c: own && p[2] < 2.2 ? C : accent, d1: p[1] - (0.175 + (2.86 - p[2]) * 0.062), d2: own ? Math.max(p[2] - 2.42, (p[1] - 0.50) * 3 - Math.abs(p[0]) * 0.4) : Math.max(p[2] - 2.50 + Math.abs(p[0]) * 1.4, 0.020 + (2.4 - p[2]) * 0.006 - Math.abs(Math.abs(p[0]) - 0.085 - (2.4 - p[2]) * 0.022) - Math.max(0, 0.30 - p[1])) }), [accent, C]);
    for (const s of sides) {
      b.body([[0.74, s * 0.31, 0.36, 0.10, own ? 0.46 : 0.50, 3], [0.2, s * 0.335, 0.35, 0.12, own ? 0.48 : 0.56, 3], [-0.3, s * 0.33, 0.36, 0.13, own ? 0.5 : 0.62, 3], [-0.62, s * 0.26, 0.38, 0.22, own ? 0.5 : 0.62, 2.6]], (u, v, p) => ({ a: body, b: C, c: C, d1: p[1] - 0.24, d2: p[1] - (own ? 0.545 : 0.575) }), [body, body]);                            // cockpit sides
      // sidepod: open inlet, undercut, tapering in to the rear
      b.body([[0.40, s * 0.60, 0.44, 0.42, 0.25, 4], [0.30, s * 0.61, 0.43, 0.48, 0.29, 4], [-0.15, s * 0.60, 0.40, 0.50, 0.32, 3.4], [-0.75, s * 0.51, 0.35, 0.46, 0.32, 2.8], [-1.35, s * 0.33, 0.28, 0.30, 0.26, 2.4], [-1.95, s * 0.17, 0.25, 0.14, 0.17, 2.2]], (u, v, p) => ({ a: body, b: C, c: accent, d1: p[1] - 0.285 + Math.max(0, -p[2] - 1) * 0.12, d2: Math.max(p[2] - 0.372, 0.026 + p[2] * 0.014 - Math.abs(p[1] - 0.335 - (0.3 - p[2]) * 0.055)) }), ['#030404', C]);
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
      b.body([[-0.40, 0, 0.60, 0.46, 0.50, 2.6], [-0.75, 0, 0.56, 0.48, 0.52, 2.4], [-1.2, 0, 0.47, 0.36, 0.42, 2.2], [-1.7, 0, 0.38, 0.20, 0.30, 2.2], [-2.1, 0, 0.34, 0.10, 0.18, 2.2]], (u, v, p) => ({ a: body, b: C, c: accent, d1: p[1] - 0.36, d2: 0.16 - Math.abs(p[2] + 1.25 + (p[1] - 0.4) * 1.3) }), [C, C]);
      b.body([[-0.24, 0, 0.885, 0.24, 0.17, 2.6], [-0.30, 0, 0.88, 0.28, 0.21, 2.6], [-0.70, 0, 0.80, 0.22, 0.24, 2.4], [-1.25, 0, 0.64, 0.09, 0.20, 2.2], [-1.6, 0, 0.52, 0.04, 0.12, 2.2]], (u, v, p) => ({ a: body, b: C, c: accent, d1: -0.272 - p[2], d2: p[1] - 0.865 - (p[2] + 0.5) * 0.25 }), ['#030404', C]);
      b.plate(0, [[-1.0, 0.72], [-1.15, 0.80], [-2.02, 0.74], [-2.06, 0.50], [-1.6, 0.46]], 0.014, body);
      // driver and halo
      const hd = new THREE.SphereGeometry(0.135, lite ? 18 : 36, lite ? 14 : 26); hd.scale(0.92, 1, 1.12); hd.translate(0, 0.745, 0.02); b.geo(hd, accent); const vs = new THREE.SphereGeometry(0.139, 16, 6, 0.35, Math.PI - 0.7, 1.22, 0.5); vs.scale(0.93, 1, 1.13); vs.translate(0, 0.745, 0.02); b.geo(vs, '#07090a'); const st = new THREE.SphereGeometry(0.137, 14, 3, 0, 7, 0.2, 0.28); st.scale(0.92, 1, 1.12); st.translate(0, 0.745, 0.02); b.geo(st, '#f3f7f7');
      b.tube([[-0.31, 0.66, -0.42], [-0.33, 0.83, -0.22], [-0.31, 0.885, 0.12], [-0.17, 0.895, 0.44], [0, 0.89, 0.54], [0.17, 0.895, 0.44], [0.31, 0.885, 0.12], [0.33, 0.83, -0.22], [0.31, 0.66, -0.42]], 0.027, C); b.tube([[0, 0.885, 0.54], [0, 0.78, 0.72], [0, 0.62, 0.88]], 0.022, C);
      // race number on the fin and nose
      const num = tex(512, 256, (c, w, h) => { c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = 'italic 800 118px "Saira Semi Condensed",Arial,sans-serif'; c.lineWidth = 10; c.strokeStyle = '#0b0e0f'; c.strokeText(no, 128, 70); c.fillStyle = '#ffffff'; c.fillText(no, 128, 70); const dk = new THREE.Color(body).getHSL({}).l > 0.5 ? '#14181a' : '#ffffff'; c.fillStyle = dk; c.font = '700 54px "Saira Semi Condensed",Arial,sans-serif'; c.fillText('SOLBAY', 384, 68); c.font = '800 52px "Saira Semi Condensed",Arial,sans-serif'; c.fillText('ORBITA', 128, 194); c.font = 'italic 700 54px "Saira Semi Condensed",Arial,sans-serif'; c.fillText('kitewave', 384, 190); }), nm = std({ map: num, transparent: true, alphaTest: 0.25, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide }), dec = new THREE.BufferGeometry(), P = [], U = [], Nn = [];
      const card = (o, r, u, cx, cy) => { const at = (x, y) => [o[0] + r[0] * x + u[0] * y, o[1] + r[1] * x + u[1] * y, o[2] + r[2] * x + u[2] * y], q = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], t = [[0, 0], [1, 0], [1, 1], [0, 1]], v = new THREE.Vector3(...r).cross(new THREE.Vector3(...u)).normalize(); for (const k of [0, 1, 2, 0, 2, 3]) { P.push(...q[k]); U.push((cx + t[k][0]) / 2, 1 - (cy + 1 - t[k][1]) / 2); Nn.push(v.x, v.y, v.z); } };
      for (const s of sides) { card([s * 0.010, 0.635, -1.66], [0, 0, -s * 0.24], [0, 0.10, 0], 0, 0); card([s * 0.858, 0.435, -0.06], [0.012, 0, -s * 0.28], [0, 0.085, 0], 1, 0); card([s * 0.540, 0.78, -2.30], [0, 0, -s * 0.22], [0, 0.085, 0], 1, 1); card([s * 0.966, 0.185, 2.56], [0, 0, -s * 0.22], [0, 0.070, 0], 0, 1); }
      card([0, 0.513, 1.95], [-0.15, 0, 0], [0, 0.028, -0.15], 0, 0); dec.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); dec.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); dec.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3)); g.userData.num = new THREE.Mesh(dec, nm);
    }
    const skin = b.mesh(lite ? gloss2 : gloss); skin.castShadow = skin.receiveShadow = true; g.add(skin); if (g.userData.num) g.add(g.userData.num);
    g.wheels = [[-0.83, 1.72, 0.31], [0.83, 1.72, 0.31], [-0.80, -1.72, 0.40], [0.80, -1.72, 0.40]].map(([x, z, w]) => ({ x, z, w })); g.spin = 0; g.turn = 0; g.lit = false;
    g.accent = new THREE.Color('#ffffff'); return g;                                              // wheels, shadows and lamps are drawn together in Scene.parts()
  }

  function canvasRail() {
    const h = new Float32Array(256 * 256), n = LK.fbm(256, 4, 6); for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const w = Math.abs(Math.sin(x / 256 * Math.PI * 3)), post = y < 12 ? 0.3 : 0; h[y * 256 + x] = Math.pow(w, 0.7) * 3 + post; }
    return [LK.wrap(LK.pixels(256, i => { const x = i % 256, y = i >> 8, g = Math.abs(Math.sin(x / 256 * Math.PI * 3)), v = (112 + g * 70) * (0.75 + n[i] * 0.5) * (y < 5 ? 0.45 : 1) * ((x - 128) ** 2 + (y - 40) ** 2 < 30 ? 0.4 : 1), r = n[i] > 0.66 ? 1 : 0; return [v + r * 14, v, v - r * 12]; })), LK.wrap(LK.bumps(h, 256, 2.2), true)];
  }

  class Scene {
    constructor(canvas) {
      this.canvas = canvas; this.cam = 'cockpit'; this.shake = 0; this.lean = 0; this.fov = 70;
      const R = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); R.outputEncoding = THREE.sRGBEncoding; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 0.74; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; this.ratio = Math.min(2, window.devicePixelRatio || 1); R.setPixelRatio(this.ratio);
      this.c = new THREE.PerspectiveCamera(70, 1, 0.12, 3600);
      paint = std({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.62 }); gloss = LK.carPaint(true); gloss2 = LK.carPaint(false); gloss.userData.livery = gloss2.userData.livery = true; rubber = std({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.88 });
      this.face = LK.wheelFace(false); this.faceFast = LK.wheelFace(true); rimMat = std({ map: this.face, roughness: 0.42, metalness: 0.35 }); SF = LK.surfaces(); this.env = LK.sky(R); this.shade = true;
      { const b = new Bag(), pr = [[0.215, -0.40], [0.235, -0.50], [0.285, -0.505], [0.298, -0.505], [0.335, -0.48], [0.352, -0.43], [0.36, -0.33], [0.36, 0], [0.36, 0.33], [0.352, 0.43], [0.335, 0.48], [0.298, 0.505], [0.285, 0.505], [0.235, 0.50], [0.215, 0.40]]; b.skin(pr.map(([r, x]) => Array.from({ length: 36 }, (_, k) => [x, Math.cos(k / 18 * Math.PI) * r, Math.sin(k / 18 * Math.PI) * r])), u => { const k = Math.round(u * 14); return k > 4 && k < 9 ? '#2b2c2d' : '#1a1b1c'; }, true); wheelGeo = b.mesh(rubber).geometry; }
      rimGeo = new THREE.BufferGeometry(); { const a = new THREE.CircleGeometry(0.343, 40); const p = [], u = [], n = []; const P = a.attributes.position, U = a.attributes.uv, I = a.index.array; for (const s of [1, -1]) for (let i = 0; i < I.length; i++) { const k = I[s > 0 ? i : I.length - 1 - i]; p.push(s * 0.508, P.getY(k), -P.getX(k)); u.push(U.getX(k), U.getY(k)); n.push(s, 0, 0); } rimGeo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); rimGeo.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); rimGeo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); }
    }
    build(track) {
      if (this.s) this.s.traverse(o => { if (o.geometry && o.geometry !== wheelGeo && o.geometry !== rimGeo) o.geometry.dispose(); const m = o.material; if (m && !m.userData.keep && ![paint, gloss, gloss2, rubber, rimMat].includes(m)) { if (m.map && !m.map.userData.keep) m.map.dispose(); m.dispose(); } });
      Object.values(SF).forEach(t => { if (t.isTexture) t.userData = { keep: true }; });
      this.t = track; const S = this.s = new THREE.Scene(); S.environment = this.env; S.fog = new THREE.Fog('#a9b4c4', 260, 2600); this.mid = [(Math.min(...track.x) + Math.max(...track.x)) / 2, (Math.min(...track.z) + Math.max(...track.z)) / 2];
      const sun = this.sun = new THREE.DirectionalLight('#fff0d8', 4.3), q = this.sunDir = new THREE.Vector3(0.44, 1.13, 0.9).normalize(); sun.castShadow = this.shade; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 20, far: 220 }); sun.position.copy(q).multiplyScalar(120); S.add(sun, sun.target);
      this.sky(); this.ground(); this.road(); this.props(); this.cars(); this.guide(); this.effects();
    }

    sky() {
      const S = this.s; if (this.photo) S.background = this.photo; else LK.photo().then(t => { t.mapping = THREE.EquirectangularReflectionMapping; this.photo = t; this.s.background = t; });
      // wooded ridges on the land side
      const g = new THREE.CylinderGeometry(2300, 2300, 330, 96, 1, true, Math.PI * 1.04, Math.PI * 0.94), m = new THREE.MeshBasicMaterial({ map: LK.ridges(), transparent: true, side: THREE.BackSide, fog: false, depthWrite: false }); m.map.repeat.set(3, 1); const r = new THREE.Mesh(g, m); r.position.set(0, 118, 0); if (this.t.def.street) r.rotation.y = Math.PI; r.renderOrder = -1; this.ridge = r; S.add(r);
    }
    ground() {
      const gm = LK.vary(std({ map: SF.grass, normalMap: SF.grassN, roughness: 0.95, envMapIntensity: 0.45 }), 0.043, 1.25), lay = (x0, x1, y, mat, tile) => { const w = x1 - x0, g = new THREE.PlaneGeometry(w, 6000), u = g.attributes.uv; for (let i = 0; i < 4; i++) u.setXY(i, u.getX(i) * w / tile, u.getY(i) * 6000 / tile); const p = new THREE.Mesh(g, mat); p.rotation.x = -Math.PI / 2; p.position.set((x0 + x1) / 2, y, this.mid[1]); p.receiveShadow = true; this.s.add(p); };
      const st = this.t.def.street; if (st) { lay(-15, 5900, -0.06, LK.vary(std({ map: SF.asphalt, color: '#e2d9c6', normalMap: SF.asphaltN, roughness: 0.95 }), 0.05, 0.7), 4); lay(-62, -15, -0.12, LK.vary(std({ map: SF.sand, roughness: 1 }), 0.06, 0.5), 5); }
      else lay(-5900, 79, -0.06, gm, 2.6); if (!st) lay(79, 108, -0.1, LK.vary(std({ map: SF.sand, roughness: 1 }), 0.06, 0.5), 5);
      SF.waterN.repeat.set(1, 1); this.sea = SF.waterN; lay(st ? -4200 : 108, st ? -62 : 4200, -0.16, std({ color: '#0d3a4d', roughness: 0.13, metalness: 0.05, normalMap: SF.waterN, normalScale: new THREE.Vector2(0.55, 0.55), envMapIntensity: 1.1 }), 26);
    }
    // Strip that follows the track between two sideways offsets.
    strip(o1, o2, y1, y2, uv, mat) {
      const T = this.t, p = [], u = [], ix = []; for (let i = 0; i <= T.n; i++) { const L = T.line[T.w(i)], a = T.at(i, typeof o1 === 'function' ? o1(L) : o1), b = T.at(i, typeof o2 === 'function' ? o2(L) : o2); p.push(a.x, y1, a.z, b.x, y2, b.z); const v = i * T.ds / uv; u.push(0, v, mat.userData.across || 1, v); if (i < T.n) { const k = i * 2; ix.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(ix); g.computeVertexNormals(); const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.s.add(m); return m;
    }
    road() {
      const T = this.t, D = THREE.DoubleSide, tar = LK.vary(std({ map: SF.asphalt, normalMap: SF.asphaltN, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.86, side: D, envMapIntensity: 0.8 }), 0.031, 0.55), lift = k => ({ depthWrite: false, transparent: true, polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k }); tar.userData.across = 14 / 2.4;
      this.strip(-HALF - 0.4, HALF + 0.4, 0, 0, 2.4, tar);
      // rubber laid on the racing line, fading at its edges, with darker tracks for the wheels
      const rubT = tex(128, 512, (c, w, h) => { const im = c.createImageData(w, h), n = LK.fbm(128, 4, 5); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = x / w, i = (y * w + x) * 4, e = Math.min(1, Math.min(u, 1 - u) * 5), tr = Math.exp(-((u - 0.32) ** 2) / 0.006) + Math.exp(-((u - 0.68) ** 2) / 0.006); im.data[i] = im.data[i + 1] = 16; im.data[i + 2] = 18; im.data[i + 3] = 255 * e * (0.30 + tr * 0.34) * (0.65 + n[(y >> 2) * 128 + x] * 0.7); } c.putImageData(im, 0, 0); });
      this.strip(o => o - 1.9, o => o + 1.9, 0.006, 0.006, 60, std(Object.assign({ map: rubT, side: D, roughness: 0.6 }, lift(3)))).renderOrder = 1;
      const worn = tex(64, 512, (c, w, h) => { const n = LK.fbm(64, 8, 4), im = c.createImageData(w, h); for (let i = 0; i < w * h; i++) { const k = n[(i % (64 * 64))]; im.data[i * 4] = 226; im.data[i * 4 + 1] = 227; im.data[i * 4 + 2] = 222; im.data[i * 4 + 3] = k > 0.30 ? 235 : 110; } c.putImageData(im, 0, 0); });
      for (const s of [-1, 1]) {
        const wall = HALF + this.t.runoff, line = std(Object.assign({ map: worn, side: D, roughness: 0.7 }, lift(4))); this.strip(s * (HALF - 0.22), s * (HALF - 0.04), 0.008, 0.008, 9, line).renderOrder = 2;
        // steel barrier: three-wave rail on posts, stained by weather
        const rail = canvasRail(), steel = std({ map: rail[0], normalMap: rail[1], normalScale: new THREE.Vector2(1.4, 1.4), roughness: 0.42, metalness: 0.72, side: D }); if (T.def.street) { const conc = std({ side: D, roughness: 0.9, map: tex(256, 256, (c, w, h) => { c.fillStyle = '#c4c0b6'; c.fillRect(0, 0, w, h); const n = LK.fbm(256, 6, 5), im = c.getImageData(0, 0, w, h); for (let i = 0; i < w * h; i++) { const k = 0.72 + n[i] * 0.55; for (let j = 0; j < 3; j++) im.data[i * 4 + j] *= k; } c.putImageData(im, 0, 0); c.fillStyle = '#5c5850'; c.fillRect(0, 0, w, 4); c.fillRect(0, h / 2, w, 4); c.fillStyle = s > 0 ? '#1d5f86' : '#a3242c'; c.fillRect(w * 0.80, 0, w * 0.2, h); }) }); this.strip(s * (wall - 0.16), s * wall, 0, 1.12, 8, conc); this.strip(s * wall, s * (wall + 0.2), 1.12, 1.12, 8, conc); } else this.strip(s * wall, s * wall, 0.12, 1.06, 4, steel).castShadow = false;
        const fence = std({ side: D, transparent: true, alphaTest: 0.12, roughness: 0.5, metalness: 0.6, map: tex(512, 512, (c, w) => { c.strokeStyle = 'rgba(150,158,164,.85)'; c.lineWidth = 2; for (let i = 0; i < w; i += 32) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, w); c.moveTo(0, i); c.lineTo(w, i); c.stroke(); } c.fillStyle = '#80888d'; c.fillRect(0, 0, 16, w); c.fillRect(0, 0, w, 7); c.fillRect(0, w / 2, w, 5); }) }); this.strip(s * (wall + 0.12), s * (wall + 0.12), 1.06, 3.4, 4, fence);
      }
      const b = new Bag(); for (let i = 0; i < T.n; i++) { if (Math.abs(T.k[i]) < 0.0035) continue; for (const s of [-1, 1]) { const P = (j, o, y) => { const q = T.at(j, s * o); return [q.x, y, q.z]; }; b.quad(P(i, HALF, 0.01), P(i + 1, HALF, 0.01), P(i + 1, HALF + 1.2, 0.07), P(i, HALF + 1.2, 0.07), (i >> 1) % 2 ? '#8e1119' : '#c9c8c3'); } }
      const P = (s, o) => { const q = T.pos(s, o); return [q.x, 0.012, q.z]; }, cell = HALF * 2 / 20; for (let r = 0; r < 4; r++) for (let k = 0; k < 20; k++) b.quad(P(r * cell, -HALF + k * cell), P((r + 1) * cell, -HALF + k * cell), P((r + 1) * cell, -HALF + (k + 1) * cell), P(r * cell, -HALF + (k + 1) * cell), (r + k) % 2 ? '#101314' : '#f4f6f6');
      for (let i = 0; i < 8; i++) { const s = -(12 + i * 9) + 2.9, o = i % 2 ? 3 : -3; b.quad(P(s, o - 1.2), P(s + 0.2, o - 1.2), P(s + 0.2, o + 1.2), P(s, o + 1.2), '#f4f6f6'); }
      const flat = b.mesh(); flat.receiveShadow = true; flat.position.y = 0.004; this.s.add(flat);
    }
    props() {
      const T = this.t, b = new Bag(), S = this.s, m = new THREE.Matrix4(), put = (s, o) => T.pos(s, o);
      const add = (mesh, p, y, turn) => { mesh.position.set(p.x, y || 0, p.z); mesh.rotation.y = p.h + (turn || 0); S.add(mesh); return mesh; };
      // start gantry with five lights
      const g = new Bag(); for (const s of [-1, 1]) g.box(s * 10, 4, 0, 0.5, 8, 0.5, '#2a3235'); g.box(0, 7.4, 0, 20.5, 1.5, 0.7, '#0c1011'); g.box(0, 8.25, 0, 20.5, 0.16, 0.8, '#00d7c3'); add(g.mesh(), put(16, 0)).castShadow = true;
      this.lamps = Array.from({ length: 5 }, (_, i) => { const l = new THREE.Mesh(new THREE.CircleGeometry(0.52, 20), new THREE.MeshBasicMaterial({ color: '#2a0508', toneMapped: false })); const o = new THREE.Group(); l.rotation.y = Math.PI; l.position.set(-(i - 2) * 1.7, 7.4, -0.4); o.add(l); add(o, put(16, 0)); return l; });
      // grandstands with a crowd
      const crowd = LK.crowd(); crowd.repeat.set(1.6, 1);
      for (const [s, side] of T.def.street ? [[-90, -1], [-160, -1], [190, -1], [255, -1]] : [[70, 1], [140, 1], [210, 1], [-90, -1], [-160, -1], [880, -1], [2150, 1], [3100, -1]]) { const o = side * (HALF + this.t.runoff + 11), p = put(s, o), seat = new THREE.Mesh(new THREE.PlaneGeometry(60, 15), std({ map: crowd, side: THREE.DoubleSide, roughness: 0.95 })); const G = new THREE.Group(); seat.rotation.set(0, side * Math.PI / 2, 0, 'YXZ'); seat.rotateX(-0.62); seat.position.y = 6.4; G.add(seat); const f = new Bag(); f.box(-side * 6, 6.5, 0, 0.4, 13, 60, '#6b7276'); f.box(-side * 1, 14.2, 0, 13, 0.3, 62, '#c3c9cc'); f.box(side * 4.6, 14.2, 0, 0.35, 0.8, 62, '#00a89a'); for (let i = -2; i < 3; i++) f.box(-side * 5.6, 10, i * 14, 0.4, 8, 0.4, '#8f9b9f'); G.add(f.mesh()); add(G, p); }
      // pit building on the right of the straight, clear of the stands
      { const f = new Bag(); f.box(0, 3.5, 0, 9, 7, 120, '#dfe5e6'); f.box(0, 7.3, 0, 11, 0.5, 124, '#1d2527'); for (let i = -7; i < 8; i++) f.box(4.55, 1.7, i * 7.8, 0.1, 3.2, 5.6, '#141a1c'); f.box(4.6, 5.3, 0, 0.1, 1.5, 118, '#0b5c57'); add(f.mesh(), put(90, -(HALF + this.t.runoff + 12)), 0, Math.PI); }
      // distance boards and corner arrows
      const board = (txt, bg, fg, w, h) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), std({ side: THREE.DoubleSide, roughness: 0.55, map: tex(256, 128, (c, W, H) => { c.fillStyle = bg; c.fillRect(0, 0, W, H); c.fillStyle = fg; if (txt === '>' || txt === '<') { for (let i = 0; i < 3; i++) { const x = 40 + i * 75, d = txt === '>' ? 1 : -1; c.beginPath(); c.moveTo(x - 20 * d + 10, 14); c.lineTo(x + 8 * d + 10, 14); c.lineTo(x + 38 * d + 10, 64); c.lineTo(x + 8 * d + 10, 114); c.lineTo(x - 20 * d + 10, 114); c.lineTo(x + 10 * d + 10, 64); c.fill(); } } else { c.font = '700 104px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, W / 2, H / 2 + 6); } }) }));
      let last = -999; for (let i = 0; i < T.n; i++) { const v = T.v[i], prev = T.v[T.w(i - 30)]; if (Math.abs(T.k[i]) > 0.006 && prev - v > 14 && v < 62 && T.v[T.w(i + 2)] >= v && i * T.ds - last > 140) { last = i * T.ds; const right = T.k[i] > 0; let on = i; while (Math.abs(T.k[T.w(on)]) > 0.004 && i - on < 40) on--; for (const d of [150, 100, 50]) { const q = board(String(d), '#f4f6f6', '#101314', 2.2, 1.1); const G = new THREE.Group(); q.rotation.y = Math.PI; q.position.y = 1.5; G.add(q); add(G, put(on * T.ds - d, (right ? -1 : 1) * Math.min(HALF + 4, HALF + T.runoff - 0.5))); } const a = board(right ? '>' : '<', '#e02433', '#ffffff', 9, 2.2), G = new THREE.Group(); a.rotation.y = Math.PI; a.position.y = 2.1; G.add(a); add(G, put(on * T.ds + 42, (right ? -1 : 1) * (HALF + this.t.runoff - 0.5))); } }
      // trees and light poles
      const spots = []; if (T.def.street) this.town(put, m); else for (let i = 0; i < 3600 && spots.length < 900; i++) { const x = this.mid[0] + (rand() - 0.5) * 1900, z = this.mid[1] + (rand() - 0.5) * 2100; let d = 1e9; for (let j = 0; j < T.n; j += 4) d = Math.min(d, Math.hypot(x - T.x[j], z - T.z[j])); if (d > 48 && d < 260 && x < 62) spots.push([x, z, 0.7 + rand() * 0.9]); }
      { const map = LK.trees(), bark = std({ map, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.6 }); bark.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 geometryNormal = normal;'); }; for (let kind = 0; kind < 4; kind++) {
        const P = [], N = [], U = []; for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI, x = Math.cos(a) * 5.2, z = Math.sin(a) * 5.2, q = [[-x, 0, -z, 0, 0], [x, 0, z, 1, 0], [x, 14, z, 1, 1], [-x, 14, -z, 0, 1]]; for (const i of [0, 1, 2, 0, 2, 3]) { P.push(q[i][0], q[i][1], q[i][2]); N.push(0, 1, 0); U.push((kind + 0.01 + q[i][3] * 0.98) / 4, q[i][4]); } }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); const own = spots.filter((_, i) => i % 4 === kind), M = new THREE.InstancedMesh(g, bark, own.length), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0); M.frustumCulled = false;
        own.forEach(([x, z, k], i) => { const t = k * 0.85; m.compose(new THREE.Vector3(x, -0.1, z), q.setFromAxisAngle(up, rand() * 6.28), new THREE.Vector3(t * (0.85 + rand() * 0.4), t, t)); M.setMatrixAt(i, m); const v = 0.75 + rand() * 0.5; M.setColorAt(i, new THREE.Color(v, v * (0.95 + rand() * 0.1), v * 0.95)); }); S.add(M); } }
      for (let s = 0; s < T.len; s += 95) { const p = put(s, (s / 95 % 2 ? 1 : -1) * (HALF + this.t.runoff + 2.5)); b.box(p.x, 7, p.z, 0.3, 14, 0.3, '#8f9b9f'); b.box(p.x, 14.2, p.z, 2.6, 0.5, 0.9, '#d5dbde'); } S.add(b.mesh());
      // advertising boards on the straight, all invented names
      const ads = std({ roughness: 0.5, map: tex(2048, 128, (c, w, h) => { [['SOLBAY', '#0d3c5c', '#fff'], ['ORBITA TYRES', '#e0b020', '#14181a'], ['kitewave', '#f2f4f4', '#00948a'], ['LUMO', '#14181a', '#fff'], ['อ่าวอาทิตย์ GP', '#b3202b', '#fff'], ['NORTHPIER', '#22586a', '#fff']].forEach(([t, b0, f0], i) => { const x = i * w / 6; c.fillStyle = b0; c.fillRect(x, 0, w / 6, h); c.fillStyle = f0; c.font = '700 62px "Saira Semi Condensed","IBM Plex Sans Thai",Arial,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, x + w / 12, h / 2 + 4, w / 6 - 30); }); }) }); for (let k = 0; k < 6; k++) for (const side of [-1, 1]) { const q = new THREE.Mesh(new THREE.PlaneGeometry(48, 1.1), ads); q.rotation.y = side * Math.PI / 2; const G = new THREE.Group(); G.add(q); q.position.y = 0.62; add(G, put(40 + k * 70, side * (HALF + this.t.runoff - 0.12))); }
      const post = new Bag(); post.box(0, 0.4, 0, 0.12, 0.8, 0.12, '#dfe5e6'); post.box(0, 0.86, 0, 0.13, 0.14, 0.13, '#e02433'); const pg = post.mesh(), np = T.def.street ? 0 : Math.floor(T.len / 12) * 2, PM = new THREE.InstancedMesh(pg.geometry, paint, np); for (let i = 0; i < np; i++) { const p = put((i >> 1) * 12, (i % 2 ? 1 : -1) * (HALF + 2.4)); m.makeRotationY(p.h).setPosition(p.x, 0, p.z); PM.setMatrixAt(i, m); } PM.frustumCulled = false; S.add(PM);
    }
    // Beach town: coconut palms and umbrellas by the sea, shophouses and towers along the streets, a wooded headland to the north.
    town(put, m) {
      const T = this.t, S = this.s, edge = HALF + T.runoff, far = (x, z) => { let d = 1e9; for (let j = 0; j < T.n; j += 3) d = Math.min(d, (x - T.x[j]) ** 2 + (z - T.z[j]) ** 2); return Math.sqrt(d); }, q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), P3 = (x, y, z) => new THREE.Vector3(x, y, z);
      const many = (g, mat, list) => { const M = new THREE.InstancedMesh(g, mat, list.length); list.forEach(([x, y, z, a, sx, sy, sz, col], i) => { m.compose(P3(x, y, z), q.setFromAxisAngle(up, a), P3(sx, sy, sz)); M.setMatrixAt(i, m); if (col) M.setColorAt(i, new THREE.Color(col).convertSRGBToLinear()); }); M.frustumCulled = false; S.add(M); return M; };
      const sprite = (u0, u1, w, h) => { const P = [], N = [], U = []; for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI, x = Math.cos(a) * w / 2, z = Math.sin(a) * w / 2, r = [[-x, 0, -z, u0, 0], [x, 0, z, u1, 0], [x, h, z, u1, 1], [-x, h, -z, u0, 1]]; for (const i of [0, 1, 2, 0, 2, 3]) { P.push(r[i][0], r[i][1], r[i][2]); N.push(0, 1, 0); U.push(r[i][3], r[i][4]); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); return g; };
      const leafy = map => { const b = std({ map, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.6 }); b.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 geometryNormal = normal;'); }; return b; };
      const palm = [[], []]; for (let z = -420; z < 660; z += 9) for (const x of [-13 - rand() * 2, -24 - rand() * 12]) if (rand() > 0.22 && far(x, z) > edge + 1.5) { const k = 0.8 + rand() * 0.45; palm[rand() * 2 | 0].push([x, -0.1, z, rand() * 6, k, k, k]); }
      for (let s = 700; s < T.len - 300; s += 26) { const sd = rand() > 0.5 ? 1 : -1, p = put(s, sd * (edge + 3)); if (far(p.x, p.z) > edge + 2) palm[0].push([p.x, 0, p.z, rand() * 6, 0.75, 0.75, 0.75]); }
      const pm = leafy(LK.palms()); pm.color.set('#c4c8b4'); palm.forEach((l, k) => many(sprite(k / 2 + 0.005, k / 2 + 0.495, 10, 11), pm, l));
      // rows of beach umbrellas with deck chairs
      const shade = [], pole = [], chair = []; for (let z = -400; z < 640; z += 4.4) for (let r = 0; r < 4; r++) { if (rand() < 0.12) continue; const x = -33 - r * 5.5 + rand(), Z = z + rand(); shade.push([x, 1.95, Z, rand(), 1, 1, 1, ['#b5232e', '#1d6fa3', '#e0b12b', '#1c8a5a', '#d9d4c8', '#c75a1e'][(Math.floor(z / 40) + r + 20) % 6]]); pole.push([x, 1, Z, 0, 1, 1, 1]); chair.push([x - 0.8, 0.28, Z + 0.6, rand() - 0.5, 1, 1, 1]); }
      const cone = new THREE.ConeGeometry(1.75, 0.62, 8, 1, true); many(cone, std({ side: THREE.DoubleSide, roughness: 0.85 }), shade); many(new THREE.CylinderGeometry(0.03, 0.03, 2, 5), std({ color: '#d8d8d4' }), pole); many(new THREE.BoxGeometry(0.6, 0.12, 1.5), std({ color: '#c9b08a' }), chair);
      // buildings, kept clear of every street
      const map = LK.fronts(), wall = std({ map, roughness: 0.82 }), kinds = Array.from({ length: 6 }, (_, k) => { const g = new THREE.BoxGeometry(1, 1, 1), u = g.attributes.uv, n = g.attributes.normal; g.translate(0, 0.5, 0); for (let i = 0; i < u.count; i++) if (Math.abs(n.getY(i)) > 0.5) u.setXY(i, (k + 0.02) / 6, 0.985); else u.setX(i, (k + 0.004 + u.getX(i) * 0.992) / 6); return g; }), lists = kinds.map(() => []), used = [];
      const build = (x, z, a, w, h, d, k) => { const r = Math.hypot(w, d) / 2; if (x < 4 || far(x, z) < edge + Math.min(w, d) / 2 + 3 || used.some(o => Math.hypot(x - o[0], z - o[1]) < (r + o[2]) * 0.74)) return; used.push([x, z, r]); lists[k].push([x, 0, z, a, w, h, d]); };
      for (let s = 0; s < T.len; s += 9) for (const sd of [-1, 1]) { const p = put(s, sd * (edge + 12)); build(p.x, p.z, p.h + Math.PI / 2, 9 + rand() * 1.5, 12 + rand() * 4, 11, rand() * 4 | 0); }
      for (let i = 0; i < 420; i++) { const x = 30 + rand() * 900, z = -700 + rand() * 1700; rand() > 0.72 ? build(x, z, rand() * 0.3, 24, 34 + rand() * 46, 18, 4 + (rand() * 2 | 0)) : build(x, z, rand() * 0.2, 11, 10 + rand() * 7, 12, rand() * 4 | 0); }
      lists.forEach((l, k) => { const M = many(kinds[k], wall, l); M.castShadow = M.receiveShadow = true; });
      // headland
      const hill = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24, 0, 6.2832, 0, Math.PI / 2), LK.vary(std({ map: SF.grass, color: '#8f9a78', roughness: 1 }), 0.05, 1)); hill.material.map = SF.grass; { const u = hill.geometry.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 260, u.getY(i) * 80); } hill.scale.set(310, 120, 250); hill.position.set(150, -6, -980); S.add(hill);
      const woods = [[], [], []]; for (let i = 0; i < 900; i++) { const a = rand() * 6.28, r = Math.sqrt(rand()) * 0.97, k = 0.9 + rand() * 0.8; woods[i % 3].push([150 + Math.cos(a) * r * 310, -7 + Math.sqrt(1 - r * r) * 120, -980 + Math.sin(a) * r * 250, rand() * 6, k, k, k]); } const tm = leafy(LK.trees()); woods.forEach((l, k) => many(sprite((k + 0.01) / 4, (k + 0.99) / 4, 11, 14), tm, l));
    }
    // Everything that repeats on every car is drawn in four calls.
    parts() {
      const I = (g, m, n) => { const x = new THREE.InstancedMesh(g, m, n); x.frustumCulled = false; this.s.add(x); return x; }; this.slots = [this.me, ...this.riv];
      this.iTyre = I(wheelGeo, rubber, 32); this.iTyre.castShadow = true; this.iRim = I(rimGeo, rimMat, 32); this.iLamp = I(new THREE.BoxGeometry(0.16, 0.2, 0.03), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), 8);
      const pl = new THREE.PlaneGeometry(2.7, 6.6); pl.rotateX(-Math.PI / 2); this.iShadow = I(pl, new THREE.MeshBasicMaterial({ map: tex(64, 64, c => { const q = c.createRadialGradient(32, 32, 8, 32, 32, 32); q.addColorStop(0, 'rgba(0,0,0,.62)'); q.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = q; c.fillRect(0, 0, 64, 64); }), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }), 8);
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
      const carbonT = LK.wrap(LK.canvas(64, 64, c => { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const on = (x + y) % 4 < 2, g = c.createLinearGradient(x * 8, y * 8, x * 8 + (on ? 8 : 0), y * 8 + (on ? 0 : 8)); g.addColorStop(0, on ? '#34383a' : '#141617'); g.addColorStop(1, on ? '#222526' : '#1b1e1f'); c.fillStyle = g; c.fillRect(x * 8, y * 8, 8, 8); } }), false, 14, 14);
      const dark = new THREE.MeshPhysicalMaterial({ map: carbonT, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.12 }), C = new THREE.Group(), tube = (pts, r, mat, flat) => { const t = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), 48, r, 16), mat); if (flat) t.scale.set(...flat); return t; }, haloM = new THREE.MeshPhysicalMaterial({ color: '#15181a', roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.08 });
      C.add(tube([[-0.40, 0.90, -0.35], [-0.40, 0.975, -0.05], [-0.35, 1.0, 0.32], [-0.19, 1.005, 0.62], [0, 1.005, 0.70], [0.19, 1.005, 0.62], [0.35, 1.0, 0.32], [0.40, 0.975, -0.05], [0.40, 0.90, -0.35]], 0.021, haloM)); { const p = tube([[0, 1.0, 0.70], [0, 0.82, 0.82], [0, 0.56, 0.98]], 0.017, haloM); p.scale.x = 0.42; C.add(p); }
      const W = this.sw = new THREE.Group(), c = this.dash = document.createElement('canvas'); c.width = 512; c.height = 288; this.dashTex = new THREE.CanvasTexture(c); this.dashTex.encoding = THREE.sRGBEncoding; this.dashTex.anisotropy = 8;
      const sh = new THREE.Shape(); sh.moveTo(-0.085, 0.074); sh.bezierCurveTo(-0.04, 0.082, 0.04, 0.082, 0.085, 0.074); sh.bezierCurveTo(0.118, 0.070, 0.128, 0.052, 0.128, 0.025); sh.lineTo(0.122, -0.030); sh.bezierCurveTo(0.118, -0.062, 0.09, -0.078, 0.06, -0.080); sh.bezierCurveTo(0.03, -0.070, -0.03, -0.070, -0.06, -0.080); sh.bezierCurveTo(-0.09, -0.078, -0.118, -0.062, -0.122, -0.030); sh.lineTo(-0.128, 0.025); sh.bezierCurveTo(-0.128, 0.052, -0.118, 0.070, -0.085, 0.074);
      const pg = new THREE.ExtrudeGeometry(sh, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 4, curveSegments: 16 }); pg.translate(0, 0, -0.007); const plate = new THREE.Mesh(pg, dark); dark.map.repeat.set(30, 30); W.add(plate);
      const bez = new THREE.Mesh(new THREE.BoxGeometry(0.148, 0.087, 0.006), std({ color: '#050606', roughness: 0.25 })); bez.position.set(0, 0.012, -0.0145); const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.138, 0.0776), new THREE.MeshBasicMaterial({ map: this.dashTex, fog: false, toneMapped: false })); scr.rotation.y = Math.PI; scr.position.set(0, 0.012, -0.0177); W.add(bez, scr);
      const rubberM = std({ color: '#17191a', roughness: 0.92 }), suede = std({ color: '#dfe3e3', roughness: 0.95, envMapIntensity: 0.7 }), palm = std({ color: '#15181a', roughness: 0.95 }), suit = std({ color: '#1a1e21', roughness: 0.96, envMapIntensity: 0.7 }), trim = std({ color: LA, roughness: 0.8 }), cap = (r, l, mat) => new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 6, 14), mat), metal = std({ color: '#b9c0c3', roughness: 0.25, metalness: 0.9 });
      const knob = (x, y, r, col) => { const a = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.35, r * 1.45, 0.005, 22), metal), b = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, 0.011, 22), std({ color: col, roughness: 0.35 })); for (const k of [a, b]) { k.rotation.x = Math.PI / 2; } a.position.set(x, y, -0.0145); b.position.set(x, y, -0.018); W.add(a, b); };
      [['#c21d28', -0.089, 0.048], ['#e8b21e', -0.092, 0.020], ['#1d9b55', -0.089, -0.010], ['#2563c9', 0.089, 0.048], ['#f0f0ee', 0.092, 0.020], ['#d9661c', 0.089, -0.010]].forEach(([k, x, y]) => knob(x, y, 0.0068, k)); for (const x of [-0.052, 0, 0.052]) { knob(x, -0.050, 0.0105, '#1c1f21'); const m = new THREE.Mesh(new THREE.BoxGeometry(0.0022, 0.010, 0.002), std({ color: '#ffffff' })); m.position.set(x, -0.046, -0.0245); W.add(m); }
      for (const s of [-1, 1]) {
        const grip = tube([[s * 0.128, 0.066, 0.002], [s * 0.146, 0.035, 0], [s * 0.147, -0.02, 0], [s * 0.130, -0.066, 0.002]], 0.0165, rubberM); W.add(grip);
        const hand = new THREE.Group(); hand.position.set(s * 0.147, 0.0, 0); const back = new THREE.Mesh(new THREE.SphereGeometry(0.036, 24, 18), suede); back.scale.set(0.62, 1.18, 0.92); back.position.set(s * 0.022, -0.004, -0.010); hand.add(back);
        for (let k = 0; k < 4; k++) { const y = 0.036 - k * 0.0215, f = tube([[s * 0.026, y, -0.018], [s * 0.020, y + 0.002, 0.016], [-s * 0.004, y + 0.003, 0.026], [-s * 0.020, y + 0.002, 0.012]], 0.0098 - k * 0.0005, k === 1 ? palm : suede); hand.add(f); }
        const th = tube([[s * 0.022, 0.020, -0.024], [s * 0.004, 0.036, -0.030], [-s * 0.016, 0.042, -0.023]], 0.0112, suede); hand.add(th); const seam = cap(0.0035, 0.045, trim); seam.position.set(s * 0.040, -0.004, -0.020); hand.add(seam); W.add(hand);
        const A = new THREE.Vector3(s * 0.172, -0.030, -0.022), E = new THREE.Vector3(s * 0.225, -0.225, -0.270), dir = E.clone().sub(A), L = dir.length(), prof = []; for (let k = 0; k <= 26; k++) { const t = k / 26; prof.push(new THREE.Vector2(0.027 + t * 0.026 + Math.sin(t * 34 + s) * 0.0016 * (1 - t * 0.4) + Math.sin(t * 13) * 0.002, t * L)); }
        const arm = new THREE.Mesh(new THREE.LatheGeometry(prof, 28), suit); arm.position.copy(A); arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()); const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.0315, 0.0305, 0.026, 28), palm); cuff.position.y = 0.006; arm.add(cuff); const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.0325, 0.0320, 0.006, 28), trim); stripe.position.y = 0.022; arm.add(stripe); W.add(arm);
      }
      C.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = false; });
      W.position.set(0, 0.665, 0.50); W.rotation.x = 0.30; C.add(W); this.me.add(C); this.cock = C; this.parts();
      const mc = this.mirror = document.createElement('canvas'); mc.width = 256; mc.height = 48; this.mirrorTex = new THREE.CanvasTexture(mc); this.mirrorTex.encoding = THREE.sRGBEncoding; for (const s of [-1, 1]) { const q = new THREE.PlaneGeometry(0.155, 0.066), u = q.attributes.uv; for (let i = 0; i < 4; i++) u.setX(i, (s > 0 ? 0 : 0.5) + u.getX(i) * 0.5); const m = new THREE.Mesh(q, new THREE.MeshBasicMaterial({ map: this.mirrorTex, fog: false, toneMapped: false })); m.rotation.y = Math.PI; m.position.set(s * 0.60, 0.725, 0.634); C.add(m); }
      this.mark = new THREE.Mesh(new THREE.OctahedronGeometry(0.3), new THREE.MeshBasicMaterial({ color: '#ff2b3a', fog: false, toneMapped: false })); this.mark.scale.y = 1.5; this.mark.visible = false; this.s.add(this.mark);
      this.ghost = makeCar('#00d7c3', '#bffaf3', false, ''); this.ghost.children[0].material = new THREE.MeshBasicMaterial({ color: '#00d7c3', transparent: true, opacity: 0.28, depthWrite: false }); this.ghost.visible = false; this.s.add(this.ghost);
    }
    guide() {
      const s = new THREE.Shape(); s.moveTo(-0.55, 0); s.lineTo(0, 0.95); s.lineTo(0.55, 0); s.lineTo(0.55, 0.7); s.lineTo(0, 1.65); s.lineTo(-0.55, 0.7); const g = new THREE.ShapeGeometry(s); g.rotateX(Math.PI / 2); // points to +z
      this.gm = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }), 44); this.gm.frustumCulled = false; this.gm.setColorAt(0, new THREE.Color()); this.s.add(this.gm); this.mm = new THREE.Matrix4(); this.cols = ['#00e0cb', '#f2c14e', '#ff2b3a'].map(k => new THREE.Color(k).convertSRGBToLinear());
    }

    // What is behind, as simple shapes: sky, road, and a block for each car.
    drawMirror(race) {
      const c = this.mirror.getContext('2d'), K = 0; c.fillStyle = '#8fb0d6'; c.fillRect(0, 0, 256, 12); c.fillStyle = '#b9c6d2'; c.fillRect(0, 12, 256, 8); c.fillStyle = '#56663a'; c.fillRect(0, 20, 256, 28);
      for (const o of [0, 128]) { c.fillStyle = '#4b4f52'; c.beginPath(); c.moveTo(o + 58, 20); c.lineTo(o + 70, 20); c.lineTo(o + 120, 48); c.lineTo(o + 8, 48); c.fill(); }
      this.riv.forEach((m, i) => { const r = race.rivals[i]; if (!r) return; const d = race.prog - r.prog; if (d < 2 || d > 70) return; const w = Math.min(90, 260 / d), y = 20 + Math.min(22, 70 / d), side = (r.off - race.lat) * 60 / d; for (const o of [0, 128]) { c.save(); c.beginPath(); c.rect(o, 0, 128, 48); c.clip(); c.fillStyle = '#111'; c.fillRect(o + 64 - side - w / 2, y - w * 0.22, w, w * 0.26); c.fillStyle = m.paint; c.fillRect(o + 64 - side - w * 0.28, y - w * 0.36, w * 0.56, w * 0.32); c.restore(); } }); this.mirrorTex.needsUpdate = true;
    }
    resize() { const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (w !== this.w || h !== this.h || this.q !== this.ratio) { this.w = w; this.h = h; this.q = this.ratio; this.r.setPixelRatio(this.ratio); this.r.setSize(w, h, false); this.c.aspect = w / Math.max(1, h); } }
    drawDash(car) {
      const c = this.dash.getContext('2d'), x = car.rpm / car.spec.max; c.setTransform(4 / 3, 0, 0, 4 / 3, 0, 0); c.fillStyle = '#000'; c.fillRect(0, 0, 384, 216);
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
      if (this.cam === 'drone' && !show) {                                     // FPV drone: follows the road behind the car, banks late, drifts on the air
        const D = this.dr || (this.dr = { s: race.prog - 13, o: race.lat, y: 5, r: 0 }), w = still ? 0 : 1, t = performance.now() / 1000, e = k => 1 - Math.exp(-dt * k); if (Math.abs(D.s - race.prog) > 60) { D.s = race.prog - 13; D.o = race.lat; }
        const want = race.prog - (8.2 + v * 0.035); D.s += v * dt; D.s += (want - D.s) * e(4); D.o += (Math.max(-6, Math.min(6, race.lat * 0.75)) - D.o) * e(2.2); D.y += (4.1 + v * 0.012 - D.y) * e(1.5); D.r += ((race.latG || 0) * 0.085 - D.r) * e(3);
        const p = T.pos(D.s, D.o + Math.sin(t * 0.9) * 0.35 * w); C.position.set(p.x, D.y + Math.sin(t * 1.7) * 0.16 * w + rx, p.z); C.up.set(0, 1, 0); C.lookAt(...at(7, 0.4, 0)); C.rotateZ(-D.r + Math.sin(t * 1.3) * 0.012 * w); this.bank = D.r;
      }
      if (show) { this.orbit = (this.orbit || 0) + (still ? 0 : dt * 0.14); const a = race.h + 0.5 + this.orbit, d = port ? 7.6 : 6.4; C.position.set(race.x + Math.sin(a) * d, 1.7, race.z + Math.cos(a) * d); C.up.set(0, 1, 0); const sx = port ? 0 : 1.9, r = [Math.cos(a), -Math.sin(a)]; C.lookAt(race.x - r[0] * sx, port ? -1.1 : 0.45, race.z - r[1] * sx); }
      const base = show ? (port ? 62 : 48) : port ? (cock ? 82 : this.cam === 'drone' ? 80 : 74) : (cock ? 62 : this.cam === 'drone' ? 74 : 56); this.fov += (base + (still ? 0 : show ? 0 : 20 * (v / 98) ** 2 + (car.boost ? 6 : 0)) - this.fov) * Math.min(1, dt * 4); C.fov = this.fov; C.updateProjectionMatrix(); this.ridge.position.set(C.position.x, 118, C.position.z);
      // the sun's shadow camera rides along, moved in whole texels so edges do not crawl
      const tx = 48 / 2048, fx = Math.round((race.x + sh * 9) / tx) * tx, fz = Math.round((race.z + ch * 9) / tx) * tx; this.sun.target.position.set(fx, 0, fz); this.sun.position.set(fx + this.sunDir.x * 120, this.sunDir.y * 120, fz + this.sunDir.z * 120);
      const face = v > 22 ? this.faceFast : this.face; if (rimMat.map !== face) rimMat.map = face;

      this.gm.visible = race.showLine && !show; if (this.gm.visible) { const s0 = Math.ceil((race.prog + 7) / 5) * 5; for (let i = 0; i < 44; i++) { const s = s0 + i * 5, p = T.pos(s, T.val(T.line, s)), lim = T.val(T.v, s), can = Math.sqrt(lim * lim + 2 * 30 * 0.8 * Math.max(0, s - race.prog - v * 0.15)); this.mm.makeRotationY(p.h).setPosition(p.x, 0.035, p.z); this.gm.setMatrixAt(i, this.mm); this.gm.setColorAt(i, this.cols[v > can + 1 ? 2 : v > can - 7 ? 1 : 0]); } this.gm.instanceMatrix.needsUpdate = true; this.gm.instanceColor.needsUpdate = true; }
      this.r.render(this.s, C);
      if (dt < 0.2) { this.avg = (this.avg || 0.016) * 0.96 + dt * 0.04; if (this.avg > 0.026 && frame % 60 === 0 && !this.fixed) { if (this.ratio > 1) this.ratio = Math.max(1, this.ratio - 0.25); else if (this.shade) { this.shade = false; this.sun.castShadow = false; } else this.ratio = Math.max(0.7, this.ratio - 0.15); this.avg = 0.018; } }   // slower phones get fewer pixels, not fewer frames
    }
  }
  window.TrackScene = Scene;
})();
