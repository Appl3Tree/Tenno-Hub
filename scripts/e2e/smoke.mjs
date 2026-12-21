import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { chromium } from "playwright";

const ROOT_DIR = process.cwd();
const DIST_INDEX = path.join(ROOT_DIR, "dist", "index.html");
const DEFAULT_TIMEOUT_MS = 20_000;

function nowMs() {
  return performance.now();
}

function roundMs(ms) {
  return Math.round(ms);
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("Failed to allocate a free TCP port")));
        return;
      }
      const { port } = addr;
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

async function waitForHttp200(url, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { redirect: "follow" });
      if (res.status === 200) return;
      lastError = new Error(`HTTP ${res.status} from ${url}`);
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

function startPreviewServer(port) {
  const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
  const child = spawn(
    npxCmd,
    ["vite", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
    {
      cwd: ROOT_DIR,
      stdio: ["ignore", "pipe", "pipe"],
      detached: process.platform !== "win32",
    },
  );

  let logs = "";
  const appendLog = (chunk) => {
    logs = (logs + chunk.toString()).slice(-8000);
  };
  child.stdout?.on("data", appendLog);
  child.stderr?.on("data", appendLog);

  return {
    child,
    getLogs: () => logs,
  };
}

async function stopPreviewServer(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const pid = child.pid;
  if (!pid) return;

  const sendSignal = (sig) => {
    try {
      if (process.platform !== "win32") {
        process.kill(-pid, sig);
      } else {
        child.kill(sig);
      }
    } catch {
      try {
        child.kill(sig);
      } catch {
        // Process already exited
      }
    }
  };

  sendSignal("SIGTERM");
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      sendSignal("SIGKILL");
      resolve();
    }, 2000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function findCachedChromiumExecutables() {
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), ".cache", "ms-playwright"),
  ].filter(Boolean);

  const candidates = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    let entries = [];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }

    const browserDirs = entries
      .filter((e) => e.isDirectory() && (e.name.startsWith("chromium-") || e.name.startsWith("chromium_headless_shell-")))
      .map((e) => {
        const match = e.name.match(/-(\d+)$/);
        return {
          name: e.name,
          version: match ? Number(match[1]) : 0,
          isFull: e.name.startsWith("chromium-"),
          dir: path.join(root, e.name),
        };
      })
      .sort((a, b) => {
        if (b.version !== a.version) return b.version - a.version;
        return Number(b.isFull) - Number(a.isFull);
      });

    for (const entry of browserDirs) {
      const subpaths = [
        path.join(entry.dir, "chrome-linux64", "chrome"),
        path.join(entry.dir, "chrome-linux", "chrome"),
        path.join(entry.dir, "chrome-linux64", "chrome-headless-shell"),
        path.join(entry.dir, "chrome-linux", "chrome-headless-shell"),
      ];
      for (const candidate of subpaths) {
        if (fs.existsSync(candidate)) {
          candidates.push(candidate);
        }
      }
    }
  }
  return candidates;
}

async function launchChromium() {
  const explicitPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (explicitPath) {
    return chromium.launch({ headless: true, executablePath: explicitPath });
  }

  try {
    return await chromium.launch({ headless: true });
  } catch (primaryErr) {
    const fallbacks = findCachedChromiumExecutables();
    for (const executablePath of fallbacks) {
      try {
        return await chromium.launch({ headless: true, executablePath });
      } catch {
        // Try next cached executable
      }
    }
    throw primaryErr;
  }
}

function isLocalUrl(urlString, localOrigin) {
  try {
    const parsed = new URL(urlString);
    if (parsed.origin === localOrigin) return true;
    return parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  } catch {
    return false;
  }
}

async function dismissOnboardingModalIfPresent(page) {
  const modal = page.locator('[role="dialog"][aria-labelledby="new-player-title"]');
  const visible = await modal.isVisible().catch(() => false);
  if (!visible) return false;
  const dontShow = modal.getByRole("button", { name: "Don't show again" });
  if (await dontShow.isVisible().catch(() => false)) {
    await dontShow.click();
  } else {
    await modal.getByRole("button", { name: "Not now" }).click();
  }
  await modal.waitFor({ state: "detached", timeout: 5_000 });
  return true;
}

async function assertPageHealthy(page, expectedHeadingRegex) {
  await page.waitForFunction(
    (pattern) => {
      const main = document.querySelector("main");
      if (!main) return false;
      const headings = Array.from(main.querySelectorAll("h1, h2"))
        .map((el) => el.textContent?.trim() ?? "")
        .filter(Boolean);
      if (headings.length === 0) return false;
      if (pattern) {
        const re = new RegExp(pattern.source, pattern.flags);
        if (!headings.some((h) => re.test(h))) return false;
      }
      const textLen = main.innerText ? main.innerText.trim().length : 0;
      return textLen > 40;
    },
    expectedHeadingRegex ? { source: expectedHeadingRegex.source, flags: expectedHeadingRegex.flags } : null,
    { timeout: DEFAULT_TIMEOUT_MS },
  );

  const metrics = await page.evaluate(() => {
    const main = document.querySelector("main");
    const headings = Array.from(main ? main.querySelectorAll("h1, h2") : [])
      .map((el) => el.textContent?.trim() ?? "")
      .filter(Boolean);
    const bodyTextLen = main?.innerText?.trim().length ?? 0;
    const overflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
    return { headings, bodyTextLen, overflowX };
  });

  if (metrics.headings.length === 0) {
    throw new Error("Expected at least one non-empty heading in <main>");
  }
  if (expectedHeadingRegex && !metrics.headings.some((h) => expectedHeadingRegex.test(h))) {
    throw new Error(`Expected heading matching ${expectedHeadingRegex}, got [${metrics.headings.join(", ")}]`);
  }
  if (metrics.bodyTextLen <= 40) {
    throw new Error(`Expected non-trivial body text (>40 chars), got ${metrics.bodyTextLen}`);
  }
  if (metrics.overflowX > 1) {
    throw new Error(`Horizontal overflow detected: overflowX=${metrics.overflowX}px`);
  }
  return metrics;
}

async function navigateDesktop(page, groupLabel, routeLabel) {
  const topbar = page.locator(".wf-topbar");
  const groupButton = topbar.getByRole("button", { name: new RegExp(`^${escapeRegExp(groupLabel)}(?: menu)?$`, "i") }).first();
  await groupButton.waitFor({ state: "visible", timeout: 5_000 });
  await groupButton.click();
  const menu = page.locator('[role="menu"]:visible');
  await menu.waitFor({ state: "visible", timeout: 5_000 });
  const routeButton = menu.getByRole("menuitem", { name: new RegExp(`^${escapeRegExp(routeLabel)}(?:\\s|$)`, "i") }).first();
  await routeButton.waitFor({ state: "visible", timeout: 5_000 });
  await routeButton.click();
  await menu.waitFor({ state: "detached", timeout: 5_000 });
}

