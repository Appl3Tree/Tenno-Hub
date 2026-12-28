import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { encodeSourceBufferToRenditions } from "./encodeWfcdMediaAssets.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOCK_FILE = path.join(ROOT, "scripts/data/catalog-media/pack-lock.v1.json");
const ENCODED_GZ = path.join(ROOT, "scripts/data/catalog-media/encoded-asset-index.v1.json.gz");
const LOCAL_INDEX_JSON = path.join(ROOT, ".cache/catalog-media-build/wfcd-encoded-index.json");
const PE_CACHE_DIR = path.join(ROOT, ".cache/pe-icon-supplements");

const publishRelease = process.argv.includes("--publish-release");

console.log("1. Restoring last known-good catalog media pack & encoder state...");
execFileSync("node", ["scripts/manageCatalogMediaPack.mjs", "restore"], { cwd: ROOT, stdio: "inherit" });

if (fs.existsSync(ENCODED_GZ)) {
    fs.mkdirSync(path.dirname(LOCAL_INDEX_JSON), { recursive: true });
    fs.writeFileSync(LOCAL_INDEX_JSON, zlib.gunzipSync(fs.readFileSync(ENCODED_GZ)));
}

const prevLock = fs.existsSync(LOCK_FILE) ? JSON.parse(fs.readFileSync(LOCK_FILE, "utf8")) : null;

console.log("2. Incrementally syncing WFCD + local media renditions...");
execFileSync("node", ["scripts/encodeWfcdMediaAssets.mjs"], { cwd: ROOT, stdio: "inherit" });

console.log("3. Incrementally syncing Public Export supplement icons...");
execFileSync("node", ["scripts/fetchPublicExportSupplementIcons.mjs"], {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, PE_SUPPLEMENT_OUT_DIR: PE_CACHE_DIR },
});

const peManifestPath = path.join(PE_CACHE_DIR, "public-export-icon-supplements.v1.manifest.json");
const state = JSON.parse(fs.readFileSync(LOCAL_INDEX_JSON, "utf8"));
state.publicExportIcons ??= {};
if (fs.existsSync(peManifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(peManifestPath, "utf8"));
    for (const [iconPath, info] of Object.entries(manifest.icons || {})) {
        const existing = state.publicExportIcons[iconPath];
        if (existing && fs.existsSync(path.join(ROOT, "public/media/v1", existing.thumbFile))) continue;
        const iconFile = path.join(PE_CACHE_DIR, "icons", info.file);
        if (!fs.existsSync(iconFile)) continue;
        const buf = fs.readFileSync(iconFile);
        const emitDetail = !iconPath.includes("/Stickers/") && !iconPath.includes("/Categories/");
        const enc = await encodeSourceBufferToRenditions(buf, { emitDetail });
        state.publicExportIcons[iconPath] = {
            ...enc,
            provider: info.provider,
            sourceUrl: info.sourceUrl,
            originalSourceSha256: info.sourceSha256,
        };
    }
    fs.writeFileSync(LOCAL_INDEX_JSON, JSON.stringify(state, null, 2));
}
fs.writeFileSync(ENCODED_GZ, zlib.gzipSync(Buffer.from(JSON.stringify(state)), { level: 9 }));

const TSX_CLI = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
console.log("4. Updating expected Entry Inventory, generating manifest, packing locally, and running full asset validation...");
execFileSync(process.execPath, [TSX_CLI, "scripts/auditCatalogImageScope.ts"], { cwd: ROOT, stdio: "inherit" });
execFileSync(process.execPath, [TSX_CLI, "scripts/generate/generateCatalogMediaManifest.ts"], { cwd: ROOT, stdio: "inherit" });
execFileSync(process.execPath, ["scripts/manageCatalogMediaPack.mjs", "pack"], { cwd: ROOT, stdio: "inherit" });
execFileSync(process.execPath, [TSX_CLI, "scripts/validateCatalogMediaAssets.ts"], { cwd: ROOT, stdio: "inherit" });

const nextLock = JSON.parse(fs.readFileSync(LOCK_FILE, "utf8"));
if (publishRelease && prevLock?.merkleSha256 !== nextLock.merkleSha256) {
    console.log("5. Validation passed; publishing new verified catalog media pack to GitHub Releases...");
    execFileSync("node", ["scripts/manageCatalogMediaPack.mjs", "publish"], { cwd: ROOT, stdio: "inherit" });
}

console.log(
    `Incremental catalog media refresh succeeded: merkle ${prevLock?.merkleSha256?.slice(0, 12) || "none"} -> ${nextLock.merkleSha256.slice(0, 12)} (${nextLock.fileCount} files).`,
);
