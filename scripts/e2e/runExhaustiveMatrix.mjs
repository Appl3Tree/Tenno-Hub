import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import process from "node:process";

process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "1";
const { chromium, firefox, webkit } = await import("playwright");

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
const DEFAULT_TIMEOUT_MS = 25_000;

const TINY_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const FULL_ROUTE_MATRIX = [
  { slug: "dashboard", hash: "#/dashboard", routeKey: "dashboard", heading: /Dashboard|Orbiter|Today/i },
  { slug: "world-state", hash: "#/world-state", routeKey: "world_state", heading: /World State/i },
  { slug: "goals", hash: "#/goals", routeKey: "goals", heading: /^Goals$/i },
  { slug: "mastery", hash: "#/mastery", routeKey: "mastery", heading: /Mastery Rank Planner|Mastery/i },
  { slug: "prereqs", hash: "#/prereqs", routeKey: "prereqs", heading: /Prerequisites/i },
  { slug: "syndicates", hash: "#/syndicates", routeKey: "syndicates", heading: /^Syndicates$/i },
  { slug: "intrinsics", hash: "#/intrinsics", routeKey: "intrinsics", heading: /^Intrinsics$/i },
  { slug: "challenges", hash: "#/challenges", routeKey: "challenges", heading: /^Challenges$/i },
  { slug: "account-profile", hash: "#/account-profile", routeKey: "account_profile", heading: /Account profile/i },
  { slug: "handbook", hash: "#/handbook", routeKey: "handbook", heading: /Quick Start|Tenno's Handbook|Myths|Tips & Tricks|Progression/i },
  { slug: "codex", hash: "#/codex", routeKey: "codex", heading: /^Codex$/i },
  { slug: "inventory", hash: "#/inventory", routeKey: "inventory", heading: /^Inventory$/i },
  { slug: "mods", hash: "#/mods", routeKey: "mods", heading: /^Mods$/i },
  { slug: "arcanes", hash: "#/arcanes", routeKey: "arcanes", heading: /^Arcanes$/i },
  { slug: "star-chart", hash: "#/star-chart", routeKey: "starchart", heading: /Star Chart/i },
  { slug: "farming", hash: "#/farming", routeKey: "requirements", heading: /Farming Planner/i },
  { slug: "relic-planner", hash: "#/relic-planner", routeKey: "relic_planner", heading: /Relic Planner/i },
  { slug: "build-planner", hash: "#/build-planner", routeKey: "build_planner", heading: /Build Planner|Mod Builder/i },
  { slug: "portau-solver", hash: "#/portau-solver", routeKey: "portau_solver", heading: /Portau Solver/i },
  { slug: "komi-solver", hash: "#/komi-solver", routeKey: "komi_solver", heading: /Komi Solver/i },
  { slug: "imports", hash: "#/imports", routeKey: "imports", heading: /Imports & Backups/i },
  { slug: "settings", hash: "#/settings", routeKey: "settings", heading: /^Settings$/i },
  { slug: "diagnostics", hash: "#/diagnostics", routeKey: "diagnostics", heading: /^Settings$|Diagnostics/i },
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

const RESPONSIVE_WIDTHS = [320, 360, 412, 768, 1024, 1280, 1920];

const KEY_SCREENSHOT_SLUGS = new Set([
  "dashboard",
  "world-state",
  "goals",
  "prereqs",
  "syndicates",
  "account-profile",
  "handbook",
  "codex",
  "inventory",
  "star-chart",
  "farming",
  "build-planner",
  "portau-solver",
  "komi-solver",
  "settings",
]);

function parseCliArgs(argv) {
  const opts = {
    browsers: ["chromium", "webkit", "firefox"],
    shardIndex: 1,
    totalShards: 1,
    resume: false,
    outDir: "/tmp/tenno-overhaul-matrix",
    screenshotsDir: "/tmp/tenno-overhaul-shots",
    includeDevDashboard: false,
    benchmarkRuns: 30,
  };

  for (const arg of argv) {
    if (arg === "--resume") {
      opts.resume = true;
    } else if (arg === "--include-dev-dashboard") {
      opts.includeDevDashboard = true;
    } else if (arg.startsWith("--browsers=")) {
      const parsed = arg
        .slice("--browsers=".length)
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      for (const b of parsed) {
        if (!["chromium", "webkit", "firefox"].includes(b)) {
          throw new Error(`Unsupported browser "${b}" in ${arg}`);
        }
      }
      if (parsed.length === 0) {
        throw new Error(`--browsers requires at least one browser in ${arg}`);
      }
      opts.browsers = Array.from(new Set(parsed));
    } else if (arg.startsWith("--shard=")) {
      const match = arg.slice("--shard=".length).match(/^(\d+)\/(\d+)$/);
      if (!match) {
        throw new Error(`Invalid --shard format "${arg}" (expected K/N)`);
      }
      const shardIndex = Number(match[1]);
      const totalShards = Number(match[2]);
      if (shardIndex < 1 || totalShards < 1 || shardIndex > totalShards) {
        throw new Error(`Out-of-range --shard "${arg}"`);
      }
      opts.shardIndex = shardIndex;
      opts.totalShards = totalShards;
    } else if (arg.startsWith("--out-dir=")) {
      opts.outDir = path.resolve(arg.slice("--out-dir=".length));
    } else if (arg.startsWith("--screenshots-dir=")) {
      opts.screenshotsDir = path.resolve(arg.slice("--screenshots-dir=".length));
    } else if (arg.startsWith("--benchmark-runs=")) {
      const n = Number(arg.slice("--benchmark-runs=".length));
      if (!Number.isInteger(n) || n < 1 || n > 500) {
        throw new Error(`Invalid --benchmark-runs value "${arg}"`);
      }
      opts.benchmarkRuns = n;
    } else {
      throw new Error(`Unknown CLI flag "${arg}"`);
    }
  }
  return opts;
}

function getGitSha() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT_DIR, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function readBuildIdFromDist() {
  try {
    const html = fs.readFileSync(DIST_INDEX, "utf8");
    const match = html.match(/name="wfpt-build-id"\s+content="([^"]+)"/i);
    return match ? match[1] : "unknown";
  } catch {
    return "unknown";
  }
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

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function percentile(sortedAsc, p) {
  if (sortedAsc.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sortedAsc.length) - 1;
  const idx = Math.max(0, Math.min(sortedAsc.length - 1, rank));
  return sortedAsc[idx];
}

function summarizeSamples(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    runCount: sorted.length,
    min: sorted[0] ?? 0,
    p50: percentile(sorted, 50),
    p75: percentile(sorted, 75),
    p95: percentile(sorted, 95),
    worstCase: sorted[sorted.length - 1] ?? 0,
    mean: sorted.length > 0 ? Math.round((sum / sorted.length) * 10) / 10 : 0,
  };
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

async function waitForHttp200(url, timeoutMs = 25_000) {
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
  throw new Error(
    `Timed out waiting for ${url}: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
  );
}

function startViteServer(mode, port) {
  const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
  const args =
    mode === "preview"
      ? ["vite", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"]
      : ["vite", "--host", "127.0.0.1", "--port", String(port), "--strictPort"];
  const child = spawn(npxCmd, args, {
    cwd: ROOT_DIR,
    stdio: ["ignore", "pipe", "pipe"],
    detached: process.platform !== "win32",
  });

  let logs = "";
  const appendLog = (chunk) => {
    logs = (logs + chunk.toString()).slice(-12_000);
  };
  child.stdout?.on("data", appendLog);
  child.stderr?.on("data", appendLog);

  return {
    child,
    getLogs: () => logs,
  };
}

async function stopChildServer(child) {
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
        // Already exited
      }
    }
  };

  sendSignal("SIGTERM");
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      sendSignal("SIGKILL");
      resolve();
    }, 2500);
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
        if (fs.existsSync(candidate)) candidates.push(candidate);
      }
    }
  }
  return candidates;
}

async function launchBrowserByName(browserName) {
  if (browserName === "chromium") {
    const explicitPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
    if (explicitPath) {
      return chromium.launch({ headless: true, executablePath: explicitPath });
    }
    try {
      return await chromium.launch({ headless: true });
    } catch (primaryErr) {
      for (const executablePath of findCachedChromiumExecutables()) {
        try {
          return await chromium.launch({ headless: true, executablePath });
        } catch {
          // Try next cached executable
        }
      }
      throw primaryErr;
    }
  }
  if (browserName === "webkit") {
    return webkit.launch({ headless: true });
  }
  if (browserName === "firefox") {
    return firefox.launch({ headless: true });
  }
  throw new Error(`Unknown browser "${browserName}"`);
}

function isLocalUrl(urlString, localOrigins) {
  try {
    const parsed = new URL(urlString);
    if (localOrigins.has(parsed.origin)) return true;
    return parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  } catch {
    return false;
  }
}

function buildDefaultWorldStateFixture(overrides = {}) {
  const nowVal = Date.now();
  const nowIso = new Date(nowVal).toISOString();
  const expiryIso = new Date(nowVal + 4 * 3_600_000).toISOString();
  return {
    timestamp: nowIso,
    buildLabel: "matrix-deterministic",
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
        id: "matrix-fissure-1",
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
        id: "matrix-ostron",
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
  return buildDefaultWorldStateFixture({
    timestamp: new Date(nowVal).toISOString(),
    buildLabel: raw.buildLabel ?? "matrix-descendia-4mod",
    descendia: {
      ...raw.descendia,
      activation: new Date(nowVal - 2 * 3_600_000).toISOString(),
      expiry: new Date(nowVal + 4 * 86_400_000).toISOString(),
    },
  });
}

async function installDeterministicNetwork(context, localOrigins, networkStats, customWorldStatePayload) {
  const worldStatePayload = customWorldStatePayload ?? buildDefaultWorldStateFixture();

  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = req.url();
    if (
      url.startsWith("data:")
      || url.startsWith("blob:")
      || url.startsWith("about:")
      || isLocalUrl(url, localOrigins)
    ) {
      await route.continue();
      return;
    }

    networkStats.interceptedExternalRequests += 1;

    if (/^https?:\/\/api\.warframestat\.us\//i.test(url)) {
      if (/\/profile\//i.test(url)) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify({
            displayName: "MatrixTenno",
            masteryRank: 20,
            missions: [{ nodeKey: "EarthToVenusJunction", completes: 1 }],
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
      || /^https?:\/\/(?:cdn\.warframestat\.us|raw\.githubusercontent\.com|[^/]*\.wikia\.nocookie\.net)\//i.test(url)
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

function createRuntimeHygieneBucket() {
  return {
    consoleErrors: [],
    pageErrors: [],
    localHttpErrors: [],
    externalNetworkEscapes: [],
  };
}

function attachPageHygieneListeners(page, localOrigins, bucket) {
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      const locUrl = msg.location()?.url ?? "";
      bucket.consoleErrors.push(locUrl ? `${text} (${locUrl})` : text);
    }
  });
  page.on("pageerror", (err) => {
    bucket.pageErrors.push(err instanceof Error ? err.message : String(err));
  });
  page.on("response", (res) => {
    const url = res.url();
    if (res.status() >= 400 && isLocalUrl(url, localOrigins)) {
      bucket.localHttpErrors.push(`${res.status()} ${url}`);
    }
    if (
      !url.startsWith("data:")
      && !url.startsWith("blob:")
      && !url.startsWith("about:")
      && !isLocalUrl(url, localOrigins)
      && !res.fromServiceWorker()
    ) {
      const headers = res.headers();
      if (headers["access-control-allow-origin"] !== "*") {
        bucket.externalNetworkEscapes.push(url);
      }
    }
  });
  page.on("requestfailed", (req) => {
    const url = req.url();
    const reason = req.failure()?.errorText ?? "unknown";
    if (reason === "net::ERR_ABORTED" || reason.includes("NS_BINDING_ABORTED") || reason.includes("cancelled")) {
      return;
    }
    if (isLocalUrl(url, localOrigins)) {
      bucket.localHttpErrors.push(`FAILED ${url}: ${reason}`);
    }
  });
}

function snapshotHygieneCounts(bucket) {
  return {
    consoleErrors: bucket.consoleErrors.length,
    pageErrors: bucket.pageErrors.length,
    localHttpErrors: bucket.localHttpErrors.length,
    externalNetworkEscapes: bucket.externalNetworkEscapes.length,
  };
}

function assertNoNewHygieneErrors(bucket, baseline, contextLabel) {
  const newConsole = bucket.consoleErrors.slice(baseline.consoleErrors);
  const newPage = bucket.pageErrors.slice(baseline.pageErrors);
  const newHttp = bucket.localHttpErrors.slice(baseline.localHttpErrors);
  const newEscapes = bucket.externalNetworkEscapes.slice(baseline.externalNetworkEscapes);
  if (newConsole.length || newPage.length || newHttp.length || newEscapes.length) {
    throw new Error(
      `Runtime hygiene violation in ${contextLabel}: ${JSON.stringify({
        consoleErrors: newConsole,
        pageErrors: newPage,
        localHttpErrors: newHttp,
        externalNetworkEscapes: newEscapes,
      })}`,
    );
  }
}

async function auditRouteHealthAndWcag(page, routeDef, options = {}) {
  const strictZeroOverflow = options.strictZeroOverflow === true;
  const maxAllowedOverflow = strictZeroOverflow ? 0 : 1;

  await page.waitForFunction(
    ({ routeKey, pattern }) => {
      const main = document.querySelector("main");
      if (!main) return false;
      if (routeKey && main.getAttribute("data-active-route") !== routeKey) return false;
      const headings = Array.from(main.querySelectorAll("h1, h2"))
        .map((el) => el.textContent?.trim() ?? "")
        .filter(Boolean);
      if (headings.length === 0) return false;
      if (pattern) {
        const re = new RegExp(pattern.source, pattern.flags);
        if (!headings.some((h) => re.test(h))) return false;
      }
      return (main.innerText?.trim().length ?? 0) > 40;
    },
    {
      routeKey: routeDef.routeKey,
      pattern: routeDef.heading ? { source: routeDef.heading.source, flags: routeDef.heading.flags } : null,
    },
    { timeout: DEFAULT_TIMEOUT_MS },
  );

  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

  const audit = await page.evaluate(() => {
    const isElementRendered = (el) => {
      if (!el || el.closest('[aria-hidden="true"], [hidden]')) return false;
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const resolveLabelledBy = (el) => {
      const raw = el.getAttribute("aria-labelledby");
      if (!raw) return "";
      return raw
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
        .filter(Boolean)
        .join(" ");
    };

    const accessibleNameOf = (el) => {
      const byRef = resolveLabelledBy(el);
      if (byRef) return byRef;
      const ariaLabel = el.getAttribute("aria-label")?.trim();
      if (ariaLabel) return ariaLabel;
      if ("labels" in el && el.labels && el.labels.length > 0) {
        const labelText = Array.from(el.labels)
          .map((lbl) => lbl.textContent?.trim() ?? "")
          .filter(Boolean)
          .join(" ");
        if (labelText) return labelText;
      }
      if (el.tagName === "BUTTON") {
        const text = el.textContent?.replace(/\s+/g, " ").trim() ?? "";
        if (text) return text;
        const imgAlt = Array.from(el.querySelectorAll("img[alt]"))
          .map((img) => img.getAttribute("alt")?.trim() ?? "")
          .filter(Boolean)
          .join(" ");
        if (imgAlt) return imgAlt;
      }
      if (el.tagName === "INPUT") {
        const type = (el.getAttribute("type") ?? "text").toLowerCase();
        if (type === "button" || type === "submit" || type === "reset") {
          const val = el.getAttribute("value")?.trim();
          if (val) return val;
        }
      }
      const title = el.getAttribute("title")?.trim();
      if (title) return title;
      return "";
    };

    const mainCount = document.querySelectorAll("main").length;
    const main = document.querySelector("main");
    const headings = Array.from(main ? main.querySelectorAll("h1, h2") : [])
      .map((el) => el.textContent?.trim() ?? "")
      .filter(Boolean);
    const overflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);

    const unlabeledControls = [];
    const controls = document.querySelectorAll('button, input:not([type="hidden"]), select');
    for (const el of controls) {
      if (!isElementRendered(el)) continue;
      if (!accessibleNameOf(el)) {
        unlabeledControls.push(
          `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.className && typeof el.className === "string" ? `.${el.className.trim().split(/\s+/).slice(0, 2).join(".")}` : ""}`,
        );
      }
    }

    const invalidDialogs = [];
    const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
    for (const dlg of dialogs) {
      if (!isElementRendered(dlg)) continue;
      const ariaModal = dlg.getAttribute("aria-modal");
      const name = resolveLabelledBy(dlg) || (dlg.getAttribute("aria-label")?.trim() ?? "");
      if (ariaModal !== "true" || !name) {
        invalidDialogs.push({
          role: dlg.getAttribute("role"),
          ariaModal,
          name,
          id: dlg.id || null,
        });
      }
    }

    return {
      mainCount,
      headings,
      overflowX,
      unlabeledControls,
      invalidDialogs,
    };
  });

  if (audit.mainCount !== 1) {
    throw new Error(`Expected exactly 1 <main> landmark on ${routeDef.hash}, found ${audit.mainCount}`);
  }
  if (audit.overflowX > maxAllowedOverflow) {
    throw new Error(
      `Horizontal overflow on ${routeDef.hash}: overflowX=${audit.overflowX}px (limit ${maxAllowedOverflow}px)`,
    );
  }
  if (audit.unlabeledControls.length > 0) {
    throw new Error(
      `Unlabeled interactive control(s) on ${routeDef.hash}: ${audit.unlabeledControls.slice(0, 8).join(", ")}`,
    );
  }
  if (audit.invalidDialogs.length > 0) {
    throw new Error(
      `Dialog ARIA violation on ${routeDef.hash}: ${JSON.stringify(audit.invalidDialogs)}`,
    );
  }

  return audit;
}

function buildExpectedCases(opts) {
  const cases = [];

  for (const browser of opts.browsers) {
    const viewports =
      browser === "firefox"
        ? [{ id: "1440x900", width: 1440, height: 900, mobile: false }]
        : [
            { id: "1440x900", width: 1440, height: 900, mobile: false },
            { id: "390x844", width: 390, height: 844, mobile: true },
          ];

    for (const vp of viewports) {
      for (const theme of ["dark", "light"]) {
        for (const route of FULL_ROUTE_MATRIX) {
          cases.push({
            id: `route_wcag:${route.slug}:${vp.id}:${browser}:${theme}:render_overflow_and_wcag`,
            kind: "route_wcag",
            browser,
            viewport: vp,
            theme,
            route,
          });
        }

        cases.push({
          id: `descendia:world-state:${vp.id}:${browser}:${theme}:ws_desc_detail_4mod`,
          kind: "descendia_4mod",
          browser,
          viewport: vp,
          theme,
        });

        cases.push({
          id: `codex:codex:${vp.id}:${browser}:${theme}:u42_u43_dossier_specialist_and_bulk_goals`,
          kind: "unified_codex_acceptance",
          browser,
          viewport: vp,
          theme,
        });
      }
    }

    if (browser === "chromium" || browser === "webkit") {
      for (const theme of ["dark", "light"]) {
        cases.push({
          id: `shell:dashboard:390x844:${browser}:${theme}:mobile_bottom_5_tabs_touch`,
          kind: "mobile_touch_tabs",
          browser,
          viewport: { id: "390x844", width: 390, height: 844, mobile: true },
          theme,
        });
        cases.push({
          id: `starchart:star-chart:1440x900:${browser}:${theme}:fornax_inspector_and_labels`,
          kind: "fornax_inspector",
          browser,
          viewport: { id: "1440x900", width: 1440, height: 900, mobile: false },
          theme,
        });
      }

      cases.push({
        id: `shell:build-planner:1440x900:${browser}:dark:hash_aliases_and_shared_build_u1`,
        kind: "aliases_and_shared_build",
        browser,
        viewport: { id: "1440x900", width: 1440, height: 900, mobile: false },
        theme: "dark",
      });
      cases.push({
        id: `goals:goals:1440x900:${browser}:dark:shared_shortage_priority_and_stock`,
        kind: "goals_shared_shortage",
        browser,
        viewport: { id: "1440x900", width: 1440, height: 900, mobile: false },
        theme: "dark",
      });
      cases.push({
        id: `solvers:portau-solver:1440x900:${browser}:dark:keyboard_play_joker_and_undo`,
        kind: "portau_keyboard",
        browser,
        viewport: { id: "1440x900", width: 1440, height: 900, mobile: false },
        theme: "dark",
      });
      cases.push({
        id: `solvers:komi-solver:1440x900:${browser}:dark:keyboard_arrows_and_recommended_move`,
        kind: "komi_keyboard",
        browser,
        viewport: { id: "1440x900", width: 1440, height: 900, mobile: false },
        theme: "dark",
      });
      cases.push({
        id: `syndicates:syndicates:1440x900:${browser}:dark:spoiler_veil_modal_filters_and_escape`,
        kind: "syndicates_prereqs",
        browser,
        viewport: { id: "1440x900", width: 1440, height: 900, mobile: false },
        theme: "dark",
      });
      cases.push({
        id: `account:account-profile:1440x900:${browser}:dark:import_polarity_handoff_and_handbook_restore`,
        kind: "account_import_and_handbook",
        browser,
        viewport: { id: "1440x900", width: 1440, height: 900, mobile: false },
        theme: "dark",
      });
      cases.push({
        id: `veteran:world-state:1440x900:${browser}:dark:session_plan_nightwave_and_sp_calendar`,
        kind: "veteran_additions",
        browser,
        viewport: { id: "1440x900", width: 1440, height: 900, mobile: false },
        theme: "dark",
      });
    }
  }

  if (opts.browsers.includes("chromium")) {
    for (const width of RESPONSIVE_WIDTHS) {
      const vpId = `${width}x900`;
      for (const route of FULL_ROUTE_MATRIX) {
        cases.push({
          id: `responsive:${route.slug}:${vpId}:chromium:dark:reflow_and_wcag`,
          kind: "responsive_reflow",
          browser: "chromium",
          viewport: { id: vpId, width, height: 900, mobile: width < 768 },
          theme: "dark",
          route,
        });
      }
    }

    cases.push({
      id: "purity:dashboard:1440x900:chromium:dark:prod_excludes_dev_dashboard",
      kind: "prod_purity",
      browser: "chromium",
      viewport: { id: "1440x900", width: 1440, height: 900, mobile: false },
      theme: "dark",
    });

    if (opts.includeDevDashboard) {
      cases.push({
        id: "devqa:dashboard:1440x900:chromium:dark:dev_server_opens_qa_dashboard",
        kind: "dev_dashboard",
        browser: "chromium",
        viewport: { id: "1440x900", width: 1440, height: 900, mobile: false },
        theme: "dark",
      });
    }

    cases.push({
      id: "perf:inventory:1440x900:chromium:dark:30_run_desktop_benchmark",
      kind: "perf_desktop_30",
      browser: "chromium",
      viewport: { id: "1440x900", width: 1440, height: 900, mobile: false },
      theme: "dark",
    });

    cases.push({
      id: "perf:inventory:390x844:chromium:dark:30_run_mobile_benchmark",
      kind: "perf_mobile_30",
      browser: "chromium",
      viewport: { id: "390x844", width: 390, height: 844, mobile: true },
      theme: "dark",
    });

    cases.push({
      id: "perf:cwv:1440x900:chromium:dark:30_run_cwv_input_and_worker_benchmark",
      kind: "perf_cwv_and_worker_30",
      browser: "chromium",
      viewport: { id: "1440x900", width: 1440, height: 900, mobile: false },
      theme: "dark",
    });
  }

  const seen = new Set();
  for (const c of cases) {
    if (seen.has(c.id)) {
      throw new Error(`Duplicate expected case ID generated: ${c.id}`);
    }
    seen.add(c.id);
  }

  return cases;
}

async function saveDeterministicScreenshot(page, screenshotsDir, fileName, recordedList) {
  fs.mkdirSync(screenshotsDir, { recursive: true });
  const targetPath = path.join(screenshotsDir, fileName);
  await page.screenshot({ path: targetPath, animations: "disabled" });
  recordedList.push(targetPath);
  return targetPath;
}

async function runDescendia4ModJourney(browserInstance, baseUrl, localOrigins, networkStats, spec, screenshotsDir, screenshots) {
  const ctx = await browserInstance.newContext({
    viewport: { width: spec.viewport.width, height: spec.viewport.height },
    ...(spec.viewport.mobile ? { hasTouch: true, isMobile: true } : {}),
  });
  const hygiene = createRuntimeHygieneBucket();
  await installDeterministicNetwork(ctx, localOrigins, networkStats, loadFreshDescendia4ModPayload());
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachPageHygieneListeners(page, localOrigins, hygiene);

    await page.goto(`${baseUrl}#/world-state?tab=descendia&floor=10`, { waitUntil: "domcontentloaded" });
    await page.evaluate((t) => document.documentElement.classList.toggle("theme-light", t === "light"), spec.theme);
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX[1]);

    const revealBtn = page.getByRole("button", { name: /Reveal Descendia rotation/i });
    await revealBtn.waitFor({ state: "visible", timeout: 10_000 });
    if (spec.viewport.mobile) await revealBtn.tap();
    else await revealBtn.click();

    await page.waitForFunction(
      () => document.querySelectorAll("[data-descendia-floor]").length === 21,
      undefined,
      { timeout: DEFAULT_TIMEOUT_MS },
    );

    const floorCheck = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll("[data-descendia-floor]"));
      const indices = rows.map((el) => Number(el.getAttribute("data-descendia-floor")));
      const text7 = document.querySelector('[data-descendia-floor="7"]')?.textContent ?? "";
      const text14 = document.querySelector('[data-descendia-floor="14"]')?.textContent ?? "";
      const text21 = document.querySelector('[data-descendia-floor="21"]')?.textContent ?? "";
      return { indices, text7, text14, text21 };
    });

    const expectedOrder = Array.from({ length: 21 }, (_, idx) => idx + 1);
    if (JSON.stringify(floorCheck.indices) !== JSON.stringify(expectedOrder)) {
      throw new Error(`Descendia floor order mismatch: [${floorCheck.indices.join(",")}]`);
    }
    if (!/Marie Leroux/i.test(floorCheck.text7) || /\bWisp\b/.test(floorCheck.text7)) {
      throw new Error(`Infernum 7 label regression: ${floorCheck.text7.slice(0, 160)}`);
    }
    if (!/Lyon Allard/i.test(floorCheck.text14) || /\bHarrow\b/.test(floorCheck.text14)) {
      throw new Error(`Infernum 14 label regression: ${floorCheck.text14.slice(0, 160)}`);
    }
    if (!/Roathe/i.test(floorCheck.text21) || /\bDevil\b/.test(floorCheck.text21)) {
      throw new Error(`Infernum 21 label regression: ${floorCheck.text21.slice(0, 160)}`);
    }

    const floor10Row = page.locator('[data-descendia-floor="10"]');
    const floor10ExpandBtn = floor10Row.locator("button[aria-expanded]");
    if ((await floor10ExpandBtn.getAttribute("aria-expanded")) !== "true") {
      if (spec.viewport.mobile) await floor10ExpandBtn.tap();
      else await floor10ExpandBtn.click();
    }

    await page.waitForFunction(
      () => document.querySelectorAll('[data-descendia-floor="10"] [data-descendia-modifier-id]').length === 4,
      undefined,
      { timeout: 10_000 },
    );

    const modifiers = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-descendia-floor="10"] [data-descendia-modifier-id]')).map((el) => ({
        id: el.getAttribute("data-descendia-modifier-id") ?? "",
        desc: el.querySelector("p")?.textContent?.trim() ?? "",
      })),
    );
    if (new Set(modifiers.map((m) => m.id).filter(Boolean)).size !== 4 || modifiers.some((m) => m.desc.length < 15)) {
      throw new Error(`Infernum 10 4-modifier detail incomplete: ${JSON.stringify(modifiers)}`);
    }

    if (spec.browser === "chromium") {
      const vpPrefix = spec.viewport.mobile ? "mobile" : "desktop";
      await saveDeterministicScreenshot(
        page,
        screenshotsDir,
        `descendia-floor10-4mod-${vpPrefix}-${spec.theme}.png`,
        screenshots,
      );
    }

    const rewardLink = floor10Row.locator('a[href^="#search-detail"]').first();
    await rewardLink.scrollIntoViewIfNeeded();
    if (spec.viewport.mobile) await rewardLink.tap();
    else await rewardLink.click();

    const codexDialog = page.locator('[role="dialog"][aria-labelledby="search-detail-title"]');
    await codexDialog.waitFor({ state: "visible", timeout: 10_000 });
    await page.keyboard.press("Escape");
    await codexDialog.waitFor({ state: "detached", timeout: 5_000 });

    await page.waitForFunction(
      () => document.querySelector('[data-descendia-floor="10"] button[aria-expanded]')?.getAttribute("aria-expanded") === "true"
        && document.querySelectorAll('[data-descendia-floor="10"] [data-descendia-modifier-id]').length === 4,
      undefined,
      { timeout: 5_000 },
    );

    const spBtn = page.getByRole("button", { name: /Steel Path \(Lv 165–186\)/i });
    if (spec.viewport.mobile) await spBtn.tap();
    else await spBtn.click();
    await page.waitForFunction(() => document.querySelector('[data-descendia-difficulty="sp"]') !== null);

    const marieBox = page.getByRole("checkbox", { name: /Marie's Sanctuary · Floor 7/i });
    if (spec.viewport.mobile) await marieBox.tap();
    else await marieBox.click();
    await page.waitForFunction(() => {
      const box = Array.from(document.querySelectorAll('[role="checkbox"]')).find((el) =>
        /Marie's Sanctuary · Floor 7/i.test(el.textContent ?? ""),
      );
      return box?.getAttribute("aria-checked") === "true";
    });

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.evaluate((t) => document.documentElement.classList.toggle("theme-light", t === "light"), spec.theme);
    await page.waitForFunction(
      () => {
        const root = document.querySelector('[data-descendia-difficulty="sp"]');
        const box = Array.from(document.querySelectorAll('[role="checkbox"]')).find((el) =>
          /Marie's Sanctuary · Floor 7/i.test(el.textContent ?? ""),
        );
        return Boolean(root) && box?.getAttribute("aria-checked") === "true";
      },
      undefined,
      { timeout: DEFAULT_TIMEOUT_MS },
    );

    assertNoNewHygieneErrors(hygiene, { consoleErrors: 0, pageErrors: 0, localHttpErrors: 0, externalNetworkEscapes: 0 }, spec.id);
    return { modifiers: modifiers.map((m) => m.id), persistedReload: true };
  } finally {
    await ctx.close();
  }
}

