// preview only: opens sockets from the server side, since our test browser has none
export async function dene(req, res) {
  const q = req.query, n = +q.n || 4, sn = +q.s || 5, gap = +q.gap || 0, hz = +q.hz || 10, host = req.headers.host, out = [], ids = {}, rt = [], S = []; let got = 0;
  const w = ms => new Promise(r => setTimeout(r, ms)), t0 = Date.now();
  for (let i = 0; i < n; i++) {
    const t = Date.now(); let s; try { s = new WebSocket(`wss://${host}/goz/ws`, { headers: { cookie: req.headers.cookie || '' } }); } catch (e) { out.push('ctor ' + e.message); break; }
    S.push(s); s.onopen = () => { s.t0 = Date.now(); out.push(`${i} open ${s.t0 - t}`); }; s.onerror = e => out.push(`${i} err ${e.message || e.error?.message || ''}`); s.onclose = e => out.push(`${i} closed ${e.code} ${((Date.now() - (s.t0 || t)) / 1000).toFixed(1)}`);
    s.onmessage = m => { m = JSON.parse(m.data); if (m.id) { ids[m.id] = (ids[m.id] || 0) + 1; out.push(`${i} ${JSON.stringify(m)}`); } else { got++; rt.push(Date.now() - m.t); } };
    if (gap) await w(gap);
  }
  await w(3000); const iv = setInterval(() => { for (const s of S) if (s.readyState === 1) s.send(JSON.stringify({ t: Date.now() })); }, 1000 / hz);
  await w(sn * 1000); clearInterval(iv); await w(500); for (const s of S) try { s.close(); } catch { /* gone */ } rt.sort((a, b) => a - b); await w(300);
  res.status(200).json({ sec: (Date.now() - t0) / 1000, ids, got, of: n * (n - 1) * sn * hz, med: rt[rt.length >> 1], p95: rt[rt.length * .95 | 0], max: rt[rt.length - 1], out });
}
