import test from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createHash, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// A throwaway key, a throwaway pack and a pretend store: nothing real is used.
const { publicKey, privateKey } = generateKeyPairSync('x25519');
const seal = text => {
  const e = generateKeyPairSync('x25519'), eph = e.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const k = Buffer.from(hkdfSync('sha256', diffieHellman({ privateKey: e.privateKey, publicKey }), eph, 'k-file', 44));
  const c = createCipheriv('aes-256-gcm', k.subarray(0, 32), k.subarray(32)), body = Buffer.concat([c.update(text), c.final()]);
  return Buffer.concat([eph, c.getAuthTag(), body]);
};
const dir = mkdtempSync(join(tmpdir(), 'k-')); mkdirSync(join(dir, 'data', 'k'), { recursive: true });
const put = (n, s) => writeFileSync(join(dir, 'data', 'k', n + '.bin'), seal(s));
put('aa', '<!DOCTYPE html><html><head><title>oyun</title></head></html>'); put('bb', 'let a = 1'); put('cc', 'worker');
put('index', JSON.stringify({ v: 'v1', page: 'aa', files: { 'main.js': { b: 'bb', h: 'f00d', t: 'text/javascript' }, 'sw.js': { b: 'cc', t: 'text/javascript' }, 'x.zip': { b: 'bb', t: 'application/zip', n: 'x.zip' } } }));
const cwd = process.cwd(); process.chdir(dir);
const PATH = 'Abcdefghijklmnopqrstuvwx';
const KEY = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32).toString('base64');
Object.assign(process.env, { K_TEST_SHA: createHash('sha256').update(PATH).digest('hex'), KV_REST_API_URL: 'http://store', KV_REST_API_TOKEN: 't', VERCEL_ENV: 'production' });
delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN;
const empty = () => new Map([['k:key', KEY]]);
let db = empty(), down = false;
globalThis.fetch = async (u, o) => {
  if (down) throw new Error('down');
  const out = JSON.parse(o.body).map(([c, k, v, ...x]) => {
    if (c === 'GET') return db.get(k) ?? null;
    if (c === 'SET') { if (x.includes('NX') && db.has(k)) return null; db.set(k, v); return 'OK'; }
    if (c === 'INCR' || c === 'DECR') { db.set(k, (db.get(k) || 0) + (c === 'INCR' ? 1 : -1)); return db.get(k); }
    if (c === 'DEL') return db.delete(k) ? 1 : 0;
    return 1;
  });
  return { ok: true, json: async () => out.map(result => ({ result })) };
};
const { kPage, IP_TRIES, DAY_TRIES } = await import(pathToFileURL(join(cwd, 'api', '_k.js')).href);
process.on('exit', () => process.chdir(cwd));

async function ask(k, { method = 'GET', body, cookie, ip = '1.1.1.1', origin = 'https://site' } = {}) {
  const r = { h: {}, setHeader(a, b) { r.h[a.toLowerCase()] = b; }, status(c) { r.code = c; return r; }, send(b) { r.body = String(b); return r; }, end() { return r; } };
  await kPage({ method, query: { k }, body, headers: { host: 'site', origin, cookie, 'x-forwarded-for': ip } }, r);
  return r;
}
const post = (p, more = {}) => ask(PATH + '/', { method: 'POST', body: { p, ...more.b }, ...more });
const jar = r => r.h['set-cookie'].split(';')[0];
const good = createHash('sha256').update('test').digest('hex').slice(0, 9);

test('a wrong or missing secret path shows nothing', async () => {
  for (const k of ['', 'x', PATH.toLowerCase() + '/', PATH + 'x/']) assert.equal((await ask(k)).code, 404);
  assert.equal((await ask(PATH)).h.location, `/k/${PATH}/`);
});