async function runMobileTouchTabsCase(browserInstance, baseUrl, localOrigins, networkStats, spec) {
  const ctx = await browserInstance.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const hygiene = createRuntimeHygieneBucket();
  await installDeterministicNetwork(ctx, localOrigins, networkStats);
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachPageHygieneListeners(page, localOrigins, hygiene);

    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.evaluate((t) => document.documentElement.classList.toggle("theme-light", t === "light"), spec.theme);
    const bottomNav = page.locator('nav[aria-label="Mobile navigation"]');
    await bottomNav.waitFor({ state: "visible", timeout: 10_000 });

    const tabs = [
      { label: "Codex", routeDef: FULL_ROUTE_MATRIX.find((r) => r.slug === "codex") },
      { label: "Farm", routeDef: FULL_ROUTE_MATRIX.find((r) => r.slug === "farming") },
      { label: "Star Chart", routeDef: FULL_ROUTE_MATRIX.find((r) => r.slug === "star-chart") },
      { label: "Today", routeDef: FULL_ROUTE_MATRIX.find((r) => r.slug === "dashboard") },
    ];

    for (const tab of tabs) {
      const btn = bottomNav.getByRole("button", { name: new RegExp(`^${escapeRegExp(tab.label)}$`, "i") });
      const box = await btn.boundingBox();
      if (!box || box.height < 44 || box.width < 44) {
        throw new Error(`Mobile bottom tab "${tab.label}" hit target below 44x44 CSS px: ${JSON.stringify(box)}`);
      }
      await btn.tap();
      await auditRouteHealthAndWcag(page, tab.routeDef);
    }

    const moreBtn = bottomNav.getByRole("button", { name: /^More$/i });
    const moreBox = await moreBtn.boundingBox();
    if (!moreBox || moreBox.height < 44 || moreBox.width < 44) {
      throw new Error(`Mobile "More" tab hit target below 44x44 CSS px: ${JSON.stringify(moreBox)}`);
    }
    await moreBtn.tap();
    const sheet = page.locator('[role="dialog"][aria-labelledby="mobile-more-sheet-title"]');
    await sheet.waitFor({ state: "visible", timeout: 5_000 });

    const portauBtn = sheet.getByRole("button", { name: /^Portau Solver/i }).first();
    await portauBtn.scrollIntoViewIfNeeded();
    await portauBtn.tap();
    await sheet.waitFor({ state: "detached", timeout: 5_000 });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "portau-solver"));

    assertNoNewHygieneErrors(hygiene, { consoleErrors: 0, pageErrors: 0, localHttpErrors: 0, externalNetworkEscapes: 0 }, spec.id);
    return { tappedTabs: 5, navigatedViaMoreSheet: "portau-solver" };
  } finally {
    await ctx.close();
  }
}

