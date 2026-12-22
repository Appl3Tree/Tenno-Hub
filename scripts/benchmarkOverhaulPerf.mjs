process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "1";

import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const { chromium } = await import("playwright");

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, "..");
const DEFAULT_TIMEOUT_MS = 25_000;
const MOBILE_CPU_THROTTLE_RATE = 4;

const TRANSPARENT_PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==",
  "base64",
);

const ROUTE_BENCHMARK_TARGETS = [
  { id: "dashboard", hash: "#/dashboard", routeKey: "dashboard", isArsenal: false, entryHash: "#/handbook", entryRouteId: "handbook" },
  { id: "world-state", hash: "#/world-state", routeKey: "world_state", isArsenal: false },
  { id: "goals", hash: "#/goals", routeKey: "goals", isArsenal: false },
  { id: "mastery", hash: "#/mastery", routeKey: "mastery", isArsenal: false },
  { id: "prereqs", hash: "#/prereqs", routeKey: "prereqs", isArsenal: false },
  { id: "syndicates", hash: "#/syndicates", routeKey: "syndicates", isArsenal: false },
  { id: "intrinsics", hash: "#/intrinsics", routeKey: "intrinsics", isArsenal: false },
  { id: "challenges", hash: "#/challenges", routeKey: "challenges", isArsenal: false },
  { id: "account-profile", hash: "#/account-profile", routeKey: "account_profile", isArsenal: false },
  { id: "handbook", hash: "#/handbook", routeKey: "handbook", isArsenal: false },
  { id: "codex", hash: "#/codex", routeKey: "codex", isArsenal: true },
  { id: "inventory", hash: "#/inventory", routeKey: "inventory", isArsenal: true },
  { id: "mods", hash: "#/mods", routeKey: "mods", isArsenal: true },
  { id: "arcanes", hash: "#/arcanes", routeKey: "arcanes", isArsenal: true },
  { id: "star-chart", hash: "#/star-chart", routeKey: "starchart", isArsenal: false },
  { id: "farming", hash: "#/farming", routeKey: "requirements", isArsenal: false },
  { id: "relic-planner", hash: "#/relic-planner", routeKey: "relic_planner", isArsenal: false },
  { id: "build-planner", hash: "#/build-planner", routeKey: "build_planner", isArsenal: false },
  { id: "portau-solver", hash: "#/portau-solver", routeKey: "portau_solver", isArsenal: false },
  { id: "komi-solver", hash: "#/komi-solver", routeKey: "komi_solver", isArsenal: false },
  { id: "imports", hash: "#/imports", routeKey: "imports", isArsenal: false },
  { id: "settings", hash: "#/settings", routeKey: "settings", isArsenal: false },
  { id: "diagnostics", hash: "#/diagnostics", routeKey: "diagnostics", isArsenal: false },
];

const SEARCH_SURFACES = [
  {
    id: "codex",
    hash: "#/codex",
    routeId: "codex",
    queries: ["Voruna", "Follie", "Atramentum", "Serration", "Energize", "Lavos"],
  },
  {
    id: "inventory",
    hash: "#/inventory",
    routeId: "inventory",
    queries: ["Braton", "Lavos", "Rubico", "Saryn", "Ignis", "Cedo"],
  },
  {
    id: "mods",
    hash: "#/mods",
    routeId: "mods",
    queries: ["Serration", "Vital Sense", "Split Chamber", "Continuity", "Stretch", "Intensify"],
  },
  {
    id: "arcanes",
    hash: "#/arcanes",
    routeId: "arcanes",
    queries: ["Energize", "Fury", "Grace", "Aegis", "Avenger", "Molt"],
  },
  {
    id: "starChart",
    hash: "#/star-chart",
    routeId: "star-chart",
    queries: ["Hydron", "Apollo", "Ukko", "E Prime", "Seimeni", "Gabii"],
  },
  {
    id: "catalogSearchPalette",
    hash: "#/dashboard",
    routeId: "dashboard",
    queries: ["Braton Prime", "Serration", "Arcane Energize", "Rhino Prime", "Lavos", "Nataruk"],
  },
];