async function navigateMobile(page, _groupLabel, routeLabel) {
  const moreBtn = page.locator('nav[aria-label="Mobile navigation"]').getByRole("button", { name: /^More$/i });
  await moreBtn.waitFor({ state: "visible", timeout: 5_000 });
  await moreBtn.click();
  const sheet = page.locator('[role="dialog"][aria-label="All pages and quick actions"]');
  await sheet.waitFor({ state: "visible", timeout: 5_000 });
  const routeButton = sheet.getByRole("button", { name: new RegExp(`^${escapeRegExp(routeLabel)}(?:\\s|$)`, "i") }).first();
  await routeButton.waitFor({ state: "visible", timeout: 5_000 });
  await routeButton.click();
  await sheet.waitFor({ state: "detached", timeout: 5_000 });
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function run() {
  const suiteStart = nowMs();
  const checks = [];
  const consoleErrors = [];
  const pageErrors = [];
  const localHttpErrors = [];
  const forbiddenLeanRequests = [];

  const envBaseUrl = process.env.SMOKE_BASE_URL?.trim();
  let previewHandle = null;
  let browser = null;
  let baseUrl = envBaseUrl || "";

  const recordCheck = async (name, fn) => {
    const t0 = nowMs();
    try {
      const detail = await fn();
      checks.push({ name, status: "pass", ms: roundMs(nowMs() - t0), detail: detail ?? undefined });
    } catch (err) {
      checks.push({
        name,
        status: "fail",
        ms: roundMs(nowMs() - t0),
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  };

  const attachNetworkAndErrorListeners = (page, localOrigin) => {
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const text = msg.text();
        const locUrl = msg.location()?.url ?? "";
        if (text.startsWith("Failed to load resource:") && locUrl && !isLocalUrl(locUrl, localOrigin)) {
          return;
        }
        consoleErrors.push(locUrl ? `${text} (${locUrl})` : text);
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err instanceof Error ? err.message : String(err));
    });
    page.on("request", (req) => {
      const url = req.url();
      if (url.includes("warframe-items-all-lean") || /inventory-item-meta\.auto.*\.js/.test(url)) {
        forbiddenLeanRequests.push(url);
      }
    });
    page.on("response", (res) => {
      const url = res.url();
      if (url.includes("warframe-items-all-lean") || /inventory-item-meta\.auto.*\.js/.test(url)) {
        forbiddenLeanRequests.push(url);
      }
      if (res.status() >= 400 && isLocalUrl(url, localOrigin)) {
        localHttpErrors.push(`${res.status()} ${url}`);
      }
    });
    page.on("requestfailed", (req) => {
      const url = req.url();
      const reason = req.failure()?.errorText ?? "unknown";
      if (reason === "net::ERR_ABORTED") return;
      if (isLocalUrl(url, localOrigin)) {
        localHttpErrors.push(`FAILED ${url}: ${reason}`);
      }
    });
  };

  const cleanup = async () => {
    if (browser) {
      await browser.close().catch(() => {});
      browser = null;
    }
    if (previewHandle) {
      await stopPreviewServer(previewHandle.child);
      previewHandle = null;
    }
  };

  const onSignal = async (signal) => {
    await cleanup();
    process.stderr.write(`\nAborted by ${signal}\n`);
    process.exit(1);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  try {
    if (!baseUrl) {
      if (!fs.existsSync(DIST_INDEX)) {
        throw new Error(`Missing ${DIST_INDEX}. Run "npm run build" or set SMOKE_BASE_URL.`);
      }
      await recordCheck("server.start", async () => {
        const port = await getFreePort();
        baseUrl = `http://127.0.0.1:${port}/`;
        previewHandle = startPreviewServer(port);
        await waitForHttp200(baseUrl, 20_000);
        return { baseUrl };
      });
    }

    const localOrigin = new URL(baseUrl).origin;

    await recordCheck("browser.launch", async () => {
      browser = await launchChromium();
      return { connected: browser.isConnected() };
    });

    const stubWorldStateEndpoint = async (context) => {
      if (envBaseUrl) return;
      const nowIso = new Date().toISOString();
      const expiryIso = new Date(Date.now() + 4 * 3_600_000).toISOString();
      const mockWorldState = {
        timestamp: nowIso,
        cetusCycle: { state: "day", expiry: expiryIso, timeLeft: "4h", isDay: true },
        vallisCycle: { state: "warm", expiry: expiryIso, timeLeft: "4h", isWarm: true },
        cambionCycle: { state: "fass", expiry: expiryIso, timeLeft: "4h" },
        earthCycle: { state: "day", expiry: expiryIso, timeLeft: "4h", isDay: true },
        sortie: {
          boss: "General Sargas Ruk",
          faction: "Grineer",
          activation: nowIso,
          expiry: expiryIso,
          expired: false,
          variants: [
            { missionType: "Exterminate", modifier: "Augmented Enemy Armor", modifierDescription: "", node: "E Prime (Earth)" },
          ],
        },
        fissures: [
          {
            id: "smoke-fissure-1",
            node: "Lith (Earth)",
            nodeKey: "SolNode16",
            missionType: "Defense",
            enemy: "Grineer",
            tier: "Lith",
            tierNum: 1,
            activation: nowIso,
            expiry: expiryIso,
            isStorm: false,
            isHard: false,
            expired: false,
          },
        ],
        syndicateMissions: [
          {
            id: "smoke-ostron",
            syndicate: "Ostrons",
            activation: nowIso,
            expiry: expiryIso,
            nodes: [],
            jobs: [
              { id: "job-1", type: "Capture the Grineer Commander", enemyLevels: [5, 15], standingStages: [500, 1000], rewardPool: ["Aya", "Gara Chassis Blueprint"] },
            ],
          },
        ],
        alerts: [],
        events: [],
        invasions: [],
        archimedeas: [],
        dailyDeals: [],
        globalUpgrades: [],
        news: [],
        kuva: [],
        persistentEnemies: [],
        flashSales: [],
        conclaveChallenges: [],
      };
      await context.route("https://api.warframestat.us/pc*", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify(mockWorldState),
        });
      });
    };

    // ── Desktop 1440x900 Walk ───────────────────────────────────────────────
    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubWorldStateEndpoint(desktopCtx);
    const page = await desktopCtx.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachNetworkAndErrorListeners(page, localOrigin);

    await recordCheck("desktop.load_and_onboarding", async () => {
      await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("main", { timeout: DEFAULT_TIMEOUT_MS });
      const dismissed = await dismissOnboardingModalIfPresent(page);
      if (dismissed) {
        throw new Error("Expected non-blocking inline onboarding, not legacy blocking Handbook modal");
      }
      const metrics = await assertPageHealthy(page);
      const hash = await page.evaluate(() => window.location.hash);
      return { dismissedModal: dismissed, hash, overflowX: metrics.overflowX };
    });

    const desktopRoutes = [
      { mode: "Live", route: "Dashboard", heading: /Dashboard|Today/i, expectedHash: "#/dashboard" },
      { mode: "Live", route: "World State", heading: /World State/i, expectedHash: "#/world-state" },
      { mode: "Progression", route: "Goals", heading: /Goals/i, expectedHash: "#/goals" },
      { mode: "Progression", route: "Prerequisites", heading: /Prerequisites/i, expectedHash: "#/prereqs" },
      { mode: "Progression", route: "Mastery", heading: /Mastery/i, expectedHash: "#/mastery" },
      { mode: "Progression", route: "Syndicates", heading: /Syndicates/i, expectedHash: "#/syndicates" },
      { mode: "Progression", route: "Challenges", heading: /Challenges/i },
      { mode: "Arsenal", route: "Inventory", heading: /Inventory/i },
      { mode: "Arsenal", route: "Mods", heading: /Mods/i },
      { mode: "Arsenal", route: "Arcanes", heading: /Arcanes/i },
      { mode: "Arsenal", route: "Star Chart", heading: /Star Chart/i },
      { mode: "Farm & Plan", route: "Farming", heading: /Farming/i },
      { mode: "Farm & Plan", route: "Relic Planner", heading: /Relic/i },
      { mode: "Farm & Plan", route: "Build Planner", heading: /Build Planner|Mod Builder/i },
      { mode: "Progression", route: "Account Profile", heading: /Account profile/i },
      { mode: "System", route: "Import / Export", heading: /Imports/i },
      { mode: "System", route: "Settings", heading: /Settings/i },
    ];

    const fullRouteMatrix = [
      { hash: "#/dashboard", routeKey: "dashboard", heading: /Dashboard|Orbiter|Today/i },
      { hash: "#/world-state", routeKey: "world_state", heading: /World State/i },
      { hash: "#/goals", routeKey: "goals", heading: /^Goals$/i },
      { hash: "#/farming", routeKey: "requirements", heading: /Farming Planner/i },
      { hash: "#/star-chart", routeKey: "starchart", heading: /Star Chart/i },
      { hash: "#/syndicates", routeKey: "syndicates", heading: /^Syndicates$/i },
      { hash: "#/prereqs", routeKey: "prereqs", heading: /Prerequisites/i },
      { hash: "#/inventory", routeKey: "inventory", heading: /^Inventory$/i },
      { hash: "#/mods", routeKey: "mods", heading: /^Mods$/i },
      { hash: "#/arcanes", routeKey: "arcanes", heading: /^Arcanes$/i },
      { hash: "#/relic-planner", routeKey: "relic_planner", heading: /Relic Planner/i },
      { hash: "#/mastery", routeKey: "mastery", heading: /Mastery Rank Planner/i },
      { hash: "#/build-planner", routeKey: "build_planner", heading: /Build Planner|Mod Builder/i },
      { hash: "#/challenges", routeKey: "challenges", heading: /^Challenges$/i },
      { hash: "#/account-profile", routeKey: "account_profile", heading: /Account profile/i },
      { hash: "#/imports", routeKey: "imports", heading: /Imports & Backups/i },
      { hash: "#/settings", routeKey: "settings", heading: /^Settings$/i },
      { hash: "#/handbook", routeKey: "handbook", heading: /Quick Start|Tenno's Handbook|Myths/i },
    ];

    for (const item of desktopRoutes) {
      await recordCheck(`desktop.route.${item.route.toLowerCase().replace(/\s+/g, "_")}`, async () => {
        await navigateDesktop(page, item.mode, item.route);
        const metrics = await assertPageHealthy(page, item.heading);
        if (item.route === "World State" && !envBaseUrl) {
          await page.waitForFunction(
            () => /Sargas Ruk|Plains of Eidolon|Cetus/i.test(document.querySelector("main")?.innerText ?? ""),
            undefined,
            { timeout: 5_000 },
          );
        }
        if (item.route === "Settings") {
          const spoilerToggle = page.getByLabel(/Spoiler protection/i);
          await spoilerToggle.waitFor({ state: "visible", timeout: 5_000 });
        }
        if (item.expectedHash) {
          await page.waitForFunction(
            (expected) => window.location.hash.startsWith(expected),
            item.expectedHash,
            { timeout: 5_000 },
          );
        }
        const hash = await page.evaluate(() => window.location.hash);
        return { overflowX: metrics.overflowX, heading: metrics.headings[0], hash };
      });
    }

    // Direct-hash proof: all 18 routes at 1440×900 in both Dark and Light.
    await recordCheck("desktop.full_18_route_dark_and_light_overflow_and_hygiene", async () => {
      const baseline = {
        consoleErrors: consoleErrors.length,
        pageErrors: pageErrors.length,
        localHttpErrors: localHttpErrors.length,
        forbiddenLeanRequests: forbiddenLeanRequests.length,
      };
      const overflows = {};
      for (const theme of ["dark", "light"]) {
        await page.evaluate((t) => document.documentElement.classList.toggle("theme-light", t === "light"), theme);
        for (const entry of fullRouteMatrix) {
          await page.evaluate((targetHash) => { window.location.hash = targetHash; }, entry.hash);
          await page.waitForFunction(
            ({ targetHash, routeKey }) => window.location.hash === targetHash
              && document.querySelector("main")?.getAttribute("data-active-route") === routeKey,
            { targetHash: entry.hash, routeKey: entry.routeKey },
            { timeout: DEFAULT_TIMEOUT_MS },
          );
          const metrics = await assertPageHealthy(page, entry.heading);
          await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const settledOverflowX = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
          const maxEntryOverflow = Math.max(metrics.overflowX, settledOverflowX);
          overflows[`${theme}:${entry.hash}`] = maxEntryOverflow;
          if (maxEntryOverflow > 1) {
            throw new Error(`Desktop ${theme} overflow on ${entry.hash}: ${maxEntryOverflow}px`);
          }
          if (consoleErrors.length !== baseline.consoleErrors
            || pageErrors.length !== baseline.pageErrors
            || localHttpErrors.length !== baseline.localHttpErrors
            || forbiddenLeanRequests.length !== baseline.forbiddenLeanRequests) {
            throw new Error(`Desktop ${theme} runtime hygiene failure on ${entry.hash}: ${JSON.stringify({
              consoleErrors: consoleErrors.slice(baseline.consoleErrors),
              pageErrors: pageErrors.slice(baseline.pageErrors),
              localHttpErrors: localHttpErrors.slice(baseline.localHttpErrors),
              forbiddenLeanRequests: forbiddenLeanRequests.slice(baseline.forbiddenLeanRequests),
            })}`);
          }
        }
      }
      await page.evaluate(() => {
        document.documentElement.classList.remove("theme-light");
        window.location.hash = "#/dashboard";
      });
      await page.waitForFunction(
        () => document.querySelector("main")?.getAttribute("data-active-route") === "dashboard",
        undefined,
        { timeout: 5_000 },
      );
      await page.locator(".wf-topbar").waitFor({ state: "visible", timeout: 5_000 });
      return {
        checked: fullRouteMatrix.length * 2,
        maxOverflow: Math.max(...Object.values(overflows)),
        runtimeErrors: 0,
      };
    });

    // ── Native Hash Routing Back/Forward Check ──────────────────────────────
    await recordCheck("routing.hash_back_and_forward", async () => {
      await navigateDesktop(page, "Progression", "Goals");
      await assertPageHealthy(page, /Goals/i);
      await page.waitForFunction(() => window.location.hash === "#/goals", undefined, { timeout: 5_000 });

      await navigateDesktop(page, "Progression", "Mastery");
      await assertPageHealthy(page, /Mastery/i);
      await page.waitForFunction(() => window.location.hash === "#/mastery", undefined, { timeout: 5_000 });

      await page.goBack();
      await page.waitForFunction(() => window.location.hash === "#/goals", undefined, { timeout: 5_000 });
      await assertPageHealthy(page, /Goals/i);

      await page.goForward();
      await page.waitForFunction(() => window.location.hash === "#/mastery", undefined, { timeout: 5_000 });
      await assertPageHealthy(page, /Mastery/i);

      return { backHash: "#/goals", forwardHash: "#/mastery" };
    });

    // ── Lazy Bundle Phase 3 Assertion (Inventory -> Centered Codex Modal -> entity-details/v1) ──
    await recordCheck("lazy_bundle.entity_details", async () => {
      await navigateDesktop(page, "Arsenal", "Inventory");
      await assertPageHealthy(page, /Inventory/i);

      const firstItemBtn = page.locator('button[title="Click for details"]').first();
      await firstItemBtn.waitFor({ state: "visible", timeout: DEFAULT_TIMEOUT_MS });

      const detailResponsePromise = page.waitForResponse(
        (res) => /\/data\/entity-details\/v1\/.*\.json\.gz$/.test(res.url()) && res.status() === 200,
        { timeout: DEFAULT_TIMEOUT_MS },
      );

      await firstItemBtn.click();
      const detailRes = await detailResponsePromise;

      const codexDialog = page.locator('[role="dialog"][aria-labelledby="search-detail-title"]');
      await codexDialog.waitFor({ state: "visible", timeout: 5_000 });
      await page.waitForFunction(
        () => {
          const dialog = document.querySelector('[role="dialog"][aria-labelledby="search-detail-title"]');
          const title = dialog?.querySelector("#search-detail-title")?.textContent?.trim() ?? "";
          const textLen = dialog?.textContent?.trim().length ?? 0;
          return title.length > 0 && textLen > 80;
        },
        undefined,
        { timeout: 10_000 },
      );

      // Verify clicking outside dimmed backdrop closes the Centered Codex Modal
      await page.mouse.click(12, 12);
      await codexDialog.waitFor({ state: "detached", timeout: 5_000 });

      return { detailUrl: new URL(detailRes.url()).pathname, status: detailRes.status(), backdropClosed: true };
    });

    // ── Build Planner Web Worker Optimize + Cancel E2E ──────────────────────
    await recordCheck("build_planner.worker_optimize_and_cancel", async () => {
      await navigateDesktop(page, "Farm & Plan", "Build Planner");
      await assertPageHealthy(page, /Build Planner|Mod Builder/i);

      const selectorTrigger = page.locator('button[aria-haspopup="dialog"][aria-controls="wf-weapon-selector-panel"]');
      await selectorTrigger.waitFor({ state: "visible", timeout: DEFAULT_TIMEOUT_MS });
      await selectorTrigger.click();

      const searchInput = page.locator('input[aria-label="Search weapons"]');
      await searchInput.waitFor({ state: "visible", timeout: 5_000 });
      await searchInput.fill("Braton");

      const bratonBtn = page.locator("#wf-weapon-selector-panel button").filter({ hasText: /^Braton\b/ }).first();
      await bratonBtn.waitFor({ state: "visible", timeout: 5_000 });
      await bratonBtn.click();

      const optimizeBtn = page.getByRole("button", { name: /^Optimize Build$/ });
      await optimizeBtn.waitFor({ state: "visible", timeout: 5_000 });
      await page.waitForFunction(
        () => {
          const btn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Optimize Build");
          return Boolean(btn && !btn.disabled);
        },
        undefined,
        { timeout: 10_000 },
      );

      const emptyBefore = await page.locator("main").getByText(/Add Mod|Add Exilus/i).count();

      await optimizeBtn.click();
      // Wait for optimization to finish (button returns to enabled "Optimize Build")
      await page.waitForFunction(
        () => {
          const cancelBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Cancel Optimization");
          if (cancelBtn) return false;
          const optBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Optimize Build");
          return Boolean(optBtn && !optBtn.disabled);
        },
        undefined,
        { timeout: DEFAULT_TIMEOUT_MS },
      );

      const emptyAfter = await page.locator("main").getByText(/Add Mod|Add Exilus/i).count();
      if (emptyAfter >= emptyBefore) {
        throw new Error(`Expected mod slots to be populated after Optimize Build (emptyBefore=${emptyBefore}, emptyAfter=${emptyAfter})`);
      }

      // Change objective to Expected TTK, click Optimize Build, and cancel if still running
      const ttkBtn = page.getByRole("button", { name: "Expected TTK" });
      await ttkBtn.waitFor({ state: "visible", timeout: 5_000 });
      await ttkBtn.click();

      await optimizeBtn.click();
      const cancelBtn = page.getByRole("button", { name: "Cancel Optimization" });
      const sawCancel = await cancelBtn.isVisible().catch(() => false);
      if (sawCancel) {
        await cancelBtn.click().catch(() => {});
      }

      // Verify clean idle state with Optimize Build re-enabled
      await page.waitForFunction(
        () => {
          const optBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Optimize Build");
          return Boolean(optBtn && !optBtn.disabled);
        },
        undefined,
        { timeout: DEFAULT_TIMEOUT_MS },
      );

      // Verify inline A/B Compare drawer opens cleanly after optimization
      const compareBtn = page.getByRole("button", { name: /Compare (vs Previous Build|A\/B)/i }).first();
      await compareBtn.waitFor({ state: "visible", timeout: 5_000 });
      await compareBtn.click();
      await page.waitForFunction(
        () => /Build A|Compare/i.test(document.querySelector("main")?.innerText ?? "") && /Burst DPS/i.test(document.querySelector("main")?.innerText ?? ""),
        undefined,
        { timeout: 5_000 },
      );

      return { emptyBefore, emptyAfter, populatedSlots: emptyBefore - emptyAfter, sawCancel, compareOpened: true };
    });

    // ── Light Theme Semantic Token Check ────────────────────────────────────
    await recordCheck("theme.light_mode_routes", async () => {
      await navigateDesktop(page, "System", "Settings");
      await assertPageHealthy(page, /Settings/i);

      const lightBtn = page.getByRole("button", { name: /^Light$/i }).first();
      await lightBtn.waitFor({ state: "visible", timeout: 5_000 });
      await lightBtn.click();

      await page.waitForFunction(
        () => document.documentElement.classList.contains("theme-light"),
        undefined,
        { timeout: 5_000 },
      );

      const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      if (lightBg === "rgb(5, 8, 13)") {
        throw new Error(`Expected light body background in .theme-light, got ${lightBg}`);
      }

      await navigateDesktop(page, "Live", "Dashboard");
      const dashMetrics = await assertPageHealthy(page, /Dashboard|Today/i);
      await navigateDesktop(page, "Progression", "Mastery");
      const masteryMetrics = await assertPageHealthy(page, /Mastery/i);
      await navigateDesktop(page, "Arsenal", "Inventory");
      const invMetrics = await assertPageHealthy(page, /Inventory/i);

      return {
        lightBg,
        overflows: {
          dashboard: dashMetrics.overflowX,
          mastery: masteryMetrics.overflowX,
          inventory: invMetrics.overflowX,
        },
      };
    });

    // ── Topbar Book-Icon Full-Screen Tenno's Handbook Knowledge Base ───────
    await recordCheck("topbar.handbook_knowledge_base", async () => {
      await navigateDesktop(page, "Progression", "Goals");
      await assertPageHealthy(page, /Goals/i);

      // Click the dedicated Topbar book button
      const bookBtn = page.locator('button[aria-label="Open Tenno\'s Handbook"]');
      await bookBtn.waitFor({ state: "visible", timeout: 5_000 });
      await bookBtn.click();

      await page.waitForFunction(() => window.location.hash === "#/handbook", undefined, { timeout: 5_000 });
      const metrics = await assertPageHealthy(page, /Quick Start|Tenno's Handbook|Myths/i);

      // Search Myths & Obscure Mechanics ("2700" -> Armor 90% DR cap myth)
      const searchInput = page.locator('input[aria-label="Search Tenno\'s Handbook"]');
      await searchInput.waitFor({ state: "visible", timeout: 5_000 });
      await searchInput.fill("2700");
      const armorResult = page.locator("button").filter({ hasText: /2,700|armor/i }).first();
      await armorResult.waitFor({ state: "visible", timeout: 5_000 });
      await armorResult.click();

      await page.waitForFunction(
        () => /Myths|Obscure Mechanics|2,700/i.test(document.querySelector("main")?.innerText ?? ""),
        undefined,
        { timeout: 5_000 },
      );

      // Click "Back to App" and verify return to previous page (#/goals)
      const backBtn = page.locator("button").filter({ hasText: /Back to App/i }).first();
      await backBtn.waitFor({ state: "visible", timeout: 5_000 });
      await backBtn.click();
      await page.waitForFunction(() => window.location.hash === "#/goals", undefined, { timeout: 5_000 });

      return { overflowX: metrics.overflowX, returnedTo: "#/goals" };
    });

    await desktopCtx.close();

    // ── Topbar Notification Bell Grouped Live Drawer Check ──────────────────
    await recordCheck("topbar.notification_bell_drawer", async () => {
      const bellCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      try {
        const now = Date.now();
        const isoNow = new Date(now).toISOString();
        const isoStart = new Date(now - 30 * 60 * 1000).toISOString();
        const isoEnd = new Date(now + 4 * 60 * 60 * 1000).toISOString();
        const seededSnapshot = {
          version: 1,
          fetchedAt: now,
          data: {
            apiTimestamp: isoNow,
            alertsApiTimestamp: isoNow,
            buildLabel: "smoke-e2e",
            alerts: [
              {
                id: "smoke-alert-1",
                description: "Gift of the Lotus",
                activation: isoStart,
                expiry: isoEnd,
                node: "E Prime (Earth)",
                missionType: "Exterminate",
                faction: "Grineer",
                reward: "Orokin Reactor Blueprint",
                credits: 0,
                items: ["Orokin Reactor Blueprint"],
                minEnemyLevel: 10,
                maxEnemyLevel: 15,
              },
            ],
            fissures: [],
            events: [
              {
                id: "smoke-event-1",
                description: "Thermia Fractures",
                tooltip: "Seal coolant fractures in Orb Vallis.",
                active: true,
                activation: isoStart,
                expiry: isoEnd,
                node: "Orb Vallis (Venus)",
                rewards: [],
                interimSteps: [],
              },
            ],
            invasions: [
              {
                id: "smoke-invasion-1",
                node: "Seimeni (Ceres)",
                nodeKey: "SolNode146",
                desc: "Grineer Offensive",
                completed: false,
                completion: 62,
                count: 62,
                requiredRuns: 100,
                eta: "4h",
                isAttackerWinning: true,
                rewardTypes: ["catalyst", "forma"],
                attackingFaction: "Grineer",
                defendingFaction: "Corpus",
                attackerReward: {
                  asString: "Orokin Catalyst Blueprint",
                  items: ["Orokin Catalyst Blueprint"],
                  countedItems: [],
                  credits: 0,
                },
                defenderReward: {
                  asString: "Forma Blueprint",
                  items: ["Forma Blueprint"],
                  countedItems: [],
                  credits: 0,
                },
                vsInfestation: false,
              },
            ],
            voidTrader: {
              character: "Baro Ki'Teer",
              location: "Larunda Relay (Mercury)",
              activation: isoStart,
              expiry: isoEnd,
              active: true,
              completed: false,
              inventory: [],
              schedule: [],
            },
            dailyDeals: [],
            syndicateMissions: [],
            archimedeas: [],
            globalUpgrades: [],
            news: [],
            kuva: [],
            persistentEnemies: [],
            darkSectors: [],
            flashSales: [],
            conclaveChallenges: [],
            voidTraders: [],
          },
        };

        await bellCtx.addInitScript((payload) => {
          window.localStorage.setItem("tenno-hub.world-state-cache.v1", JSON.stringify(payload));
        }, seededSnapshot);

        const bellPage = await bellCtx.newPage();
        bellPage.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
        attachNetworkAndErrorListeners(bellPage, localOrigin);

        await bellPage.goto(baseUrl, { waitUntil: "domcontentloaded" });
        await bellPage.waitForSelector(".wf-topbar", { timeout: DEFAULT_TIMEOUT_MS });
        await dismissOnboardingModalIfPresent(bellPage);

        const bellBtn = bellPage.locator('button[aria-controls="world-events-popover"]');
        await bellBtn.waitFor({ state: "visible", timeout: 5_000 });
        const bellLabel = (await bellBtn.getAttribute("aria-label")) ?? "";
        if (!/Live events and urgent alerts \(\d+\)/.test(bellLabel)) {
          throw new Error(`Expected smart badge count in bell aria-label, got "${bellLabel}"`);
        }

        // Open grouped live drawer
        await bellBtn.click();
        const popover = bellPage.locator("#world-events-popover");
        await popover.waitFor({ state: "visible", timeout: 5_000 });
        if ((await bellBtn.getAttribute("aria-expanded")) !== "true") {
          throw new Error("Expected bell button aria-expanded=true while drawer is open");
        }

        const urgentText = (await popover.textContent()) ?? "";
        if (!urgentText.includes("Orokin Catalyst") || !urgentText.includes("Baro Ki'Teer") || !urgentText.includes("Daily reset")) {
          throw new Error(`Missing Urgent / Baro / Daily reset content in tabbed bell popover: "${urgentText.slice(0, 250)}"`);
        }

        // Verify no redundant per-item "Open in World State" buttons appear across any tab
        const assertSingleWorldStateLink = async (tabLabel) => {
          const perCardLinks = await popover.getByRole("button", { name: /^Open in World State$/i }).count();
          if (perCardLinks !== 0) {
            throw new Error(`Expected 0 per-item "Open in World State" buttons on ${tabLabel} tab, found ${perCardLinks}`);
          }
          const footerLinks = await popover.getByRole("button", { name: /^Open World State$/i }).count();
          if (footerLinks !== 1) {
            throw new Error(`Expected 1 footer "Open World State" button on ${tabLabel} tab, found ${footerLinks}`);
          }
        };
        await assertSingleWorldStateLink("Urgent");

        // Verify Alerts tab renders visible Gift of the Lotus node + reward (not hidden in title tooltip)
        await popover.getByRole("tab", { name: /Alerts/i }).click();
        await assertSingleWorldStateLink("Alerts");
        const alertsText = (await popover.textContent()) ?? "";
        if (!alertsText.includes("Gift of the Lotus") || !alertsText.includes("E Prime (Earth)") || !alertsText.includes("Orokin Reactor Blueprint")) {
          throw new Error(`Missing visible Alert details in Alerts tab: "${alertsText.slice(0, 250)}"`);
        }

        // Verify Invasions tab renders visible Attacker vs Defender rewards
        await popover.getByRole("tab", { name: /Invasions/i }).click();
        await assertSingleWorldStateLink("Invasions");
        const invText = (await popover.textContent()) ?? "";
        if (!invText.includes("Seimeni (Ceres)") || !invText.includes("Forma Blueprint")) {
          throw new Error(`Missing visible Invasion details in Invasions tab: "${invText.slice(0, 250)}"`);
        }

        // Verify Nightwave tab also has no redundant per-act World State buttons
        await popover.getByRole("tab", { name: /Nightwave/i }).click();
        await assertSingleWorldStateLink("Nightwave");

        // Return to Urgent tab and verify Done toggle
        await popover.getByRole("tab", { name: /Urgent/i }).click();
        const doneBtn = popover.getByRole("button", { name: /^Mark (?:invasion|alert) done:/i }).first();
        await doneBtn.click();
        await bellPage.waitForFunction(
          () => document.querySelector('#world-events-popover button[aria-pressed="true"]') !== null,
          undefined,
          { timeout: 3_000 },
        );

        // Verify Escape closes drawer and updates aria-expanded
        await bellPage.keyboard.press("Escape");
        await popover.waitFor({ state: "detached", timeout: 5_000 });
        if ((await bellBtn.getAttribute("aria-expanded")) !== "false") {
          throw new Error("Expected bell button aria-expanded=false after Escape");
        }

        // Reopen and verify "Open World State" button navigates cleanly
        await bellBtn.click();
        await popover.waitFor({ state: "visible", timeout: 5_000 });
        await popover.getByRole("button", { name: /Open World State/i }).click();
        await popover.waitFor({ state: "detached", timeout: 5_000 });
        await bellPage.waitForFunction(() => window.location.hash === "#/world-state", undefined, { timeout: 5_000 });
        await assertPageHealthy(bellPage, /World State/i);

        return { bellLabel, tabbedBellVerified: true, navigatedToWorldState: true };
      } finally {
        await bellCtx.close();
      }
    });

    // ── Mobile 390x844 Check ────────────────────────────────────────────────
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await stubWorldStateEndpoint(mobileCtx);
    const mobilePage = await mobileCtx.newPage();
    mobilePage.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachNetworkAndErrorListeners(mobilePage, localOrigin);

    await recordCheck("mobile.load_and_topbar", async () => {
      await mobilePage.goto(baseUrl, { waitUntil: "domcontentloaded" });
      await mobilePage.waitForSelector(".wf-topbar", { timeout: DEFAULT_TIMEOUT_MS });
      await dismissOnboardingModalIfPresent(mobilePage);
      const bottomNav = mobilePage.locator('nav[aria-label="Mobile navigation"]');
      await bottomNav.waitFor({ state: "visible", timeout: 5_000 });
      for (const tabLabel of ["Today", "Arsenal", "Farm", "Star Chart", "More"]) {
        await bottomNav.getByRole("button", { name: new RegExp(`^${escapeRegExp(tabLabel)}$`, "i") }).waitFor({ state: "visible", timeout: 5_000 });
      }
      const topbarRect = await mobilePage.locator(".wf-topbar").boundingBox();
      if (!topbarRect || topbarRect.height < 32 || topbarRect.width > 391) {
        throw new Error(`Unexpected mobile Topbar dimensions: ${JSON.stringify(topbarRect)}`);
      }
      const metrics = await assertPageHealthy(mobilePage, /Dashboard|Today/i);
      return { topbarHeight: roundMs(topbarRect.height), bottomBarTabs: 5, overflowX: metrics.overflowX };
    });

    const mobileChecks = [
      { mode: "Arsenal", route: "Inventory", heading: /Inventory/i },
      { mode: "Progression", route: "Syndicates", heading: /Syndicates/i },
      { mode: "Progression", route: "Challenges", heading: /Challenges/i },
    ];

    for (const item of mobileChecks) {
      await recordCheck(`mobile.nav.${item.route.toLowerCase()}`, async () => {
        await navigateMobile(mobilePage, item.mode, item.route);
        const metrics = await assertPageHealthy(mobilePage, item.heading);
        return { overflowX: metrics.overflowX, heading: metrics.headings[0] };
      });
    }

    // Full 18-route Mobile Dark + Light 0px overflow and hygiene sweep
    await recordCheck("mobile.full_18_route_dark_and_light_overflow", async () => {
      const baseline = {
        consoleErrors: consoleErrors.length,
        pageErrors: pageErrors.length,
        localHttpErrors: localHttpErrors.length,
        forbiddenLeanRequests: forbiddenLeanRequests.length,
      };
      const overflows = {};
      for (const theme of ["dark", "light"]) {
        await mobilePage.evaluate((t) => document.documentElement.classList.toggle("theme-light", t === "light"), theme);
        for (const entry of fullRouteMatrix) {
          await mobilePage.evaluate((targetHash) => { window.location.hash = targetHash; }, entry.hash);
          await mobilePage.waitForFunction(
            ({ targetHash, routeKey }) => window.location.hash === targetHash
              && document.querySelector("main")?.getAttribute("data-active-route") === routeKey,
            { targetHash: entry.hash, routeKey: entry.routeKey },
            { timeout: DEFAULT_TIMEOUT_MS },
          );
          const metrics = await assertPageHealthy(mobilePage, entry.heading);
          await mobilePage.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const settledOverflowX = await mobilePage.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
          const maxEntryOverflow = Math.max(metrics.overflowX, settledOverflowX);
          overflows[`${theme}:${entry.hash}`] = maxEntryOverflow;
          if (maxEntryOverflow > 1) {
            throw new Error(`Mobile ${theme} overflow on ${entry.hash}: ${maxEntryOverflow}px`);
          }
          if (consoleErrors.length !== baseline.consoleErrors
            || pageErrors.length !== baseline.pageErrors
            || localHttpErrors.length !== baseline.localHttpErrors
            || forbiddenLeanRequests.length !== baseline.forbiddenLeanRequests) {
            throw new Error(`Mobile ${theme} runtime hygiene failure on ${entry.hash}: ${JSON.stringify({
              consoleErrors: consoleErrors.slice(baseline.consoleErrors),
              pageErrors: pageErrors.slice(baseline.pageErrors),
              localHttpErrors: localHttpErrors.slice(baseline.localHttpErrors),
              forbiddenLeanRequests: forbiddenLeanRequests.slice(baseline.forbiddenLeanRequests),
            })}`);
          }
        }
      }
      await mobilePage.evaluate(() => document.documentElement.classList.remove("theme-light"));
      return { checked: fullRouteMatrix.length * 2, maxOverflow: Math.max(...Object.values(overflows)), runtimeErrors: 0 };
    });

    await mobileCtx.close();

    // ── End-to-End Functional Assertions at 1920x1080 ───────────────────────
    const qaCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await stubWorldStateEndpoint(qaCtx);
    const qaPage = await qaCtx.newPage();
    qaPage.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachNetworkAndErrorListeners(qaPage, localOrigin);

    try {
      await recordCheck("qa.inventory_access_never_unknown_and_codex_modal", async () => {
        await qaPage.goto(`${baseUrl}#/inventory`, { waitUntil: "domcontentloaded" });
        await assertPageHealthy(qaPage, /Inventory/i);
        const searchInput = qaPage.locator('input[aria-label="Search inventory items"]');
        await searchInput.waitFor({ state: "visible", timeout: DEFAULT_TIMEOUT_MS });

        const accessResults = {};
        for (const name of ["Lavos", "Nova", "Braton Prime"]) {
          await searchInput.fill(name);
          await qaPage.waitForTimeout(250);
          const rowBtn = qaPage.locator('button[title="Click for details"]').filter({ hasText: new RegExp(`^${escapeRegExp(name)}$`) }).first();
          await rowBtn.waitFor({ state: "visible", timeout: 5_000 });
          const rowText = await rowBtn.locator("xpath=ancestor::div[contains(@style,'grid-template-columns')]").textContent();
          if (!rowText || /\bUnknown\b/.test(rowText)) {
            throw new Error(`Expected ${name} Inventory Access not to be Unknown, got row: ${rowText}`);
          }
          accessResults[name] = rowText.includes("Available") ? "Available" : rowText.includes("Vaulted") ? "Vaulted" : "Resolved";
          if (name === "Lavos") {
            await rowBtn.click();
            const codexDialog = qaPage.locator('[role="dialog"][aria-labelledby="search-detail-title"]');
            await codexDialog.waitFor({ state: "visible", timeout: 5_000 });
            await codexDialog.getByRole("tab", { name: /How to Get/i }).click();
            await qaPage.waitForFunction(
              () => {
                const dialog = document.querySelector('[role="dialog"][aria-labelledby="search-detail-title"]');
                const text = dialog?.textContent ?? "";
                return text.includes("Foundry crafting") && text.includes("Crafted in Foundry — Blueprint acquisition:");
              },
              undefined,
              { timeout: 10_000 },
            );
            // Clicking dimmed backdrop dismisses the centered Codex modal
            await qaPage.mouse.click(12, 12);
            await codexDialog.waitFor({ state: "detached", timeout: 5_000 });
          }
        }
        // Verify WEAPON INGREDIENT badge still renders on normal Inventory tab (not gated to Safe to Sell)
        await searchInput.fill("Boltor");
        await qaPage.waitForTimeout(250);
        const boltorRow = qaPage.locator('main [data-collection-scrollport] div.grid.items-center').filter({ has: qaPage.getByRole("button", { name: "Boltor", exact: true }) }).first();
        await boltorRow.waitFor({ state: "visible", timeout: 5_000 });
        const boltorRowText = (await boltorRow.textContent()) ?? "";
        if (!boltorRowText.includes("WEAPON INGREDIENT")) {
          throw new Error(`Expected WEAPON INGREDIENT badge on Boltor row in normal Inventory tab, got: "${boltorRowText.slice(0, 200)}"`);
        }
        accessResults.boltorWeaponIngredientBadge = true;
        return accessResults;
      });

      await recordCheck("qa.mods_and_arcanes_centered_codex_modal", async () => {
        await qaPage.goto(`${baseUrl}#/mods`, { waitUntil: "domcontentloaded" });
        await assertPageHealthy(qaPage, /Mods/i);
        const modSearch = qaPage.locator('main input[placeholder*="Search"]').first();
        await modSearch.waitFor({ state: "visible", timeout: 5_000 });
        await modSearch.fill("Serration");
        await qaPage.waitForTimeout(250);
        await qaPage.locator("main [data-collection-scrollport]").getByText("Serration", { exact: true }).locator("visible=true").first().click();
        const codexDialog = qaPage.locator('[role="dialog"][aria-labelledby="search-detail-title"]');
        await codexDialog.waitFor({ state: "visible", timeout: 5_000 });
        await codexDialog.getByRole("tab", { name: /How to Get/i }).click();
        await qaPage.waitForFunction(
          () => {
            const dialog = document.querySelector('[role="dialog"][aria-labelledby="search-detail-title"]');
            const text = dialog?.textContent ?? "";
            return text.includes("Serration") && text.includes("methods");
          },
          undefined,
          { timeout: 10_000 },
        );
        await qaPage.mouse.click(12, 12);
        await codexDialog.waitFor({ state: "detached", timeout: 5_000 });

        await qaPage.evaluate(() => { window.location.hash = "#/arcanes"; });
        await assertPageHealthy(qaPage, /Arcanes/i);
        const arcaneSearch = qaPage.locator('main input[placeholder*="Search"]').first();
        await arcaneSearch.waitFor({ state: "visible", timeout: 5_000 });
        await arcaneSearch.fill("Arcane Energize");
        await qaPage.waitForTimeout(250);
        await qaPage.locator("main [data-collection-scrollport]").getByText("Arcane Energize", { exact: true }).locator("visible=true").first().click();
        await codexDialog.waitFor({ state: "visible", timeout: 5_000 });
        await codexDialog.getByRole("tab", { name: /How to Get/i }).click();
        await qaPage.waitForFunction(
          () => {
            const dialog = document.querySelector('[role="dialog"][aria-labelledby="search-detail-title"]');
            const text = dialog?.textContent ?? "";
            return text.includes("Arcane Energize") && text.includes("methods");
          },
          undefined,
          { timeout: 10_000 },
        );
        await qaPage.mouse.click(12, 12);
        await codexDialog.waitFor({ state: "detached", timeout: 5_000 });
        return { modsModal: true, arcanesModal: true };
      });

      await recordCheck("qa.search_detail_blueprint_and_crafting", async () => {
        const lavosHash = `#search-detail?kind=item&id=${encodeURIComponent("/Lotus/Powersuits/Alchemist/Alchemist")}`;
        await qaPage.evaluate((h) => { window.location.hash = h; }, lavosHash);
        const codexDialog = qaPage.locator('[role="dialog"][aria-labelledby="search-detail-title"]');
        await codexDialog.waitFor({ state: "visible", timeout: 5_000 });
        await codexDialog.getByRole("tab", { name: /Crafting Tree/i }).click();
        await qaPage.waitForFunction(
          () => {
            const dialog = document.querySelector('[role="dialog"][aria-labelledby="search-detail-title"]');
            const text = dialog?.textContent ?? "";
            return text.includes("Still Needed") && text.includes("Orokin Cell") && text.includes("Lavos Blueprint");
          },
          undefined,
          { timeout: 10_000 },
        );
        await codexDialog.getByRole("tab", { name: /How to Get/i }).click();
        await qaPage.waitForFunction(
          () => {
            const dialog = document.querySelector('[role="dialog"][aria-labelledby="search-detail-title"]');
            const text = dialog?.textContent ?? "";
            return text.includes("Foundry crafting") && text.includes("Crafted in Foundry — Blueprint acquisition:");
          },
          undefined,
          { timeout: 10_000 },
        );
        await qaPage.mouse.click(12, 12);
        await codexDialog.waitFor({ state: "detached", timeout: 5_000 });
        return { lavosDossierVerified: true, backdropClosed: true };
      });

      await recordCheck("qa.desktop_1080p_full_18_route_overflow", async () => {
        const overflows = {};
        for (const entry of fullRouteMatrix) {
          await qaPage.evaluate((targetHash) => { window.location.hash = targetHash; }, entry.hash);
          await qaPage.waitForFunction(
            ({ targetHash, routeKey }) => window.location.hash === targetHash
              && document.querySelector("main")?.getAttribute("data-active-route") === routeKey,
            { targetHash: entry.hash, routeKey: entry.routeKey },
            { timeout: DEFAULT_TIMEOUT_MS },
          );
          const metrics = await assertPageHealthy(qaPage, entry.heading);
          overflows[entry.hash] = metrics.overflowX;
        }
        return { viewport: "1920x1080", checked: fullRouteMatrix.length, maxOverflow: Math.max(...Object.values(overflows)) };
      });

      await recordCheck("qa.star_chart_canvas_and_realms", async () => {
        // Reveal spoiler-gated realms (Duviri, Tau, Höllvania) for realm-switching verification
        await qaPage.evaluate(() => {
          window.localStorage.setItem(
            "tnh.farmingPlanner.preferences.v1",
            JSON.stringify({ spoilerProtection: false, accessibilityMode: "prioritize-accessible" }),
          );
        });
        await qaPage.goto(`${baseUrl}#/star-chart`, { waitUntil: "domcontentloaded" });
        await assertPageHealthy(qaPage, /Star Chart/i);

        const hasControls = await qaPage.evaluate(() => {
          const text = document.querySelector("main")?.textContent ?? "";
          return /Proxima/i.test(text) && /Duviri/i.test(text) && /Tau/i.test(text) && /Normal/i.test(text) && /Steel Path/i.test(text);
        });
        if (!hasControls) {
          throw new Error("Expected Tau, Proxima, Duviri, and Normal/Steel Path controls on Star Chart canvas");
        }

        // 1. Zoom into 8 key Origin System bodies and prove zero clipped titles, zero overlapping labels,
        //    and live DE Junction tasks/rewards on Saturn Junction (Jupiter)
        const inspectedPlanets = {};
        for (const planetName of ["Earth", "Venus", "Mars", "Deimos", "Jupiter", "Saturn", "Void", "Pluto"]) {
          await qaPage.locator(`main svg [aria-label="Select ${planetName}"]`).first().dispatchEvent("click");
          await qaPage.waitForFunction(
            (name) => document.querySelectorAll(`main svg [aria-label$=" on ${name}"]`).length >= 8,
            planetName,
            { timeout: 10_000 },
          );
          await qaPage.waitForTimeout(550);

          const layoutCheck = await qaPage.evaluate((name) => {
            const canvas = document.querySelector("main svg")?.parentElement;
            const canvasRect = canvas?.getBoundingClientRect();
            const titleEls = [...document.querySelectorAll('.wf-starchart-label[data-label-kind="planet"]')]
              .filter((el) => parseFloat(getComputedStyle(el).opacity || "0") > 0.5 && el.textContent?.trim().toLowerCase() === name.toLowerCase());
            const titleRect = titleEls[0]?.getBoundingClientRect() ?? null;
            const titleClipped = !canvasRect || !titleRect
              || titleRect.top < canvasRect.top - 1
              || titleRect.bottom > canvasRect.bottom + 1
              || titleRect.left < canvasRect.left - 1
              || titleRect.right > canvasRect.right + 1;

            const nodeLabels = [...document.querySelectorAll('.wf-starchart-label[data-label-kind="node"]')]
              .map((el) => {
                const r = el.getBoundingClientRect();
                const op = parseFloat(getComputedStyle(el).opacity || "0");
                return { text: el.textContent?.trim() ?? "", left: r.left, top: r.top, right: r.right, bottom: r.bottom, op };
              })
              .filter((l) => l.op > 0.4 && l.right > l.left);

            const overlaps = [];
            for (let i = 0; i < nodeLabels.length; i++) {
              for (let j = i + 1; j < nodeLabels.length; j++) {
                const a = nodeLabels[i];
                const b = nodeLabels[j];
                const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                if (ox > 1 && oy > 1) {
                  overlaps.push(`${a.text} <-> ${b.text} (${Math.round(ox)}x${Math.round(oy)}px)`);
                }
              }
            }
            return { nodeLabelCount: nodeLabels.length, titleClipped, overlaps };
          }, planetName);

          if (layoutCheck.titleClipped) {
            throw new Error(`Zoomed Star Chart title clipped on ${planetName}`);
          }
          if (layoutCheck.overlaps.length > 0) {
            throw new Error(`Overlapping Star Chart node labels on ${planetName}: ${layoutCheck.overlaps.join(", ")}`);
          }
          inspectedPlanets[planetName] = layoutCheck.nodeLabelCount;

          if (planetName === "Jupiter") {
            await qaPage.locator('main svg [aria-label*="Saturn Junction on Jupiter"]').first().dispatchEvent("click");
            await qaPage.waitForFunction(
              () => {
                const t = document.querySelector("main")?.textContent ?? "";
                return /40,000 Credits/i.test(t) && /Penta Blueprint/i.test(t) && /The Deadlock Protocol/i.test(t);
              },
              undefined,
              { timeout: 5_000 },
            );
          }

          await qaPage.getByRole("button", { name: /Reset View/i }).first().click();
          await qaPage.waitForTimeout(350);
        }

        // 2. Proxima realm renders Railjack Proxima map + Earth Proxima nodes
        await qaPage.locator('button[title="Open Railjack / Proxima map"]').click();
        await qaPage.waitForFunction(
          () => /Earth Proxima/i.test(document.querySelector("main")?.textContent ?? "")
            && /Veil Proxima/i.test(document.querySelector("main")?.textContent ?? ""),
          undefined,
          { timeout: 10_000 },
        );
        await qaPage.getByRole("button", { name: /Back to Star Chart/i }).first().click();
        await qaPage.locator('button[title="Open Duviri map"]').waitFor({ state: "visible", timeout: 5_000 });

        // 3. Duviri realm renders Duviri experiences
        await qaPage.locator('button[title="Open Duviri map"]').click();
        await qaPage.waitForFunction(
          () => /The Circuit/i.test(document.querySelector("main")?.textContent ?? "")
            && /The Duviri Experience/i.test(document.querySelector("main")?.textContent ?? ""),
          undefined,
          { timeout: 10_000 },
        );
        await qaPage.getByRole("button", { name: /Back to Star Chart/i }).first().click();
        await qaPage.locator('button[title="Open the Tau System map"]').waitFor({ state: "visible", timeout: 5_000 });

        // 4. Tau realm renders Fornax & Perita
        await qaPage.locator('button[title="Open the Tau System map"]').click();
        await qaPage.waitForFunction(
          () => /Fornax/i.test(document.querySelector("main")?.textContent ?? "")
            && /Perita/i.test(document.querySelector("main")?.textContent ?? ""),
          undefined,
          { timeout: 10_000 },
        );
        await qaPage.getByRole("button", { name: /Back to Star Chart/i }).first().click();
        await qaPage.getByRole("button", { name: /^List$/i }).first().waitFor({ state: "visible", timeout: 5_000 });

        // 5. List view exposes 1999 Höllvania nodes, zero (Caches)/(Extra) duplicates, and supports mission-type search ("Spy")
        await qaPage.getByRole("button", { name: /^List$/i }).first().click();
        await qaPage.waitForFunction(
          () => /Höllvania/i.test(document.querySelector("main")?.textContent ?? ""),
          undefined,
          { timeout: 10_000 },
        );

        const dupCheck = await qaPage.evaluate(() => {
          const rows = [...document.querySelectorAll("main label")].map((el) => el.textContent?.trim() ?? "");
          const badSuffix = rows.filter((t) => /\((?:Caches|Extra)\)/i.test(t));
          const conclaveLeak = rows.filter((t) => /Annihilation|Lunaro Arena|Cephalon Capture/i.test(t));
          return { badSuffix, conclaveLeak, rowCount: rows.length };
        });
        if (dupCheck.badSuffix.length > 0) {
          throw new Error(`Star Chart List view leaked variant rows: ${dupCheck.badSuffix.slice(0, 5).join(", ")}`);
        }
        if (dupCheck.conclaveLeak.length > 0) {
          throw new Error(`Star Chart List view leaked Conclave PvP modes: ${dupCheck.conclaveLeak.join(", ")}`);
        }

        const listSearch = qaPage.locator('main input[placeholder*="mission types"]').first();
        await listSearch.fill("Spy");
        await qaPage.waitForTimeout(200);
        const spyCheck = await qaPage.evaluate(() => {
          const labels = [...document.querySelectorAll('main label input[type="checkbox"]')].map((cb) => cb.closest("label")).filter((el) => el && !/Incomplete only/i.test(el.textContent ?? ""));
          const nonSpy = labels.filter((el) => ![...el.querySelectorAll("span")].some((s) => /^Spy$/i.test(s.textContent?.trim() ?? ""))).map((el) => el.textContent?.trim() ?? "");
          return { spyCount: labels.length, nonSpy };
        });
        if (spyCheck.spyCount < 10 || spyCheck.nonSpy.length > 0) {
          throw new Error(`Star Chart List "Spy" search mismatch: count=${spyCheck.spyCount}, nonSpy=${spyCheck.nonSpy.slice(0, 5).join(", ")}`);
        }

        return { inspectedPlanets, saturnJunctionOnJupiter: true, proxima: true, duviri: true, tau: true, hollvaniaList: true, spyCount: spyCheck.spyCount };
      });

      await recordCheck("qa.arsenal_route_switch_latency", async () => {
        const results = {};
        for (const route of ["inventory", "mods", "arcanes"]) {
          const perfCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
          const perfPage = await perfCtx.newPage();
          try {
            await perfPage.addInitScript(() => {
              window.__routeLongTasks = [];
              if (typeof PerformanceObserver !== "undefined") {
                try {
                  new PerformanceObserver((list) => {
                    for (const entry of list.getEntries()) {
                      window.__routeLongTasks.push({
                        start: Math.round(entry.startTime),
                        duration: Math.round(entry.duration),
                      });
                    }
                  }).observe({ type: "longtask", buffered: true });
                } catch {
                  // Ignore if longtask unsupported
                }
              }
            });
            await perfPage.goto(`${baseUrl}#/dashboard`, { waitUntil: "domcontentloaded" });
            await perfPage.waitForSelector('main[data-active-route="dashboard"] h1, main[data-active-route="dashboard"] h2', { timeout: 15_000 });

            const measureSwitch = async (targetRoute) =>
              perfPage.evaluate(async (name) => {
                const start = performance.now();
                window.__routeLongTasks = [];
                window.location.hash = `#/${name}`;
                await new Promise((resolve, reject) => {
                  const deadline = performance.now() + 15_000;
                  const tick = () => {
                    const main = document.querySelector(`main[data-active-route="${name}"]`);
                    const heading = main?.querySelector("h1, h2");
                    if (heading && (main?.innerText.trim().length ?? 0) > 40) {
                      resolve();
                      return;
                    }
                    if (performance.now() > deadline) {
                      reject(new Error(`Timed out switching to ${name}`));
                      return;
                    }
                    requestAnimationFrame(tick);
                  };
                  tick();
                });
                await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                const longTasks = Array.isArray(window.__routeLongTasks) ? window.__routeLongTasks : [];
                const maxLongTaskMs = longTasks.reduce((max, item) => Math.max(max, item.duration || 0), 0);
                return {
                  ms: Math.round(performance.now() - start),
                  longTaskCount: longTasks.length,
                  maxLongTaskMs,
                };
              }, targetRoute);

            const cold = await measureSwitch(route);
            await perfPage.evaluate(() => {
              window.location.hash = "#/dashboard";
            });
            await perfPage.waitForSelector('main[data-active-route="dashboard"]', { timeout: 10_000 });
            const warm = await measureSwitch(route);
            results[route] = { cold, warm };

            if (cold.ms > 1500) {
              throw new Error(`Cold Dashboard->${route} switch too slow: ${cold.ms}ms (budget 1500ms)`);
            }
            if (warm.ms > 250) {
              throw new Error(`Warmed Dashboard->${route} switch too slow: ${warm.ms}ms (budget 250ms)`);
            }
            if (warm.maxLongTaskMs > 120) {
              throw new Error(`Warmed Dashboard->${route} long task stalled main thread: ${warm.maxLongTaskMs}ms (budget 120ms)`);
            }
          } finally {
            await perfCtx.close();
          }
        }
        return results;
      });

      await recordCheck("qa.settings_confirm_modal_no_native_dialog", async () => {
        let sawNativeDialog = false;
        qaPage.on("dialog", async (dialog) => {
          sawNativeDialog = true;
          await dialog.dismiss();
        });
        await qaPage.goto(`${baseUrl}#/settings`, { waitUntil: "domcontentloaded" });
        await assertPageHealthy(qaPage, /Settings/i);
        await qaPage.getByRole("button", { name: /^Reset to Defaults$/ }).click();
        const alertDialog = qaPage.locator('[role="alertdialog"]');
        await alertDialog.waitFor({ state: "visible", timeout: 5_000 });
        if (sawNativeDialog) {
          throw new Error("Native window.confirm dialog fired instead of WorkspaceConfirmModal");
        }
        await alertDialog.getByRole("button", { name: /^Cancel$/ }).click();
        await alertDialog.waitFor({ state: "detached", timeout: 5_000 });
        return { alertDialogOpened: true, sawNativeDialog: false };
      });
    } finally {
      await qaCtx.close();
    }

    // ── Runtime Hygiene Assertions ──────────────────────────────────────────
    await recordCheck("hygiene.no_lean_bundle_and_no_errors", async () => {
      if (forbiddenLeanRequests.length > 0) {
        throw new Error(`Forbidden warframe-items-all-lean request(s): ${forbiddenLeanRequests.join(", ")}`);
      }
      if (consoleErrors.length > 0) {
        throw new Error(`Console error(s): ${consoleErrors.join(" | ")}`);
      }
      if (pageErrors.length > 0) {
        throw new Error(`Page error(s): ${pageErrors.join(" | ")}`);
      }
      if (localHttpErrors.length > 0) {
        throw new Error(`Local HTTP error(s): ${localHttpErrors.join(" | ")}`);
      }
      return {
        consoleErrors: consoleErrors.length,
        pageErrors: pageErrors.length,
        localHttpErrors: localHttpErrors.length,
        leanRequests: forbiddenLeanRequests.length,
      };
    });

    const summary = {
      ok: true,
      totalMs: roundMs(nowMs() - suiteStart),
      baseUrl,
      consoleErrors: consoleErrors.length,
      pageErrors: pageErrors.length,
      localHttpErrors: localHttpErrors.length,
      checks,
    };
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } catch (err) {
    const summary = {
      ok: false,
      totalMs: roundMs(nowMs() - suiteStart),
      baseUrl,
      consoleErrors,
      pageErrors,
      localHttpErrors,
      forbiddenLeanRequests,
      error: err instanceof Error ? err.message : String(err),
      serverLogs: previewHandle ? previewHandle.getLogs() : undefined,
      checks,
    };
    process.stderr.write(`${JSON.stringify(summary, null, 2)}\n`);
    process.exitCode = 1;
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    await cleanup();
  }
}

await run();
