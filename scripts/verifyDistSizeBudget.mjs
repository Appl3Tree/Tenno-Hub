import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST_DIR = path.join(ROOT, "dist");
// Hard published-site ceiling: 450 MiB (< 44% of GitHub Pages' 1,024 MiB limit, reserving > 570 MiB headroom)
const MAX_DIST_BYTES = 450 * 1024 * 1024;
// Wave 1 PERF-003 non-Dossier declared entry ceiling (static entry JS + modulepreloads + CSS)
const MAX_ENTRY_PRELOAD_GZIP_BYTES = 150 * 1024;
// Full static ES import closure of buildOptimizer.worker-*.js (wrapper + buildOptimizerCore + targetDamage, etc.)
const MAX_OPTIMIZER_WORKER_CLOSURE_GZIP_BYTES = 200 * 1024;

function walkBytes(dirPath) {
    let bytes = 0;
    let files = 0;
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
        const full = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
            const sub = walkBytes(full);
            bytes += sub.bytes;
            files += sub.files;
        } else if (entry.isFile()) {
            bytes += fs.statSync(full).size;
            files += 1;
        }
    }
    return { bytes, files };
}

if (!fs.existsSync(DIST_DIR)) {
    throw new Error("dist/ directory not found; run npm run build first.");
}

const total = walkBytes(DIST_DIR);
const mediaSub = fs.existsSync(path.join(DIST_DIR, "media/v1"))
    ? walkBytes(path.join(DIST_DIR, "media/v1"))
    : { bytes: 0, files: 0 };

const totalMB = (total.bytes / 1024 / 1024).toFixed(2);
const mediaMB = (mediaSub.bytes / 1024 / 1024).toFixed(2);
const headroomMB = ((1024 * 1024 * 1024 - total.bytes) / 1024 / 1024).toFixed(2);

if (total.bytes > MAX_DIST_BYTES) {
    console.error(
        `dist/ size budget EXCEEDED: ${totalMB} MiB > ${(MAX_DIST_BYTES / 1024 / 1024).toFixed(0)} MiB ceiling (${total.files} files).`,
    );
    process.exitCode = 1;
} else {
    console.log(
        `dist/ size budget PASSED: ${totalMB} MiB total across ${total.files} files (media/v1: ${mediaMB} MiB across ${mediaSub.files} files; GitHub Pages 1 GiB headroom: ${headroomMB} MiB).`,
    );
}

// PERF-003: Verify declared non-Dossier entry preload gzip closure and lazy Dossier boundary.
const indexPath = path.join(DIST_DIR, "index.html");
if (!fs.existsSync(indexPath)) {
    throw new Error("dist/index.html not found.");
}
const indexHtml = fs.readFileSync(indexPath, "utf8");
const entryAssets = new Set();
for (const match of indexHtml.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/gi)) {
    entryAssets.add(match[1]);
}
for (const match of indexHtml.matchAll(/<link\b[^>]*\brel="(?:modulepreload|stylesheet)"[^>]*\bhref="([^"]+)"[^>]*>/gi)) {
    entryAssets.add(match[1]);
}
for (const match of indexHtml.matchAll(/<link\b[^>]*\bhref="([^"]+)"[^>]*\brel="(?:modulepreload|stylesheet)"[^>]*>/gi)) {
    entryAssets.add(match[1]);
}

let entryGzipBytes = 0;
const entryBreakdown = [];
for (const href of entryAssets) {
    const rel = href.replace(/^\/Tenno-Hub\//, "").replace(/^\//, "");
    if (/^(?:assets\/)?(?:SearchDetail|dossierData)-/i.test(rel)) {
        console.error(`Entry preload regression (PERF-003): ${rel} must not be unconditionally preloaded in dist/index.html.`);
        process.exitCode = 1;
    }
    const assetPath = path.join(DIST_DIR, rel);
    if (!fs.existsSync(assetPath)) continue;
    const gz = zlib.gzipSync(fs.readFileSync(assetPath)).byteLength;
    entryGzipBytes += gz;
    entryBreakdown.push(`${rel}=${(gz / 1024).toFixed(1)}KiB`);
}

if (entryGzipBytes > MAX_ENTRY_PRELOAD_GZIP_BYTES) {
    console.error(
        `Entry preload gzip budget EXCEEDED: ${(entryGzipBytes / 1024).toFixed(1)} KiB > ${(MAX_ENTRY_PRELOAD_GZIP_BYTES / 1024).toFixed(0)} KiB (${entryBreakdown.join(", ")}).`,
    );
    process.exitCode = 1;
} else {
    console.log(
        `Entry preload gzip budget PASSED: ${(entryGzipBytes / 1024).toFixed(1)} KiB <= ${(MAX_ENTRY_PRELOAD_GZIP_BYTES / 1024).toFixed(0)} KiB (${entryBreakdown.join(", ")}).`,
    );
}

const assetsDir = path.join(DIST_DIR, "assets");
if (fs.existsSync(assetsDir)) {
    const optWorkers = fs.readdirSync(assetsDir).filter((name) => /^buildOptimizer\.worker-.*\.js$/.test(name));
    if (optWorkers.length !== 1) {
        console.error(`Expected exactly 1 buildOptimizer.worker chunk in dist/assets, found ${optWorkers.length}.`);
        process.exitCode = 1;
    } else {
        const visited = new Set();
        const queue = [optWorkers[0]];
        let workerClosureGz = 0;
        const workerParts = [];
        while (queue.length > 0) {
            const fileName = queue.shift();
            if (!fileName || visited.has(fileName)) continue;
            visited.add(fileName);
            const fullPath = path.join(assetsDir, fileName);
            if (!fs.existsSync(fullPath)) continue;
            const buf = fs.readFileSync(fullPath);
            const gz = zlib.gzipSync(buf).byteLength;
            workerClosureGz += gz;
            workerParts.push(`${fileName}=${(gz / 1024).toFixed(1)}KiB`);
            const text = buf.toString("utf8");
            for (const m of text.matchAll(/(?:import|export)[\s{*(][^"']*?\bfrom\s*["']\.\/([^"']+\.js)["']|import\s*\(?["']\.\/([^"']+\.js)["']/g)) {
                const dep = m[1] || m[2];
                if (dep && !visited.has(dep)) queue.push(dep);
            }
        }
        if (workerClosureGz > MAX_OPTIMIZER_WORKER_CLOSURE_GZIP_BYTES) {
            console.error(
                `Optimizer worker closure gzip budget EXCEEDED: ${(workerClosureGz / 1024).toFixed(1)} KiB > ${(MAX_OPTIMIZER_WORKER_CLOSURE_GZIP_BYTES / 1024).toFixed(0)} KiB (${workerParts.join(", ")}).`,
            );
            process.exitCode = 1;
        } else {
            console.log(
                `Optimizer worker closure gzip budget PASSED: ${(workerClosureGz / 1024).toFixed(1)} KiB <= ${(MAX_OPTIMIZER_WORKER_CLOSURE_GZIP_BYTES / 1024).toFixed(0)} KiB (${workerParts.join(", ")}).`,
            );
        }
    }
}
