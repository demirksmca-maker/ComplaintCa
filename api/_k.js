// /k/<secret>/ (rewritten to /api/rapor?k=...): one private page for the site
// owner. This repository is public, so it holds only the SHA-256 of the secret
// part of the path (192 random bits) and encrypted files (data/k). The key that
// opens them is made by the server itself on first use and never leaves the store;
// /k/<secret>/key shows its public half, which is all the packing script needs.
//
// The first visitor of the link chooses a passcode. Only a salted scrypt hash is
// stored (Upstash); a signed cookie then remembers the device. Every file is
// checked against that cookie. Wrong tries are limited per IP and per day, and
// if the store can't be reached the page stays shut.
import { createHash, createHmac, createPrivateKey, createPublicKey, createDecipheriv, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const DIR = join(process.cwd(), 'data', 'k');
const AGE = 400 * 24 * 3600;
const PATH_SHA = '0ae387b998c71efd516501cf7fac3b7ef3debaa85eaaffe674ecf4c7ecd9cc61';
export const IP_TRIES = 5, IP_WINDOW = 900, DAY_TRIES = 30;
const SPKI = Buffer.from('302a300506032b656e032100', 'hex'), PKCS8 = Buffer.from('302e020100300506032b656e04220420', 'hex');
const space = () => (process.env.VERCEL_ENV === 'production' ? 'k:p' : 'k:t');
const sha = s => createHash('sha256').update(s).digest();
const same = (a, b) => timingSafeEqual(sha(String(a)), sha(String(b)));
export const isPath = (s, want = process.env.K_TEST_SHA || PATH_SHA) => timingSafeEqual(sha(s), Buffer.from(want, 'hex'));

async function redis(...commands) {
  const base = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!base || !token) throw new Error('no store');
  const r = await fetch(`${base}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(4000)
  });
  if (!r.ok) throw new Error('store ' + r.status);
  return (await r.json()).map(x => { if (x.error) throw new Error('store'); return x.result; });
}

// ---- files: 32-byte ephemeral X25519 key | 16-byte tag | AES-256-GCM text
export function open(buf, rawKey) {
  const eph = buf.subarray(0, 32);
  const secret = diffieHellman({
    privateKey: createPrivateKey({ key: Buffer.concat([PKCS8, rawKey]), format: 'der', type: 'pkcs8' }),
    publicKey: createPublicKey({ key: Buffer.concat([SPKI, eph]), format: 'der', type: 'spki' })
  });
  const k = Buffer.from(hkdfSync('sha256', secret, eph, 'k-file', 44));
  const d = createDecipheriv('aes-256-gcm', k.subarray(0, 32), k.subarray(32));
  d.setAuthTag(buf.subarray(32, 48));
  return Buffer.concat([d.update(buf.subarray(48)), d.final()]);
}
const der = (k, type) => k.export({ format: 'der', type }).subarray(-32);
let kept, index;
async function key() {
  if (kept) return kept;
  let [k] = await redis(['GET', 'k:key']);
  if (!k) {
    await redis(['SET', 'k:key', der(generateKeyPairSync('x25519').privateKey, 'pkcs8').toString('base64'), 'NX']);
    [k] = await redis(['GET', 'k:key']);
  }
  const raw = Buffer.from(k || '', 'base64');
  if (raw.length !== 32) throw new Error('bad key');
  return (kept = raw);
}
const publicHalf = raw => der(createPublicKey(createPrivateKey({ key: Buffer.concat([PKCS8, raw]), format: 'der', type: 'pkcs8' })), 'spki').toString('base64');
const blob = async name => open(await readFile(join(DIR, name + '.bin')), await key());
const list = async () => (index ||= JSON.parse(await blob('index')));

// ---- device cookie: <expiry>.<passcode record id>.<signature>
const sign = (s, raw) => createHmac('sha256', Buffer.from(hkdfSync('sha256', raw, space(), 'k-cookie', 32))).update(s).digest('base64url');
const ticket = (id, raw) => { const s = `${Math.floor(Date.now() / 1000) + AGE}.${id}`; return `${s}.${sign(s, raw)}`; };
function device(header, raw) {
  const m = /(?:^|;\s*)k_dev=(\d+)\.([\w-]+)\.([\w-]+)(?:;|$)/.exec(header || '');
  return m && same(m[3], sign(`${m[1]}.${m[2]}`, raw)) && Number(m[1]) * 1000 > Date.now() ? m[2] : null;
}
// The passcode record. File requests may reuse it for a minute, so that one
// page load does not read the store a hundred times.
let seen = { t: 0 };
async function record(fresh) {
  if (fresh || Date.now() - seen.t > 60000) {
    const [raw] = await redis(['GET', `${space()}:pw`]);
    seen = { t: Date.now(), rec: raw ? JSON.parse(raw) : null };
  }
  return seen.rec;
}

const hash = (code, salt) => new Promise((ok, no) => scrypt(String(code).normalize('NFKC'), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 67108864 }, (e, h) => (e ? no(e) : ok(h.toString('base64url')))));

function door(first, note = '') {
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#07090d"><title>Giriş</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:24px;background:radial-gradient(70% 46% at 50% 44%,#1d2a3a,#0c1119 55%,#07090d);color:#f6e9d2;font:500 18px/1.45 system-ui,Roboto,sans-serif}
form{width:100%;max-width:340px;display:grid;gap:12px}h1{margin:0;font-size:28px;line-height:1.15}p{margin:0 0 4px}label{font-size:16px}
input{display:block;width:100%;min-height:52px;margin-top:4px;padding:8px 14px;border:2px solid rgba(214,182,128,.62);border-radius:12px;background:#0b0e13;color:inherit;font-size:20px}
button{min-height:54px;border:0;border-radius:13px;background:#ff9a3c;color:#120b05;font:800 20px system-ui,Roboto,sans-serif}:focus-visible{outline:3px solid #f6e9d2;outline-offset:2px}.no{color:#ffb39c}</style></head><body>
<form method="post" action=""><h1>${first ? 'Şifreni belirle' : 'Şifreni yaz'}</h1>${first ? '<p>Bu sayfa bundan sonra yalnızca bu şifreyle açılır. En az 4 karakter seç.</p>' : ''}${note ? `<p class="no" role="alert">${note}</p>` : ''}
<label>Şifre<input name="p" type="password" minlength="${first ? 4 : 1}" maxlength="64" required autofocus autocomplete="${first ? 'new' : 'current'}-password"></label>
${first ? '<label>Şifre, bir daha<input name="p2" type="password" minlength="4" maxlength="64" required autocomplete="new-password"></label>' : ''}
<button>${first ? 'Kaydet ve aç' : 'Aç'}</button></form></body></html>`;
}

const telStub = function(){const pr={7938:'WebGL 2.0',35724:'WebGL GLSL ES 3.00',3379:4096,34076:4096,34930:16,35660:16,35661:32,34921:16,36347:1024,36349:1024,36348:30,36183:4,3088:[0,0,412,860],2978:[0,0,412,860]};const f={getParameter:k=>k in pr?pr[k]:1024,getContextAttributes:()=>({alpha:false,antialias:false}),getSupportedExtensions:()=>[],getExtension:n=>/float/.test(n)?{}:null,getShaderPrecisionFormat:()=>({precision:23,rangeMin:127,rangeMax:127}),getProgramParameter:(p,k)=>k===35718||k===35721||k===35382?0:true,getShaderParameter:()=>true,getProgramInfoLog:()=>'',getShaderInfoLog:()=>'',getError:()=>0,checkFramebufferStatus:()=>36053,isContextLost:()=>false,clientWaitSync:()=>37146,getUniformLocation:()=>({}),getAttribLocation:()=>0};const o=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,...a){if(!/webgl/.test(t))return o.call(this,t,...a);const c=this;return c.__f??=new Proxy({},{get(T,k){if(k in T)return T[k];if(k==='canvas')return c;if(k==='drawingBufferWidth')return c.width;if(k==='drawingBufferHeight')return c.height;if(f[k])return f[k];if(typeof k==='string'&&/^[A-Z0-9_]+$/.test(k))return WebGL2RenderingContext[k];if(/^create|^fence/.test(k))return ()=>({});return ()=>undefined}})};window.__er=[];addEventListener('error',e=>__er.push(String(e.error&&e.error.stack||e.message).slice(0,300)));const ce=console.error;console.error=(...a)=>{__er.push(a.map(x=>String(x&&x.stack||x).slice(0,300)).join(' '));ce(...a)}};
export async function kPage(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  // same-origin, not no-referrer: with that, browsers send "Origin: null" on the form below.
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'private, no-store');
  const text = (code, s) => { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); return res.status(code).send(s); };
  const html = (code, s) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.status(code).send(s); };
  const full = String(req.query.k), cut = full.indexOf('/'), secret = cut < 0 ? full : full.slice(0, cut);
  if (!isPath(secret)) return text(404, 'Not found');
  const home = `/k/${secret}/`, rest = cut < 0 ? null : full.slice(cut + 1);
  if (rest === null) { res.setHeader('Location', home); return res.status(308).end(); }
  if (!['GET', 'HEAD', 'POST'].includes(req.method)) return text(405, 'Method not allowed');
  try {
    const raw = await key(), id = device(req.headers.cookie, raw);
    if (rest) {
      if (process.env.VERCEL_ENV === 'preview' && rest === 'deneme') { // test branch only, never merged
        const ip = String(req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim(), t = Math.floor(Date.now() / 1000 / IP_WINDOW);
        await redis(['DEL', `${space()}:ip:${ip}:${t}`], ['DEL', `${space()}:day:${Math.floor(Date.now() / 86400000)}`], ['DEL', `${space()}:pw`]); seen.t = 0;
        return html(200, `<!DOCTYPE html><title>deneme</title><p id="l"></p><pre id="o"></pre><script>
const o=document.getElementById('o'),say=(n,ok,x)=>{o.textContent+=(ok?'OK  ':'BAD ')+n+' '+x+'\\n'};
const c=[...crypto.getRandomValues(new Uint8Array(12))].map(x=>x.toString(36)).join(''),V='${(await list()).v}/';
const N=${JSON.stringify(Object.keys((await list()).files).sort())},hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
(async()=>{try{let r=await fetch('./',{method:'POST',body:new URLSearchParams({p:c,p2:c})});await r.text();const hs=[];let bad=0,bytes=0;
for(let i=0;i<N.length;i+=8)hs.push(...await Promise.all(N.slice(i,i+8).map(async n=>{const q=await fetch(V+n,{cache:'no-store'}),b=await q.arrayBuffer();if(!q.ok){bad++;say(n,false,q.status)}bytes+=b.byteLength;return hex(await crypto.subtle.digest('SHA-256',b))})));
for(const n of ['KAYNAKLAR.md','acik.js','batik.glb','batik.js','batik_manastir.js','canta.js','canta_ui.js','cuce.js','diyar.js','dunya.js','dunya_beden.js','dunya_hava.js','dunya_isik.js','dunya_kamera.js','dunya_model.js','dunya_su.js','dunya_yer.js','dunya_zemin.js','engine.js','esya_tablo.js','firtina_gorev.js','foes.js','gecit.js','gok_uyku_d.webp','gokler.json','gorunus.js','hayvan.js','hero.js','input.js','kanatlar.js','kilit.js','kral_yolu.js','kul_korusu.js','magma_ocagi.js','mahzen.js','main.js','noktalar.js','omuz.js','orman.json','pvp.js','pvp_harita.js','sehir_acik.js','sehir_ek.js','sound.js','stage.js','story.js','ui.js','wings.js'])say(n,N.includes(n),'listed');say('files load',!bad&&N.length===531,N.length+' '+bytes);say('every byte as packed',hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(hs.join(''))))==='88036539e1f9e509dcf2e2626d4f1d7e89e65f7d3d3e63400b19bb1ee14678ad','');{/*TELTEST*/const T=document.createElement('textarea'),K=document.createElement('button'),F=document.createElement('iframe'),B=document.createElement('button');T.setAttribute('aria-label','kod');K.textContent='Calistir';B.textContent='Telefon';F.id='tel';F.style.cssText='position:fixed;right:0;top:0;border:0;width:412px;height:860px';document.body.prepend(B,T,K);B.onclick=()=>{F.src='./?tel=1';document.body.append(F);say('phone',true,'')};K.onclick=()=>{const s=document.createElement('script');s.textContent='(async()=>{try{const W=document.getElementById("tel").contentWindow,D=W.document,w=t=>new Promise(r=>setTimeout(r,t));'+T.value+'\\n}catch(e){say("code",false,String(e&&e.stack).slice(0,400))}})()';document.body.append(s)};window.say=say}{/*SESTEST*/const b=document.createElement('button');b.textContent='Ses dene';document.body.prepend(b);b.onclick=async()=>{try{const U=Object.keys(performance.getEntriesByType('resource')).length&&performance.getEntriesByType('resource').map(r=>r.name).find(u=>u.endsWith('/dunya_ses.mp3')),ac=new AudioContext(),out=ac.createGain(),an=ac.createAnalyser();an.fftSize=2048;out.connect(an);an.connect(ac.destination);await ac.resume();const {Sesler}=await import(U.replace('.mp3','.js'));const G={sound:{kart:{ac,out},off:false},me:{x:0,z:0},stage:{yaw:0}},Q=new Sesler(G),W={kent:{r:0},R:{ova:1,orman:0,batak:0,kar:0,yanik:0},Z:{nehir:()=>1e9,lav:()=>1e9,y:()=>9},selaleler:[]},w=t=>new Promise(r=>setTimeout(r,t)),rms=async(n)=>{let m=0;const d=new Float32Array(2048);for(let i=0;i<n;i++){an.getFloatTimeDomainData(d);m=Math.max(m,Math.sqrt(d.reduce((a,v)=>a+v*v,0)/2048));Q.update(.05,W);await w(50)}return m.toFixed(4)};for(let i=0;i<200&&!(Q.muzik?.s);i++){Q.update(.05,W);await w(50)}say('music',!!Q.muzik?.s,ac.state+' len '+Q.muzik?.b?.duration.toFixed(1)+' world '+Q.b?.duration.toFixed(1));say('level in the city',true,await rms(120));const g1=Q.muzik.g.gain.value;W.kent.r=500;await rms(100);say('fades away',Q.muzik.g.gain.value<.02,g1.toFixed(3)+' > '+Q.muzik.g.gain.value.toFixed(4));out.gain.value=0;W.kent.r=0;await rms(30);say('muted by the sound button',true,await rms(20));say('SESEND',true,'')}catch(e){say('sound error',false,String(e&&e.stack).slice(0,300))}}}say('END',true,'')}catch(e){say('error',false,e)}})()
</script>`);
      }
      if (rest === 'key') return text(200, publicHalf(raw));
      if (!id || req.method === 'POST' || (await record())?.id !== id) return text(401, 'Locked');
      const all = await list();
      // sw.js keeps every file on the phone under its own hash; this is the version's list of them
      if (rest === 'liste') { res.setHeader('Content-Type', 'application/json'); return res.status(200).send(JSON.stringify({ v: all.v, f: Object.fromEntries(Object.entries(all.files).filter(([, f]) => f.h).map(([n, f]) => [n, f.h])) })); }
      if (rest === 'sw.js' && all.files['sw.js']) { res.setHeader('Content-Encoding', 'gzip'); res.setHeader('Content-Type', all.files['sw.js'].t); return res.status(200).send(await blob(all.files['sw.js'].b)); }
      const [v, ...name] = rest.split('/'), f = Object.hasOwn(all.files, name.join('/')) && all.files[name.join('/')];
      if (!f) return text(404, 'Not found');
      const body = await blob(f.b);
      if (v === all.v) res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
      if (f.gz) res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Type', f.t);
      if (f.n) res.setHeader('Content-Disposition', `attachment; filename="${f.n}"`);
      return res.status(200).send(body);
    }

    const at = `${space()}:pw`, rec = await record(true);
    if (req.method !== 'POST') {
      if (!rec || rec.id !== id) return html(200, door(!rec));
      const all = await list();
      const TEL = process.env.VERCEL_ENV === 'preview' && String(req.url).includes('tel=1') ? `<script>(${telStub})()</script>` : ''; // test branch only
      return html(200, String(await blob(all.page)).replace('<head>', () => `<head><base href="${home}${all.v}/">${TEL}`));
    }

    // A form on another site must not be able to set or try a passcode.
    let from = ''; try { from = new URL(req.headers.origin).host; } catch { /* none */ }
    if (from !== req.headers.host) return text(403, 'Forbidden');
    const b = req.body && typeof req.body === 'object' ? req.body : {}, p = typeof b.p === 'string' ? b.p : '';
    const enter = who => {
      res.setHeader('Set-Cookie', `k_dev=${ticket(who, raw)}; Path=${home}; Max-Age=${AGE}; HttpOnly; Secure; SameSite=Lax`);
      res.setHeader('Location', home);
      return res.status(303).end();
    };
    if (!rec) {
      if (p.length < 4 || p.length > 64) return html(400, door(true, 'Şifre en az 4 karakter olmalı.'));
      if (p !== b.p2) return html(400, door(true, 'İki şifre aynı değil, bir daha yaz.'));
      const salt = randomBytes(16).toString('base64url'), mine = randomBytes(9).toString('base64url');
      const set = (await redis(['SET', at, JSON.stringify({ id: mine, salt, hash: await hash(p, salt) }), 'NX', ...(space() === 'k:p' ? [] : ['EX', 3600])]))[0];
      seen.t = 0;
      return set === 'OK' ? enter(mine) : html(409, door(false, 'Şifre az önce belirlendi. O şifreyi yaz.'));
    }
    // Counted before the check, so parallel tries can't slip past the limit.
    const ip = String(req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim(), now = Date.now();
    const one = `${space()}:ip:${ip}:${Math.floor(now / 1000 / IP_WINDOW)}`, day = `${space()}:day:${Math.floor(now / 86400000)}`;
    const n = await redis(['INCR', one], ['EXPIRE', one, IP_WINDOW * 2], ['INCR', day], ['EXPIRE', day, 172800]);
    if (n[0] > IP_TRIES || n[2] > DAY_TRIES) return html(429, door(false, 'Çok fazla yanlış deneme oldu. Biraz bekleyip yeniden dene.'));
    if (p.length > 64 || !same(await hash(p, rec.salt), rec.hash)) return html(401, door(false, 'Şifre yanlış.'));
    await redis(['DEL', one], ['DECR', day]);
    return enter(rec.id);
  } catch (e) {
    console.error('k error:', e && e.message);
    return text(503, 'Şu an açılamıyor, birazdan yeniden dene.');
  }
}
