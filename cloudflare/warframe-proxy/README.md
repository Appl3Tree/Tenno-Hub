# Tenno Hub Warframe API Proxy (Cloudflare Worker)

Minimal, allowlisted CORS proxy on **Cloudflare Workers Free** ($0, hard-capped — no overage charges) so the static GitHub Pages build (`https://appl3tree.github.io/Tenno-Hub/`) can fetch live World State data with edge caching and zero CORS issues.

## Routes

| Route | Upstream | Cache |
| :--- | :--- | :--- |
| `GET /health` | Health check JSON | `no-store` |
| `GET /worldstate?platform=pc&language=en` | `https://api.warframestat.us/<platform>?language=<lang>` | 60s edge |
| `GET /worldstate/official?platform=pc` | `https://mobile*.warframe.com/cdn/worldState.php` → `https://oracle.browse.wf/worldState.min.json` fallback | 60s edge |

Only `GET` and `OPTIONS` are accepted, only allowlisted browser origins receive CORS headers (`ALLOWED_ORIGINS` in `wrangler.toml`), and no arbitrary URLs can be proxied.

## Deploy (Cloudflare Free Tier)

```bash
cd cloudflare/warframe-proxy
npx wrangler login
npx wrangler deploy
```

## Connect Tenno Hub

- Set repository Actions variable `VITE_WARFRAME_PROXY_URL` to your `*.workers.dev` URL so GitHub Pages builds route World State requests through the Worker automatically.