test('files stay shut before and after the passcode is chosen; the owner gets in', async () => {
  db = empty();
  assert.equal((await ask(PATH + '/v1/main.js')).code, 401);
  const first = await ask(PATH + '/');
  assert.match(first.body, /Şifreni belirle/); assert.match(first.h['x-robots-tag'], /noindex/); assert.doesNotMatch(first.body, /oyun/);
  assert.equal((await post('abc', { b: { p2: 'abc' } })).code, 400);
  assert.equal((await post(good, { b: { p2: 'other' } })).code, 400);
  assert.equal((await post(good, { b: { p2: good }, origin: 'https://evil' })).code, 403);
  assert.equal(db.size, 1);
  const set = await post(good, { b: { p2: good } });
  assert.equal(set.code, 303); assert.match(set.h['set-cookie'], /HttpOnly; Secure; SameSite=Lax/);
  assert.ok(![...db.values()].join().includes(good), 'the passcode itself is never stored');
  assert.match((await ask(PATH + '/')).body, /Şifreni yaz/);
  const page = await ask(PATH + '/', { cookie: jar(set) });
  assert.match(page.body, /<base href="\/k\/Abcdefghijklmnopqrstuvwx\/v1\/">/);
  const js = await ask(PATH + '/v1/main.js', { cookie: jar(set) });
  assert.equal(js.body, 'let a = 1'); assert.match(js.h['cache-control'], /^private/);
  assert.equal(js.h['content-disposition'], undefined);
  assert.equal((await ask(PATH + '/v1/x.zip')).code, 401);
  const zip = await ask(PATH + '/v1/x.zip', { cookie: jar(set) });
  assert.equal(zip.h['content-type'], 'application/zip'); assert.equal(zip.h['content-disposition'], 'attachment; filename="x.zip"');
  for (const n of ['v1/none.js', 'v1/../index', 'v1/constructor', 'v1/__proto__']) assert.equal((await ask(PATH + '/' + n, { cookie: jar(set) })).code, 404);
  const [a, b, c] = jar(set).split('.');
  for (const bad of [`${a}.${b}.${c.slice(0, -2)}xx`, `k_dev=9999999999.${b}.${c}`, 'k_dev=1.a.b']) assert.equal((await ask(PATH + '/v1/main.js', { cookie: bad })).code, 401);
});

test('the phone store: list and worker only for an unlocked device', async () => {
  for (const n of ['liste', 'sw.js', 'liste/x', 'sw.js/x']) for (const cookie of [undefined, 'k_dev=9999999999.a.b']) { const r = await ask(PATH + '/' + n, { cookie }); assert.equal(r.code, 401); assert.equal(r.body, 'Locked'); }
  for (const n of ['liste', 'sw.js']) assert.equal((await ask('x' + PATH + '/' + n)).code, 404);
  const cookie = jar(await post(good, { ip: '7.7.7.7' })), l = await ask(PATH + '/liste', { cookie }), w = await ask(PATH + '/sw.js', { cookie });
  assert.deepEqual(JSON.parse(l.body), { v: 'v1', f: { 'main.js': 'f00d' } }); assert.equal(l.h['cache-control'], 'private, no-store');
  assert.equal(w.code, 200); assert.equal(w.body, 'worker'); assert.match(w.h['content-type'], /javascript/); assert.equal(w.h['cache-control'], 'private, no-store');
  assert.equal(w.h['service-worker-allowed'], undefined); // so its reach ends at /k/<secret>/
  assert.match((await ask(PATH + '/v1/main.js', { cookie })).h['cache-control'], /immutable/);
  assert.equal((await ask(PATH + '/v0/main.js', { cookie })).h['cache-control'], 'private, no-store');
  for (const p of ['liste', 'sw.js']) assert.equal((await ask(PATH + '/' + p, { cookie, method: 'POST' })).code, 401);
});

test('a second opener cannot replace the passcode', async () => {
  const before = JSON.stringify([...db.entries()].filter(([k]) => k.endsWith(':pw')));
  assert.equal((await post('another1', { b: { p2: 'another1' }, ip: '9.9.9.9' })).code, 401);
  assert.equal(JSON.stringify([...db.entries()].filter(([k]) => k.endsWith(':pw'))), before);
});

test('wrong tries are limited per IP and per day, the right one resets', async () => {
  for (let i = 0; i < IP_TRIES; i++) assert.equal((await post('wrong' + i, { ip: '2.2.2.2' })).code, 401);
  assert.equal((await post(good, { ip: '2.2.2.2' })).code, 429);
  assert.equal((await post(good, { ip: '3.3.3.3' })).code, 303);
  let code; for (let i = 0; i < DAY_TRIES + 5; i++) code = (await post('nope', { ip: '4.4.4.' + i })).code;
  assert.equal(code, 429); assert.equal((await post(good, { ip: '5.5.5.5' })).code, 429);
});

test('shut when the store is down', async () => {
  down = true; assert.equal((await ask(PATH + '/')).code, 503); assert.equal((await post(good)).code, 503); down = false;
});

test('only the public half of the key is shown, and a reset passcode shuts old devices out', async () => {
  const r = await ask(PATH + '/key');
  assert.equal(r.body, publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64'));
  db = empty(); const one = jar(await post(good, { b: { p2: good } }));
  assert.equal((await ask(PATH + '/v1/main.js', { cookie: one })).code, 200);
  db = empty(); await ask(PATH + '/');
  assert.equal((await ask(PATH + '/v1/main.js', { cookie: one })).code, 401);
  assert.match((await ask(PATH + '/', { cookie: one })).body, /Şifreni belirle/);
});
