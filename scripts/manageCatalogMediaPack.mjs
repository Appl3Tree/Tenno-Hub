import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MEDIA_DIR = path.join(ROOT, "public/media/v1");
const CACHE_DIR = path.join(ROOT, ".cache/catalog-media-packs");
const LOCK_FILE = path.join(ROOT, "scripts/data/catalog-media/pack-lock.v1.json");
const META_FILE = path.join(ROOT, "src/data/_generated/catalog-media.v1.meta.json");
const RELEASE_TAG = "catalog-media-pack-v1";
const REPO = process.env.GITHUB_REPOSITORY || "Appl3Tree/Tenno-Hub";

const PACK_FILENAME_RE = /^catalog-media-v1-[a-f0-9]{16}\.tar\.gz$/;
const WEBP_ENTRY_RE = /^[a-f0-9]{16}(?:@2x)?\.webp$/;
const TAR_MEMBER_RE = /^(?:\.\/)?(?:[a-f0-9]{16}(?:@2x)?\.webp)?$/;

function sha256File(filePath) {
    const h = crypto.createHash("sha256");
    h.update(fs.readFileSync(filePath));
    return h.digest("hex");
}

function computeDirectoryMerkleRoot(dirPath) {
    if (!fs.existsSync(dirPath)) return { fileCount: 0, totalBytes: 0, merkleSha256: "" };
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const ent of entries) {
        if (!ent.isFile() || !WEBP_ENTRY_RE.test(ent.name)) {
            throw new Error(`Invalid or unexpected file in catalog media directory ${dirPath}: ${ent.name}`);
        }
    }
    const files = entries.map((e) => e.name).sort();
    const h = crypto.createHash("sha256");
    let totalBytes = 0;
    for (const fn of files) {
        const full = path.join(dirPath, fn);
        const buf = fs.readFileSync(full);
        totalBytes += buf.length;
        const fileHash = crypto.createHash("sha256").update(buf).digest("hex");
        h.update(`${fn}:${buf.length}:${fileHash}\n`);
    }
    return {
        fileCount: files.length,
        totalBytes,
        merkleSha256: h.digest("hex"),
    };
}

function publishLockedPack() {
    if (!fs.existsSync(LOCK_FILE)) {
        throw new Error(`Missing media pack lock file: ${LOCK_FILE}`);
    }
    const lock = JSON.parse(fs.readFileSync(LOCK_FILE, "utf8"));
    if (!PACK_FILENAME_RE.test(lock.packFileName)) {
        throw new Error(`Invalid packFileName in lock file: ${lock.packFileName}`);
    }
    const packPath = path.join(CACHE_DIR, lock.packFileName);
    if (!fs.existsSync(packPath) || sha256File(packPath) !== lock.packSha256) {
        throw new Error(`Refusing to publish missing or unverified pack archive: ${packPath}`);
    }

    let releaseExists = true;
    try {
        execFileSync("gh", ["release", "view", RELEASE_TAG, "--repo", REPO], { stdio: "ignore" });
    } catch {
        releaseExists = false;
    }
    if (!releaseExists) {
        execFileSync(
            "gh",
            [
                "release",
                "create",
                RELEASE_TAG,
                packPath,
                "--repo",
                REPO,
                "--title",
                "Tenno-Hub Verified Catalog Media Packs (v1)",
                "--notes",
                "Immutable content-addressed WebP catalog media packs locked by scripts/data/catalog-media/pack-lock.v1.json. Older pack tarballs are retained alongside new packs to preserve deterministic rollback across historical commits.",
            ],
            { stdio: "inherit" },
        );
    } else {
        execFileSync(
            "gh",
            ["release", "upload", RELEASE_TAG, packPath, "--clobber", "--repo", REPO],
            { stdio: "inherit" },
        );
    }
    console.log(`Published verified ${lock.packFileName} to GitHub Release ${RELEASE_TAG} on ${REPO}.`);
}

async function packMediaArchive(publishAfterPack) {
    if (!fs.existsSync(MEDIA_DIR)) {
        throw new Error(`Cannot pack missing directory ${MEDIA_DIR}`);
    }
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.mkdirSync(path.dirname(LOCK_FILE), { recursive: true });

    const dirStats = computeDirectoryMerkleRoot(MEDIA_DIR);
    if (dirStats.fileCount === 0) {
        throw new Error("Refusing to pack empty public/media/v1 directory.");
    }

    const packId = dirStats.merkleSha256.slice(0, 16);
    const packFileName = `catalog-media-v1-${packId}.tar.gz`;
    const packPath = path.join(CACHE_DIR, packFileName);

    execFileSync("bash", [
        "-c",
        'LC_ALL=C tar --sort=name --mtime="UTC 2026-01-01" --owner=0 --group=0 --numeric-owner -cf - -C "$1" . | gzip -n -9 > "$2"',
        "--",
        MEDIA_DIR,
        packPath,
    ]);

    const packSha256 = sha256File(packPath);
    const packBytes = fs.statSync(packPath).size;
    const meta = fs.existsSync(META_FILE) ? JSON.parse(fs.readFileSync(META_FILE, "utf8")) : {};

    const lockDoc = {
        schemaVersion: 1,
        repository: REPO,
        releaseTag: RELEASE_TAG,
        packFileName,
        downloadUrl: `https://github.com/${REPO}/releases/download/${RELEASE_TAG}/${packFileName}`,
        packSha256,
        packBytes,
        fileCount: dirStats.fileCount,
        uncompressedBytes: dirStats.totalBytes,
        merkleSha256: dirStats.merkleSha256,
        manifestSha256: meta.manifestSha256 || null,
    };

    fs.writeFileSync(LOCK_FILE, `${JSON.stringify(lockDoc, null, 2)}\n`, "utf8");
    console.log(
        `Packed ${dirStats.fileCount} WebP files (${(dirStats.totalBytes / 1024 / 1024).toFixed(2)} MB -> ${(packBytes / 1024 / 1024).toFixed(2)} MB tar.gz, merkle=${packId}).`,
    );

    if (publishAfterPack) {
        execFileSync("npx", ["tsx", "scripts/validateCatalogMediaAssets.ts"], { cwd: ROOT, stdio: "inherit" });
        publishLockedPack();
    }
}

