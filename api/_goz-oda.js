// The room of the invite-only game test (/goz/): who is in it, who runs the enemies,
// and the messages between them. It knows nothing of the game itself: every player
// moves their own hero, one of them (the "host") runs the enemies for all.
//
// From a player:  m{ad,tur,yuz} hello | p.. to everyone | v.. to the host | d.. from the host to everyone
//                 s<id>:.. to one player | y<n> ping | g0/g1 page hidden | c leave
// To a player:    ["hos",{..}] ["gel",{..}] ["git",id] ["ev",id] ["kop",id,0|1] ["t",[[id,data,kind],..]] ["y",n] ["son",why]
export const TICK = 80, GRACE = 12000, QUIET = 3000, HELLO = 10000, IDLE = 5 * 60000, HIDDEN = 90000, MAX = 5;
export const KINDS = ['knight', 'dwarf', 'mage', 'archer', 'gunner'];
const RATE = 45, BYTES = 40000; // messages and bytes a second, on average, before a connection is dropped
// a play name: letters, digits and a few signs, never markup
export const isim = (s, yedek = 'Oyuncu') => String(s ?? '').normalize('NFC').replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 14).trim() || yedek;

export class Oda {
  constructor({ now = Date.now, log = () => { } } = {}) { this.now = now; this.log = log; this.P = new Map(); this.no = 0; this.ev = 0; this.timer = null; this.dolu = 0; }
  get size() { return this.P.size; }
  list() { return [...this.P.values()].map(p => ({ id: p.id, ad: p.ad, tur: p.tur, yuz: p.yuz, kop: p.c ? 0 : 1 })); }
  // c: { send(text), close(code, why), waiting }; who: { pid, sahip }
  gir(c, who) {
    const q = { c, who, t0: this.now(), n: 0, b: 0, rt: this.now(), p: null };
    c.onmessage = m => this.al(q, String(m)); c.onclose = () => this.kapandi(q);
    const t = setTimeout(() => { if (!q.p) c.close(4008, 'sessiz'); }, HELLO); t.unref?.(); return q;
  }
  al(q, m) {
    const now = this.now(), gecen = (now - q.rt) / 1000; if (gecen > 2) { q.n *= .5; q.b *= .5; q.rt = now - 1000; } q.n++; q.b += m.length;
    if (q.n > RATE * 3 || q.b > BYTES * 3) return q.c.close(4009, 'cok');
    const k = m[0], p = q.p; if (!p) { if (k === 'm') this.selam(q, m.slice(1)); return; } if (p.q !== q) return; p.son = now;
    if (k === 'y') return q.c.send(`["y",${parseInt(m.slice(1), 10) || 0}]`);
    if (k === 'g') { const g = m[1] === '1'; if (g !== p.gizli) { p.gizli = g; p.gizliT = now; if (g && this.ev === p.id) this.sec(); else if (!this.ev) this.sec(); } return; }
    if (k === 'c') { q.c.close(1000, 'cikti'); return this.sil(p); }
    let to = 0, at = 1; if (k === 's') { const i = m.indexOf(':'); to = parseInt(m.slice(1, i), 10); at = i + 1; if (i < 0 || !(to > 0)) return; }
    const raw = m.slice(at); try { JSON.parse(raw); } catch { return; }
    if (k === 'p') { p.oyT = p.oyT || now; if (/"e":\[\[|"y":1/.test(raw)) p.oyT = now; return this.koy(p.id, raw, 0, o => o !== p); }
    if (k === 'v') return this.koy(p.id, raw, 2, o => o.id === this.ev && o !== p);
    if (k === 'd') { if (this.ev !== p.id) return; p.evT = now; return this.koy(p.id, raw, 1, o => o !== p); }
    if (k === 's') return this.koy(p.id, raw, 3, o => o.id === to);
  }
  koy(id, raw, tur, kime) { for (const o of this.P.values()) if (o.c && kime(o)) o.out.push(tur ? `[${id},${raw},${tur}]` : `[${id},${raw}]`); }
  selam(q, raw) {
    let d; try { d = JSON.parse(raw); } catch { return; } const { pid, sahip } = q.who, tur = KINDS.includes(d?.tur) ? d.tur : 'knight';
    if (tur === 'gunner' && !sahip) return this.red(q, 'silahsor'); let p = this.P.get(pid); const now = this.now();
    if (!p) { const yer = [...this.P.values()]; if (yer.length >= MAX || !sahip && yer.filter(o => !o.sahip).length >= MAX - 1) return this.red(q, 'dolu'); p = { id: ++this.no, pid, sahip: !!sahip, out: [], c: null }; this.P.set(pid, p); }
    const yeni = !p.ad, eski = p.q, kopuk = p.kop; const ad = isim(d.ad, sahip ? 'Silahşör' : 'Oyuncu'), yuz = d.yuz ? 1 : 0, degisti = !yeni && (p.tur !== tur || p.yuz !== yuz || p.ad !== ad);
    Object.assign(p, { ad, tur, yuz, c: q.c, q, gizli: false, son: now, evT: now, oyT: now, kop: 0, out: [] }); q.p = p;
    if (eski && eski !== q) { eski.p = null; if (eski.c.open !== false) eski.c.close(d.dev ? 4000 : 4003, d.dev ? 'yenilendi' : 'baska cihaz'); }
    if (!this.ev || !this.evde()) this.sec(true);
    q.c.send(JSON.stringify(['hos', { id: p.id, ev: this.ev, k: this.list() }]));
    if (yeni || degisti) this.herkese(['gel', this.list().find(o => o.id === p.id)], p); else if (kopuk) this.herkese(['kop', p.id, 0], p);
    if (this.evDegisti) { this.evDegisti = false; this.herkese(['ev', this.ev], p); } this.kos();
  }
  red(q, why) { q.c.send(JSON.stringify(['son', why])); q.c.close(4004, why); }
  herkese(m, haric) { const s = JSON.stringify(m); for (const o of this.P.values()) if (o.c && o !== haric) o.c.send(s); }
  evde() { const h = [...this.P.values()].find(o => o.id === this.ev); return !!(h && h.c && !h.gizli); }
  // who runs the enemies: whoever is there and looking, the one who has been there longest
  sec(sessiz) { const eski = this.ev, L = [...this.P.values()].filter(o => o.c && o.ad), a = L.filter(o => !o.gizli && o.id !== this.tembel), h = a[0] || L.find(o => !o.gizli) || null; this.ev = h ? h.id : 0; if (h) h.evT = this.now(); if (this.ev !== eski) { if (sessiz) this.evDegisti = true; else this.herkese(['ev', this.ev]); } }
  kapandi(q) { const p = q.p; if (!p || p.q !== q) return; p.c = null; p.kop = this.now(); p.out = []; this.herkese(['kop', p.id, 1]); if (this.ev === p.id) this.sec(); }
  sil(p) { if (this.P.get(p.pid) !== p) return; this.P.delete(p.pid); this.herkese(['git', p.id]); if (this.ev === p.id) this.sec(); if (!this.P.size) this.dur(); }
  at(pid, why) { const p = this.P.get(pid); if (!p) return; const c = p.c; if (c) { c.send(JSON.stringify(['son', why])); p.q = null; c.close(4005, why); } this.sil(p); }
  // one step of the room: everything that came in goes out together
  adim() {
    const now = this.now(); for (const p of [...this.P.values()]) {
      if (!p.c) { if (now - p.kop > GRACE) this.sil(p); continue; }
      if (p.gizli ? now - p.gizliT > HIDDEN : now - p.oyT > IDLE) { this.at(p.pid, 'bosta'); continue; }
      if (now - p.son > 25000) { const c = p.c; this.kapandi(p.q); c.close(4007, 'sustu'); continue; }
      if (!p.out.length) continue; if (p.c.waiting > 262144) { p.c.close(4006, 'yavas'); p.out = []; continue; }
      const s = `["t",[${p.out.join(',')}]]`; p.out = []; p.c.send(s);
    }
    const h = [...this.P.values()].find(o => o.id === this.ev); if (h && now - h.evT > QUIET && [...this.P.values()].some(o => o !== h && o.c && !o.gizli)) { this.tembel = h.id; this.sec(); this.tembel = 0; }
  }
  kos() { if (!this.timer) { this.timer = setInterval(() => { try { this.adim(); } catch (e) { console.error('oda:', e && e.message); } }, TICK); this.basla?.(); } }
  dur() { clearInterval(this.timer); this.timer = null; this.ev = 0; this.bitti?.(); }
}
