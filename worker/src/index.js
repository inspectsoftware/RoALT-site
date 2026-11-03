// Live visitor count for the RoALT site.
// Each open tab pings with a random per-tab id once a minute; a tab counts as online
// for 150 s after its last ping. Ids, times and the caller's IP are kept in memory only,
// for at most those 150 s: no cookies, nothing written to storage.
import { DurableObject } from 'cloudflare:workers';

const TTL = 150_000;
const PER_IP = 3; // tabs one IP can add to the count; stops a single script inflating it
const MAX = 10_000; // memory ceiling
const ORIGINS = ['https://roalt.dev', 'https://www.roalt.dev', 'http://localhost:5173'];

export class Room extends DurableObject {
  seen = new Map(); // id -> { t, ip }

  ping(id, ip) {
    const now = Date.now();
    for (const [k, v] of this.seen) if (now - v.t > TTL) this.seen.delete(k);
    if (id) {
      const cur = this.seen.get(id);
      if (cur) cur.t = now;
      else if (this.seen.size < MAX) {
        let n = 0;
        for (const v of this.seen.values()) if (v.ip === ip) n++;
        if (n < PER_IP) this.seen.set(id, { t: now, ip });
      }
    }
    return this.seen.size;
  }
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin');
    const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json', Vary: 'Origin' };
    if (ORIGINS.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
    if (req.method !== 'GET') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } });
    const id = new URL(req.url).searchParams.get('id');
    const valid = id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
    const ip = req.headers.get('CF-Connecting-IP') || '';
    const online = await env.ROOM.get(env.ROOM.idFromName('site')).ping(valid, ip);
    return new Response(JSON.stringify({ online }), { headers });
  },
};