function parseCliArgs(argv) {
  let runs = 30;
  let coldLoadRuns = 30;
  let workerRuns = 30;
  let outPath = "/tmp/tenno-overhaul-perf.json";
  let reportOnly = false;
  let baseUrl = process.env.BENCH_BASE_URL?.trim() || "";
  let repoDir = ROOT_DIR;
  let baselineReportPath = "";

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--report-only") {
      reportOnly = true;
    } else if (arg.startsWith("--runs=")) {
      runs = Number.parseInt(arg.slice("--runs=".length), 10);
    } else if (arg === "--runs" && argv[i + 1]) {
      runs = Number.parseInt(argv[++i], 10);
    } else if (arg.startsWith("--cold-runs=")) {
      coldLoadRuns = Number.parseInt(arg.slice("--cold-runs=".length), 10);
    } else if (arg === "--cold-runs" && argv[i + 1]) {
      coldLoadRuns = Number.parseInt(argv[++i], 10);
    } else if (arg.startsWith("--worker-runs=")) {
      workerRuns = Number.parseInt(arg.slice("--worker-runs=".length), 10);
    } else if (arg === "--worker-runs" && argv[i + 1]) {
      workerRuns = Number.parseInt(argv[++i], 10);
    } else if (arg.startsWith("--out=")) {
      outPath = arg.slice("--out=".length).trim();
    } else if (arg === "--out" && argv[i + 1]) {
      outPath = argv[++i].trim();
    } else if (arg.startsWith("--base-url=")) {
      baseUrl = arg.slice("--base-url=".length).trim();
    } else if (arg === "--base-url" && argv[i + 1]) {
      baseUrl = argv[++i].trim();
    } else if (arg.startsWith("--repo-dir=")) {
      repoDir = path.resolve(arg.slice("--repo-dir=".length).trim());
    } else if (arg === "--repo-dir" && argv[i + 1]) {
      repoDir = path.resolve(argv[++i].trim());
    } else if (arg.startsWith("--baseline-report=")) {
      baselineReportPath = path.resolve(arg.slice("--baseline-report=".length).trim());
    } else if (arg === "--baseline-report" && argv[i + 1]) {
      baselineReportPath = path.resolve(argv[++i].trim());
    } else if (arg === "--help" || arg === "-h") {
      process.stdout.write(
        "Usage: node scripts/benchmarkOverhaulPerf.mjs [--runs=30] [--cold-runs=30] [--worker-runs=30] [--out=/tmp/tenno-overhaul-perf.json] [--report-only] [--base-url=URL] [--repo-dir=DIR] [--baseline-report=FILE]\n",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  if (!Number.isInteger(runs) || runs < 1) {
    throw new Error(`Invalid --runs value: ${runs}`);
  }
  if (!Number.isInteger(coldLoadRuns) || coldLoadRuns < 1) {
    throw new Error(`Invalid --cold-runs value: ${coldLoadRuns}`);
  }
  if (!Number.isInteger(workerRuns) || workerRuns < 1) {
    throw new Error(`Invalid --worker-runs value: ${workerRuns}`);
  }
  if (!outPath) {
    throw new Error("Missing output path for --out");
  }

  return {
    runs,
    coldLoadRuns,
    workerRuns,
    outPath: path.resolve(outPath),
    reportOnly,
    baseUrl,
    repoDir,
    baselineReportPath,
  };
}

function roundTo(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function percentileNearestRank(sortedValues, p) {
  if (sortedValues.length === 0) return 0;
  const idx = Math.min(sortedValues.length - 1, Math.max(0, Math.ceil(p * sortedValues.length) - 1));
  return sortedValues[idx];
}

function summarizeDistribution(values, longTasks = null, decimals = 2) {
  if (!Array.isArray(values) || values.length === 0) {
    return {
      count: 0,
      min: 0,
      p50: 0,
      p75: 0,
      p95: 0,
      max: 0,
      mean: 0,
      ...(Array.isArray(longTasks)
        ? { longTaskP50Ms: 0, longTaskP75Ms: 0, longTaskP95Ms: 0, longTaskMaxMs: 0 }
        : {}),
    };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const summary = {
    count: sorted.length,
    min: roundTo(sorted[0], decimals),
    p50: roundTo(percentileNearestRank(sorted, 0.5), decimals),
    p75: roundTo(percentileNearestRank(sorted, 0.75), decimals),
    p95: roundTo(percentileNearestRank(sorted, 0.95), decimals),
    max: roundTo(sorted[sorted.length - 1], decimals),
    mean: roundTo(sum / sorted.length, decimals),
  };

  if (Array.isArray(longTasks)) {
    const sortedLt = [...longTasks].sort((a, b) => a - b);
    summary.longTaskP50Ms = roundTo(percentileNearestRank(sortedLt, 0.5), 2);
    summary.longTaskP75Ms = roundTo(percentileNearestRank(sortedLt, 0.75), 2);
    summary.longTaskP95Ms = roundTo(percentileNearestRank(sortedLt, 0.95), 2);
    summary.longTaskMaxMs = roundTo(sortedLt[sortedLt.length - 1] ?? 0, 2);
  }

  return summary;
}

function readGitSha(shortFlag = false, cwd = ROOT_DIR) {
  try {
    const cmd = shortFlag ? "git rev-parse --short HEAD" : "git rev-parse HEAD";
    return execSync(cmd, { cwd, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "unknown";
  }
}

function extractBuildIdFromHtml(html) {
  const match = html.match(/<meta\s+name=["']wfpt-build-id["']\s+content=["']([^"']+)["']/i);
  return match?.[1]?.trim() || "";
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("Failed to allocate free TCP port")));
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

async function waitForPreviewReady(port, timeoutMs = 20_000) {
  const candidates = [
    `http://127.0.0.1:${port}/Tenno-Hub/`,
    `http://127.0.0.1:${port}/`,
  ];
  const deadline = Date.now() + timeoutMs;
  let lastError = null;

  while (Date.now() < deadline) {
    for (const candidate of candidates) {
      try {
        const res = await fetch(candidate, { redirect: "follow" });
        if (res.status === 200) {
          const html = await res.text();
          return {
            appUrl: res.url.endsWith("/") ? res.url : `${res.url}/`,
            html,
          };
        }
        lastError = new Error(`HTTP ${res.status} from ${candidate}`);
      } catch (err) {
        lastError = err;
      }
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Preview server failed to become ready: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

function startPreviewServer(port, repoDir = ROOT_DIR) {
  const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
  const child = spawn(
    npxCmd,
    ["vite", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
    {
      cwd: repoDir,
      stdio: ["ignore", "pipe", "pipe"],
      detached: process.platform !== "win32",
    },
  );

  let logs = "";
  const append = (chunk) => {
    logs = (logs + chunk.toString()).slice(-8000);
  };
  child.stdout?.on("data", append);
  child.stderr?.on("data", append);

  return { child, getLogs: () => logs };
}

async function stopPreviewServer(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const pid = child.pid;
  if (!pid) return;

  const signalGroup = (sig) => {
    try {
      if (process.platform !== "win32") process.kill(-pid, sig);
      else child.kill(sig);
    } catch {
      try {
        child.kill(sig);
      } catch {}
    }
  };

  signalGroup("SIGTERM");
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      signalGroup("SIGKILL");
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
          version: match ? Number(match[1]) : 0,
          isFull: e.name.startsWith("chromium-"),
          dir: path.join(root, e.name),
        };
      })
      .sort((a, b) => (b.version !== a.version ? b.version - a.version : Number(b.isFull) - Number(a.isFull)));

    for (const entry of browserDirs) {
      for (const rel of [
        ["chrome-linux64", "chrome"],
        ["chrome-linux", "chrome"],
        ["chrome-linux64", "chrome-headless-shell"],
        ["chrome-linux", "chrome-headless-shell"],
      ]) {
        const full = path.join(entry.dir, ...rel);
        if (fs.existsSync(full)) candidates.push(full);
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
    for (const executablePath of findCachedChromiumExecutables()) {
      try {
        return await chromium.launch({ headless: true, executablePath });
      } catch {}
    }
    throw primaryErr;
  }
}

function isLocalUrl(urlString, localOrigin) {
  try {
    const parsed = new URL(urlString);
    return parsed.origin === localOrigin || parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  } catch {
    return true;
  }
}

function buildMockWorldState() {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const startIso = new Date(nowMs - 30 * 60_000).toISOString();
  const expiryIso = new Date(nowMs + 4 * 3_600_000).toISOString();
  return {
    timestamp: nowIso,
    cetusCycle: { state: "day", expiry: expiryIso, timeLeft: "4h", isDay: true },
    vallisCycle: { state: "warm", expiry: expiryIso, timeLeft: "4h", isWarm: true },
    cambionCycle: { state: "fass", expiry: expiryIso, timeLeft: "4h" },
    earthCycle: { state: "day", expiry: expiryIso, timeLeft: "4h", isDay: true },
    duviriCycle: {
      state: "joy",
      expiry: expiryIso,
      choices: [
        { category: "normal", categoryKey: "EXC_NORMAL", choices: ["Excalibur", "Mag", "Volt"] },
        { category: "hard", categoryKey: "EXC_HARD", choices: ["Braton", "Lato", "Skana", "Paris", "Kunai"] },
      ],
    },
    sortie: {
      boss: "General Sargas Ruk",
      faction: "Grineer",
      activation: startIso,
      expiry: expiryIso,
      expired: false,
      variants: [
        { missionType: "Exterminate", modifier: "Augmented Enemy Armor", modifierDescription: "", node: "E Prime (Earth)" },
      ],
    },
    fissures: [
      {
        id: "bench-fissure-lith",
        node: "E Prime (Earth)",
        nodeKey: "SolNode27",
        missionType: "Exterminate",
        enemy: "Grineer",
        tier: "Lith",
        tierNum: 1,
        activation: startIso,
        expiry: expiryIso,
        isStorm: false,
        isHard: false,
        expired: false,
      },
      {
        id: "bench-fissure-axi",
        node: "Apollo (Lua)",
        nodeKey: "SolNode306",
        missionType: "Disruption",
        enemy: "Corpus",
        tier: "Axi",
        tierNum: 4,
        activation: startIso,
        expiry: expiryIso,
        isStorm: false,
        isHard: false,
        expired: false,
      },
    ],
    syndicateMissions: [
      {
        id: "bench-ostron",
        syndicate: "Ostrons",
        activation: startIso,
        expiry: expiryIso,
        nodes: [],
        jobs: [
          {
            id: "bench-job-1",
            type: "Capture the Grineer Commander",
            enemyLevels: [5, 15],
            standingStages: [500, 1000],
            rewardPool: ["Aya", "Gara Chassis Blueprint"],
          },
        ],
      },
    ],
    alerts: [
      {
        id: "bench-alert-1",
        activation: startIso,
        expiry: expiryIso,
        mission: {
          node: "E Prime (Earth)",
          type: "Exterminate",
          faction: "Grineer",
          minEnemyLevel: 10,
          maxEnemyLevel: 15,
          reward: {
            asString: "Orokin Catalyst Blueprint",
            items: ["Orokin Catalyst Blueprint"],
            countedItems: [],
            credits: 10000,
          },
        },
      },
    ],
    invasions: [
      {
        id: "bench-invasion-1",
        node: "Seimeni (Ceres)",
        nodeKey: "SolNode146",
        desc: "Grineer Offensive",
        completed: false,
        completion: 55,
        count: 55,
        requiredRuns: 100,
        eta: "4h",
        isAttackerWinning: true,
        rewardTypes: ["forma"],
        attackingFaction: "Grineer",
        defendingFaction: "Corpus",
        attackerReward: { asString: "Forma Blueprint", items: ["Forma Blueprint"], countedItems: [], credits: 0 },
        defenderReward: { asString: "Fieldron", items: ["Fieldron"], countedItems: [], credits: 0 },
        vsInfestation: false,
      },
    ],
    voidTrader: {
      character: "Baro Ki'Teer",
      location: "Larunda Relay (Mercury)",
      activation: startIso,
      expiry: expiryIso,
      active: true,
      completed: false,
      inventory: [{ item: "Primed Continuity", ducats: 350, credits: 100000 }],
      schedule: [],
    },
    events: [],
    archimedeas: [],
    dailyDeals: [],
    globalUpgrades: [],
    news: [],
    kuva: [],
    persistentEnemies: [],
    flashSales: [],
    conclaveChallenges: [],
  };
}

function buildSeededPersistedState() {
  const iso = "2026-01-15T12:00:00.000Z";
  const state = {
    meta: {
      schemaVersion: 2,
      createdAtIso: iso,
      updatedAtIso: iso,
    },
    player: {
      platform: "PC",
      accountId: "",
      displayName: "BenchTenno",
      masteryRank: 18,
    },
    ui: {
      activePage: "dashboard",
      expandedGoalNodes: {},
    },
    prereqs: {
      completed: {
        quest_awakening: true,
        quest_vors_prize: true,
        quest_once_awake: true,
        quest_the_archwing: true,
        quest_heart_of_deimos: true,
        junction_venus_earth: true,
        junction_mercury_venus: true,
        junction_earth_mars: true,
        junction_mars_phobos: true,
        junction_mars_ceres: true,
        junction_ceres_jupiter: true,
        junction_jupiter_europa: true,
      },
    },
    inventory: {
      credits: 1_250_000,
      platinum: 140,
      counts: {
        "items:/Lotus/Types/Items/MiscItems/OrokinCell": 4,
        "items:/Lotus/Types/Items/MiscItems/Neurodes": 6,
      },
      customRivens: [],
      alecaFrameUnresolvedRecords: [],
    },
    syndicates: [
      { id: "syndicate_steel_meridian", name: "Steel Meridian", rank: 3, standing: 24_000, pledged: true },
      { id: "syndicate_arbiters_of_hexis", name: "Arbiters of Hexis", rank: 2, standing: 12_500, pledged: false },
      { id: "syndicate_cephalon_suda", name: "Cephalon Suda", rank: 2, standing: 18_000, pledged: false },
      { id: "syndicate_ostron", name: "Ostron", rank: 3, standing: 15_000, pledged: false },
    ],
    dailyTasks: [],
    resetChecklist: {
      primaryDailyResetKey: "2026-01-15",
      secondaryDailyResetKey: "2026-01-15",
      weeklyMondayResetKey: "2026-W03",
      weeklyFridayResetKey: "2026-W03-F",
      timeMode: "utc",
      completedPrimaryDaily: [],
      completedSecondaryDaily: [],
      completedWeeklyMonday: [],
      completedWeeklyFriday: [],
    },
    goals: [
      {
        id: "bench-goal-braton-prime",
        type: "item",
        catalogId: "items:/Lotus/Weapons/Tenno/Rifle/BratonPrime",
        qty: 1,
        isActive: true,
        createdAtIso: iso,
        updatedAtIso: iso,
      },
      {
        id: "bench-goal-lavos-prime",
        type: "item",
        catalogId: "items:/Lotus/Powersuits/Alchemist/LavosPrime",
        qty: 1,
        isActive: true,
        createdAtIso: iso,
        updatedAtIso: iso,
      },
      {
        id: "bench-goal-lavos",
        type: "item",
        catalogId: "items:/Lotus/Powersuits/Alchemist/Alchemist",
        qty: 1,
        isActive: true,
        createdAtIso: iso,
        updatedAtIso: iso,
      },
      {
        id: "bench-goal-nova",
        type: "item",
        catalogId: "items:/Lotus/Powersuits/AntiMatter/Anti",
        qty: 1,
        isActive: true,
        createdAtIso: iso,
        updatedAtIso: iso,
      },
    ],
    mastery: {
      xpByItem: {},
      mastered: {},
      overLevelMastered: {},
    },
    missions: {
      completesByTag: {},
      nodeCompleted: {},
      steelPathNodeCompleted: {},
    },
  };

  return { state: { state }, version: 9 };
}

const BROWSER_PERF_HELPERS_SOURCE = `
(() => {
  if (window.__tennoPerfInstalled) return;
  window.__tennoPerfInstalled = true;
  window.__routeLongTasks = [];
  window.__webVitals = {
    lcpMs: 0,
    cls: 0,
    clsEntries: [],
    longTasks: [],
  };

  if (typeof PerformanceObserver !== "undefined") {
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const item = { start: entry.startTime, duration: entry.duration };
          window.__routeLongTasks.push(item);
          window.__webVitals.longTasks.push(item);
        }
      }).observe({ type: "longtask", buffered: true });
    } catch {}

    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const candidate = entry.renderTime || entry.loadTime || entry.startTime || 0;
          if (candidate > window.__webVitals.lcpMs) {
            window.__webVitals.lcpMs = candidate;
          }
        }
      }).observe({ type: "largest-contentful-paint", buffered: true });
    } catch {}

    try {
      let sessionValue = 0;
      let sessionEntries = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.hadRecentInput) continue;
          const first = sessionEntries[0];
          const prev = sessionEntries[sessionEntries.length - 1];
          if (
            sessionValue > 0 &&
            prev &&
            first &&
            entry.startTime - prev.startTime < 1000 &&
            entry.startTime - first.startTime < 5000
          ) {
            sessionValue += entry.value;
            sessionEntries.push(entry);
          } else {
            sessionValue = entry.value;
            sessionEntries = [entry];
          }
          if (sessionValue > window.__webVitals.cls) {
            window.__webVitals.cls = sessionValue;
          }
        }
      }).observe({ type: "layout-shift", buffered: true });
    } catch {}
  }

  window.__afterNextPaint = () =>
    new Promise((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => resolve(performance.now()));
      });
    });

  window.__isRouteUsable = (routeId) => {
    const routeKeyMap = {
      dashboard: "dashboard",
      "world-state": "world_state",
      goals: "goals",
      mastery: "mastery",
      prereqs: "prereqs",
      syndicates: "syndicates",
      intrinsics: "intrinsics",
      challenges: "challenges",
      "account-profile": "account_profile",
      handbook: "handbook",
      codex: "codex",
      inventory: "inventory",
      mods: "mods",
      arcanes: "arcanes",
      "star-chart": "starchart",
      farming: "requirements",
      "relic-planner": "relic_planner",
      "build-planner": "build_planner",
      "portau-solver": "portau_solver",
      "komi-solver": "komi_solver",
      imports: "imports",
      settings: "settings",
      diagnostics: "diagnostics",
    };
    const expectedRouteKey = routeKeyMap[routeId] || routeId;
    const main = document.querySelector('main[data-active-route="' + expectedRouteKey + '"]');
    if (!main) return false;
    if (main.querySelector('[aria-busy="true"]')) return false;
    const text = (main.innerText || "").trim();
    if (
      !text ||
      text.includes("Loading workspace...") ||
      text.includes("Loading diagnostics") ||
      text.includes("Syncing live Origin System") ||
      text.includes("Preparing daily resets")
    ) {
      return false;
    }
    const headings = main.querySelectorAll("h1, h2");
    if (headings.length === 0) return false;

    switch (routeId) {
      case "dashboard":
        return (
          main.querySelectorAll("button, a").length >= 10 &&
          /Sortie|Fissures|Invasions|Baro|Plains of Eidolon|Today/i.test(text) &&
          text.length > 220
        );
      case "codex": {
        const input = main.querySelector('input[aria-label="Search all Codex collectibles"]');
        const scrollport = main.querySelector("[data-collection-scrollport]");
        if (!input || !scrollport) return false;
        const cards = scrollport.querySelectorAll("[data-codex-cid], article, [role='row']");
        return cards.length >= 3 && (scrollport.innerText || "").trim().length > 80;
      }
      case "inventory": {
        const input = main.querySelector('input[aria-label="Search inventory items"]');
        const scrollport = main.querySelector("[data-collection-scrollport]");
        if (!input || !scrollport) return false;
        const rowControls = scrollport.querySelectorAll('button[title="Click for details"], article, div.grid.items-center, div.rounded-2xl.border');
        return rowControls.length >= 3 && (scrollport.innerText || "").trim().length > 80;
      }
      case "mods": {
        const input = main.querySelector('input[aria-label="Search mod catalog"]');
        const scrollport = main.querySelector("[data-collection-scrollport]");
        if (!input || !scrollport) return false;
        const rows = scrollport.querySelectorAll('[role="row"], article');
        return rows.length >= 3 && (scrollport.innerText || "").trim().length > 80;
      }
      case "arcanes": {
        const input = main.querySelector('input[aria-label="Search arcane catalog"]');
        const scrollport = main.querySelector("[data-collection-scrollport]");
        if (!input || !scrollport) return false;
        const rows = scrollport.querySelectorAll('[role="row"], article');
        return rows.length >= 3 && (scrollport.innerText || "").trim().length > 80;
      }
      case "world-state":
        return (
          main.querySelectorAll("button").length >= 5 &&
          /Plains of Eidolon|Cetus|Orb Vallis|Cambion Drift|Sargas Ruk|Fissures/i.test(text)
        );
      case "star-chart": {
        const svgShapes = main.querySelectorAll("svg circle, svg path, svg image, svg [aria-label^='Select ']");
        const listChecks = main.querySelectorAll('input[type="checkbox"]');
        return (svgShapes.length >= 10 || listChecks.length >= 5) && (Boolean(main.querySelector('svg [aria-label="Select Earth"]')) || /Origin System|Earth|Venus/i.test(text));
      }
      case "farming":
        return (
          main.querySelectorAll("button").length >= 6 &&
          /Overlap|Targeted|remaining|routes/i.test(text) &&
          text.length > 180
        );
      case "relic-planner":
        return (
          main.querySelectorAll("button").length >= 8 &&
          /Goal Tracker|Relic Farming|Void Trace Calc/i.test(text) &&
          text.length > 180
        );
      case "build-planner": {
        const trigger = main.querySelector('button[aria-controls="wf-weapon-selector-panel"]');
        return Boolean(trigger) && main.querySelectorAll("button").length >= 8 && text.length > 120;
      }
      case "syndicates":
        return (
          main.querySelectorAll("button").length >= 8 &&
          /Steel Meridian|Arbiters of Hexis|Cephalon Suda|standing/i.test(text)
        );
      case "goals":
        return (
          main.querySelectorAll("button").length >= 6 &&
          /Braton Prime|Lavos|Shopping|Syndicate/i.test(text) &&
          text.length > 150
        );
      case "mastery":
        return (
          main.querySelectorAll("button").length >= 6 &&
          /Mastery|XP|Rank/i.test(text) &&
          text.length > 120
        );
      case "prereqs":
        return (
          main.querySelectorAll("button, input").length >= 6 &&
          /Awakening|Vor|Junction|Quests/i.test(text) &&
          text.length > 150
        );
      case "intrinsics":
        return (
          main.querySelectorAll("button").length >= 6 &&
          /Tactical|Piloting|Gunnery|Drifter|Proxima/i.test(text) &&
          text.length > 120
        );
      case "challenges":
        return (
          main.querySelectorAll("button, input").length >= 6 &&
          /Combat|Mastery|Exploration|Challenges/i.test(text) &&
          text.length > 150
        );
      case "account-profile":
        return (
          main.querySelectorAll("button").length >= 2 &&
          /Account|Progression|Equipment|Import/i.test(text) &&
          text.length > 100
        );
      case "handbook":
        return (
          main.querySelectorAll("button, a").length >= 4 &&
          /Quick Start|Handbook|Mastery|Progression/i.test(text) &&
          text.length > 200
        );
      case "portau-solver":
        return (
          main.querySelectorAll("button, select").length >= 8 &&
          /Portau|Hand|Board|House/i.test(text) &&
          text.length > 120
        );
      case "komi-solver":
        return (
          main.querySelectorAll("button").length >= 25 &&
          /Komi|captures|House|You/i.test(text)
        );
      case "imports":
        return (
          main.querySelectorAll("button, input, textarea").length >= 5 &&
          /Warframe|AlecaFrame|Backup|Profile/i.test(text) &&
          text.length > 120
        );
      case "settings":
        return (
          main.querySelectorAll('[role="switch"], select, button').length >= 6 &&
          /Timezone|Theme|Danger Zone|About/i.test(text)
        );
      case "diagnostics":
        return (
          main.querySelectorAll("button").length >= 3 &&
          /Diagnostics|Defects|Acquisition|Coverage|Audit|Completeness/i.test(text) &&
          text.length > 120
        );
      default:
        return text.length > 100;
    }
  };
})();
`;

async function configureBenchmarkContext(context, localOrigin, mockWorldState, persistedProfile, options = {}) {
  const { seedProfile = true } = options;

  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = req.url();
    if (isLocalUrl(url, localOrigin) || url.startsWith("data:") || url.startsWith("blob:")) {
      await route.continue();
      return;
    }

    if (/^https:\/\/api\.warframestat\.us\//i.test(url)) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify(mockWorldState),
      });
      return;
    }

    if (/^https:\/\/(api|content)(-[a-z0-9]+)?\.warframe\.com\//i.test(url)) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: "{}",
      });
      return;
    }

    const resourceType = req.resourceType();
    if (
      resourceType === "image" ||
      /^https:\/\/(cdn\.warframestat\.us|raw\.githubusercontent\.com|[^/]*wikia\.nocookie\.net)\//i.test(url) ||
      /\.(?:png|jpe?g|webp|gif|svg|ico)(?:\?|$)/i.test(url)
    ) {
      await route.fulfill({
        status: 200,
        contentType: "image/png",
        headers: {
          "access-control-allow-origin": "*",
          "cache-control": "public, max-age=31536000, immutable",
        },
        body: TRANSPARENT_PNG_1X1,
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

  if (seedProfile) {
    await context.addInitScript((payload) => {
      if (!window.localStorage.getItem("wf_tracker_state_v3")) {
        window.localStorage.setItem("wf_tracker_state_v3", JSON.stringify(payload));
      }
    }, persistedProfile);
  }

  await context.addInitScript(BROWSER_PERF_HELPERS_SOURCE);
}

function attachRuntimeHygieneTrackers(page, localOrigin, errorBag) {
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      const locUrl = msg.location()?.url ?? "";
      if (text.startsWith("Failed to load resource:") && locUrl && !isLocalUrl(locUrl, localOrigin)) return;
      errorBag.consoleErrors.push(locUrl ? `${text} (${locUrl})` : text);
    }
  });
  page.on("pageerror", (err) => {
    errorBag.pageErrors.push(err instanceof Error ? err.message : String(err));
  });
  page.on("response", (res) => {
    const url = res.url();
    if (res.status() >= 400 && isLocalUrl(url, localOrigin)) {
      errorBag.localHttpErrors.push(`${res.status()} ${url}`);
    }
  });
  page.on("requestfailed", (req) => {
    const url = req.url();
    const reason = req.failure()?.errorText ?? "unknown";
    if (reason === "net::ERR_ABORTED") return;
    if (isLocalUrl(url, localOrigin)) {
      errorBag.localHttpErrors.push(`FAILED ${url}: ${reason}`);
    }
  });
}

async function createDeviceContext(browser, deviceKind, localOrigin, mockWorldState, persistedProfile, options = {}) {
  const contextOptions =
    deviceKind === "mobile"
      ? {
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
          deviceScaleFactor: 3,
        }
      : {
          viewport: { width: 1440, height: 900 },
          deviceScaleFactor: 1,
        };

  const context = await browser.newContext(contextOptions);
  await configureBenchmarkContext(context, localOrigin, mockWorldState, persistedProfile, options);
  return context;
}

async function createPreparedPage(context, deviceKind, localOrigin, errorBag) {
  const page = await context.newPage();
  page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
  attachRuntimeHygieneTrackers(page, localOrigin, errorBag);

  let cdp = null;
  if (deviceKind === "mobile") {
    cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: MOBILE_CPU_THROTTLE_RATE });
  }
  return { page, cdp };
}

async function waitForUsableRoute(page, routeId, timeoutMs = DEFAULT_TIMEOUT_MS) {
  await page.waitForFunction(
    (id) => typeof window.__isRouteUsable === "function" && window.__isRouteUsable(id),
    routeId,
    { timeout: timeoutMs },
  );
}

async function measureSingleDocumentLoad(page, entryUrl, localOrigin) {
  const byteTotals = {
    jsBytes: 0,
    cssBytes: 0,
    dataBytes: 0,
    otherBytes: 0,
    totalBytes: 0,
    responseCount: 0,
  };
  const pendingBodyReads = [];

  const onResponse = (res) => {
    const url = res.url();
    if (!isLocalUrl(url, localOrigin)) return;
    byteTotals.responseCount += 1;
    pendingBodyReads.push(
      (async () => {
        let size = 0;
        const headerLen = Number.parseInt(res.headers()["content-length"] ?? "", 10);
        if (Number.isFinite(headerLen) && headerLen >= 0) {
          size = headerLen;
        } else {
          try {
            const buf = await res.body();
            size = buf.byteLength;
          } catch {
            size = 0;
          }
        }
        const pathname = new URL(url).pathname.toLowerCase();
        if (pathname.endsWith(".js") || pathname.endsWith(".mjs")) byteTotals.jsBytes += size;
        else if (pathname.endsWith(".css")) byteTotals.cssBytes += size;
        else if (pathname.endsWith(".json") || pathname.endsWith(".gz")) byteTotals.dataBytes += size;
        else byteTotals.otherBytes += size;
        byteTotals.totalBytes += size;
      })(),
    );
  };

  page.on("response", onResponse);
  const navStart = performance.now();
  try {
    await page.goto(`${entryUrl}#/dashboard`, { waitUntil: "domcontentloaded" });
    const metrics = await page.evaluate(async (timeoutMs) => {
      const deadline = performance.now() + timeoutMs;
      while (!window.__isRouteUsable("dashboard")) {
        if (performance.now() > deadline) {
          throw new Error("Timed out waiting for usable Dashboard content on initial load");
        }
        await new Promise((r) => requestAnimationFrame(r));
      }
      const paintedAt = await window.__afterNextPaint();
      await new Promise((r) => setTimeout(r, 50));
      const vitals = window.__webVitals || { lcpMs: 0, cls: 0, longTasks: [] };
      const longTaskMaxMs = (vitals.longTasks || []).reduce((m, item) => Math.max(m, item.duration || 0), 0);
      return {
        inPageUsableMs: paintedAt,
        lcpMs: vitals.lcpMs > 0 ? vitals.lcpMs : paintedAt,
        cls: vitals.cls || 0,
        longTaskMaxMs,
      };
    }, DEFAULT_TIMEOUT_MS);

    const wallUsableMs = performance.now() - navStart;
    await Promise.allSettled(pendingBodyReads);

    return {
      usableMs: roundTo(Math.max(metrics.inPageUsableMs, Math.min(wallUsableMs, metrics.inPageUsableMs + 250)), 2),
      wallUsableMs: roundTo(wallUsableMs, 2),
      lcpMs: roundTo(metrics.lcpMs, 2),
      cls: roundTo(metrics.cls, 4),
      longTaskMaxMs: roundTo(metrics.longTaskMaxMs, 2),
      transferBytes: byteTotals,
    };
  } finally {
    page.off("response", onResponse);
  }
}

async function runInitialDocumentLoadBenchmark(
  browser,
  deviceKind,
  entryUrl,
  localOrigin,
  mockWorldState,
  persistedProfile,
  coldRuns,
  warmRuns,
  errorBag,
) {
  const coldSamples = [];
  for (let i = 0; i < coldRuns; i += 1) {
    const ctx = await createDeviceContext(browser, deviceKind, localOrigin, mockWorldState, persistedProfile);
    try {
      const { page } = await createPreparedPage(ctx, deviceKind, localOrigin, errorBag);
      const sample = await measureSingleDocumentLoad(page, entryUrl, localOrigin);
      coldSamples.push(sample);
    } finally {
      await ctx.close();
    }
  }

  const warmSamples = [];
  const warmCtx = await createDeviceContext(browser, deviceKind, localOrigin, mockWorldState, persistedProfile);
  try {
    {
      const { page: primePage } = await createPreparedPage(warmCtx, deviceKind, localOrigin, errorBag);
      await measureSingleDocumentLoad(primePage, entryUrl, localOrigin);
      await primePage.close();
    }
    for (let i = 0; i < warmRuns; i += 1) {
      const { page } = await createPreparedPage(warmCtx, deviceKind, localOrigin, errorBag);
      try {
        const sample = await measureSingleDocumentLoad(page, entryUrl, localOrigin);
        warmSamples.push(sample);
      } finally {
        await page.close();
      }
    }
  } finally {
    await warmCtx.close();
  }

  const summarizeLoadSet = (samples) => {
    const avgBytes = (key) =>
      samples.length === 0
        ? 0
        : Math.round(samples.reduce((sum, s) => sum + (s.transferBytes[key] || 0), 0) / samples.length);

    return {
      usableMs: summarizeDistribution(
        samples.map((s) => s.usableMs),
        samples.map((s) => s.longTaskMaxMs),
      ),
      lcpMs: summarizeDistribution(samples.map((s) => s.lcpMs)),
      cls: summarizeDistribution(
        samples.map((s) => s.cls),
        null,
        4,
      ),
      transferBytesAvg: {
        jsBytes: avgBytes("jsBytes"),
        cssBytes: avgBytes("cssBytes"),
        dataBytes: avgBytes("dataBytes"),
        otherBytes: avgBytes("otherBytes"),
        totalBytes: avgBytes("totalBytes"),
        responseCount: avgBytes("responseCount"),
      },
    };
  };

  const allSamples = [...coldSamples, ...warmSamples];
  return {
    cold: summarizeLoadSet(coldSamples),
    warm: summarizeLoadSet(warmSamples),
    combined: {
      lcpMs: summarizeDistribution(allSamples.map((s) => s.lcpMs)),
      cls: summarizeDistribution(
        allSamples.map((s) => s.cls),
        null,
        4,
      ),
    },
  };
}

async function measureInPageRouteSwitch(page, target) {
  return page.evaluate(
    async ({ routeId, targetHash, timeoutMs }) => {
      window.__routeLongTasks = [];
      const start = performance.now();
      window.location.hash = targetHash;

      await new Promise((resolve, reject) => {
        const deadline = performance.now() + timeoutMs;
        const poll = () => {
          if (window.__isRouteUsable(routeId)) {
            resolve();
            return;
          }
          if (performance.now() > deadline) {
            reject(new Error(`Timed out waiting for usable content on route ${routeId} (${targetHash})`));
            return;
          }
          requestAnimationFrame(poll);
        };
        poll();
      });

      const paintedAt = await window.__afterNextPaint();
      const longTasks = Array.isArray(window.__routeLongTasks) ? window.__routeLongTasks : [];
      const maxLongTaskMs = longTasks.reduce((max, entry) => Math.max(max, entry.duration || 0), 0);

      return {
        ms: Math.max(0, paintedAt - start),
        longTaskCount: longTasks.length,
        longTaskMaxMs: maxLongTaskMs,
      };
    },
    { routeId: target.id, targetHash: target.hash, timeoutMs: DEFAULT_TIMEOUT_MS },
  );
}

async function runRouteSwitchingBenchmark(
  browser,
  deviceKind,
  entryUrl,
  localOrigin,
  mockWorldState,
  persistedProfile,
  totalPairs,
  errorBag,
) {
  const pairCount =
    totalPairs >= 30
      ? Math.max(totalPairs, ROUTE_BENCHMARK_TARGETS.length * 2)
      : Math.max(totalPairs, ROUTE_BENCHMARK_TARGETS.length);
  const allCold = [];
  const allWarm = [];
  const perRouteRaw = new Map(ROUTE_BENCHMARK_TARGETS.map((t) => [t.id, { cold: [], warm: [] }]));

  for (let i = 0; i < pairCount; i += 1) {
    const target = ROUTE_BENCHMARK_TARGETS[i % ROUTE_BENCHMARK_TARGETS.length];
    const startHash = target.entryHash || "#/dashboard";
    const startRouteId = target.entryRouteId || "dashboard";
    const ctx = await createDeviceContext(browser, deviceKind, localOrigin, mockWorldState, persistedProfile);
    try {
      const { page } = await createPreparedPage(ctx, deviceKind, localOrigin, errorBag);
      await page.goto(`${entryUrl}${startHash}`, { waitUntil: "domcontentloaded" });
      await waitForUsableRoute(page, startRouteId);

      const cold = await measureInPageRouteSwitch(page, target);
      await page.evaluate((returnHash) => {
        window.location.hash = returnHash;
      }, startHash);
      await waitForUsableRoute(page, startRouteId);
      await page.evaluate(() => window.__afterNextPaint());

      const warm = await measureInPageRouteSwitch(page, target);

      const coldRecord = { route: target.id, isArsenal: target.isArsenal, ...cold };
      const warmRecord = { route: target.id, isArsenal: target.isArsenal, ...warm };
      allCold.push(coldRecord);
      allWarm.push(warmRecord);
      perRouteRaw.get(target.id).cold.push(coldRecord);
      perRouteRaw.get(target.id).warm.push(warmRecord);
    } finally {
      await ctx.close();
    }
  }

  const byRoute = {};
  for (const target of ROUTE_BENCHMARK_TARGETS) {
    const bucket = perRouteRaw.get(target.id);
    byRoute[target.id] = {
      cold: summarizeDistribution(
        bucket.cold.map((r) => r.ms),
        bucket.cold.map((r) => r.longTaskMaxMs),
      ),
      warm: summarizeDistribution(
        bucket.warm.map((r) => r.ms),
        bucket.warm.map((r) => r.longTaskMaxMs),
      ),
    };
  }

  const arsenalCold = allCold.filter((r) => r.isArsenal);
  const arsenalWarm = allWarm.filter((r) => r.isArsenal);

  return {
    pairCount,
    cold: summarizeDistribution(
      allCold.map((r) => r.ms),
      allCold.map((r) => r.longTaskMaxMs),
    ),
    warm: summarizeDistribution(
      allWarm.map((r) => r.ms),
      allWarm.map((r) => r.longTaskMaxMs),
    ),
    arsenal: {
      cold: summarizeDistribution(
        arsenalCold.map((r) => r.ms),
        arsenalCold.map((r) => r.longTaskMaxMs),
      ),
      warm: summarizeDistribution(
        arsenalWarm.map((r) => r.ms),
        arsenalWarm.map((r) => r.longTaskMaxMs),
      ),
    },
    byRoute,
  };
}

async function runSingleSurfaceSearchBenchmark(page, surface, runs) {
  await page.evaluate((targetHash) => {
    window.location.hash = targetHash;
  }, surface.hash);
  await waitForUsableRoute(page, surface.routeId);
  await page.evaluate(() => window.__afterNextPaint());

  if (surface.id === "starChart") {
    const listBtn = page.locator("main button").filter({ hasText: /^List$/ }).first();
    if (await listBtn.isVisible().catch(() => false)) {
      await listBtn.click();
    }
  }

  const isLedgerSurface = surface.id === "codex" || surface.id === "inventory" || surface.id === "mods" || surface.id === "arcanes";

  const visibleCatalogSearchCount =
    surface.id === "catalogSearchPalette"
      ? await page.locator('input[aria-label="Catalog search"]:visible').count()
      : 1;
  const useDomInputSetter = surface.id === "catalogSearchPalette" && visibleCatalogSearchCount === 0;

  const getInputLocator = () => {
    if (surface.id === "codex") {
      return page.locator('main input[aria-label="Search all Codex collectibles"]:visible').first();
    }
    if (surface.id === "inventory") {
      return page.locator('main input[aria-label="Search inventory items"]:visible').first();
    }
    if (surface.id === "mods") {
      return page.locator('main input[aria-label="Search mod catalog"]:visible').first();
    }
    if (surface.id === "arcanes") {
      return page.locator('main input[aria-label="Search arcane catalog"]:visible').first();
    }
    if (surface.id === "starChart") {
      return page.locator('main input[placeholder*="Search planets, nodes"]:visible').first();
    }
    if (useDomInputSetter) {
      return page.locator('input[aria-label="Catalog search"]').first();
    }
    return page.locator('input[aria-label="Catalog search"]:visible').first();
  };

  const inputLocator = getInputLocator();
  await inputLocator.waitFor({
    state: useDomInputSetter ? "attached" : "visible",
    timeout: DEFAULT_TIMEOUT_MS,
  });

  const focusSearchInput = async () => {
    if (useDomInputSetter) {
      await inputLocator.evaluate((el) => el.focus());
    } else {
      await inputLocator.focus();
    }
  };

  const setSearchInputValue = async (val) => {
    if (useDomInputSetter) {
      await inputLocator.evaluate((el, nextVal) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(el, nextVal);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }, val);
    } else {
      await inputLocator.fill(val);
    }
  };

  const parseLedgerRowCount = async () =>
    page.evaluate((surfId) => {
      if (surfId === "starChart") {
        return document.querySelectorAll('main [role="progressbar"]').length;
      }
      if (surfId === "codex") {
        const txt = document.querySelector("main")?.innerText || "";
        const m = txt.match(/([0-9][0-9,]*)\s+collectibles?/i);
        return m ? Number.parseInt(m[1].replace(/,/g, ""), 10) || 0 : 0;
      }
      const badge = document.querySelector('main span[aria-label$=" catalog rows"], main span[aria-label$=" inventory rows"]');
      if (!badge) return 0;
      const raw = badge.getAttribute("aria-label") || "";
      const digits = raw.replace(/[^0-9]/g, "");
      return Number.parseInt(digits, 10) || 0;
    }, surface.id);

  let unfilteredRowCount = 0;
  if (isLedgerSurface || surface.id === "starChart") {
    await inputLocator.fill("");
    await page.waitForFunction(
      (surfId) => {
        const sel =
          surfId === "codex"
            ? 'main input[aria-label="Search all Codex collectibles"]'
            : surfId === "inventory"
              ? 'main input[aria-label="Search inventory items"]'
              : surfId === "mods"
                ? 'main input[aria-label="Search mod catalog"]'
                : surfId === "arcanes"
                  ? 'main input[aria-label="Search arcane catalog"]'
                  : 'main input[placeholder*="Search planets, nodes"]';
        const inp = document.querySelector(sel);
        return Boolean(inp && inp.value === "");
      },
      surface.id,
      { timeout: 5_000 },
    );
    unfilteredRowCount = await parseLedgerRowCount();
    const minUnfiltered = surface.id === "starChart" ? 8 : 10;
    if (unfilteredRowCount <= minUnfiltered) {
      throw new Error(`Expected >${minUnfiltered} unfiltered rows on ${surface.id}, got ${unfilteredRowCount}`);
    }
  } else {
    await focusSearchInput();
    await setSearchInputValue("Braton");
    await page.waitForFunction(
      () => {
        const inputs = Array.from(document.querySelectorAll('input[aria-label="Catalog search"]'));
        const visibleInput = inputs.find((el) => el.getClientRects().length > 0);
        const listbox = document.getElementById("wf-catalog-search-options") || visibleInput?.closest(".relative")?.querySelector('[role="listbox"]');
        return Boolean(
          visibleInput &&
            visibleInput.getAttribute("aria-busy") !== "true" &&
            listbox &&
            listbox.querySelectorAll('[role="option"]').length > 0,
        );
      },
      undefined,
      { timeout: DEFAULT_TIMEOUT_MS },
    );
    await setSearchInputValue("");
    await page.waitForFunction(
      () => {
        const inputs = Array.from(document.querySelectorAll('input[aria-label="Catalog search"]'));
        const visibleInput = inputs.find((el) => el.getClientRects().length > 0);
        return Boolean(visibleInput && visibleInput.value === "");
      },
      undefined,
      { timeout: 5_000 },
    );
  }

  const feedbackSamples = [];
  const settleSamples = [];
  const longTaskSamples = [];
  let droppedCharFailures = 0;

  for (let i = 0; i < runs; i += 1) {
    const query = surface.queries[i % surface.queries.length];

    await setSearchInputValue("");
    if (isLedgerSurface || surface.id === "starChart") {
      await page.waitForFunction(
        ({ surfId, baseline }) => {
          const sel =
            surfId === "codex"
              ? 'main input[aria-label="Search all Codex collectibles"]'
              : surfId === "inventory"
                ? 'main input[aria-label="Search inventory items"]'
                : surfId === "mods"
                  ? 'main input[aria-label="Search mod catalog"]'
                  : surfId === "arcanes"
                    ? 'main input[aria-label="Search arcane catalog"]'
                    : 'main input[placeholder*="Search planets, nodes"]';
          const inp = document.querySelector(sel);
          const codexMatch = surfId === "codex" ? (document.querySelector("main")?.innerText || "").match(/([0-9][0-9,]*)\s+collectibles?/i) : null;
          const count =
            surfId === "starChart"
              ? document.querySelectorAll('main [role="progressbar"]').length
              : surfId === "codex"
                ? (codexMatch ? Number.parseInt(codexMatch[1].replace(/,/g, ""), 10) || 0 : 0)
                : Number.parseInt(
                    (document.querySelector('main span[aria-label$=" catalog rows"], main span[aria-label$=" inventory rows"]')?.getAttribute("aria-label") || "").replace(
                      /[^0-9]/g,
                      "",
                    ),
                    10,
                  ) || 0;
          return Boolean(inp && inp.value === "" && count === baseline);
        },
        { surfId: surface.id, baseline: unfilteredRowCount },
        { timeout: 5_000 },
      );
    } else {
      await focusSearchInput();
      await page.waitForFunction(
        () => {
          const inputs = Array.from(document.querySelectorAll('input[aria-label="Catalog search"]'));
          const visibleInput = inputs.find((el) => el.getClientRects().length > 0);
          return Boolean(visibleInput && visibleInput.value === "");
        },
        undefined,
        { timeout: 5_000 },
      );
    }

    await focusSearchInput();
    await page.evaluate(() => window.__afterNextPaint());

    await page.evaluate(
      ({ surfId, expectedQuery, baselineRows, timeoutMs }) => {
        window.__routeLongTasks = [];
        const findVisibleInput = () => {
          if (surfId === "codex") {
            return document.querySelector('main input[aria-label="Search all Codex collectibles"]');
          }
          if (surfId === "inventory") {
            return document.querySelector('main input[aria-label="Search inventory items"]');
          }
          if (surfId === "mods") {
            return document.querySelector('main input[aria-label="Search mod catalog"]');
          }
          if (surfId === "arcanes") {
            return document.querySelector('main input[aria-label="Search arcane catalog"]');
          }
          if (surfId === "starChart") {
            return document.querySelector('main input[placeholder*="Search planets, nodes"]');
          }
          return Array.from(document.querySelectorAll('input[aria-label="Catalog search"]')).find(
            (el) => el.getClientRects().length > 0,
          );
        };

        const input = findVisibleInput();
        if (!input) {
          throw new Error(`Visible search input not found for ${surfId}`);
        }

        const queryLower = expectedQuery.toLowerCase();
        const pendingKeydowns = [];
        const perCharFeedbackMs = [];
        let observedInputEvents = 0;
        let finalCharStartTs = null;
        let settledMs = null;
        let settleScheduled = false;
        let finished = false;
        let observer = null;
        let timeoutId = null;

        const isSettled = () => {
          if (input.value !== expectedQuery) return false;
          if (surfId === "codex") {
            const m = (document.querySelector("main")?.innerText || "").match(/([0-9][0-9,]*)\s+collectibles?/i);
            const count = m ? Number.parseInt(m[1].replace(/,/g, ""), 10) || 0 : 0;
            if (count <= 0 || count >= baselineRows) return false;
            const scrollport = document.querySelector("main [data-collection-scrollport]") || document.querySelector("main");
            const text = (scrollport?.innerText || "").toLowerCase();
            return text.includes(queryLower);
          }
          if (surfId === "inventory" || surfId === "mods" || surfId === "arcanes") {
            const badge = document.querySelector('main span[aria-label$=" catalog rows"], main span[aria-label$=" inventory rows"]');
            const count = Number.parseInt((badge?.getAttribute("aria-label") || "").replace(/[^0-9]/g, ""), 10) || 0;
            if (count <= 0 || count >= baselineRows) return false;
            const scrollport = document.querySelector("main [data-collection-scrollport]") || document.querySelector("main");
            const text = (scrollport?.innerText || "").toLowerCase();
            return text.includes(queryLower);
          }
          if (surfId === "starChart") {
            const count = document.querySelectorAll('main [role="progressbar"]').length;
            if (count <= 0 || count >= baselineRows) return false;
            const mainEl = document.querySelector("main");
            return ((mainEl?.innerText || "").toLowerCase()).includes(queryLower);
          }
          if (input.getAttribute("aria-busy") === "true") return false;
          const listbox = document.getElementById("wf-catalog-search-options") || input.closest(".relative")?.querySelector('[role="listbox"]');
          if (!listbox) return false;
          const options = Array.from(listbox.querySelectorAll('[role="option"]'));
          return options.length > 0 && options.some((opt) => (opt.textContent || "").toLowerCase().includes(queryLower));
        };

        let resolveBench;
        let rejectBench;
        const promise = new Promise((resolve, reject) => {
          resolveBench = resolve;
          rejectBench = reject;
        });

        const cleanup = () => {
          input.removeEventListener("keydown", onKeyDown, true);
          input.removeEventListener("input", onInput, true);
          observer?.disconnect();
          clearTimeout(timeoutId);
        };

        const tryFinish = () => {
          if (finished) return;
          if (settledMs === null) return;
          if (perCharFeedbackMs.length < observedInputEvents) return;
          finished = true;
          cleanup();
          const longTasks = Array.isArray(window.__routeLongTasks) ? window.__routeLongTasks : [];
          const longTaskMaxMs = longTasks.reduce((m, item) => Math.max(m, item.duration || 0), 0);
          const maxFeedback = perCharFeedbackMs.reduce((m, v) => Math.max(m, v), 0);
          resolveBench({
            actualValue: input.value,
            inputFeedbackMs: maxFeedback,
            settleMs: settledMs,
            longTaskMaxMs,
          });
        };

        const checkSettleState = () => {
          if (settleScheduled || finished) return;
          if (isSettled()) {
            settleScheduled = true;
            const refStart = finalCharStartTs ?? performance.now();
            window.__afterNextPaint().then((paintedTs) => {
              settledMs = Math.max(0, paintedTs - refStart);
              tryFinish();
            });
          }
        };

        const onKeyDown = (event) => {
          if (typeof event.key === "string" && event.key.length === 1) {
            pendingKeydowns.push(performance.now());
          }
        };

        const onInput = () => {
          const now = performance.now();
          const keyStart = pendingKeydowns.shift() ?? now;
          observedInputEvents += 1;
          if (input.value === expectedQuery && finalCharStartTs === null) {
            finalCharStartTs = keyStart;
          }
          window.__afterNextPaint().then((paintedTs) => {
            perCharFeedbackMs.push(Math.max(0, paintedTs - keyStart));
            tryFinish();
          });
          checkSettleState();
        };

        input.addEventListener("keydown", onKeyDown, true);
        input.addEventListener("input", onInput, true);

        const observeRoot =
          surfId === "catalogSearchPalette"
            ? input.closest(".relative.w-full") || document.body
            : document.querySelector("main") || document.body;
        observer = new MutationObserver(() => checkSettleState());
        observer.observe(observeRoot, { childList: true, subtree: true, characterData: true, attributes: true });

        const pollRaf = () => {
          if (finished) return;
          checkSettleState();
          if (!settleScheduled) requestAnimationFrame(pollRaf);
        };
        requestAnimationFrame(pollRaf);

        timeoutId = window.setTimeout(() => {
          if (finished) return;
          finished = true;
          cleanup();
          rejectBench(
            new Error(
              `Search benchmark timed out on ${surfId} for "${expectedQuery}" (actualValue="${input.value}")`,
            ),
          );
        }, timeoutMs);

        window.__activeSearchBench = { promise };
      },
      {
        surfId: surface.id,
        expectedQuery: query,
        baselineRows: unfilteredRowCount,
        timeoutMs: DEFAULT_TIMEOUT_MS,
      },
    );

    await page.keyboard.type(query, { delay: 4 });
    const result = await page.evaluate(() => window.__activeSearchBench.promise);

    if (result.actualValue !== query) {
      droppedCharFailures += 1;
    }
    feedbackSamples.push(result.inputFeedbackMs);
    settleSamples.push(result.settleMs);
    longTaskSamples.push(result.longTaskMaxMs);
  }

  await setSearchInputValue("");

  return {
    runs,
    droppedCharFailures,
    inputFeedbackMs: summarizeDistribution(feedbackSamples, longTaskSamples),
    settleMs: summarizeDistribution(settleSamples, longTaskSamples),
  };
}

async function runSearchAndFilterBenchmark(
  browser,
  deviceKind,
  entryUrl,
  localOrigin,
  mockWorldState,
  persistedProfile,
  runs,
  errorBag,
) {
  const ctx = await createDeviceContext(browser, deviceKind, localOrigin, mockWorldState, persistedProfile);
  try {
    const { page } = await createPreparedPage(ctx, deviceKind, localOrigin, errorBag);
    await page.goto(`${entryUrl}#/dashboard`, { waitUntil: "domcontentloaded" });
    await waitForUsableRoute(page, "dashboard");

    const bySurface = {};
    const allFeedback = [];
    const allSettle = [];
    const allLongTasks = [];
    let totalDroppedCharFailures = 0;

    for (const surface of SEARCH_SURFACES) {
      const res = await runSingleSurfaceSearchBenchmark(page, surface, runs);
      bySurface[surface.id] = res;
      totalDroppedCharFailures += res.droppedCharFailures;
    }

    for (const surface of SEARCH_SURFACES) {
      allFeedback.push(bySurface[surface.id].inputFeedbackMs.p95);
      allSettle.push(bySurface[surface.id].settleMs.p95);
      allLongTasks.push(bySurface[surface.id].settleMs.longTaskMaxMs);
    }

    return {
      droppedCharFailures: totalDroppedCharFailures,
      worstSurfaceFeedbackP95Ms: roundTo(Math.max(...allFeedback), 2),
      worstSurfaceSettleP95Ms: roundTo(Math.max(...allSettle), 2),
      longTaskMaxMs: roundTo(Math.max(...allLongTasks), 2),
      bySurface,
    };
  } finally {
    await ctx.close();
  }
}

async function selectBuildPlannerWeapon(page, weaponName) {
  const theorycraftBtn = page.getByRole("button", { name: /^Theorycraft Max$/i });
  if (await theorycraftBtn.isVisible().catch(() => false)) {
    const pressed = await theorycraftBtn.getAttribute("aria-pressed");
    if (pressed !== "true") {
      await theorycraftBtn.click();
    }
  }

  const selectorTrigger = page.locator('button[aria-haspopup="dialog"][aria-controls="wf-weapon-selector-panel"]');
  await selectorTrigger.waitFor({ state: "visible", timeout: DEFAULT_TIMEOUT_MS });
  await selectorTrigger.click();

  const searchInput = page.locator('input[aria-label="Search weapons"]');
  await searchInput.waitFor({ state: "visible", timeout: 5_000 });
  await searchInput.fill(weaponName);

  const escaped = weaponName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const optionBtn = page.locator("#wf-weapon-selector-panel button").filter({ has: page.locator("span", { hasText: new RegExp(`^${escaped}$`) }) }).first();
  await optionBtn.waitFor({ state: "visible", timeout: 5_000 });
  await optionBtn.click();

  await page.waitForFunction(
    () => {
      const btn = Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Optimize Build",
      );
      return Boolean(btn && !btn.disabled);
    },
    undefined,
    { timeout: 10_000 },
  );
}

async function measureBuildPlannerSolve(page) {
  return page.evaluate(async (timeoutMs) => {
    const countEmptyModPlaceholders = () => {
      const main = document.querySelector("main");
      if (!main) return 0;
      const matches = (main.innerText || "").match(/\bAdd Mod\b/g);
      return matches ? matches.length : 0;
    };

    const optBtn = Array.from(document.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Optimize Build",
    );
    if (!optBtn || optBtn.disabled) {
      throw new Error("Optimize Build button missing or disabled");
    }

    const emptyBefore = countEmptyModPlaceholders();
    window.__routeLongTasks = [];
    const start = performance.now();
    let firstFeedbackMs = null;
    let lastFrameTs = start;
    let maxFrameGapMs = 0;
    let sawRunningState = false;

    optBtn.click();

    await new Promise((resolve, reject) => {
      const deadline = performance.now() + timeoutMs;
      const tick = () => {
        const now = performance.now();
        const gap = now - lastFrameTs;
        if (gap > maxFrameGapMs) maxFrameGapMs = gap;
        lastFrameTs = now;

        const cancelBtn = Array.from(document.querySelectorAll("button")).find(
          (b) => b.textContent?.trim() === "Cancel Optimization",
        );
        const statusEl = document.querySelector('main [role="status"]');
        const statusText = statusEl?.textContent?.trim() || "";
        if (firstFeedbackMs === null && (cancelBtn || /Preparing|Optimizing|Evaluating/i.test(statusText))) {
          firstFeedbackMs = now - start;
          sawRunningState = true;
        }

        const currentOptBtn = Array.from(document.querySelectorAll("button")).find(
          (b) => b.textContent?.trim() === "Optimize Build",
        );
        const emptyNow = countEmptyModPlaceholders();
        if (!cancelBtn && currentOptBtn && !currentOptBtn.disabled && emptyNow < emptyBefore) {
          if (firstFeedbackMs === null) {
            firstFeedbackMs = now - start;
          }
          resolve();
          return;
        }

        if (now > deadline) {
          reject(
            new Error(
              `Timed out waiting for Build Planner solve completion (sawRunning=${sawRunningState}, emptyBefore=${emptyBefore}, emptyNow=${emptyNow})`,
            ),
          );
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    const paintedAt = await window.__afterNextPaint();
    const emptyAfter = countEmptyModPlaceholders();
    const longTasks = Array.isArray(window.__routeLongTasks) ? window.__routeLongTasks : [];
    const longTaskMaxMs = longTasks.reduce((m, item) => Math.max(m, item.duration || 0), 0);

    return {
      firstFeedbackMs: Math.max(0, firstFeedbackMs ?? paintedAt - start),
      finalResultMs: Math.max(0, paintedAt - start),
      populatedSlots: Math.max(0, emptyBefore - emptyAfter),
      maxFrameGapMs: Math.max(0, maxFrameGapMs),
      longTaskMaxMs,
    };
  }, Math.max(DEFAULT_TIMEOUT_MS, 90_000));
}

async function runBuildPlannerWorkerBenchmark(
  browser,
  entryUrl,
  localOrigin,
  mockWorldState,
  persistedProfile,
  workerRuns,
  errorBag,
) {
  const coldSamples = [];
  const warmSamples = [];
  const weaponPairs = [
    ["Braton Prime", "Burston Prime"],
    ["Burston Prime", "Braton Prime"],
  ];

  for (let i = 0; i < workerRuns; i += 1) {
    const [coldWeapon, warmWeapon] = weaponPairs[i % weaponPairs.length];
    const ctx = await createDeviceContext(browser, "desktop", localOrigin, mockWorldState, persistedProfile);
    try {
      const { page } = await createPreparedPage(ctx, "desktop", localOrigin, errorBag);
      await page.goto(`${entryUrl}#/build-planner`, { waitUntil: "domcontentloaded" });
      await waitForUsableRoute(page, "build-planner");

      await selectBuildPlannerWeapon(page, coldWeapon);
      const cold = await measureBuildPlannerSolve(page);
      coldSamples.push({ weapon: coldWeapon, ...cold });

      await selectBuildPlannerWeapon(page, warmWeapon);
      const warm = await measureBuildPlannerSolve(page);
      warmSamples.push({ weapon: warmWeapon, ...warm });
    } finally {
      await ctx.close();
    }
  }

  return {
    runs: workerRuns,
    coldWorker: {
      firstFeedbackMs: summarizeDistribution(coldSamples.map((s) => s.firstFeedbackMs)),
      finalResultMs: summarizeDistribution(
        coldSamples.map((s) => s.finalResultMs),
        coldSamples.map((s) => s.longTaskMaxMs),
      ),
      maxFrameGapMs: summarizeDistribution(coldSamples.map((s) => s.maxFrameGapMs)),
    },
    warmWorker: {
      firstFeedbackMs: summarizeDistribution(warmSamples.map((s) => s.firstFeedbackMs)),
      finalResultMs: summarizeDistribution(
        warmSamples.map((s) => s.finalResultMs),
        warmSamples.map((s) => s.longTaskMaxMs),
      ),
      maxFrameGapMs: summarizeDistribution(warmSamples.map((s) => s.maxFrameGapMs)),
    },
    warmSpeedupMs: roundTo(
      summarizeDistribution(coldSamples.map((s) => s.finalResultMs)).mean -
        summarizeDistribution(warmSamples.map((s) => s.finalResultMs)).mean,
      2,
    ),
  };
}

function evaluateBudgets(results, errorBag) {
  const checks = [];
  const pushCheck = (id, description, observed, limit, unit, comparator = "lte", extra = {}) => {
    const passed = comparator === "lt" ? observed < limit : comparator === "eq" ? observed === limit : observed <= limit;
    checks.push({
      id,
      description,
      observed: roundTo(observed, unit === "score" ? 4 : 2),
      limit,
      comparator,
      unit,
      passed,
      ...extra,
    });
  };

  const desktopWorstColdRouteP95 = Math.max(
    ...Object.values(results.routeSwitching.desktop.byRoute).map((r) => r.cold.p95),
  );
  const desktopWorstWarmRouteP95 = Math.max(
    ...Object.values(results.routeSwitching.desktop.byRoute).map((r) => r.warm.p95),
  );
  const mobileWorstColdRouteP95 = Math.max(
    ...Object.values(results.routeSwitching.mobile.byRoute).map((r) => r.cold.p95),
  );
  const mobileWorstWarmRouteP95 = Math.max(
    ...Object.values(results.routeSwitching.mobile.byRoute).map((r) => r.warm.p95),
  );

  pushCheck(
    "desktop.route_switch.cold.p95",
    "Desktop cold route switch p95 <= 1500 ms",
    Math.max(results.routeSwitching.desktop.cold.p95, desktopWorstColdRouteP95),
    1500,
    "ms",
    "lte",
    { aggregateP95Ms: results.routeSwitching.desktop.cold.p95, worstRouteP95Ms: roundTo(desktopWorstColdRouteP95, 2) },
  );
  pushCheck(
    "desktop.route_switch.warm.p95",
    "Desktop warm route switch p95 <= 250 ms",
    Math.max(results.routeSwitching.desktop.warm.p95, desktopWorstWarmRouteP95),
    250,
    "ms",
    "lte",
    { aggregateP95Ms: results.routeSwitching.desktop.warm.p95, worstRouteP95Ms: roundTo(desktopWorstWarmRouteP95, 2) },
  );
  pushCheck(
    "desktop.route_switch.warm.long_task",
    "Desktop warm route switch long task p95 <= 120 ms",
    Math.max(
      results.routeSwitching.desktop.warm.longTaskP95Ms,
      results.routeSwitching.desktop.arsenal.warm.longTaskP95Ms,
    ),
    120,
    "ms",
    "lte",
    {
      typicalP50Ms: results.routeSwitching.desktop.warm.longTaskP50Ms,
      worstCaseMaxMs: results.routeSwitching.desktop.warm.longTaskMaxMs,
    },
  );

  pushCheck(
    "mobile.route_switch.cold.p95",
    "Constrained Mobile (4x CPU) cold route switch p95 <= 2000 ms",
    Math.max(results.routeSwitching.mobile.cold.p95, mobileWorstColdRouteP95),
    2000,
    "ms",
    "lte",
    { aggregateP95Ms: results.routeSwitching.mobile.cold.p95, worstRouteP95Ms: roundTo(mobileWorstColdRouteP95, 2) },
  );
  pushCheck(
    "mobile.route_switch.warm.p95",
    "Constrained Mobile (4x CPU) warm route switch p95 <= 400 ms",
    Math.max(results.routeSwitching.mobile.warm.p95, mobileWorstWarmRouteP95),
    400,
    "ms",
    "lte",
    { aggregateP95Ms: results.routeSwitching.mobile.warm.p95, worstRouteP95Ms: roundTo(mobileWorstWarmRouteP95, 2) },
  );

  for (const surface of SEARCH_SURFACES) {
    const dSurf = results.searchAndFilter.desktop.bySurface[surface.id];
    const mSurf = results.searchAndFilter.mobile.bySurface[surface.id];
    pushCheck(
      `desktop.search.${surface.id}.feedback.p95`,
      `Desktop ${surface.id} input feedback p95 <= 100 ms`,
      dSurf.inputFeedbackMs.p95,
      100,
      "ms",
    );
    pushCheck(
      `desktop.search.${surface.id}.settle.p95`,
      `Desktop ${surface.id} search settle p95 <= 200 ms`,
      dSurf.settleMs.p95,
      200,
      "ms",
    );
    pushCheck(
      `mobile.search.${surface.id}.feedback.p95`,
      `Mobile ${surface.id} input feedback p95 <= 100 ms`,
      mSurf.inputFeedbackMs.p95,
      100,
      "ms",
    );
    pushCheck(
      `mobile.search.${surface.id}.settle.p95`,
      `Mobile ${surface.id} search settle p95 <= 300 ms`,
      mSurf.settleMs.p95,
      300,
      "ms",
    );
  }

  pushCheck(
    "search.zero_dropped_characters",
    "Zero dropped characters across all Desktop and Mobile search runs",
    results.searchAndFilter.desktop.droppedCharFailures + results.searchAndFilter.mobile.droppedCharFailures,
    0,
    "count",
    "eq",
  );

  pushCheck(
    "web_vitals.desktop.lcp.p75",
    "Desktop lab LCP p75 <= 2500 ms",
    results.initialLoad.desktop.combined.lcpMs.p75,
    2500,
    "ms",
  );
  pushCheck(
    "web_vitals.mobile.lcp.p75",
    "Constrained Mobile lab LCP p75 <= 2500 ms",
    results.initialLoad.mobile.combined.lcpMs.p75,
    2500,
    "ms",
  );
  pushCheck(
    "web_vitals.desktop.cls.p75",
    "Desktop lab CLS p75 <= 0.1",
    results.initialLoad.desktop.combined.cls.p75,
    0.1,
    "score",
  );
  pushCheck(
    "web_vitals.mobile.cls.p75",
    "Constrained Mobile lab CLS p75 <= 0.1",
    results.initialLoad.mobile.combined.cls.p75,
    0.1,
    "score",
  );

  pushCheck(
    "build_planner.warm_faster_than_cold",
    "Build Planner warm worker pool mean solve faster than cold worker start",
    results.buildPlannerWorker.warmWorker.finalResultMs.mean,
    results.buildPlannerWorker.coldWorker.finalResultMs.mean,
    "ms",
    "lt",
    {
      coldMeanMs: results.buildPlannerWorker.coldWorker.finalResultMs.mean,
      warmMeanMs: results.buildPlannerWorker.warmWorker.finalResultMs.mean,
    },
  );
  pushCheck(
    "build_planner.main_thread_unblocked",
    "Build Planner warm worker solve keeps UI main thread long tasks p95 <= 120 ms",
    results.buildPlannerWorker.warmWorker.finalResultMs.longTaskP95Ms,
    120,
    "ms",
    "lte",
    { worstCaseLongTaskMs: results.buildPlannerWorker.warmWorker.finalResultMs.longTaskMaxMs },
  );

  const totalRuntimeErrors =
    errorBag.consoleErrors.length + errorBag.pageErrors.length + errorBag.localHttpErrors.length;
  pushCheck(
    "hygiene.zero_runtime_errors",
    "Zero console, page, or local HTTP errors during benchmark suite",
    totalRuntimeErrors,
    0,
    "count",
    "eq",
  );

  return {
    allPassed: checks.every((c) => c.passed),
    passedCount: checks.filter((c) => c.passed).length,
    failedCount: checks.filter((c) => !c.passed).length,
    checks,
  };
}

function formatSummaryTable(report) {
  const rows = [
    [
      "Initial Load (Desktop Cold)",
      String(report.results.initialLoad.desktop.cold.usableMs.count),
      `${report.results.initialLoad.desktop.cold.usableMs.p50} ms`,
      `${report.results.initialLoad.desktop.cold.lcpMs.p75} ms LCP`,
      `${report.results.initialLoad.desktop.cold.usableMs.p95} ms`,
      `${report.results.initialLoad.desktop.cold.usableMs.max} ms`,
      `CLS ${report.results.initialLoad.desktop.cold.cls.p75}`,
      "LCP<=2500 / CLS<=0.1",
      report.results.initialLoad.desktop.combined.lcpMs.p75 <= 2500 &&
      report.results.initialLoad.desktop.combined.cls.p75 <= 0.1
        ? "PASS"
        : "FAIL",
    ],
    [
      "Initial Load (Desktop Warm)",
      String(report.results.initialLoad.desktop.warm.usableMs.count),
      `${report.results.initialLoad.desktop.warm.usableMs.p50} ms`,
      `${report.results.initialLoad.desktop.warm.lcpMs.p75} ms LCP`,
      `${report.results.initialLoad.desktop.warm.usableMs.p95} ms`,
      `${report.results.initialLoad.desktop.warm.usableMs.max} ms`,
      `CLS ${report.results.initialLoad.desktop.warm.cls.p75}`,
      "LCP<=2500 / CLS<=0.1",
      report.results.initialLoad.desktop.combined.lcpMs.p75 <= 2500 &&
      report.results.initialLoad.desktop.combined.cls.p75 <= 0.1
        ? "PASS"
        : "FAIL",
    ],
    [
      "Initial Load (Mobile 4x Warm)",
      String(report.results.initialLoad.mobile.warm.usableMs.count),
      `${report.results.initialLoad.mobile.warm.usableMs.p50} ms`,
      `${report.results.initialLoad.mobile.warm.lcpMs.p75} ms LCP`,
      `${report.results.initialLoad.mobile.warm.usableMs.p95} ms`,
      `${report.results.initialLoad.mobile.warm.usableMs.max} ms`,
      `CLS ${report.results.initialLoad.mobile.warm.cls.p75}`,
      "LCP<=2500 / CLS<=0.1",
      report.results.initialLoad.mobile.combined.lcpMs.p75 <= 2500 &&
      report.results.initialLoad.mobile.combined.cls.p75 <= 0.1
        ? "PASS"
        : "FAIL",
    ],
    [
      "Route Switch (Desktop Cold)",
      String(report.results.routeSwitching.desktop.cold.count),
      `${report.results.routeSwitching.desktop.cold.p50} ms`,
      `${report.results.routeSwitching.desktop.cold.p75} ms`,
      `${report.results.routeSwitching.desktop.cold.p95} ms`,
      `${report.results.routeSwitching.desktop.cold.max} ms`,
      `LTmax ${report.results.routeSwitching.desktop.cold.longTaskMaxMs} ms`,
      "p95 <= 1500 ms",
      report.budgets.checks.find((c) => c.id === "desktop.route_switch.cold.p95")?.passed ? "PASS" : "FAIL",
    ],
    [
      "Route Switch (Desktop Warm)",
      String(report.results.routeSwitching.desktop.warm.count),
      `${report.results.routeSwitching.desktop.warm.p50} ms`,
      `${report.results.routeSwitching.desktop.warm.p75} ms`,
      `${report.results.routeSwitching.desktop.warm.p95} ms`,
      `${report.results.routeSwitching.desktop.warm.max} ms`,
      `LTp95 ${report.results.routeSwitching.desktop.warm.longTaskP95Ms} / max ${report.results.routeSwitching.desktop.warm.longTaskMaxMs} ms`,
      "p95<=250, LT<=120",
      report.budgets.checks.find((c) => c.id === "desktop.route_switch.warm.p95")?.passed &&
      report.budgets.checks.find((c) => c.id === "desktop.route_switch.warm.long_task")?.passed
        ? "PASS"
        : "FAIL",
    ],
    [
      "Route Switch (Mobile 4x Cold)",
      String(report.results.routeSwitching.mobile.cold.count),
      `${report.results.routeSwitching.mobile.cold.p50} ms`,
      `${report.results.routeSwitching.mobile.cold.p75} ms`,
      `${report.results.routeSwitching.mobile.cold.p95} ms`,
      `${report.results.routeSwitching.mobile.cold.max} ms`,
      `LTmax ${report.results.routeSwitching.mobile.cold.longTaskMaxMs} ms`,
      "p95 <= 2000 ms",
      report.budgets.checks.find((c) => c.id === "mobile.route_switch.cold.p95")?.passed ? "PASS" : "FAIL",
    ],
    [
      "Route Switch (Mobile 4x Warm)",
      String(report.results.routeSwitching.mobile.warm.count),
      `${report.results.routeSwitching.mobile.warm.p50} ms`,
      `${report.results.routeSwitching.mobile.warm.p75} ms`,
      `${report.results.routeSwitching.mobile.warm.p95} ms`,
      `${report.results.routeSwitching.mobile.warm.max} ms`,
      `LTmax ${report.results.routeSwitching.mobile.warm.longTaskMaxMs} ms`,
      "p95 <= 400 ms",
      report.budgets.checks.find((c) => c.id === "mobile.route_switch.warm.p95")?.passed ? "PASS" : "FAIL",
    ],
  ];

  for (const surface of SEARCH_SURFACES) {
    const d = report.results.searchAndFilter.desktop.bySurface[surface.id];
    const m = report.results.searchAndFilter.mobile.bySurface[surface.id];
    rows.push([
      `Search Desktop (${surface.id})`,
      String(d.runs),
      `fb ${d.inputFeedbackMs.p50} / st ${d.settleMs.p50} ms`,
      `fb ${d.inputFeedbackMs.p75} / st ${d.settleMs.p75} ms`,
      `fb ${d.inputFeedbackMs.p95} / st ${d.settleMs.p95} ms`,
      `st ${d.settleMs.max} ms`,
      `drop=${d.droppedCharFailures}`,
      "fb<=100, st<=200",
      d.inputFeedbackMs.p95 <= 100 && d.settleMs.p95 <= 200 && d.droppedCharFailures === 0 ? "PASS" : "FAIL",
    ]);
    rows.push([
      `Search Mobile 4x (${surface.id})`,
      String(m.runs),
      `fb ${m.inputFeedbackMs.p50} / st ${m.settleMs.p50} ms`,
      `fb ${m.inputFeedbackMs.p75} / st ${m.settleMs.p75} ms`,
      `fb ${m.inputFeedbackMs.p95} / st ${m.settleMs.p95} ms`,
      `st ${m.settleMs.max} ms`,
      `drop=${m.droppedCharFailures}`,
      "fb<=100, st<=300",
      m.inputFeedbackMs.p95 <= 100 && m.settleMs.p95 <= 300 && m.droppedCharFailures === 0 ? "PASS" : "FAIL",
    ]);
  }

  const bp = report.results.buildPlannerWorker;
  rows.push([
    "Build Planner Worker (Cold->Warm)",
    String(bp.runs),
    `${bp.coldWorker.finalResultMs.p50}->${bp.warmWorker.finalResultMs.p50} ms`,
    `fb ${bp.warmWorker.firstFeedbackMs.p75} ms`,
    `${bp.coldWorker.finalResultMs.p95}->${bp.warmWorker.finalResultMs.p95} ms`,
    `${bp.warmWorker.finalResultMs.max} ms`,
    `mean ${bp.coldWorker.finalResultMs.mean}->${bp.warmWorker.finalResultMs.mean} ms`,
    "warm<cold, LT<=120",
    report.budgets.checks.find((c) => c.id === "build_planner.warm_faster_than_cold")?.passed &&
    report.budgets.checks.find((c) => c.id === "build_planner.main_thread_unblocked")?.passed
      ? "PASS"
      : "FAIL",
  ]);

  const headers = ["Workload", "Runs", "p50", "p75 / Detail", "p95", "Max", "Aux / LongTask", "Budget", "Status"];
  const widths = headers.map((h, col) => Math.max(h.length, ...rows.map((r) => String(r[col]).length)));
  const renderLine = (cols) => cols.map((c, idx) => String(c).padEnd(widths[idx])).join(" | ");
  const divider = widths.map((w) => "-".repeat(w)).join("-+-");

  return [
    renderLine(headers),
    divider,
    ...rows.map(renderLine),
  ].join("\n");
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const suiteStart = performance.now();
  const errorBag = {
    consoleErrors: [],
    pageErrors: [],
    localHttpErrors: [],
  };

  let previewHandle = null;
  let browser = null;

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

  const onSignal = async (sig) => {
    await cleanup();
    process.stderr.write(`\nInterrupted by ${sig}\n`);
    process.exit(130);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  try {
    let appUrl = args.baseUrl;
    let indexHtml = "";

    if (!appUrl) {
      const distIndex = path.join(args.repoDir, "dist", "index.html");
      if (!fs.existsSync(distIndex)) {
        throw new Error(`Missing production build at ${distIndex}. Run "npm run build" before benchmarking.`);
      }
      indexHtml = fs.readFileSync(distIndex, "utf8");
      const port = await getFreePort();
      previewHandle = startPreviewServer(port, args.repoDir);
      const ready = await waitForPreviewReady(port, 20_000);
      appUrl = ready.appUrl;
      if (!indexHtml) indexHtml = ready.html;
    } else {
      if (!appUrl.endsWith("/")) appUrl = `${appUrl}/`;
      const res = await fetch(appUrl, { redirect: "follow" });
      if (res.status !== 200) {
        throw new Error(`HTTP ${res.status} probing --base-url ${appUrl}`);
      }
      appUrl = res.url.endsWith("/") ? res.url : `${res.url}/`;
      indexHtml = await res.text();
    }

    const buildId = extractBuildIdFromHtml(indexHtml);
    const entryUrl = buildId ? `${appUrl}?version=${encodeURIComponent(buildId)}` : appUrl;
    const localOrigin = new URL(appUrl).origin;

    browser = await launchChromium();
    const chromiumVersion = browser.version();
    const cpus = os.cpus();

    const machineProfile = {
      timestampIso: new Date().toISOString(),
      hostname: os.hostname(),
      platform: process.platform,
      arch: process.arch,
      osRelease: os.release(),
      nodeVersion: process.version,
      chromiumVersion,
      commitSha: readGitSha(false, args.repoDir),
      commitShortSha: readGitSha(true, args.repoDir),
      buildId: buildId || "unknown",
      totalMemBytes: os.totalmem(),
      totalMemGiB: roundTo(os.totalmem() / 1024 ** 3, 2),
      cpus: {
        logicalCount: cpus.length,
        model: cpus[0]?.model?.trim() || "unknown",
        speedMhz: cpus[0]?.speed || 0,
        cores: cpus.map((c) => ({ model: c.model.trim(), speedMhz: c.speed })),
      },
      config: {
        runs: args.runs,
        coldLoadRuns: args.coldLoadRuns,
        workerRuns: args.workerRuns,
        mobileCpuThrottleRate: MOBILE_CPU_THROTTLE_RATE,
        reportOnly: args.reportOnly,
      },
    };

    const mockWorldState = buildMockWorldState();
    const persistedProfile = buildSeededPersistedState();

    const desktopInitialLoad = await runInitialDocumentLoadBenchmark(
      browser,
      "desktop",
      entryUrl,
      localOrigin,
      mockWorldState,
      persistedProfile,
      args.coldLoadRuns,
      args.runs,
      errorBag,
    );

    const mobileInitialLoad = await runInitialDocumentLoadBenchmark(
      browser,
      "mobile",
      entryUrl,
      localOrigin,
      mockWorldState,
      persistedProfile,
      args.coldLoadRuns,
      args.runs,
      errorBag,
    );

    const desktopRouteSwitching = await runRouteSwitchingBenchmark(
      browser,
      "desktop",
      entryUrl,
      localOrigin,
      mockWorldState,
      persistedProfile,
      args.runs,
      errorBag,
    );

    const mobileRouteSwitching = await runRouteSwitchingBenchmark(
      browser,
      "mobile",
      entryUrl,
      localOrigin,
      mockWorldState,
      persistedProfile,
      args.runs,
      errorBag,
    );

    const desktopSearch = await runSearchAndFilterBenchmark(
      browser,
      "desktop",
      entryUrl,
      localOrigin,
      mockWorldState,
      persistedProfile,
      args.runs,
      errorBag,
    );

    const mobileSearch = await runSearchAndFilterBenchmark(
      browser,
      "mobile",
      entryUrl,
      localOrigin,
      mockWorldState,
      persistedProfile,
      args.runs,
      errorBag,
    );

    const buildPlannerWorker = await runBuildPlannerWorkerBenchmark(
      browser,
      entryUrl,
      localOrigin,
      mockWorldState,
      persistedProfile,
      args.workerRuns,
      errorBag,
    );

    const results = {
      initialLoad: {
        desktop: desktopInitialLoad,
        mobile: mobileInitialLoad,
      },
      routeSwitching: {
        desktop: desktopRouteSwitching,
        mobile: mobileRouteSwitching,
      },
      searchAndFilter: {
        desktop: desktopSearch,
        mobile: mobileSearch,
      },
      buildPlannerWorker,
    };

    let pairedBaseline = null;
    if (args.baselineReportPath && fs.existsSync(args.baselineReportPath)) {
      const loadedBase = JSON.parse(fs.readFileSync(args.baselineReportPath, "utf8"));
      if (loadedBase.pairedBaseline?.machineProfile && loadedBase.pairedBaseline?.summary) {
        const bs = loadedBase.pairedBaseline.summary;
        pairedBaseline = {
          machineProfile: loadedBase.pairedBaseline.machineProfile,
          summary: bs,
          deltasMsOrBytes: {
            initialLoadMobileColdUsableP95DeltaMs: roundTo(
              results.initialLoad.mobile.cold.usableMs.p95 - (bs.initialLoadMobileColdUsableP95Ms ?? 0),
              2,
            ),
            initialLoadMobileJsBytesDelta:
              results.initialLoad.mobile.cold.transferBytesAvg.jsBytes - (bs.initialLoadMobileJsBytesAvg ?? 0),
            routeSwitchDesktopColdP95DeltaMs: roundTo(
              results.routeSwitching.desktop.cold.p95 - (bs.routeSwitchDesktopCold?.p95 ?? 0),
              2,
            ),
            routeSwitchDesktopWarmP95DeltaMs: roundTo(
              results.routeSwitching.desktop.warm.p95 - (bs.routeSwitchDesktopWarm?.p95 ?? 0),
              2,
            ),
            routeSwitchMobileColdP95DeltaMs: roundTo(
              results.routeSwitching.mobile.cold.p95 - (bs.routeSwitchMobileCold?.p95 ?? 0),
              2,
            ),
            routeSwitchMobileWarmP95DeltaMs: roundTo(
              results.routeSwitching.mobile.warm.p95 - (bs.routeSwitchMobileWarm?.p95 ?? 0),
              2,
            ),
            searchDesktopWorstSettleP95DeltaMs: roundTo(
              results.searchAndFilter.desktop.worstSurfaceSettleP95Ms - (bs.searchDesktopWorstSettleP95Ms ?? 0),
              2,
            ),
            searchMobileWorstSettleP95DeltaMs: roundTo(
              results.searchAndFilter.mobile.worstSurfaceSettleP95Ms - (bs.searchMobileWorstSettleP95Ms ?? 0),
              2,
            ),
          },
        };
      } else {
      const baseRaw = loadedBase;
      pairedBaseline = {
        machineProfile: baseRaw.machineProfile,
        summary: {
          initialLoadDesktopColdUsableP95Ms: baseRaw.results?.initialLoad?.desktop?.cold?.usableMs?.p95 ?? null,
          initialLoadMobileColdUsableP95Ms: baseRaw.results?.initialLoad?.mobile?.cold?.usableMs?.p95 ?? null,
          initialLoadDesktopJsBytesAvg: baseRaw.results?.initialLoad?.desktop?.cold?.transferBytesAvg?.jsBytes ?? null,
          initialLoadMobileJsBytesAvg: baseRaw.results?.initialLoad?.mobile?.cold?.transferBytesAvg?.jsBytes ?? null,
          initialLoadMobileLongTaskP95Ms: baseRaw.results?.initialLoad?.mobile?.cold?.usableMs?.longTaskP95Ms ?? null,
          routeSwitchDesktopCold: baseRaw.results?.routeSwitching?.desktop?.cold ?? null,
          routeSwitchDesktopWarm: baseRaw.results?.routeSwitching?.desktop?.warm ?? null,
          routeSwitchMobileCold: baseRaw.results?.routeSwitching?.mobile?.cold ?? null,
          routeSwitchMobileWarm: baseRaw.results?.routeSwitching?.mobile?.warm ?? null,
          searchDesktopWorstFeedbackP95Ms: baseRaw.results?.searchAndFilter?.desktop?.worstSurfaceFeedbackP95Ms ?? null,
          searchDesktopWorstSettleP95Ms: baseRaw.results?.searchAndFilter?.desktop?.worstSurfaceSettleP95Ms ?? null,
          searchMobileWorstFeedbackP95Ms: baseRaw.results?.searchAndFilter?.mobile?.worstSurfaceFeedbackP95Ms ?? null,
          searchMobileWorstSettleP95Ms: baseRaw.results?.searchAndFilter?.mobile?.worstSurfaceSettleP95Ms ?? null,
          searchDesktopBySurface: baseRaw.results?.searchAndFilter?.desktop?.bySurface ?? null,
          searchMobileBySurface: baseRaw.results?.searchAndFilter?.mobile?.bySurface ?? null,
          buildPlannerWarmFinalResult: baseRaw.results?.buildPlannerWorker?.warmWorker?.finalResultMs ?? null,
          lcpDesktopCombined: baseRaw.results?.initialLoad?.desktop?.combined?.lcpMs ?? null,
          lcpMobileCombined: baseRaw.results?.initialLoad?.mobile?.combined?.lcpMs ?? null,
          clsDesktopCombined: baseRaw.results?.initialLoad?.desktop?.combined?.cls ?? null,
          clsMobileCombined: baseRaw.results?.initialLoad?.mobile?.combined?.cls ?? null,
        },
        deltasMsOrBytes: {
          initialLoadMobileColdUsableP95DeltaMs: roundTo(
            results.initialLoad.mobile.cold.usableMs.p95 -
              (baseRaw.results?.initialLoad?.mobile?.cold?.usableMs?.p95 ?? 0),
            2,
          ),
          initialLoadMobileJsBytesDelta:
            results.initialLoad.mobile.cold.transferBytesAvg.jsBytes -
            (baseRaw.results?.initialLoad?.mobile?.cold?.transferBytesAvg?.jsBytes ?? 0),
          routeSwitchDesktopColdP95DeltaMs: roundTo(
            results.routeSwitching.desktop.cold.p95 - (baseRaw.results?.routeSwitching?.desktop?.cold?.p95 ?? 0),
            2,
          ),
          routeSwitchDesktopWarmP95DeltaMs: roundTo(
            results.routeSwitching.desktop.warm.p95 - (baseRaw.results?.routeSwitching?.desktop?.warm?.p95 ?? 0),
            2,
          ),
          routeSwitchMobileColdP95DeltaMs: roundTo(
            results.routeSwitching.mobile.cold.p95 - (baseRaw.results?.routeSwitching?.mobile?.cold?.p95 ?? 0),
            2,
          ),
          routeSwitchMobileWarmP95DeltaMs: roundTo(
            results.routeSwitching.mobile.warm.p95 - (baseRaw.results?.routeSwitching?.mobile?.warm?.p95 ?? 0),
            2,
          ),
          searchDesktopWorstSettleP95DeltaMs: roundTo(
            results.searchAndFilter.desktop.worstSurfaceSettleP95Ms -
              (baseRaw.results?.searchAndFilter?.desktop?.worstSurfaceSettleP95Ms ?? 0),
            2,
          ),
          searchMobileWorstSettleP95DeltaMs: roundTo(
            results.searchAndFilter.mobile.worstSurfaceSettleP95Ms -
              (baseRaw.results?.searchAndFilter?.mobile?.worstSurfaceSettleP95Ms ?? 0),
            2,
          ),
        },
      };
      }
    }

    const budgets = evaluateBudgets(results, errorBag);
    const report = {
      schemaVersion: 2,
      ok: budgets.allPassed,
      totalDurationMs: roundTo(performance.now() - suiteStart, 2),
      appUrl,
      machineProfile,
      ...(pairedBaseline ? { pairedBaseline } : {}),
      budgets,
      results,
      runtimeHygiene: {
        consoleErrors: errorBag.consoleErrors,
        pageErrors: errorBag.pageErrors,
        localHttpErrors: errorBag.localHttpErrors,
      },
    };

    fs.mkdirSync(path.dirname(args.outPath), { recursive: true });
    fs.writeFileSync(args.outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");

    process.stdout.write(
      [
        `Tenno-Hub Performance Benchmark (build=${machineProfile.buildId}, sha=${machineProfile.commitShortSha}, chromium=${chromiumVersion})`,
        formatSummaryTable(report),
        `Budgets: ${budgets.passedCount}/${budgets.checks.length} passed (${budgets.failedCount} failed) | Report: ${args.outPath} | Elapsed: ${Math.round(report.totalDurationMs)} ms`,
        ...(budgets.failedCount > 0
          ? [
              "Failed checks:",
              ...budgets.checks
                .filter((c) => !c.passed)
                .map((c) => `  - [${c.id}] ${c.description}: observed=${c.observed} ${c.unit} (limit ${c.comparator} ${c.limit} ${c.unit})`),
            ]
          : []),
        "",
      ].join("\n"),
    );

    if (!budgets.allPassed && !args.reportOnly) {
      process.exitCode = 1;
    }
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    await cleanup();
  }
}

await main();
