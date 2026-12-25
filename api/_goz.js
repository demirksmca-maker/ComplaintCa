// /goz/: the invite-only test of a browser game. Closed until its owner opens it.
// This repository is public, so it holds only the SHA-256 of the owner's path and
// the game's files encrypted (data/g); the key is made by the server on first use
// and never leaves the store. No name, email or address is asked or kept: a friend
// has an invite code and types a play name, which lives only while they play.
import { createHash, createHmac, createPrivateKey, createPublicKey, createDecipheriv, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const DIR = join(process.cwd(), 'data', 'g');
const PATH_SHA = '48b1a7d9e24866960dd77a6c5cb5c9ba66574ff3be887f9e0c4a60df03dc0d25';
export const DENEME = 15, PENCERE = 900, GUNLUK = 3000; // wrong tries: per address in a quarter of an hour, by everybody in a day
export const KOD_SAAT = 72, SINA_SAAT = 2, EN_COK = 12, AYLIK_DK = 2400; // an invite lives three days, the owner's own test code two hours; minutes of play a month
const HARF = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const SPKI = Buffer.from('302a300506032b656e032100', 'hex'), PKCS8 = Buffer.from('302e020100300506032b656e04220420', 'hex');
const alan = () => (process.env.VERCEL_ENV === 'production' ? 'g:p' : 'g:t');
const sha = s => createHash('sha256').update(String(s)).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));
export const yolMu = (s) => timingSafeEqual(sha(s), Buffer.from(process.env.GOZ_TEST_SHA || PATH_SHA, 'hex'));

let depo = async (...commands) => {
  const base = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL, token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!base || !token) throw new Error('no store');
  const r = await fetch(`${base}/pipeline`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(commands), signal: AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error('store ' + r.status);
  return (await r.json()).map(x => { if (x.error) throw new Error('store'); return x.result; });
};
export const redis = (...c) => depo(...c);
export const depoYap = f => { depo = f; anahtar = null; son = null; ix = null; }; // for the tests

// ---- files: 32-byte ephemeral X25519 key | 16-byte tag | AES-256-GCM text
const der = (k, type) => k.export({ format: 'der', type }).subarray(-32);
export function ac(buf, ham) {
  const eph = buf.subarray(0, 32), secret = diffieHellman({ privateKey: createPrivateKey({ key: Buffer.concat([PKCS8, ham]), format: 'der', type: 'pkcs8' }), publicKey: createPublicKey({ key: Buffer.concat([SPKI, eph]), format: 'der', type: 'spki' }) });
  const k = Buffer.from(hkdfSync('sha256', secret, eph, 'g-file', 44)), d = createDecipheriv('aes-256-gcm', k.subarray(0, 32), k.subarray(32)); d.setAuthTag(buf.subarray(32, 48));
  return Buffer.concat([d.update(buf.subarray(48)), d.final()]);
}
let anahtar = null, ix = null;
export async function key() {
  if (anahtar) return anahtar; let [k] = await redis(['GET', 'g:key']);
  if (!k) { await redis(['SET', 'g:key', der(generateKeyPairSync('x25519').privateKey, 'pkcs8').toString('base64'), 'NX']); [k] = await redis(['GET', 'g:key']); }
  const ham = Buffer.from(k || '', 'base64'); if (ham.length !== 32) throw new Error('bad key'); return (anahtar = ham);
}
export const acikYari = ham => der(createPublicKey(createPrivateKey({ key: Buffer.concat([PKCS8, ham]), format: 'der', type: 'pkcs8' })), 'spki').toString('base64');
export const parca = async ad => ac(await readFile(join(process.env.GOZ_DIR || DIR, ad + '.bin')), await key());
export const icindekiler = async () => (ix ||= JSON.parse(await parca('index')));

// ---- the state: the door, the codes. { kapi: 0|1, kod: { id: { k, t, b, d } } }  b: ends at, d: the owner's own test code, o: one friend's own link; both work while the door is closed
let son = null;
export async function durum(taze) {
  if (!taze && son && Date.now() - son.t < 12000) return son.d; const [r] = await redis(['GET', alan() + ':durum']); const d = r ? JSON.parse(r) : { kapi: 0, kod: {} };
  for (const [id, q] of Object.entries(d.kod)) if (q.b < Date.now()) delete d.kod[id]; son = { t: Date.now(), d }; return d;
}
const yaz = async d => { await redis(['SET', alan() + ':durum', JSON.stringify(d)]); son = { t: Date.now(), d }; return d; };
export const yeniKod = () => Array.from({ length: 6 }, () => HARF[randomInt(HARF.length)]).join('');
export const duz = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
export const acikMi = (d, q) => !!(d.kapi || q.d || q.o);
export async function is(ne, id) {
  const d = await durum(true);
  if (ne === 'ac') d.kapi = 1; else if (ne === 'kapat') d.kapi = 0;
  else if (ne === 'yeni' || ne === 'sina' || ne === 'ozel') { if (ne === 'sina') for (const [i, q] of Object.entries(d.kod)) if (q.d) delete d.kod[i]; if (Object.keys(d.kod).length >= EN_COK) return { d, not: 'En çok ' + EN_COK + ' kod olabilir. Önce birini bitir.' }; let k; do k = yeniKod(); while (Object.values(d.kod).some(q => q.k === k)); d.kod[randomBytes(6).toString('base64url')] = { k, t: Date.now(), b: Date.now() + (ne === 'sina' ? SINA_SAAT : KOD_SAAT) * 3600e3, ...(ne === 'sina' && { d: 1 }), ...(ne === 'ozel' && { o: 1 }) }; }
  else if (ne === 'bitir') delete d.kod[id]; else if (ne === 'hepsi') d.kod = {}; else return { d };
  return { d: await yaz(d) };
}

