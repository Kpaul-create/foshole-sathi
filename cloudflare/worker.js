import { DurableObject } from 'cloudflare:workers';

const response = (error, status) => Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const allowed = /^\/api\/(session|changes|consent|onboard|private-code|recover|turn|farm|memories|memory-log|forget|logout|weather|fuel|markets|growing|speak|transcribe|agent|ask|kb\/search|inventory(?:\/[\w-]+)?|(?:geo|soil)(?:\/\d+)?|tasks(?:\/[\w-]+\/done)?|(?:photos|scans)(?:\/[\w-]+\/image)?)$/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/_origin') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return response('missing', 404);
      const digest = await crypto.subtle.digest('SHA-256', encoder.encode(request.headers.get('X-Sathi-Origin') || ''));
      const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
      if (!env.ORIGIN_HASH || !crypto.subtle.timingSafeEqual(encoder.encode(hex), encoder.encode(env.ORIGIN_HASH))) {
        return response('missing', 404);
      }
    } else if (allowed.test(url.pathname) || url.pathname === '/health') {
      const site = request.headers.get('Sec-Fetch-Site');
      const origin = request.headers.get('Origin');
      if ((origin && origin !== url.origin) || site === 'cross-site') return response('origin', 403);
      if (!['GET','POST','PUT','PATCH','DELETE'].includes(request.method)) return response('method', 405);
      if (env.LIMIT && (request.method !== 'GET' || /^\/api\/(session|growing|markets|weather|memories)$/.test(url.pathname))) {
        const { success } = await env.LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'anonymous' });
        if (!success) return response('slow_down', 429);
      }
    } else {
      return response('missing', 404);
    }
    const id = env.DEMO.idFromName('sathi');
    return env.DEMO.get(id, { locationHint: 'apac' }).fetch(request);
  }
};

// Only a server with the private origin token can attach. No local port or filesystem
// is exposed. The socket carries a fixed list of ASGI paths and two request headers.
export class Demo extends DurableObject {
  pending = new Map();

  async fetch(request) {
    const url = new URL(request.url);
    const sockets = this.ctx.getWebSockets();
    if (url.pathname === '/_origin') {
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      for (const socket of sockets) socket.close(1000, 'reconnected');
      return new Response(null, { status: 101, webSocket: client });
    }
    const socket = sockets.find(s => s.readyState === 1);
    if (!socket) return response('origin_offline', 503);
    if (this.pending.size >= 24) return response('busy', 503);
    const max = /\/(scans|photos)$/.test(url.pathname) ? 6 * 1024 * 1024
      : url.pathname === '/api/transcribe' ? 660000 : 24576;
    const size = Number(request.headers.get('Content-Length') || 0);
    if (size > max || (request.body && !size)) return response('photo_size', 413);
    const id = crypto.randomUUID();
    const cookie = request.headers.get('Cookie')?.match(/(?:^|;\s*)sathi_session=([\w-]{1,150})/)?.[1];
    const header = encoder.encode(JSON.stringify({ id, path: url.pathname + url.search, method: request.method,
      type: request.headers.get('Content-Type') || 'application/json', token: cookie }) + '\n');
    const body = await request.arrayBuffer();
    if (body.byteLength > max) return response('photo_size', 413);
    const frame = new Uint8Array(header.byteLength + body.byteLength);
    frame.set(header);
    frame.set(new Uint8Array(body), header.byteLength);
    return new Promise(resolve => {
      const finish = value => {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve(value);
      };
      const timer = setTimeout(() => finish(response('timeout', 504)), 95000);
      this.pending.set(id, { socket, finish });
      try { socket.send(frame); } catch { finish(response('origin_offline', 503)); }
    });
  }

  webSocketMessage(socket, message) {
    const bytes = new Uint8Array(message);
    const newline = bytes.indexOf(10);
    if (newline < 1 || newline > 4096) return;
    const { id, status, type, cookie } = JSON.parse(decoder.decode(bytes.subarray(0, newline)));
    const job = this.pending.get(id);
    if (!job || job.socket !== socket) return;
    const headers = new Headers({ 'Content-Type': type, 'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff' });
    if (cookie?.startsWith('sathi_session=')) headers.set('Set-Cookie', cookie);
    job.finish(new Response(bytes.subarray(newline + 1), { status, headers }));
  }
  webSocketClose(socket) {
    for (const job of this.pending.values()) {
      if (job.socket === socket) job.finish(response('origin_offline', 503));
    }
  }
  webSocketError(socket) { this.webSocketClose(socket); }
}
