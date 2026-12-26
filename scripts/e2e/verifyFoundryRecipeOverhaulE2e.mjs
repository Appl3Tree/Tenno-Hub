import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { CASES, caseRecipeKeys, catalogId } from "./foundryBrowserCases.mjs";
import { assertLayout, stepsFor } from "./foundryBrowserSurfaces.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const BASELINE_ID = "0f69ac0d";
const ENGINES = ["chromium", "webkit"];
const THEMES = ["dark", "light"];
const VIEWPORTS = [
    { id: "1366x768", width: 1366, height: 768, mobile: false },
    { id: "390x844", width: 390, height: 844, mobile: true },
    { id: "360x800", width: 360, height: 800, mobile: true },
    { id: "320x568", width: 320, height: 568, mobile: true },
];
const URL_BASE = "/Tenno-Hub/";
const MIME = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".webp": "image/webp",
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".gif": "image/gif", ".ico": "image/x-icon",
    ".avif": "image/avif", ".woff2": "font/woff2", ".woff": "font/woff", ".wasm": "application/wasm", ".txt": "text/plain; charset=utf-8",
};
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const now = () => new Date().toISOString();
const errorText = (err) => err instanceof Error ? err.message : String(err);

function usage() {
    console.log(`Usage: node scripts/e2e/verifyFoundryRecipeOverhaulE2e.mjs [options]
  --candidate-dist PATH   Candidate production dist (default: dist beside the script's repo)
  --baseline-dist PATH    Optional production dist built from ${BASELINE_ID}, for before captures
  --cases IDS             Comma-separated case IDs (see --list)
  --engines NAMES         chromium,webkit
  --viewports SIZES       1366x768,390x844,360x800,320x568
  --themes NAMES          dark,light
  --output PATH           Parent directory for a new receipt/capture directory (default: OS temp)
  --timeout-ms N          Locator/action timeout (default: 10000)
  --no-screenshots        Assertions only; records that no visual evidence was captured
  --list                  Print case IDs, full and selected coverage without loading Playwright
  --help

Without filters the runner schedules every case in all 16 engine/viewport/theme configurations.
Capture files are not visual approvals. Baseline results use the same candidate oracle but do not gate candidate exit status.
Example: --cases cipher,brakk --engines chromium --viewports 390x844 --themes light --no-screenshots`);
}

function select(input, options, flag, key = (entry) => entry) {
    if (input === undefined) return options;
    const requested = new Set(input.split(",").map((part) => part.trim()));
    const valid = new Set(options.map(key));
    const unknown = [...requested].filter((id) => !valid.has(id));
    if (unknown.length) throw new Error(`Unknown --${flag} values: ${unknown.map((value) => JSON.stringify(value)).join(", ")}. See --list.`);
    return options.filter((entry) => requested.has(key(entry)));
}

function readOptions() {
    const { values } = parseArgs({ options: {
        "candidate-dist": { type: "string" }, "baseline-dist": { type: "string" },
        cases: { type: "string" }, engines: { type: "string" }, viewports: { type: "string" }, themes: { type: "string" },
        output: { type: "string" }, "timeout-ms": { type: "string" },
        "no-screenshots": { type: "boolean" }, list: { type: "boolean" }, help: { type: "boolean" },
    } });
    if (values.help) return { help: true };
    const timeout = Number(values["timeout-ms"] ?? 10000);
    if (!Number.isSafeInteger(timeout) || timeout <= 0) throw new Error("--timeout-ms must be a positive integer.");
    return {
        engines: select(values.engines ?? process.env.FOUNDRY_E2E_ENGINES, ENGINES, "engines"),
        viewports: select(values.viewports ?? process.env.FOUNDRY_E2E_VIEWPORTS, VIEWPORTS, "viewports", (vp) => vp.id),
        themes: select(values.themes ?? process.env.FOUNDRY_E2E_THEMES, THEMES, "themes"),
        cases: select(values.cases ?? process.env.FOUNDRY_E2E_CASES, CASES, "cases", (entry) => entry.id),
        candidateDir: path.resolve(values["candidate-dist"] ?? process.env.FOUNDRY_E2E_CANDIDATE_DIST ?? path.join(ROOT, "dist")),
        baselineDir: (values["baseline-dist"] ?? process.env.FOUNDRY_E2E_BASELINE_DIST) || null,
        outputParent: path.resolve(values.output ?? process.env.FOUNDRY_E2E_SHOT_DIR ?? os.tmpdir()),
        screenshots: !values["no-screenshots"],
        list: values.list,
        timeout,
    };
}

