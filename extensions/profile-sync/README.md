# Tenno Hub Official Profile Sync (Optional Browser Extension)

Tiny, optional Manifest V3 helper extension that lets Tenno Hub fetch your official Digital Extremes `getProfileViewingData.php` JSON (including owned Mods) directly from your own browser with one click — no CORS proxy, no shared server IP, and zero background activity.

## What this extension does (and does not do)

- **Only runs when you click Sync in Tenno Hub** on `https://appl3tree.github.io/Tenno-Hub/` (or local `localhost` / `127.0.0.1` dev).
- **Only requests** `https://api*.warframe.com/cdn/getProfileViewingData.php?playerId=<your-id>` with `credentials: "omit"` (never sends cookies).
- **Permissions (`manifest.json`):**
  - `permissions`: **none (`[]`)** — no `tabs`, `cookies`, `storage`, `history`, `scripting`, or `webRequest`.
  - `host_permissions`: strictly the 6 official `api*.warframe.com/cdn/getProfileViewingData.php*` URLs.
  - `content_scripts`: injected only on Tenno Hub (`https://appl3tree.github.io/Tenno-Hub/*` and local dev).
- **Zero** analytics, background timers, storage writes, or third-party network calls.

## Install (Load Unpacked)

### Chrome / Edge / Brave
1. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
2. Enable **Developer mode** (top-right).
3. Click **Load unpacked** and select this `extensions/profile-sync` folder.
4. Reload Tenno Hub — a **Sync Official Profile (Extension)** button will appear automatically in the top-right Profile menu and under **Imports → Profile JSON**.

### Firefox (121+)
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `extensions/profile-sync/manifest.json`.
3. Reload Tenno Hub.
