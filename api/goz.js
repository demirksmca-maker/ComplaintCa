import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { accept } from './_goz-ws.js';
const ID = randomBytes(3).toString('hex'), T0 = Date.now(), all = new Set(); let cpu0 = process.cpuUsage(), ups = 0, posts = 0;
const cpu = () => { const u = process.cpuUsage(cpu0); return Math.round((u.user + u.system) / 1000); };
const give = (m, but) => { for (const o of all) if (o !== but) o.send(m); };
const server = http.createServer((req, res) => {
  const p = req.url.split('?')[0];
  if (p.endsWith('/sse')) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
    const s = { send: m => res.write('data: ' + m + '\n\n') }; all.add(s); s.send(JSON.stringify({ id: ID, up: Date.now() - T0, n: all.size })); req.on('close', () => all.delete(s)); res.on('close', () => all.delete(s)); return;
  }
  if (p.endsWith('/up')) { let b = ''; req.on('data', d => b += d); req.on('end', () => { posts++; give(b); res.setHeader('X-Id', ID); res.statusCode = 200; res.end(ID); }); return; }
  res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ id: ID, up: Date.now() - T0, n: all.size, ups, posts, cpu: cpu(), url: req.url }));
});
accept(server, () => ({}), (s) => { ups++; all.add(s); s.send(JSON.stringify({ id: ID, up: Date.now() - T0, n: all.size })); s.onmessage = m => give(m, s); s.onclose = () => all.delete(s); });
export default server;