function readDistTree(dir, relative = "") {
    const files = [];
    for (const entry of fs.readdirSync(path.join(dir, relative), { withFileTypes: true })) {
        const key = relative ? `${relative}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
            for (const file of readDistTree(dir, key)) files.push(file);
        } else if (entry.isFile()) files.push(key);
        else throw new Error(`Dist must contain ordinary files only: ${path.join(dir, key)}`);
    }
    return files;
}

function stamp(file) {
    const stat = fs.statSync(file, { bigint: true });
    return `${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}:${stat.ino}`;
}

async function digestFile(file) {
    const sum = createHash("sha256");
    for await (const data of fs.createReadStream(file)) sum.update(data);
    return sum.digest("hex");
}

async function snapshotBuild(key, dir) {
    const indexPath = path.join(dir, "index.html");
    if (!fs.existsSync(indexPath)) throw new Error(`${key} production index missing: ${indexPath}. Supply a built --${key}-dist directory.`);
    const index = fs.readFileSync(indexPath, "utf-8");
    const buildId = /<meta\s+name="wfpt-build-id"\s+content="([^"]+)"/.exec(index)?.[1];
    if (!buildId || buildId === "__APP_BUILD_ID__") throw new Error(`No injected production build ID in ${indexPath}`);
    if (key === "baseline" && (!/^[0-9a-f]{7,40}$/i.test(buildId) || !buildId.toLowerCase().startsWith(BASELINE_ID.slice(0, Math.min(buildId.length, BASELINE_ID.length))))) {
        throw new Error(`Baseline reports build ID ${buildId}; expected a Git ID matching ${BASELINE_ID}.`);
    }
    const files = new Map();
    const all = createHash("sha256");
    const data = createHash("sha256");
    let dataFiles = 0;
    for (const rel of readDistTree(dir).sort()) {
        const file = path.join(dir, rel);
        const before = stamp(file);
        const sha = await digestFile(file);
        if (stamp(file) !== before) throw new Error(`Dist changed during hashing: ${file}`);
        files.set(rel, { file, stamp: before, sha256: sha });
        const leaf = `${JSON.stringify([rel, sha])}\n`;
        all.update(leaf);
        if (rel.startsWith("data/")) {
            data.update(leaf);
            dataFiles += 1;
        }
    }
    if (dataFiles === 0) throw new Error(`Missing production datasets under ${path.join(dir, "data")}`);
    return { key, dir, files, provenance: {
        buildId, buildSha256: all.digest("hex"), datasetSha256: data.digest("hex"),
        indexSha256: files.get("index.html").sha256, files: files.size, dataFiles,
    } };
}

function verifyUnchanged(build) {
    const paths = readDistTree(build.dir);
    if (paths.length !== build.files.size) throw new Error(`${build.key} dist file set changed during the run.`);
    for (const rel of paths) {
        const expected = build.files.get(rel);
        if (!expected || stamp(expected.file) !== expected.stamp) throw new Error(`${build.key} dist changed during the run: ${rel}`);
    }
}

async function startDistServer(build) {
    const server = http.createServer((req, res) => {
        let urlPath;
        try { urlPath = decodeURIComponent(new URL(req.url, "http://127.0.0.1/").pathname); }
        catch { res.writeHead(400).end(); return; }
        if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405).end(); return; }
        const relative = (urlPath.startsWith(URL_BASE) ? urlPath.slice(URL_BASE.length) : urlPath.slice(1)) || "index.html";
        const entry = build.files.get(relative);
        if (!entry) { res.writeHead(404).end(); return; }
        let unchanged;
        try { unchanged = stamp(entry.file) === entry.stamp; }
        catch { unchanged = false; }
        if (!unchanged) { res.writeHead(409).end("Dist changed during the run."); return; }
        const gzip = relative.endsWith(".gz");
        const ext = path.extname(gzip ? relative.slice(0, -3) : relative).toLowerCase();
        res.writeHead(200, {
            "Content-Type": MIME[ext] ?? "application/octet-stream",
            "Cache-Control": "no-store",
            ...(gzip && { "Content-Encoding": "gzip" }),
        });
        if (req.method === "HEAD") { res.end(); return; }
        const stream = fs.createReadStream(entry.file);
        res.on("close", () => stream.destroy());
        stream.on("error", (err) => res.destroy(err));
        stream.pipe(res);
    });
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    const baseUrl = new URL(`http://127.0.0.1:${server.address().port}${URL_BASE}`);
    baseUrl.searchParams.set("version", build.provenance.buildId);
    return { baseUrl, close: () => new Promise((resolve) => server.close(resolve)) };
}

async function launchEngine(playwright, engine) {
    const variable = `PLAYWRIGHT_${engine.toUpperCase()}_EXECUTABLE_PATH`;
    const launcher = playwright?.[engine];
    const explicit = process.env[variable];
    const expected = explicit || launcher?.executablePath();
    try {
        if (!launcher) throw new Error("Playwright is not installed in this checkout.");
        const browser = await launcher.launch({ headless: true, ...(explicit && { executablePath: path.resolve(explicit) }) });
        return { browser, version: browser.version() };
    } catch (err) {
        const windowsCache = process.platform === "win32" && process.env.LOCALAPPDATA
            ? `, Windows default cache=${path.join(process.env.LOCALAPPDATA, "ms-playwright")}` : "";
        return { diagnostic: `${engine} launch failed on ${process.platform}/${process.arch} (${process.version}): ${errorText(err)}\n`
            + `Expected executable: ${expected ?? "unavailable"} (${expected && fs.existsSync(expected) ? "present" : "missing"}). `
            + `PLAYWRIGHT_BROWSERS_PATH=${process.env.PLAYWRIGHT_BROWSERS_PATH ?? "(default)"}${windowsCache}. `
            + `Install the browser revisions matching this checkout with \`npx playwright install ${engine}\`, or set ${variable} to a compatible executable. No engine was substituted.` };
    }
}

function fixtureFor(c, theme) {
    return {
        theme,
        preferences: { accessibilityMode: "ignore-prerequisites", spoilerProtection: false },
        profile: {
            // Same persisted Zustand envelope as verifyCodexFiltersE2e.mjs.
            // Version 0 asks the app's migration to initialize omitted defaults.
            state: { state: {
                meta: { schemaVersion: 2, createdAtIso: "2026-01-01T00:00:00.000Z", updatedAtIso: "2026-01-01T00:00:00.000Z" },
                player: { platform: "PC", accountId: "", displayName: "Foundry QA", masteryRank: 20 },
                inventory: { credits: 0, platinum: 0, counts: Object.fromEntries((c.stock ?? []).map(([entry, count]) => [catalogId(entry.path), count])) },
                goals: [], prereqs: { completed: c.prereqs ?? {} }, ui: { activePage: "codex", expandedGoalNodes: {} },
            } },
            version: 0,
        },
    };
}

function resultFor(tuple, build, diagnostic) {
    return {
        id: tuple.id,
        build: tuple.build,
        engine: tuple.engine,
        viewport: tuple.viewport,
        theme: tuple.theme,
        caseId: tuple.caseId,
        provenance: build.provenance,
        fixtureSha256: tuple.fixtureSha256,
        recipeKeys: tuple.recipeKeys,
        assertions: [],
        captures: [],
        diagnostics: diagnostic ? [diagnostic] : [],
        visualInspection: "not-performed",
    };
}

function blockedResult(tuple, build, diagnostic) {
    return {
        ...resultFor(tuple, build, diagnostic), status: "blocked",
        assertions: tuple.actions.map(({ id, surface, recipeKeys }) => ({ id, surface, recipeKeys, status: "not-run" })),
    };
}

async function runTuple(tuple, config, build, baseUrl, browser, out, options) {
    const startedAt = performance.now();
    const result = resultFor(tuple, build);
    const { c, vp, steps } = config;
    let context;
    try {
        context = await browser.newContext({
            viewport: { width: vp.width, height: vp.height }, hasTouch: vp.mobile, isMobile: vp.mobile,
            colorScheme: tuple.theme, locale: "en-US", timezoneId: "UTC", serviceWorkers: "block",
        });
        // Only seed an empty test context; normal app actions own subsequent
        // persistence. Do not set DOM classes or expose/mutate the live store.
        await context.addInitScript(({ origin, fixture }) => {
            if (location.origin !== origin || window.top !== window) return;
            if (localStorage.getItem("wf_tracker_state_v3") === null) {
                localStorage.setItem("wf_tracker_state_v3", JSON.stringify(fixture.profile));
                localStorage.setItem("wft_theme_v1", fixture.theme);
                localStorage.setItem("tnh.farmingPlanner.preferences.v1", JSON.stringify(fixture.preferences));
            }
        }, { origin: baseUrl.origin, fixture: fixtureFor(c, tuple.theme) });
        const external = new Set();
        await context.route("**/*", (route) => {
            const url = new URL(route.request().url());
            if (url.origin === baseUrl.origin || url.protocol === "data:" || url.protocol === "blob:") return route.continue();
            external.add(url.origin);
            return route.abort("blockedbyclient");
        });
        const page = await context.newPage();
        page.setDefaultTimeout(options.timeout);
        page.setDefaultNavigationTimeout(options.timeout);
        const runtimeErrors = new Set();
        page.on("pageerror", (err) => runtimeErrors.add(`pageerror: ${errorText(err)}`));
        page.on("response", (response) => {
            const url = new URL(response.url());
            if (url.origin === baseUrl.origin && response.status() >= 400) runtimeErrors.add(`HTTP ${response.status()} ${url.pathname}`);
        });
        page.on("console", (msg) => {
            if (msg.type() !== "error") return;
            const url = msg.location().url;
            if (url && URL.canParse(url) && external.has(new URL(url).origin)) return;
            // Engine network messages caused by context abort are not uncaught app errors.
            if (!url && /^(?:Failed to load resource: (?:net::ERR_BLOCKED_BY_CLIENT|Blocked by the client)|The operation couldn’t be completed\. \(WebKitErrorDomain error 104\.\))$/i.test(msg.text())) return;
            runtimeErrors.add(`console.error: ${msg.text()}`);
        });
        const session = { page, baseUrl, theme: tuple.theme, viewport: vp, mobile: vp.mobile };
        for (const step of steps) {
            session.anchor = null;
            let capture;
            session.capture = async () => {
                if (!options.screenshots || !step.capture || capture) return;
                capture = { id: step.id, surface: step.surface, recipeKeys: step.recipeKeys, status: "not-reached" };
                result.captures.push(capture);
                try {
                    if (!session.anchor || !(await session.anchor.isVisible())) return;
                    await session.anchor.scrollIntoViewIfNeeded();
                    const file = `${tuple.id}-${step.id}.png`;
                    const bytes = await page.screenshot({ path: path.join(out, file), fullPage: false, timeout: options.timeout });
                    Object.assign(capture, { status: "captured", file, sha256: sha256(bytes), url: page.url(), ...build.provenance });
                } catch (err) {
                    Object.assign(capture, { status: "capture-error", error: errorText(err) });
                }
            };
            const begin = performance.now();
            const assertion = { id: step.id, surface: step.surface, recipeKeys: step.recipeKeys };
            try {
                assertion.observed = await step.action(session);
                assertion.layout = await assertLayout(session);
                assertion.status = step.dispute ? "unresolved" : "passed";
            } catch (err) {
                assertion.status = "failed";
                assertion.error = errorText(err);
            }
            assertion.durationMs = Math.round(performance.now() - begin);
            if (step.dispute) assertion.unresolved = step.dispute;
            result.assertions.push(assertion);
            if (assertion.status !== "failed") await session.capture();
        }
        result.diagnostics.push(...runtimeErrors);
        result.blockedExternalOrigins = [...external].sort();
        result.status = result.diagnostics.length || result.assertions.some((a) => a.status === "failed") ? "failed"
            : result.assertions.some((a) => a.status === "unresolved") ? "unresolved" : "passed";
    } catch (err) {
        result.status = "blocked";
        result.diagnostics.push(errorText(err));
        const ran = new Set(result.assertions.map((assertion) => assertion.id));
        result.assertions.push(...tuple.actions.filter((step) => !ran.has(step.id)).map((step) => ({ ...step, status: "not-run" })));
    } finally {
        if (context) await context.close().catch((err) => {
            result.diagnostics.push(`context.close: ${errorText(err)}`);
            result.status = "failed";
        });
    }
    result.durationMs = Math.round(performance.now() - startedAt);
    return result;
}

function makeMatrix(options, builds, caseById) {
    const casesByTheme = new Map(options.themes.map((theme) => [theme, [...caseById.values()].map(({ c, steps }) => ({
        caseId: c.id, recipeKeys: caseRecipeKeys(c), fixtureSha256: sha256(JSON.stringify(fixtureFor(c, theme))),
        actions: steps.map(({ id, surface, recipeKeys, capture, dispute }) => ({ id, surface, recipeKeys, capture: capture && options.screenshots, dispute })),
    }))]));
    return builds.flatMap((build) => options.engines.flatMap((engine) => options.viewports.flatMap((vp) => options.themes.flatMap((theme) =>
        casesByTheme.get(theme).map((entry) => ({
            ...entry, id: `${build}-${engine}-${vp.id}-${theme}-${entry.caseId}`, build, engine, viewport: vp.id, theme,
        })),
    ))));
}

async function run() {
    const options = readOptions();
    if (options.help) { usage(); return; }
    const fullTuplesPerBuild = ENGINES.length * VIEWPORTS.length * THEMES.length * CASES.length;
    const buildKeys = options.baselineDir ? ["baseline", "candidate"] : ["candidate"];
    const caseById = new Map(options.cases.map((c) => [c.id, { c, steps: stepsFor(c) }]));
    const expected = makeMatrix(options, buildKeys, caseById);
    if (options.list) {
        console.log(JSON.stringify({ engines: ENGINES, viewports: VIEWPORTS, themes: THEMES, cases: CASES.map((c) => c.id), fullTuplesPerBuild, selectedTuples: expected.length }, null, 2));
        return;
    }
    const baseDir = options.baselineDir ? path.resolve(options.baselineDir) : null;
    const inputDirs = [options.candidateDir, ...(baseDir ? [baseDir] : [])];
    if (inputDirs.some((dir) => {
        const relative = path.relative(dir, options.outputParent);
        return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
    })) throw new Error("--output cannot be inside a dist directory (dist inputs must stay unchanged).");
    if (baseDir && (baseDir === options.candidateDir || (inputDirs.every((dir) => fs.existsSync(dir)) && fs.realpathSync(baseDir) === fs.realpathSync(options.candidateDir)))) {
        throw new Error("Baseline and candidate must be separate dist inputs.");
    }

    fs.mkdirSync(options.outputParent, { recursive: true });
    const out = fs.mkdtempSync(path.join(options.outputParent, "tenno-hub-foundry-e2e-"));
    const progressPath = path.join(out, "progress.jsonl");
    const reportPath = path.join(out, "foundry-e2e-report.json");
    const matrixSha256 = sha256(JSON.stringify(expected));
    const runnerSources = [import.meta.url, new URL("./foundryBrowserCases.mjs", import.meta.url), new URL("./foundryBrowserSurfaces.mjs", import.meta.url)];
    const report = {
        schemaVersion: 1, startedAt: now(), baselineRevision: BASELINE_ID, matrixSha256,
        runnerSha256: sha256(JSON.stringify(runnerSources.map((source) => sha256(fs.readFileSync(fileURLToPath(source)))))),
        captureEnabled: options.screenshots, visualInspection: "not-performed",
        fingerprints: { format: "SHA-256 over sorted JSON [dist-relative path, file SHA-256] lines", buildScope: "all dist files", datasetScope: "dist/data/**; inlined datasets are covered by buildSha256" },
        fullTuplesPerBuild, fullCandidateSelection: expected.filter((tuple) => tuple.build === "candidate").length === fullTuplesPerBuild,
        fullMatrixDimensions: { engines: ENGINES, viewports: VIEWPORTS, themes: THEMES, cases: CASES.map((c) => c.id) },
        expected, references: Object.fromEntries(options.cases.map((c) => [c.id, c.reference])), builds: {}, engines: {}, results: [],
    };
    const save = () => fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
    save();
    console.error(`Foundry E2E: ${expected.length} scheduled tuples; ${reportPath}`);
    let playwright;
    let importError;
    try { playwright = await import("playwright"); }
    catch (err) {
        for (const base of [path.join(ROOT, ".cache/acquisition-qa/package.json"), path.join(ROOT, "package.json")]) {
            try { playwright = createRequire(base)("playwright"); break; } catch { /* try next */ }
        }
        if (!playwright) importError = errorText(err);
    }
    const engines = new Map();
    const viewportById = new Map(options.viewports.map((vp) => [vp.id, vp]));
    const record = (result) => {
        report.results.push(result);
        fs.appendFileSync(progressPath, `${JSON.stringify({ matrixSha256, ...result })}\n`);
        console.error(`[${report.results.length}/${expected.length}] ${result.id}: ${result.status}`);
    };
    try {
        for (const key of buildKeys) {
            const tuples = expected.filter((tuple) => tuple.build === key);
            const dir = key === "candidate" ? options.candidateDir : baseDir;
            let build = { key, dir, provenance: null };
            let server;
            try {
                build = await snapshotBuild(key, dir);
                report.builds[key] = { dir, ...build.provenance, status: "running" };
                server = await startDistServer(build);
            } catch (err) {
                const diagnostic = errorText(err);
                report.builds[key] = { dir, status: "blocked", diagnostic };
                for (const tuple of tuples) record(blockedResult(tuple, build, diagnostic));
                continue;
            }
            try {
                for (const tuple of tuples) {
                    if (!engines.has(tuple.engine)) {
                        const launched = await launchEngine(playwright, tuple.engine);
                        if (importError) launched.diagnostic += `\nPlaywright import: ${importError}`;
                        engines.set(tuple.engine, launched);
                        const { browser: _browser, ...evidence } = launched;
                        report.engines[tuple.engine] = evidence;
                        if (launched.diagnostic) console.error(launched.diagnostic);
                    }
                    const { browser, diagnostic } = engines.get(tuple.engine);
                    if (!browser) { record(blockedResult(tuple, build, diagnostic)); continue; }
                    const config = { ...caseById.get(tuple.caseId), vp: viewportById.get(tuple.viewport) };
                    record(await runTuple(tuple, config, build, server.baseUrl, browser, out, options));
                }
                verifyUnchanged(build);
                report.builds[key].status = "unchanged";
            } catch (err) {
                Object.assign(report.builds[key], { status: "invalidated", diagnostic: errorText(err) });
            } finally {
                await server.close();
                save();
            }
        }
    } finally {
        for (const [engine, { browser }] of engines) {
            if (browser) await browser.close().catch((err) => { report.engines[engine].closeError = errorText(err); });
        }
        report.finishedAt = now();
        report.summaries = Object.fromEntries(buildKeys.map((key) => {
            const results = report.results.filter((r) => r.build === key);
            const wanted = expected.filter((t) => t.build === key).length;
            const captures = results.flatMap((r) => r.captures);
            const capturesExpected = expected.filter((t) => t.build === key).reduce((sum, t) => sum + t.actions.filter((a) => a.capture).length, 0);
            return [key, {
                expectedTuples: wanted, recordedTuples: results.length, missingTuples: wanted - results.length,
                passed: results.filter((r) => r.status === "passed").length,
                failed: results.filter((r) => r.status === "failed").length,
                blocked: results.filter((r) => r.status === "blocked").length,
                unresolved: results.filter((r) => r.status === "unresolved").length,
                capturesExpected, capturesRecorded: captures.filter((capture) => capture.status === "captured").length,
            }];
        }));
        save();
    }
    console.log(JSON.stringify({ reportPath, progressPath, matrixSha256, summaries: report.summaries, visualInspection: report.visualInspection }, null, 2));
    const candidate = report.summaries.candidate;
    if (report.builds.candidate.status !== "unchanged" || candidate.passed !== candidate.expectedTuples || candidate.capturesRecorded !== candidate.capturesExpected
        || (baseDir && (report.builds.baseline.status !== "unchanged" || report.summaries.baseline.blocked || report.summaries.baseline.missingTuples))) process.exitCode = 1;
}

run().catch((err) => { console.error(err); process.exitCode = 1; });
