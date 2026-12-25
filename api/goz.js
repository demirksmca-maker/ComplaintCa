// The invite-only game test: pages, files and the live connection. Everything under /goz/ comes here (vercel.json).
import http from 'node:http';
import { gunzipSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { accept } from './_goz-ws.js';
import { Oda } from './_goz-oda.js';
import { acikMi, acikYari, bak, bilet, birak, dakika, durum, duz, icindekiler, is, izin, key, kilitli, kodla, parca, sahipOl, sifre, sifreBak, sifreKoy, tut, yanlis, yolMu, AYLIK_DK } from './_goz.js';
import { kapi, sifreSayfa, yonet } from './_goz-sayfa.js';

const BEN = randomBytes(6).toString('hex'), YIL = 400 * 86400;
const oda = new Oda(); let bekci = null, dk = 0, kiraT = 0;
// while anybody is in the room: keep the lease, count the minutes, send away whoever may no longer be here
oda.basla = () => { dk = 0; clearInterval(bekci); bekci = setInterval(() => bekle().catch(e => console.error('goz:', e && e.message)), 10000); };
oda.bitti = () => { clearInterval(bekci); bekci = null; kiraT = 0; birak(BEN).catch(() => { }); };
async function bekle() {
  if (!(await tut(BEN))) { for (const p of [...oda.P.values()]) p.c?.close(4001, 'baska'); return; } kiraT = Date.now();
  if (++dk % 6 === 0 && await dakika(1) > AYLIK_DK) for (const p of [...oda.P.values()]) oda.at(p.pid, 'ay');
  if (dk % 2) return; const d = await durum(true); for (const p of [...oda.P.values()]) if (!p.sahip) { const q = d.kod[p.pid]; if (!q) oda.at(p.pid, 'bitti'); else if (!acikMi(d, q)) oda.at(p.pid, 'kapali'); }
}
const benim = async () => { if (oda.size && Date.now() - kiraT < 25000) return true; const ok = await sahipOl(BEN); if (ok) kiraT = Date.now(); return ok; };
const yer = req => { const h = req.headers; return String(h['x-forwarded-host'] || h.host || ''); };
const kendi = req => { try { return new URL(req.headers.origin).host === yer(req); } catch { return false; } };
const ip = req => String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || 'x').split(',')[0].trim();
const oku = (req, max) => new Promise((ok, no) => { let b = '', n = 0; req.on('data', d => { n += d.length; if (n > max) { no(new Error('big')); req.destroy(); } else b += d; }); req.on('end', () => ok(b)); req.on('error', no); });

