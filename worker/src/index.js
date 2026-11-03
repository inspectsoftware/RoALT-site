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

// Roblox's Top Trending games for the site's background: name, players and a 16:9 thumbnail.
// Roblox's APIs send no CORS headers, so the browser can't ask them directly.
// ponytail: memo per isolate (the Cache API is a no-op on workers.dev); a few upstream calls
// per 15 min across isolates. Move it into the Durable Object if Roblox starts rate-limiting.
const TRENDING_TTL = 900_000;
const RETRY_AFTER = 60_000; // after a failed refresh, wait this long before asking Roblox again
const upstream = (url) => fetch(url, { signal: AbortSignal.timeout(5000) }).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));
let trendingMemo = { at: 0, games: [] };
let trendingLoad = null;

// "[🎃] Throw Food For Animals" -> "Throw Food For Animals"
const cleanName = (s) => {
  const out = String(s).replace(/\[[^\]]*\]|\([^)]*\)/g, '').replace(/[^\p{L}\p{N}\s!?'&+:.,-]/gu, '').replace(/\s+/g, ' ').trim();
  return out || String(s).trim();
};

async function fetchTrending() {
  const sid = crypto.randomUUID();
  const sorts = await upstream(`https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=${sid}&device=computer&country=all`);
  const games = (sorts.sorts || []).find((s) => s.sortId === 'top-trending')?.games?.slice(0, 20) || [];
  if (!games.length) return [];
  const ids = games.map((g) => g.universeId).join(',');
  const thumbs = await upstream(`https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${ids}&size=768x432&format=Webp&countPerUniverse=1`);
  const img = new Map((thumbs.data || []).map((d) => [d.universeId, d.thumbnails?.[0]]));
  return games.flatMap((g) => {
    const t = img.get(g.universeId);
    if (!t || t.state !== 'Completed' || !String(t.imageUrl).startsWith('https://tr.rbxcdn.com/')) return [];
    return [{ name: cleanName(g.name), playing: Number(g.playerCount) || 0, img: t.imageUrl }];
  });
}

// Serves the last good list straight away and refreshes behind it; waits only when there is none yet.
async function trending(ctx) {
  if (Date.now() - trendingMemo.at < TRENDING_TTL) return trendingMemo.games;
  trendingLoad ??= fetchTrending()
    .then((games) => { if (!games.length) throw new Error('empty'); trendingMemo = { at: Date.now(), games }; })
    .catch(() => { trendingMemo.at = Date.now() - TRENDING_TTL + RETRY_AFTER; }) // fail soft, back off
    .finally(() => { trendingLoad = null; });
  if (trendingMemo.games.length) { ctx.waitUntil(trendingLoad); return trendingMemo.games; }
  await trendingLoad;
  return trendingMemo.games;
}

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get('Origin');
    const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json', Vary: 'Origin' };
    if (ORIGINS.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
    if (req.method !== 'GET') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } });
    if (new URL(req.url).pathname === '/trending') {
      const games = await trending(ctx);
      // An empty list is a failure: don't let the browser keep it.
      return new Response(JSON.stringify({ games }), { headers: { ...headers, 'Cache-Control': games.length ? 'public, max-age=900' : 'no-store' } });
    }
    const id = new URL(req.url).searchParams.get('id');
    const valid = id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
    const ip = req.headers.get('CF-Connecting-IP') || '';
    const online = await env.ROOM.get(env.ROOM.idFromName('site')).ping(valid, ip);
    return new Response(JSON.stringify({ online }), { headers });
  },
};
