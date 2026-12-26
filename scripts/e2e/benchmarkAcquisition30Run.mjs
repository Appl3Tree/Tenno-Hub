#!/usr/bin/env node
process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "1";

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readdir, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { readAcquisitionDistInputs } from "../lib/acquisitionVisualReceipts.ts";
import {
    acquisitionBucketKey,
    bucketRequestKey,
    dossierHash,
    FIXTURE_EPOCH,
    getHowToGetPanel,
    HOW_TO_GET_TAB,
    openE2eContext,
    startDistServer,
    SYNTHETIC_OFFICIAL_STATE,
    SYNTHETIC_WORLD_STATE,
    waitForDossier,
} from "./verifyAcquisitionVerificationMatrix.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OFFICIAL_RUNS = 30;
const PAGE_TIMEOUT_MS = 30_000;
const TRACE_FILTER_PAINT = process.env.ACQ_BENCH_TRACE_FILTER_PAINT === "1";
const HISTORICAL_EVIDENCE_PATH = path.resolve(
    ROOT,
    "docs/product/evidence/acquisition-verification-performance-30run.json",
);

// Exact budgets (all strictly less than ceiling).
const BUDGETS = {
    settledLocalFilterP95Ms: 100,
    cachedDossierOpenP95Ms: 250,
    initialActionableDossierMobileP95Ms: 2000,
};

// Exact canonical dossier fixtures matching public/data/codex-index.v1.auto.json.gz.
const STANDARD_BLUNDERBUSS = {
    id: "standard-blunderbuss",
    family: "mod",
    kind: "mod",
    path: "/Lotus/Upgrades/Mods/Shotgun/WeaponCritChanceMod",
    title: "Blunderbuss",
};
const PRIMED_BLUNDERBUSS = {
    id: "primed-blunderbuss",
    family: "mod-archive-blocker",
    kind: "mod",
    path: "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert",
    title: "Primed Blunderbuss",
    archive: true,
};
const OROKIN_CELL = {
    id: "orokin-cell",
    family: "resource/crafting",
    kind: "item",
    path: "/Lotus/Types/Items/MiscItems/OrokinCell",
    title: "Orokin Cell",
};

const CODEX_BLUNDERBUSS_HASH = "#/codex?view=list&cat=mods&q=Blunderbuss";

const MOBILE_SLOW_4G_NETWORK = {
    preset: "slow-4g-mobile",
    downloadBytesPerSec: 204_800, // 1.6 Mbps (1,638.4 kbps)
    uploadBytesPerSec: 96_000, // 750 kbps
    latencyMs: 150, // 150 ms RTT
    connectionType: "cellular4g",
};

const PROFILES = [
    {
        name: "desktop-1440x900",
        viewport: { width: 1440, height: 900 },
        mobile: false,
        theme: "dark",
        cpuThrottleRate: 1,
        network: null,
    },
    {
        name: "mobile-390x844-4x-cpu-slow4g",
        viewport: { width: 390, height: 844 },
        mobile: true,
        theme: "dark",
        cpuThrottleRate: 4,
        network: MOBILE_SLOW_4G_NETWORK,
    },
];

const canonicalId = ({ kind, path: id }) => `${kind === "mod" ? "mods" : "items"}:${id}`;
const digest = (value) => createHash("sha256").update(value).digest("hex");
const routeRows = (panel) => panel.locator("details > summary").filter({ visible: true });

function parseRuns() {
    const raw = process.env.ACQ_BENCH_RUNS;
    if (raw === undefined || raw.trim() === "") return OFFICIAL_RUNS;
    const parsed = Number(raw);
    assert(Number.isInteger(parsed) && parsed >= 1, `ACQ_BENCH_RUNS must be a positive integer; got ${JSON.stringify(raw)}`);
    return parsed;
}

function stats(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const pct = (p) => {
        if (!sorted.length) return 0;
        const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
        return Number(sorted[Math.max(0, idx)].toFixed(2));
    };
    const mean = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
    return {
        runs: sorted.length,
        min: Number((sorted[0] ?? 0).toFixed(2)),
        p50: pct(50),
        p95: pct(95),
        max: Number((sorted[sorted.length - 1] ?? 0).toFixed(2)),
        mean: Number(mean.toFixed(2)),
        samplesMs: values.map((v) => Number(v.toFixed(2))),
    };
}

function byteStats(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const pct = (p) => {
        if (!sorted.length) return 0;
        const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
        return sorted[Math.max(0, idx)];
    };
    const mean = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
    return {
        runs: sorted.length,
        min: sorted[0] ?? 0,
        p50: pct(50),
        p95: pct(95),
        max: sorted[sorted.length - 1] ?? 0,
        mean: Math.round(mean),
    };
}

function checkStrictBudget(actualMs, ceilingMs) {
    return {
        operator: "<",
        ceilingMs,
        actualMs,
        pass: actualMs < ceilingMs,
    };
}

async function afterPaint(page) {
    await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
}

async function activate(locator, mobile) {
    if (mobile) await locator.tap();
    else await locator.click();
}

