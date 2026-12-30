#!/usr/bin/env node

import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateRawSync } from "node:zlib";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DEFAULT_STAGE_PARENT = path.join(ROOT, "dist-extension");
export const EXTENSION_SOURCE_DIR = path.join(ROOT, "extensions/profile-sync");
export const EXTENSION_VERSION = JSON.parse(
    readFileSync(path.join(EXTENSION_SOURCE_DIR, "manifest.json"), "utf8"),
).version;
export const EXTENSION_ZIP_FILENAME = `tenno-hub-profile-sync-v${EXTENSION_VERSION}.zip`;
export const EXTENSION_ZIP_PUBLIC_PATH = `downloads/${EXTENSION_ZIP_FILENAME}`;
export const RELEASE_EXTENSION_FILES = [
    "manifest.json",
    "background.js",
    "content.js",
    "popup.html",
    "popup.js",
    "icons/icon-16.png",
    "icons/icon-32.png",
    "icons/icon-48.png",
    "icons/icon-128.png",
];

const FORBIDDEN_LOOPBACK_RE = /(?:localhost|127\.0\.0\.1|\[::1\]|::1|0\.0\.0\.0)/i;
const ALLOWED_PROD_MATCHES = [
    "https://appl3tree.github.io/Tenno-Hub",
    "https://appl3tree.github.io/Tenno-Hub/*",
];
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const EXPECTED_ICON_MAP = {
    "16": "icons/icon-16.png",
    "32": "icons/icon-32.png",
    "48": "icons/icon-48.png",
    "128": "icons/icon-128.png",
};

function isSubpath(parent, child) {
    const rel = path.relative(path.resolve(parent), path.resolve(child));
    return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function collectRelativeFiles(rootDir, relPrefix = "", out = [], errors = []) {
    const dir = relPrefix ? path.join(rootDir, relPrefix) : rootDir;
    for (const entry of readdirSync(dir).sort()) {
        const relPosix = relPrefix ? `${relPrefix}/${entry}` : entry;
        const fullPath = path.join(dir, entry);
        const stat = lstatSync(fullPath);
        if (stat.isSymbolicLink()) {
            errors.push(`Unexpected symlink in release package: ${relPosix}`);
            continue;
        }
        if (stat.isDirectory()) {
            collectRelativeFiles(rootDir, relPosix, out, errors);
        } else if (stat.isFile()) {
            out.push(relPosix);
        } else {
            errors.push(`Unexpected non-file entry in release package: ${relPosix}`);
        }
    }
    return out;
}

const CRC32_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        table[i] = c >>> 0;
    }
    return table;
})();

function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

/** Deterministic PKZIP writer using forward-slash POSIX entry names (required by Firefox AMO & CWS). */
export function buildDeterministicZip(dir, relFiles) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const relPosix of [...relFiles].sort()) {
        const nameBuf = Buffer.from(relPosix, "utf8");
        const raw = readFileSync(path.join(dir, ...relPosix.split("/")));
        const compressed = deflateRawSync(raw, { level: 9 });
        const useDeflate = compressed.length < raw.length;
        const data = useDeflate ? compressed : raw;
        const method = useDeflate ? 8 : 0;
        const checksum = crc32(raw);

        const localHeader = Buffer.alloc(30);
        localHeader.writeUInt32LE(0x04034b50, 0);
        localHeader.writeUInt16LE(20, 4);
        localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
        localHeader.writeUInt16LE(method, 8);
        localHeader.writeUInt16LE(0, 10); // deterministic mtime 00:00:00
        localHeader.writeUInt16LE(0x0021, 12); // deterministic mdate 1980-01-01
        localHeader.writeUInt32LE(checksum, 14);
        localHeader.writeUInt32LE(data.length, 18);
        localHeader.writeUInt32LE(raw.length, 22);
        localHeader.writeUInt16LE(nameBuf.length, 26);
        localHeader.writeUInt16LE(0, 28);
        localParts.push(localHeader, nameBuf, data);

        const centralHeader = Buffer.alloc(46);
        centralHeader.writeUInt32LE(0x02014b50, 0);
        centralHeader.writeUInt16LE(0x0314, 4); // version made by: Unix / 2.0
        centralHeader.writeUInt16LE(20, 6);
        centralHeader.writeUInt16LE(0x0800, 8);
        centralHeader.writeUInt16LE(method, 10);
        centralHeader.writeUInt16LE(0, 12);
        centralHeader.writeUInt16LE(0x0021, 14);
        centralHeader.writeUInt32LE(checksum, 16);
        centralHeader.writeUInt32LE(data.length, 20);
        centralHeader.writeUInt32LE(raw.length, 24);
        centralHeader.writeUInt16LE(nameBuf.length, 28);
        centralHeader.writeUInt16LE(0, 30);
        centralHeader.writeUInt16LE(0, 32);
        centralHeader.writeUInt16LE(0, 34);
        centralHeader.writeUInt16LE(0, 36);
        centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38);
        centralHeader.writeUInt32LE(offset, 42);
        centralParts.push(centralHeader, nameBuf);

        offset += localHeader.length + nameBuf.length + data.length;
    }

    const centralDir = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(relFiles.length, 8);
    eocd.writeUInt16LE(relFiles.length, 10);
    eocd.writeUInt32LE(centralDir.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);

    return Buffer.concat([...localParts, centralDir, eocd]);
}

