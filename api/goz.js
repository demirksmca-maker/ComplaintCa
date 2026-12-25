import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { accept } from './_goz-ws.js';
const ID = randomBytes(3).toString('hex'), T0 = Date.now(), all = new Set(); let cpu = process.cpuUsage();
const server = http.createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); const u = process.cpuUsage(cpu); res.end(JSON.stringify({ id: ID, up: Date.now() - T0, n: all.size, url: req.url, cpu: (u.user + u.system) / 1000, h: Object.keys(req.headers).filter(k => /vercel|host|origin/.test(k)) })); });
accept(server, () => ({}), (s) => { all.add(s); s.send(JSON.stringify({ id: ID, up: Date.now() - T0, n: all.size })); s.onmessage = m => { for (const o of all) if (o !== s) o.send(m); }; s.onclose = () => all.delete(s); });
export default server;
