/* Links two devices: one is the game screen (host), the other the steering wheel.
 * Both keep sending their whole current state, so a lost message never matters.
 * On a normal website: WebRTC, device to device, introduced by the public PeerJS server.
 * Inside Claude: the page's own "room", for people signed in there. */
(function () {
  'use strict';
  const PREFIX = 'f1-cockpit-', load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.body.append(s); });
  const inClaude = () => !!(window.claude && window.claude.use);

  class Link {
    constructor(on) { this.on = on; this.role = null; this.data = null; this.up = false; this.heard = 0; setInterval(() => { if (this.up && performance.now() - this.heard > 2000) this.down(); }, 300); }
    static newCode() { const a = new Uint32Array(1); crypto.getRandomValues(a); return String(100000 + a[0] % 900000); }
    get url() { return (inClaude() ? 'https://claude.ai/artifact/DPUHzuxbGPzx6LdAP42F7y' : location.origin + location.pathname) + '#wheel-' + this.code; }
    say(s) { this.status = s; this.on.status(s); }

    async open(role, code) {
      this.close(); const run = this.run = {}; this.role = role; this.code = code || Link.newCode(); this.say('opening');
      try { await (inClaude() ? this.viaRoom(run) : this.viaPeer(run)); } catch (e) { console.warn('link', e); if (this.run === run) this.say('failed'); }
    }
    close() { this.run = null; this.role = null; this.up = false; this.data = null; clearTimeout(this.timer); if (this.room) { this.room.leave().catch(() => {}); this.room = null; } if (this.conn) { this.conn.close(); this.conn = null; } if (this.peer) { this.peer.destroy(); this.peer = null; } }
    got(d) { if (!d || typeof d !== 'object') return; this.heard = performance.now(); this.data = d; if (typeof d.p === 'number') this.echo = d.p; if (typeof d.q === 'number') { const ms = performance.now() - d.q; if (ms >= 0 && ms < 5000) this.ms = this.ms ? this.ms * 0.9 + ms * 0.1 : ms; } if (!this.up) { this.up = true; this.say('up'); } }
    down() { if (!this.up) return; this.up = false; this.data = null; this.say('lost'); if (this.role === 'wheel' && this.retry) this.retry(); }
    send(d) {
      d.p = Math.round(performance.now()); if (this.echo !== undefined) d.q = this.echo;
      if (this.room) { if (performance.now() - (this.sent || 0) > 45) { this.sent = performance.now(); this.room.presence({ role: this.role, d }).catch(() => {}); } } else if (this.conn && this.conn.open && (!this.conn.dataChannel || this.conn.dataChannel.bufferedAmount < 4000)) this.conn.send(d);
    }

    async viaRoom(run) {
      const r = await window.claude.use('room'); if (this.run !== run) return; if (!r) return this.say('signin');
      let room; try { room = await r.join(PREFIX + this.code); } catch (e) { return this.run === run && this.say('signin'); } if (this.run !== run) return room.leave(); this.room = room;
      const want = this.role === 'host' ? 'wheel' : 'host'; let mate = null; this.retry = null; room.presence({ role: this.role, d: {} });
      room.onPeers(c => { if (this.run !== run) return; const all = c.peers.filter(p => !p.sameTab && p.presence.role === want); if (!all.some(p => p.peer === mate)) mate = all.length ? all[0].peer : null; const m = all.find(p => p.peer === mate); if (m && m.updatedAt !== this.seenAt) { this.seenAt = m.updatedAt; this.got(m.presence.d); } }, () => this.run === run && this.say('signin'));
      this.say('waiting');
    }

    async viaPeer(run) {
      if (!window.Peer) await load('lib/peerjs.min.js'); if (this.run !== run) return;
      const opt = window.F1_PEER || {}, host = this.role === 'host', P = this.peer = host ? new window.Peer(PREFIX + this.code, opt) : new window.Peer(opt);
      const attach = c => { this.conn = c; c.on('data', d => { if (this.conn === c) this.got(d); }); c.on('close', () => { if (this.conn === c) { this.conn = null; this.down(); } }); };
      P.on('disconnected', () => { if (this.run === run && !P.destroyed) setTimeout(() => { if (this.run === run && !P.destroyed && P.disconnected) P.reconnect(); }, 1500); });
      if (host) {
        P.on('open', () => this.run === run && this.say('waiting'));
        P.on('connection', c => { if (this.conn && this.up) return c.on('open', () => c.close()); attach(c); });
        P.on('error', e => { if (this.run !== run) return; if (e.type === 'unavailable-id') this.open('host'); else if (!this.up && e.type !== 'peer-unavailable') this.say('failed'); });
      } else {
        const dial = () => { if (this.run !== run || this.up) return; clearTimeout(this.timer); if (this.conn) { const o = this.conn; this.conn = null; o.close(); } if (!P.disconnected && P.open) attach(P.connect(PREFIX + this.code, { reliable: false, serialization: 'json' })); this.timer = setTimeout(dial, 6000); };
        this.retry = () => { clearTimeout(this.timer); this.timer = setTimeout(dial, 400); };
        P.on('open', () => { if (this.run !== run) return; this.say('waiting'); dial(); setTimeout(() => { if (this.run === run && !this.up && this.status === 'waiting') this.say('slow'); }, 12000); });
        P.on('error', e => { if (this.run !== run) return; if (e.type === 'peer-unavailable') { if (!this.up) this.say('notfound'); } else if (!this.up) this.say('failed'); });
      }
    }
  }
  Link.inClaude = inClaude; window.Link = Link;
})();
