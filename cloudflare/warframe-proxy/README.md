# Tenno Hub Warframe API Proxy (Cloudflare Worker)

Minimal, allowlisted CORS proxy so the static GitHub Pages build (`https://appl3tree.github.io/Tenno-Hub/`) can fetch official Digital Extremes endpoints directly without browser CORS errors.

## Routes

| Route | Upstream | Edge Cache |
| :--- | :--- | :--- |
| `GET /health` | Health check JSON | `no-store` |
| `GET /worldstate?platform=pc&language=en` | `https://api.warframestat.us/<platform>?language=<lang>` | 60s |
| `GET /worldstate/official?platform=pc` | `https://mobile*.warframe.com/cdn/worldState.php` | 60s |
| `GET /profile?platform=pc&playerId=<id>` | `https://mobile*.warframe.com/cdn/getProfileViewingData.php?playerId=<id>` | `private, no-store` |

Only `GET` and `OPTIONS` are accepted, only exact allowlisted browser origins receive CORS headers (`ALLOWED_ORIGINS` in `wrangler.toml`), and no arbitrary URLs can be proxied.

## Deploy (Cloudflare Free Tier)

1. Authenticate Wrangler once:
   ```bash
   cd cloudflare/warframe-proxy
   npx wrangler login
   ```
2. Deploy the Worker:
   ```bash
   npx wrangler deploy
   ```
   Wrangler prints the deployed URL, e.g. `https://tenno-hub-warframe-proxy.<your-subdomain>.workers.dev`.
3. Verify:
   ```bash
   curl https://tenno-hub-warframe-proxy.<your-subdomain>.workers.dev/health
   ```

## Connect Tenno Hub

You can configure the Worker URL in either (or both) places:

1. **For everyone on GitHub Pages (build-time):**
   In GitHub repo **Settings → Secrets and variables → Actions → Variables**, add:
   - Name: `VITE_WARFRAME_PROXY_URL`
   - Value: `https://tenno-hub-warframe-proxy.<your-subdomain>.workers.dev`
   Then re-run or push to trigger **Deploy to GitHub Pages**.
2. **In your browser immediately (no rebuild needed):**
   Open Tenno Hub → **Settings → Warframe API Proxy**, paste your Worker URL, click **Save**, and click **Test connection**.
