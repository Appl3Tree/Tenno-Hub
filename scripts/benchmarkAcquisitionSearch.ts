import { execFileSync, spawnSync } from "node:child_process";
import { unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";

const base = "54eea79a168747c2e6124b9d162d778914f87c82";
const queries = ["Salvage", "Nano Spores", "Rhino Prime", "Braton Prime", "Orokin Cell Blueprint"];
const worker = process.argv.indexOf("--worker");
if (worker >= 0) {
    const start = performance.now();
    const search = await import(pathToFileURL(path.resolve(process.argv[worker + 1]!)).href);
    const importMs = performance.now() - start;
    const firstStart = performance.now();
    search.searchCatalogEntities(queries[0]!, 12);
    const firstQueryMs = performance.now() - firstStart;
    const samples: number[] = [];
    for (let i = 0; i < 12; i++) for (const query of queries) {
        const before = performance.now();
        search.searchCatalogEntities(query, 12);
        samples.push(performance.now() - before);
    }
    samples.sort((a, b) => a - b);
    console.log(JSON.stringify({ importMs, firstQueryMs, warmMedianMs: samples[Math.floor(samples.length / 2)],
        warmP95Ms: samples[Math.floor(samples.length * 0.95)], rssBytes: process.memoryUsage().rss, samples: samples.length }));
} else {
    const baselinePath = path.resolve("src/domain/search/.acquisition-benchmark-baseline-" + process.pid + ".ts");
    const cli = path.resolve("node_modules/tsx/dist/cli.mjs");
    const baseline = execFileSync("git", ["show", base + ":src/domain/search/globalSearch.ts"], { maxBuffer: 2 * 1024 * 1024 });
    writeFileSync(baselinePath, baseline, { flag: "wx" });
    try {
        const run = (module: string) => {
            const result = spawnSync(process.execPath, [cli, "scripts/benchmarkAcquisitionSearch.ts", "--worker", module], { encoding: "utf8", maxBuffer: 1024 * 1024 });
            if (result.status !== 0) throw Error(result.stderr || result.error?.message || "Benchmark failed");
            return JSON.parse(result.stdout);
        };
        const result = { schemaVersion: 1, base, platform: process.platform, node: process.version,
            scope: "Desktop Node search module, shared current dependencies. Not browser load or rendering time.",
            queries, baseline: run(baselinePath), candidate: run("src/domain/search/globalSearch.ts") };
        console.log(JSON.stringify(result, null, 2));
        if (process.argv.includes("--write")) writeFileSync("scripts/data/acquisition-overhaul/search-benchmark.v1.json", JSON.stringify(result, null, 2) + "\n");
    } finally {
        // This process exclusively created this exact temporary file.
        unlinkSync(baselinePath);
    }
}