async function runFornaxInspectorCase(browserInstance, baseUrl, localOrigins, networkStats, spec, screenshotsDir, screenshots) {
  const ctx = await browserInstance.newContext({ viewport: { width: 1440, height: 900 } });
  const hygiene = createRuntimeHygieneBucket();
  await installDeterministicNetwork(ctx, localOrigins, networkStats);
  try {
    await ctx.addInitScript(() => {
      window.localStorage.setItem(
        "tnh.farmingPlanner.preferences.v1",
        JSON.stringify({ spoilerProtection: false, accessibilityMode: "prioritize-accessible" }),
      );
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachPageHygieneListeners(page, localOrigins, hygiene);

    await page.goto(`${baseUrl}#/star-chart`, { waitUntil: "domcontentloaded" });
    await page.evaluate((t) => document.documentElement.classList.toggle("theme-light", t === "light"), spec.theme);
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "star-chart"));

    await page.locator('button[title="Open the Tau System map"]').click();
    const fornaxPlanet = page.locator('main svg [aria-label="Select Fornax"]').first();
    await fornaxPlanet.waitFor({ state: "visible", timeout: 10_000 });
    await fornaxPlanet.dispatchEvent("click");

    await page.waitForFunction(
      () => document.querySelectorAll('.wf-starchart-label[data-label-kind="node"][data-planet-id="region:tau_fornax"]').length >= 4,
      undefined,
      { timeout: 10_000 },
    );
    await page.waitForTimeout(450);

    await page.locator('main svg [aria-label*="Survival on Fornax"]').first().dispatchEvent("click");
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll("main button")).some((b) => /^All\s*\(\d+\)$/.test((b.textContent ?? "").trim())),
      undefined,
      { timeout: 10_000 },
    );

    const metrics = await page.evaluate(() => {
      const mapRoot = document.querySelector("main svg")?.parentElement?.parentElement;
      const mapBox = mapRoot?.getBoundingClientRect() ?? null;
      const labels = Array.from(
        document.querySelectorAll('.wf-starchart-label[data-label-kind="node"][data-planet-id="region:tau_fornax"]'),
      )
        .filter((el) => parseFloat(getComputedStyle(el).opacity || "0") > 0.3)
        .map((el) => el.textContent?.trim() ?? "")
        .filter(Boolean);
      const allBtn = Array.from(document.querySelectorAll("main button")).find((b) =>
        /^All\s*\(\d+\)$/.test((b.textContent ?? "").trim()),
      );
      const match = (allBtn?.textContent ?? "").match(/\((\d+)\)/);
      const allCount = match ? Number(match[1]) : 0;
      const inspectorBox = allBtn?.closest("div.pointer-events-auto")?.getBoundingClientRect() ?? null;
      return {
        labelCount: labels.length,
        allCount,
        mapBox: mapBox ? { y: mapBox.y, height: mapBox.height } : null,
        inspectorBox: inspectorBox ? { y: inspectorBox.y, height: inspectorBox.height } : null,
      };
    });

    if (metrics.labelCount === 0) {
      throw new Error("Expected Fornax .wf-starchart-label node labels on canvas");
    }
    if (metrics.allCount <= 0) {
      throw new Error(`Expected Fornax All tab count > 0, got ${metrics.allCount}`);
    }
    if (!metrics.mapBox || !metrics.inspectorBox) {
      throw new Error(`Missing Fornax map/inspector box: ${JSON.stringify(metrics)}`);
    }
    if (metrics.inspectorBox.y + metrics.inspectorBox.height > metrics.mapBox.y + metrics.mapBox.height + 4) {
      throw new Error(
        `Fornax inspector overflows map container: ${Math.round(metrics.inspectorBox.y + metrics.inspectorBox.height)} > ${Math.round(metrics.mapBox.y + metrics.mapBox.height + 4)}`,
      );
    }

    if (spec.browser === "chromium") {
      await saveDeterministicScreenshot(
        page,
        screenshotsDir,
        `starchart-fornax-inspector-${spec.theme}.png`,
        screenshots,
      );
    }

    assertNoNewHygieneErrors(hygiene, { consoleErrors: 0, pageErrors: 0, localHttpErrors: 0, externalNetworkEscapes: 0 }, spec.id);
    return { labelCount: metrics.labelCount, allTabCount: metrics.allCount };
  } finally {
    await ctx.close();
  }
}

async function runAliasesAndSharedBuildCase(browserInstance, baseUrl, localOrigins, networkStats, spec) {
  const ctx = await browserInstance.newContext({ viewport: { width: 1440, height: 900 } });
  const hygiene = createRuntimeHygieneBucket();
  await installDeterministicNetwork(ctx, localOrigins, networkStats);
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachPageHygieneListeners(page, localOrigins, hygiene);

    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX[0]);
    for (const alias of NON_CANONICAL_HASH_ALIASES) {
      await page.evaluate((h) => { window.location.hash = h; }, alias.aliasHash);
      await auditRouteHealthAndWcag(page, {
        hash: alias.aliasHash,
        routeKey: alias.routeKey,
        heading: alias.heading,
      });
    }

    const sharedCode = buildUncompressedSharedBuildCode({
      v: 1,
      w: "/Lotus/Weapons/Tenno/Rifle/BratonPrime",
      a: 0,
      c: true,
      e: false,
      sp: ["madurai", "naramon", "", "", "", "", "", ""],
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
      el: 145,
      spMode: true,
      obj: "burst",
    });

    const sharedPage = await ctx.newPage();
    sharedPage.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachPageHygieneListeners(sharedPage, localOrigins, hygiene);

    await sharedPage.goto(`${baseUrl}?cb=1#/build-planner?b=${encodeURIComponent(sharedCode)}`, { waitUntil: "domcontentloaded" });
    await auditRouteHealthAndWcag(sharedPage, FULL_ROUTE_MATRIX.find((r) => r.slug === "build-planner"));
    await sharedPage.waitForFunction(
      () => {
        const text = document.querySelector("main")?.textContent ?? "";
        return /Braton Prime/i.test(text) && /Serration/i.test(text) && /Split Chamber/i.test(text);
      },
      undefined,
      { timeout: DEFAULT_TIMEOUT_MS },
    );

    const invalidPage = await ctx.newPage();
    invalidPage.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachPageHygieneListeners(invalidPage, localOrigins, hygiene);

    await invalidPage.goto(`${baseUrl}?cb=2#/build-planner?b=u1.%%%invalid%%%`, { waitUntil: "domcontentloaded" });
    await auditRouteHealthAndWcag(invalidPage, FULL_ROUTE_MATRIX.find((r) => r.slug === "build-planner"));

    assertNoNewHygieneErrors(hygiene, { consoleErrors: 0, pageErrors: 0, localHttpErrors: 0, externalNetworkEscapes: 0 }, spec.id);
    return { aliasesVerified: NON_CANONICAL_HASH_ALIASES.length, sharedBuildHydrated: true };
  } finally {
    await ctx.close();
  }
}

async function runGoalsSharedShortageJourney(browserInstance, baseUrl, localOrigins, networkStats, spec) {
  const ctx = await browserInstance.newContext({ viewport: { width: 1440, height: 900 } });
  const hygiene = createRuntimeHygieneBucket();
  await installDeterministicNetwork(ctx, localOrigins, networkStats);
  try {
    const nowIso = new Date().toISOString();
    const seededState = {
      state: {
        state: {
          meta: { schemaVersion: 2, createdAtIso: nowIso, updatedAtIso: nowIso },
          player: { platform: "PC", displayName: "ShortageTenno", masteryRank: 12 },
          ui: { activePage: "goals" },
          prereqs: { completed: {} },
          inventory: {
            credits: 500_000,
            platinum: 0,
            counts: {
              "items:/Lotus/Types/Items/MiscItems/OrokinCell": 4,
              "items:/Lotus/Types/Items/MiscItems/Circuits": 2_000,
              "items:/Lotus/Types/Items/MiscItems/Rubedo": 2_000,
              "items:/Lotus/Types/Items/MiscItems/Salvage": 2_000,
              "items:/Lotus/Types/Recipes/Weapons/TennoDoubleBarrelShotgunBlueprint": 1,
              "items:/Lotus/Types/Items/MiscItems/Neurode": 10,
              "items:/Lotus/Types/Items/MiscItems/PolymerBundle": 2_000,
              "items:/Lotus/Weapons/Tenno/Pistol/Pistol": 1,
              "items:/Lotus/Types/Recipes/Weapons/BoltoBlueprint": 1,
            },
          },
          syndicates: [],
          goals: [
            {
              id: "goal-tigris-3oc",
              type: "item",
              catalogId: "items:/Lotus/Weapons/Tenno/LongGuns/DoubleBarrelShotgun/TennoDoubleBarrelShotgun",
              qty: 1,
              isActive: true,
              priority: 2,
              createdAtIso: nowIso,
              updatedAtIso: nowIso,
            },
            {
              id: "goal-bolto-2oc",
              type: "item",
              catalogId: "items:/Lotus/Weapons/Tenno/Pistol/CrossBow",
              qty: 1,
              isActive: true,
              priority: 1,
              createdAtIso: nowIso,
              updatedAtIso: nowIso,
            },
          ],
          mastery: { xpByItem: {}, mastered: {}, overLevelMastered: {} },
          missions: { completesByTag: {}, nodeCompleted: {}, steelPathNodeCompleted: {} },
          challenges: { progress: {}, completed: {} },
          intrinsics: { railjack: {}, duviri: {} },
          worldState: { doneWorldStateActivityInstances: [], hiddenWorldStateCategories: [] },
        },
      },
      version: 9,
    };

    await ctx.addInitScript((payload) => {
      if (!window.sessionStorage.getItem("__goals_seeded")) {
        window.localStorage.setItem("wf_tracker_state_v3", JSON.stringify(payload));
        window.sessionStorage.setItem("__goals_seeded", "1");
      }
    }, seededState);

    const page = await ctx.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachPageHygieneListeners(page, localOrigins, hygiene);

    await page.goto(`${baseUrl}#/goals`, { waitUntil: "domcontentloaded" });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "goals"));

    const readGoalStatuses = () =>
      page.evaluate(() => {
        const cards = Array.from(document.querySelectorAll("main div.rounded-2xl.border"));
        const statusFor = (name) => {
          const card = cards.find((el) =>
            Array.from(el.querySelectorAll("button, span")).some((n) => n.textContent?.trim() === name),
          );
          if (!card) return null;
          if (/Ready/.test(card.textContent ?? "")) return "Ready";
          if (/Needs materials/.test(card.textContent ?? "")) return "Needs materials";
          return card.textContent?.slice(0, 80) ?? "unknown";
        };
        return { tigris: statusFor("Tigris"), bolto: statusFor("Bolto") };
      });

    const initialStatuses = await readGoalStatuses();
    if (initialStatuses.tigris !== "Ready" || initialStatuses.bolto !== "Needs materials") {
      throw new Error(`Expected Tigris=Ready and Bolto=Needs materials with 4/5 Orokin Cells, got ${JSON.stringify(initialStatuses)}`);
    }

    await page.evaluate(() => { window.location.hash = "#/farming"; });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "farming"));
    await page.getByRole("button", { name: /^Targeted Farming$/i }).first().click();

    const readOrokinShortageOnFarming = () =>
      page.evaluate(() => {
        const cards = Array.from(document.querySelectorAll("main div.rounded-xl.border"));
        const row = cards.find((el) => /Orokin Cell/i.test(el.textContent ?? "") && /\d+\s+remaining/i.test(el.textContent ?? ""));
        if (!row) return 0;
        const m = (row.textContent ?? "").match(/(\d+)\s+remaining/i);
        return m ? Number(m[1]) : -1;
      });

    const shortageBeforeReorder = await readOrokinShortageOnFarming();
    if (shortageBeforeReorder !== 1) {
      throw new Error(`Expected total unmet Orokin Cell shortage = 1 before reorder, got ${shortageBeforeReorder}`);
    }

    await page.evaluate(() => { window.location.hash = "#/goals"; });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "goals"));
    await page.getByRole("button", { name: "Move Bolto up in priority" }).click();

    await page.waitForFunction(() => {
      const cards = Array.from(document.querySelectorAll("main div.rounded-2xl.border"));
      const bolto = cards.find((el) => (el.textContent ?? "").includes("Bolto"));
      const tigris = cards.find((el) => (el.textContent ?? "").includes("Tigris"));
      return /Ready/.test(bolto?.textContent ?? "") && /Needs materials/.test(tigris?.textContent ?? "");
    });

    await page.evaluate(() => { window.location.hash = "#/farming"; });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "farming"));
    await page.getByRole("button", { name: /^Targeted Farming$/i }).first().click();

    const shortageAfterReorder = await readOrokinShortageOnFarming();
    if (shortageAfterReorder !== 1) {
      throw new Error(`Expected total unmet Orokin Cell shortage to stay 1 after priority swap, got ${shortageAfterReorder}`);
    }

    const orokinEditBtn = page
      .locator("main div.rounded-xl.border")
      .filter({ hasText: /Orokin Cell/i })
      .locator('button[title="Click to update your count"]')
      .first();
    await orokinEditBtn.click();
    const countInput = page.locator('input[aria-label="Owned item count"]').first();
    await countInput.waitFor({ state: "visible", timeout: 5_000 });
    await countInput.fill("5");
    await countInput.press("Enter");

    await page.waitForFunction(() => {
      const cards = Array.from(document.querySelectorAll("main div.rounded-xl.border"));
      return !cards.some((el) => /Orokin Cell/i.test(el.textContent ?? "") && /\d+\s+remaining/i.test(el.textContent ?? ""));
    });

    await page.evaluate(() => { window.location.hash = "#/goals"; });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "goals"));
    const clearedStatuses = await readGoalStatuses();
    if (clearedStatuses.tigris !== "Ready" || clearedStatuses.bolto !== "Ready") {
      throw new Error(`Expected both Tigris and Bolto to be Ready at 5 Orokin Cells, got ${JSON.stringify(clearedStatuses)}`);
    }

    const removeButtons = page.locator("main button").filter({ hasText: /^Remove$/ });
    await removeButtons.first().click();
    const undoBannerBtn = page.getByRole("button", { name: /^Undo$/ });
    await undoBannerBtn.waitFor({ state: "visible", timeout: 5_000 });
    await undoBannerBtn.click();

    await page.evaluate(() => { window.location.hash = "#/inventory"; });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "inventory"));
    const invSearch = page.locator('input[aria-label="Search inventory items"]');
    await invSearch.fill("Orokin Cell");
    await page.waitForTimeout(250);
    await page.evaluate(() => {
      const raw = window.localStorage.getItem("wf_tracker_state_v3");
      if (!raw) return;
      const parsed = JSON.parse(raw);
      parsed.state.state.inventory.counts["items:/Lotus/Types/Items/MiscItems/OrokinCell"] = 4;
      window.localStorage.setItem("wf_tracker_state_v3", JSON.stringify(parsed));
    });

    await page.goto(`${baseUrl}?cb=2#/farming`, { waitUntil: "domcontentloaded" });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "farming"));
    await page.getByRole("button", { name: /^Targeted Farming$/i }).first().click();
    const shortageAfterReload = await readOrokinShortageOnFarming();
    if (shortageAfterReload !== 1) {
      throw new Error(`Expected unmet Orokin Cell shortage = 1 after decrement & reload, got ${shortageAfterReload}`);
    }

    assertNoNewHygieneErrors(hygiene, { consoleErrors: 0, pageErrors: 0, localHttpErrors: 0, externalNetworkEscapes: 0 }, spec.id);
    return {
      shortageBeforeReorder,
      shortageAfterReorder,
      clearedAtFive: true,
      undoGoalVerified: true,
      shortageAfterReload,
    };
  } finally {
    await ctx.close();
  }
}

