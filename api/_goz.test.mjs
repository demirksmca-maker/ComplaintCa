// node --test api/_goz.test.mjs : the invite-only game test (/goz/): the lock, the codes, the owner's page, the files, the room.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createHash, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const GIZLI = 'deneme-yolu', dir = mkdtempSync(join(tmpdir(), 'goz-'));
process.env.GOZ_TEST_SHA = createHash('sha256').update(GIZLI).digest('hex'); process.env.GOZ_DIR = dir;
const z = await import('./_goz.js'), { default: server, oda } = await import('./goz.js'), { Oda, isim } = await import('./_goz-oda.js');
function depo() {
  const M = new Map(), E = new Map(), get = k => { if (E.has(k) && E.get(k) < Date.now()) { M.delete(k); E.delete(k); } return M.get(k) ?? null; };
  const f = async (...C) => C.map(([c, k, ...a]) => {
    if (c === 'GET') return get(k); if (c === 'DEL') return +M.delete(k);
    if (c === 'SET') { if (a.includes('NX') && get(k) !== null) return null; M.set(k, String(a[0])); const i = a.indexOf('EX'); if (i > 0) E.set(k, Date.now() + a[i + 1] * 1e3); else E.delete(k); return 'OK'; }
    if (c === 'INCR' || c === 'INCRBY') { M.set(k, String(+(get(k) || 0) + +(a[0] ?? 1))); return +M.get(k); }
    if (c === 'EXPIRE') { if (get(k) === null || (a[1] === 'NX' && E.has(k))) return 0; E.set(k, Date.now() + a[0] * 1e3); return 1; } throw new Error('store ' + c);
  }); f.M = M; return f;
}
const seal = (text, pub) => { const { publicKey, privateKey } = generateKeyPairSync('x25519'), eph = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32), to = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b656e032100', 'hex'), Buffer.from(pub, 'base64')]), format: 'der', type: 'spki' }); const k = Buffer.from(hkdfSync('sha256', diffieHellman({ privateKey, publicKey: to }), eph, 'g-file', 44)), c = createCipheriv('aes-256-gcm', k.subarray(0, 32), k.subarray(32)), b = Buffer.concat([c.update(text), c.final()]); return Buffer.concat([eph, c.getAuthTag(), b]); };
let U, D, or; const al = (yol, o = {}) => fetch(U + yol, { redirect: 'manual', ...o, headers: { ...(o.cookie && { cookie: o.cookie }), ...(o.body !== undefined && { origin: or, 'content-type': 'application/x-www-form-urlencoded' }), ...o.headers } });
const cer = r => (r.headers.get('set-cookie') || '').split(';')[0], gir = (k, h) => al('gir', { method: 'POST', body: 'k=' + k, headers: h });
before(async () => { D = depo(); z.depoYap(D); await new Promise(ok => server.listen(0, '127.0.0.1', ok)); or = 'http://127.0.0.1:' + server.address().port; U = or + '/goz/'; const pub = await (await al('anahtar')).text(); writeFileSync(join(dir, 'index.bin'), seal(JSON.stringify({ v: 'abc', page: 'p1', files: { 'main.js': { b: 'f1', t: 'text/javascript', gz: 1 } } }), pub)); writeFileSync(join(dir, 'p1.bin'), seal('<html><head></head>oyun</html>', pub)); writeFileSync(join(dir, 'f1.bin'), seal(gzipSync('let a=1'), pub)); });
after(() => { server.close(); server.closeAllConnections?.(); rmSync(dir, { recursive: true }); });