async function preparePointerAction(page, locator, mobile) {
    await locator.scrollIntoViewIfNeeded();
    const { x, y } = await locator.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        if (element.matches(":disabled") || !element.contains(document.elementFromPoint(x, y))) {
            throw new Error(`Workbench control is not actionable at (${x}, ${y}): ${element.textContent.trim()}`);
        }
        return { x, y };
    });
    // Locate the control outside the timer; dispatch a real user gesture inside it.
    return () => mobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
}

// Observe paint from before the input; a post-action probe can miss the first
// ready frame. The stopwatch includes dispatch and paint, not selector polling.
async function measureStandardWorkbench(page, transition, action, totalRoutes = null) {
    await page.evaluate(({ transition, totalRoutes, timeoutMs, title }) => {
        const visible = (el) => el && el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible";
        const hasText = (root, selector, text) => Array.from(root.querySelectorAll(selector)).some(el => visible(el) && el.textContent.trim() === text);
        const ready = () => {
            const dialog = document.querySelector('[role="dialog"][aria-labelledby="search-detail-title"]');
            const heading = dialog?.querySelector("h1");
            const panel = dialog?.querySelector("#dossier-panel-how_to_get:not([hidden])");
            if (!visible(heading) || heading.textContent.trim() !== title || !visible(panel)
                || dialog.querySelector('#dossier-tab-how_to_get[aria-selected="true"]') === null) return false;
            const rows = Array.from(panel.querySelectorAll("details > summary")).filter(visible);
            const includes = (action, metric, lead = false) => rows.some(row => hasText(row, "span", action)
                && (!metric || hasText(row, "span", metric)) && (!lead || hasText(row, "span", "Lead route")));
            const query = panel.querySelector('input[type="search"]')?.value;
            if (transition === "match") return query === "Arid Butcher" && rows.length < totalRoutes
                && includes("Defeat Arid Butcher", "1.14% · per kill") && !includes("Defeat Jackal");
            if (transition === "miss") return query === "no such route e2e" && rows.length === 0
                && hasText(panel, '[role="status"] p', "No routes match the active filters");
            const count = panel.querySelector('[aria-live="polite"]');
            const displayed = visible(count) && Number(count.textContent.trim().match(/^([\d,]+) routes$/)?.[1]?.replaceAll(",", ""));
            return includes("Defeat Jackal", "75.88% · per kill", true)
                && (transition === "clear" ? query === "" && displayed === totalRoutes : displayed > 1);
        };
        window.__acquisitionWorkbenchPaint = new Promise(resolve => {
            const eventType = transition === "match" || transition === "miss" ? "input" : "pointerdown";
            let frameId;
            function finish(ms) {
                clearTimeout(timeout);
                cancelAnimationFrame(frameId);
                document.removeEventListener(eventType, observe, true);
                resolve(ms);
            }
            function observe(event) {
                let previousFrameReady = false;
                function frame() {
                    const current = ready();
                    if (current && previousFrameReady) finish(Math.max(0, performance.now() - event.timeStamp));
                    else {
                        previousFrameReady = current;
                        frameId = requestAnimationFrame(frame);
                    }
                }
                frameId = requestAnimationFrame(frame);
            }
            const timeout = setTimeout(() => finish(null), timeoutMs);
            document.addEventListener(eventType, observe, { once: true, capture: true });
        });
    }, { transition, totalRoutes, timeoutMs: PAGE_TIMEOUT_MS, title: STANDARD_BLUNDERBUSS.title });
    const t0 = performance.now();
    const [rendererMs] = await Promise.all([page.evaluate(() => window.__acquisitionWorkbenchPaint), action()]);
    const elapsedMs = performance.now() - t0;
    assert(Number.isFinite(rendererMs) && rendererMs >= 0, `Standard Blunderbuss ${transition} did not settle and paint`);
    return { elapsedMs, rendererMs };
}

// Fingerprint served dist files directly rather than relying on git HEAD alone.
async function fingerprint(distDir, roots) {
    const treeHash = createHash("sha256");
    let files = 0;

    async function visit(rel, isDirectory) {
        const full = path.join(distDir, rel);
        if (isDirectory) {
            const entries = await readdir(full, { withFileTypes: true });
            for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
                assert(entry.isFile() || entry.isDirectory(), `Unexpected non-regular dist entry: ${rel}/${entry.name}`);
                await visit(`${rel}/${entry.name}`, entry.isDirectory());
            }
            return;
        }
        const fileHash = createHash("sha256");
        for await (const chunk of createReadStream(full)) fileHash.update(chunk);
        const normalizedRel = rel.replaceAll("\\", "/");
        treeHash.update(`${Buffer.byteLength(normalizedRel)}:${normalizedRel}`).update(fileHash.digest());
        files += 1;
    }

    for (const [root, isDirectory] of roots) await visit(root, isDirectory);
    assert(files > 0, `Empty ${roots.map((r) => r[0]).join("/")} snapshot at ${distDir}`);
    return { sha256: treeHash.digest("hex"), files };
}

