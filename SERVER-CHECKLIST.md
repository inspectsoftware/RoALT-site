# Server & Repo Checklist (outside git)

`roalt.dev` is served by Caddy on VPS `141.136.44.100`, which ignores `.htaccess`. Because `git archive HEAD` now excludes internal tooling via `.gitattributes`, apply these items on the VPS / GitHub whenever convenient.

## 1. Tighten Caddy CSP for `roalt.dev`

Remove the dead `roalt-visitors.iusethisemailforkrunker.workers.dev` host from `connect-src`. Keep `style-src 'self' 'unsafe-inline'` scoped to `/try/*` only (its bundled `motion` runtime sets inline styles), while keeping strict `style-src 'self'` on every other route:

```caddyfile
header {
    Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self' https://api.github.com https://discord.com; frame-src 'self' https://www.youtube-nocookie.com; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; object-src 'none'; upgrade-insecure-requests"
    X-Content-Type-Options "nosniff"
    X-Frame-Options "SAMEORIGIN"
    Referrer-Policy "strict-origin-when-cross-origin"
    Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
    Strict-Transport-Security "max-age=31536000"
    Cross-Origin-Opener-Policy "same-origin"
}

@try path /try /try/*
header @try Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self' https://api.github.com https://discord.com; frame-src 'self' https://www.youtube-nocookie.com; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; object-src 'none'; upgrade-insecure-requests"
```

Ensure `/.well-known/security.txt` stays reachable (allowed alongside dotfiles blocking) and serve `site.webmanifest` with `application/manifest+json`.

## 2. Cache GitHub releases at `/api/releases.json` (eliminates 60 req/hr per-IP rate limits)

`main.js` already tries `/api/releases.json` first and falls back to `api.github.com` + stale `localStorage`. On the VPS, run a cron job every 10 minutes writing a stripped JSON snapshot to a shared path outside the release directory (e.g. `/var/cache/roalt/releases.json`), and expose it in Caddy:

```bash
# /etc/cron.d/roalt-releases
*/10 * * * * root curl -fsSL -H "Accept: application/vnd.github+json" \
  "https://api.github.com/repos/inspectsoftware/RoALT/releases?per_page=100" \
  -o /var/cache/roalt/releases.json.tmp && mv /var/cache/roalt/releases.json.tmp /var/cache/roalt/releases.json
```

```caddyfile
handle /api/releases.json {
    root * /var/cache/roalt
    rewrite * /releases.json
    header Cache-Control "public, max-age=300"
    file_server
}
```

(Optional: add `-H "Authorization: Bearer $GITHUB_TOKEN"` with a read-only public-repo PAT if you ever exceed 60 fetches/hr from the VPS itself.)

## 3. Move hardcoded VPS IP out of `.github/workflows/deploy.yml`

`inspectsoftware/RoALT-site` is a public repo. Once you set the secret, swap `141.136.44.100` in `.github/workflows/deploy.yml` to `${{ secrets.VPS_HOST }}`:

```powershell
gh secret set VPS_HOST -R inspectsoftware/RoALT-site --body "141.136.44.100"
```

Then in `.github/workflows/deploy.yml`, pass `VPS_HOST: ${{ secrets.VPS_HOST }}` into the `env:` block and replace `app@141.136.44.100` with `app@"$VPS_HOST"`.

## 4. Optional: Dynamic per-game Discord embeds on `/play`

`play/index.html` now ships static Open Graph tags so Discord displays a clean RoALT preview. If you later want shared `/play?place=<id>` links to show the specific Roblox game's name and thumbnail in Discord, place a Cloudflare Worker route on `roalt.dev/play*` that intercepts `User-Agent` matching `Discordbot|Twitterbot|Slackbot`, queries `https://apis.roblox.com/universes/v1/places/<place>/universe` + `https://games.roblox.com/v1/games` + `https://thumbnails.roblox.com/v1/games/icons`, and rewrites the `<meta property="og:*">` tags in the response via `HTMLRewriter`.