async function runPortauKeyboardCase(browserInstance, baseUrl, localOrigins, networkStats, spec, screenshotsDir, screenshots) {
  const ctx = await browserInstance.newContext({ viewport: { width: 1440, height: 900 } });
  const hygiene = createRuntimeHygieneBucket();
  await installDeterministicNetwork(ctx, localOrigins, networkStats);
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachPageHygieneListeners(page, localOrigins, hygiene);

    await page.goto(`${baseUrl}#/portau-solver`, { waitUntil: "domcontentloaded" });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "portau-solver"));

    const youCards = ["Joker", "7", "8", "9"];
    for (let i = 0; i < youCards.length; i += 1) {
      await page.locator(`select[aria-label^="Your card ${i + 1};"]`).selectOption(youCards[i]);
    }
    const houseCards = ["2", "3", "4", "5"];
    for (let i = 0; i < houseCards.length; i += 1) {
      await page.locator(`select[aria-label^="House card ${i + 1};"]`).selectOption(houseCards[i]);
    }

    const selectJokerBtn = page.locator('button[aria-label="Select Your card 1 (Joker) to play or trade"]');
    await selectJokerBtn.focus();
    await page.keyboard.press("Enter");
    if ((await selectJokerBtn.getAttribute("aria-pressed")) !== "true") {
      throw new Error("Expected Joker hand card to become selected via keyboard Enter");
    }

    const playJokerOn7Btn = page.locator('.portau-board-rail button[aria-label^="Play Joker on 7 for +"]');
    await playJokerOn7Btn.waitFor({ state: "visible", timeout: 5_000 });
    await playJokerOn7Btn.focus();
    await page.keyboard.press("Enter");

    const scoreAfterJoker = await page.locator('input[aria-label="Your score"]').inputValue();
    if (Number(scoreAfterJoker) <= 0) {
      throw new Error(`Expected positive score after playing Joker on 7, got "${scoreAfterJoker}"`);
    }
    const turnTextAfterJoker = (await page.locator(".portau-turn-toggle").textContent()) ?? "";
    if (!/HOUSE TURN/i.test(turnTextAfterJoker)) {
      throw new Error(`Expected HOUSE TURN after playing Joker, got "${turnTextAfterJoker}"`);
    }

    if (spec.browser === "chromium") {
      await saveDeterministicScreenshot(page, screenshotsDir, "portau-solver-joker-played.png", screenshots);
    }

    const undoBtn = page.getByRole("button", { name: /^Undo$/ });
    await undoBtn.focus();
    await page.keyboard.press("Enter");

    const scoreAfterUndo = await page.locator('input[aria-label="Your score"]').inputValue();
    const turnAfterUndo = (await page.locator(".portau-turn-toggle").textContent()) ?? "";
    if (scoreAfterUndo !== "0" || !/YOUR TURN/i.test(turnAfterUndo)) {
      throw new Error(`Expected score=0 and YOUR TURN after Undo, got score=${scoreAfterUndo}, turn=${turnAfterUndo}`);
    }

    const selectSevenBtn = page.locator('button[aria-label="Select Your card 2 (7) to play or trade"]');
    await selectSevenBtn.focus();
    await page.keyboard.press("Enter");
    const playSevenBtn = page.locator('.portau-board-rail button[aria-label^="Play 7 on 7 for +"]');
    await playSevenBtn.focus();
    await page.keyboard.press("Enter");

    const scoreAfterSeven = await page.locator('input[aria-label="Your score"]').inputValue();
    if (Number(scoreAfterSeven) <= 0) {
      throw new Error(`Expected positive score after playing 7 on 7, got "${scoreAfterSeven}"`);
    }

    assertNoNewHygieneErrors(hygiene, { consoleErrors: 0, pageErrors: 0, localHttpErrors: 0, externalNetworkEscapes: 0 }, spec.id);
    return { scoreAfterJoker: Number(scoreAfterJoker), undoRestored: true, scoreAfterSeven: Number(scoreAfterSeven) };
  } finally {
    await ctx.close();
  }
}

async function runKomiKeyboardCase(browserInstance, baseUrl, localOrigins, networkStats, spec, screenshotsDir, screenshots) {
  const ctx = await browserInstance.newContext({ viewport: { width: 1440, height: 900 } });
  const hygiene = createRuntimeHygieneBucket();
  await installDeterministicNetwork(ctx, localOrigins, networkStats);
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachPageHygieneListeners(page, localOrigins, hygiene);

    await page.goto(`${baseUrl}#/komi-solver`, { waitUntil: "domcontentloaded" });
    const audit = await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "komi-solver"));
    if (audit.mainCount !== 1) {
      throw new Error(`Expected single <main> landmark on Komi Solver, got ${audit.mainCount}`);
    }

    const firstPoint = page.locator('[role="grid"] button[tabindex="0"]').first();
    await firstPoint.focus();
    const initialLabel = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "");

    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowUp");
    const movedLabel = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "");
    if (!movedLabel || movedLabel === initialLabel) {
      throw new Error(`Expected Komi arrow keys to move focus from "${initialLabel}", stayed at "${movedLabel}"`);
    }

    await page.keyboard.press("Enter");
    await page.waitForFunction(() => /1 stones played/i.test(document.querySelector("main")?.textContent ?? ""));

    const undoBtn = page.getByRole("button", { name: /^Undo$/ });
    await undoBtn.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => /0 stones played/i.test(document.querySelector("main")?.textContent ?? ""));

    const playRecommendedBtn = page.getByRole("button", { name: /^Play recommended move/i }).first();
    await playRecommendedBtn.waitFor({ state: "visible", timeout: 5_000 });
    await playRecommendedBtn.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => /1 stones played/i.test(document.querySelector("main")?.textContent ?? ""));

    if (spec.browser === "chromium") {
      await saveDeterministicScreenshot(page, screenshotsDir, "komi-solver-recommended-move.png", screenshots);
    }

    assertNoNewHygieneErrors(hygiene, { consoleErrors: 0, pageErrors: 0, localHttpErrors: 0, externalNetworkEscapes: 0 }, spec.id);
    return { mainCount: audit.mainCount, initialLabel, movedLabel, playedRecommendedMove: true };
  } finally {
    await ctx.close();
  }
}

async function runSyndicatesAndPrereqsCase(browserInstance, baseUrl, localOrigins, networkStats, spec, screenshotsDir, screenshots) {
  const ctx = await browserInstance.newContext({ viewport: { width: 1440, height: 900 } });
  const hygiene = createRuntimeHygieneBucket();
  await installDeterministicNetwork(ctx, localOrigins, networkStats);
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachPageHygieneListeners(page, localOrigins, hygiene);

    await page.goto(`${baseUrl}#/syndicates`, { waitUntil: "domcontentloaded" });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "syndicates"));

    const syndicatesText = (await page.locator("main").textContent()) ?? "";
    if (/Fornax Alliance|Cleaving Glaive/i.test(syndicatesText)) {
      throw new Error("Tau syndicates leaked onto fresh profile while spoilerProtection is true");
    }

    await page.evaluate(() => { window.location.hash = "#/prereqs"; });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "prereqs"));

    const questsScopeBtn = page.getByRole("button", { name: /^Quests & Key Unlocks \(\d+\)$/i });
    await questsScopeBtn.waitFor({ state: "visible", timeout: 5_000 });
    const revealSpoilersBtn = page.getByRole("button", { name: /^Reveal spoiler quests \(\d+\)$/i });
    await revealSpoilersBtn.waitFor({ state: "visible", timeout: 5_000 });
    await revealSpoilersBtn.click();
    await page.getByRole("button", { name: /^Hide spoiler quests$/i }).waitFor({ state: "visible", timeout: 5_000 });
    await page.getByRole("button", { name: /^Hide spoiler quests$/i }).click();

    await page.evaluate(() => { window.location.hash = "#/syndicates"; });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "syndicates"));

    const steelMeridianTrigger = page.locator("main button").filter({ hasText: /Steel Meridian/i }).first();
    await steelMeridianTrigger.focus();
    await steelMeridianTrigger.click();

    const modal = page.locator('[role="dialog"][aria-modal="true"]').first();
    await modal.waitFor({ state: "visible", timeout: 5_000 });

    const modalSearch = modal.getByLabel(/^Search$/i);
    await modalSearch.fill("Justice");
    await page.waitForTimeout(150);
    await modalSearch.fill("");

    const sortSelect = modal.getByLabel(/^Sort$/i);
    await sortSelect.selectOption("standingDesc");
    await sortSelect.selectOption("nameAsc");

    const accessSelect = modal.getByLabel(/Ownership \/ Access/i);
    await accessSelect.selectOption("unowned");
    await accessSelect.selectOption("rankLocked");
    await accessSelect.selectOption("all");

    await modal.getByRole("button", { name: /^Rank-Up Sacrifices$/i }).click();
    await modal.getByRole("button", { name: /^Offerings/i }).click();

    if (spec.browser === "chromium") {
      await saveDeterministicScreenshot(page, screenshotsDir, "syndicates-details-modal.png", screenshots);
    }

    await page.keyboard.press("Escape");
    await modal.waitFor({ state: "detached", timeout: 5_000 });

    const restoredFocusText = await page.evaluate(() => document.activeElement?.textContent ?? "");
    if (!/Steel Meridian/i.test(restoredFocusText)) {
      throw new Error(`Expected Escape to restore focus to Steel Meridian card trigger, got "${restoredFocusText.slice(0, 80)}"`);
    }

    assertNoNewHygieneErrors(hygiene, { consoleErrors: 0, pageErrors: 0, localHttpErrors: 0, externalNetworkEscapes: 0 }, spec.id);
    return { tauHiddenOnFresh: true, spoilerVeilToggled: true, modalFocusRestored: true };
  } finally {
    await ctx.close();
  }
}

async function runAccountImportAndHandbookCase(browserInstance, baseUrl, localOrigins, networkStats, spec) {
  const ctx = await browserInstance.newContext({ viewport: { width: 1440, height: 900 } });
  const hygiene = createRuntimeHygieneBucket();
  await installDeterministicNetwork(ctx, localOrigins, networkStats);
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachPageHygieneListeners(page, localOrigins, hygiene);

    await page.goto(`${baseUrl}#/imports`, { waitUntil: "domcontentloaded" });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "imports"));

    await page.getByRole("button", { name: /Profile JSON/i }).first().click();

    const syntheticOfficialProfile = {
      Results: [
        {
          AccountId: { $oid: "matrix-synthetic-account-01" },
          DisplayName: "MatrixTenno",
          PlayerLevel: 20,
          DailyAffiliationLibrary: 12_000,
          DailyAffiliationKahl: 105,
          DailyFocus: 300_000,
          LoadOutPreset: {
            n: "Matrix SP Loadout",
            s: { ItemId: { $oid: "suit-01" }, mod: 0 },
            l: { ItemId: { $oid: "gun-braton-prime" }, mod: 0 },
          },
          LoadOutInventory: {
            Suits: [
              {
                ItemId: { $oid: "suit-01" },
                ItemType: "/Lotus/Powersuits/Excalibur/Excalibur",
                XP: 900_000,
                Polarized: 1,
                Features: 1,
              },
            ],
            LongGuns: [
              {
                ItemId: { $oid: "gun-braton-prime" },
                ItemType: "/Lotus/Weapons/Tenno/Rifle/BratonPrime",
                XP: 450_000,
                Polarized: 3,
                Features: 33,
                Polarity: [
                  { Slot: 0, Value: "AP_ATTACK" },
                  { Slot: 1, Value: "AP_TACTIC" },
                  { Slot: 2, Value: "AP_DEFENSE" },
                ],
              },
            ],
          },
          Missions: [{ Tag: "SolNode100", Completes: 3 }],
          Stats: { Weapons: [{ type: "/Lotus/Weapons/Tenno/Rifle/BratonPrime", kills: 420, xp: 450_000 }] },
        },
      ],
    };

    const jsonTextarea = page.getByLabel(/Paste Official Profile JSON/i);
    await jsonTextarea.fill(JSON.stringify(syntheticOfficialProfile));
    await page.getByRole("button", { name: /Review & Preview Changes/i }).click();

    const applyBtn = page.getByRole("button", { name: /Confirm & Apply Import/i });
    await applyBtn.waitFor({ state: "visible", timeout: 10_000 });
    await applyBtn.click();
    await page.waitForFunction(() => /Imported MatrixTenno/i.test(document.querySelector("main")?.textContent ?? ""));

    await page.evaluate(() => { window.location.hash = "#/account-profile"; });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "account-profile"));

    const tabCount = await page.locator('main [role="tablist"] [role="tab"]').count();
    if (tabCount < 9) {
      throw new Error(`Expected >= 9 ARIA tabs on Account Profile, found ${tabCount}`);
    }
    const firstTab = page.locator('main [role="tablist"] [role="tab"]').first();
    await firstTab.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");

    const profileText = (await page.locator("main").textContent()) ?? "";
    if (!/Cephalon Simaris/i.test(profileText) || !/Kahl/i.test(profileText)) {
      throw new Error("Expected Cephalon Simaris and Kahl allowance entries on Account Profile Progression tab");
    }
    if (!/S1 Madurai/i.test(profileText) || !/S2 Naramon/i.test(profileText) || !/S3 Vazarin/i.test(profileText)) {
      throw new Error("Expected S1 Madurai, S2 Naramon, and S3 Vazarin polarity badges on Account Profile");
    }

    const handoffBtn = page.getByRole("button", { name: /^Open in Build Planner$/i }).first();
    await handoffBtn.click();
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "build-planner"));

    await page.waitForFunction(
      () => {
        const text = document.querySelector("main")?.textContent ?? "";
        const polImgs = Array.from(
          document.querySelectorAll('button[title="Change slot polarity"] img[alt]'),
        ).map((img) => img.getAttribute("alt"));
        return (
          /Braton Prime/i.test(text)
          && polImgs[0] === "madurai"
          && polImgs[1] === "naramon"
          && polImgs[2] === "vazarin"
        );
      },
      undefined,
      { timeout: DEFAULT_TIMEOUT_MS },
    );

    await page.evaluate(() => { window.location.hash = "#/handbook"; });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "handbook"));

    const navChapterBtns = page.locator('nav[aria-label="Handbook navigation"] button');
    const chapterCount = await navChapterBtns.count();
    if (chapterCount < 2) {
      throw new Error(`Expected multiple Handbook chapter buttons, found ${chapterCount}`);
    }
    await navChapterBtns.nth(1).click();
    const chosenTitle = ((await page.locator("#handbook-center-scroll h1").textContent()) ?? "").trim();

    const scrolledTo = await page.evaluate(() => {
      const scroller = document.getElementById("handbook-center-scroll");
      if (!scroller) return -1;
      const target = Math.min(96, Math.max(64, scroller.scrollHeight - scroller.clientHeight));
      scroller.scrollTop = target;
      scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
      return scroller.scrollTop;
    });
    if (scrolledTo <= 0) {
      throw new Error(`Expected scrollable Handbook article "${chosenTitle}", got scrollTop=${scrolledTo}`);
    }

    const toolJumpBtn = page.locator("#handbook-center-scroll header button").first();
    await toolJumpBtn.waitFor({ state: "visible", timeout: 5_000 });
    await toolJumpBtn.dispatchEvent("click");
    await page.waitForFunction(() => document.querySelector("main")?.getAttribute("data-active-route") !== "handbook");

    await page.locator('button[aria-label="Open Tenno\'s Handbook"]').click();
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "handbook"));

    const restored = await page.evaluate(() => {
      const scroller = document.getElementById("handbook-center-scroll");
      const title = scroller?.querySelector("h1")?.textContent?.trim() ?? "";
      return { title, scrollTop: scroller?.scrollTop ?? 0 };
    });
    if (restored.title !== chosenTitle || Math.abs(restored.scrollTop - scrolledTo) > 20) {
      throw new Error(
        `Handbook reading position restore mismatch: expected (${chosenTitle}, ~${scrolledTo}), got (${restored.title}, ${restored.scrollTop})`,
      );
    }

    assertNoNewHygieneErrors(hygiene, { consoleErrors: 0, pageErrors: 0, localHttpErrors: 0, externalNetworkEscapes: 0 }, spec.id);
    return {
      ariaTabs: tabCount,
      polaritiesApplied: ["madurai", "naramon", "vazarin"],
      handbookRestoredArticle: restored.title,
      handbookRestoredScrollTop: Math.round(restored.scrollTop),
    };
  } finally {
    await ctx.close();
  }
}

