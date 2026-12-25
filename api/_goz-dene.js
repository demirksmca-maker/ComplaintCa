// Preview only, never on main: makes the test's codes without the owner's page.
import { randomBytes } from 'node:crypto';
import { is, durum, bilet, key, sifre, sifreKoy, redis } from './_goz.js';
export async function dene(req, res) {
  if (process.env.VERCEL_ENV !== 'preview') return res.status(404).end(); const n = String(req.query.deneme); res.setHeader('Cache-Control', 'no-store');
  if (n === 'sahip') { let r = await sifre(true); if (!r) { await sifreKoy(randomBytes(9).toString('hex')); r = await sifre(true); } res.setHeader('Set-Cookie', `goz=${bilet('s', r.id, await key(), 7200)}; Path=/goz; Max-Age=7200; HttpOnly; Secure; SameSite=Lax`); res.setHeader('Location', '/goz/' + (req.query.yol || '')); return res.status(303).end(); }
  if (n === 'ws') { // n players over real sockets, for s seconds; each says a word every 100 ms
    const d = Object.values((await durum(true)).kod).map(q => q), kk = Object.entries((await durum()).kod).slice(0, 4), ham = await key(), out = [], sn = +req.query.s || 8, al = req.headers.cookie || '', S = []; let got = 0, yol = []; const t0 = Date.now();
    const ac = (i, c, dn) => { const w = new WebSocket(`wss://${req.headers.host}/goz/ws`, { headers: { cookie: al.replace(/(^|; )goz=[^;]*/, '') + '; goz=' + c, origin: 'https://' + req.headers.host } }); w.onopen = () => { w.send('m{"ad":"O' + i + '","tur":"mage"}'); }; w.onmessage = e => { const m = JSON.parse(e.data); if (m[0] === 't') for (const x of m[1]) { got++; if (x[1].t) yol.push(Date.now() - x[1].t); } else out.push([i, Date.now() - t0, m[0], m[0] === 'hos' ? m[1].k.length : m[1]]); }; w.onclose = e => { out.push([i, Date.now() - t0, 'kapandi', e.code, e.reason]); if (e.reason === 'baska' && dn < 12) setTimeout(() => ac(i, c, dn + 1), 300 + Math.random() * 500); }; w.onerror = () => { }; S[i] = w; };
    kk.forEach(([id], i) => ac(i, bilet('a', id, ham, 600), 0)); const iv = setInterval(() => { for (const w of S) if (w?.readyState === 1) w.send(`p{"p":[1,1],"y":1,"t":${Date.now()}}`); }, 100); await new Promise(r => setTimeout(r, sn * 1000)); clearInterval(iv); for (const w of S) try { w.send('c'); w.close(); } catch { } yol.sort((a, b) => a - b); return res.status(200).json({ d: d.length, got, med: yol[yol.length >> 1], p95: yol[yol.length * .95 | 0], out }); }
  if (n === 'sil') { await redis(['DEL', 'g:t:pw'], ['DEL', 'g:t:durum'], ['DEL', 'g:t:oda'], ['DEL', 'g:t:gun']); return res.status(200).send('silindi'); }
  if (['ac', 'kapat', 'yeni', 'sina', 'bitir', 'hepsi'].includes(n)) await is(n, req.query.id); return res.status(200).json(await durum(true));
}