async function fingerprintDist(distDir) {
    const dataDir = path.join(distDir, "data");
    const dataStat = await stat(dataDir).catch(() => null);
    assert(
        dataStat?.isDirectory(),
        `Missing served dist/data directory at ${dataDir}; run npm run build before running this benchmark.`,
    );
    const dataEntries = await readdir(dataDir, { withFileTypes: true });
    const acqRoots = dataEntries
        .filter((entry) => /^acquisition/i.test(entry.name))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        .map((entry) => [`data/${entry.name}`, entry.isDirectory()]);
    assert(
        acqRoots.length > 0,
        `No acquisition data artifacts found under ${dataDir}; run npm run build before running this benchmark.`,
    );

    const [build, data, acquisitionData] = await Promise.all([
        fingerprint(distDir, [["index.html", false], ["assets", true]]),
        fingerprint(distDir, [["data", true]]),
        fingerprint(distDir, acqRoots),
    ]);
    return {
        buildArtifactSha256: build.sha256,
        dataFingerprintSha256: data.sha256,
        acquisitionDataFingerprintSha256: acquisitionData.sha256,
        fingerprintInputs: {
            build: { indexAndAssetFiles: build.files },
            data: { distDataFiles: data.files },
            acquisitionData: { files: acquisitionData.files, roots: acqRoots.map(([root]) => root) },
        },
    };
}

async function createBenchSession(browser, dist, profile, blockedExternalOrigins) {
    const problems = [];
    const { context, page } = await openE2eContext(browser, dist, {
        width: profile.viewport.width,
        height: profile.viewport.height,
        mobile: profile.mobile,
    }, profile.theme, {
        clock: "date-only",
        onBlockedRequest: (url) => blockedExternalOrigins.add(url.origin),
    });
    page.setDefaultTimeout(PAGE_TIMEOUT_MS);

    page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
    page.on("response", (response) => {
        if (new URL(response.url()).origin === dist.origin && response.status() >= 400) {
            problems.push(`HTTP ${response.status()} ${new URL(response.url()).pathname}`);
        }
    });
    page.on("console", (message) => {
        if (message.type() === "error" && !/^Failed to load resource\b/.test(message.text())) {
            problems.push(`console.error: ${message.text()}`);
        }
    });

    const client = await context.newCDPSession(page);
    await client.send("Network.enable");
    if (profile.cpuThrottleRate > 1) {
        await client.send("Emulation.setCPUThrottlingRate", { rate: profile.cpuThrottleRate });
    }
    if (profile.network) {
        await client.send("Network.emulateNetworkConditions", {
            offline: false,
            latency: profile.network.latencyMs,
            downloadThroughput: profile.network.downloadBytesPerSec,
            uploadThroughput: profile.network.uploadBytesPerSec,
            connectionType: profile.network.connectionType,
        });
    }

    const inFlight = new Map();
    const completed = [];

    client.on("Network.requestWillBeSent", ({ requestId, request }) => {
        inFlight.set(requestId, {
            url: request.url,
            fromCache: false,
            encodedBytes: 0,
            status: null,
        });
    });
    client.on("Network.requestServedFromCache", ({ requestId }) => {
        const rec = inFlight.get(requestId);
        if (rec) rec.fromCache = true;
    });
    client.on("Network.responseReceived", ({ requestId, response }) => {
        const rec = inFlight.get(requestId);
        if (!rec) return;
        rec.status = response.status;
        if (response.fromDiskCache || response.fromPrefetchCache) rec.fromCache = true;
    });
    client.on("Network.loadingFinished", ({ requestId, encodedDataLength }) => {
        const rec = inFlight.get(requestId);
        if (!rec) return;
        rec.encodedBytes = encodedDataLength || 0;
        completed.push(rec);
        inFlight.delete(requestId);
    });
    client.on("Network.loadingFailed", ({ requestId }) => {
        inFlight.delete(requestId);
    });

    const network = {
        reset() {
            completed.length = 0;
        },
        snapshot() {
            const distEntries = completed.filter((entry) => {
                try {
                    return new URL(entry.url).origin === dist.origin;
                } catch {
                    return false;
                }
            });
            const localServerEntries = distEntries.filter((entry) => !entry.fromCache);
            const httpCacheEntries = distEntries.filter((entry) => entry.fromCache);
            const requestedPaths = localServerEntries.map((entry) => new URL(entry.url).pathname);
            const transferBytes = localServerEntries.reduce((sum, entry) => sum + entry.encodedBytes, 0);
            const bucketNetworkPaths = localServerEntries
                .filter((entry) => Boolean(bucketRequestKey(entry.url)))
                .map((entry) => new URL(entry.url).pathname);
            const bucketHttpCachePaths = httpCacheEntries
                .filter((entry) => Boolean(bucketRequestKey(entry.url)))
                .map((entry) => new URL(entry.url).pathname);
            const downloadedLedger = requestedPaths.some((p) =>
                /acquisition-routes|acquisition-verification|entry-ledger|source-check-ledger/i.test(p),
            );
            return {
                localServerRequests: localServerEntries.length,
                browserHttpCacheHits: httpCacheEntries.length,
                transferBytes,
                requestedPaths,
                bucketNetworkPaths,
                bucketHttpCachePaths,
                downloadedLedger,
            };
        },
    };

    return { context, page, client, problems, network };
}

async function assertRenderedBuildId(page, expectedBuildSha) {
    const renderedBuildId = await page.evaluate(
        () => document.querySelector('meta[name="wfpt-build-id"]')?.getAttribute("content") ?? null,
    );
    assert.equal(renderedBuildId, expectedBuildSha, "Rendered page build ID does not match served dist");
}

