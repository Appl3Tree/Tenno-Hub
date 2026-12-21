// Run the same deterministic shards in a base and feature checkout.
// Usage: node scripts/runFarmingRegressionShards.mjs [--shard N] [--timeout-ms 120000] [--list]
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";

const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(name) ? Number(args[args.indexOf(name) + 1]) : fallback;
const timeout = option("--timeout-ms", 360000);
if (!Number.isSafeInteger(timeout) || timeout < 1000) throw new Error("Invalid timeout.");
const groupSize = option("--group-size", 5);
const jobs = option("--jobs", 1);
const testTimeout = option("--test-timeout-ms", undefined);
if (testTimeout !== undefined && (!Number.isSafeInteger(testTimeout) || testTimeout < 1000)) throw new Error("Invalid test timeout.");
if (!Number.isSafeInteger(groupSize) || groupSize < 1 || groupSize > 15) throw new Error("Invalid group size.");
if (!Number.isSafeInteger(jobs) || jobs < 1 || jobs > 3) throw new Error("Use one to three jobs.");
const stringOption = (name) => args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
const compareWorkdir = stringOption("--compare-workdir");
const reportPath = stringOption("--report");
const resumePath = stringOption("--resume-report");
const vitest = path.resolve("node_modules/vitest/vitest.mjs");
const common = ["--configLoader", "runner", "--pool=forks", "--maxWorkers=1", "--no-file-parallelism", "--reporter=dot"];
function filesIn(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const file = `${dir}/${entry.name}`;
        return entry.isDirectory() ? filesIn(file) : /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file) ? [file] : [];
    });
}
const optimizer = "src/domain/logic/__tests__/buildOptimizer.test.ts";
const isExhaustiveTestFile = (file) => /\/buildOptimizer\.exhaustive\.[^/]+\.test\.ts$/.test(file);
const allOtherFiles = [...filesIn("src"), ...filesIn("scripts")].filter((file) => file !== optimizer).sort();
const files = allOtherFiles.filter((file) => !isExhaustiveTestFile(file));
const exhaustiveFiles = allOtherFiles.filter(isExhaustiveTestFile);
const shards = [];
for (let i = 0; i < files.length; i += 12) shards.push({ files: files.slice(i, i + 12) });
const escape = (name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const perTestSuites = [optimizer, ...exhaustiveFiles];
const collected = spawnSync(process.execPath, [vitest, "list", ...perTestSuites, "--json", "--configLoader", "runner"], { encoding: "utf8", timeout, maxBuffer: 20 * 1024 * 1024 });
if (collected.status !== 0) throw new Error(`Optimizer collection failed: ${collected.error?.message ?? collected.stderr}`);
const tests = JSON.parse(collected.stdout);
for (const suiteFile of perTestSuites) {
    const absSuite = path.resolve(suiteFile);
    const suiteTests = tests.filter((t) => path.resolve(t.file) === absSuite);
    const names = [...new Set(suiteTests.map((test) => test.name.replaceAll(" > ", " ")))].sort();
    if (isExhaustiveTestFile(suiteFile)) {
        // Every exhaustive test case gets its own isolated process and respects its declared up-to-30m Vitest timeout.
        for (const name of names) shards.push({ files: [suiteFile], pattern: `^${escape(name)}$`, exhaustive: true });
    } else {
        const expensive = names.filter((name) => /exhaustive|seeded|randomized|rank.limited/i.test(name));
        const regular = names.filter((name) => !expensive.includes(name));
        for (let i = 0; i < regular.length; i += groupSize) shards.push({ files: [suiteFile], pattern: `^(?:${regular.slice(i, i + groupSize).map(escape).join("|")})$` });
        for (const name of expensive) shards.push({ files: [suiteFile], pattern: `^${escape(name)}$` });
    }
}
if (args.includes("--list")) { writeFileSync(1, `${JSON.stringify(shards.map((s, index) => ({ index, ...s })), null, 2)}\n`); process.exit(0); }
const fileShardCount = Math.ceil(files.length / 12);
// Retry inconclusive groups one test at a time on both revisions.
const retryReport = stringOption("--retry-report");
const retryIndividualReport = stringOption("--retry-individual-report");
if (retryReport && retryIndividualReport) throw new Error("Choose one retry report.");
const retryNamePattern = stringOption("--retry-name-pattern");
if (retryNamePattern && !retryReport) throw new Error("--retry-name-pattern requires --retry-report.");
const retryNameFilter = retryNamePattern ? new RegExp(retryNamePattern) : null;
const retryCases = new Map();
if (retryReport) {
    if (!compareWorkdir) throw new Error("Retry mode requires --compare-workdir.");
    const previous = JSON.parse(readFileSync(retryReport, "utf8"));
    for (const result of previous.filter((entry) => entry.timedOut || entry.baseline?.timedOut)) {
        const original = shards[result.shard];
        if (!original?.pattern) throw new Error("Only optimizer cases can be retried individually.");
        const pattern = new RegExp(original.pattern);
        const failedNames = new Set(result.failedTests.map((name) => name.replace(`${optimizer} > `, "").replaceAll(" > ", " ")));
        for (const name of names.filter((candidate) => pattern.test(candidate) && (!retryNameFilter || retryNameFilter.test(candidate)) && (result.timedOut || !failedNames.size || failedNames.has(candidate)))) {
            const index = shards.length;
            shards.push({ files: original.files, pattern: `^${escape(name)}$` });
            retryCases.set(index, { originalShard: result.shard, name });
        }
    }
    if (retryCases.size === 0) throw new Error("No inconclusive cases match the retry selection.");
}
if (retryIndividualReport) {
    if (!compareWorkdir) throw new Error("Retry mode requires --compare-workdir.");
    const previous = JSON.parse(readFileSync(retryIndividualReport, "utf8"));
    for (const result of previous.filter((entry) => args.includes("--retry-failed-only")
        ? (entry.code !== 0 && !entry.timedOut) || (entry.baseline?.code !== 0 && !entry.baseline?.timedOut)
        : entry.code !== 0 || entry.timedOut || entry.baseline?.code !== 0 || entry.baseline?.timedOut)
        .filter((entry) => !args.includes("--retry-assertions-only") || entry.failureTypes?.includes("AssertionError") || entry.baseline?.failureTypes?.includes("AssertionError"))) {
        if (!names.includes(result.name) || !Number.isInteger(result.originalShard)) throw new Error("Invalid individual retry case.");
        const index = shards.length;
        shards.push({ files: [optimizer], pattern: `^${escape(result.name)}$` });
        retryCases.set(index, { originalShard: result.originalShard, name: result.name });
    }
    if (retryCases.size === 0) throw new Error("No inconclusive individual cases to retry.");
}
const selection = retryReport || retryIndividualReport ? [...retryCases.keys()] : args.includes("--shard") ? [option("--shard", -1)]
    : args.includes("--files-only") ? shards.slice(0, fileShardCount).map((_, index) => index)
    : args.includes("--optimizer-only") ? shards.slice(fileShardCount).map((_, index) => index + fileShardCount)
    : shards.map((_, index) => index);
const previousResults = resumePath ? JSON.parse(readFileSync(resumePath, "utf8")) : [];
if (!Array.isArray(previousResults) || previousResults.some((entry) => !shards[entry.shard])) throw new Error("Invalid resume report.");
const completed = new Set(previousResults.map((entry) => entry.shard));
const selected = selection.filter((i) => !completed.has(i) && i >= option("--from", 0) && i <= option("--to", shards.length - 1));
if (selected.some((i) => !Number.isInteger(i) || !shards[i])) throw new Error("Invalid shard index.");
let failures = 0;
const results = [...previousResults];
async function runShard(index, cwd) {
    const shard = shards[index];
    const result = await new Promise((resolve) => {
        const child = spawn(process.execPath, [path.resolve(cwd, "node_modules/vitest/vitest.mjs"), "run", ...shard.files, ...common, ...(testTimeout ? ["--testTimeout", String(testTimeout)] : []), ...(shard.pattern ? ["--testNamePattern", shard.pattern] : [])], { cwd, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
        let output = "", timedOut = false;
        const append = (data) => { output = (output + data.toString()).slice(-16000); };
        child.stdout.on("data", append); child.stderr.on("data", append);
        const shardTimeoutMs = shard.exhaustive ? Math.max(timeout, 1_860_000) : timeout;
        const timer = setTimeout(() => {
            timedOut = true;
            if (process.platform === "win32" && child.pid) spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
            else child.kill("SIGKILL");
        }, shardTimeoutMs);
        child.on("error", (error) => { clearTimeout(timer); resolve({ code: 1, timedOut, output: error.message }); });
        child.on("close", (code) => { clearTimeout(timer); resolve({ code, timedOut, output }); });
    });
    const summary = result.output.match(/Test Files\s+[^\n]+|Tests\s+[^\n]+/g) ?? [];
    if (shard.pattern && result.code === 0 && !/Tests\s+\d+ passed/.test(result.output)) {
        result.code = 1;
        result.output += "\nOptimizer shard selected no tests.";
    }
    const failedTests = [...result.output.matchAll(/FAIL\s+([^\n]+)/g)].map((match) => match[1].trim());
    const failureTypes = [...new Set([...result.output.matchAll(/^\s*(AssertionError|TypeError|RangeError|Error):\s*([^\n]*)/gm)]
        .map((match) => match[2].startsWith("Test timed out") ? "test timeout" : match[1]))];
    const assertionMessages = [...result.output.matchAll(/^\s*AssertionError:\s*([^\n]*)/gm)].map((match) => match[1].trim().slice(0, 500));
    return { code: result.code, timedOut: result.timedOut, summary, failedTests, failureTypes, assertionMessages };
}
let cursor = 0;
async function work() {
    while (cursor < selected.length) {
        const index = selected[cursor++];
        const feature = await runShard(index, process.cwd());
        const failed = feature.code !== 0 || feature.timedOut;
        const baseline = (failed || retryReport || retryIndividualReport) && compareWorkdir ? await runShard(index, path.resolve(compareWorkdir)) : undefined;
        const result = { shard: index, ...retryCases.get(index), ...feature, ...(baseline ? { baseline } : {}) };
        results.push(result);
        if (reportPath) writeFileSync(reportPath, JSON.stringify(results.sort((a, b) => a.shard - b.shard), null, 2) + "\n");
        console.log(JSON.stringify(result));
        if (failed) failures++;
    }
}
await Promise.all(Array.from({ length: jobs }, () => work()));
if (failures) process.exitCode = 1;