async function runProdPurityCase(browserInstance, previewBaseUrl, localOrigins, networkStats, spec) {
  const ctx = await browserInstance.newContext({ viewport: { width: 1440, height: 900 } });
  const hygiene = createRuntimeHygieneBucket();
  await installDeterministicNetwork(ctx, localOrigins, networkStats);
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachPageHygieneListeners(page, localOrigins, hygiene);

    await page.goto(`${previewBaseUrl}?dev-qa=1#/dashboard?dev-qa=1`, { waitUntil: "domcontentloaded" });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX[0]);
    await page.keyboard.press("Control+Shift+D");
    await page.waitForTimeout(200);

    const devLeaks = await page.evaluate(() => ({
      dialogTitleCount: document.querySelectorAll("#dev-product-dashboard-title").length,
      triggerBtnCount: Array.from(document.querySelectorAll("button")).filter((b) =>
        /DEV QA/i.test(b.textContent ?? "") || /developer QA dashboard/i.test(b.getAttribute("aria-label") ?? ""),
      ).length,
    }));

    if (devLeaks.dialogTitleCount !== 0 || devLeaks.triggerBtnCount !== 0) {
      throw new Error(`Production preview leaked Dev QA Dashboard UI: ${JSON.stringify(devLeaks)}`);
    }

    assertNoNewHygieneErrors(hygiene, { consoleErrors: 0, pageErrors: 0, localHttpErrors: 0, externalNetworkEscapes: 0 }, spec.id);
    return { prodDevDashboardAbsent: true };
  } finally {
    await ctx.close();
  }
}

async function runDevDashboardCase(browserInstance, devBaseUrl, localOrigins, networkStats, spec, screenshotsDir, screenshots) {
  const ctx = await browserInstance.newContext({ viewport: { width: 1440, height: 900 } });
  const hygiene = createRuntimeHygieneBucket();
  await installDeterministicNetwork(ctx, localOrigins, networkStats);
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachPageHygieneListeners(page, localOrigins, hygiene);

    await page.goto(`${devBaseUrl}#/dashboard?dev-qa=1`, { waitUntil: "domcontentloaded" });
    const devDialog = page.locator('[role="dialog"][aria-modal="true"][aria-labelledby="dev-product-dashboard-title"]');
    await devDialog.waitFor({ state: "visible", timeout: DEFAULT_TIMEOUT_MS });

    const tabCount = await devDialog.locator('[role="tablist"] [role="tab"]').count();
    if (tabCount < 5) {
      throw new Error(`Expected >= 5 tabs in Dev Product QA Dashboard, found ${tabCount}`);
    }
    for (let idx = 0; idx < tabCount; idx += 1) {
      await devDialog.locator('[role="tablist"] [role="tab"]').nth(idx).click();
    }
    await devDialog.locator('[role="tablist"] [role="tab"]').first().click();

    await saveDeterministicScreenshot(page, screenshotsDir, "dev-product-dashboard.png", screenshots);

    await page.keyboard.press("Escape");
    await devDialog.waitFor({ state: "detached", timeout: 5_000 });

    const triggerFocused = await page.evaluate(() =>
      /developer QA dashboard/i.test(document.activeElement?.getAttribute("aria-label") ?? ""),
    );
    if (!triggerFocused) {
      throw new Error("Expected Escape on Dev Product Dashboard to restore focus to DEV QA trigger button");
    }

    assertNoNewHygieneErrors(hygiene, { consoleErrors: 0, pageErrors: 0, localHttpErrors: 0, externalNetworkEscapes: 0 }, spec.id);
    return { devDashboardOpened: true, tabsExercised: tabCount, focusRestored: true };
  } finally {
    await ctx.close();
  }
}

