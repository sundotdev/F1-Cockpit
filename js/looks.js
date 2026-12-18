/* Surfaces and light for the track screen: photographed sky light (lib/sky.js), physically based
 * materials, and textures computed here (asphalt, grass, water, carbon, trees, crowd, tyres). */
(function () {
  'use strict';
  const rand = (s => () => { s = (s * 16807) % 2147483647; return s / 2147483647; })(90210), TAU = Math.PI * 2;

  // Tileable noise, 0..1, summed over octaves.
  function fbm(n, cells, oct, fall) {
    const out = new Float32Array(n * n); let amp = 1, sum = 0;
    for (let o = 0; o < oct; o++, cells *= 2, amp *= fall || 0.5) {
      const g = Float32Array.from({ length: cells * cells }, rand), k = cells / n; sum += amp;
      for (let y = 0; y < n; y++) { const Y = y * k, y0 = Y | 0, fy = Y - y0, sy = fy * fy * (3 - 2 * fy), a = (y0 % cells) * cells, b = ((y0 + 1) % cells) * cells; for (let x = 0; x < n; x++) { const X = x * k, x0 = X | 0, fx = X - x0, sx = fx * fx * (3 - 2 * fx), c = x0 % cells, d = (x0 + 1) % cells; out[y * n + x] += amp * ((g[a + c] * (1 - sx) + g[a + d] * sx) * (1 - sy) + (g[b + c] * (1 - sx) + g[b + d] * sx) * sy); } }
    }
    for (let i = 0; i < out.length; i++) out[i] /= sum; return out;
  }
  function wrap(c, data, rx, ry) { const t = new THREE.CanvasTexture(c); if (!data) t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 12; if (rx) t.repeat.set(rx, ry); return t; }
  function pixels(n, f) { const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d'), im = x.createImageData(n, n), d = im.data; for (let i = 0; i < n * n; i++) { const q = f(i); d[i * 4] = q[0]; d[i * 4 + 1] = q[1]; d[i * 4 + 2] = q[2]; d[i * 4 + 3] = 255; } x.putImageData(im, 0, 0); return c; }
  function canvas(w, h, f) { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); return c; }
  const bumps = (h, n, k) => pixels(n, i => { const x = i % n, y = (i / n) | 0, dx = (h[y * n + (x + 1) % n] - h[y * n + (x + n - 1) % n]) * k, dy = (h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]) * k, l = 1 / Math.hypot(dx, dy, 1); return [(-dx * l * 0.5 + 0.5) * 255, (dy * l * 0.5 + 0.5) * 255, (l * 0.5 + 0.5) * 255]; });

  // Breaks up visible tiling by mixing in the same texture at a much larger scale.
  const vary = (m, scale, amount) => { m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `vec4 nearC = texture2D(map, vUv); float farC = texture2D(map, vUv * ${scale.toFixed(4)}).g, midC = texture2D(map, vUv * ${(scale * 5.3).toFixed(4)} + .37).g; float lumC = texture2D(map, vUv, 9.).g; diffuseColor.rgb *= nearC.rgb * (1. + ${amount.toFixed(2)} * ((farC + midC) / max(.001, 2. * lumC) - 1.));`); }; m.customProgramCacheKey = () => 'v' + scale + amount; return m; };

  function sky(R) {
    const raw = atob(window.SKY.env), W = 256, H = 128, px = new Uint16Array(W * H * 4), half = THREE.DataUtils.toHalfFloat;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = (y * W + x) * 4, d = ((H - 1 - y) * W + x) * 4, e = Math.pow(2, raw.charCodeAt(s + 3) - 136); for (let k = 0; k < 3; k++) px[d + k] = half(Math.min(30, raw.charCodeAt(s + k) * e)); px[d + 3] = half(1); }
    const t = new THREE.DataTexture(px, W, H, THREE.RGBAFormat, THREE.HalfFloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
    const g = new THREE.PMREMGenerator(R), env = g.fromEquirectangular(t).texture; g.dispose(); t.dispose(); return env;
  }
  const photo = () => new Promise((ok, no) => { const i = new Image(); i.onload = () => { const t = new THREE.Texture(i); t.encoding = THREE.sRGBEncoding; t.needsUpdate = true; t.anisotropy = 4; ok(t); }; i.onerror = no; i.src = window.SKY.photo; });

  // Car skin: two crisp livery edges per surface, clear coat on paint, woven carbon where the colour is near black.
  function carPaint(best) {
    const m = new (best ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.3, metalness: 0.5, envMapIntensity: 1.15 }); if (best) { m.clearcoat = 1; m.clearcoatRoughness = 0.04; }
    m.onBeforeCompile = s => {
      s.vertexShader = 'attribute vec3 colB; attribute vec3 colC; attribute vec2 cut; varying vec3 vB; varying vec3 vC; varying vec2 vCut; varying vec3 vO;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vB = colB; vC = colC; vCut = cut; vO = position;');
      s.fragmentShader = 'varying vec3 vB; varying vec3 vC; varying vec2 vCut; varying vec3 vO; float carb;\n' + s.fragmentShader.replace('#include <color_fragment>', `
        vec2 fw = fwidth(vCut) * .8 + 1e-5; vec3 base = mix(mix(vB, vColor.rgb, smoothstep(-fw.x, fw.x, vCut.x)), vC, smoothstep(-fw.y, fw.y, vCut.y));
        carb = 1. - smoothstep(.0062, .0085, dot(base, vec3(.3333)));
        vec3 q = vO * 240.; float f = length(fwidth(q)); vec2 w = floor(vec2(q.x + q.y, q.z)); float tw = mod(w.x + w.y, 4.) < 2. ? 1. : 0.; base *= mix(1., mix(.55, 1.7, tw), carb * (1. - smoothstep(.35, 1.1, f)));
        float seam = min(min(abs(vO.z - 1.22), abs(vO.z - .555)), min(abs(vO.z + 1.04), abs(vO.z + .36) + step(.52, abs(vO.x)) * 9.)), sw = fwidth(vO.z); base *= mix(1., mix(.25, 1., smoothstep(.0016, .0016 + sw, seam)), (1. - carb) * (1. - smoothstep(.002, .02, sw)));
        diffuseColor.rgb *= base;`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, .58, carb);').replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n material.clearcoat *= mix(1., .22, carb);\n#endif\n').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = mix(metalnessFactor, .0, carb);');
    }; m.customProgramCacheKey = () => 'car' + best; return m;
  }

  // Whole wheel face: rim, spokes with depth, and the lettered tyre wall. blur: smeared round, for speed.
  function wheelFace(blur) {
    const N = 512, face = canvas(N, N, c => {
      c.translate(N / 2, N / 2); const ring = (r, col) => { c.fillStyle = col; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill(); };
      const wall = c.createRadialGradient(0, 0, 160, 0, 0, 256); wall.addColorStop(0, '#0c0d0e'); wall.addColorStop(0.35, '#1d1f20'); wall.addColorStop(0.75, '#191b1c'); wall.addColorStop(1, '#101112'); ring(256, wall); for (let r = 172; r < 250; r += 6) { c.strokeStyle = 'rgba(255,255,255,.035)'; c.lineWidth = 1; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke(); }
      c.strokeStyle = '#e0b020'; c.lineWidth = 7; for (const a of [0.42, 0.42 + Math.PI]) { c.beginPath(); c.arc(0, 0, 226, a, a + 2.3); c.stroke(); }
      c.fillStyle = '#e0b020'; c.font = '700 30px "Saira Semi Condensed",Arial,sans-serif'; c.textAlign = 'center'; for (const o of [0, Math.PI]) [...'ORBITA'].forEach((ch, i) => { c.save(); c.rotate(o + (i - 2.5) * 0.115 + Math.PI / 2 - 1.49 - 0.08); c.fillText(ch, 0, -216); c.restore(); });
      ring(168, '#070808'); const lip = c.createLinearGradient(-160, -160, 160, 160); lip.addColorStop(0, '#f2f4f4'); lip.addColorStop(0.5, '#6d7477'); lip.addColorStop(1, '#c4cacc'); ring(163, lip); ring(153, '#0b0c0d');
      const disc = c.createRadialGradient(0, 0, 20, 0, 0, 110); disc.addColorStop(0, '#26221e'); disc.addColorStop(0.8, '#3a332c'); disc.addColorStop(1, '#14110f'); ring(106, disc);
      for (let i = 0; i < 10; i++) { c.save(); c.rotate(i / 10 * TAU); const g = c.createLinearGradient(-16, 0, 18, 0); g.addColorStop(0, '#9aa1a4'); g.addColorStop(0.3, '#e7eaeb'); g.addColorStop(0.55, '#70777a'); g.addColorStop(1, '#23282a'); c.fillStyle = 'rgba(0,0,0,.55)'; c.beginPath(); c.moveTo(-2, 26); c.lineTo(16, 26); c.lineTo(30, 152); c.lineTo(8, 152); c.fill(); c.fillStyle = g; c.beginPath(); c.moveTo(-9, 24); c.lineTo(9, 24); c.lineTo(17, 154); c.lineTo(-7, 154); c.fill(); c.restore(); }
      ring(34, '#1a1d1e'); ring(27, '#c9ced0'); c.fillStyle = '#3c4245'; c.beginPath(); for (let i = 0; i < 6; i++) c.lineTo(Math.cos(i / 6 * TAU) * 17, Math.sin(i / 6 * TAU) * 17); c.fill();
    });
    return wrap(!blur ? face : canvas(N, N, c => { c.translate(N / 2, N / 2); for (let i = 0; i < 48; i++) { c.globalAlpha = 1 / (i + 1); c.save(); c.rotate(i / 48 * TAU); c.drawImage(face, -N / 2, -N / 2); c.restore(); } }));
  }

  // Trees drawn leaf by leaf, lit from the upper left, four kinds side by side.
  const trees = () => wrap(canvas(1024, 512, (c, W, H) => {
    for (let k = 0; k < 4; k++) {
      const cx = k * 256 + 128, pine = k === 3, hue = [84, 92, 76, 118][k], blobs = []; c.lineCap = 'round';
      const limb = (x, y, a, l, w) => { if (w < 1.2) { blobs.push([x, y, 20 + rand() * 16]); return; } const X = x + Math.cos(a) * l, Y = y + Math.sin(a) * l; c.strokeStyle = `hsl(28,${18 + rand() * 8}%,${17 + rand() * 8}%)`; c.lineWidth = w; c.beginPath(); c.moveTo(x, y); c.lineTo(X, Y); c.stroke(); for (let i = 0; i < 2 + (rand() > 0.5); i++) limb(X, Y, a + (rand() - 0.5) * 1.5, l * (0.68 + rand() * 0.18), w * 0.62); };
      if (pine) { c.fillStyle = '#3a2c22'; c.fillRect(cx - 5, 60, 10, 448); for (let y = 24; y < 470; y += 5) { const r = 8 + (y - 24) * 0.23 * (0.75 + rand() * 0.4); for (let i = 0; i < 34; i++) { const x = (rand() * 2 - 1) * r, l = 14 + (1 - x / r) * 9 * rand(); c.strokeStyle = `hsl(${hue + rand() * 16},${26 + rand() * 12}%,${l}%)`; c.lineWidth = 1.6; c.beginPath(); c.moveTo(cx + x, y); c.lineTo(cx + x + Math.sign(x) * (3 + rand() * 8), y + 4 + rand() * 9); c.stroke(); } } continue; }
      limb(cx, 508, -Math.PI / 2 + (rand() - 0.5) * 0.1, 118, 15); for (let i = 0; i < 26; i++) { const a = rand() * TAU, r = Math.sqrt(rand()); blobs.push([cx + Math.cos(a) * r * 84, 190 + Math.sin(a) * r * 128, 24 + rand() * 22]); }
      blobs.sort((a, b) => b[1] - a[1]); for (const pass of [0, 1, 2]) for (const [x, y, r] of blobs) { const n = pass ? 190 : 260; for (let i = 0; i < n; i++) { const a = rand() * TAU, q = Math.sqrt(rand()) * r * (pass ? 0.92 : 1.1), X = x + Math.cos(a) * q, Y = y + Math.sin(a) * q, lit = (-Math.cos(a) * 0.35 - Math.sin(a) * 0.9) * q / r, high = (330 - Y) / 300, L = pass === 0 ? 9 + rand() * 6 : 14 + high * 9 + lit * 11 + rand() * 9; if (pass && lit < -0.35 && rand() < 0.8) continue; if (Math.abs(X - cx) > 124 || Y < 3) continue; c.fillStyle = `hsla(${hue + (rand() - 0.5) * 22},${27 + rand() * 12}%,${L * 0.92}%,1)`; c.beginPath(); c.ellipse(X, Y, 1.3 + rand() * 2.2, 0.8 + rand() * 1.3, rand() * 3, 0, TAU); c.fill(); } }
    }
  }));

  const palms = () => wrap(canvas(512, 512, c => { for (let k = 0; k < 2; k++) { const cx = k * 256 + 128, lean = k ? -26 : 20, tip = [cx + lean, 128]; for (let y = 508; y > 128; y -= 3) { const t = (508 - y) / 380, x = cx + lean * t * t, w = 8 - t * 3.4, g = c.createLinearGradient(x - w, 0, x + w, 0); g.addColorStop(0, '#9c8a72'); g.addColorStop(0.5, '#7a6a55'); g.addColorStop(1, '#40362b'); c.fillStyle = g; c.fillRect(x - w, y - 3, w * 2, 3.4); if (y % 4 < 1) { c.fillStyle = 'rgba(30,24,18,.45)'; c.fillRect(x - w, y, w * 2, 1.2); } }
    for (const pass of [0, 1]) for (let i = 0; i < 17; i++) { const a = -Math.PI * (i / 16) * 1.24 + 0.38 + (rand() - 0.5) * 0.14, L = 92 + rand() * 26, drop = 46 + rand() * 46, at = t => [tip[0] + Math.cos(a) * L * t, tip[1] + Math.sin(a) * L * t * 0.86 + drop * t * t]; for (let j = 2; j < 46; j++) { const t = j / 46, [x, y] = at(t), [X, Y] = at(t + 0.02), d = Math.atan2(Y - y, X - x), l = (26 * Math.sin(Math.min(1, t * 1.15) * Math.PI) + 5) * (0.8 + rand() * 0.4); for (const s of [-1, 1]) { const b = d + s * (0.95 - t * 0.3) + 0.25; c.strokeStyle = `hsl(${82 + rand() * 20},${30 + rand() * 14}%,${(pass ? 17 : 8) + rand() * 9 + (s < 0 ? 7 : 0)}%)`; c.lineWidth = 1.7; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + Math.cos(b) * l * 0.6, y + Math.sin(b) * l * 0.6, x + Math.cos(b) * l, Math.min(500, y + Math.sin(b) * l + l * 0.28)); c.stroke(); } } c.strokeStyle = '#8f8d4e'; c.lineWidth = 1.8; c.beginPath(); for (let j = 0; j <= 20; j++) c.lineTo(...at(j / 20)); c.stroke(); }
    for (let i = 0; i < 6; i++) { c.fillStyle = `hsl(${40 + rand() * 40},36%,${20 + rand() * 12}%)`; c.beginPath(); c.arc(tip[0] - 10 + rand() * 20, tip[1] + 6 + rand() * 9, 6, 0, TAU); c.fill(); } } }));
  // Town fronts: four shophouse units, then two tower faces. Signs are ordinary trade words.
  const fronts = () => wrap(canvas(1536, 512, (c, W, H) => {
    const stain = (x, w) => { for (let i = 0; i < 46; i++) { c.fillStyle = `rgba(40,34,28,${0.03 + rand() * 0.06})`; c.fillRect(x + rand() * w, rand() * H * 0.7, 1 + rand() * 3, 30 + rand() * 120); } };
    [['#d9d2c2', 'กาแฟสด', '#7a3b22'], ['#b9c7c4', 'อาหารทะเล', '#155e75'], ['#dcc9a4', 'ซักรีด', '#2a5d3c'], ['#cdbfc0', 'ของฝาก', '#a3202c']].forEach(([wall, sign, sc], k) => { const x = k * 256; c.fillStyle = wall; c.fillRect(x, 0, 256, H);
      for (let fl = 0; fl < 3; fl++) { const y = 18 + fl * 112; c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(x, y - 14, 256, 8); c.fillStyle = 'rgba(0,0,0,.28)'; c.fillRect(x, y + 94, 256, 5); for (let i = 0; i < 3; i++) { const X = x + 20 + i * 76; c.fillStyle = '#53595b'; c.fillRect(X - 4, y - 2, 72, 82); const g = c.createLinearGradient(X, y, X + 60, y + 74); g.addColorStop(0, '#8fa9b8'); g.addColorStop(0.45, '#2b3a44'); g.addColorStop(1, '#161f25'); c.fillStyle = g; c.fillRect(X, y + 2, 30, 74); c.fillRect(X + 33, y + 2, 31, 74); if (rand() > 0.55) { c.fillStyle = 'rgba(214,202,178,.75)'; c.fillRect(X, y + 2, 12 + rand() * 18, 74); } } if (rand() > 0.3) { const X = x + 24 + rand() * 170; c.fillStyle = '#d5d7d4'; c.fillRect(X, y + 70, 36, 22); c.fillStyle = '#555'; c.beginPath(); c.arc(X + 12, y + 81, 8, 0, TAU); c.fill(); } }
      c.fillStyle = sc; c.fillRect(x + 8, 352, 240, 40); c.fillStyle = '#fff'; c.font = '700 30px "IBM Plex Sans Thai",Tahoma,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(sign, x + 128, 373); c.fillStyle = '#1b1e20'; c.fillRect(x + 12, 396, 232, 116); for (let i = 0; i < 26; i++) { c.fillStyle = `hsla(${rand() * 60 + 20},${20 + rand() * 40}%,${20 + rand() * 45}%,.8)`; c.fillRect(x + 18 + rand() * 210, 430 + rand() * 60, 6 + rand() * 18, 8 + rand() * 24); } c.fillStyle = 'rgba(160,165,165,.9)'; c.fillRect(x + 12, 396, 232, 18); c.fillStyle = wall; c.fillRect(x, 396, 10, 116); c.fillRect(x + 246, 396, 10, 116); stain(x, 256); });
    for (let k = 0; k < 2; k++) { const x = 1024 + k * 256; c.fillStyle = k ? '#c9cfd0' : '#d8d3c8'; c.fillRect(x, 0, 256, H); for (let y = 8; y < H - 30; y += 34) { c.fillStyle = 'rgba(0,0,0,.2)'; c.fillRect(x, y + 27, 256, 4); for (let i = 0; i < 6; i++) { const X = x + 9 + i * 41, g = c.createLinearGradient(X, y, X + 32, y + 24); g.addColorStop(0, '#7f9db0'); g.addColorStop(0.6, '#27343d'); g.addColorStop(1, '#1a242a'); c.fillStyle = g; c.fillRect(X, y, 32, 23); c.fillStyle = 'rgba(235,238,238,.8)'; c.fillRect(X - 2, y + 15, 36, 2); } } stain(x, 256); }
  }));

  // Distant wooded ridges, hazier with distance, see-through above the ridge line.
  const ridges = () => wrap(canvas(2048, 256, (c, W, H) => {
    [[40, 92, [128, 148, 172]], [92, 70, [98, 124, 136]], [150, 52, [66, 92, 84]]].forEach(([top, amp, col], k) => { const f = fbm(512, 3 + k * 2, 7, 0.52); for (let x = 0; x < W; x++) { const h = top + f[(k * 97 + 3) * 512 + (x >> 2)] * amp * (1 - (x & 3) / 4) + f[(k * 97 + 3) * 512 + ((x >> 2) + 1) % 512] * amp * (x & 3) / 4 + (rand() - 0.5) * (k * 1.6); const g = c.createLinearGradient(0, h, 0, H); g.addColorStop(0, `rgb(${col})`); g.addColorStop(1, `rgb(${col.map((v, i) => v + [42, 38, 34][i] | 0)})`); c.fillStyle = g; c.fillRect(x, h, 1, H - h); } });
  }));

  const crowd = () => wrap(canvas(1024, 512, (c, W, H) => {
    c.fillStyle = '#3b4248'; c.fillRect(0, 0, W, H); const cloth = ['#e9ebea', '#c9cdd0', '#20242a', '#3d4650', '#8c2f35', '#2f4d7a', '#157a74', '#b98a3c', '#6f7b62', '#d7c8b0', '#f0f0ee', '#4c3a5e'], skin = ['#d8a883', '#b98560', '#8c5c3e', '#e6bd9a'];
    for (let y = 0; y < H; y += 32) { const g = c.createLinearGradient(0, y, 0, y + 32); g.addColorStop(0, '#191d20'); g.addColorStop(0.6, '#454d53'); g.addColorStop(0.62, '#7b848a'); g.addColorStop(1, '#5c656b'); c.fillStyle = g; c.fillRect(0, y, W, 32);
      for (let x = 4; x < W; x += 13 + rand() * 4) { if (rand() < 0.13) continue; const Y = y + 9 + rand() * 3, w = 5 + rand() * 1.6; c.fillStyle = cloth[rand() * cloth.length | 0]; c.beginPath(); c.ellipse(x, Y + 12, w, 9, 0, 0, TAU); c.fill(); c.fillStyle = 'rgba(0,0,0,.28)'; c.beginPath(); c.ellipse(x + 2, Y + 14, w * 0.7, 8, 0, 0, TAU); c.fill(); c.fillStyle = skin[rand() * 4 | 0]; c.beginPath(); c.ellipse(x, Y, 3.1, 3.8, 0, 0, TAU); c.fill(); c.fillStyle = rand() > 0.35 ? '#241a14' : cloth[rand() * cloth.length | 0]; c.beginPath(); c.ellipse(x, Y - 1.9, 3.3, 2.5, 0, 0, TAU); c.fill(); if (rand() > 0.88) { c.strokeStyle = skin[rand() * 4 | 0]; c.lineWidth = 2; c.beginPath(); c.moveTo(x - w, Y + 8); c.lineTo(x - w - 1, Y - 6); c.stroke(); } } }
  }));

  function surfaces() {
    const n = 512, fine = fbm(n, 128, 2, 0.7), broad = fbm(n, 4, 6, 0.55), stone = fine.map((v, i) => v * 0.7 + rand() * 0.3), out = {};
    out.asphalt = wrap(pixels(n, i => { const s = stone[i], v = 74 + (s - 0.5) * 34 + (broad[i] - 0.5) * 22 + (s > 0.76 ? 16 : 0); return [v, v * 1.005, v * 1.02]; })); out.asphaltN = wrap(bumps(stone, n, 1.6), true);
    const blades = canvas(n, n, c => { c.fillStyle = '#3c4d1f'; c.fillRect(0, 0, n, n); c.lineCap = 'round'; for (let i = 0; i < 30000; i++) { const x = rand() * n, y = rand() * n, a = rand() * TAU, l = 4 + rand() * 9, b = broad[((y | 0) * n + (x | 0)) % (n * n)], L = 9 + (i / 30000) * 9 + rand() * 7 + (b - 0.5) * 12; c.strokeStyle = `hsl(${74 + rand() * 24 - (b - 0.5) * 26},${28 + rand() * 14}%,${L}%)`; c.lineWidth = 0.7 + rand(); for (const X of x < 14 ? [0, n] : x > n - 14 ? [0, -n] : [0]) for (const Y of y < 14 ? [0, n] : y > n - 14 ? [0, -n] : [0]) { c.beginPath(); c.moveTo(x + X, y + Y); c.lineTo(x + X + Math.cos(a) * l, y + Y + Math.sin(a) * l); c.stroke(); } } });
    out.grass = wrap(blades); const gd = blades.getContext('2d').getImageData(0, 0, n, n).data, gh = new Float32Array(n * n); for (let i = 0; i < gh.length; i++) gh[i] = gd[i * 4 + 1] / 255; out.grassN = wrap(bumps(gh, n, 3.2), true);
    const wave = fbm(n, 6, 5, 0.6); out.waterN = wrap(bumps(wave, n, 9), true); out.sand = wrap(pixels(n, i => { const v = 0.86 + (stone[i] - 0.5) * 0.2 + (broad[i] - 0.5) * 0.24; return [206 * v, 184 * v, 146 * v]; })); out.grime = broad; return out;
  }
  window.Looks = { fbm, wrap, pixels, canvas, bumps, vary, sky, photo, carPaint, wheelFace, trees, palms, fronts, ridges, crowd, surfaces, rand };
})();
