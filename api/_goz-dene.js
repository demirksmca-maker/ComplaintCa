// Preview only, never on main: makes the test's codes without the owner's page.
import { randomBytes } from 'node:crypto';
import { is, durum, bilet, key, sifre, sifreKoy, redis } from './_goz.js';
export async function dene(req, res) {
  if (process.env.VERCEL_ENV !== 'preview') return res.status(404).end(); const n = String(req.query.deneme); res.setHeader('Cache-Control', 'no-store');
  if (n === 'sahip') { let r = await sifre(true); if (!r) { await sifreKoy(randomBytes(9).toString('hex')); r = await sifre(true); } res.setHeader('Set-Cookie', `goz=${bilet('s', r.id, await key(), 7200)}; Path=/goz; Max-Age=7200; HttpOnly; Secure; SameSite=Lax`); res.setHeader('Location', '/goz/' + (req.query.yol || '')); return res.status(303).end(); }
  if (n === 'sil') { await redis(['DEL', 'g:t:pw'], ['DEL', 'g:t:durum'], ['DEL', 'g:t:oda'], ['DEL', 'g:t:gun']); return res.status(200).send('silindi'); }
  if (['ac', 'kapat', 'yeni', 'sina', 'bitir', 'hepsi'].includes(n)) await is(n, req.query.id); return res.status(200).json(await durum(true));
}
