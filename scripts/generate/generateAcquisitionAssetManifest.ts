import { createHash } from "node:crypto";
import { readFile, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createGunzip } from "node:zlib";
import type { AcquisitionAssetDescriptor, AcquisitionAssetManifest } from "../../src/domain/items/acquisitionAssetManifest";
import { ACQUISITION_BUCKET_COUNT, acquisitionBucketPath } from "../../src/domain/items/acquisitionRouteBuckets";
import { CURRENCY_REWARD_BUCKET_COUNT, currencyRewardBucketPath } from "../../src/domain/items/currencyRewardData";
import { writeFileAtomically } from "../lib/warframeItemsData";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");
const FINGERPRINT_DIR = "data/acquisition-fp";
const MANIFEST_FILE = path.join(ROOT, "src/data/_generated/acquisition-asset-manifest.v1.auto.json");

async function readIfPresent(file: string): Promise<Buffer | undefined> {
    try {
        return await readFile(file);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
}

async function main(): Promise<void> {
    const check = process.argv.includes("--check");
    const versionHash = createHash("sha256");
    const expectedPaths = new Set<string>();
    let totalBytes = 0;

    async function fingerprint(source: string, stem: string): Promise<AcquisitionAssetDescriptor> {
        const content = await readFile(path.join(PUBLIC_DIR, source));
        const sha256 = createHash("sha256").update(content).digest("hex");
        const decoded = createGunzip();
        const uncompressedHash = createHash("sha256");
        decoded.end(content);
        for await (const chunk of decoded) uncompressedHash.update(chunk);
        const uncompressedSha256 = uncompressedHash.digest("hex");
        const assetPath = `${FINGERPRINT_DIR}/${stem}.${sha256.slice(0, 12)}.json.gz`;
        const dest = path.join(PUBLIC_DIR, assetPath);
        const existing = await readIfPresent(dest);
        if (!existing?.equals(content)) {
            if (check) throw new Error(`Fingerprint out of sync: public/${assetPath}`);
            await writeFileAtomically(dest, content);
        }
        versionHash.update(sha256).update(uncompressedSha256);
        expectedPaths.add(assetPath);
        totalBytes += content.byteLength;
        return { path: assetPath, sha256, uncompressedSha256, bytes: content.byteLength };
    }

    // Keep manifest version input ordered: dispositions, routes, quarantine, buckets 000–127, then currencyRewards 00–31.
    const assets: AcquisitionAssetManifest["assets"] = {
        dispositions: await fingerprint("data/acquisition-dispositions.v1.auto.json.gz", "dispositions"),
        routes: await fingerprint("data/acquisition-routes.v2.auto.json.gz", "routes"),
        quarantine: await fingerprint("data/acquisition-quarantine.v1.auto.json.gz", "quarantine"),
        buckets: {},
        currencyRewards: {},
    };
    for (let bucket = 0; bucket < ACQUISITION_BUCKET_COUNT; bucket += 1) {
        const key = String(bucket).padStart(3, "0");
        assets.buckets[key] = await fingerprint(acquisitionBucketPath(bucket), `buckets/${key}`);
    }
    for (let bucket = 0; bucket < CURRENCY_REWARD_BUCKET_COUNT; bucket += 1) {
        const key = String(bucket).padStart(2, "0");
        assets.currencyRewards[key] = await fingerprint(currencyRewardBucketPath(bucket), `currency-rewards/${key}`);
    }

    const manifest: AcquisitionAssetManifest = {
        schemaVersion: 1,
        manifestVersion: versionHash.digest("hex").slice(0, 16),
        assets,
    };
    const serialized = `${JSON.stringify(manifest, null, 2)}\n`;
    if ((await readIfPresent(MANIFEST_FILE))?.toString("utf8").replaceAll("\r\n", "\n") !== serialized) {
        if (check) throw new Error("Acquisition asset manifest is out of sync with public/data/.");
        await writeFileAtomically(MANIFEST_FILE, serialized);
    }

    let pruned = 0;
    for (const [dir, generatedName] of [
        [FINGERPRINT_DIR, /^(?:dispositions|routes|quarantine)\.[a-f0-9]{12}\.json\.gz$/],
        [`${FINGERPRINT_DIR}/buckets`, /^\d{3}\.[a-f0-9]{12}\.json\.gz$/],
        [`${FINGERPRINT_DIR}/currency-rewards`, /^\d{2}\.[a-f0-9]{12}\.json\.gz$/],
    ] as const) {
        const entries = await readdir(path.join(PUBLIC_DIR, dir), { withFileTypes: true }).catch((error: unknown) => {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
            throw error;
        });
        for (const entry of entries) {
            const relativePath = `${dir}/${entry.name}`;
            if (!entry.isFile() || !generatedName.test(entry.name) || expectedPaths.has(relativePath)) continue;
            if (check) throw new Error(`Obsolete acquisition fingerprint: public/${relativePath}`);
            await rm(path.join(PUBLIC_DIR, relativePath));
            pruned += 1;
        }
    }

    console.log(`${check ? "Verified" : "Generated"} acquisition manifest ${manifest.manifestVersion}: ${expectedPaths.size} assets (${(totalBytes / 1024 / 1024).toFixed(2)} MiB), ${pruned} obsolete files pruned.`);
}

main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
});
