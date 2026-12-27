import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "1";
const { chromium } = await import("playwright");

const ROOT_DIR = process.cwd();
const DIST_INDEX = path.join(ROOT_DIR, "dist", "index.html");
const DESCENDIA_FIXTURE_PATH = path.join(
  ROOT_DIR,
  "src",
  "lib",
  "__tests__",
  "fixtures",
  "world-state-descendia-synthetic-4mod.json",
);
const DEFAULT_TIMEOUT_MS = 20_000;

const TINY_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const FULL_ROUTE_MATRIX = [
  { hash: "#/dashboard", routeKey: "dashboard", heading: /Dashboard|Orbiter|Today/i },
  { hash: "#/world-state", routeKey: "world_state", heading: /World State/i },
  { hash: "#/goals", routeKey: "goals", heading: /^Goals$/i },
  { hash: "#/mastery", routeKey: "mastery", heading: /Mastery Rank Planner|Mastery/i },
  { hash: "#/prereqs", routeKey: "prereqs", heading: /Prerequisites/i },
  { hash: "#/syndicates", routeKey: "syndicates", heading: /^Syndicates$/i },
  { hash: "#/intrinsics", routeKey: "intrinsics", heading: /^Intrinsics$/i },
  { hash: "#/challenges", routeKey: "challenges", heading: /^Challenges$/i },
  { hash: "#/account-profile", routeKey: "account_profile", heading: /Account profile/i },
  { hash: "#/handbook", routeKey: "handbook", heading: /Quick Start|Tenno's Handbook|Myths/i },
  { hash: "#/codex", routeKey: "codex", heading: /^Codex$/i },
  { hash: "#/inventory", routeKey: "inventory", heading: /^Inventory$/i },
  { hash: "#/mods", routeKey: "mods", heading: /^Mods$/i },
  { hash: "#/arcanes", routeKey: "arcanes", heading: /^Arcanes$/i },
  { hash: "#/star-chart", routeKey: "starchart", heading: /Star Chart/i },
  { hash: "#/farming", routeKey: "requirements", heading: /Farming Planner/i },
  { hash: "#/relic-planner", routeKey: "relic_planner", heading: /Relic Planner/i },
  { hash: "#/build-planner", routeKey: "build_planner", heading: /Build Planner|Mod Builder/i },
  { hash: "#/portau-solver", routeKey: "portau_solver", heading: /Portau Solver/i },
  { hash: "#/komi-solver", routeKey: "komi_solver", heading: /Komi Solver/i },
  { hash: "#/imports", routeKey: "imports", heading: /Imports & Backups/i },
  { hash: "#/settings", routeKey: "settings", heading: /^Settings$/i },
  { hash: "#/diagnostics", routeKey: "diagnostics", heading: /^Settings$|Diagnostics/i },
];

const NON_CANONICAL_HASH_ALIASES = [
  { aliasHash: "#/world_state", routeKey: "world_state", heading: /World State/i },
  { aliasHash: "#/prerequisites", routeKey: "prereqs", heading: /Prerequisites/i },
  { aliasHash: "#/account_profile", routeKey: "account_profile", heading: /Account profile/i },
  { aliasHash: "#/starchart", routeKey: "starchart", heading: /Star Chart/i },
  { aliasHash: "#/requirements", routeKey: "requirements", heading: /Farming Planner/i },
  { aliasHash: "#/relic_planner", routeKey: "relic_planner", heading: /Relic Planner/i },
  { aliasHash: "#/relics", routeKey: "relic_planner", heading: /Relic Planner/i },
  { aliasHash: "#/build_planner", routeKey: "build_planner", heading: /Build Planner|Mod Builder/i },
  { aliasHash: "#/portau_solver", routeKey: "portau_solver", heading: /Portau Solver/i },
  { aliasHash: "#/komi_solver", routeKey: "komi_solver", heading: /Komi Solver/i },
];

function nowMs() {
  return performance.now();
}

function roundMs(ms) {
  return Math.round(ms);
}

function toBase64Url(value) {
  return Buffer.from(value, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function buildUncompressedSharedBuildCode(payload) {
  return `u1.${toBase64Url(JSON.stringify(payload))}`;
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
  const viteCli = fileURLToPath(new URL("./bin/vite.js", import.meta.resolve("vite/package.json")));
  const child = spawn(
    process.execPath,
    [viteCli, "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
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

function buildDefaultWorldStateFixture(overrides = {}) {
  const nowMsVal = Date.now();
  const nowIso = new Date(nowMsVal).toISOString();
  const expiryIso = new Date(nowMsVal + 4 * 3_600_000).toISOString();
  return {
    timestamp: nowIso,
    buildLabel: "smoke-deterministic",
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
        nodeKey: "SolNode26",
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
          {
            id: "job-1",
            type: "Capture the Grineer Commander",
            enemyLevels: [5, 15],
            standingStages: [500, 1000],
            rewardPool: ["Aya", "Gara Chassis Blueprint"],
          },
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
    ...overrides,
  };
}

function loadFreshDescendia4ModPayload() {
  const raw = JSON.parse(fs.readFileSync(DESCENDIA_FIXTURE_PATH, "utf8"));
  const nowVal = Date.now();
  const activationIso = new Date(nowVal - 2 * 3_600_000).toISOString();
  const expiryIso = new Date(nowVal + 4 * 86_400_000).toISOString();
  const descendia = {
    ...raw.descendia,
    activation: activationIso,
    expiry: expiryIso,
  };
  return buildDefaultWorldStateFixture({
    timestamp: new Date(nowVal).toISOString(),
    buildLabel: raw.buildLabel ?? "smoke-descendia-4mod",
    descendia,
  });
}

async function installExternalNetworkInterceptors(context, options = {}) {
  const worldStatePayload = options.worldStatePayload ?? buildDefaultWorldStateFixture();
  const localOrigin = options.localOrigin ?? null;

  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = req.url();
    if (
      url.startsWith("data:")
      || url.startsWith("blob:")
      || url.startsWith("about:")
      || (localOrigin && isLocalUrl(url, localOrigin))
    ) {
      await route.continue();
      return;
    }

    if (/^https?:\/\/api\.warframestat\.us\//i.test(url)) {
      if (/\/profile\//i.test(url)) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify({
            displayName: "SmokeTenno",
            masteryRank: 16,
            missions: [],
            syndicates: [],
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify(worldStatePayload),
      });
      return;
    }

    if (/^https?:\/\/api(?:-[a-z0-9]+)?\.warframe\.com\//i.test(url)) {
      const isWorldState = /worldState\.php/i.test(url);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify(
          isWorldState
            ? {
                Time: Math.floor(Date.now() / 1000),
                Alerts: [],
                Goals: [],
                Invasions: [],
                ActiveMissions: [],
                VoidTraders: [],
                SyndicateMissions: [],
              }
            : { Results: [] },
        ),
      });
      return;
    }

    if (
      req.resourceType() === "image"
      || /\.(png|jpe?g|webp|gif|avif|svg)(\?|$)/i.test(url)
      || /^https?:\/\/(?:cdn\.warframestat\.us|raw\.githubusercontent.com|[^/]*\.wikia\.nocookie\.net)\//i.test(url)
    ) {
      await route.fulfill({
        status: 200,
        contentType: "image/png",
        headers: { "access-control-allow-origin": "*" },
        body: TINY_PNG_BYTES,
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: "{}",
    });
  });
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
  if (/^codex$/i.test(groupLabel) && /^codex$/i.test(routeLabel)) {
    const directButton = topbar.getByRole("button", { name: /^Codex$/i }).first();
    await directButton.waitFor({ state: "visible", timeout: 5_000 });
    await directButton.click();
    return;
  }
  const menuTriggerPattern = /^codex$/i.test(groupLabel)
    ? /^Codex menu$/i
    : new RegExp(`^${escapeRegExp(groupLabel)}(?: menu)?$`, "i");
  const groupButton = topbar.getByRole("button", { name: menuTriggerPattern }).first();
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
  await moreBtn.tap();
  const sheet = page.locator('[role="dialog"][aria-labelledby="mobile-more-sheet-title"]');
  await sheet.waitFor({ state: "visible", timeout: 5_000 });
  const routeButton = sheet.getByRole("button", { name: new RegExp(`^${escapeRegExp(routeLabel)}(?:\\s|$)`, "i") }).first();
  await routeButton.waitFor({ state: "visible", timeout: 5_000 });
  await routeButton.tap();
  await sheet.waitFor({ state: "detached", timeout: 5_000 });
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const STAR_CHART_ONLY = process.env.SMOKE_STAR_CHART_ONLY === "1";

async function exerciseStarChart(browser, baseUrl, setupContext, attachListeners) {
  const viewportMatrix = [[390, 844], [768, 1024], [1280, 800], [1440, 900]];
  const screenshotDir = process.env.SMOKE_STAR_CHART_SHOTS;
  if (screenshotDir) fs.mkdirSync(screenshotDir, { recursive: true });
  const receipts = [];
  for (const [width, height] of viewportMatrix) {
    for (const theme of ["dark", "light"]) {
      const browserContext = await browser.newContext({ viewport: { width, height }, hasTouch: width < 800, reducedMotion: "reduce" });
      const stamp = `${width}x${height}-${theme}`;
      const fixture = loadFreshDescendia4ModPayload();
      fixture.calendar = { season: "Winter", yearIteration: 2, currentDay: 0, days: [
        { date: "1999-01-01", events: [{ type: "To Do", title: "Smoke Calendar Task", description: "Complete one mission." }] },
      ] };
      await setupContext(browserContext, fixture);
      await browserContext.addInitScript(() => {
        localStorage.setItem("tnh.farmingPlanner.preferences.v1", JSON.stringify({ spoilerProtection: false, accessibilityMode: "prioritize-accessible" }));
      });
      const p = await browserContext.newPage();
      p.setDefaultTimeout(10_000);
      attachListeners(p, new URL(baseUrl).origin);
      const captures = [];
      async function capture(view, anchor) {
        if (anchor) await anchor.scrollIntoViewIfNeeded();
        const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (overflow > 0) throw new Error(`${stamp}/${view}: ${overflow}px horizontal overflow`);
        if (screenshotDir) {
          const filename = path.join(screenshotDir, `${stamp}-${view}.png`);
          await p.screenshot({ path: filename, animations: "disabled" });
          captures.push(filename);
        }
      }
      const button = (name) => p.getByRole("button", { name, exact: true });
      try {
        await p.goto(`${baseUrl}#/settings`);
        await button(theme === "dark" ? "Dark" : "Light").first().click();
        await p.waitForFunction((isLight) => document.documentElement.classList.contains("theme-light") === isLight, theme === "light");
        await p.goto(`${baseUrl}#/star-chart`);
        await assertPageHealthy(p, /Star Chart/i);
        await button("Map").click();
        const map = p.locator("main [data-starchart-canvas-root]");
        const earth = map.locator('svg [aria-label="Select Earth"]').first();
        await earth.focus();
        await earth.press("Enter");
        const labels = map.locator('.wf-starchart-label[data-label-kind="node"][data-planet-id="planet:earth"]');
        await labels.first().waitFor({ state: "visible" });
        const checkLabelDefects = async (planetLabel) => {
          const title = map.locator('[data-label-kind="planet"]').filter({ hasText: new RegExp(`^${escapeRegExp(planetLabel)}$`) });
          await title.waitFor({ state: "visible" });
          const defects = await map.evaluate((el) => {
            const canvas = el.querySelector('svg[aria-label="Star Chart map"]').getBoundingClientRect();
            const boxes = Array.from(el.querySelectorAll('.wf-starchart-label[data-label-kind]')).filter((item) => Number(getComputedStyle(item).opacity) > 0.5)
              .map((item) => ({ rect: item.getBoundingClientRect(), text: item.textContent }));
            return boxes.flatMap(({ rect, text }, i) => {
              if (rect.left < canvas.left - 2 || rect.right > canvas.right + 2 || rect.top < canvas.top - 2 || rect.bottom > canvas.bottom + 2) return [`clipped ${text}`];
              return boxes.slice(i + 1).filter((box) => Math.min(rect.right, box.rect.right) - Math.max(rect.left, box.rect.left) > 2
                && Math.min(rect.bottom, box.rect.bottom) - Math.max(rect.top, box.rect.top) > 2).map((box) => `${text} overlaps ${box.text}`);
            });
          });
          if (defects.length) throw new Error(`${stamp}/${planetLabel}: ${defects.join(", ")}`);
        };
        await checkLabelDefects("Earth");
        await capture("origin", map);
        if (width >= 1280) {
          for (const name of ["Earth", "Venus", "Mars", "Deimos", "Jupiter", "Saturn", "Void", "Pluto"]) {
            await button("Reset View").click();
            await map.locator(`svg [aria-label="Select ${name}"]`).first().dispatchEvent("click");
            await p.waitForFunction((planet) => document.querySelectorAll(`main svg [aria-label$=" on ${planet}"]`).length >= 8, name);
            await checkLabelDefects(name);
            if (name === "Jupiter") {
              await map.locator('svg [aria-label*="Saturn Junction on Jupiter"]').first().dispatchEvent("click");
              const junction = p.locator("aside.wf-inspector");
              await junction.getByText("40,000 Credits", { exact: true }).waitFor({ state: "visible" });
              await junction.getByText("Penta Blueprint", { exact: true }).waitFor({ state: "visible" });
              await junction.getByText(/The Deadlock Protocol/i).first().waitFor({ state: "visible" });
              await capture("junction", junction);
              await button("Close Star Chart inspector").click();
            }
          }
        }
        await button("Proxima").click();
        await map.getByRole("button", { name: "Select Earth Proxima", exact: true }).waitFor({ state: "visible" });
        await map.getByRole("button", { name: "Select Veil Proxima", exact: true }).waitFor({ state: "visible" });
        await button("Steel Path").click();
        await p.locator('main svg [aria-label="Select Uranus Proxima"]').first().dispatchEvent("click");
        await p.locator('main svg [aria-label*="Scoria\'s Angel on Uranus Proxima"]').first().dispatchEvent("click");
        await p.getByText(/Enemy levels .*Steel Path \+50/).waitFor({ state: "visible" });
        await capture("proxima-steel-inspector", button("Close Star Chart inspector"));
        await button("Close Star Chart inspector").click();
        await button("Duviri").click();
        await p.getByRole("button", { name: /^The Duviri Experience/ }).waitFor({ state: "visible" });
        await p.getByRole("button", { name: /^The Circuit/ }).waitFor({ state: "visible" });
        await p.getByRole("button", { name: /Isleweaver/ }).first().waitFor({ state: "visible" });
        await capture("duviri", p.getByRole("heading", { name: "Duviri", exact: true }));
        await button("1999").click();
        await p.getByRole("button", { name: /Köbinn West/ }).waitFor({ state: "visible" });
        await capture("1999", p.getByRole("heading", { name: "Höllvania", exact: true }));
        await button("Open 1999 Calendar").click();
        const calDialog = p.getByRole("dialog", { name: /1999 Calendar/ });
        await calDialog.waitFor({ state: "visible" });
        if (width === 1440 && theme === "dark") {
          await calDialog.getByRole("button", { name: /^1\b/ }).first().click();
          const markBtn = calDialog.getByRole("button", { name: "Mark done", exact: true });
          await markBtn.waitFor({ state: "visible" });
          await markBtn.click();
          await calDialog.getByRole("button", { name: "✓ Done", exact: true }).waitFor({ state: "visible" });
        }
        await capture("calendar");
        await p.keyboard.press("Escape");
        await calDialog.waitFor({ state: "hidden" });
        await button("Dark Refractory").click();
        await p.getByText(/The Descendia — Weekly/).waitFor({ state: "visible" });
        await capture("dark-refractory", p.getByRole("heading", { name: "Dark Refractory", exact: true }));
        await button("Tau").click();
        await p.getByText("Fornax Route Boards", { exact: true }).waitFor({ state: "visible" });
        await p.getByRole("heading", { name: "Perita Mission Sequence", exact: true }).waitFor({ state: "visible" });
        await map.locator('[data-label-kind="planet"][data-planet-id="region:tau_fornax"]').waitFor({ state: "visible" });
        await capture("tau-map", p.locator("main [data-starchart-canvas-root]"));
        await capture("tau-fornax", p.getByRole("heading", { name: "Fornax Route Boards", exact: true }));
        await p.locator('main svg [aria-label="Select Natahgasa"]').first().dispatchEvent("click");
        await button("Close Star Chart inspector").waitFor({ state: "visible" });
        await p.getByRole("heading", { name: "Natahgasa", exact: true }).last().waitFor({ state: "visible" });
        await capture("tau-vendor", button("Close Star Chart inspector"));
        await button("Close Star Chart inspector").click();
        await button("Normal").click();
        if (width >= 1280) {
          await button("Reset View").click();
          await map.getByRole("button", { name: "Select Fornax", exact: true }).press("Enter");
          await p.waitForFunction(() => [...document.querySelectorAll('[data-label-kind="node"][data-planet-id="region:tau_fornax"]')]
            .filter((label) => Number(getComputedStyle(label).opacity) > 0.5).length >= 4);
          await map.getByRole("button", { name: /Survival on Fornax$/ }).first().press("Enter");
          const inspector = p.locator("aside.wf-inspector");
          await inspector.getByText(/^Showing [\d,]+ of [1-9][\d,]* item rows$/).waitFor({ state: "visible" });
          const [mapRect, inspectorRect] = await Promise.all([map.boundingBox(), inspector.boundingBox()]);
          if (!mapRect || !inspectorRect || inspectorRect.y + inspectorRect.height > mapRect.y + mapRect.height + 4) {
            throw new Error(`${stamp}: Fornax reward inspector overflows the map`);
          }
          await capture("tau-fornax-inspector", inspector);
          await button("Close Star Chart inspector").click();
        }
        await button("Activities & Modes").click();
        const modesRoot = p.locator('[data-star-chart-modes-view="true"]');
        await modesRoot.waitFor({ state: "visible" });
        const rawCategoryHeadings = await modesRoot.locator("section > header h3").allTextContents();
        if (rawCategoryHeadings.some((h) => /^[a-z_]+$/.test(h.trim()))) {
          throw new Error(`${stamp}: raw lowercase category headings leaked in Activities & Modes (${rawCategoryHeadings.join(", ")})`);
        }
        if (width < 640) {
          const firstVisibleActivity = await modesRoot.locator("section ul li button").first().boundingBox();
          if (!firstVisibleActivity || firstVisibleActivity.y > height - 96) {
            throw new Error(`${stamp}: first activity row was pushed below the mobile fold (${JSON.stringify(firstVisibleActivity)})`);
          }
        }
        if (width >= 1280) {
          await modesRoot.getByRole("navigation", { name: "Activity categories" }).getByRole("button", { name: /^Weekly & Endgame\b/ }).click();
          await modesRoot.getByRole("button", { name: /^Deep Archimedea/ }).first().waitFor({ state: "visible" });
          await modesRoot.getByRole("navigation", { name: "Activity categories" }).getByRole("button", { name: /^All modes\b/ }).click();
          await modesRoot.getByLabel("Filter activities by realm").selectOption("hollvania");
          await modesRoot.getByRole("button", { name: /^1999 Calendar/ }).first().waitFor({ state: "visible" });
          await modesRoot.getByRole("button", { name: "Reset", exact: true }).click();
          const modeSearch = p.getByRole("searchbox", { name: "Search Star Chart" });
          await modeSearch.fill("Khora");
          await modesRoot.getByRole("button", { name: /^Sanctuary Onslaught/ }).first().waitFor({ state: "visible" });
          await modeSearch.clear();
          await modesRoot.getByRole("button", { name: /^Live now\b/ }).click();
          const sortieDone = modesRoot.getByRole("button", { name: /^Mark done: Sortie/ }).first();
          if (await sortieDone.isVisible().catch(() => false)) {
            await sortieDone.click();
            const sortieUndo = modesRoot.getByRole("button", { name: /^✓ Done \(Undo\): Sortie/ }).first();
            await sortieUndo.waitFor({ state: "visible" });
            await sortieUndo.click();
            await sortieDone.waitFor({ state: "visible" });
          }
          const liveTypeSelect = modesRoot.getByLabel("Filter live occurrences by type");
          await liveTypeSelect.waitFor({ state: "visible" });
          await liveTypeSelect.selectOption("sortie");
          await modesRoot.getByText("Lith Fissure", { exact: true }).waitFor({ state: "hidden" });
          const controlsRoot = p.locator('[data-star-chart-controls="true"]');
          const overlaysSummary = controlsRoot.locator("summary", { hasText: /^Live overlays\b/ });
          await overlaysSummary.click();
          const sortieOverlayToggle = controlsRoot.getByLabel("Sortie", { exact: true });
          await sortieOverlayToggle.uncheck();
          await modesRoot.getByText("Lith Fissure", { exact: true }).waitFor({ state: "visible" });
          if ((await liveTypeSelect.inputValue()) !== "all") {
            throw new Error(`${stamp}: Live now Type filter stayed stranded after disabling Sortie`);
          }
          if (width === 1440 && theme === "dark") {
            await liveTypeSelect.selectOption("fissure");
            for (const label of ["Void Fissures", "Syndicate Missions", "The Descendia", "1999 Calendar"]) {
              await controlsRoot.getByLabel(label, { exact: true }).uncheck();
            }
            await liveTypeSelect.waitFor({ state: "hidden" });
            await modesRoot.getByText("Cetus · Day", { exact: true }).waitFor({ state: "visible" });
            for (const label of ["Void Fissures", "Syndicate Missions", "The Descendia", "1999 Calendar"]) {
              await controlsRoot.getByLabel(label, { exact: true }).check();
            }
          }
          await sortieOverlayToggle.check();
          await overlaysSummary.click();
          await modesRoot.getByRole("button", { name: /^Directory\b/ }).click();
        } else {
          await modesRoot.getByLabel("Activity category").selectOption("weekly");
          await modesRoot.getByRole("button", { name: /^Deep Archimedea/ }).first().waitFor({ state: "visible" });
          await modesRoot.getByLabel("Activity category").selectOption("all");
        }
        const esoBtn = modesRoot.getByRole("button", { name: /^Elite Sanctuary Onslaught/ }).first();
        await esoBtn.click();
        await button("Close Star Chart inspector").waitFor({ state: "visible" });
        if ((await esoBtn.getAttribute("aria-pressed")) !== "true") {
          throw new Error(`${stamp}: selected activity button did not expose aria-pressed=true`);
        }
        if (width === 1440 && theme === "dark") {
          const inspector = p.locator("aside.wf-inspector");
          const rewardSearch = inspector.getByLabel("Filter rewards by name or ID");
          await rewardSearch.fill("Braton Vandal Receiver");
          const markOwnedBtn = inspector.getByRole("button", { name: /^Mark owned: Braton Vandal Receiver$/i }).first();
          await markOwnedBtn.waitFor({ state: "visible" });
          await markOwnedBtn.click();
          await inspector.getByText("Have 1", { exact: true }).first().waitFor({ state: "visible" });
          await inspector.getByRole("button", { name: /^Increase owned count: Braton Vandal Receiver$/i }).first().click();
          await inspector.getByText("Have 2", { exact: true }).first().waitFor({ state: "visible" });
          const markMasteredBtn = inspector.getByRole("button", { name: /^Mark mastered: Braton Vandal$/i }).first();
          await markMasteredBtn.waitFor({ state: "visible" });
          await markMasteredBtn.click();
          await inspector.getByText("✓ Braton Vandal mastered", { exact: true }).first().waitFor({ state: "visible" });
          await inspector.getByLabel("Reward ownership status").selectOption("mastered");
          await inspector.getByText("Braton Vandal Receiver", { exact: true }).first().waitFor({ state: "visible" });
          await inspector.getByLabel("Reward ownership status").selectOption("all");
          await inspector.getByRole("button", { name: /^Unmark mastered: Braton Vandal$/i }).first().click();
          await inspector.getByRole("button", { name: /^Decrease owned count: Braton Vandal Receiver$/i }).first().click();
          await inspector.getByRole("button", { name: /^Decrease owned count: Braton Vandal Receiver$/i }).first().click();
          // Verify refined Radiant relic row mutates Platinum (Radiant) stock and directory badge matches inspector header.
          await rewardSearch.fill("Lith P10 Relic (Radiant)");
          await inspector.getByRole("button", { name: /^Mark owned: Lith P10 Relic \(Radiant\)$/i }).first().click();
          await inspector.getByText("Have 1", { exact: true }).first().waitFor({ state: "visible" });
          const headerOwnedText = await inspector.getByText(/^Owned 1\/\d+$/).first().textContent();
          const expectedTotal = headerOwnedText?.match(/^Owned 1\/(\d+)$/)?.[1];
          if (!expectedTotal) throw new Error(`Expected Owned 1/<N> header, got: ${headerOwnedText}`);
          await modesRoot.getByText(`1/${expectedTotal} owned`, { exact: true }).first().waitFor({ state: "visible" });
          await inspector.getByRole("button", { name: /^Decrease owned count: Lith P10 Relic \(Radiant\)$/i }).first().click();
          await rewardSearch.clear();
        }
        await capture("activities", button("Close Star Chart inspector"));
        await button("Close Star Chart inspector").click();
        await button("List").click();
        const query = p.getByRole("searchbox", { name: "Search Star Chart" });
        if (width === 1440 && theme === "dark") {
          await p.getByRole("region", { name: "Höllvania", exact: true }).waitFor({ state: "visible" });
          const leakedRows = p.locator('[data-star-chart-list-node]').getByRole("button", { name: /\((?:Caches|Extra)\)|\b(?:Annihilation|Lunaro Arena|Cephalon Capture)\b/i });
          if (await leakedRows.count() > 0) throw new Error(`${stamp}: duplicate reward variants or Conclave nodes leaked into the List view`);
          await query.fill("Spy");
          for (const name of ["Inspect Oceanum on Pluto", "Inspect Pavlov on Lua", "Inspect Rosalind on Uranus"]) {
            await button(name).waitFor({ state: "visible" });
          }
          await button("Inspect E Prime on Earth").waitFor({ state: "hidden" });
        }
        await query.fill("E Prime");
        const row = p.getByRole("button", { name: "Inspect E Prime on Earth", exact: true });
        await row.waitFor({ state: "visible" });
        const checkbox = p.getByRole("checkbox", { name: "Mark E Prime complete", exact: true });
        const checkedBefore = await checkbox.isChecked();
        await row.focus();
        await row.press("Enter");
        await button("Close Star Chart inspector").waitFor({ state: "visible" });
        if (checkedBefore !== await checkbox.isChecked()) throw new Error(`${stamp}: inspection toggled completion`);
        await capture("list-inspector", button("Close Star Chart inspector"));
        if (width < 1024) {
          await p.keyboard.press("Escape");
          if (!await row.evaluate((el) => el === document.activeElement)) throw new Error(`${stamp}: inspector did not restore row focus`);
        } else await button("Close Star Chart inspector").click();
        await p.getByRole("searchbox", { name: "Search Star Chart" }).clear();
        await button("Map").click();
        await button("Origin").click();
        await button("Open Map").click();
        const expanded = p.getByRole("dialog", { name: "Star Chart", exact: true });
        await expanded.waitFor({ state: "visible" });
        const modalSvgRect = await expanded.locator('svg[aria-label="Star Chart map"]').boundingBox();
        if (!modalSvgRect || modalSvgRect.width < 280 || modalSvgRect.height < 280) {
          throw new Error(`${stamp}: expanded map SVG collapsed (${JSON.stringify(modalSvgRect)})`);
        }
        if (width >= 1280) {
          const planetDefects = await expanded.evaluate((el) => {
            const canvas = el.querySelector('svg[aria-label="Star Chart map"]').getBoundingClientRect();
            const boxes = Array.from(el.querySelectorAll('.wf-starchart-label[data-label-kind="planet"]'))
              .filter((item) => Number(getComputedStyle(item).opacity) > 0.5)
              .map((item) => ({ rect: item.getBoundingClientRect(), text: item.textContent }));
            return boxes.flatMap(({ rect, text }, i) => {
              if (rect.left < canvas.left - 2 || rect.right > canvas.right + 2 || rect.top < canvas.top - 2 || rect.bottom > canvas.bottom + 2) return [`clipped ${text}`];
              return boxes.slice(i + 1).filter((box) => Math.min(rect.right, box.rect.right) - Math.max(rect.left, box.rect.left) > 2
                && Math.min(rect.bottom, box.rect.bottom) - Math.max(rect.top, box.rect.top) > 2).map((box) => `${text} overlaps ${box.text}`);
            });
          });
          if (planetDefects.length) throw new Error(`${stamp}/overview: ${planetDefects.join(", ")}`);
        }
        await capture("expanded", expanded);
        if (width >= 1280) {
          const dragX = modalSvgRect.x + modalSvgRect.width / 2;
          const dragStartY = modalSvgRect.y + 40;
          const dragEndY = modalSvgRect.y + modalSvgRect.height - 20;
          await p.mouse.move(dragX, dragStartY);
          await p.mouse.down();
          await p.mouse.move(dragX, dragEndY, { steps: 12 });
          await p.mouse.up();
          await p.waitForFunction(
            () => {
              const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
              const uranusTarget = dialog?.querySelector('svg [data-starchart-target="planet:uranus"]');
              return uranusTarget?.getAttribute("aria-hidden") === "true";
            },
            undefined,
            { timeout: 5_000 },
          );
          const offscreenUranusLabels = await expanded.locator('.wf-starchart-label[data-label-kind="planet"][data-planet-id="planet:uranus"]').count();
          if (offscreenUranusLabels !== 0) {
            throw new Error(`${stamp}/overview-pan: offscreen Uranus label remained clamped on canvas (${offscreenUranusLabels})`);
          }
        }
        await p.keyboard.press("Escape");
        await expanded.waitFor({ state: "hidden" });
        if (width === 1440 && theme === "dark") {
          await p.goto(`${baseUrl}#/world-state`);
          await assertPageHealthy(p, /World State/i);
          const wsCalBtn = p.getByRole("button", { name: "1999 Calendar", exact: true }).first();
          await wsCalBtn.waitFor({ state: "visible" });
          await wsCalBtn.click();
          const wsCal = p.getByRole("dialog", { name: /1999 Calendar/i });
          await wsCal.waitFor({ state: "visible" });
          await wsCal.getByRole("button", { name: /^1\b/ }).first().click();
          const wsDoneBtn = wsCal.getByRole("button", { name: "✓ Done", exact: true });
          await wsDoneBtn.waitFor({ state: "visible" });
          await wsDoneBtn.click();
          await wsCal.getByRole("button", { name: "To Do", exact: true }).waitFor({ state: "visible" });
          await p.keyboard.press("Escape");
          await wsCal.waitFor({ state: "hidden" });

          await p.goto(`${baseUrl}#/star-chart?realm=hollvania`);
          await assertPageHealthy(p, /Star Chart/i);
          await button("Open 1999 Calendar").click();
          const returnCal = p.getByRole("dialog", { name: /1999 Calendar/ });
          await returnCal.waitFor({ state: "visible" });
          await returnCal.getByRole("button", { name: /^1\b/ }).first().click();
          await returnCal.getByRole("button", { name: "Mark done", exact: true }).waitFor({ state: "visible" });
          await p.keyboard.press("Escape");
          await returnCal.waitFor({ state: "hidden" });
        }
        receipts.push({ viewport: stamp, captured: captures });
      } finally {
        await browserContext.close();
      }
    }
  }
  return receipts;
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

    const stubExternalEndpoints = async (context, worldStatePayload) => {
      if (envBaseUrl) return;
      await installExternalNetworkInterceptors(context, { localOrigin, worldStatePayload });
    };

    if (STAR_CHART_ONLY) {
      await recordCheck("qa.star_chart_viewport_matrix", () => exerciseStarChart(browser, baseUrl, stubExternalEndpoints, attachNetworkAndErrorListeners));
      if (consoleErrors.length || pageErrors.length || localHttpErrors.length || forbiddenLeanRequests.length) {
        throw new Error(`Star Chart runtime hygiene: ${[...consoleErrors, ...pageErrors, ...localHttpErrors, ...forbiddenLeanRequests].join(" | ")}`);
      }
      process.stdout.write(`${JSON.stringify({ ok: true, checks, consoleErrors: 0, pageErrors: 0, localHttpErrors: 0 }, null, 2)}\n`);
      return;
    }

    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await stubExternalEndpoints(desktopCtx);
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
      { mode: "Progression", route: "Intrinsics", heading: /^Intrinsics$/i, expectedHash: "#/intrinsics" },
      { mode: "Progression", route: "Challenges", heading: /Challenges/i, expectedHash: "#/challenges" },
      { mode: "Progression", route: "Account Profile", heading: /Account profile/i, expectedHash: "#/account-profile" },
      { mode: "Codex", route: "Codex", heading: /^Codex$/i, expectedHash: "#/codex" },
      { mode: "Codex", route: "Inventory", heading: /Inventory/i, expectedHash: "#/inventory" },
      { mode: "Codex", route: "Mods", heading: /Mods/i, expectedHash: "#/mods" },
      { mode: "Codex", route: "Arcanes", heading: /Arcanes/i, expectedHash: "#/arcanes" },
      { mode: "Codex", route: "Star Chart", heading: /Star Chart/i, expectedHash: "#/star-chart" },
      { mode: "Farm & Plan", route: "Farming", heading: /Farming/i, expectedHash: "#/farming" },
      { mode: "Farm & Plan", route: "Relic Planner", heading: /Relic/i, expectedHash: "#/relic-planner" },
      { mode: "Farm & Plan", route: "Build Planner", heading: /Build Planner|Mod Builder/i, expectedHash: "#/build-planner" },
      { mode: "Tools", route: "Portau Solver", heading: /Portau Solver/i, expectedHash: "#/portau-solver" },
      { mode: "Tools", route: "Komi Solver", heading: /Komi Solver/i, expectedHash: "#/komi-solver" },
      { mode: "System", route: "Import / Export", heading: /Imports/i, expectedHash: "#/imports" },
      { mode: "System", route: "Settings", heading: /Settings/i, expectedHash: "#/settings" },
    ];

    for (const item of desktopRoutes) {
      await recordCheck(`desktop.route.${item.route.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`, async () => {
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

    await recordCheck("desktop.full_22_route_dark_and_light_overflow_and_hygiene", async () => {
      const baseline = {
        consoleErrors: consoleErrors.length,
        pageErrors: pageErrors.length,
        localHttpErrors: localHttpErrors.length,
        forbiddenLeanRequests: forbiddenLeanRequests.length,
      };
      const overflows = {};
      for (const theme of ["dark", "light"]) {
        await page.evaluate((t) => document.documentElement.classList.toggle("theme-light", t === "light"), theme);
        for (const entry of FULL_ROUTE_MATRIX) {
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
      const checkedCount = FULL_ROUTE_MATRIX.length * 2;
      if (checkedCount !== 46) {
        throw new Error(`Expected 46 Desktop route-theme cells (23 routes x 2 themes), got ${checkedCount}`);
      }
      return {
        routes: FULL_ROUTE_MATRIX.length,
        checked: checkedCount,
        maxOverflow: Math.max(...Object.values(overflows)),
        runtimeErrors: 0,
      };
    });

    await recordCheck("routing.non_canonical_aliases_and_shared_build_hydration", async () => {
      const verifiedAliases = [];
      for (const item of NON_CANONICAL_HASH_ALIASES) {
        await page.evaluate((targetHash) => { window.location.hash = targetHash; }, item.aliasHash);
        await page.waitForFunction(
          (routeKey) => document.querySelector("main")?.getAttribute("data-active-route") === routeKey,
          item.routeKey,
          { timeout: DEFAULT_TIMEOUT_MS },
        );
        const metrics = await assertPageHealthy(page, item.heading);
        verifiedAliases.push({ alias: item.aliasHash, routeKey: item.routeKey, overflowX: metrics.overflowX });
      }

      const sharedPayload = {
        v: 1,
        w: "/Lotus/Weapons/Tenno/Rifle/BratonPrime",
        a: 0,
        c: true,
        e: false,
        sp: ["madurai", "madurai", "", "", "", "", "", ""],
        ms: [
          ["/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod", 10],
          ["/Lotus/Upgrades/Mods/Rifle/WeaponFireIterationsMod", 5],
          null,
          null,
          null,
          null,
          null,
          null,
        ],
        f: "Grineer",
        el: 140,
        spMode: true,
        obj: "burst",
      };
      const shareCode = buildUncompressedSharedBuildCode(sharedPayload);
      const sharedUrl = `${baseUrl}#/build-planner?b=${encodeURIComponent(shareCode)}`;
      await page.goto(sharedUrl, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(
        () => document.querySelector("main")?.getAttribute("data-active-route") === "build_planner",
        undefined,
        { timeout: DEFAULT_TIMEOUT_MS },
      );
      await assertPageHealthy(page, /Build Planner|Mod Builder/i);
      await page.waitForFunction(
        () => {
          const text = document.querySelector("main")?.textContent ?? "";
          return /Braton Prime/i.test(text) && /Serration/i.test(text) && /Split Chamber/i.test(text);
        },
        undefined,
        { timeout: DEFAULT_TIMEOUT_MS },
      );

      return {
        aliasesVerified: verifiedAliases.length,
        sharedBuildHydrated: true,
        shareCodePrefix: shareCode.slice(0, 3),
      };
    });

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

    await recordCheck("lazy_bundle.entity_details", async () => {
      await navigateDesktop(page, "Codex", "Inventory");
      await assertPageHealthy(page, /Inventory/i);

      const firstItemBtn = page.locator('button[title="Click for details"]').first();
      await firstItemBtn.waitFor({ state: "visible", timeout: DEFAULT_TIMEOUT_MS });

      let detailUrl = null;
      let detailStatus = 0;
      const onDetailResponse = (res) => {
        if (/\/data\/entity-details\/v1\/.*\.json\.gz$/.test(res.url()) && res.status() === 200) {
          detailUrl = new URL(res.url()).pathname;
          detailStatus = res.status();
        }
      };
      page.on("response", onDetailResponse);
      try {
        await firstItemBtn.click();

        const codexDialog = page.locator('[role="dialog"][aria-labelledby="search-detail-title"]');
        await codexDialog.waitFor({ state: "visible", timeout: 5_000 });
        await page.waitForFunction(
          () => {
            const dialog = document.querySelector('[role="dialog"][aria-labelledby="search-detail-title"]');
            const title = dialog?.querySelector("#search-detail-title")?.textContent?.trim() ?? "";
            return title.length > 0 && title !== "Codex Dossier";
          },
          undefined,
          { timeout: 10_000 },
        );

        if (!detailUrl) {
          const spoilerReveal = codexDialog.locator('[data-spoiler-veil="true"] button', { hasText: /Reveal/i }).first();
          if ((await spoilerReveal.count()) > 0 && await spoilerReveal.isVisible().catch(() => false)) {
            await spoilerReveal.click();
          }
          const overviewTab = codexDialog.getByRole("tab", { name: /^Overview & Stats$/i });
          await overviewTab.waitFor({ state: "visible", timeout: 5_000 }).catch(() => {});
          if ((await overviewTab.count()) > 0 && (await overviewTab.getAttribute("aria-selected")) !== "true") {
            const detailResponsePromise = page.waitForResponse(
              (res) => /\/data\/entity-details\/v1\/.*\.json\.gz$/.test(res.url()) && res.status() === 200,
              { timeout: DEFAULT_TIMEOUT_MS },
            );
            await overviewTab.click();
            const detailRes = await detailResponsePromise;
            detailUrl = new URL(detailRes.url()).pathname;
            detailStatus = detailRes.status();
          } else {
            const detailRes = await page.waitForResponse(
              (res) => /\/data\/entity-details\/v1\/.*\.json\.gz$/.test(res.url()) && res.status() === 200,
              { timeout: DEFAULT_TIMEOUT_MS },
            );
            detailUrl = new URL(detailRes.url()).pathname;
            detailStatus = detailRes.status();
          }
        }
      } finally {
        page.off("response", onDetailResponse);
      }

      const codexDialog = page.locator('[role="dialog"][aria-labelledby="search-detail-title"]');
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

      await page.mouse.click(12, 12);
      await codexDialog.waitFor({ state: "detached", timeout: 5_000 });

      return { detailUrl, status: detailStatus, backdropClosed: true };
    });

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

      const ttkBtn = page.getByRole("button", { name: "Expected TTK" });
      await ttkBtn.waitFor({ state: "visible", timeout: 5_000 });
      await ttkBtn.click();

      await optimizeBtn.click();
      const cancelBtn = page.getByRole("button", { name: "Cancel Optimization" });
      const sawCancel = await cancelBtn.isVisible().catch(() => false);
      if (sawCancel) {
        await cancelBtn.click().catch(() => {});
      }

      await page.waitForFunction(
        () => {
          const optBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Optimize Build");
          return Boolean(optBtn && !optBtn.disabled);
        },
        undefined,
        { timeout: DEFAULT_TIMEOUT_MS },
      );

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
      await navigateDesktop(page, "Codex", "Inventory");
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

    await recordCheck("topbar.handbook_knowledge_base", async () => {
      await navigateDesktop(page, "Progression", "Goals");
      await assertPageHealthy(page, /Goals/i);

      const bookBtn = page.locator('button[aria-label="Open Tenno\'s Handbook"]');
      await bookBtn.waitFor({ state: "visible", timeout: 5_000 });
      await bookBtn.click();

      await page.waitForFunction(() => window.location.hash === "#/handbook", undefined, { timeout: 5_000 });
      const metrics = await assertPageHealthy(page, /Quick Start|Tenno's Handbook|Myths/i);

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

      const backBtn = page.locator("button").filter({ hasText: /Back to App/i }).first();
      await backBtn.waitFor({ state: "visible", timeout: 5_000 });
      await backBtn.click();
      await page.waitForFunction(() => window.location.hash === "#/goals", undefined, { timeout: 5_000 });

      return { overflowX: metrics.overflowX, returnedTo: "#/goals" };
    });

    await recordCheck("goals.adversary_delivery_identity", async () => {
      await navigateDesktop(page, "Progression", "Goals");
      await assertPageHealthy(page, /Goals/i);
      await page.getByRole("button", { name: "Add goal", exact: true }).click();
      const picker = page.getByRole("dialog", { name: "Add goal from catalog" });
      const search = picker.getByRole("searchbox", { name: "Search catalog to add a goal" });
      await search.fill("Kuva Nukor");
      await picker.getByText("Kuva Nukor", { exact: true }).waitFor({ state: "visible" });
      if (await picker.getByText("Kuva Nukor Blueprint", { exact: true }).count()) {
        throw new Error("The Kuva Nukor Foundry delivery alias is exposed as a separate goal.");
      }
      await search.fill("Kuva Nukor Blueprint");
      await picker.getByText("No catalog entries match.", { exact: true }).waitFor({ state: "visible" });
      await search.press("Escape");
      await picker.waitFor({ state: "hidden" });
      return { builtWeaponSelectable: true, deliveryAliasSelectable: false };
    });

    await desktopCtx.close();

    await recordCheck("topbar.notification_bell_drawer", async () => {
      const bellCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await stubExternalEndpoints(bellCtx);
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

        await popover.getByRole("tab", { name: /Alerts/i }).click();
        await assertSingleWorldStateLink("Alerts");
        const alertsText = (await popover.textContent()) ?? "";
        if (!alertsText.includes("Gift of the Lotus") || !alertsText.includes("E Prime (Earth)") || !alertsText.includes("Orokin Reactor Blueprint")) {
          throw new Error(`Missing visible Alert details in Alerts tab: "${alertsText.slice(0, 250)}"`);
        }

        await popover.getByRole("tab", { name: /Invasions/i }).click();
        await assertSingleWorldStateLink("Invasions");
        const invText = (await popover.textContent()) ?? "";
        if (!invText.includes("Seimeni (Ceres)") || !invText.includes("Forma Blueprint")) {
          throw new Error(`Missing visible Invasion details in Invasions tab: "${invText.slice(0, 250)}"`);
        }

        await popover.getByRole("tab", { name: /Nightwave/i }).click();
        await assertSingleWorldStateLink("Nightwave");

        await popover.getByRole("tab", { name: /^Urgent\b/i }).click();
        const doneBtn = popover.getByRole("button", { name: "Mark invasion done: Seimeni (Ceres)", exact: true });
        const undoBtn = popover.getByRole("button", { name: "Mark invasion not done: Seimeni (Ceres)", exact: true });
        const completedDrawer = { name: "Completed (1)", exact: true };
        const visible = { state: "visible", timeout: 3_000 };
        const hidden = { state: "hidden", timeout: 3_000 };
        const assertPendingCounts = async (urgent, invasions) => {
          await Promise.all([
            bellBtn.getByText(String(urgent), { exact: true }).waitFor(visible),
            popover.getByRole("tab", { name: `Urgent ${urgent}`, exact: true }).waitFor(visible),
            popover.getByRole("tab", { name: `Invasions ${invasions}`, exact: true }).waitFor(visible),
          ]);
        };

        // The fixture has one rare invasion, one rare alert, one event, and an active Baro visit.
        await assertPendingCounts(4, 1);
        await doneBtn.click();
        const collapsedDrawer = popover.getByRole("button", { ...completedDrawer, expanded: false });
        await collapsedDrawer.waitFor(visible);
        await Promise.all([assertPendingCounts(3, 0), doneBtn.waitFor(hidden), undoBtn.waitFor(hidden)]);

        await collapsedDrawer.click();
        await popover.getByRole("button", { ...completedDrawer, expanded: true }).waitFor(visible);
        await undoBtn.click();
        await Promise.all([
          assertPendingCounts(4, 1),
          doneBtn.waitFor(visible),
          popover.getByRole("button", completedDrawer).waitFor(hidden),
        ]);

        await bellPage.keyboard.press("Escape");
        await popover.waitFor({ state: "detached", timeout: 5_000 });
        if ((await bellBtn.getAttribute("aria-expanded")) !== "false") {
          throw new Error("Expected bell button aria-expanded=false after Escape");
        }

        await bellPage.getByRole("tablist", { name: "Today's plan tabs" }).getByRole("tab", { name: /^Mastery\b/ }).click();

        const liveCard = bellPage.locator('[aria-labelledby="live-activities-title"]');
        // Live opportunities only render after the catalog-enriched data reaches the Dashboard.
        const enrichedInvasionOpp = liveCard.getByRole("button", { name: /Invasion · Seimeni \(Ceres\)/i });
        await enrichedInvasionOpp.waitFor({ state: "visible", timeout: DEFAULT_TIMEOUT_MS });
        const dashInvasionsTab = liveCard.getByRole("tab", { name: /^Invasions\b/i });
        await liveCard.getByRole("tab", { name: "Invasions 1", exact: true }).waitFor(visible);
        await dashInvasionsTab.click();
        const dashDoneBtn = liveCard.getByRole("button", { name: "Mark invasion done: Seimeni (Ceres)", exact: true });
        const dashUndoBtn = liveCard.getByRole("button", { name: "Mark invasion not done: Seimeni (Ceres)", exact: true });
        await dashDoneBtn.click();
        await Promise.all([
          liveCard.getByRole("tab", { name: "Invasions 0", exact: true }).waitFor(visible),
          bellBtn.getByText("3", { exact: true }).waitFor(visible),
          dashDoneBtn.waitFor(hidden),
          enrichedInvasionOpp.waitFor(hidden),
          liveCard.getByRole("button", { ...completedDrawer, expanded: false }).waitFor(visible),
        ]);
        await liveCard.getByRole("button", { ...completedDrawer, expanded: false }).click();
        await dashUndoBtn.click();
        await Promise.all([
          liveCard.getByRole("tab", { name: "Invasions 1", exact: true }).waitFor(visible),
          bellBtn.getByText("4", { exact: true }).waitFor(visible),
          dashDoneBtn.waitFor(visible),
          enrichedInvasionOpp.waitFor(visible),
        ]);

        // Toggle "Alert missions" off in Settings and verify the pending alert disappears from Bell, Dashboard, and World State counts/rows.
        await bellPage.evaluate(() => { window.location.hash = "#/settings"; });
        await bellPage.waitForFunction(() => window.location.hash === "#/settings", undefined, { timeout: 5_000 });
        const alertsSwitch = bellPage.getByRole("switch", { name: "Show Alert missions in World Events", exact: true });
        await alertsSwitch.waitFor(visible);
        await alertsSwitch.click();
        await bellBtn.getByText("3", { exact: true }).waitFor(visible);

        await bellPage.evaluate(() => { window.location.hash = "#/dashboard"; });
        await bellPage.waitForFunction(() => window.location.hash === "#/dashboard", undefined, { timeout: 5_000 });
        await liveCard.getByRole("tab", { name: "Alerts & Events 1", exact: true }).waitFor(visible);

        await bellBtn.click();
        await popover.waitFor({ state: "visible", timeout: 5_000 });
        await popover.getByRole("tab", { name: "Alerts 1", exact: true }).waitFor(visible);
        await popover.getByRole("button", { name: /Open World State/i }).click();
        await popover.waitFor({ state: "detached", timeout: 5_000 });
        await bellPage.waitForFunction(() => window.location.hash === "#/world-state", undefined, { timeout: 5_000 });
        await assertPageHealthy(bellPage, /World State/i);
        const wsActivitiesStat = bellPage.locator("main").getByText("Activities", { exact: true }).locator("..");
        await wsActivitiesStat.getByText("2", { exact: true }).waitFor(visible);
        await bellPage.getByRole("button", { name: "Events, Invasions & Nightwave", exact: true }).click();
        await bellPage.locator("main").getByText("Gift of the Lotus").waitFor(hidden);

        // Restore Alert missions switch on
        await bellPage.evaluate(() => { window.location.hash = "#/settings"; });
        await bellPage.waitForFunction(() => window.location.hash === "#/settings", undefined, { timeout: 5_000 });
        await alertsSwitch.click();
        await bellBtn.getByText("4", { exact: true }).waitFor(visible);

        return {
          bellLabel,
          tabbedBellVerified: true,
          enrichedDashboardDoneUndoVerified: true,
          hiddenCategoryParityVerified: true,
          navigatedToWorldState: true,
        };
      } finally {
        await bellCtx.close();
      }
    });

    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    await stubExternalEndpoints(mobileCtx);
    const mobilePage = await mobileCtx.newPage();
    mobilePage.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachNetworkAndErrorListeners(mobilePage, localOrigin);

    await recordCheck("mobile.load_and_touch_bottom_tabs", async () => {
      await mobilePage.goto(baseUrl, { waitUntil: "domcontentloaded" });
      await mobilePage.waitForSelector(".wf-topbar", { timeout: DEFAULT_TIMEOUT_MS });
      await dismissOnboardingModalIfPresent(mobilePage);
      const bottomNav = mobilePage.locator('nav[aria-label="Mobile navigation"]');
      await bottomNav.waitFor({ state: "visible", timeout: 5_000 });

      const tabTargets = [
        { label: "Codex", routeKey: "codex", heading: /^Codex$/i },
        { label: "Farm", routeKey: "requirements", heading: /Farming Planner/i },
        { label: "Star Chart", routeKey: "starchart", heading: /Star Chart/i },
        { label: "Today", routeKey: "dashboard", heading: /Dashboard|Orbiter|Today/i },
      ];
      for (const tab of tabTargets) {
        const btn = bottomNav.getByRole("button", { name: new RegExp(`^${escapeRegExp(tab.label)}$`, "i") });
        await btn.waitFor({ state: "visible", timeout: 5_000 });
        await btn.tap();
        await mobilePage.waitForFunction(
          (routeKey) => document.querySelector("main")?.getAttribute("data-active-route") === routeKey,
          tab.routeKey,
          { timeout: DEFAULT_TIMEOUT_MS },
        );
        await assertPageHealthy(mobilePage, tab.heading);
      }

      const moreBtn = bottomNav.getByRole("button", { name: /^More$/i });
      await moreBtn.tap();
      const moreSheet = mobilePage.locator('[role="dialog"][aria-labelledby="mobile-more-sheet-title"]');
      await moreSheet.waitFor({ state: "visible", timeout: 5_000 });
      await moreSheet.getByRole("button", { name: /Close navigation menu/i }).tap();
      await moreSheet.waitFor({ state: "detached", timeout: 5_000 });

      const topbarRect = await mobilePage.locator(".wf-topbar").boundingBox();
      if (!topbarRect || topbarRect.height < 32 || topbarRect.width > 391) {
        throw new Error(`Unexpected mobile Topbar dimensions: ${JSON.stringify(topbarRect)}`);
      }
      const metrics = await assertPageHealthy(mobilePage, /Dashboard|Today/i);
      return { topbarHeight: roundMs(topbarRect.height), bottomBarTabsTapped: 5, overflowX: metrics.overflowX };
    });

    const mobileChecks = [
      { mode: "Codex", route: "Inventory", heading: /Inventory/i },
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

    await recordCheck("mobile.full_22_route_dark_and_light_overflow", async () => {
      const baseline = {
        consoleErrors: consoleErrors.length,
        pageErrors: pageErrors.length,
        localHttpErrors: localHttpErrors.length,
        forbiddenLeanRequests: forbiddenLeanRequests.length,
      };
      const overflows = {};
      for (const theme of ["dark", "light"]) {
        await mobilePage.evaluate((t) => document.documentElement.classList.toggle("theme-light", t === "light"), theme);
        for (const entry of FULL_ROUTE_MATRIX) {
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
      const checkedCount = FULL_ROUTE_MATRIX.length * 2;
      if (checkedCount !== 46) {
        throw new Error(`Expected 46 Mobile route-theme cells (23 routes x 2 themes), got ${checkedCount}`);
      }
      return {
        routes: FULL_ROUTE_MATRIX.length,
        checked: checkedCount,
        maxOverflow: Math.max(...Object.values(overflows)),
        runtimeErrors: 0,
      };
    });

    await mobileCtx.close();

    await recordCheck("qa.descendia_ws_desc_detail_4mod", async () => {
      const descCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const freshDescendiaPayload = loadFreshDescendia4ModPayload();
      await installExternalNetworkInterceptors(descCtx, {
        localOrigin,
        worldStatePayload: freshDescendiaPayload,
      });
      try {
        const descPage = await descCtx.newPage();
        descPage.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
        attachNetworkAndErrorListeners(descPage, localOrigin);

        await descPage.goto(`${baseUrl}#/world-state?tab=descendia&floor=10`, { waitUntil: "domcontentloaded" });
        await assertPageHealthy(descPage, /World State/i);

        const revealBtn = descPage.getByRole("button", { name: /Reveal Descendia rotation/i });
        await revealBtn.waitFor({ state: "visible", timeout: 10_000 });
        await revealBtn.click();

        await descPage.waitForFunction(
          () => document.querySelectorAll("[data-descendia-floor]").length === 21,
          undefined,
          { timeout: DEFAULT_TIMEOUT_MS },
        );

        const floorCheck = await descPage.evaluate(() => {
          const rows = Array.from(document.querySelectorAll("[data-descendia-floor]"));
          const indices = rows.map((el) => Number(el.getAttribute("data-descendia-floor")));
          const text7 = document.querySelector('[data-descendia-floor="7"]')?.textContent ?? "";
          const text14 = document.querySelector('[data-descendia-floor="14"]')?.textContent ?? "";
          const text21 = document.querySelector('[data-descendia-floor="21"]')?.textContent ?? "";
          return { indices, text7, text14, text21 };
        });

        const expectedOrder = Array.from({ length: 21 }, (_, idx) => idx + 1);
        if (JSON.stringify(floorCheck.indices) !== JSON.stringify(expectedOrder)) {
          throw new Error(`Expected 21 ordered Infernum rows 1..21, got [${floorCheck.indices.join(",")}]`);
        }
        if (!/Marie Leroux/i.test(floorCheck.text7) || /\bWisp\b/.test(floorCheck.text7)) {
          throw new Error(`Infernum 7 must display Marie Leroux without raw "Wisp", got: ${floorCheck.text7.slice(0, 180)}`);
        }
        if (!/Lyon Allard/i.test(floorCheck.text14) || /\bHarrow\b/.test(floorCheck.text14)) {
          throw new Error(`Infernum 14 must display Lyon Allard without raw "Harrow", got: ${floorCheck.text14.slice(0, 180)}`);
        }
        if (!/Roathe/i.test(floorCheck.text21) || /\bDevil\b/.test(floorCheck.text21)) {
          throw new Error(`Infernum 21 must display Roathe without raw "Devil", got: ${floorCheck.text21.slice(0, 180)}`);
        }

        const floor10Row = descPage.locator('[data-descendia-floor="10"]');
        const floor10ExpandBtn = floor10Row.locator("button[aria-expanded]");
        if ((await floor10ExpandBtn.getAttribute("aria-expanded")) !== "true") {
          await floor10ExpandBtn.click();
        }
        await descPage.waitForFunction(
          () => document.querySelectorAll('[data-descendia-floor="10"] [data-descendia-modifier-id]').length === 4,
          undefined,
          { timeout: 10_000 },
        );

        const modCheck = await descPage.evaluate(() => {
          const items = Array.from(document.querySelectorAll('[data-descendia-floor="10"] [data-descendia-modifier-id]'));
          return items.map((el) => ({
            id: el.getAttribute("data-descendia-modifier-id") ?? "",
            description: el.querySelector("p")?.textContent?.trim() ?? "",
          }));
        });
        const uniqueModIds = new Set(modCheck.map((m) => m.id).filter(Boolean));
        if (uniqueModIds.size !== 4) {
          throw new Error(`Expected 4 distinct modifier IDs on Infernum 10, got ${JSON.stringify(modCheck)}`);
        }
        if (modCheck.some((m) => m.description.length < 15)) {
          throw new Error(`Expected non-empty modifier effect descriptions on Infernum 10, got ${JSON.stringify(modCheck)}`);
        }

        const rewardLink = floor10Row.locator('a[href^="#search-detail"]').first();
        await rewardLink.waitFor({ state: "visible", timeout: 10_000 });
        await rewardLink.click();

        const codexDialog = descPage.locator('[role="dialog"][aria-labelledby="search-detail-title"]');
        await codexDialog.waitFor({ state: "visible", timeout: 10_000 });
        await descPage.getByRole("button", { name: /Close catalog inspector/i }).click();
        await codexDialog.waitFor({ state: "detached", timeout: 5_000 });

        await descPage.waitForFunction(
          () => document.querySelector('[data-descendia-floor="10"] button[aria-expanded]')?.getAttribute("aria-expanded") === "true"
            && document.querySelectorAll('[data-descendia-floor="10"] [data-descendia-modifier-id]').length === 4,
          undefined,
          { timeout: 5_000 },
        );

        const spBtn = descPage.getByRole("button", { name: /Steel Path \(Lv 165–186\)/i });
        await spBtn.click();
        await descPage.waitForFunction(
          () => document.querySelector('[data-descendia-difficulty="sp"]') !== null,
          undefined,
          { timeout: 5_000 },
        );

        const marieCheckpoint = descPage.getByRole("checkbox", { name: /Marie's Sanctuary · Floor 7/i });
        await marieCheckpoint.click();
        await descPage.waitForFunction(
          () => {
            const boxes = Array.from(document.querySelectorAll('[role="checkbox"]'));
            const box = boxes.find((el) => /Marie's Sanctuary · Floor 7/i.test(el.textContent ?? ""));
            return box?.getAttribute("aria-checked") === "true";
          },
          undefined,
          { timeout: 5_000 },
        );

        const normalBtn = descPage.getByRole("button", { name: /Normal \(Lv 65–86\)/i });
        await normalBtn.click();
        await descPage.waitForFunction(
          () => document.querySelector('[data-descendia-difficulty="normal"]') !== null,
          undefined,
          { timeout: 5_000 },
        );
        await spBtn.click();
        await descPage.waitForFunction(
          () => document.querySelector('[data-descendia-difficulty="sp"]') !== null,
          undefined,
          { timeout: 5_000 },
        );

        await descPage.reload({ waitUntil: "domcontentloaded" });
        await descPage.waitForFunction(
          () => document.querySelectorAll("[data-descendia-floor]").length === 21,
          undefined,
          { timeout: DEFAULT_TIMEOUT_MS },
        );
        await descPage.waitForFunction(
          () => {
            const root = document.querySelector('[data-descendia-difficulty="sp"]');
            const boxes = Array.from(document.querySelectorAll('[role="checkbox"]'));
            const box = boxes.find((el) => /Marie's Sanctuary · Floor 7/i.test(el.textContent ?? ""));
            return Boolean(root) && box?.getAttribute("aria-checked") === "true";
          },
          undefined,
          { timeout: 10_000 },
        );

        return {
          floorsRendered: 21,
          floor10ModifierIds: Array.from(uniqueModIds),
          rewardRoundTripPreservedFloor10: true,
          steelPathCheckpointPersistedAfterReload: true,
        };
      } finally {
        await descCtx.close();
      }
    });

    const qaCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await stubExternalEndpoints(qaCtx);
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
            await qaPage.mouse.click(12, 12);
            await codexDialog.waitFor({ state: "detached", timeout: 5_000 });
          }
        }
        await searchInput.fill("Boltor");
        await qaPage.waitForTimeout(250);
        const boltorRow = qaPage.locator('main [data-collection-scrollport] div.grid.items-center').filter({ has: qaPage.getByRole("button", { name: "Boltor", exact: true }) }).first();
        await boltorRow.waitFor({ state: "visible", timeout: 5_000 });
        const boltorRowText = (await boltorRow.textContent()) ?? "";
        if (!boltorRowText.includes("WEAPON INGREDIENT")) {
          throw new Error(`Expected WEAPON INGREDIENT badge on Boltor row in normal Inventory tab, got: "${boltorRowText.slice(0, 200)}"`);
        }
        accessResults.boltorWeaponIngredientBadge = true;

        // Verify vaulted Primes are synchronously Vaulted (never falsely Available)
        await searchInput.fill("Banshee Prime");
        await qaPage.waitForTimeout(150);
        const bansheePrimeRow = qaPage.locator('main [data-collection-scrollport] div.grid.items-center').filter({ has: qaPage.getByRole("button", { name: "Banshee Prime", exact: true }) }).first();
        await bansheePrimeRow.waitFor({ state: "visible", timeout: 5_000 });
        const bansheePrimeText = (await bansheePrimeRow.textContent()) ?? "";
        if (!bansheePrimeText.includes("VAULTED") || /\bAvailable\b/.test(bansheePrimeText)) {
          throw new Error(`Expected Banshee Prime to show VAULTED and never Available, got: "${bansheePrimeText.slice(0, 200)}"`);
        }
        accessResults.bansheePrimeVaulted = true;

        // Verify Safe to Sell protects Boltor synchronously (never falsely SAFE)
        await qaPage.getByRole("button", { name: /^Safe to Sell$/i }).first().click();
        await searchInput.fill("Boltor");
        await qaPage.waitForTimeout(150);
        const boltorSafeRow = qaPage.locator('main [data-collection-scrollport] div.grid.items-center').filter({ has: qaPage.getByRole("button", { name: "Boltor", exact: true }) }).first();
        await boltorSafeRow.waitFor({ state: "visible", timeout: 5_000 });
        const boltorSafeText = (await boltorSafeRow.textContent()) ?? "";
        if (!/protected/i.test(boltorSafeText) || /\bsafe\b/i.test(boltorSafeText)) {
          throw new Error(`Expected Boltor in Safe to Sell to be PROTECTED and never SAFE, got: "${boltorSafeText.slice(0, 200)}"`);
        }
        accessResults.boltorSafeToSellProtected = true;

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

      await recordCheck("qa.desktop_1080p_full_22_route_overflow", async () => {
        const overflows = {};
        for (const entry of FULL_ROUTE_MATRIX) {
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
        if (FULL_ROUTE_MATRIX.length !== 23) {
          throw new Error(`Expected 23 canonical routes at 1920x1080, got ${FULL_ROUTE_MATRIX.length}`);
        }
        return { viewport: "1920x1080", checked: FULL_ROUTE_MATRIX.length, maxOverflow: Math.max(...Object.values(overflows)) };
      });

      await recordCheck("qa.star_chart_viewport_matrix", () => exerciseStarChart(browser, baseUrl, stubExternalEndpoints, attachNetworkAndErrorListeners));

      await recordCheck("qa.arsenal_route_switch_latency", async () => {
        const results = {};
        for (const route of ["codex", "inventory", "mods", "arcanes"]) {
          const perfCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
          await stubExternalEndpoints(perfCtx);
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
                    if (
                      heading &&
                      !main?.querySelector('[aria-busy="true"]') &&
                      (main?.innerText.trim().length ?? 0) > 40
                    ) {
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

      await recordCheck("qa.tablet_collection_dom_control_ceiling", async () => {
        const TABLET_CONTROL_CEILING = 500;
        const tabletRoutes = [
          { hash: "#/inventory", routeKey: "inventory", heading: /^Inventory$/i },
          { hash: "#/mods", routeKey: "mods", heading: /^Mods$/i },
          { hash: "#/arcanes", routeKey: "arcanes", heading: /^Arcanes$/i },
        ];
        const tabletCtx = await browser.newContext({ viewport: { width: 768, height: 1024 } });
        await stubExternalEndpoints(tabletCtx);
        const tabletPage = await tabletCtx.newPage();
        tabletPage.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
        attachNetworkAndErrorListeners(tabletPage, localOrigin);

        try {
          const controlsByRoute = {};
          for (let i = 0; i < tabletRoutes.length; i += 1) {
            const entry = tabletRoutes[i];
            if (i === 0) {
              await tabletPage.goto(`${baseUrl}${entry.hash}`, { waitUntil: "domcontentloaded" });
              await dismissOnboardingModalIfPresent(tabletPage);
            } else {
              await tabletPage.evaluate((targetHash) => {
                window.location.hash = targetHash;
              }, entry.hash);
            }
            await tabletPage.waitForFunction(
              ({ targetHash, routeKey }) =>
                window.location.hash === targetHash &&
                document.querySelector("main")?.getAttribute("data-active-route") === routeKey,
              { targetHash: entry.hash, routeKey: entry.routeKey },
              { timeout: DEFAULT_TIMEOUT_MS },
            );
            await assertPageHealthy(tabletPage, entry.heading);
            const visibleControls = await tabletPage.evaluate(() => {
              const main = document.querySelector("main");
              if (!main) return 0;
              const selector = 'button, a[href], input, select, textarea, [role="button"], [role="checkbox"], [tabindex]:not([tabindex="-1"])';
              let count = 0;
              for (const el of main.querySelectorAll(selector)) {
                if (el.getClientRects().length === 0) continue;
                const style = getComputedStyle(el);
                if (style.display === "none" || style.visibility === "hidden") continue;
                count += 1;
              }
              return count;
            });
            controlsByRoute[entry.routeKey] = visibleControls;
            if (visibleControls <= 0) {
              throw new Error(`Expected visible interactive controls on ${entry.hash} at 768x1024, got ${visibleControls}`);
            }
            if (visibleControls >= TABLET_CONTROL_CEILING) {
              throw new Error(
                `Tablet DOM control ceiling exceeded on ${entry.hash} at 768x1024: ${visibleControls} visible controls (limit < ${TABLET_CONTROL_CEILING})`,
              );
            }
          }
          return { viewport: "768x1024", ceiling: TABLET_CONTROL_CEILING, controlsByRoute };
        } finally {
          await tabletCtx.close();
        }
      });

      await recordCheck("qa.unified_codex_u42_dossier_specialist_and_bulk_goals", async () => {
        const codexCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        await stubExternalEndpoints(codexCtx);
        const codexRequests = [];
        const cPage = await codexCtx.newPage();
        cPage.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
        attachNetworkAndErrorListeners(cPage, localOrigin);
        cPage.on("request", (req) => {
          if (req.url().includes("codex-index.v1.auto.json.gz")) {
            codexRequests.push(req.url());
          }
        });
        const waitForCodexState = async (label, check, timeout = 10_000) => {
          try {
            await cPage.waitForFunction(check, undefined, { timeout });
          } catch (error) {
            const state = await cPage.evaluate(() => ({
              hash: window.location.hash,
              text: (document.querySelector("main")?.innerText ?? "").slice(0, 900),
            }));
            throw new Error(`${label}: ${error.message}; ${JSON.stringify(state)}`);
          }
        };

        try {
          // 1. Dashboard & default Inventory do NOT eagerly fetch Codex index
          await cPage.goto(`${baseUrl}#/dashboard`, { waitUntil: "domcontentloaded" });
          await assertPageHealthy(cPage, /Dashboard|Orbiter|Today/i);
          if (codexRequests.length !== 0) {
            throw new Error(`Dashboard eagerly fetched Codex index: ${codexRequests.join(", ")}`);
          }

          // 2. Global quick search palette transfers query via "See all results in Codex"
          const paletteInput = cPage.locator('input[aria-label="Catalog search"]');
          await paletteInput.click();
          await paletteInput.fill("Voruna Prime");
          const seeAllBtn = cPage.locator("#wf-catalog-see-all-codex");
          await seeAllBtn.waitFor({ state: "visible", timeout: 10_000 });
          await seeAllBtn.click();

          await waitForCodexState("Palette query handoff",
            () => window.location.hash.startsWith("#/codex") && window.location.hash.includes("Voruna"));
          await assertPageHealthy(cPage, /^Codex$/i);

          // Verify no duplicate full search box in Topbar on #/codex
          const visibleCatalogInputs = await cPage.locator('input[aria-label="Catalog search"]:visible').count();
          if (visibleCatalogInputs !== 0) {
            throw new Error(`Expected compact Quick Dossier Jump on #/codex instead of duplicate search input (found ${visibleCatalogInputs})`);
          }

          // Clear search text and verify full default browse (18k+ with spoiler protection, 20k+ total)
          await cPage.locator('button[aria-label="Clear search query"]').click();
          await waitForCodexState("Default collectible browse",
            () => /(?:1[89]|20),\d{3}\s+collectibles/i.test(document.querySelector("main")?.innerText ?? ""));

          // 3. Select Added in -> Update 42 (The Shadowgrapher)
          await cPage.locator("button", { hasText: /Added in:/i }).first().click();
          const relDialog = cPage.locator('[role="dialog"][aria-label="Filter by Warframe update or patch"]');
          await relDialog.waitFor({ state: "visible", timeout: 5_000 });
          const relSearch = relDialog.locator('input[aria-label="Search Warframe updates and patches"]');
          await relSearch.fill("The Shadowgrapher");
          await relDialog.getByRole("option", { name: /Update 42/i }).first().click();

          await waitForCodexState("Update 42 release filter",
            () => window.location.hash.includes("update=42") && /Update 42 · all 42\.x/i.test(document.querySelector("main")?.innerText ?? ""));

          // Multi-category filter: Warframes + Resources proves undated-upstream Atramentum appears alongside Follie
          const catGroup = cPage.locator('[role="group"][aria-label="Filter current Codex results by collectible category"]');
          await catGroup.getByRole("button", { name: /^(?:\+ |− )?Warframes,/i }).click();
          await catGroup.getByRole("button", { name: /^(?:\+ |− )?Resources & Fish,/i }).click();
          await waitForCodexState("Update 42 multi-category results", () => {
            const t = document.querySelector("main")?.innerText ?? "";
            return /Follie/i.test(t) && /Atramentum/i.test(t) && /Voruna Prime/i.test(t) && !/Styanax Prime/i.test(t);
          });

          // Inspect Voruna Prime Dossier -> verify Release & Update History + Browse Update 42
          const vorunaInspect = cPage.locator('[data-codex-cid="items:/Lotus/Powersuits/Werewolf/VorunaPrime"]').first();
          await vorunaInspect.click();
          const dossier = cPage.locator('[role="dialog"][aria-labelledby="search-detail-title"]');
          await dossier.waitFor({ state: "visible", timeout: 10_000 });
          const vorunaOverviewTab = dossier.getByRole("tab", { name: /^Overview & Stats$/i });
          await vorunaOverviewTab.waitFor({ state: "visible", timeout: 10_000 });
          if ((await vorunaOverviewTab.getAttribute("aria-selected")) !== "true") {
            await vorunaOverviewTab.click();
          }
          await waitForCodexState("Voruna Prime dossier release provenance", () => {
            const d = document.querySelector('[role="dialog"][aria-labelledby="search-detail-title"]')?.innerText ?? "";
            return /Release & Update History/i.test(d) && /42\.0\.6/i.test(d) && /Browse Update 42 in Codex/i.test(d);
          });
          await cPage.getByRole("button", { name: /Close catalog inspector/i }).click();
          await dossier.waitFor({ state: "detached", timeout: 5_000 });
          // Exact filters survive Dossier round-trip
          const postDossierHash = await cPage.evaluate(() => window.location.hash);
          if (!postDossierHash.includes("update=42")) {
            throw new Error(`Expected #/codex?update=42... to survive Dossier close, got ${postDossierHash}`);
          }

          // 4. Real UI ownership change (Unknown -> Confirmed Missing on Voruna Prime, Unknown -> Owned on Follie) -> Bulk Goals Preview -> Cancel (0 writes) -> Confirm -> Undo
          await cPage.evaluate(() => {
            window.location.hash = "#/codex?update=42&cat=warframes";
          });
          const vorunaRowInspect = cPage.locator('[data-codex-cid="items:/Lotus/Powersuits/Werewolf/VorunaPrime"]').first();
          await vorunaRowInspect.waitFor({ state: "visible", timeout: 10_000 });
          await vorunaRowInspect.click();
          await dossier.waitFor({ state: "visible", timeout: 10_000 });
          await dossier.locator("header details > summary", { hasText: /^Item actions$/ }).click();
          await dossier.getByRole("button", { name: /Increase owned count/i }).click();
          await dossier.getByRole("button", { name: /Decrease owned count/i }).click();
          await cPage.getByRole("button", { name: /Close catalog inspector/i }).click();
          await dossier.waitFor({ state: "detached", timeout: 5_000 });

          const follieInspect = cPage.locator('[data-codex-cid="items:/Lotus/Powersuits/Inkblot/Inkblot"]').first();
          await follieInspect.waitFor({ state: "visible", timeout: 10_000 });
          await follieInspect.click();
          await dossier.waitFor({ state: "visible", timeout: 10_000 });
          await dossier.locator("header details > summary", { hasText: /^Item actions$/ }).click();
          await dossier.getByRole("button", { name: /Increase owned count/i }).click();
          await cPage.getByRole("button", { name: /Close catalog inspector/i }).click();
          await dossier.waitFor({ state: "detached", timeout: 5_000 });
          await waitForCodexState("Owned and confirmed-missing result counts",
            () => /1 Owned/i.test(document.querySelector("main")?.innerText ?? "") && /1 Confirmed Missing/i.test(document.querySelector("main")?.innerText ?? ""));

          const previewMissingBtn = cPage.getByRole("button", { name: /Preview Goals for All Matching Missing/i });
          await previewMissingBtn.click();
          const bulkDialog = cPage.getByRole("dialog", { name: /Review Bulk Goals Addition/i });
          await bulkDialog.waitFor({ state: "visible", timeout: 10_000 });
          await bulkDialog.getByRole("button", { name: /^Cancel$/i }).click();
          await bulkDialog.waitFor({ state: "detached", timeout: 5_000 });

          await previewMissingBtn.click();
          await bulkDialog.waitFor({ state: "visible", timeout: 10_000 });
          await bulkDialog.getByRole("button", { name: /^Add 1 Goal$/i }).click();
          await bulkDialog.waitFor({ state: "detached", timeout: 5_000 });

          const undoBtn = cPage.getByRole("button", { name: /^Undo$/i });
          await undoBtn.waitFor({ state: "visible", timeout: 5_000 });
          await undoBtn.click();
          await cPage.waitForFunction(
            () => /Restored your previous Goals snapshot|Preview Goals for All Matching Missing \(1\)/i.test(document.querySelector("main")?.innerText ?? ""),
            undefined,
            { timeout: 5_000 },
          );

          // 4b. Deep-scroll Codex checkbox click (regression guard for blank-screen focus-scroll teleport), Shift+Click range, and Escape clear
          await cPage.goto(`${baseUrl}#/codex?view=list&cat=blueprints`, { waitUntil: "domcontentloaded" });
          await waitForCodexState("Deep-scroll list selection controls", () => document.querySelectorAll("article label").length >= 4);
          await cPage.evaluate(() => {
            const scroller = document.querySelector('[aria-label="Codex collectibles results"]');
            if (scroller) scroller.scrollTop = Math.floor(scroller.scrollHeight * 0.85);
          });
          await cPage.waitForTimeout(200);

          const deepCheckboxTarget = await cPage.evaluate(() => {
            const scroller = document.querySelector('[aria-label="Codex collectibles results"]');
            const labels = [...document.querySelectorAll("article label")].filter((l) => {
              const r = l.getBoundingClientRect();
              return r.top > 280 && r.bottom < 720;
            });
            const first = labels[0];
            const second = labels[1];
            const firstArt = first?.closest("article");
            const r1 = first?.getBoundingClientRect();
            const r2 = second?.getBoundingClientRect();
            return {
              foundCount: labels.length,
              scrollBefore: scroller?.scrollTop ?? 0,
              artTopBefore: firstArt?.getBoundingClientRect().top ?? 0,
              x1: r1 ? r1.left + r1.width / 2 : 0,
              y1: r1 ? r1.top + r1.height / 2 : 0,
              x2: r2 ? r2.left + r2.width / 2 : 0,
              y2: r2 ? r2.top + r2.height / 2 : 0,
            };
          });
          if (deepCheckboxTarget.foundCount < 1) {
            throw new Error("Expected at least 1 selectable Codex checkbox in deep-scroll list view");
          }
          await cPage.mouse.click(deepCheckboxTarget.x1, deepCheckboxTarget.y1);
          await cPage.waitForFunction(
            () => Boolean(document.querySelector('[aria-label="Selected collectibles actions"]')),
            undefined,
            { timeout: 5_000 },
          );
          if (deepCheckboxTarget.foundCount >= 3) {
            await cPage.keyboard.down("Shift");
            await cPage.mouse.click(deepCheckboxTarget.x2, deepCheckboxTarget.y2);
            await cPage.keyboard.up("Shift");
            await cPage.waitForFunction(
              () => /[2-9]\s+selected/i.test(document.querySelector('[aria-label="Selected collectibles actions"]')?.innerText ?? ""),
              undefined,
              { timeout: 5_000 },
            );
          }
          const deepAfterClick = await cPage.evaluate(() => {
            const shellScrolled = [...document.querySelectorAll("div")].some(
              (el) => el.className.includes("overflow-clip") && el.scrollTop > 0,
            );
            const scroller = document.querySelector('[aria-label="Codex collectibles results"]');
            const firstCheckedArt = document.querySelector("article input:checked")?.closest("article");
            return {
              shellScrolled,
              scrollAfter: scroller?.scrollTop ?? 0,
              artTopAfter: firstCheckedArt?.getBoundingClientRect().top ?? -9999,
            };
          });
          if (
            deepAfterClick.shellScrolled ||
            Math.abs(deepAfterClick.artTopAfter - deepCheckboxTarget.artTopBefore) > 2
          ) {
            throw new Error(
              `Codex deep checkbox click shifted viewport: beforeTop=${deepCheckboxTarget.artTopBefore}, afterTop=${deepAfterClick.artTopAfter}, shellScrolled=${deepAfterClick.shellScrolled}`,
            );
          }
          await cPage.keyboard.press("Escape");
          await cPage.waitForFunction(
            () => !document.querySelector('[aria-label="Selected collectibles actions"]'),
            undefined,
            { timeout: 5_000 },
          );

          // 5. Specialist Inventory undated date filter fix verification
          await cPage.goto(`${baseUrl}#/inventory`, { waitUntil: "domcontentloaded" });
          await assertPageHealthy(cPage, /^Inventory$/i);
          const filtersToggle = cPage.getByRole("button", { name: /Filters/i }).first();
          await filtersToggle.click();
          const relSelect = cPage.locator("label", { hasText: /^Release/ }).locator("select");
          await relSelect.selectOption("after");
          const dateInput = cPage.locator('input[aria-label="Release date"]');
          await dateInput.fill("2099-01-01");
          await waitForCodexState("Specialist future-date exclusion",
            () => /No inventory items match|0 items|0 of [\d,]+ catalog items match/i.test(document.querySelector("main")?.innerText ?? ""));

          return {
            dashboardZeroCodexFetch: true,
            paletteTransferVerified: true,
            u42FollieAtramentumVorunaVerified: true,
            dossierProvenanceVerified: true,
            bulkGoalsCancelConfirmUndoVerified: true,
            inventoryUndatedFilterFixed: true,
          };
        } finally {
          await codexCtx.close();
        }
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