async function waitForStandardBlunderbussLead(panel) {
    const lead = routeRows(panel).filter({ hasText: /Lead route/ });
    await lead.getByText("Defeat Jackal", { exact: true }).waitFor({ state: "visible" });
    await lead.getByText("75.88% · per kill", { exact: true }).waitFor({ state: "visible" });
    const countLabel = panel.getByText(/^\d+ routes$/).first();
    await countLabel.waitFor({ state: "visible" });
    const totalRoutes = Number((await countLabel.textContent()).match(/^(\d+) routes$/)?.[1] || 0);
    assert(totalRoutes > 1, `Expected multiple routes for Blunderbuss; got ${totalRoutes}`);
    return { lead, totalRoutes };
}

async function waitForResourceOrokinCell(panel) {
    await routeRows(panel).filter({ hasText: /Saturn|Ceres/i }).first().waitFor({ state: "visible" });
}

async function waitForPrimedBlunderbussBlocker(dialog) {
    const banner = dialog.getByTestId("non-playable-record-banner");
    await banner.getByRole("heading", { name: "Release Status Unverified", exact: true }).waitFor({ state: "visible" });
    await banner.getByText(/held out of playable catalog until confirmed/i).waitFor({ state: "visible" });
    assert.equal(
        await dialog.getByRole("tab", { name: HOW_TO_GET_TAB, includeHidden: true }).count(),
        0,
        "Primed Blunderbuss archive blocker exposed a How to Get tab",
    );
}