/** Read entry filenames from a PKZIP central directory for archive verification. */
export function listZipEntryNames(zipBuf) {
    const names = [];
    for (let i = 0; i <= zipBuf.length - 46; ) {
        if (zipBuf.readUInt32LE(i) === 0x02014b50) {
            const nameLen = zipBuf.readUInt16LE(i + 28);
            const extraLen = zipBuf.readUInt16LE(i + 30);
            const commentLen = zipBuf.readUInt16LE(i + 32);
            names.push(zipBuf.subarray(i + 46, i + 46 + nameLen).toString("utf8"));
            i += 46 + nameLen + extraLen + commentLen;
        } else {
            i += 1;
        }
    }
    return names.sort();
}

/** Stage, verify, and build the deterministic production extension ZIP in memory. */
export function buildVerifiedProfileSyncZip(sourceDir = EXTENSION_SOURCE_DIR) {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "tenno-hub-ext-zip-"));
    try {
        const result = stageProfileSyncRelease(tmpDir, sourceDir);
        const zipBytes = buildDeterministicZip(tmpDir, RELEASE_EXTENSION_FILES);
        const zipSha256 = createHash("sha256").update(zipBytes).digest("hex");
        const version = result.manifest?.version ?? EXTENSION_VERSION;
        const zipFile = `tenno-hub-profile-sync-v${version}.zip`;
        return { ...result, zipBytes, zipSha256, zipFile, publicPath: `downloads/${zipFile}` };
    } finally {
        rmSync(tmpDir, { recursive: true, force: true });
    }
}

export function verifyProfileSyncReleaseDir(dir, sourceDir = null) {
    const errors = [];
    if (!existsSync(dir) || !lstatSync(dir).isDirectory()) {
        return { ok: false, errors: [`Release directory does not exist: ${dir}`], manifest: null, files: [] };
    }

    const entries = collectRelativeFiles(dir, "", [], errors).sort();
    const expected = [...RELEASE_EXTENSION_FILES].sort();

    for (const file of entries) {
        if (!expected.includes(file)) {
            errors.push(`Forbidden or unallowlisted file in release package: ${file}`);
        }
    }
    for (const file of expected) {
        if (!entries.includes(file)) {
            errors.push(`Missing required release file: ${file}`);
        }
    }

    let manifest = null;
    const files = [];

    for (const file of expected) {
        const fullPath = path.join(dir, ...file.split("/"));
        if (!existsSync(fullPath)) continue;
        const stat = lstatSync(fullPath);
        if (stat.isSymbolicLink() || !stat.isFile()) continue;
        const bytes = readFileSync(fullPath);
        const sha256 = createHash("sha256").update(bytes).digest("hex");
        files.push({ file, bytes: bytes.byteLength, sha256 });

        if (sourceDir) {
            const srcPath = path.join(sourceDir, ...file.split("/"));
            if (!existsSync(srcPath) || !readFileSync(srcPath).equals(bytes)) {
                errors.push(`Release file ${file} does not match canonical source bytes`);
            }
        }

        if (file.endsWith(".png")) {
            if (bytes.byteLength < PNG_MAGIC.byteLength || !bytes.subarray(0, PNG_MAGIC.byteLength).equals(PNG_MAGIC)) {
                errors.push(`Invalid PNG signature for icon asset: ${file}`);
            }
            continue;
        }

        const text = bytes.toString("utf8");
        if (file === "manifest.json") {
            try {
                manifest = JSON.parse(text);
            } catch (error) {
                errors.push(`Invalid manifest.json: ${error instanceof Error ? error.message : String(error)}`);
                continue;
            }
            if (manifest.manifest_version !== 3) {
                errors.push(`Expected manifest_version 3, got ${String(manifest.manifest_version)}`);
            }
            if (manifest.name !== "Tenno Hub Profile Sync") {
                errors.push(`Expected production manifest name "Tenno Hub Profile Sync", got ${JSON.stringify(manifest.name)}`);
            }
            if (JSON.stringify(manifest.icons) !== JSON.stringify(EXPECTED_ICON_MAP)) {
                errors.push(`Unexpected icons map in release manifest: ${JSON.stringify(manifest.icons)}`);
            }
            if (FORBIDDEN_LOOPBACK_RE.test(text)) {
                errors.push("manifest.json must not contain loopback origins (localhost / 127.0.0.1 / ::1)");
            }
            if (!Array.isArray(manifest.permissions) || manifest.permissions.length !== 1 || manifest.permissions[0] !== "storage") {
                errors.push(`manifest.json permissions must be strictly ["storage"], got ${JSON.stringify(manifest.permissions)}`);
            }
            if (!Array.isArray(manifest.optional_permissions) || manifest.optional_permissions.length !== 1 || manifest.optional_permissions[0] !== "cookies") {
                errors.push(`manifest.json optional_permissions must be strictly ["cookies"], got ${JSON.stringify(manifest.optional_permissions)}`);
            }
            const hostPerms = Array.isArray(manifest.host_permissions) ? manifest.host_permissions : [];
            if (hostPerms.length === 0 || !hostPerms.every((p) => typeof p === "string" && /^https:\/\/(?:www\.|api(?:-[a-z0-9]+)?\.)?warframe\.com\/\*$/.test(p))) {
                errors.push(`Unexpected host_permissions in release manifest: ${JSON.stringify(hostPerms)}`);
            }
            const scripts = Array.isArray(manifest.content_scripts) ? manifest.content_scripts : [];
            if (scripts.length !== 1) {
                errors.push(`Expected exactly 1 content_scripts entry, got ${scripts.length}`);
            } else {
                const { matches = [], include_globs: globs = [], js = [] } = scripts[0];
                if (JSON.stringify([...matches].sort()) !== JSON.stringify([...ALLOWED_PROD_MATCHES].sort())) {
                    errors.push(`Unexpected content_script matches in release manifest: ${JSON.stringify(matches)}`);
                }
                if (globs.length > 0 && JSON.stringify([...globs].sort()) !== JSON.stringify([...ALLOWED_PROD_MATCHES].sort())) {
                    errors.push(`Unexpected content_script include_globs in release manifest: ${JSON.stringify(globs)}`);
                }
                if (JSON.stringify(js) !== JSON.stringify(["content.js"])) {
                    errors.push(`Unexpected content_script js list: ${JSON.stringify(js)}`);
                }
            }
        } else if (FORBIDDEN_LOOPBACK_RE.test(text)) {
            errors.push(`Release file ${file} contains forbidden loopback reference`);
        }
    }

    return { ok: errors.length === 0, errors, manifest, files };
}