async function runStatisticalPerfBenchmark(browserInstance, baseUrl, localOrigins, networkStats, spec, runCount, isMobileProfile) {
  const coldBudgetMs = isMobileProfile ? 2000 : 1500;
  const warmP95BudgetMs = isMobileProfile ? 400 : 250;
  const warmLongTaskBudgetMs = isMobileProfile ? 200 : 120;
  const searchP95BudgetMs = isMobileProfile ? 300 : 200;

  const coldRoutes = ["codex", "inventory", "mods", "arcanes", "star-chart", "farming", "build-planner"];
  const coldResults = {};

  for (const slug of coldRoutes) {
    const routeDef = FULL_ROUTE_MATRIX.find((r) => r.slug === slug);
    const coldCtx = await browserInstance.newContext({
      viewport: isMobileProfile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      ...(isMobileProfile ? { hasTouch: true, isMobile: true } : {}),
    });
    await installDeterministicNetwork(coldCtx, localOrigins, networkStats);
    try {
      const page = await coldCtx.newPage();
      await page.goto(`${baseUrl}#/dashboard`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector('main[data-active-route="dashboard"] h1, main[data-active-route="dashboard"] h2', {
        timeout: DEFAULT_TIMEOUT_MS,
      });
      const coldMs = await page.evaluate(
        async ({ targetHash, routeKey }) => {
          const t0 = performance.now();
          window.location.hash = targetHash;
          await new Promise((resolve, reject) => {
            const deadline = performance.now() + 15_000;
            const check = () => {
              const main = document.querySelector(`main[data-active-route="${routeKey}"]`);
              const heading = main?.querySelector("h1, h2");
              if (heading && (main?.innerText.trim().length ?? 0) > 40) {
                resolve();
                return;
              }
              if (performance.now() > deadline) {
                reject(new Error(`Cold switch timeout to ${targetHash}`));
                return;
              }
              requestAnimationFrame(check);
            };
            check();
          });
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          return Math.round(performance.now() - t0);
        },
        { targetHash: routeDef.hash, routeKey: routeDef.routeKey },
      );
      coldResults[slug] = coldMs;
      if (coldMs > coldBudgetMs) {
        throw new Error(
          `Cold switch Dashboard->${slug} exceeded budget (${coldMs}ms > ${coldBudgetMs}ms)`,
        );
      }
    } finally {
      await coldCtx.close();
    }
  }

  const warmCtx = await browserInstance.newContext({
    viewport: isMobileProfile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    ...(isMobileProfile ? { hasTouch: true, isMobile: true } : {}),
  });
  await installDeterministicNetwork(warmCtx, localOrigins, networkStats);

  try {
    await warmCtx.addInitScript(() => {
      window.__perfLongTasks = [];
      if (typeof PerformanceObserver !== "undefined") {
        try {
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              window.__perfLongTasks.push(Math.round(entry.duration));
            }
          }).observe({ type: "longtask", buffered: true });
        } catch {
          // Ignore if unsupported
        }
      }
    });

    const page = await warmCtx.newPage();
    if (isMobileProfile) {
      try {
        const cdp = await warmCtx.newCDPSession(page);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 2 });
      } catch {
        // Fallback when CDP CPU throttling is unavailable
      }
    }

    await page.goto(`${baseUrl}#/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('main[data-active-route="dashboard"] h1, main[data-active-route="dashboard"] h2', {
      timeout: DEFAULT_TIMEOUT_MS,
    });

    const warmWorkloads = {};
    for (const slug of ["codex", "inventory", "mods", "arcanes"]) {
      const routeDef = FULL_ROUTE_MATRIX.find((r) => r.slug === slug);
      await page.evaluate((h) => { window.location.hash = h; }, routeDef.hash);
      await page.waitForSelector(`main[data-active-route="${routeDef.routeKey}"] h1, main[data-active-route="${routeDef.routeKey}"] h2`);
      await page.evaluate(() => { window.location.hash = "#/dashboard"; });
      await page.waitForSelector('main[data-active-route="dashboard"]');

      const samples = [];
      let maxLongTaskMs = 0;

      for (let i = 0; i < runCount; i += 1) {
        const sample = await page.evaluate(
          async ({ targetHash, routeKey }) => {
            window.__perfLongTasks = [];
            const t0 = performance.now();
            window.location.hash = targetHash;
            await new Promise((resolve, reject) => {
              const deadline = performance.now() + 10_000;
              const tick = () => {
                const main = document.querySelector(`main[data-active-route="${routeKey}"]`);
                const heading = main?.querySelector("h1, h2");
                if (heading && (main?.innerText.trim().length ?? 0) > 40) {
                  resolve();
                  return;
                }
                if (performance.now() > deadline) {
                  reject(new Error(`Warm switch timeout on ${targetHash}`));
                  return;
                }
                requestAnimationFrame(tick);
              };
              tick();
            });
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const elapsed = Math.round(performance.now() - t0);
            const tasks = Array.isArray(window.__perfLongTasks) ? window.__perfLongTasks : [];
            const maxTask = tasks.reduce((m, d) => Math.max(m, d || 0), 0);
            window.location.hash = "#/dashboard";
            await new Promise((resolve) => {
              const waitBack = () => {
                if (document.querySelector('main[data-active-route="dashboard"]')) resolve();
                else requestAnimationFrame(waitBack);
              };
              waitBack();
            });
            return { elapsed, maxTask };
          },
          { targetHash: routeDef.hash, routeKey: routeDef.routeKey },
        );
        samples.push(sample.elapsed);
        if (sample.maxTask > maxLongTaskMs) maxLongTaskMs = sample.maxTask;
      }

      const stats = { ...summarizeSamples(samples), maxLongTaskMs };
      warmWorkloads[slug] = stats;

      if (stats.p95 > warmP95BudgetMs) {
        throw new Error(
          `Warm ${isMobileProfile ? "mobile" : "desktop"} Dashboard->${slug} p95=${stats.p95}ms exceeded ${warmP95BudgetMs}ms`,
        );
      }
      if (maxLongTaskMs > warmLongTaskBudgetMs) {
        throw new Error(
          `Warm ${isMobileProfile ? "mobile" : "desktop"} Dashboard->${slug} maxLongTaskMs=${maxLongTaskMs}ms exceeded ${warmLongTaskBudgetMs}ms`,
        );
      }
    }

    await page.evaluate(() => { window.location.hash = "#/inventory"; });
    await page.waitForSelector('input[aria-label="Search inventory items"]', { timeout: DEFAULT_TIMEOUT_MS });
    const queries = ["Braton", "Lavos", "Nova", "Soma", "Volt", "Rhino"];
    const searchSamples = [];

    for (let i = 0; i < runCount; i += 1) {
      const q = queries[i % queries.length];
      const elapsed = await page.evaluate(async (queryText) => {
        const input = document.querySelector('input[aria-label="Search inventory items"]');
        if (!(input instanceof HTMLInputElement)) throw new Error("Missing inventory search input");
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        const t0 = performance.now();
        setter?.call(input, queryText);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await new Promise((resolve, reject) => {
          const deadline = performance.now() + 5_000;
          const check = () => {
            const text = document.querySelector("main")?.innerText ?? "";
            if (text.toLowerCase().includes(queryText.toLowerCase())) {
              resolve();
              return;
            }
            if (performance.now() > deadline) {
              reject(new Error(`Inventory search timeout for "${queryText}"`));
              return;
            }
            requestAnimationFrame(check);
          };
          check();
        });
        await new Promise((resolve) => requestAnimationFrame(resolve));
        return Math.round(performance.now() - t0);
      }, q);
      searchSamples.push(elapsed);
    }

    const searchStats = summarizeSamples(searchSamples);
    if (searchStats.p95 > searchP95BudgetMs) {
      throw new Error(
        `Inventory local search p95=${searchStats.p95}ms exceeded ${searchP95BudgetMs}ms (${isMobileProfile ? "mobile" : "desktop"})`,
      );
    }

    await page.evaluate(() => { window.location.hash = "#/codex"; });
    await page.waitForSelector('input[aria-label="Search all Codex collectibles"]', { timeout: DEFAULT_TIMEOUT_MS });
    await page.waitForFunction(
      () => /(?:1[89]|20),\d{3}\s+collectibles/i.test(document.querySelector("main")?.innerText ?? ""),
      undefined,
      { timeout: DEFAULT_TIMEOUT_MS },
    );
    const codexQueries = ["Voruna Prime", "Follie", "Atramentum", "Styanax Prime", "Serration", "Lavos"];
    const codexSearchSamples = [];

    for (let i = 0; i < runCount; i += 1) {
      const q = codexQueries[i % codexQueries.length];
      const elapsed = await page.evaluate(async (queryText) => {
        const input = document.querySelector('input[aria-label="Search all Codex collectibles"]');
        if (!(input instanceof HTMLInputElement)) throw new Error("Missing Codex search input");
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        const t0 = performance.now();
        setter?.call(input, queryText);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await new Promise((resolve, reject) => {
          const deadline = performance.now() + 5_000;
          const check = () => {
            const text = document.querySelector("main")?.innerText ?? "";
            if (text.toLowerCase().includes(queryText.toLowerCase())) {
              resolve();
              return;
            }
            if (performance.now() > deadline) {
              reject(new Error(`Codex search timeout for "${queryText}"`));
              return;
            }
            requestAnimationFrame(check);
          };
          check();
        });
        await new Promise((resolve) => requestAnimationFrame(resolve));
        return Math.round(performance.now() - t0);
      }, q);
      codexSearchSamples.push(elapsed);
    }

    const codexSearchStats = summarizeSamples(codexSearchSamples);
    if (codexSearchStats.p95 > searchP95BudgetMs) {
      throw new Error(
        `Codex local search p95=${codexSearchStats.p95}ms exceeded ${searchP95BudgetMs}ms (${isMobileProfile ? "mobile" : "desktop"})`,
      );
    }

    return {
      profile: isMobileProfile ? "constrained-mobile-390x844" : "desktop-1440x900",
      coldSwitchMs: coldResults,
      warmSwitch30Runs: warmWorkloads,
      inventoryLocalSearch30Runs: searchStats,
      codexLocalSearch30Runs: codexSearchStats,
    };
  } finally {
    await warmCtx.close();
  }
}

async function runUnifiedCodexAcceptanceCase(
  browserInstance,
  baseUrl,
  localOrigins,
  networkStats,
  spec,
  screenshotsDir,
  screenshots,
) {
  const ctx = await browserInstance.newContext({
    viewport: { width: spec.viewport.width, height: spec.viewport.height },
    ...(spec.viewport.mobile ? { hasTouch: true, isMobile: true } : {}),
  });
  const hygiene = createRuntimeHygieneBucket();
  let dashboardCodexRequests = 0;
  await installDeterministicNetwork(ctx, localOrigins, networkStats);

  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachPageHygieneListeners(page, localOrigins, hygiene);
    page.on("request", (req) => {
      if (
        req.url().includes("codex-index.v1.auto.json.gz") &&
        page.url().includes("#/dashboard")
      ) {
        dashboardCodexRequests += 1;
      }
    });

    // 1. Open app on Dashboard -> navigate to Codex via Desktop button or Mobile bottom tab
    await page.goto(`${baseUrl}#/dashboard`, { waitUntil: "domcontentloaded" });
    await page.evaluate(
      (t) => document.documentElement.classList.toggle("theme-light", t === "light"),
      spec.theme,
    );
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX[0]);
    if (dashboardCodexRequests !== 0) {
      throw new Error(`Dashboard eagerly fetched codex-index (${dashboardCodexRequests} requests)`);
    }

    if (spec.viewport.mobile) {
      const bottomNav = page.locator('nav[aria-label="Mobile navigation"]');
      const codexTab = bottomNav.getByRole("button", { name: /^Codex$/i });
      await codexTab.tap();
      // Ensure Star Chart and Codex are never highlighted simultaneously
      const activeTabs = await bottomNav.locator('button[aria-current="page"]').count();
      if (activeTabs !== 1) {
        throw new Error(`Expected exactly 1 active mobile bottom tab on Codex, got ${activeTabs}`);
      }
    } else {
      // Transfer via Global Quick Search Palette "See all results in Codex" first, then clear
      const paletteInput = page.locator('input[aria-label="Catalog search"]');
      await paletteInput.click();
      await paletteInput.fill("Prime");
      const seeAll = page.locator("#wf-catalog-see-all-codex");
      await seeAll.waitFor({ state: "visible", timeout: 10_000 });
      await seeAll.click();
      await page.waitForFunction(
        () => window.location.hash.startsWith("#/codex") && window.location.hash.includes("Prime"),
        undefined,
        { timeout: 10_000 },
      );
      await page.locator('button[aria-label="Clear search query"]').click();
    }

    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "codex"));
    await page.waitForFunction(
      () => /(?:1[89]|20),\d{3}\s+collectibles/i.test(document.querySelector("main")?.innerText ?? ""),
      undefined,
      { timeout: DEFAULT_TIMEOUT_MS },
    );

    const vpLabel = spec.viewport.mobile ? "mobile" : "desktop";
    if (spec.browser === "chromium") {
      await saveDeterministicScreenshot(
        page,
        screenshotsDir,
        `codex-default-browse-${vpLabel}-${spec.theme}.png`,
        screenshots,
      );
    }

    // 2. Select Update 42 with blank search -> verify Follie, Atramentum, Voruna Prime; zero 43.x or patched older items
    const pickerBtn = page.locator("button", { hasText: /Added in:/i }).first();
    if (spec.viewport.mobile) await pickerBtn.tap();
    else await pickerBtn.click();

    const relDialog = page.locator('[role="dialog"][aria-label="Filter by Warframe update or patch"]');
    await relDialog.waitFor({ state: "visible", timeout: 5_000 });
    const relInput = relDialog.locator('input[aria-label="Search Warframe updates and patches"]');
    await relInput.fill("42");
    const u42Option = relDialog.getByRole("option", { name: /Update 42/i }).first();
    if (spec.viewport.mobile) await u42Option.tap();
    else await u42Option.click();

    await page.waitForFunction(
      () => window.location.hash.includes("update=42") && /Update 42 · all 42\.x/i.test(document.querySelector("main")?.innerText ?? ""),
      undefined,
      { timeout: 10_000 },
    );

    if (spec.browser === "chromium") {
      await saveDeterministicScreenshot(
        page,
        screenshotsDir,
        `codex-update-42-${vpLabel}-${spec.theme}.png`,
        screenshots,
      );
    }

    // 3. Choose multiple categories (Warframes + Resources), verify Atramentum + Follie + Voruna Prime, then type Prime -> inspect Voruna Prime -> return
    const catGroup = page.locator('[role="group"][aria-label="Filter current Codex results by collectible category"]');
    const wfCatBtn = catGroup.getByRole("button", { name: /^(?:\+ |− )?Warframes,/i });
    const resCatBtn = catGroup.getByRole("button", { name: /^(?:\+ |− )?Resources & Fish,/i });
    if (spec.viewport.mobile) {
      await wfCatBtn.scrollIntoViewIfNeeded();
      await wfCatBtn.tap();
      await resCatBtn.scrollIntoViewIfNeeded();
      await resCatBtn.tap();
    } else {
      await wfCatBtn.click();
      await resCatBtn.click();
    }
    await page.waitForFunction(
      () => {
        const t = document.querySelector("main")?.innerText ?? "";
        return /4\s+collectibles/i.test(t) && /Voruna Prime/i.test(t) && !/Styanax Prime/i.test(t) && !/Arcane Battery/i.test(t);
      },
      undefined,
      { timeout: 10_000 },
    );
    // Scroll down on 1-col mobile so items 3 & 4 (Follie & Atramentum) mount in virtualizer, then scroll back up
    if (spec.viewport.mobile) {
      await page.evaluate(() => {
        const main = document.querySelector("main");
        const sp = document.querySelector("[data-collection-scrollport]");
        if (sp && sp.scrollHeight > sp.clientHeight) sp.scrollTop = 640;
        if (main && main.scrollHeight > main.clientHeight) main.scrollTop = 640;
      });
    }
    await page.waitForFunction(
      () => {
        const t = document.querySelector("main")?.innerText ?? "";
        return /Follie/i.test(t) && /Atramentum/i.test(t);
      },
      undefined,
      { timeout: 10_000 },
    );
    if (spec.viewport.mobile) {
      await page.evaluate(() => {
        const main = document.querySelector("main");
        const sp = document.querySelector("[data-collection-scrollport]");
        if (sp) sp.scrollTop = 0;
        if (main) main.scrollTop = 0;
      });
    }

    const codexSearch = page.locator('input[aria-label="Search all Codex collectibles"]');
    await codexSearch.fill("Prime");
    await page.waitForFunction(
      () => {
        const t = document.querySelector("main")?.innerText ?? "";
        return /Voruna Prime/i.test(t) && !/Follie/i.test(t);
      },
      undefined,
      { timeout: 10_000 },
    );

    const vorunaInspect = page.locator('[data-codex-cid="items:/Lotus/Powersuits/Werewolf/VorunaPrime"]').first();
    await vorunaInspect.scrollIntoViewIfNeeded();
    if (spec.viewport.mobile) await vorunaInspect.tap();
    else await vorunaInspect.click();

    const dossier = page.locator('[role="dialog"][aria-labelledby="search-detail-title"]');
    await dossier.waitFor({ state: "visible", timeout: 10_000 });
    await page.waitForFunction(
      () => {
        const d = document.querySelector('[role="dialog"][aria-labelledby="search-detail-title"]')?.innerText ?? "";
        return /Release & Update History/i.test(d) && /42\.0\.6/i.test(d) && /Browse Update 42 in Codex/i.test(d);
      },
      undefined,
      { timeout: 10_000 },
    );

    if (spec.browser === "chromium" && !spec.viewport.mobile && spec.theme === "dark") {
      await saveDeterministicScreenshot(
        page,
        screenshotsDir,
        "codex-dossier-voruna-prime-dark.png",
        screenshots,
      );
    }

    const closeDossier = page.getByRole("button", { name: /Close catalog inspector/i });
    if (spec.viewport.mobile) await closeDossier.tap();
    else await closeDossier.click();
    await dossier.waitFor({ state: "detached", timeout: 5_000 });

    // Verify exact filters survive Dossier round-trip, then remove only the query
    await page.waitForFunction(
      () => {
        const decoded = decodeURIComponent(window.location.hash);
        return decoded.includes("update=42") && decoded.includes("cat=warframes,resources");
      },
      undefined,
      { timeout: 5_000 },
    );
    const clearQueryBtn = page.locator('button[aria-label="Clear search query"]');
    if (spec.viewport.mobile) await clearQueryBtn.tap();
    else await clearQueryBtn.click();
    await page.waitForFunction(
      () => !window.location.hash.includes("q=") && window.location.hash.includes("update=42") && /Follie/i.test(document.querySelector("main")?.innerText ?? ""),
      undefined,
      { timeout: 5_000 },
    );

    // Switch to exact hotfix 42.0.6 and return to full Update 42 cycle
    await page.evaluate(() => {
      window.location.hash = "#/codex?op=exact&patch=u42.0.6&cat=warframes,mods";
    });
    await page.waitForFunction(
      () => {
        const t = document.querySelector("main")?.innerText ?? "";
        return /3\s+collectibles/i.test(t) && /Voruna Prime/i.test(t) && !/Follie/i.test(t);
      },
      undefined,
      { timeout: 10_000 },
    );

    if (spec.browser === "chromium" && !spec.viewport.mobile && spec.theme === "dark") {
      await pickerBtn.click();
      await relDialog.waitFor({ state: "visible", timeout: 5_000 });
      await saveDeterministicScreenshot(
        page,
        screenshotsDir,
        "codex-hotfix-picker-desktop-dark.png",
        screenshots,
      );
      await relDialog.getByRole("button", { name: /Full Update 42 cycle/i }).click();
      await relDialog.getByRole("button", { name: /^Done$/i }).click();
      await page.evaluate(() => {
        window.location.hash = "#/codex?update=42&cat=warframes";
      });
    } else {
      await page.evaluate(() => {
        window.location.hash = "#/codex?update=42&cat=warframes";
      });
    }
    await page.waitForFunction(
      () => /Follie/i.test(document.querySelector("main")?.innerText ?? "") && /Voruna Prime/i.test(document.querySelector("main")?.innerText ?? ""),
      undefined,
      { timeout: 10_000 },
    );

    // 4. Verify Update 43 family includes both 43.0 (Styanax Prime, Arcane Sculptor) and 43.5 (Prototype Shock Coils), then isolate 43.5
    await page.evaluate(() => {
      window.location.hash = "#/codex?update=43&cat=warframes,mods";
    });
    await page.waitForFunction(
      () => /Prototype Shock Coils/i.test(document.querySelector("main")?.innerText ?? ""),
      undefined,
      { timeout: 10_000 },
    );
    if (spec.viewport.mobile) {
      await page.evaluate(() => {
        const main = document.querySelector("main");
        const sp = document.querySelector("[data-collection-scrollport]");
        if (sp && sp.scrollHeight > sp.clientHeight) sp.scrollTop = sp.scrollHeight;
        if (main && main.scrollHeight > main.clientHeight) main.scrollTop = main.scrollHeight;
      });
    }
    await page.waitForFunction(
      () => /Styanax Prime/i.test(document.querySelector("main")?.innerText ?? ""),
      undefined,
      { timeout: 10_000 },
    );
    if (spec.viewport.mobile) {
      await page.evaluate(() => {
        const main = document.querySelector("main");
        const sp = document.querySelector("[data-collection-scrollport]");
        if (sp) sp.scrollTop = 0;
        if (main) main.scrollTop = 0;
      });
    }
    await page.evaluate(() => {
      window.location.hash = "#/codex?op=exact&patch=u43.5&cat=warframes,arcanes,mods";
    });
    await page.waitForFunction(
      () => {
        const t = document.querySelector("main")?.innerText ?? "";
        return /Prototype Shock Coils/i.test(t) && !/Styanax Prime/i.test(t);
      },
      undefined,
      { timeout: 10_000 },
    );

    // 5. Real UI ownership action (Unknown -> Confirmed Missing on Voruna Prime, Unknown -> Owned on Follie) -> Bulk Goals Preview -> Cancel (0 writes) -> Confirm -> Undo
    await page.evaluate(() => {
      window.location.hash = "#/codex?update=42&cat=warframes";
    });
    const vorunaRowInspect = page.locator('[data-codex-cid="items:/Lotus/Powersuits/Werewolf/VorunaPrime"]').first();
    await vorunaRowInspect.waitFor({ state: "visible", timeout: 10_000 });
    await vorunaRowInspect.scrollIntoViewIfNeeded();
    if (spec.viewport.mobile) await vorunaRowInspect.tap();
    else await vorunaRowInspect.click();
    await dossier.waitFor({ state: "visible", timeout: 10_000 });

    const incOwnedBtn = dossier.getByRole("button", { name: /Increase owned count/i });
    const decOwnedBtn = dossier.getByRole("button", { name: /Decrease owned count/i });
    await incOwnedBtn.scrollIntoViewIfNeeded();
    if (spec.viewport.mobile) {
      await incOwnedBtn.tap();
      await page.waitForFunction(
        () => !document.querySelector('[role="dialog"][aria-labelledby="search-detail-title"] button[aria-label="Decrease owned count"]')?.hasAttribute("disabled"),
        undefined,
        { timeout: 5_000 },
      );
      await decOwnedBtn.tap();
      await closeDossier.scrollIntoViewIfNeeded();
      await closeDossier.tap();
    } else {
      await incOwnedBtn.click();
      await decOwnedBtn.click();
      await closeDossier.click();
    }
    await dossier.waitFor({ state: "detached", timeout: 5_000 });

    const follieInspect = page.locator('[data-codex-cid="items:/Lotus/Powersuits/Inkblot/Inkblot"]').first();
    await follieInspect.waitFor({ state: "visible", timeout: 10_000 });
    await follieInspect.scrollIntoViewIfNeeded();
    if (spec.viewport.mobile) await follieInspect.tap();
    else await follieInspect.click();
    await dossier.waitFor({ state: "visible", timeout: 10_000 });

    await incOwnedBtn.scrollIntoViewIfNeeded();
    if (spec.viewport.mobile) {
      await incOwnedBtn.tap();
      await closeDossier.scrollIntoViewIfNeeded();
      await closeDossier.tap();
    } else {
      await incOwnedBtn.click();
      await closeDossier.click();
    }
    await dossier.waitFor({ state: "detached", timeout: 5_000 });

    await page.waitForFunction(
      () => /1 Owned/i.test(document.querySelector("main")?.innerText ?? "") && /1 Confirmed Missing/i.test(document.querySelector("main")?.innerText ?? ""),
      undefined,
      { timeout: 10_000 },
    );

    const previewAllBtn = page.getByRole("button", { name: /Preview Goals for All Matching Missing/i });
    if (spec.viewport.mobile) await previewAllBtn.tap();
    else await previewAllBtn.click();

    const bulkDialog = page.getByRole("dialog", { name: /Review Bulk Goals Addition/i });
    await bulkDialog.waitFor({ state: "visible", timeout: 10_000 });

    if (spec.browser === "chromium" && !spec.viewport.mobile && spec.theme === "dark") {
      await saveDeterministicScreenshot(
        page,
        screenshotsDir,
        "codex-bulk-goals-modal-dark.png",
        screenshots,
      );
    }

    const cancelBulkBtn = bulkDialog.getByRole("button", { name: /^Cancel$/i });
    if (spec.viewport.mobile) await cancelBulkBtn.tap();
    else await cancelBulkBtn.click();
    await bulkDialog.waitFor({ state: "detached", timeout: 5_000 });

    if (spec.viewport.mobile) await previewAllBtn.tap();
    else await previewAllBtn.click();
    await bulkDialog.waitFor({ state: "visible", timeout: 10_000 });
    const addGoalBtn = bulkDialog.getByRole("button", { name: /^Add 1 Goal$/i });
    if (spec.viewport.mobile) await addGoalBtn.tap();
    else await addGoalBtn.click();
    await bulkDialog.waitFor({ state: "detached", timeout: 5_000 });

    const undoBulkBtn = page.getByRole("button", { name: /^Undo$/i });
    await undoBulkBtn.waitFor({ state: "visible", timeout: 5_000 });
    if (spec.viewport.mobile) await undoBulkBtn.tap();
    else await undoBulkBtn.click();
    await page.waitForFunction(
      () => /Restored your previous Goals snapshot|Preview Goals for All Matching Missing \(1\)/i.test(document.querySelector("main")?.innerText ?? ""),
      undefined,
      { timeout: 5_000 },
    );

    assertNoNewHygieneErrors(
      hygiene,
      { consoleErrors: 0, pageErrors: 0, localHttpErrors: 0, externalNetworkEscapes: 0 },
      spec.id,
    );
    return {
      u42Verified: true,
      u43And435Verified: true,
      dossierProvenanceVerified: true,
      bulkGoalsCancelConfirmUndoVerified: true,
    };
  } finally {
    await ctx.close();
  }
}

