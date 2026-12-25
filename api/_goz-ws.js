// A small WebSocket (RFC 6455) server side for one http.Server: text and binary
// messages, ping/pong, close. No package needed, the site has no install step.
import { createHash } from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX = 64 * 1024;

export class Socket {
  constructor(sock) {
    this.sock = sock; this.open = true; this.buf = Buffer.alloc(0); this.parts = null; this.onmessage = this.onclose = null; this.seen = Date.now();
    sock.setNoDelay?.(true); sock.setTimeout?.(0);
    sock.on('data', d => this.read(d)); sock.on('error', () => this.end()); sock.on('close', () => this.end()); sock.on('end', () => this.end());
  }
  end() { if (!this.open) return; this.open = false; try { this.sock.destroy(); } catch { /* gone */ } this.onclose?.(); }
  frame(op, data) {
    if (!this.open) return;
    const n = data.length, h = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | op; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })();
    try { this.sock.write(Buffer.concat([h, data])); } catch { this.end(); }
  }
  send(s) { this.frame(typeof s === 'string' ? 1 : 2, Buffer.from(s)); }
  ping() { this.frame(9, Buffer.alloc(0)); }
  // bytes not yet taken by the network: a slow phone is skipped, not queued for
  get waiting() { return this.sock.writableLength || 0; }
  close(code = 1000, why = '') {
    if (!this.open) return;
    const b = Buffer.alloc(2 + Buffer.byteLength(why)); b.writeUInt16BE(code); b.write(why, 2); this.frame(8, b);
    setTimeout(() => this.end(), 1500).unref?.();
  }
  read(d) {
    this.seen = Date.now(); this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    while (this.open && this.buf.length >= 2) {
      const b = this.buf, fin = b[0] & 0x80, op = b[0] & 15, masked = b[1] & 0x80; let n = b[1] & 127, at = 2;
      if (n === 126) { if (b.length < 4) return; n = b.readUInt16BE(2); at = 4; } else if (n === 127) { if (b.length < 10) return; n = Number(b.readBigUInt64BE(2)); at = 10; }
      if (!masked || n > MAX || (b[0] & 0x70)) return this.close(1002, 'bad frame');
      if (b.length < at + 4 + n) return;
      const m = b.subarray(at, at + 4), p = Buffer.from(b.subarray(at + 4, at + 4 + n)); for (let i = 0; i < n; i++) p[i] ^= m[i & 3];
      this.buf = b.subarray(at + 4 + n);
      if (op === 8) { this.frame(8, p.subarray(0, 2)); return this.end(); }
      if (op === 9) { this.frame(10, p); continue; }
      if (op === 10) continue;
      if (op) this.parts = { op, d: [p], n }; else if (this.parts) { this.parts.d.push(p); this.parts.n += n; } else return this.close(1002, 'bad frame');
      if (this.parts.n > MAX) return this.close(1009, 'too big');
      if (fin) { const { op: o, d: list } = this.parts; this.parts = null; const all = Buffer.concat(list); try { this.onmessage?.(o === 1 ? all.toString('utf8') : all); } catch (e) { console.error('ws message:', e && e.message); } }
    }
  }
}

// allow(req) says who may come in: null (refused) or anything, handed on to made().
export function accept(server, allow, made) {
  server.on('upgrade', async (req, sock, head) => {
    sock.on('error', () => { });
    const no = (s) => { try { sock.end(`HTTP/1.1 ${s}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch { /* gone */ } };
    const key = req.headers['sec-websocket-key'];
    if (!key || !/websocket/i.test(req.headers.upgrade || '')) return no('400 Bad Request');
    let who; try { who = await allow(req); } catch (e) { console.error('ws allow:', e && e.message); return no('503 Service Unavailable'); }
    if (!who) return no('403 Forbidden');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(key + GUID).digest('base64')}\r\n\r\n`);
    const s = new Socket(sock); made(s, who, req); if (head?.length) s.read(head);
  });
}
