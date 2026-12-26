# Tenno Hub Warframe API Proxy (Cloudflare Worker)

Tenno Hub now fetches World State directly from the public Warframe Status feed and the official Warframe fallback, without player credentials. The old proxy URL preference is no longer read and is cleared without touching other preferences. New Pages builds ignore the `VITE_WARFRAME_PROXY_URL` repository variable.

## Staged retirement and rollback

1. Deploy the direct-only Pages build and verify both feeds from the production site. Leave the existing Worker and its configuration unchanged for **one full production release cycle**.
2. If direct access fails, redeploy the last known-good Pages release that used the Worker. If rebuilding that release, use the previous workflow and `VITE_WARFRAME_PROXY_URL` setting. Do not restore the browser override or clear other user data.
3. After the release window, confirm zero requests in Cloudflare Worker analytics. Only then remove the deployed Worker, the retired repository variable, and this directory. If any traffic remains, leave the Worker in place and investigate before decommissioning.

## Legacy Routes (Rollback Reference Only)

| Route | Upstream | Cache |
| :--- | :--- | :--- |
| `GET /health` | Health check JSON | `no-store` |
| `GET /worldstate?platform=pc&language=en` | `https://api.warframestat.us/<platform>?language=<lang>` | 60s edge |
| `GET /worldstate/official?platform=pc` | `https://mobile*.warframe.com/cdn/worldState.php` → `https://oracle.browse.wf/worldState.min.json` fallback | 60s edge |

Only `GET` and `OPTIONS` are accepted, only allowlisted browser origins receive CORS headers (`ALLOWED_ORIGINS` in `wrangler.toml`), and no arbitrary URLs can be proxied.

## Rollback Deploy Reference

```bash
cd cloudflare/warframe-proxy
npx wrangler login
npx wrangler deploy
```