async function runVeteranAdditionsCase(browserInstance, previewBaseUrl, localOrigins, networkStats, spec, screenshotsDir, screenshots) {
  const nowVal = Date.now();
  const nowIso = new Date(nowVal - 3_600_000).toISOString();
  const expiryIso = new Date(nowVal + 5 * 86_400_000).toISOString();
  const customPayload = buildDefaultWorldStateFixture({
    steelPath: {
      activation: nowIso,
      expiry: expiryIso,
      currentReward: { name: "50,000 Kuva", cost: 55 },
      rotation: [
        { name: "Umbra Forma Blueprint", cost: 150 },
        { name: "50,000 Kuva", cost: 55 },
        { name: "Kitgun Riven Mod", cost: 75 },
        { name: "3x Forma", cost: 75 },
        { name: "Zaw Riven Mod", cost: 75 },
        { name: "30,000 Endo", cost: 150 },
        { name: "Rifle Riven Mod", cost: 75 },
        { name: "Shotgun Riven Mod", cost: 75 },
      ],
      evergreens: [
        { name: "Primary Arcane Adapter", cost: 15 },
        { name: "Secondary Arcane Adapter", cost: 15 },
        { name: "Relic Pack", cost: 15 },
      ],
    },
    nightwave: {
      id: "nw-matrix-1",
      activation: nowIso,
      expiry: expiryIso,
      season: 16,
      tag: "Nora's Mix Vol. 8",
      phase: 0,
      activeChallenges: [
        {
          id: "nw-act-exterm",
          title: "Exterminator",
          desc: "Complete 3 Exterminate missions",
          reputation: 4500,
          isDaily: false,
          isElite: false,
          activation: nowIso,
          expiry: expiryIso,
        },
        {
          id: "nw-act-heat",
          title: "Playing With Fire",
          desc: "Kill 150 enemies with Heat Damage",
          reputation: 1000,
          isDaily: true,
          isElite: false,
          activation: nowIso,
          expiry: expiryIso,
        },
        {
          id: "nw-act-relics",
          title: "Unlock Relics",
          desc: "Unlock 3 Relics",
          reputation: 4500,
          isDaily: false,
          isElite: false,
          activation: nowIso,
          expiry: expiryIso,
        },
        {
          id: "nw-act-elite-sp",
          title: "The Path Less Traveled",
          desc: "Complete 5 Steel Path missions",
          reputation: 7000,
          isDaily: false,
          isElite: true,
          activation: nowIso,
          expiry: expiryIso,
        },
      ],
    },
  });

  const ctx = await browserInstance.newContext({ viewport: { width: 1440, height: 900 } });
  const hygiene = createRuntimeHygieneBucket();
  await installDeterministicNetwork(ctx, localOrigins, networkStats, customPayload);

  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    attachPageHygieneListeners(page, localOrigins, hygiene);

    await page.goto(`${previewBaseUrl}#/dashboard`, { waitUntil: "domcontentloaded" });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX[0]);

    const plannerPanel = page.locator('[data-testid="session-planner-panel"]');
    await plannerPanel.waitFor({ state: "visible", timeout: DEFAULT_TIMEOUT_MS });
    const durationGroup = plannerPanel.locator('[role="group"][aria-label="Session Duration Selector"]');
    for (const label of ["15m", "60m", "30m"]) {
      await durationGroup.getByRole("button", { name: new RegExp(`^${label}$`) }).click();
    }
    const plannerText = (await plannerPanel.innerText()) ?? "";
    if (!plannerText.includes("30m window") || !/Estimated ~\d+m/.test(plannerText)) {
      throw new Error(`Session Planner missing expected window/assumption copy: ${plannerText}`);
    }

    if (spec.browser === "chromium") {
      await saveDeterministicScreenshot(page, screenshotsDir, "dashboard-session-planner.png", screenshots);
    }

    await page.evaluate(() => { window.location.hash = "#/world-state"; });
    await auditRouteHealthAndWcag(page, FULL_ROUTE_MATRIX.find((r) => r.slug === "world-state"));

    const spToggle = page.getByRole("button", { name: /8-week rotation & evergreens/i });
    await spToggle.waitFor({ state: "visible", timeout: DEFAULT_TIMEOUT_MS });
    await spToggle.click();

    const spFilter = page.locator('input[aria-label="8-Week Rotation Reward Filter"]');
    await spFilter.waitFor({ state: "visible", timeout: 5_000 });
    await spFilter.fill("Umbra");

    const spBody = await page.locator("main").innerText();
    if (!spBody.includes("Umbra Forma Blueprint") || !spBody.includes("150 SE")) {
      throw new Error("Steel Path 8-Week Rotation filter did not show Umbra Forma Blueprint (150 SE)");
    }

    const activitiesBtn = page.getByRole("button", { name: /Events, Invasions & Nightwave|^Activities$/i }).first();
    await activitiesBtn.waitFor({ state: "visible", timeout: DEFAULT_TIMEOUT_MS });
    await activitiesBtn.click();
    const nwOptimizeBtn = page.getByRole("button", { name: /^Optimize$/ });
    await nwOptimizeBtn.waitFor({ state: "visible", timeout: DEFAULT_TIMEOUT_MS });
    await nwOptimizeBtn.click();

    await page.waitForFunction(
      () => (document.querySelector("main")?.innerText ?? "").includes("Exterminator"),
      { timeout: 10_000 },
    );

    if (spec.browser === "chromium") {
      await saveDeterministicScreenshot(page, screenshotsDir, "world-state-sp-and-nightwave-planner.png", screenshots);
    }

    assertNoNewHygieneErrors(hygiene, { consoleErrors: 0, pageErrors: 0, localHttpErrors: 0, externalNetworkEscapes: 0 }, spec.id);
    return {
      sessionPlannerVerified: true,
      steelPathUmbraFiltered: true,
      nightwaveOptimizerVerified: true,
    };
  } finally {
    await ctx.close();
  }
}