async function benchmarkProfile(browser, dist, profile, runs, blockedExternalOrigins) {
    const coldActionableDossierMs = [];
    const coldTransferBytes = [];
    const coldLocalServerRequests = [];
    let coldDownloadedLedger = false;
    let coldBucketFetchVerifiedRuns = 0;
    const expectedStandardBucket = acquisitionBucketKey(canonicalId(STANDARD_BLUNDERBUSS));
    const expectedResourceBucket = acquisitionBucketKey(canonicalId(OROKIN_CELL));
    const profileProblems = [];

    // 1. Cold fresh contexts -> direct navigation to exact actionable Blunderbuss dossier.
    for (let i = 0; i < runs; i++) {
        const session = await createBenchSession(browser, dist, profile, blockedExternalOrigins);
        try {
            session.network.reset();
            const t0 = performance.now();
            await session.page.goto(
                `${dist.base}${dossierHash(STANDARD_BLUNDERBUSS.kind, STANDARD_BLUNDERBUSS.path)}`,
                { waitUntil: "domcontentloaded" },
            );
            const dialog = await waitForDossier(session.page, STANDARD_BLUNDERBUSS.title);
            const panel = await getHowToGetPanel(dialog);
            await waitForStandardBlunderbussLead(panel);
            await afterPaint(session.page);
            coldActionableDossierMs.push(performance.now() - t0);

            await assertRenderedBuildId(session.page, dist.buildSha);
            const snap = session.network.snapshot();
            coldTransferBytes.push(snap.transferBytes);
            coldLocalServerRequests.push(snap.localServerRequests);
            if (snap.downloadedLedger) coldDownloadedLedger = true;
            const fetchedStandardBucket = snap.bucketNetworkPaths.some(
                (p) => bucketRequestKey(`${dist.origin}${p}`) === expectedStandardBucket,
            );
            assert(
                fetchedStandardBucket,
                `Cold run ${i + 1} did not fetch Blunderbuss acquisition bucket ${expectedStandardBucket} from local dist server`,
            );
            coldBucketFetchVerifiedRuns += 1;
            profileProblems.push(...session.problems);
        } finally {
            await session.context.close();
        }
    }

    // 2. Warm established browser session -> verified cached reopens + settled local route filter.
    const cachedOpenStandardMs = [];
    const cachedOpenResourceMs = [];
    const cachedOpenBlockerMs = [];
    const cachedOpenAllMs = [];
    const localFilterMatchAridButcherMs = [];
    const localFilterMissZeroRowsMs = [];
    const localFilterClearRestoreMs = [];
    const localFilterAllMs = [];
    const filterPaintMs = { match: [], miss: [], clear: [] };
    const cachedOpenStandardPaintMs = [];

    const warmCacheAccounting = {
        warmUpBucketNetworkPaths: [],
        reopenBucketNetworkFetches: 0,
        reopenBucketHttpCacheHits: 0,
        reopenInMemoryRecordCacheHits: 0,
    };
    const observedFilterCounts = {
        initialTotalRoutes: null,
        aridButcherVisibleRows: null,
        missVisibleRows: null,
    };

    let heapMb = null;
    const warm = await createBenchSession(browser, dist, profile, blockedExternalOrigins);
    try {
        const { page, network } = warm;

        // Warm-up phase (outside timed runs): populate real in-memory acquisition & dossier caches.
        network.reset();
        await page.goto(
            `${dist.base}${dossierHash(STANDARD_BLUNDERBUSS.kind, STANDARD_BLUNDERBUSS.path)}`,
            { waitUntil: "domcontentloaded" },
        );
        const warmStdDialog = await waitForDossier(page, STANDARD_BLUNDERBUSS.title);
        await waitForStandardBlunderbussLead(await getHowToGetPanel(warmStdDialog));

        await page.evaluate((hash) => {
            window.location.hash = hash;
        }, dossierHash(OROKIN_CELL.kind, OROKIN_CELL.path));
        const warmResDialog = await waitForDossier(page, OROKIN_CELL.title);
        await waitForResourceOrokinCell(await getHowToGetPanel(warmResDialog));

        await page.evaluate((hash) => {
            window.location.hash = hash;
        }, dossierHash(PRIMED_BLUNDERBUSS.kind, PRIMED_BLUNDERBUSS.path));
        const warmPrimedDialog = await waitForDossier(page, PRIMED_BLUNDERBUSS.title);
        await waitForPrimedBlunderbussBlocker(warmPrimedDialog);

        await assertRenderedBuildId(page, dist.buildSha);
        const warmUpSnap = network.snapshot();
        warmCacheAccounting.warmUpBucketNetworkPaths = [...new Set(warmUpSnap.bucketNetworkPaths)];
        const warmUpBucketKeys = new Set(
            warmUpSnap.bucketNetworkPaths.map((p) => bucketRequestKey(`${dist.origin}${p}`)),
        );
        assert(
            warmUpBucketKeys.has(expectedStandardBucket) && warmUpBucketKeys.has(expectedResourceBucket),
            `Warm-up did not populate both expected acquisition buckets (${expectedStandardBucket}, ${expectedResourceBucket}); saw ${JSON.stringify([...warmUpBucketKeys])}`,
        );

        // Position established SPA session on Codex filtered to Blunderbuss so cached reopen uses the actual UI launcher.
        await page.evaluate((hash) => {
            window.location.hash = hash;
        }, CODEX_BLUNDERBUSS_HASH);
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        const main = page.getByRole("main");
        const blunderbussLauncher = main.getByRole("button", {
            name: /^Inspect Blunderbuss(?: in Codex Dossier)?$/,
        });
        await blunderbussLauncher.waitFor({ state: "visible" });
        await afterPaint(page);

        const recordReopenCache = (snap) => {
            warmCacheAccounting.reopenBucketNetworkFetches += snap.bucketNetworkPaths.length;
            warmCacheAccounting.reopenBucketHttpCacheHits += snap.bucketHttpCachePaths.length;
            if (snap.bucketNetworkPaths.length === 0 && snap.bucketHttpCachePaths.length === 0) {
                warmCacheAccounting.reopenInMemoryRecordCacheHits += 1;
            }
            assert.equal(
                snap.bucketNetworkPaths.length,
                0,
                `Cached reopen unexpectedly re-fetched acquisition bucket from local dist server: ${JSON.stringify(snap.bucketNetworkPaths)}`,
            );
        };

        for (let i = 0; i < runs; i++) {
            // A. Cached reopen: Standard Blunderbuss via actual Codex UI launcher -> How to Get lead row.
            network.reset();
            const openDossier = await preparePointerAction(page, blunderbussLauncher, profile.mobile);
            const { elapsedMs: stdElapsed, rendererMs: stdPaint } = await measureStandardWorkbench(page, "open", openDossier);
            if (TRACE_FILTER_PAINT) cachedOpenStandardPaintMs.push(stdPaint);
            recordReopenCache(network.snapshot());
            const stdDialog = await waitForDossier(page, STANDARD_BLUNDERBUSS.title);
            const stdPanel = await getHowToGetPanel(stdDialog);
            const { totalRoutes } = await waitForStandardBlunderbussLead(stdPanel);
            cachedOpenStandardMs.push(stdElapsed);
            cachedOpenAllMs.push(stdElapsed);
            observedFilterCounts.initialTotalRoutes = totalRoutes;

            // Expand collapsed route filter toolbar before timing local filter transitions.
            const search = stdPanel.getByRole("searchbox", { name: "Search routes", exact: true });
            if ((await search.count()) === 0) {
                const findBtn = stdPanel.getByRole("button", { name: "Find routes", exact: true });
                await findBtn.waitFor({ state: "visible" });
                await activate(findBtn, profile.mobile);
                await search.waitFor({ state: "visible" });
            }
            await search.selectText();
            await afterPaint(page);

            // B1. Settled local filter: positive transition ("Arid Butcher" -> 1.14% · per kill, Jackal hidden).
            const { elapsedMs: matchElapsed, rendererMs: matchPaint } = await measureStandardWorkbench(page, "match",
                () => page.keyboard.insertText("Arid Butcher"), totalRoutes);
            const aridRow = routeRows(stdPanel).filter({ hasText: /Defeat Arid Butcher/ });
            await aridRow.getByText("1.14% · per kill", { exact: true }).waitFor({ state: "visible" });
            await routeRows(stdPanel).filter({ has: page.getByText("Defeat Jackal", { exact: true }) }).waitFor({ state: "hidden" });
            const aridCount = await routeRows(stdPanel).count();
            assert(
                aridCount >= 1 && aridCount < totalRoutes,
                `Arid Butcher filter did not narrow Blunderbuss routes: ${aridCount} of ${totalRoutes}`,
            );
            observedFilterCounts.aridButcherVisibleRows = aridCount;
            localFilterMatchAridButcherMs.push(matchElapsed);
            localFilterAllMs.push(matchElapsed);
            if (TRACE_FILTER_PAINT) filterPaintMs.match.push(matchPaint);

            // B2. Settled local filter: negative miss transition ("no such route e2e" -> status + 0 rows).
            await search.selectText();
            await afterPaint(page);
            const { elapsedMs: missElapsed, rendererMs: missPaint } = await measureStandardWorkbench(page, "miss",
                () => page.keyboard.insertText("no such route e2e"));
            await stdPanel
                .getByRole("status")
                .getByText("No routes match the active filters", { exact: true })
                .waitFor({ state: "visible" });
            const missCount = await routeRows(stdPanel).count();
            assert.equal(missCount, 0, `Miss query left ${missCount} route rows visible`);
            observedFilterCounts.missVisibleRows = missCount;
            localFilterMissZeroRowsMs.push(missElapsed);
            localFilterAllMs.push(missElapsed);
            if (TRACE_FILTER_PAINT) filterPaintMs.miss.push(missPaint);

            // B3. Settled local filter: clear filters restore -> Jackal lead route visible again.
            const clearBtn = stdPanel.getByRole("button", { name: "Clear filters", exact: true });
            const clearFilters = await preparePointerAction(page, clearBtn, profile.mobile);
            const { elapsedMs: clearElapsed, rendererMs: clearPaint } = await measureStandardWorkbench(page, "clear",
                clearFilters, totalRoutes);
            await waitForStandardBlunderbussLead(stdPanel);
            assert.equal(await search.inputValue(), "", "Clear filters did not reset Search routes input");
            localFilterClearRestoreMs.push(clearElapsed);
            localFilterAllMs.push(clearElapsed);
            if (TRACE_FILTER_PAINT) filterPaintMs.clear.push(clearPaint);

            // C. Cached reopen: Resource family representative (Orokin Cell) via exact hash -> How to Get tab.
            network.reset();
            let t0 = performance.now();
            await page.evaluate((hash) => {
                window.location.hash = hash;
            }, dossierHash(OROKIN_CELL.kind, OROKIN_CELL.path));
            const resDialog = await waitForDossier(page, OROKIN_CELL.title);
            const resPanel = await getHowToGetPanel(resDialog);
            await waitForResourceOrokinCell(resPanel);
            await afterPaint(page);
            const resElapsed = performance.now() - t0;
            recordReopenCache(network.snapshot());
            cachedOpenResourceMs.push(resElapsed);
            cachedOpenAllMs.push(resElapsed);

            // D. Cached reopen: Non-playable archive blocker (Primed Blunderbuss) via exact hash -> blocker banner.
            network.reset();
            t0 = performance.now();
            await page.evaluate((hash) => {
                window.location.hash = hash;
            }, dossierHash(PRIMED_BLUNDERBUSS.kind, PRIMED_BLUNDERBUSS.path));
            const primedDialog = await waitForDossier(page, PRIMED_BLUNDERBUSS.title);
            await waitForPrimedBlunderbussBlocker(primedDialog);
            await afterPaint(page);
            const primedElapsed = performance.now() - t0;
            recordReopenCache(network.snapshot());
            cachedOpenBlockerMs.push(primedElapsed);
            cachedOpenAllMs.push(primedElapsed);

            // Return to Codex for the next iteration's UI launcher reopen.
            await page.evaluate((hash) => {
                window.location.hash = hash;
            }, CODEX_BLUNDERBUSS_HASH);
            await page.getByRole("dialog").waitFor({ state: "hidden" });
            await blunderbussLauncher.waitFor({ state: "visible" });
            await afterPaint(page);
        }

        heapMb = await page.evaluate(() => {
            const mem = performance.memory;
            return mem ? Number((mem.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null;
        });
        profileProblems.push(...warm.problems);
    } finally {
        await warm.context.close();
    }

    assert.deepEqual(profileProblems, [], `[${profile.name}] Browser or local dist errors detected`);

    const coldStats = stats(coldActionableDossierMs);
    const cachedStdStats = stats(cachedOpenStandardMs);
    const cachedResStats = stats(cachedOpenResourceMs);
    const cachedBlockerStats = stats(cachedOpenBlockerMs);
    const cachedAllStats = stats(cachedOpenAllMs);
    const filterMatchStats = stats(localFilterMatchAridButcherMs);
    const filterMissStats = stats(localFilterMissZeroRowsMs);
    const filterClearStats = stats(localFilterClearRestoreMs);
    const filterAllStats = stats(localFilterAllMs);

    const budgets = {
        settledLocalFilterMatchAridButcherP95Ms: checkStrictBudget(filterMatchStats.p95, BUDGETS.settledLocalFilterP95Ms),
        settledLocalFilterMissZeroRowsP95Ms: checkStrictBudget(filterMissStats.p95, BUDGETS.settledLocalFilterP95Ms),
        settledLocalFilterClearRestoreP95Ms: checkStrictBudget(filterClearStats.p95, BUDGETS.settledLocalFilterP95Ms),
        settledLocalFilterCombinedP95Ms: checkStrictBudget(filterAllStats.p95, BUDGETS.settledLocalFilterP95Ms),
        cachedOpenStandardBlunderbussP95Ms: checkStrictBudget(cachedStdStats.p95, BUDGETS.cachedDossierOpenP95Ms),
        cachedOpenResourceOrokinCellP95Ms: checkStrictBudget(cachedResStats.p95, BUDGETS.cachedDossierOpenP95Ms),
        cachedOpenBlockerPrimedBlunderbussP95Ms: checkStrictBudget(cachedBlockerStats.p95, BUDGETS.cachedDossierOpenP95Ms),
        cachedOpenCombinedP95Ms: checkStrictBudget(cachedAllStats.p95, BUDGETS.cachedDossierOpenP95Ms),
        coldInitialActionableDossierP95Ms: checkStrictBudget(coldStats.p95, BUDGETS.initialActionableDossierMobileP95Ms),
        coldNoMonolithicLedger: { pass: !coldDownloadedLedger },
        warmReopenZeroBucketNetworkFetches: {
            pass: warmCacheAccounting.reopenBucketNetworkFetches === 0,
            actualFetches: warmCacheAccounting.reopenBucketNetworkFetches,
        },
        zeroBrowserErrors: { pass: profileProblems.length === 0, errorCount: profileProblems.length },
    };

    const allBudgetsPassed = Object.values(budgets).every((entry) => entry.pass);

    return {
        profile: profile.name,
        runs,
        viewport: profile.viewport,
        mobile: profile.mobile,
        theme: profile.theme,
        throttling: {
            cpuThrottleRate: profile.cpuThrottleRate,
            network: profile.network ?? {
                preset: "unthrottled-local-loopback",
                downloadBytesPerSec: null,
                uploadBytesPerSec: null,
                latencyMs: 0,
                connectionType: "none",
            },
        },
        cacheLayers: {
            cold: {
                layer: "fresh-browser-context-local-dist-server",
                description: "Fresh Playwright browser context per run; empty HTTP cache and empty JS in-memory record cache; assets fetched from 127.0.0.1 dist server.",
                verifiedStandardBucketFetchRuns: coldBucketFetchVerifiedRuns,
                downloadedMonolithicLedger: coldDownloadedLedger,
            },
            warm: {
                layer: "established-spa-in-memory-record-cache",
                description: "Single established SPA session after verified warm-up; distinguishes JS in-memory record cache hits from browser HTTP cache hits and local dist server fetches.",
                ...warmCacheAccounting,
            },
        },
        observedFilterCounts,
        heapMb,
        ...(TRACE_FILTER_PAINT ? {
            rendererFilterPaintMs: Object.fromEntries(Object.entries(filterPaintMs).map(([key, values]) => [key, stats(values)])),
            rendererCachedOpenStandardPaintMs: stats(cachedOpenStandardPaintMs),
        } : {}),
        metrics: {
            coldInitialActionableDossierMs: coldStats,
            coldTransferBytes: byteStats(coldTransferBytes),
            coldLocalServerRequests: byteStats(coldLocalServerRequests),
            cachedOpenStandardBlunderbussMs: cachedStdStats,
            cachedOpenResourceOrokinCellMs: cachedResStats,
            cachedOpenBlockerPrimedBlunderbussMs: cachedBlockerStats,
            cachedOpenCombinedMs: cachedAllStats,
            localFilterMatchAridButcherMs: filterMatchStats,
            localFilterMissZeroRowsMs: filterMissStats,
            localFilterClearRestoreMs: filterClearStats,
            localFilterCombinedMs: filterAllStats,
        },
        budgets,
        allBudgetsPassed,
    };
}

async function resolveOutFile() {
    if (process.env.ACQ_BENCH_OUT) {
        const explicit = path.resolve(process.env.ACQ_BENCH_OUT);
        await mkdir(path.dirname(explicit), { recursive: true });
        return explicit;
    }
    const dir = await mkdtemp(path.join(os.tmpdir(), "tenno-acq-bench-"));
    return path.join(dir, "acquisition-workbench-performance.json");
}

async function main() {
    const runs = parseRuns();
    const isSmoke = runs < OFFICIAL_RUNS;
    const distDir = path.resolve(process.env.ACQ_BENCH_DIST_DIR || process.env.DIST_DIR || path.join(ROOT, "dist"));
    const { identity, manifest } = readAcquisitionDistInputs(distDir);
    const visualReceiptIdentity = { ...identity, manifestVersion: manifest.manifestVersion };
    const fingerprints = await fingerprintDist(distDir);
    const outFile = await resolveOutFile();
    // Preencode once, outside measured intervals. The browser receives the same build bytes after decoding.
    const dist = await startDistServer(distDir, { compressCode: true });
    const blockedExternalOrigins = new Set();
    const browser = await chromium.launch({ headless: true });

    try {
        assert.equal(dist.buildSha, visualReceiptIdentity.buildSha, "Served build ID changed after reading visual receipt inputs");
        const profiles = [];
        for (const profile of PROFILES) {
            const result = await benchmarkProfile(browser, dist, profile, runs, blockedExternalOrigins);
            profiles.push(result);
        }

        const overallBudgetsPassed = profiles.every((p) => p.allBudgetsPassed);
        const report = {
            schemaVersion: 2,
            evidenceType: "performance-benchmark-only",
            scope: "Exact-ID acquisition workbench timing benchmark (cold actionable dossier, warm cached reopens, settled local route filter). Separate from functional E2E matrix and visual inspection.",
            visualReview: "not performed; performance timing harness only",
            standardWorkbenchTiming: "Native pointer or text input dispatch to two consecutive ready animation frames. Playwright locates controls and prepares focus or selection before the timer; independent locator assertions run after timing.",
            runMode: isSmoke ? "smoke" : "official-30run",
            officialRunsRequired: OFFICIAL_RUNS,
            runsPerProfile: runs,
            officialGateEligible: !isSmoke,
            gateEnforced: !isSmoke,
            overallBudgetsPassed,
            ...(isSmoke
                ? {
                    smokeNote: `Reduced run (${runs}/${OFFICIAL_RUNS}) validates harness execution only and cannot sign off the official 30-run performance gate.`,
                }
                : {}),
            generatedAtUtc: new Date().toISOString(),
            distDir,
            outputFile: outFile,
            historicalEvidencePreserved: path.resolve(outFile) !== HISTORICAL_EVIDENCE_PATH,
            buildSha: dist.buildSha,
            ...fingerprints,
            visualReceiptIdentity,
            worldStateFixtureSha256: digest(JSON.stringify([SYNTHETIC_WORLD_STATE, SYNTHETIC_OFFICIAL_STATE])),
            syntheticClock: new Date(FIXTURE_EPOCH).toISOString(),
            syntheticClockMode: "fixed Date; native event, timer and animation-frame clocks",
            host: {
                platform: process.platform,
                arch: process.arch,
                nodeVersion: process.version,
                cpuModel: os.cpus()[0]?.model ?? null,
                cpuCount: os.cpus().length,
            },
            browser: {
                engine: "chromium",
                version: browser.version(),
            },
            fixtureScope: {
                coldTarget: {
                    ...STANDARD_BLUNDERBUSS,
                    canonicalId: canonicalId(STANDARD_BLUNDERBUSS),
                    expectedLeadAction: "Defeat Jackal",
                    expectedLeadMetric: "75.88% · per kill",
                },
                cachedTargets: [
                    {
                        ...STANDARD_BLUNDERBUSS,
                        canonicalId: canonicalId(STANDARD_BLUNDERBUSS),
                        reopenMethod: "Codex UI launcher button -> How to Get tab -> Lead route painted",
                    },
                    {
                        ...OROKIN_CELL,
                        canonicalId: canonicalId(OROKIN_CELL),
                        reopenMethod: "Exact dossier hash -> How to Get tab -> Actionable Saturn/Ceres route painted",
                    },
                    {
                        ...PRIMED_BLUNDERBUSS,
                        canonicalId: canonicalId(PRIMED_BLUNDERBUSS),
                        reopenMethod: "Exact dossier hash -> Non-playable archive blocker banner painted",
                    },
                ],
                localFilterTransitions: [
                    { name: "match", query: "Arid Butcher", expected: "Defeat Arid Butcher (1.14% · per kill), Defeat Jackal hidden, narrowed row count" },
                    { name: "miss", query: "no such route e2e", expected: "Status 'No routes match the active filters', 0 visible route rows" },
                    { name: "clear", action: "Clear filters button", expected: "Lead route Defeat Jackal (75.88% · per kill) restored, input empty" },
                ],
                externalNetworkPolicy: "Local dist on 127.0.0.1 with preencoded gzip JS/CSS; world state fulfilled from synthetic fixtures; other external origins aborted.",
            },
            budgets: {
                settledLocalFilterP95Ms: `< ${BUDGETS.settledLocalFilterP95Ms}`,
                cachedDossierOpenP95Ms: `< ${BUDGETS.cachedDossierOpenP95Ms}`,
                initialActionableDossierMobileP95Ms: `< ${BUDGETS.initialActionableDossierMobileP95Ms}`,
            },
            profiles,
            blockedExternalOrigins: [...blockedExternalOrigins].sort(),
        };

        await writeFile(outFile, JSON.stringify(report, null, 2) + "\n", "utf8");
        console.log(`Wrote ${outFile} (mode=${report.runMode}, overallBudgetsPassed=${overallBudgetsPassed})`);
        for (const p of profiles) {
            console.log(
                `[${p.profile}] cold p95=${p.metrics.coldInitialActionableDossierMs.p95}ms | `
                + `cached(std/res/blocker) p95=${p.metrics.cachedOpenStandardBlunderbussMs.p95}/${p.metrics.cachedOpenResourceOrokinCellMs.p95}/${p.metrics.cachedOpenBlockerPrimedBlunderbussMs.p95}ms | `
                + `filter(match/miss/clear) p95=${p.metrics.localFilterMatchAridButcherMs.p95}/${p.metrics.localFilterMissZeroRowsMs.p95}/${p.metrics.localFilterClearRestoreMs.p95}ms | `
                + `pass=${p.allBudgetsPassed}`,
            );
        }

        if (!isSmoke && !overallBudgetsPassed) {
            console.error("Official 30-run performance gate failed: one or more strict p95 budgets were exceeded.");
            process.exitCode = 1;
        }
    } finally {
        await browser.close();
        await new Promise((resolve) => dist.server.close(resolve));
    }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
    main().catch((err) => {
        console.error(err);
        process.exitCode = 1;
    });
}
