import { execFileSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import {
    assertNoUnexpectedGrowth,
    assertNoUnexpectedShrink,
    inspectJsonText,
} from "./lib/externalDataPipeline";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "..");
const GENERATED_DIR = path.join(ROOT, "src/data/_generated");
const PUBLIC_DATA_DIR = path.join(ROOT, "public/data");
const PUBLIC_DATA_MANIFESTS = [
    "codex-index.v1.auto.json.gz",
    "catalog-media.v1.auto.json.gz",
    "market-prices.v1.json",
    "invasion-market-prices.v1.json",
] as const;

interface SnapshotTarget {
    name: string;
    relativePath: string;
    fullPath: string;
}

function decodeSnapshotBuffer(name: string, raw: Buffer): string {
    return name.endsWith(".json.gz") ? gunzipSync(raw).toString("utf8") : raw.toString("utf8");
}

function readHeadFileBuffer(relativePath: string): Buffer | null {
    try {
        return execFileSync("git", ["show", `HEAD:${relativePath}`], {
            cwd: ROOT,
            maxBuffer: 128 * 1024 * 1024,
            stdio: ["ignore", "pipe", "ignore"],
        });
    } catch (error) {
        if ((error as { status?: number }).status === 128) return null;
        throw error;
    }
}

async function main(): Promise<void> {
    const generatedTargets: SnapshotTarget[] = (await readdir(GENERATED_DIR, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && (entry.name.endsWith(".json") || entry.name.endsWith(".json.gz")))
        .map((entry) => ({
            name: entry.name,
            relativePath: `src/data/_generated/${entry.name}`,
            fullPath: path.join(GENERATED_DIR, entry.name),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    if (generatedTargets.length === 0) throw new Error("No generated JSON snapshots were found.");

    const publicTargets: SnapshotTarget[] = PUBLIC_DATA_MANIFESTS.map((name) => ({
        name,
        relativePath: `public/data/${name}`,
        fullPath: path.join(PUBLIC_DATA_DIR, name),
    }));

    const targets = [...generatedTargets, ...publicTargets];

    for (const target of targets) {
        const currentRaw = await readFile(target.fullPath);
        const current = inspectJsonText(target.name, decodeSnapshotBuffer(target.name, currentRaw));
        const previousRaw = readHeadFileBuffer(target.relativePath);
        if (previousRaw === null) {
            console.log(`No committed baseline for ${target.relativePath}; JSON structure is valid.`);
            continue;
        }
        const previous = inspectJsonText(target.name, decodeSnapshotBuffer(target.name, previousRaw));
        assertNoUnexpectedShrink(target.relativePath, previous, current);
        assertNoUnexpectedGrowth(target.relativePath, previous, current);
        console.log(`${target.relativePath}: ${previous.count} -> ${current.count} records/keys; ${previous.bytes} -> ${current.bytes} bytes.`);
    }

    console.log(`Generated data snapshot checks passed for ${targets.length} snapshot files.`);
}

main().catch((error) => {
    console.error((error as Error).message);
    process.exitCode = 1;
});
