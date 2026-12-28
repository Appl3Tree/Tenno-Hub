#!/usr/bin/env node

import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DEFAULT_STAGE_PARENT = path.join(ROOT, "dist-extension");
export const EXTENSION_SOURCE_DIR = path.join(ROOT, "extensions/profile-sync");
export const RELEASE_EXTENSION_FILES = [
    "manifest.json",
    "background.js",
    "content.js",
    "popup.html",
    "popup.js",
];

const FORBIDDEN_LOOPBACK_RE = /(?:localhost|127\.0\.0\.1|\[::1\]|::1|0\.0\.0\.0)/i;
const ALLOWED_PROD_MATCHES = [
    "https://appl3tree.github.io/Tenno-Hub",
    "https://appl3tree.github.io/Tenno-Hub/*",
];

function isSubpath(parent, child) {
    const rel = path.relative(path.resolve(parent), path.resolve(child));
    return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export function verifyProfileSyncReleaseDir(dir, sourceDir = null) {
    const errors = [];
    if (!existsSync(dir) || !lstatSync(dir).isDirectory()) {
        return { ok: false, errors: [`Release directory does not exist: ${dir}`], manifest: null, files: [] };
    }

    const entries = readdirSync(dir).sort();
    const expected = [...RELEASE_EXTENSION_FILES].sort();

    for (const file of entries) {
        const fullPath = path.join(dir, file);
        const stat = lstatSync(fullPath);
        if (stat.isSymbolicLink() || !stat.isFile()) {
            errors.push(`Unexpected symlink or non-file entry in release package: ${file}`);
            continue;
        }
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
        const fullPath = path.join(dir, file);
        if (!existsSync(fullPath)) continue;
        const stat = lstatSync(fullPath);
        if (stat.isSymbolicLink() || !stat.isFile()) continue;
        const bytes = readFileSync(fullPath);
        const text = bytes.toString("utf8");
        const sha256 = createHash("sha256").update(bytes).digest("hex");
        files.push({ file, bytes: bytes.byteLength, sha256 });

        if (sourceDir) {
            const srcPath = path.join(sourceDir, file);
            if (!existsSync(srcPath) || !readFileSync(srcPath).equals(bytes)) {
                errors.push(`Release file ${file} does not match canonical source bytes`);
            }
        }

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
        const src = path.join(sourceDir, file);
        if (!existsSync(src)) throw new Error(`Missing source extension file: ${src}`);
        cpSync(src, path.join(resolvedOut, file));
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
        : path.resolve(ROOT, outArg || "dist-extension/profile-sync-v1.2.0");
    try {
        const result = stageProfileSyncRelease(targetDir);
        if (!checkOnly) {
            const receiptPath = `${targetDir}.sha256.json`;
            writeFileSync(
                receiptPath,
                `${JSON.stringify({
                    name: result.manifest?.name,
                    version: result.manifest?.version,
                    files: result.files,
                }, null, 2)}\n`,
                "utf8",
            );
            console.log(`Staged Profile Sync extension v${result.manifest?.version} -> ${targetDir} (${result.files.length} files, receipt ${receiptPath})`);
        } else {
            console.log(`Profile Sync extension release verification PASSED (v${result.manifest?.version}, ${result.files.length} files, 0 loopback/dev artifacts).`);
        }
    } finally {
        if (checkOnly) rmSync(targetDir, { recursive: true, force: true });
    }
}
