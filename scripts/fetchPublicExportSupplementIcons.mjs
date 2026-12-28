import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = process.env.PE_SUPPLEMENT_OUT_DIR || path.join(ROOT, ".cache/pe-icon-supplements");
const CONCURRENCY = 24;

function sha256Hex(input) {
    return crypto.createHash("sha256").update(input).digest("hex");
}

function collectRequiredPublicExportIcons(wfcdStemSet, wfcdLowerSet) {
    const icons = new Set([
        "/Lotus/Interface/Icons/StoreIcons/Keys/OrokinVoidKey.png",
        "/Lotus/Interface/Icons/StoreIcons/Keys/CorpusVoidKey.png",
        "/Lotus/Interface/Icons/StoreIcons/Keys/VayHekKey.png",
        "/Lotus/Interface/Icons/StoreIcons/Keys/DragonKeyA.png",
        "/Lotus/Interface/Icons/Syndicates/FactionNightcap.png",
        "/Lotus/Interface/Icons/Syndicates/FactionNightcapLevel5.png",
        "/Lotus/Interface/Icons/Categories/IconCredits.png",
        "/Lotus/Interface/Icons/Categories/IconPlatinum.png",
        "/Lotus/Interface/Icons/StoreIcons/Currency/RegalAya.png",
        "/Lotus/Interface/Icons/StoreIcons/Currency/Aya.png",
        "/Lotus/Interface/Icons/StoreIcons/Currency/VoidTraces.png",
        "/Lotus/Interface/Icons/Categories/ModIcon.png",
        // The assembled Amp is a recipe output, not a component record in ExportWeapons.
        "/Lotus/Interface/Icons/StoreIcons/Operator/Amps/SentTrainingAmpAssembled.png",
    ]);

    const peDir = path.join(ROOT, "external/warframe-public-export-plus/raw");
    for (const fn of fs.readdirSync(peDir)) {
        if (!fn.startsWith("Export") || !fn.endsWith(".json") || fn === "ExportImages.json" || fn === "ExportRegions.json") {
            continue;
        }
        const data = JSON.parse(fs.readFileSync(path.join(peDir, fn), "utf8"));
        if (fn === "ExportEnemies.json" || fn === "ExportCodex.json") {
            for (const grp of Object.values(data)) {
                if (grp && typeof grp === "object" && !Array.isArray(grp)) {
                    for (const v of Object.values(grp)) {
                        if (typeof v?.icon === "string" && v.icon.startsWith("/")) icons.add(v.icon);
                    }
                }
            }
            continue;
        }
        if (fn === "ExportTextIcons.json") {
            for (const v of Object.values(data)) {
                if (typeof v?.DIT_AGNOSTIC === "string" && v.DIT_AGNOSTIC.startsWith("/")) {
                    icons.add(v.DIT_AGNOSTIC);
                }
            }
            continue;
        }
        for (const v of Object.values(data)) {
            if (v && typeof v === "object" && !Array.isArray(v)) {
                if (typeof v.icon === "string" && v.icon.startsWith("/")) icons.add(v.icon);
                if (Array.isArray(v.abilities)) {
                    for (const ab of v.abilities) {
                        if (typeof ab?.icon === "string" && ab.icon.startsWith("/")) icons.add(ab.icon);
                    }
                }
                if (Array.isArray(v.titles)) {
                    for (const t of v.titles) {
                        if (typeof t?.icon === "string" && t.icon.startsWith("/")) icons.add(t.icon);
                    }
                }
            }
        }
    }

    for (const rel of [
        "external/cephalon-kronos-peely-pix/raw/peely-pix-map.json",
        "external/cephalon-kronos-peely-pix/raw/mod-icon-map.json",
    ]) {
        const full = path.join(ROOT, rel);
        if (!fs.existsSync(full)) continue;
        const map = JSON.parse(fs.readFileSync(full, "utf8"));
        for (const ic of Object.values(map)) {
            if (typeof ic === "string" && ic.startsWith("/")) icons.add(ic);
        }
    }

    for (const rel of ["external/overframe-gg/items.json", "external/overframe-gg/mods.json"]) {
        const full = path.join(ROOT, rel);
        if (!fs.existsSync(full)) continue;
        const raw = JSON.parse(fs.readFileSync(full, "utf8"));
        for (const item of Array.isArray(raw) ? raw : Object.values(raw)) {
            for (const cand of [item?.data?.Icon, item?.texture_new, item?.texture]) {
                if (typeof cand === "string" && /^\/(Lotus|EE)\//.test(cand)) icons.add(cand);
            }
        }
    }

    const needed = [];
    for (const ic of [...icons].sort()) {
        const base = ic.split("/").pop() || "";
        const stem = base.replace(/\.[^.]+$/, "").toLowerCase();
        if (base.toLowerCase() === "empty.png") continue;
        if (wfcdLowerSet.has(base.toLowerCase()) || wfcdStemSet.has(stem)) continue;
        needed.push(ic);
    }
    return needed;
}

async function fetchWithRetry(url, attempts = 3) {
    for (let i = 0; i < attempts; i += 1) {
        try {
            const res = await fetch(url, {
                signal: AbortSignal.timeout(15000),
                headers: { "User-Agent": "Tenno-Hub-Data-Pipeline/1.0" },
            });
            if (res.status === 404 || res.status === 410) return null;
            if (res.status === 429 || res.status >= 500) {
                await new Promise((r) => setTimeout(r, 600 * (i + 1)));
                continue;
            }
            if (!res.ok) return null;
            const ctype = (res.headers.get("content-type") || "").toLowerCase();
            if (ctype.includes("text/html")) return null;
            const buf = Buffer.from(await res.arrayBuffer());
            if (buf.length < 32 || buf.length > 20 * 1024 * 1024) return null;
            return buf;
        } catch {
            if (i + 1 < attempts) await new Promise((r) => setTimeout(r, 500 * (i + 1)));
        }
    }
    return null;
}

async function main() {
    const wfcdSync = JSON.parse(fs.readFileSync(path.join(ROOT, "external/warframe-items/raw/.last-sync.json"), "utf8"));
    const expImgs = JSON.parse(
        fs.readFileSync(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportImages.json"), "utf8"),
    );

    const treeRes = await fetch(
        `https://api.github.com/repos/WFCD/warframe-items/git/trees/${wfcdSync.sourceCommitSha}?recursive=1`,
        {
            headers: process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {},
        },
    );
    const treeJson = await treeRes.json();
    const wfcdLowerSet = new Set();
    const wfcdStemSet = new Set();
    for (const t of treeJson.tree || []) {
        if (t.type === "blob" && t.path.startsWith("data/img/")) {
            const name = t.path.slice("data/img/".length);
            if (name === "missing.png" || name === "blueprint.png") continue;
            wfcdLowerSet.add(name.toLowerCase());
            wfcdStemSet.add(name.replace(/\.[^.]+$/, "").toLowerCase());
        }
    }

    const neededIcons = collectRequiredPublicExportIcons(wfcdStemSet, wfcdLowerSet);
    console.log(`Discovered ${neededIcons.length} distinct Public Export icon paths absent from WFCD data/img.`);

    const filesDir = path.join(OUT_DIR, "icons");
    fs.mkdirSync(filesDir, { recursive: true });

    const encodedGzPath = path.join(ROOT, "scripts/data/catalog-media/encoded-asset-index.v1.json.gz");
    let alreadyEncodedIcons = {};
    if (fs.existsSync(encodedGzPath)) {
        const zlibMod = await import("node:zlib");
        const parsed = JSON.parse(zlibMod.gunzipSync(fs.readFileSync(encodedGzPath)).toString("utf8"));
        alreadyEncodedIcons = parsed.publicExportIcons || {};
    }

    const manifestEntries = {};
    const unresolvedIcons = [];
    let cursor = 0;

    async function worker() {
        while (true) {
            const idx = cursor;
            cursor += 1;
            if (idx >= neededIcons.length) return;
            const iconPath = neededIcons[idx];
            const prevEnc = alreadyEncodedIcons[iconPath];
            if (prevEnc && fs.existsSync(path.join(ROOT, "public/media/v1", prevEnc.thumbFile))) {
                continue;
            }
            const meta = expImgs[iconPath];
            const candidates = [];
            if (meta?.contentHash) {
                candidates.push({
                    provider: "de_public_export",
                    url: `https://content.warframe.com/PublicExport${iconPath}!${meta.contentHash}`,
                });
            }
            if (meta?.forumName) {
                candidates.push({
                    provider: "de_forum_media",
                    url: `https://media.invisioncic.com/Mwarframe/pages_media/1_${meta.forumName}.png`,
                });
                candidates.push({
                    provider: "de_forum_media",
                    url: `https://media.invisioncic.com/Mwarframe/pages_media/${meta.forumName}.png`,
                });
            }
            candidates.push({
                provider: "public_export_game_texture",
                url: `https://browse.wf${iconPath}`,
            });

            let decodedOk = false;
            for (const cand of candidates) {
                const buf = await fetchWithRetry(cand.url);
                if (!buf) continue;
                try {
                    const imgMeta = await sharp(buf).metadata();
                    if (!imgMeta.width || !imgMeta.height || imgMeta.width < 8 || imgMeta.height < 8) continue;
                    const outWebp = await sharp(buf)
                        .resize({ width: 320, height: 320, fit: "inside", withoutEnlargement: true })
                        .webp({ quality: 88, alphaQuality: 94, effort: 4 })
                        .toBuffer();
                    const fileId = `${sha256Hex(iconPath).slice(0, 20)}.webp`;
                    fs.writeFileSync(path.join(filesDir, fileId), outWebp);
                    manifestEntries[iconPath] = {
                        file: fileId,
                        provider: cand.provider,
                        sourceUrl: cand.url,
                        sourceSha256: sha256Hex(buf),
                        outputSha256: sha256Hex(outWebp),
                        intrinsicWidth: imgMeta.width,
                        intrinsicHeight: imgMeta.height,
                        bytes: outWebp.length,
                    };
                    decodedOk = true;
                    break;
                } catch {
                    // try next candidate
                }
            }
            if (!decodedOk) {
                unresolvedIcons.push(iconPath);
            }
        }
    }

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

    const sortedManifest = Object.fromEntries(
        Object.entries(manifestEntries).sort(([a], [b]) => a.localeCompare(b)),
    );
    const summary = {
        schemaVersion: 1,
        generatedAt: new Date().toISOString(),
        publicExportCommitSha: JSON.parse(
            fs.readFileSync(path.join(ROOT, "external/warframe-public-export-plus/raw/.last-sync.json"), "utf8"),
        ).sourceCommitSha,
        requestedCount: neededIcons.length,
        resolvedCount: Object.keys(sortedManifest).length,
        unresolvedCount: unresolvedIcons.length,
        unresolvedIcons: unresolvedIcons.sort(),
        icons: sortedManifest,
    };

    const manifestPath = path.join(OUT_DIR, "public-export-icon-supplements.v1.manifest.json");
    fs.writeFileSync(manifestPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
    execFileSync("tar", ["-czf", path.join(OUT_DIR, "public-export-icon-supplements.v1.tar.gz"), "-C", OUT_DIR, "icons", "public-export-icon-supplements.v1.manifest.json"]);

    console.log(
        `Public Export supplement sync complete: ${summary.resolvedCount}/${summary.requestedCount} resolved (${summary.unresolvedCount} unresolved).`,
    );
}

main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
