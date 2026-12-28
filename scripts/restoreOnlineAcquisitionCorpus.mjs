#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CORPUS_DIR = path.join(ROOT, ".cache/online-acquisition-corpus");
const PACK_CACHE_DIR = path.join(ROOT, ".cache/online-acquisition-packs");
const VERIFIED_STAMP_FILE = path.join(PACK_CACHE_DIR, ".verified-merkle.json");
const LOCK_FILE = path.join(ROOT, "scripts/data/acquisition-verification-corpus-lock.v1.json");
const CORPUS_LOCK_FILENAME = "corpus-lock.v1.json";
const CORPUS_MANIFEST_FILENAME = "corpus-manifest.v1.json";

const PACK_FILENAME_RE = /^online-acquisition-corpus-v1-[a-f0-9]{16}\.tar\.gz$/;
const SAFE_REL_MEMBER_RE = /^(?:\.\/)?[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*\/?$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

function sha256Hex(buf) {
    return crypto.createHash("sha256").update(buf).digest("hex");
}

function collectCorpusFileStats(dirPath) {
    if (!fs.existsSync(dirPath)) return null;
    const relEntries = [];
    const walk = (curDir, prefix) => {
        const entries = fs.readdirSync(curDir, { withFileTypes: true });
        for (const ent of entries) {
            const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
            if (rel === CORPUS_LOCK_FILENAME) continue;
            if (ent.isSymbolicLink()) {
                throw new Error(`Symbolic link forbidden in online corpus directory: ${rel}`);
            }
            const fullPath = path.join(curDir, ent.name);
            if (ent.isDirectory()) {
                walk(fullPath, rel);
            } else if (ent.isFile()) {
                if (!SAFE_REL_MEMBER_RE.test(rel)) {
                    throw new Error(`Unexpected file name in online corpus directory: ${rel}`);
                }
                const st = fs.statSync(fullPath);
                relEntries.push([rel, st.size, st.mtimeMs]);
            }
        }
    };
    walk(dirPath, "");
    relEntries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return relEntries;
}

function computeCorpusMerkleRootFast(dirPath, precollectedStats) {
    const relEntries = precollectedStats ?? collectCorpusFileStats(dirPath);
    if (!relEntries) {
        return { fileCount: 0, totalBytes: 0, merkleSha256: "", files: [] };
    }
    const hash = crypto.createHash("sha256");
    let totalBytes = 0;
    for (const [rel] of relEntries) {
        const buf = fs.readFileSync(path.join(dirPath, rel));
        totalBytes += buf.length;
        const fileSha = sha256Hex(buf);
        hash.update(`${rel}:${buf.length}:${fileSha}\n`);
    }
    return {
        fileCount: relEntries.length,
        totalBytes,
        merkleSha256: hash.digest("hex"),
        files: relEntries,
    };
}

function writeVerifiedStamp(merkleSha256, files) {
    fs.mkdirSync(PACK_CACHE_DIR, { recursive: true });
    const tmpPath = `${VERIFIED_STAMP_FILE}.tmp-${process.pid}`;
    fs.writeFileSync(
        tmpPath,
        `${JSON.stringify({ schemaVersion: 1, merkleSha256, fileCount: files.length, files })}\n`,
        "utf8",
    );
    fs.renameSync(tmpPath, VERIFIED_STAMP_FILE);
}

function ensureLocalCorpusLock(lock) {
    const localLockPath = path.join(CORPUS_DIR, CORPUS_LOCK_FILENAME);
    let lockMatches = false;
    if (fs.existsSync(localLockPath)) {
        try {
            const localLock = JSON.parse(fs.readFileSync(localLockPath, "utf8"));
            lockMatches = localLock?.merkleSha256 === lock.merkleSha256;
        } catch {
            lockMatches = false;
        }
    }
    if (!lockMatches) {
        fs.writeFileSync(localLockPath, `${JSON.stringify(lock, null, 2)}\n`, "utf8");
    }
}

function matchesVerifiedStamp(lock, relEntries) {
    if (!fs.existsSync(VERIFIED_STAMP_FILE)) return false;
    try {
        const stamp = JSON.parse(fs.readFileSync(VERIFIED_STAMP_FILE, "utf8"));
        if (
            stamp?.schemaVersion !== 1 ||
            stamp.merkleSha256 !== lock.merkleSha256 ||
            stamp.fileCount !== lock.fileCount ||
            !Array.isArray(stamp.files) ||
            stamp.files.length !== relEntries.length
        ) {
            return false;
        }
        for (let i = 0; i < relEntries.length; i += 1) {
            const cur = relEntries[i];
            const prev = stamp.files[i];
            if (!Array.isArray(prev) || cur[0] !== prev[0] || cur[1] !== prev[1] || cur[2] !== prev[2]) {
                return false;
            }
        }
        return true;
    } catch {
        return false;
    }
}

async function restoreCorpus() {
    if (!fs.existsSync(LOCK_FILE)) {
        throw new Error(`Missing online acquisition corpus lock file: ${LOCK_FILE}`);
    }
    const lock = JSON.parse(fs.readFileSync(LOCK_FILE, "utf8"));
    if (
        lock?.schemaVersion !== 1 ||
        typeof lock.packFileName !== "string" ||
        !PACK_FILENAME_RE.test(lock.packFileName) ||
        typeof lock.packSha256 !== "string" ||
        !SHA256_HEX_RE.test(lock.packSha256) ||
        typeof lock.merkleSha256 !== "string" ||
        !SHA256_HEX_RE.test(lock.merkleSha256) ||
        typeof lock.fileCount !== "number"
    ) {
        throw new Error(`Invalid online acquisition corpus lock file: ${LOCK_FILE}`);
    }

    const manifestPath = path.join(CORPUS_DIR, CORPUS_MANIFEST_FILENAME);
    if (fs.existsSync(manifestPath)) {
        try {
            const relEntries = collectCorpusFileStats(CORPUS_DIR);
            if (relEntries && relEntries.length === lock.fileCount) {
                if (matchesVerifiedStamp(lock, relEntries)) {
                    ensureLocalCorpusLock(lock);
                    console.log(
                        `Online acquisition corpus already verified in .cache/online-acquisition-corpus (${relEntries.length} files).`,
                    );
                    return;
                }
                const current = computeCorpusMerkleRootFast(CORPUS_DIR, relEntries);
                if (current.fileCount === lock.fileCount && current.merkleSha256 === lock.merkleSha256) {
                    ensureLocalCorpusLock(lock);
                    writeVerifiedStamp(current.merkleSha256, current.files);
                    console.log(
                        `Online acquisition corpus already verified in .cache/online-acquisition-corpus (${current.fileCount} files).`,
                    );
                    return;
                }
            }
        } catch {
            // Stale or unexpected files in .cache/online-acquisition-corpus; restore atomically below.
        }
    }

    const { tsImport } = await import("tsx/esm/api");
    const { restoreCorpusFromRelease } = await tsImport(
        pathToFileURL(path.join(ROOT, "scripts/lib/onlineAcquisitionCorpus.ts")).href,
        import.meta.url,
    );

    const restored = await restoreCorpusFromRelease({
        outDir: CORPUS_DIR,
        packCacheDir: PACK_CACHE_DIR,
        lockFilePath: LOCK_FILE,
        repository: lock.repository,
        releaseTag: lock.releaseTag,
    });

    const restoredStats = collectCorpusFileStats(CORPUS_DIR);
    if (restoredStats) {
        writeVerifiedStamp(restored.merkleSha256, restoredStats);
    }

    console.log(
        `Restored and verified online acquisition corpus in .cache/online-acquisition-corpus (${restored.fileCount} files, merkle=${restored.merkleSha256.slice(0, 16)}).`,
    );
}

export function verifyLockedCorpusPack({
    lockFilePath = LOCK_FILE,
    packCacheDir = PACK_CACHE_DIR,
    expectedRepository = "Appl3Tree/Tenno-Hub",
    expectedReleaseTag = "acquisition-research-corpus-v1",
} = {}) {
    if (!fs.existsSync(lockFilePath)) {
        throw new Error(`Missing corpus lock file: ${lockFilePath}`);
    }
    const lock = JSON.parse(fs.readFileSync(lockFilePath, "utf8"));
    if (
        lock?.schemaVersion !== 1 ||
        typeof lock.packFileName !== "string" ||
        !PACK_FILENAME_RE.test(lock.packFileName) ||
        typeof lock.packSha256 !== "string" ||
        !SHA256_HEX_RE.test(lock.packSha256) ||
        typeof lock.merkleSha256 !== "string" ||
        !SHA256_HEX_RE.test(lock.merkleSha256) ||
        typeof lock.fileCount !== "number" ||
        lock.fileCount <= 0 ||
        typeof lock.packBytes !== "number" ||
        lock.packBytes <= 0 ||
        lock.repository !== expectedRepository ||
        lock.releaseTag !== expectedReleaseTag
    ) {
        throw new Error(`Invalid corpus lock metadata in ${lockFilePath}`);
    }

    const packPath = path.join(packCacheDir, lock.packFileName);
    if (!fs.existsSync(packPath)) {
        throw new Error(`Missing locked corpus archive: ${packPath}`);
    }
    const stat = fs.lstatSync(packPath);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size !== lock.packBytes) {
        throw new Error(`Corpus archive size mismatch for ${packPath}: expected ${lock.packBytes}, got ${stat.size}`);
    }
    const actualSha = sha256Hex(fs.readFileSync(packPath));
    if (actualSha !== lock.packSha256) {
        throw new Error(`Corpus archive SHA-256 mismatch for ${packPath}: expected ${lock.packSha256}, got ${actualSha}`);
    }

    // List members without extracting to reject path traversal or unsafe entries.
    const listing = execFileSync("tar", ["-ztf", packPath], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const members = listing.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (members.length === 0) {
        throw new Error(`Corpus archive is empty: ${packPath}`);
    }
    for (const member of members) {
        if (member.startsWith("/") || member.includes("..") || !SAFE_REL_MEMBER_RE.test(member)) {
            throw new Error(`Unsafe tar member in corpus archive: ${member}`);
        }
    }

    return { lock, packPath, memberCount: members.length };
}

export function publishLockedCorpusPack(options = {}) {
    const { lock, packPath } = verifyLockedCorpusPack(options);
    if (options.archiveOnly) {
        // Candidate publication never replaces a prior pack or advances the release lock.
        execFileSync("gh", ["release", "upload", lock.releaseTag, packPath, "--repo", lock.repository], { stdio: "inherit" });
        console.log(`Published corpus candidate archive ${lock.packFileName} (sha256=${lock.packSha256}).`);
        return lock;
    }

    const lockAssetPath = path.join(path.dirname(packPath), CORPUS_LOCK_FILENAME);
    fs.writeFileSync(lockAssetPath, `${JSON.stringify(lock, null, 2)}\n`, "utf8");

    let releaseExists = true;
    try {
        execFileSync("gh", ["release", "view", lock.releaseTag, "--repo", lock.repository], { stdio: "ignore" });
    } catch {
        releaseExists = false;
    }

    if (!releaseExists) {
        execFileSync(
            "gh",
            [
                "release",
                "create",
                lock.releaseTag,
                packPath,
                lockAssetPath,
                "--repo",
                lock.repository,
                "--title",
                "Tenno-Hub Verified Online Acquisition Research Corpus (v1)",
                "--notes",
                "Immutable content-fingerprinted three-source online acquisition research corpus (DE Official Drop Tables & Patch Notes, Official Warframe Wiki, Warframe Fandom Wiki) locked by corpus-lock.v1.json.",
            ],
            { stdio: "inherit" },
        );
    } else {
        execFileSync(
            "gh",
            ["release", "upload", lock.releaseTag, packPath, lockAssetPath, "--clobber", "--repo", lock.repository],
            { stdio: "inherit" },
        );
    }

    console.log(`Published verified online acquisition corpus ${lock.packFileName} (sha256=${lock.packSha256}) to ${lock.releaseTag}.`);
    return lock;
}

const isMain = process.argv[1] !== undefined && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
    const cmd = process.argv[2] || "restore";
    if (cmd === "--help" || cmd === "-h") {
        console.log("Usage: node scripts/restoreOnlineAcquisitionCorpus.mjs [restore|publish] [--archive-only]");
        process.exit(0);
    }
    if (cmd === "restore") {
        await restoreCorpus();
    } else if (cmd === "publish") {
        const lockArg = process.argv.find((a) => a.startsWith("--lock="))?.slice("--lock=".length);
        const packDirArg = process.argv.find((a) => a.startsWith("--pack-dir="))?.slice("--pack-dir=".length);
        const archiveOnly = process.argv.includes("--archive-only");
        publishLockedCorpusPack({
            ...(lockArg ? { lockFilePath: path.resolve(lockArg) } : {}),
            ...(packDirArg ? { packCacheDir: path.resolve(packDirArg) } : {}),
            archiveOnly,
        });
    } else {
        throw new Error(`Unknown command: ${cmd} (expected 'restore' or 'publish')`);
    }
}