const hatlar = new Map(); // event-stream connections, for browsers and networks without WebSocket: words down there, up by POST
const server = http.createServer(async (req, res) => {
  const son = (kod, tip, s, h = {}) => { res.writeHead(kod, { 'Content-Type': tip, 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Referrer-Policy': 'same-origin', ...h }); res.end(req.method === 'HEAD' ? undefined : s); };
  const html = (kod, s, h) => son(kod, 'text/html; charset=utf-8', s, h), duzyaz = (kod, s) => son(kod, 'text/plain; charset=utf-8', s), git = (nereye, h = {}) => son(303, 'text/plain; charset=utf-8', '', { Location: nereye, ...h });
  try {
    const u = new URL(req.url, 'http://x'), yol = (u.searchParams.get('yol') ?? u.pathname.replace(/^\/goz(\/|$)/, '')).replace(/^\/+/, ''), post = req.method === 'POST';
    if (!['GET', 'HEAD', 'POST'].includes(req.method)) return duzyaz(405, 'Method not allowed');
    if (post && !kendi(req)) return duzyaz(403, 'Forbidden');
    const cerez = (v, sn) => ({ 'Set-Cookie': `goz=${v}; Path=/goz; Max-Age=${sn}; HttpOnly; Secure; SameSite=Lax` });
    if (yol.startsWith('v/')) { // the game's files. The version in the path can't be guessed and only a page behind the lock names it
      const [, v, ...ad] = yol.split('/'), all = await icindekiler(), f = v === all.v && Object.hasOwn(all.files, ad.join('/')) && all.files[ad.join('/')]; if (!f) return duzyaz(404, 'Not found');
      const b = await parca(f.b), gz = f.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || ''); return son(200, f.t, f.gz && !gz ? gunzipSync(b) : b, { 'Cache-Control': 'public, max-age=31536000, immutable', 'CDN-Cache-Control': 'max-age=31536000', ...(f.gz && { Vary: 'Accept-Encoding' }), ...(gz && { 'Content-Encoding': 'gzip' }) });
    }
    if (yol === 'anahtar') return duzyaz(200, acikYari(await key()));
    if (yol === 'cik') return git('/goz/', cerez('', 0));
    if (yol === 'sicak') return son(200, 'application/json', JSON.stringify({ ben: await benim() }));
    if (yol === '') {
      if (post) return duzyaz(405, 'Method not allowed'); const w = await izin(req.headers.cookie, true); if (!w.pid) return html(200, kapi(u.searchParams.get('n') || w.neden));
      const all = await icindekiler(); return html(200, String(await parca(all.page)).replace('<head>', `<head><base href="/goz/v/${all.v}/"><script>window.GOZ={sahip:${w.sahip}}</script>`));
    }
    if (yol === 'gir') {
      // a friend's own link carries the code; the owner who tries it stays the owner
      if (!post && (!u.searchParams.get('k') || (await izin(req.headers.cookie)).sahip)) return git('/goz/'); const k = duz(post ? new URLSearchParams(await oku(req, 2000)).get('k') : u.searchParams.get('k')), a = ip(req); if (await kilitli(a)) return html(429, kapi('cok'));
      const q = await kodla(k); if (!q.id) { if (q.neden === 'yanlis') await yanlis(a); return html(q.neden === 'kapali' ? 403 : 401, kapi(q.neden)); }
      const sn = Math.max(60, Math.floor((q.b - Date.now()) / 1000)); return git('/goz/', cerez(bilet('a', q.id, await key(), sn), sn));
    }
    if (yol === 'sse') {
      const w = await izin(req.headers.cookie, true); if (!w.pid) return son(403, 'application/json', JSON.stringify({ son: w.neden })); if (!(await benim())) return son(409, 'text/plain', 'baska');
      if (await dakika() > AYLIK_DK) return son(403, 'application/json', JSON.stringify({ son: 'ay' }));
      const no = String(u.searchParams.get('no') || '').replace(/[^\w-]/g, '').slice(0, 24); if (!no) return duzyaz(400, 'no');
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' }); res.write(':\n\n');
      const c = { open: true, get waiting() { return res.writableLength || 0; }, send(s) { if (this.open) res.write('data: ' + s + '\n\n'); }, close(k, why) { if (!this.open) return; this.send(JSON.stringify(['kapan', k, why || ''])); this.bit(); }, bit() { if (!this.open) return; this.open = false; if (hatlar.get(w.pid + no) === this) hatlar.delete(w.pid + no); try { res.end(); } catch { /* gone */ } this.onclose?.(); } };
      hatlar.set(w.pid + no, c); oda.gir(c, w); req.on('close', () => c.bit()); res.on('close', () => c.bit()); return;
    }
    if (yol === 'up') {
      if (!post) return duzyaz(405, 'x'); const w = bak(req.headers.cookie, await key()), c = w && hatlar.get((w.tur === 's' ? 's' : w.id) + String(u.searchParams.get('no') || '')); if (!c) return duzyaz(409, 'baska');
      for (const m of (await oku(req, 65536)).split('\n')) if (m && c.open) c.onmessage(m); return son(204, 'text/plain', '');
    }
    // the owner's page
    const [gizli, ...kal] = yol.split('/'); if (!gizli || !yolMu(gizli)) return duzyaz(404, 'Not found'); if (kal.length !== 1 || kal[0]) return git(`/goz/${gizli}/`);
    const ham = await key(), w = bak(req.headers.cookie, ham), r = await sifre(true), iceride = !!r && w?.tur === 's' && w.id === r.id, burasi = `/goz/${gizli}/`;
    if (!post) return html(200, iceride ? yonet(await durum(true), '', await dakika(), AYLIK_DK) : sifreSayfa(!r));
    const f = new URLSearchParams(await oku(req, 2000));
    if (iceride && f.get('n')) { const { not } = await is(f.get('n'), f.get('id')); if (oda.size) { const d = await durum(); for (const p of [...oda.P.values()]) if (!p.sahip) { const q = d.kod[p.pid]; if (!q) oda.at(p.pid, 'bitti'); else if (!acikMi(d, q)) oda.at(p.pid, 'kapali'); } } if (not) return html(200, yonet(await durum(), not, await dakika(), AYLIK_DK)); return git(burasi); }
    const p = f.get('p') || '', a = ip(req); if (await kilitli(a)) return html(429, sifreSayfa(!r, 'Çok fazla yanlış deneme oldu. Biraz bekleyip yeniden dene.'));
    if (!r) { if (p.length < 4 || p.length > 64) return html(400, sifreSayfa(true, 'Şifre en az 4 karakter olmalı.')); if (p !== f.get('p2')) return html(400, sifreSayfa(true, 'İki şifre aynı değil, bir daha yaz.')); const id = await sifreKoy(p); return id ? git(burasi, cerez(bilet('s', id, ham, YIL), YIL)) : html(409, sifreSayfa(false, 'Şifre az önce belirlendi. O şifreyi yaz.')); }
    const id = p.length <= 64 && await sifreBak(p); if (!id) { await yanlis(a); return html(401, sifreSayfa(false, 'Şifre yanlış.')); } return git(burasi, cerez(bilet('s', id, ham, YIL), YIL));
  } catch (e) { console.error('goz:', e && e.message); if (!res.headersSent) duzyaz(503, 'Şu an açılamıyor, birazdan yeniden dene.'); else res.end(); }
});
accept(server, async (req) => { if (!kendi(req)) return null; const w = await izin(req.headers.cookie, true); if (!w.pid) return { son: w.neden }; if (!(await benim())) return { baska: true }; if (await dakika() > AYLIK_DK) return { son: 'ay' }; return w; },
  (s, w) => { if (w.baska) return s.close(4001, 'baska'); if (w.son) { s.send(JSON.stringify(['son', w.son])); return s.close(4004, w.son); } oda.gir(s, w); });
export default server;
export { oda };
