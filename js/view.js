/* Screen handling for phones and tablets: full screen, orientation lock, tilt steering, drag steering. */
(function () {
  'use strict';
  const app = () => document.getElementById('app'), angle = () => { const o = screen.orientation; return ((o && typeof o.angle === 'number' ? o.angle : window.orientation || 0) + 360) % 360; };
  const coarse = () => matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 1;

  /* iOS has no orientation lock for web pages. So when the device turns, the page turns its own
   * content back by the same amount, and the picture stays still in the hand. */
  const View = {
    locked: null, native: false, rot: 0, full: false, byFull: false, onchange: null,
    get shown() { return (angle() + this.rot) % 360; },                        // how the picture sits on the device
    apply() {
      const W = innerWidth, H = innerHeight, r = this.rot = this.locked === null || this.native ? 0 : (this.locked - angle() + 360) % 360, side = r === 90 || r === 270, s = app().style;
      s.width = (side ? H : W) + 'px'; s.height = (side ? W : H) + 'px';
      s.transform = r === 90 ? `translate(${W}px,0) rotate(90deg)` : r === 180 ? `translate(${W}px,${H}px) rotate(180deg)` : r === 270 ? `translate(0,${H}px) rotate(270deg)` : 'none';
      app().dataset.rot = r;
    },
    map(X, Y) { const W = innerWidth, H = innerHeight, r = this.rot; return r === 90 ? { x: Y, y: W - X } : r === 180 ? { x: W - X, y: H - Y } : r === 270 ? { x: H - Y, y: X } : { x: X, y: Y }; },
    rect(el) { const b = el.getBoundingClientRect(), a = this.map(b.left, b.top), c = this.map(b.right, b.bottom); return { x: Math.min(a.x, c.x), y: Math.min(a.y, c.y), w: Math.abs(a.x - c.x), h: Math.abs(a.y - c.y) }; },
    changed() { this.apply(); if (this.onchange) this.onchange(); },

    async nativeLock(kind) { try { if (!screen.orientation.lock) return false; await screen.orientation.lock(kind); return true; } catch (e) { return false; } },
    // 'current' keeps the way the device is held now; 'landscape' turns the picture sideways at once
    async lock(want) {
      const wide = app().offsetWidth > app().offsetHeight, shown = this.shown; this.locked = want === 'current' || wide ? shown : (shown + 90) % 360; this.changed();
      if (this.isFull()) { const ok = await this.nativeLock(want === 'landscape' || wide ? 'landscape' : 'portrait'); if (ok && this.locked !== null) { this.native = true; setTimeout(() => this.changed(), 250); } } this.changed();
    },
    unlock() { this.locked = null; this.byFull = false; if (this.native) { this.native = false; try { screen.orientation.unlock(); } catch (e) { /* not locked */ } } this.changed(); },
    toggleLock() { this.locked === null ? this.lock('landscape') : this.unlock(); },

    isFull: () => !!(document.fullscreenElement || document.webkitFullscreenElement),
    // Returns false when the browser cannot hide its own bars (iPhone).
    async toggleFull() {
      const on = !this.full, root = document.documentElement; this.full = on; let ok = true;
      if (on) {
        if (coarse() && this.locked === null) { this.byFull = true; this.locked = this.shown; }
        this.changed(); const f = root.requestFullscreen || root.webkitRequestFullscreen;
        try { if (!f) throw new Error('unsupported'); await f.call(root, { navigationUI: 'hide' }); if (this.locked !== null) await this.lock('current'); } catch (e) { ok = !!navigator.standalone || matchMedia('(display-mode:standalone)').matches; }
      } else { if (this.byFull) this.unlock(); if (this.isFull()) try { await (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) { /* already out */ } }
      this.changed(); return ok;
    },
    async awake(on) { try { if (on && !this.wl) { this.wl = await navigator.wakeLock.request('screen'); this.wl.addEventListener('release', () => { this.wl = null; }); } else if (!on && this.wl) { this.wl.release(); this.wl = null; } } catch (e) { this.wl = null; } },
    coarse
  };
  ['resize', 'orientationchange'].forEach(n => addEventListener(n, () => { View.apply(); setTimeout(() => View.changed(), 120); setTimeout(() => View.changed(), 450); }));
  if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', () => View.changed());
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(n => document.addEventListener(n, () => { if (!View.isFull() && View.full) { View.full = false; View.native = false; if (View.byFull) View.unlock(); } View.changed(); }));

  /* Turning the device like a steering wheel. Works at any lean, because it only looks at which
   * way is down across the face of the screen. */
  const Tilt = {
    on: false, raw: 0, zero: 0, value: 0, range: 35, seen: false,
    async start() {                                                            // call from a tap: iOS asks for permission
      if (this.on && this.seen) return true; const D = window.DeviceOrientationEvent; if (!D) return false;
      try { if (D.requestPermission && await D.requestPermission() !== 'granted') return false; } catch (e) { return false; }
      if (!this.on) { this.on = true; addEventListener('deviceorientation', e => this.read(e)); }
      for (let i = 0; i < 15 && !this.seen; i++) await new Promise(r => setTimeout(r, 100)); return this.seen;
    },
    read(e) {
      if (e.beta === null || e.gamma === null) return; this.seen = true; const R = Math.PI / 180, b = e.beta * R, g = e.gamma * R, x = Math.cos(b) * Math.sin(g), y = -Math.sin(b);
      if (Math.hypot(x, y) < 0.22) { this.value *= 0.9; return; }                                       // lying flat: no wheel angle to read
      this.raw = Math.atan2(x, -y) / R + View.shown; let d = this.raw - this.zero; d = ((d + 540) % 360 + 360) % 360 - 180;
      const a = Math.max(0, Math.abs(d) - 1.5) / this.range, v = Math.sign(d) * Math.min(1, Math.pow(a, 1.15)); this.value += (v - this.value) * 0.55; this.deg = d;
    },
    center() { this.zero = this.raw; this.value = 0; }
  };

  /* Drag left and right from wherever the thumb lands. */
  class Strip {
    constructor(el, onDown) {
      this.value = 0; this.reach = 95; const end = e => { if (e.pointerId === this.id) { this.id = null; this.value = 0; } }, knob = el.querySelector('i');
      this.show = v => { knob.style.transform = `translateX(${v * 100}%)`; };
      el.addEventListener('pointerdown', e => { if (this.id != null) return; e.preventDefault(); this.id = e.pointerId; this.x = View.map(e.clientX, e.clientY).x; try { el.setPointerCapture(e.pointerId); } catch (x) { /* synthetic */ } onDown(); });
      el.addEventListener('pointermove', e => { if (e.pointerId !== this.id) return; const d = (View.map(e.clientX, e.clientY).x - this.x) / this.reach; this.value = Math.sign(d) * Math.pow(Math.min(1, Math.abs(d)), 1.35); });
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => el.addEventListener(n, end)); el.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
    }
  }
  Object.assign(window, { View, Tilt, Strip });
})();
