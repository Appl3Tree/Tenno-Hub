# Tenno Hub Profile Sync (Optional Browser Extension)

Version 1.2.0 is the optional companion extension for Tenno Hub that imports your official Warframe gameplay profile directly from your browser. Installing or upgrading the extension does not turn sync on.

## Package for store upload or unpacked install

Run `npm run package:extension` from the repository root to stage a verified production bundle without `manifest.dev.json` or loopback permissions:

- Unpacked directory: `dist-extension/tenno-hub-profile-sync-v1.2.0/`
- Store upload archive (POSIX paths, ready for Chrome Web Store and Firefox AMO): `dist-extension/tenno-hub-profile-sync-v1.2.0.zip`

## Install the production extension

Download `tenno-hub-profile-sync-v1.2.0.zip` directly from Tenno Hub (Profile menu or **Imports → Profile JSON**) and extract it to a folder, or build locally with `npm run package:extension`:

- **Chrome / Edge / Brave:** Open your browser’s Extensions page, enable **Developer mode**, select **Load unpacked**, and select the extracted `tenno-hub-profile-sync-v1.2.0` folder.
- **Firefox (121+):** Open `about:debugging#/runtime/this-firefox`, select **Load Temporary Add-on…**, and select `manifest.json` inside the extracted folder.

Reload [Tenno Hub](https://appl3tree.github.io/Tenno-Hub/), then open the extension’s toolbar popup and select **Allow profile sync**. Use **Sync Official Profile (Extension)** in Tenno Hub, or separately opt in to automatic sync for your active profile. Across all tabs, the extension limits automatic Account ID discovery to one attempt every 15 minutes. Automatic profile fetches have a separate 15-minute cooldown per Warframe platform and Account ID. Manual discovery and sync can retry without waiting. Fetching a profile does not count as importing it.

## What you allow

- Account ID detection first uses `https://www.warframe.com/api/user-data` with your browser’s Warframe sign-in. Only the Account ID is returned to Tenno Hub. If detection fails, you can enter the ID yourself or explicitly select **Enable cookie fallback** in the extension popup. The optional cookie permission is used to read only `gid` (the Account ID) on Warframe’s website when the lookup fails.
- Profile requests use Digital Extremes’ `getProfileViewingData.php` API without cookies. The extension passes only fields recognized by Tenno Hub’s profile importer, such as the player name, mastery, inventory progress, standings, and gameplay statistics. It does not pass cookie objects, sign-in details, or the raw signed-in website response to Tenno Hub.
- Browser host permissions cover the listed Warframe hosts, not individual API paths. The worker limits requests to the endpoints above and accepts page requests only from the matching Tenno Hub origin and `/Tenno-Hub` path in a top-level tab. Scripts running on that Tenno Hub page can see its profile-sync responses.
- In the popup, select **Disable sync and clear binding** to turn off discovery and fetching and forget the bound Account ID. Account ID changes require a new grant. The extension stores consent, the current binding, and recent automatic request times locally; it does not store the fetched profile. Disabling sync does not delete data already imported into Tenno Hub.

## Development only

`manifest.json` is the production manifest: it does not allow loopback pages. Do not publish `manifest.dev.json`. For local development, copy `background.js`, `content.js`, `popup.html`, `popup.js`, `icons/`, and `manifest.dev.json` into a separate directory. Rename the copied `manifest.dev.json` to `manifest.json` and load that directory instead. It accepts only `http://localhost:5173/Tenno-Hub/` or `http://127.0.0.1:5173/Tenno-Hub/` and their subpaths; separate URL globs restrict the port because Firefox does not support ports in content-script match patterns. Run Vite on port 5173 (e.g. `npx vite --port 5173 --strictPort`), and grant consent separately in the development extension.

## Rollback and manual import

Release the compatible Tenno Hub web client before distributing the 1.2.0 extension. If the helper is unavailable, disabled, or consent is declined, no extension is required: on **Imports → Profile JSON**, use your Warframe Account ID to open the official profile link, then paste or upload the JSON and review it before applying. To stop using the extension, revoke consent or remove it in the browser’s Extensions page; previously imported data remains available.