export function stageProfileSyncRelease(outDir, sourceDir = EXTENSION_SOURCE_DIR) {
    const resolvedOut = path.resolve(outDir);
    const inSafeParent = isSubpath(DEFAULT_STAGE_PARENT, resolvedOut) || isSubpath(os.tmpdir(), resolvedOut);
    if (existsSync(resolvedOut)) {
        if (!inSafeParent) {
            throw new Error(`Refusing to overwrite existing directory outside dist-extension/ or OS tmpdir: ${resolvedOut}`);
        }
        rmSync(resolvedOut, { recursive: true, force: true });
    }
    mkdirSync(resolvedOut, { recursive: true });
    for (const file of RELEASE_EXTENSION_FILES) {
        const src = path.join(sourceDir, ...file.split("/"));
        const dest = path.join(resolvedOut, ...file.split("/"));
        if (!existsSync(src)) throw new Error(`Missing source extension file: ${src}`);
        mkdirSync(path.dirname(dest), { recursive: true });
        cpSync(src, dest);
    }
    const verification = verifyProfileSyncReleaseDir(resolvedOut, sourceDir);
    if (!verification.ok) {
        throw new Error(`Profile Sync extension release verification failed:\n- ${verification.errors.join("\n- ")}`);
    }
    return verification;
}

const isMain = process.argv[1] !== undefined && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
    const checkOnly = process.argv.includes("--check");
    const outArg = process.argv.find((arg) => arg.startsWith("--out="))?.slice("--out=".length);
    const targetDir = checkOnly
        ? mkdtempSync(path.join(os.tmpdir(), "tenno-hub-ext-release-"))
        : path.resolve(ROOT, outArg || `dist-extension/tenno-hub-profile-sync-v${EXTENSION_VERSION}`);
    try {
        const result = stageProfileSyncRelease(targetDir);
        if (!checkOnly) {
            const zipBytes = buildDeterministicZip(targetDir, RELEASE_EXTENSION_FILES);
            const zipPath = `${targetDir}.zip`;
            const zipSha256 = createHash("sha256").update(zipBytes).digest("hex");
            writeFileSync(zipPath, zipBytes);
            const receiptPath = `${targetDir}.sha256.json`;
            writeFileSync(
                receiptPath,
                `${JSON.stringify({
                    name: result.manifest?.name,
                    shortName: result.manifest?.short_name,
                    version: result.manifest?.version,
                    zipFile: path.basename(zipPath),
                    zipBytes: zipBytes.byteLength,
                    zipSha256,
                    files: result.files,
                }, null, 2)}\n`,
                "utf8",
            );
            console.log(`Staged ${result.manifest?.name} v${result.manifest?.version} -> ${targetDir} + ${zipPath} (${result.files.length} files, receipt ${receiptPath})`);
        } else {
            console.log(`${result.manifest?.name} release verification PASSED (v${result.manifest?.version}, ${result.files.length} files, 0 loopback/dev artifacts).`);
        }
    } finally {
        if (checkOnly) rmSync(targetDir, { recursive: true, force: true });
    }
}