function verifyArchiveMembersSafe(archivePath) {
    const listing = execFileSync("tar", ["-ztf", archivePath], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
    for (const rawLine of listing.split("\n")) {
        const line = rawLine.trim();
        if (!line || line === "." || line === "./") continue;
        if (!TAR_MEMBER_RE.test(line)) {
            throw new Error(`Unsafe or unexpected archive entry in catalog media pack: ${line}`);
        }
    }
}

async function restorePack() {
    if (!fs.existsSync(LOCK_FILE)) {
        throw new Error(`Missing media pack lock file: ${LOCK_FILE}`);
    }
    const lock = JSON.parse(fs.readFileSync(LOCK_FILE, "utf8"));
    if (!PACK_FILENAME_RE.test(lock.packFileName)) {
        throw new Error(`Invalid packFileName in lock file: ${lock.packFileName}`);
    }

    try {
        const current = computeDirectoryMerkleRoot(MEDIA_DIR);
        if (current.fileCount === lock.fileCount && current.merkleSha256 === lock.merkleSha256) {
            console.log(`Catalog media pack already verified in public/media/v1 (${current.fileCount} files).`);
            return;
        }
    } catch {
        // Stale or unexpected files in public/media/v1; clean restore below will replace atomically.
    }

    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const cachedArchive = path.join(CACHE_DIR, lock.packFileName);
    if (!fs.existsSync(cachedArchive) || sha256File(cachedArchive) !== lock.packSha256) {
        console.log(`Downloading ${lock.packFileName} from ${lock.downloadUrl}...`);
        let downloaded = false;
        try {
            const res = await fetch(lock.downloadUrl, { redirect: "follow", signal: AbortSignal.timeout(120000) });
            if (res.ok) {
                const buf = Buffer.from(await res.arrayBuffer());
                fs.writeFileSync(cachedArchive, buf);
                downloaded = true;
            }
        } catch {
            // Fall back to gh release download if authenticated CLI is needed
        }
        if (!downloaded || sha256File(cachedArchive) !== lock.packSha256) {
            execFileSync(
                "gh",
                ["release", "download", lock.releaseTag, "--pattern", lock.packFileName, "--dir", CACHE_DIR, "--clobber", "--repo", lock.repository],
                { stdio: "inherit" },
            );
        }
        const actualSha = sha256File(cachedArchive);
        if (actualSha !== lock.packSha256) {
            fs.rmSync(cachedArchive, { force: true });
            throw new Error(`Catalog media pack SHA-256 mismatch: expected ${lock.packSha256}, got ${actualSha}`);
        }
    }

    verifyArchiveMembersSafe(cachedArchive);

    const stageDir = `${MEDIA_DIR}.staging-${process.pid}`;
    fs.rmSync(stageDir, { recursive: true, force: true });
    fs.mkdirSync(stageDir, { recursive: true });
    execFileSync("tar", ["-xzf", cachedArchive, "--no-same-owner", "--no-same-permissions", "-C", stageDir]);

    const restored = computeDirectoryMerkleRoot(stageDir);
    if (restored.fileCount !== lock.fileCount || restored.merkleSha256 !== lock.merkleSha256) {
        fs.rmSync(stageDir, { recursive: true, force: true });
        throw new Error(
            `Restored media directory failed Merkle verification: expected ${lock.fileCount}/${lock.merkleSha256}, got ${restored.fileCount}/${restored.merkleSha256}`,
        );
    }

    fs.rmSync(MEDIA_DIR, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(MEDIA_DIR), { recursive: true });
    fs.renameSync(stageDir, MEDIA_DIR);
    console.log(`Restored and verified ${restored.fileCount} WebP files in public/media/v1.`);
}

const cmd = process.argv[2] || "restore";
if (cmd === "pack") {
    await packMediaArchive(process.argv.includes("--publish-release"));
} else if (cmd === "publish") {
    publishLockedPack();
} else if (cmd === "restore") {
    await restorePack();
} else {
    throw new Error(`Unknown command: ${cmd} (expected 'pack', 'publish', or 'restore')`);
}
