# Server & Repo Checklist (outside git)

`roalt.dev` is served by Caddy on the VPS, which ignores `.htaccess`. Because `git archive HEAD` excludes internal tooling via `.gitattributes`, server-side settings live outside git.

## Completed on 2026-12-20

- **www redirects to the apex** (`/etc/caddy/Caddyfile`, backup `/etc/caddy/Caddyfile.bak-20261220-www`): `www.roalt.dev` is its own block with `redir https://roalt.dev{uri} 301`; the site block is `roalt.dev` only.
- **DNS (Cloudflare)**: DMARC `p=quarantine` with `rua=mailto:business@roalt.dev`; CAA `issue` for letsencrypt.org, sectigo.com, pki.goog and ssl.com plus `iodef` to the business inbox.
- **Discord CDN allowed for images** (`/etc/caddy/Caddyfile` `@site` CSP, backup `/etc/caddy/Caddyfile.bak-20261220`): `img-src` now includes `https://cdn.discordapp.com` for the hero Discord pill's server icon and banner.

## Completed on 2026-12-17

- **Caddy CSP tightened** (`/etc/caddy/Caddyfile`, backup `/etc/caddy/Caddyfile.bak-20261217`): removed dead `roalt-visitors.iusethisemailforkrunker.workers.dev` from `connect-src`; kept `style-src 'self' 'unsafe-inline'` scoped to `/try` and `/try/*` only (`motion` runtime), with strict `style-src 'self'` everywhere else; `/.well-known/*` remains allowed via `(static)`.
- **Same-origin releases cache live at `/api/releases.json`**: `/usr/local/bin/roalt-releases-sync.py` runs every 10 minutes via `/etc/cron.d/roalt-releases`, validates HTTP 200 + JSON structure, strips to the fields `main.js` uses, and atomically writes `/var/cache/roalt/releases.json` (served with `Cache-Control: public, max-age=300`, excluded from `@revalidate`).
- **`VPS_HOST` GitHub Actions secret configured**: `.github/workflows/deploy.yml` now uses `${{ secrets.VPS_HOST }}` instead of a hardcoded IP.

## Optional future item: Dynamic per-game Discord embeds on `/play`

`play/index.html` ships static Open Graph tags so Discord displays a clean RoALT preview. If you later want shared `/play?place=<id>` links to show the specific Roblox game's name and thumbnail in Discord, place a Cloudflare Worker route on `roalt.dev/play*` that intercepts `User-Agent` matching `Discordbot|Twitterbot|Slackbot`, queries `https://apis.roblox.com/universes/v1/places/<place>/universe` + `https://games.roblox.com/v1/games` + `https://thumbnails.roblox.com/v1/games/icons`, and rewrites the `<meta property="og:*">` tags in the response via `HTMLRewriter`.
