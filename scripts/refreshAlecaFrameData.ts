import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { APPROVED_SNAPSHOT, encodeApprovedAlecaFrame, readApprovedAlecaFrame } from "./lib/alecaFrameApproved";
import { createSystemAlecaFrameArchiveReader, defaultAlecaFrameArchivePath, refreshAlecaFrameCraftingData } from "./lib/alecaFrameArchive";
import { writeFileAtomically } from "./lib/warframeItemsData";
import type { NormalizedFarmingData } from "../src/domain/items/normalizedFarmingData";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const metaPath = path.join(root, "scripts/data/alecaframe-approved.v1.json.gz.meta.json");
const snapshotPath = path.join(root, APPROVED_SNAPSHOT);
const managed = ["src/data/_generated", "public/data", "external/warframe-items/raw/All.json", APPROVED_SNAPSHOT,
    "scripts/data/alecaframe-approved.v1.json.gz.meta.json"];

async function hashFile(file: string): Promise<string> {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return hash.digest("hex");
}

async function filesAt(base: string, relative: string): Promise<string[]> {
    const absolute = path.join(base, relative);
    const info = await stat(absolute).catch(() => null);
    if (!info) return [];
    if (info.isFile()) return [relative];
    if (!info.isDirectory()) throw new Error(`Unexpected managed path ${relative}`);
    const result: string[] = [];
    for (const name of await readdir(absolute)) result.push(...await filesAt(base, path.join(relative, name)));
    return result;
}

function fingerprints(data: NormalizedFarmingData) {
    const summarize = (rows: Array<{ id: string } | { catalogId: string }>) => new Map(rows.map((row) => [
        "id" in row ? row.id : row.catalogId, createHash("sha256").update(JSON.stringify(row)).digest("hex"),
    ]));
    return { items: summarize(data.items), recipes: summarize(data.recipes), routes: summarize(data.acquisitionRoutes) };
}

function compare(before: ReturnType<typeof fingerprints>, after: ReturnType<typeof fingerprints>) {
    return Object.fromEntries((["items", "recipes", "routes"] as const).map((kind) => {
        const old = before[kind], next = after[kind];
        const added = [...next.keys()].filter((id) => !old.has(id));
        const removed = [...old.keys()].filter((id) => !next.has(id));
        const changed = [...next.keys()].filter((id) => old.has(id) && old.get(id) !== next.get(id));
        return [kind, { added: added.length, removed: removed.length, changed: changed.length,
            examples: { added: added.slice(0, 5), removed: removed.slice(0, 5), changed: changed.slice(0, 5) } }];
    }));
}

function run(command: string): void {
    const result = spawnSync(command, { cwd: root, shell: true, stdio: "inherit", env: process.env });
    if (result.error || result.status !== 0) throw new Error(`${command} failed (${result.status ?? result.error?.message}).`);
}

async function main(): Promise<void> {
    const args = process.argv.slice(2);
    if (args.includes("--help") || args.includes("-h")) {
        console.log("npm run refresh:alecaframe -- [--archive <json.7z>] [--force]");
        return;
    }
    let archive: string | null = defaultAlecaFrameArchivePath();
    let force = false;
    for (let i = 0; i < args.length; i++) {
        if (args[i] === "--archive" && args[i + 1] && !args[i + 1]!.startsWith("--")) archive = path.resolve(args[++i]!);
        else if (args[i] === "--force") force = true;
        else throw new Error(`Unknown or incomplete option ${args[i]}`);
    }
    if (!archive) throw new Error("No installed archive was found. Supply --archive <json.7z>.");
    const archiveSha256 = await hashFile(archive);
    const metadata = JSON.parse(await readFile(metaPath, "utf8")) as { archiveSha256: string };
    if (!force && metadata.archiveSha256 === archiveSha256) {
        console.log("The archive is unchanged. The approved production dataset was preserved.");
        run("npm run validate:farming-production");
        run("npm run test:farming-data");
        return;
    }
    const temp = await mkdtemp(path.join(os.tmpdir(), "tenno-hub-alecaframe-"));
    const backup = path.join(temp, "backup");
    let originalFiles: string[] = [];
    let backupReady = false;
    try {
        const outputPath = path.join(temp, "normalized.json");
        const result = await refreshAlecaFrameCraftingData({
            archivePath: archive, outputPath, reader: createSystemAlecaFrameArchiveReader(),
            onProgress: (stage, counts) => console.log(`[AlecaFrame] ${stage}: ${JSON.stringify(counts)}`),
        });
        const before = fingerprints(await readApprovedAlecaFrame(root));
        const candidate = JSON.parse(await readFile(outputPath, "utf8")) as NormalizedFarmingData;
        const changes = compare(before, fingerprints(candidate));
        const encoded = encodeApprovedAlecaFrame(candidate);
        const snapshotSha256 = createHash("sha256").update(encoded).digest("hex");
        console.log(JSON.stringify({ changes, warnings: result.warningSummary, archiveSha256 }, null, 2));
        for (const target of managed) originalFiles.push(...await filesAt(root, target));
        originalFiles = [...new Set(originalFiles)];
        for (const file of originalFiles) {
            await mkdir(path.dirname(path.join(backup, file)), { recursive: true });
            await copyFile(path.join(root, file), path.join(backup, file));
        }
        backupReady = true;
        await writeFileAtomically(snapshotPath, encoded);
        await writeFileAtomically(metaPath, JSON.stringify({
            schemaVersion: 1, redistribution: "written-permission-confirmed-by-maintainer",
            archiveSha256, snapshotSha256, counts: {
                items: candidate.items.length, recipes: candidate.recipes.length, routes: candidate.acquisitionRoutes.length,
            },
        }, null, 2) + "\n");
        run("npm run generate:data");
        run("npm run validate:farming-production");
        run("npm run validate:sources");
        run("npm run test:farming-data");
        console.log("Production datasets generated and validated. Review the Git diff before committing.");
    } catch (error) {
        if (backupReady) {
            const prior = new Set(originalFiles);
            for (const target of managed) {
                for (const file of await filesAt(root, target)) if (!prior.has(file)) await unlink(path.join(root, file));
            }
            for (const file of originalFiles) {
                await mkdir(path.dirname(path.join(root, file)), { recursive: true });
                await copyFile(path.join(backup, file), path.join(root, file));
            }
            console.error("Generation failed. The previous approved snapshot and managed outputs were restored.");
        }
        throw error;
    } finally {
        await rm(temp, { recursive: true, force: true });
    }
}

void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
