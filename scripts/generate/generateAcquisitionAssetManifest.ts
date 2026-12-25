import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ACQUISITION_BUCKET_COUNT = 128;

export interface AcquisitionAssetManifest {
    schemaVersion: 1;
    manifestVersion: string;
    dispositions: string;
    dispositionsSha256: string;
    buckets: string[];
    bucketSha256s: string[];
}

function sha256Hex(buffer: Buffer): string {
    return createHash("sha256").update(buffer).digest("hex");
}

async function writeBytesIfChanged(filePath: string, bytes: Buffer): Promise<void> {
    try {
        const existing = await readFile(filePath);
        if (existing.equals(bytes)) return;
    } catch {
        // File does not exist yet.
    }
    await writeFile(filePath, bytes);
}

async function writeTextIfChanged(filePath: string, text: string): Promise<void> {
    try {
        const existing = await readFile(filePath, "utf8");
        if (existing === text) return;
    } catch {
        // File does not exist yet.
    }
    await writeFile(filePath, text, "utf8");
}

async function pruneStaleFiles(dirPath: string, keepFileNames: Set<string>): Promise<void> {
    const entries = await readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
        if (!entry.isFile()) continue;
        if (!keepFileNames.has(entry.name)) {
            await rm(path.join(dirPath, entry.name), { force: true });
        }
    }
}

export async function emitAcquisitionAssetManifest(rootDir: string): Promise<AcquisitionAssetManifest> {
    const fpDir = path.join(rootDir, "public/data/acquisition-fp");
    const fpBucketsDir = path.join(fpDir, "buckets");
    await mkdir(fpBucketsDir, { recursive: true });

    const keepRootFiles = new Set<string>();
    const keepBucketFiles = new Set<string>();

    const dispositionsBytes = await readFile(path.join(rootDir, "public/data/acquisition-dispositions.v1.auto.json.gz"));
    const dispositionsSha256 = sha256Hex(dispositionsBytes);
    const dispositionsFileName = `dispositions.${dispositionsSha256.slice(0, 12)}.json.gz`;
    keepRootFiles.add(dispositionsFileName);
    await writeBytesIfChanged(path.join(fpDir, dispositionsFileName), dispositionsBytes);

    const buckets: string[] = [];
    const bucketSha256s: string[] = [];
    for (let bucket = 0; bucket < ACQUISITION_BUCKET_COUNT; bucket++) {
        const padded = String(bucket).padStart(3, "0");
        const bucketBytes = await readFile(path.join(rootDir, `public/data/acquisition-buckets/v1/${padded}.json.gz`));
        const bucketSha256 = sha256Hex(bucketBytes);
        const bucketFileName = `${padded}.${bucketSha256.slice(0, 12)}.json.gz`;
        keepBucketFiles.add(bucketFileName);
        await writeBytesIfChanged(path.join(fpBucketsDir, bucketFileName), bucketBytes);
        buckets.push(`data/acquisition-fp/buckets/${bucketFileName}`);
        bucketSha256s.push(bucketSha256);
    }

    await pruneStaleFiles(fpDir, keepRootFiles);
    await pruneStaleFiles(fpBucketsDir, keepBucketFiles);

    const manifestVersion = createHash("sha256")
        .update(JSON.stringify({ dispositionsSha256, bucketSha256s }))
        .digest("hex")
        .slice(0, 16);

    const manifest: AcquisitionAssetManifest = {
        schemaVersion: 1,
        manifestVersion,
        dispositions: `data/acquisition-fp/${dispositionsFileName}`,
        dispositionsSha256,
        buckets,
        bucketSha256s,
    };

    const manifestOutPath = path.join(rootDir, "src/data/_generated/acquisition-asset-manifest.v1.auto.json");
    await writeTextIfChanged(manifestOutPath, `${JSON.stringify(manifest, null, 2)}\n`);
    return manifest;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
    emitAcquisitionAssetManifest(rootDir).then((manifest) => {
        console.log(
            `Acquisition asset manifest emitted: version=${manifest.manifestVersion}, buckets=${manifest.buckets.length}, dispositions=${manifest.dispositions}`,
        );
    });
}
