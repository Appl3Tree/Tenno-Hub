# Tenno Hub Official Profile Sync (Optional Browser Extension)

Tiny, optional Manifest V3 helper extension that lets Tenno Hub automatically read your Warframe Account ID (`gid` from `warframe.com`) and sync your official Digital Extremes `getProfileViewingData.php` JSON (including owned Mods) directly from your own browser — zero copy/paste, zero CORS proxy, and zero shared server IP.

## Permissions audit (`manifest.json`)

- `permissions`: `["cookies"]` — used **strictly** to read the single `gid` cookie on `https://www.warframe.com/` (never reads or transmits `warframe_session` or any other cookie). No `tabs`, `storage`, `history`, `scripting`, or `webRequest`.
- `host_permissions`: strictly the 6 official `https://api*.warframe.com/cdn/getProfileViewingData.php*` endpoints plus `https://www.warframe.com/*`.
- `content_scripts`: injected only on Tenno Hub (`https://appl3tree.github.io/Tenno-Hub/*` and local dev).
- **Zero** analytics, background timers, storage writes, or third-party network calls.

## Zero-click automatic sync

When installed, Tenno Hub automatically:
1. Detects your Warframe Account ID from `warframe.com` if you haven't entered one yet (just be signed in to `https://www.warframe.com` in the same browser).
2. Refreshes your official profile in the background at most once every **15 minutes** (rate-limited to protect your IP from DE throttling). You can toggle auto-sync off/on anytime in the Profile menu.

## Install (Load Unpacked)

### Chrome / Edge / Brave
1. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
2. Enable **Developer mode** (top-right).
3. Click **Load unpacked** and select this `extensions/profile-sync` folder.
4. Reload Tenno Hub — your Account ID and official profile sync automatically.

### Firefox (121+)
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `extensions/profile-sync/manifest.json`.
3. Reload Tenno Hub.
