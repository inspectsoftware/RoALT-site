// Live visitor count for the RoALT site.
// Each open tab pings with a random per-tab id every 30 s; a tab counts as online
// for 60 s after its last ping. Only the ids and times are kept, in memory:
// no IPs, no cookies, nothing written to storage.
import { DurableObject } from 'cloudflare:workers';

const TTL = 60_000;
const MAX = 10_000; // ponytail: caps memory against fake ids, not a real rate limit; add per-IP limits if someone inflates it.

export class Room extends DurableObject {
  seen = new Map();

  ping(id) {
    const now = Date.now();
    if (id && (this.seen.has(id) || this.seen.size < MAX)) this.seen.set(id, now);
    for (const [k, t] of this.seen) if (now - t > TTL) this.seen.delete(k);
    return this.seen.size;
  }
}

export default {
  async fetch(req, env) {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', 'Content-Type': 'application/json' };
    const id = new URL(req.url).searchParams.get('id');
    const valid = id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
    const online = await env.ROOM.get(env.ROOM.idFromName('site')).ping(valid);
    return new Response(JSON.stringify({ online }), { headers });
  },
};