test('without a code only the door is shown, and nothing of the game', async () => {
  const r = await al(''), s = await r.text(); assert.equal(r.status, 200); assert.match(s, /Davet kodun/); assert.doesNotMatch(s, /oyun<|goz\/v\//); assert.match(r.headers.get('x-robots-tag'), /noindex/); assert.match(r.headers.get('cache-control'), /no-store/);
  assert.equal((await al('v/xxx/main.js')).status, 404); assert.equal((await al('v/abc/../x')).status, 404); assert.equal((await al('v/abc/__proto__')).status, 404); assert.equal((await al('baska')).status, 404); assert.equal((await al('sse?no=1')).status, 403);
});
test('the public half of the key is given, never the key', async () => { const a = await (await al('anahtar')).text(); assert.equal(Buffer.from(a, 'base64').length, 32); assert.notEqual(a, D.M.get('g:key')); });
let sahip; test('the owner: first visit sets the passcode, a second one cannot', async () => {
  const s = await (await al(GIZLI + '/')).text(); assert.match(s, /Şifreni belirle/); assert.equal((await al(GIZLI + '/', { method: 'POST', body: 'p=123&p2=123' })).status, 400); assert.equal((await al(GIZLI + '/', { method: 'POST', body: 'p=12345&p2=12346' })).status, 400);
  const r = await al(GIZLI + '/', { method: 'POST', body: 'p=12345&p2=12345' }); assert.equal(r.status, 303); sahip = cer(r); assert.match(r.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Lax/); assert.match(await (await al(GIZLI + '/')).text(), /Şifreni yaz/); assert.equal((await al(GIZLI + '/', { method: 'POST', body: 'p=54321' })).status, 401);
  const y = await (await al(GIZLI + '/', { cookie: sahip })).text(); assert.match(y, /Kapı kapalı/); const p = await (await al('', { cookie: sahip })).text(); assert.match(p, /GOZ=\{sahip:true\}/); assert.match(p, /<base href="\/goz\/v\/abc\/">/); assert.doesNotMatch(JSON.stringify([...D.M]), /12345/);
});
const yap = (n, id = '') => al(GIZLI + '/', { method: 'POST', cookie: sahip, body: `n=${n}&id=${id}` }), kodlar = async () => (await z.durum(true)).kod;
test('codes: closed door, open door, wrong, ended', async () => {
  assert.equal((await al(GIZLI + '/', { method: 'POST', body: 'n=ac' })).status, 401, 'nobody else opens the door'); await yap('yeni'); const [[id, q]] = Object.entries(await kodlar()); assert.match(q.k, /^[A-Z2-9]{6}$/);
  let r = await gir(q.k); assert.equal(r.status, 403); assert.match(await r.text(), /Kapı şu an kapalı/); assert.equal(cer(r), ''); await yap('ac'); r = await gir(q.k.toLowerCase().replace(/(...)/, '$1 ')); assert.equal(r.status, 303); const c = cer(r);
  const s = await (await al('', { cookie: c })).text(); assert.match(s, /sahip:false/); const f = await al('v/abc/main.js'); assert.equal(await f.text(), 'let a=1'); assert.match(f.headers.get('cache-control'), /immutable/); assert.equal((await al(GIZLI + '/', { cookie: c })).status, 200); assert.match(await (await al(GIZLI + '/', { cookie: c })).text(), /Şifreni yaz/, 'a friend is not the owner');
  assert.equal((await gir('AAAAAA')).status, 401); await yap('kapat'); assert.match(await (await al('', { cookie: c })).text(), /Kapı şu an kapalı/); await yap('ac'); await yap('bitir', id); assert.match(await (await al('', { cookie: c })).text(), /süresi bitti/); assert.equal((await gir(q.k)).status, 401);
  assert.match(await (await al('', { cookie: c.replace(/.$/, x => (x === 'A' ? 'B' : 'A')) })).text(), /Davet kodun/);
});
test('a friend\'s own link: straight in while the door is closed, ended like any code, the owner stays the owner', async () => {
  await yap('kapat'); await yap('hepsi'); await yap('ozel'); await yap('yeni'); await yap('sina'); const L = Object.entries(await kodlar()), [id, q] = L.find(([, x]) => x.o), duzKod = L.find(([, x]) => !x.o && !x.d)[1];
  let r = await al('gir?k=' + q.k); assert.equal(r.status, 303); const c = cer(r); assert.match(c, /^goz=/); assert.match(await (await al('', { cookie: c })).text(), /sahip:false/);
  assert.equal((await al('gir?k=' + duzKod.k)).status, 403); assert.equal((await al('gir?k=AAAAAA')).status, 401); r = await al('gir?k=' + q.k, { cookie: sahip }); assert.equal(r.status, 303); assert.equal(cer(r), '');
  await yap('sina'); assert.ok((await kodlar())[id]); await yap('bitir', id); assert.match(await (await al('', { cookie: c })).text(), /süresi bitti/); await yap('hepsi');
});
test('all codes at once, the test code behind a closed door, no more than twelve', async () => {
  for (let i = 0; i < 13; i++) await yap('yeni'); assert.equal(Object.keys(await kodlar()).length, z.EN_COK); await yap('hepsi'); assert.equal(Object.keys(await kodlar()).length, 0); await yap('kapat'); await yap('sina'); await yap('sina'); const L = Object.values(await kodlar()); assert.equal(L.length, 1); assert.equal((await gir(L[0].k)).status, 303); await yap('hepsi');
});
test('fifteen wrong tries close the door for that address only', async () => { const h = { 'x-forwarded-for': '9.9.9.9' }; for (let i = 0; i < z.DENEME; i++) assert.equal((await gir('ZZZZZZ', h)).status, 401); assert.equal((await gir('ZZZZZZ', h)).status, 429); assert.equal((await gir('ZZZZZZ', { 'x-forwarded-for': '9.9.9.8' })).status, 401); });
test('other sites cannot post', async () => { assert.equal((await al('gir', { method: 'POST', body: 'k=A', headers: { origin: 'https://evil.example' } })).status, 403); });

// --- the room, with a clock of our own
const kur = () => { let t = 1e6; const o = new Oda({ now: () => t }); o.kos = () => { }; const H = (pid, d = {}, sahip = false) => { const c = { open: true, waiting: 0, L: [], send(s) { this.L.push(JSON.parse(s)); }, close(k, w) { if (!this.open) return; this.open = false; this.kapali = [k, w]; this.onclose?.(); } }; o.gir(c, { pid, sahip }); c.onmessage('m' + JSON.stringify({ ad: pid, tur: 'mage', ...d })); return c; }; return { o, H, ileri: (ms) => { t += ms; o.adim(); }, son: (c, k) => c.L.filter(m => m[0] === k) }; };
test('room: names are cleaned, the gunslinger is the owner\'s', () => {
  assert.equal(isim('<b>Ali</b>'), 'bAlib'); assert.equal(isim('  Şükrü   Çağrı  '), 'Şükrü Çağrı'); assert.equal(isim('<>'), 'Oyuncu'); assert.equal(isim('x'.repeat(40)).length, 14);
  const { H, son } = kur(), a = H('a', { tur: 'gunner' }); assert.deepEqual(son(a, 'son'), [['son', 'silahsor']]); const s = H('s', { tur: 'gunner' }, true); assert.equal(son(s, 'hos')[0][1].k[0].tur, 'gunner');
});
test('room: everybody hears everybody, only the host speaks for the enemies', () => {
  const { H, ileri, son } = kur(), a = H('a'), b = H('b'), c = H('c'); assert.equal(son(a, 'gel').length, 2); assert.equal(son(c, 'hos')[0][1].ev, 1);
  a.onmessage('p{"p":[1,2]}'); b.onmessage('d{"h":[]}'); a.onmessage('d{"h":[1]}'); c.onmessage('v[[1,5]]'); b.onmessage('s3:{"r":[4]}'); b.onmessage('pnot json'); ileri(80);
  assert.deepEqual(son(b, 't')[0][1], [[1, { p: [1, 2] }], [1, { h: [1] }, 1]]); assert.deepEqual(son(a, 't')[0][1], [[3, [[1, 5]], 2]]); assert.deepEqual(son(c, 't')[0][1].at(-1), [2, { r: [4] }, 3]);
});
test('room: the host leaves, is hidden, falls silent; a friend drops and comes back', () => {
  const { o, H, ileri, son } = kur(), a = H('a'), b = H('b'), c = H('c'); a.onmessage('g1'); assert.equal(o.ev, 2); b.close(1006); assert.equal(o.ev, 3); assert.deepEqual(son(c, 'kop'), [['kop', 2, 1]]); ileri(5000); const b2 = H('b'); assert.equal(son(b2, 'hos')[0][1].id, 2, 'the same place'); assert.deepEqual(son(c, 'kop').at(-1), ['kop', 2, 0]);
  a.onmessage('g0'); for (let i = 0; i < 5; i++) { a.onmessage('y1'); b2.onmessage('y1'); c.onmessage('y1'); ileri(1000); } assert.notEqual(o.ev, 3, 'a silent host is replaced'); b2.close(1006); ileri(13000); assert.deepEqual(son(c, 'git'), [['git', 2]]);
});
test('room: five at most, four friends; one code on two phones; sent away', () => {
  const { o, H, son } = kur(), L = ['a', 'b', 'c', 'd'].map(x => H(x)), e = H('e'); assert.deepEqual(son(e, 'son'), [['son', 'dolu']]); H('s', { tur: 'gunner' }, true); assert.equal(o.size, 5); const a2 = H('a'); assert.deepEqual(L[0].kapali, [4003, 'baska cihaz']); assert.equal(o.size, 5); o.at('b', 'bitti'); assert.deepEqual(son(L[1], 'son'), [['son', 'bitti']]); assert.equal(o.size, 4); assert.ok(a2.open);
});
test('room: nobody touches the screen for five minutes, or floods', () => { const { H, ileri, son } = kur(), a = H('a'); for (let i = 0; i < 31; i++) { a.onmessage('y1'); ileri(10000); } assert.deepEqual(son(a, 'son'), [['son', 'bosta']]); const b = H('b'); for (let i = 0; i < 200; i++) b.onmessage('y1'); assert.equal(b.open, false); });
test('the whole way over a real socket: in, drop, an ended code sent away', async () => {
  await yap('ac'); await yap('yeni'); const [[id, q]] = Object.entries(await kodlar()), c = cer(await gir(q.k)), W = (cookie, h = {}) => new WebSocket(U.replace('http', 'ws') + 'ws', { headers: { cookie, origin: or, ...h } }), soz = (w, k) => new Promise((ok, no) => { w.addEventListener('message', e => { const m = JSON.parse(e.data); if (m[0] === k) ok(m); }); w.addEventListener('close', () => no(new Error('closed'))); w.addEventListener('error', () => { }); });
  const w = W(c); w.addEventListener('open', () => w.send('m{"ad":"Ayşe","tur":"archer"}')); const h = await soz(w, 'hos'); assert.equal(h[1].k[0].ad, 'Ayşe'); await assert.rejects(soz(W(c, { origin: 'https://evil.example' }), 'hos')); const y = W('goz=1.a.x.y'); assert.deepEqual(await soz(y, 'son'), ['son', 'kod']); const g = soz(w, 'son'); await yap('bitir', id); assert.deepEqual(await g, ['son', 'bitti']); for (const p of [...oda.P.values()]) oda.sil(p); await yap('hepsi');
});
test('and without WebSocket: events down, posts up', async () => {
  await yap('ac'); await yap('yeni'); const [[, q]] = Object.entries(await kodlar()), c = cer(await gir(q.k)), ac = new AbortController(), r = await al('sse?no=abc1', { cookie: c, signal: ac.signal }); assert.match(r.headers.get('content-type'), /event-stream/); const rd = r.body.getReader(); let s = ''; assert.equal((await al('up?no=yok', { method: 'POST', cookie: c, body: 'y1' })).status, 409);
  assert.equal((await al('up?no=abc1', { method: 'POST', cookie: c, body: 'm{"ad":"Can","tur":"dwarf"}\ny7' })).status, 204); while (!/"y",7/.test(s)) s += new TextDecoder().decode((await rd.read()).value); assert.match(s, /"hos"/); ac.abort(); for (const p of [...oda.P.values()]) oda.sil(p); await yap('hepsi'); await yap('kapat');
});