// ---- who somebody is: a signed cookie, <expiry>.<s|a>.<id>.<signature>
const imza = (s, ham) => createHmac('sha256', Buffer.from(hkdfSync('sha256', ham, alan(), 'g-cookie', 32))).update(s).digest('base64url');
export const bilet = (tur, id, ham, sn) => { const s = `${Math.floor(Date.now() / 1000) + sn}.${tur}.${id}`; return `${s}.${imza(s, ham)}`; };
export function bak(header, ham) { const m = /(?:^|;\s*)goz=(\d+)\.([sa])\.([\w-]+)\.([\w-]+)(?:;|$)/.exec(header || ''); return m && same(m[4], imza(`${m[1]}.${m[2]}.${m[3]}`, ham)) && Number(m[1]) * 1000 > Date.now() ? { tur: m[2], id: m[3] } : null; }
// may they play now? null, or { pid, sahip }; neden: why not
export async function izin(header, taze) {
  const ham = await key(), w = bak(header, ham); if (!w) return { neden: 'kod' }; if (w.tur === 's') { const r = await sifre(); return r?.id === w.id ? { pid: 's', sahip: true } : { neden: 'kod' }; }
  const d = await durum(taze), q = d.kod[w.id]; if (!q) return { neden: 'bitti' }; if (!acikMi(d, q)) return { neden: 'kapali' }; return { pid: w.id, sahip: false };
}
export async function kodla(k) { const d = await durum(true), e = Object.entries(d.kod).find(([, q]) => same(q.k, k)); if (!e) return { neden: 'yanlis' }; if (!acikMi(d, e[1])) return { neden: 'kapali' }; return { id: e[0], b: e[1].b }; }

// ---- wrong tries
export async function kilitli(ip) { const a = `${alan()}:ip:${sha(ip).toString('hex').slice(0, 24)}`, [n, g] = await redis(['GET', a], ['GET', `${alan()}:gun`]); return Number(n) >= DENEME || Number(g) >= GUNLUK; }
export async function yanlis(ip) { const a = `${alan()}:ip:${sha(ip).toString('hex').slice(0, 24)}`; await redis(['INCR', a], ['EXPIRE', a, PENCERE, 'NX'], ['INCR', `${alan()}:gun`], ['EXPIRE', `${alan()}:gun`, 86400, 'NX']); }

// ---- the owner's passcode: only a salted hash is kept
let sif = null; const karma = (kod, tuz) => new Promise((ok, no) => scrypt(String(kod).normalize('NFKC'), tuz, 32, { N: 32768, r: 8, p: 1, maxmem: 67108864 }, (e, h) => (e ? no(e) : ok(h.toString('base64url')))));
export async function sifre(taze) { if (taze || !sif || Date.now() - sif.t > 60000) { const [r] = await redis(['GET', alan() + ':pw']); sif = { t: Date.now(), r: r ? JSON.parse(r) : null }; } return sif.r; }
export async function sifreKoy(p) { const tuz = randomBytes(16).toString('base64url'), id = randomBytes(9).toString('base64url'); await redis(['SET', alan() + ':pw', JSON.stringify({ id, s: tuz, h: await karma(p, tuz) }), "NX", ...(alan() === "g:p" ? [] : ["EX", 86400])]); return (await sifre(true))?.id === id ? id : null; }
export async function sifreBak(p) { const r = await sifre(true); return r && same(await karma(p, r.s), r.h) ? r.id : null; }

// ---- the room lives in one server process at a time: a lease in the store says in which
export async function sahipOl(ben) { const a = alan() + ':oda', [ok, kim] = await redis(['SET', a, ben, 'NX', 'EX', 30], ['GET', a]); return ok === 'OK' || kim === ben; }
export async function tut(ben) { const a = alan() + ':oda', [kim] = await redis(['GET', a]); if (kim && kim !== ben) return false; await redis(['SET', a, ben, 'EX', 30]); return true; }
export async function birak(ben) { const a = alan() + ':oda', [kim] = await redis(['GET', a]); if (kim === ben) await redis(['DEL', a]); }
// minutes played this month: the site's free allowance is shared with the site itself
const ay = () => `${alan()}:dk:${new Date().toISOString().slice(0, 7)}`;
export async function dakika(ekle = 0) { const [n] = await redis(ekle ? ['INCRBY', ay(), ekle] : ['GET', ay()], ['EXPIRE', ay(), 40 * 86400]); return Number(n) || 0; }