async function runCwvInputAndWorkerBenchmark(browserInstance, baseUrl, localOrigins, networkStats, spec, runCount) {
  const lcpSecondsSamples = [];
  for (let i = 0; i < runCount; i += 1) {
    const targetHash = i % 2 === 0 ? "#/dashboard" : "#/world-state";
    const ctx = await browserInstance.newContext({ viewport: { width: 1440, height: 900 } });
    await installDeterministicNetwork(ctx, localOrigins, networkStats);
    await ctx.addInitScript(() => {
      window.__lcpEntries = [];
      if (typeof PerformanceObserver !== "undefined") {
        try {
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              window.__lcpEntries.push(entry.startTime);
            }
          }).observe({ type: "largest-contentful-paint", buffered: true });
        } catch {
          // Ignore if unsupported
        }
      }
    });
    try {
      const page = await ctx.newPage();
      const navStart = performance.now();
      await page.goto(`${baseUrl}${targetHash}`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("main h1, main h2", { timeout: DEFAULT_TIMEOUT_MS });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const fallbackMs = performance.now() - navStart;
      const lcpMs = await page.evaluate((fb) => {
        const list = Array.isArray(window.__lcpEntries) ? window.__lcpEntries : [];
        return list.length > 0 ? list[list.length - 1] : fb;
      }, fallbackMs);
      lcpSecondsSamples.push(Number((lcpMs / 1000).toFixed(3)));
    } finally {
      await ctx.close();
    }
  }

  const interactiveCtx = await browserInstance.newContext({ viewport: { width: 1440, height: 900 } });
  await installDeterministicNetwork(interactiveCtx, localOrigins, networkStats);
  await interactiveCtx.addInitScript(() => {
    window.__clsValue = 0;
    if (typeof PerformanceObserver !== "undefined") {
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (!entry.hadRecentInput) {
              window.__clsValue += entry.value || 0;
            }
          }
        }).observe({ type: "layout-shift", buffered: true });
      } catch {
        // Ignore
      }
    }
  });

  let inputFeedbackStats;
  let inpProxyStats;
  let clsStats;
  let workerOptimizerStats;

  try {
    const page = await interactiveCtx.newPage();
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    await page.goto(`${baseUrl}#/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("main h1, main h2", { timeout: DEFAULT_TIMEOUT_MS });

    const clsSamples = [];
    for (let i = 0; i < runCount; i += 1) {
      const route = FULL_ROUTE_MATRIX[i % FULL_ROUTE_MATRIX.length];
      await page.evaluate((h) => {
        window.__clsValue = 0;
        window.location.hash = h;
      }, route.hash);
      await page.waitForSelector(`main[data-active-route="${route.routeKey}"] h1, main[data-active-route="${route.routeKey}"] h2`, {
        timeout: DEFAULT_TIMEOUT_MS,
      });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const cls = await page.evaluate(() => Number((window.__clsValue || 0).toFixed(4)));
      clsSamples.push(cls);
    }

    await page.evaluate(() => { window.location.hash = "#/settings"; });
    await page.waitForSelector('main[data-active-route="settings"] [role="switch"]', { timeout: DEFAULT_TIMEOUT_MS });
    const inputSamples = [];
    const inpSamples = [];
    for (let i = 0; i < runCount; i += 1) {
      const measured = await page.evaluate(async (idx) => {
        const switches = Array.from(document.querySelectorAll('main[data-active-route="settings"] [role="switch"]'));
        const target = switches[idx % switches.length];
        if (!(target instanceof HTMLElement)) throw new Error("Missing settings switch");
        const before = target.getAttribute("aria-checked");
        const t0 = performance.now();
        target.click();
        await new Promise((resolve, reject) => {
          const deadline = performance.now() + 2000;
          const check = () => {
            if (target.getAttribute("aria-checked") !== before) {
              resolve();
              return;
            }
            if (performance.now() > deadline) {
              reject(new Error("Switch did not toggle aria-checked"));
              return;
            }
            requestAnimationFrame(check);
          };
          check();
        });
        const feedbackMs = Math.round(performance.now() - t0);
        await new Promise((r) => requestAnimationFrame(r));
        const paintMs = Math.round(performance.now() - t0);
        return { feedbackMs, paintMs };
      }, i);
      inputSamples.push(measured.feedbackMs);
      inpSamples.push(measured.paintMs);
    }

    await page.evaluate(() => { window.location.hash = "#/build-planner"; });
    await page.waitForSelector('main[data-active-route="build_planner"] h1, main[data-active-route="build_planner"] h2', {
      timeout: DEFAULT_TIMEOUT_MS,
    });
    const corpusWeapons = ["Braton", "Cedo", "Soma", "Rubico", "Baza"];
    const workerSolveSamples = [];
    for (let i = 0; i < runCount; i += 1) {
      if (i % 6 === 0) {
        const weaponQuery = corpusWeapons[Math.floor(i / 6) % corpusWeapons.length];
        const selectorTrigger = page.locator('button[aria-haspopup="dialog"][aria-controls="wf-weapon-selector-panel"]');
        await selectorTrigger.waitFor({ state: "visible", timeout: DEFAULT_TIMEOUT_MS });
        await selectorTrigger.click();
        const searchInput = page.locator('input[aria-label="Search weapons"]');
        await searchInput.waitFor({ state: "visible", timeout: 5_000 });
        await searchInput.fill(weaponQuery);
        const wBtn = page.locator("#wf-weapon-selector-panel button").filter({ hasText: new RegExp(`^${weaponQuery}\\b`) }).first();
        await wBtn.waitFor({ state: "visible", timeout: 5_000 });
        await wBtn.click();
        await page.waitForFunction(
          () => {
            const btn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Optimize Build");
            return Boolean(btn && !btn.disabled);
          },
          undefined,
          { timeout: 10_000 },
        );
      }
      const optimizeBtn = page.getByRole("button", { name: /^Optimize Build$/ });
      const t0 = performance.now();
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
      workerSolveSamples.push(Math.round(performance.now() - t0));
    }

    inputFeedbackStats = summarizeSamples(inputSamples);
    inpProxyStats = summarizeSamples(inpSamples);
    clsStats = summarizeSamples(clsSamples);
    workerOptimizerStats = summarizeSamples(workerSolveSamples);
  } finally {
    await interactiveCtx.close();
  }

  const lcpStats = summarizeSamples(lcpSecondsSamples);

  if (lcpStats.p75 > 2.5) throw new Error(`LCP p75=${lcpStats.p75}s exceeded 2.5s budget`);
  if (inputFeedbackStats.p95 > 100) throw new Error(`Input feedback p95=${inputFeedbackStats.p95}ms exceeded 100ms budget`);
  if (inpProxyStats.p75 > 200) throw new Error(`INP lab p75=${inpProxyStats.p75}ms exceeded 200ms budget`);
  if (clsStats.p75 > 0.1) throw new Error(`CLS lab p75=${clsStats.p75} exceeded 0.1 budget`);
  if (workerOptimizerStats.p95 > 5000) {
    throw new Error(`Build Planner worker solve p95=${workerOptimizerStats.p95}ms exceeded 5000ms budget`);
  }

  return {
    lcpSeconds30Runs: lcpStats,
    inputFeedbackMs30Runs: inputFeedbackStats,
    inpLabMs30Runs: inpProxyStats,
    clsScore30Runs: clsStats,
    workerOptimizerMs30Runs: workerOptimizerStats,
  };
}

function writeJsonAtomic(filePath, payload) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  fs.renameSync(tmpPath, filePath);
}

function mergeShardManifests(outDir, totalShards, expectedCases, sha, buildId) {
  const expectedIds = expectedCases.map((c) => c.id);
  const expectedSet = new Set(expectedIds);
  const shardFiles = [];
  const passedSet = new Set();
  const failedSet = new Set();
  const attemptedSet = new Set();
  const browserVersions = {};
  const failures = [];
  const screenshots = new Set();
  const performanceBenchmarks = {};
  let totalInterceptedExternalRequests = 0;

  for (let s = 1; s <= totalShards; s += 1) {
    const p = path.join(outDir, `shard-${s}-of-${totalShards}.json`);
    if (!fs.existsSync(p)) continue;
    const data = JSON.parse(fs.readFileSync(p, "utf8"));
    if (data.sha !== sha) continue;
    shardFiles.push(path.basename(p));
    for (const id of data.passedIds ?? []) {
      if (expectedSet.has(id)) passedSet.add(id);
    }
    for (const id of data.failedIds ?? []) {
      if (expectedSet.has(id)) failedSet.add(id);
    }
    for (const id of data.attemptedIds ?? []) {
      if (expectedSet.has(id)) attemptedSet.add(id);
    }
    Object.assign(browserVersions, data.browserVersions ?? {});
    for (const f of data.failures ?? []) failures.push(f);
    for (const shot of data.screenshots ?? []) screenshots.add(shot);
    Object.assign(performanceBenchmarks, data.performanceBenchmarks ?? {});
    totalInterceptedExternalRequests += Number(data.interceptedExternalRequests ?? 0);
  }

  for (const id of failedSet) passedSet.delete(id);

  const passedIds = expectedIds.filter((id) => passedSet.has(id));
  const failedIds = expectedIds.filter((id) => failedSet.has(id));
  const attemptedIds = expectedIds.filter((id) => attemptedSet.has(id));
  const missingIds = expectedIds.filter((id) => !passedSet.has(id) && !failedSet.has(id));

  const merged = {
    sha,
    buildId,
    generatedAt: new Date().toISOString(),
    totalShards,
    completedShardFiles: shardFiles,
    allShardsPresent: shardFiles.length === totalShards,
    browserVersions,
    interceptedExternalRequests: totalInterceptedExternalRequests,
    externalNetworkEscapes: 0,
    counts: {
      expected: expectedIds.length,
      attempted: attemptedIds.length,
      passed: passedIds.length,
      failed: failedIds.length,
      missing: missingIds.length,
    },
    expectedIds,
    attemptedIds,
    passedIds,
    failedIds,
    missingIds,
    failures,
    screenshots: Array.from(screenshots).sort(),
    performanceBenchmarks,
  };

  writeJsonAtomic(path.join(outDir, "matrix-manifest.json"), merged);
  return merged;
}

async function run() {
  const suiteStart = performance.now();
  const opts = parseCliArgs(process.argv.slice(2));
  const sha = getGitSha();
  const buildId = readBuildIdFromDist();

  if (!process.env.MATRIX_BASE_URL && !fs.existsSync(DIST_INDEX)) {
    throw new Error(`Missing ${DIST_INDEX}. Run "npm run build" before executing runExhaustiveMatrix.mjs.`);
  }

  const allExpectedCases = buildExpectedCases(opts);
  const shardExpectedCases = allExpectedCases.filter(
    (_, index) => index % opts.totalShards === opts.shardIndex - 1,
  );
  const shardExpectedIds = shardExpectedCases.map((c) => c.id);

  const shardManifestPath = path.join(
    opts.outDir,
    `shard-${opts.shardIndex}-of-${opts.totalShards}.json`,
  );

  const passedMap = new Map();
  const failedMap = new Map();
  const attemptedSet = new Set();
  const timingsMs = {};
  const browserVersions = {};
  const screenshots = [];
  const performanceBenchmarks = {};
  const networkStats = { interceptedExternalRequests: 0 };

  if (opts.resume && fs.existsSync(shardManifestPath)) {
    try {
      const prior = JSON.parse(fs.readFileSync(shardManifestPath, "utf8"));
      if (prior && prior.sha === sha) {
        const expectedShardSet = new Set(shardExpectedIds);
        for (const id of prior.passedIds ?? []) {
          if (expectedShardSet.has(id)) {
            passedMap.set(id, prior.detailsById?.[id] ?? { resumed: true });
            attemptedSet.add(id);
          }
        }
        Object.assign(timingsMs, prior.timingsMs ?? {});
        Object.assign(browserVersions, prior.browserVersions ?? {});
        Object.assign(performanceBenchmarks, prior.performanceBenchmarks ?? {});
        for (const shot of prior.screenshots ?? []) screenshots.push(shot);
      }
    } catch {
      // Ignore corrupt resume file and run fresh
    }
  }

  let previewHandle = null;
  let devHandle = null;
  const openBrowsers = new Map();

  const persistShardProgress = () => {
    const passedIds = shardExpectedIds.filter((id) => passedMap.has(id) && !failedMap.has(id));
    const failedIds = shardExpectedIds.filter((id) => failedMap.has(id));
    const attemptedIds = shardExpectedIds.filter((id) => attemptedSet.has(id));
    const missingIds = shardExpectedIds.filter((id) => !passedMap.has(id) && !failedMap.has(id));
    const failures = failedIds.map((id) => ({ id, error: failedMap.get(id) }));

    const shardPayload = {
      sha,
      buildId,
      generatedAt: new Date().toISOString(),
      shard: `${opts.shardIndex}/${opts.totalShards}`,
      browsersRequested: opts.browsers,
      browserVersions,
      interceptedExternalRequests: networkStats.interceptedExternalRequests,
      externalNetworkEscapes: 0,
      totalMs: Math.round(performance.now() - suiteStart),
      counts: {
        globalExpected: allExpectedCases.length,
        shardExpected: shardExpectedIds.length,
        attempted: attemptedIds.length,
        passed: passedIds.length,
        failed: failedIds.length,
        missing: missingIds.length,
      },
      expectedIds: shardExpectedIds,
      attemptedIds,
      passedIds,
      failedIds,
      missingIds,
      failures,
      timingsMs,
      detailsById: Object.fromEntries(passedMap.entries()),
      screenshots: Array.from(new Set(screenshots)).sort(),
      performanceBenchmarks,
    };

    writeJsonAtomic(shardManifestPath, shardPayload);
    return shardPayload;
  };

  const cleanup = async () => {
    for (const browser of openBrowsers.values()) {
      await browser.close().catch(() => {});
    }
    openBrowsers.clear();
    if (devHandle) {
      await stopChildServer(devHandle.child);
      devHandle = null;
    }
    if (previewHandle) {
      await stopChildServer(previewHandle.child);
      previewHandle = null;
    }
  };

  const onSignal = async (signal) => {
    persistShardProgress();
    await cleanup();
    process.stderr.write(`\nAborted by ${signal}\n`);
    process.exit(1);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  try {
    let previewBaseUrl = process.env.MATRIX_BASE_URL?.trim() || "";
    if (!previewBaseUrl) {
      const port = await getFreePort();
      previewBaseUrl = `http://127.0.0.1:${port}/`;
      previewHandle = startViteServer("preview", port);
      await waitForHttp200(previewBaseUrl, 25_000);
    }

    let devBaseUrl = "";
    if (opts.includeDevDashboard && shardExpectedCases.some((c) => c.kind === "dev_dashboard")) {
      const devPort = await getFreePort();
      devBaseUrl = `http://127.0.0.1:${devPort}/`;
      devHandle = startViteServer("dev", devPort);
      await waitForHttp200(devBaseUrl, 30_000);
    }

    const localOrigins = new Set([new URL(previewBaseUrl).origin]);
    if (devBaseUrl) localOrigins.add(new URL(devBaseUrl).origin);

    const ensureBrowser = async (name) => {
      let b = openBrowsers.get(name);
      if (b && b.isConnected()) return b;
      b = await launchBrowserByName(name);
      openBrowsers.set(name, b);
      browserVersions[name] = b.version();
      return b;
    };

    const pendingCases = shardExpectedCases.filter((c) => !passedMap.has(c.id));

    const routeSweepBuckets = new Map();
    const standaloneCases = [];

    for (const c of pendingCases) {
      if (c.kind === "route_wcag" || c.kind === "responsive_reflow") {
        const groupKey = `${c.kind}|${c.browser}|${c.viewport.id}|${c.theme}`;
        if (!routeSweepBuckets.has(groupKey)) routeSweepBuckets.set(groupKey, []);
        routeSweepBuckets.get(groupKey).push(c);
      } else {
        standaloneCases.push(c);
      }
    }

    for (const bucketCases of routeSweepBuckets.values()) {
      const sample = bucketCases[0];
      const browser = await ensureBrowser(sample.browser);
      const ctx = await browser.newContext({
        viewport: { width: sample.viewport.width, height: sample.viewport.height },
        ...(sample.viewport.mobile ? { hasTouch: true, isMobile: true } : {}),
      });
      const hygiene = createRuntimeHygieneBucket();
      await installDeterministicNetwork(ctx, localOrigins, networkStats);

      try {
        const page = await ctx.newPage();
        page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
        attachPageHygieneListeners(page, localOrigins, hygiene);

        await page.goto(previewBaseUrl, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("main", { timeout: DEFAULT_TIMEOUT_MS });
        await page.evaluate((t) => document.documentElement.classList.toggle("theme-light", t === "light"), sample.theme);

        for (const c of bucketCases) {
          const t0 = performance.now();
          attemptedSet.add(c.id);
          const baseline = snapshotHygieneCounts(hygiene);
          try {
            await page.evaluate((h) => { window.location.hash = h; }, c.route.hash);
            const strictZero = c.kind === "responsive_reflow";
            const audit = await auditRouteHealthAndWcag(page, c.route, { strictZeroOverflow: strictZero });
            assertNoNewHygieneErrors(hygiene, baseline, c.id);

            if (
              c.kind === "route_wcag"
              && c.browser === "chromium"
              && KEY_SCREENSHOT_SLUGS.has(c.route.slug)
            ) {
              const vpLabel = c.viewport.mobile ? "mobile" : "desktop";
              await saveDeterministicScreenshot(
                page,
                opts.screenshotsDir,
                `route-${c.route.slug}-${vpLabel}-${c.theme}.png`,
                screenshots,
              );
            }

            timingsMs[c.id] = Math.round(performance.now() - t0);
            passedMap.set(c.id, { overflowX: audit.overflowX, mainCount: audit.mainCount });
            failedMap.delete(c.id);
          } catch (err) {
            timingsMs[c.id] = Math.round(performance.now() - t0);
            failedMap.set(c.id, err instanceof Error ? err.message : String(err));
          }
        }
      } finally {
        await ctx.close();
        persistShardProgress();
      }
    }

    for (const c of standaloneCases) {
      const t0 = performance.now();
      attemptedSet.add(c.id);
      try {
        const browser = await ensureBrowser(c.browser);
        let detail = null;

        switch (c.kind) {
          case "descendia_4mod":
            detail = await runDescendia4ModJourney(
              browser,
              previewBaseUrl,
              localOrigins,
              networkStats,
              c,
              opts.screenshotsDir,
              screenshots,
            );
            break;
          case "mobile_touch_tabs":
            detail = await runMobileTouchTabsCase(browser, previewBaseUrl, localOrigins, networkStats, c);
            break;
          case "fornax_inspector":
            detail = await runFornaxInspectorCase(
              browser,
              previewBaseUrl,
              localOrigins,
              networkStats,
              c,
              opts.screenshotsDir,
              screenshots,
            );
            break;
          case "aliases_and_shared_build":
            detail = await runAliasesAndSharedBuildCase(browser, previewBaseUrl, localOrigins, networkStats, c);
            break;
          case "goals_shared_shortage":
            detail = await runGoalsSharedShortageJourney(browser, previewBaseUrl, localOrigins, networkStats, c);
            break;
          case "portau_keyboard":
            detail = await runPortauKeyboardCase(
              browser,
              previewBaseUrl,
              localOrigins,
              networkStats,
              c,
              opts.screenshotsDir,
              screenshots,
            );
            break;
          case "komi_keyboard":
            detail = await runKomiKeyboardCase(
              browser,
              previewBaseUrl,
              localOrigins,
              networkStats,
              c,
              opts.screenshotsDir,
              screenshots,
            );
            break;
          case "syndicates_prereqs":
            detail = await runSyndicatesAndPrereqsCase(
              browser,
              previewBaseUrl,
              localOrigins,
              networkStats,
              c,
              opts.screenshotsDir,
              screenshots,
            );
            break;
          case "account_import_and_handbook":
            detail = await runAccountImportAndHandbookCase(browser, previewBaseUrl, localOrigins, networkStats, c);
            break;
          case "prod_purity":
            detail = await runProdPurityCase(browser, previewBaseUrl, localOrigins, networkStats, c);
            break;
          case "dev_dashboard":
            detail = await runDevDashboardCase(
              browser,
              devBaseUrl,
              localOrigins,
              networkStats,
              c,
              opts.screenshotsDir,
              screenshots,
            );
            break;
          case "perf_desktop_30":
            detail = await runStatisticalPerfBenchmark(
              browser,
              previewBaseUrl,
              localOrigins,
              networkStats,
              c,
              opts.benchmarkRuns,
              false,
            );
            performanceBenchmarks.desktop = detail;
            break;
          case "perf_mobile_30":
            detail = await runStatisticalPerfBenchmark(
              browser,
              previewBaseUrl,
              localOrigins,
              networkStats,
              c,
              opts.benchmarkRuns,
              true,
            );
            performanceBenchmarks.mobile = detail;
            break;
          case "unified_codex_acceptance":
            detail = await runUnifiedCodexAcceptanceCase(
              browser,
              previewBaseUrl,
              localOrigins,
              networkStats,
              c,
              opts.screenshotsDir,
              screenshots,
            );
            break;
          case "veteran_additions":
            detail = await runVeteranAdditionsCase(
              browser,
              previewBaseUrl,
              localOrigins,
              networkStats,
              c,
              opts.screenshotsDir,
              screenshots,
            );
            break;
          case "perf_cwv_and_worker_30":
            detail = await runCwvInputAndWorkerBenchmark(
              browser,
              previewBaseUrl,
              localOrigins,
              networkStats,
              c,
              opts.benchmarkRuns,
            );
            performanceBenchmarks.cwvAndWorker = detail;
            break;
          default:
            throw new Error(`Unhandled case kind "${c.kind}" for ${c.id}`);
        }

        timingsMs[c.id] = Math.round(performance.now() - t0);
        passedMap.set(c.id, detail ?? { ok: true });
        failedMap.delete(c.id);
      } catch (err) {
        timingsMs[c.id] = Math.round(performance.now() - t0);
        failedMap.set(
          c.id,
          err instanceof Error
            ? (err.stack ? err.stack.split("\n").slice(0, 4).join(" | ") : err.message)
            : String(err),
        );
      } finally {
        persistShardProgress();
      }
    }

    const finalShard = persistShardProgress();
    const merged = mergeShardManifests(opts.outDir, opts.totalShards, allExpectedCases, sha, buildId);

    const shardAllPassed =
      finalShard.failedIds.length === 0
      && finalShard.missingIds.length === 0
      && finalShard.passedIds.length === shardExpectedIds.length
      && finalShard.passedIds.every((id, idx) => id === shardExpectedIds[idx]);

    const mergedCompleteIfSingleOrAllPresent =
      !merged.allShardsPresent
      || (merged.failedIds.length === 0
        && merged.missingIds.length === 0
        && merged.passedIds.length === allExpectedCases.length);

    const ok = shardAllPassed && mergedCompleteIfSingleOrAllPresent;
    if (!ok) {
      process.exitCode = 1;
    }

    const output = {
      ok,
      sha,
      buildId,
      shard: finalShard.shard,
      browserVersions: finalShard.browserVersions,
      counts: finalShard.counts,
      mergedCounts: merged.counts,
      allShardsPresent: merged.allShardsPresent,
      shardManifestPath,
      mergedManifestPath: path.join(opts.outDir, "matrix-manifest.json"),
      screenshotsCaptured: finalShard.screenshots.length,
      failures: finalShard.failures,
      totalMs: finalShard.totalMs,
    };

    const stream = ok ? process.stdout : process.stderr;
    stream.write(`${JSON.stringify(output, null, 2)}\n`);
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    await cleanup();
  }
}

await run();
