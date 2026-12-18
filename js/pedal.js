/* Pressure-sensitive pedal.
 *  auto  touch anywhere = full, slide down = ease off. Real force instead, when the hardware reports it
 *  area  fingertip contact patch: press harder, the finger flattens, the pedal goes down
 *  slide finger height only     hold  the longer you hold, the deeper it goes */
(function () {
  'use strict';
  const clamp = x => Math.min(1, Math.max(0, x));
  class Pedal {
    constructor(el, opts) {
      this.el = el; this.mode = 'auto'; this.target = 0; this.value = 0; this.down = false; this.source = 'idle'; this.key = false; this.keyV = 0; this.pad = 0;
      this.seen = new Set(); this.force = null; this.forceReal = false; this.areaLo = null; this.areaHi = null; this.areaNow = 0;
      const reset = () => { this.down = false; this.target = 0; this.force = null; this.id = null; };
      el.addEventListener('pointerdown', e => {
        if (e.button > 0 || this.down) return; e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (x) { /* synthetic pointer */ }
        this.down = true; this.id = e.pointerId; this.t = 0; this.force = null; opts.onDown && opts.onDown(); this.read(e);
      });
      el.addEventListener('pointermove', e => { if (this.down && e.pointerId === this.id) this.read(e); });
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => el.addEventListener(n, e => { if (e.pointerId === this.id) reset(); }));
      const touch = e => { if (e.cancelable) e.preventDefault(); const t = e.targetTouches[0]; if (t) { this.sample(t.force); this.area(Math.max(t.radiusX || 0, t.radiusY || 0)); } };
      ['touchstart', 'touchmove', 'touchforcechange'].forEach(n => el.addEventListener(n, touch, { passive: false }));
      el.addEventListener('webkitmouseforcewillbegin', e => e.preventDefault());                                       // MacBook Force Touch in Safari
      el.addEventListener('webkitmouseforcechanged', e => { if (this.down) { this.forceReal = true; this.force = clamp((e.webkitForce - 1) / 1.7 + 0.08); } });
      el.addEventListener('contextmenu', e => e.preventDefault());
      window.addEventListener('blur', () => { reset(); this.key = false; });
    }
    sample(f) {
      if (!(f > 0)) return; this.seen.add(Math.round(f * 200)); if (this.seen.size > 60) this.seen.delete(this.seen.values().next().value);
      if (this.seen.size >= 5) this.forceReal = true;                        // 0, 0.5 and 1 only are placeholders, not a sensor
      this.force = clamp((f - 0.04) * 1.25);
    }
    area(r) {
      if (!(r > 1)) return; this.areaNow = r; if (this.areaLo === null) { this.areaLo = r; this.areaHi = r * 1.25; }
      this.areaLo = Math.min(this.areaLo, r); this.areaHi = Math.max(this.areaHi, r);
    }
    read(e) {
      const b = window.View.rect(this.el), y = window.View.map(e.clientX, e.clientY).y; this.slide = clamp(1.08 - (y - b.y) / b.h * 1.1);
      if (e.type === 'pointerdown') { this.y0 = y; this.reach = Math.max(45, Math.min(130, document.getElementById('app').offsetHeight - y - 8)); }
      this.y0 = Math.min(this.y0, y); this.easy = clamp(1 - Math.max(0, y - this.y0 - 6) / this.reach);
      if (e.pointerType !== 'mouse') { if (e.pointerType === 'pen') this.sample(e.pressure); else if (e.pressure !== 0.5 && e.pressure !== 1) this.sample(e.pressure); if (e.width > 2) this.area(Math.max(e.width, e.height) / 2); }
    }
    step(dt) {
      if (this.down) {
        this.t += dt; let m = this.mode; if (m === 'auto') m = this.forceReal && this.force !== null ? 'force' : 'easy'; if (m === 'area' && !this.areaNow) m = 'easy';
        this.source = m;
        this.target = m === 'force' ? this.force : m === 'area' ? clamp(0.12 + 0.88 * (this.areaNow - this.areaLo) / (this.areaHi - this.areaLo)) : m === 'hold' ? clamp(0.08 + this.t / 0.9) : m === 'slide' ? this.slide : this.easy;
      }
      this.keyV = this.key ? Math.min(1, this.keyV + dt * 2.6) : Math.max(0, this.keyV - dt * 6);
      const t = Math.max(this.down ? this.target : 0, this.keyV, this.pad);
      if (!this.down) this.source = this.pad > 0.02 ? 'pad' : this.keyV > 0 ? 'key' : 'idle';
      this.value += (t - this.value) * Math.min(1, dt * (t > this.value ? 15 : 30)); if (this.value < 0.003) this.value = 0;
      return this.value;
    }
  }
  window.Pedal = Pedal;
})();
