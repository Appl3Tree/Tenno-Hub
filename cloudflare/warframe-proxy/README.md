# Tenno Hub Warframe API Proxy (Cloudflare Worker)

Minimal, allowlisted CORS proxy on **Cloudflare Workers Free** ($0, hard-capped — no overage charges) so the static GitHub Pages build (`https://appl3tree.github.io/Tenno-Hub/`) can fetch live World State and Profile data without browser CORS errors.

## Routes

| Route | Upstream / Source | Cache |
| :--- | :--- | :--- |
| `GET /health` | Health check + KV status | `no-store` |
| `GET /worldstate?platform=pc&language=en` | `https://api.warframestat.us/<platform>?language=<lang>` | 60s edge |
| `GET /worldstate/official?platform=pc` | `https://mobile*.warframe.com/cdn/worldState.php` → `https://oracle.browse.wf/worldState.min.json` fallback | 60s edge |
| `GET /profile?platform=pc&playerId=<id>` | **1.** Workers KV snapshot (official DE JSON, incl. `Mods`) → **2.** live `mobile*.warframe.com` → **3.** `api.warframestat.us/profile/<id>` fallback | `private, no-store` |
| `PUT /profile?platform=pc&playerId=<id>` | Authenticated (`Authorization: Bearer <PROFILE_INGEST_TOKEN>`) upload of official DE JSON to Workers KV (30-day TTL) | `no-store` |
| `DELETE /profile?platform=pc&playerId=<id>` | Authenticated deletion of a stored KV snapshot | `no-store` |

Only allowlisted browser origins receive CORS headers (`ALLOWED_ORIGINS` in `wrangler.toml`), and no arbitrary URLs can be proxied.

## Why Workers KV for `/profile`?

Digital Extremes' Akamai WAF returns `403 Forbidden` for Cloudflare Worker egress IPs on `*.warframe.com`, while residential PC IPs pass cleanly on `mobile*.warframe.com`.

- **When your PC is on:** `scripts/sync-profile.ps1` fetches your official `getProfileViewingData.php` JSON (including `Mods`) and uploads it to your Worker's free **Workers KV** namespace (`PROFILE_SNAPSHOTS`: 1,000 writes/day, 100,000 reads/day, 1 GB — $0 on Workers Free).
- **When your PC is off or you're on mobile:** `GET /profile` serves your latest official KV snapshot 24/7 from Cloudflare's edge — and if no snapshot exists yet, automatically falls back to `api.warframestat.us/profile/<id>`.

## Setup PC Official Profile Sync (Windows)

Config lives outside the repo at `%APPDATA%\TennoHub\proxy-sync.json` (never committed to git).

```powershell
# 1. One-time sync (saves your Warframe Account ID into %APPDATA%\TennoHub\proxy-sync.json)
.\cloudflare\warframe-proxy\scripts\sync-profile.ps1 -PlayerId "<your-account-id>" -Platform pc

# 2. Optional: install silent background Scheduled Task (every 30 min while PC is online)
.\cloudflare\warframe-proxy\scripts\sync-profile.ps1 -InstallTask -IntervalMinutes 30
```

## Deploy Worker

```powershell
cd cloudflare/warframe-proxy
npx wrangler login
npx wrangler deploy
```
