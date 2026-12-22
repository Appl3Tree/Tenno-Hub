import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE_DIR = path.join(ROOT, ".cache/catalog-media-build");
const MEDIA_OUT_DIR = path.join(ROOT, "public/media/v1");
const CONCURRENCY = 32;

function sha256Hex(buf) {
    return crypto.createHash("sha256").update(buf).digest("hex");
}

/**
 * Compute exact non-transparent bounding box (alpha > 4) with a safe 6% margin
 * so small icons inside 512x512 canvases become crisp and legible without ever
 * clipping a single visible pixel.
 */
async function computeSafeAlphaCrop(buf, meta) {
    const w = meta.width || 0;
    const h = meta.height || 0;
    if (!meta.hasAlpha || w < 32 || h < 32) {
        return { left: 0, top: 0, width: w, height: h, trimmed: false, emptyAlpha: false };
    }
    const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let minX = info.width;
    let minY = info.height;
    let maxX = -1;
    let maxY = -1;
    const stride = info.width * 4;
    for (let y = 0; y < info.height; y += 1) {
        const rowOff = y * stride;
        for (let x = 0; x < info.width; x += 1) {
            const a = data[rowOff + x * 4 + 3];
            if (a > 4) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (maxX < minX || maxY < minY) {
        return { left: 0, top: 0, width: w, height: h, trimmed: false, emptyAlpha: true };
    }
    const boxW = maxX - minX + 1;
    const boxH = maxY - minY + 1;
    // Only trim when outer transparent padding wastes >25% of area
    if (boxW * boxH > 0.75 * info.width * info.height) {
        return { left: 0, top: 0, width: info.width, height: info.height, trimmed: false, emptyAlpha: false };
    }
    const pad = Math.max(2, Math.round(Math.max(boxW, boxH) * 0.06));
    const left = Math.max(0, minX - pad);
    const top = Math.max(0, minY - pad);
    const right = Math.min(info.width, maxX + 1 + pad);
    const bottom = Math.min(info.height, maxY + 1 + pad);
    return {
        left,
        top,
        width: Math.max(1, right - left),
        height: Math.max(1, bottom - top),
        trimmed: true,
        emptyAlpha: false,
    };
}

export async function encodeSourceBufferToRenditions(buf, options = { emitDetail: true }) {
    const meta = await sharp(buf).metadata();
    if (!meta.width || !meta.height || meta.width < 4 || meta.height < 4) {
        throw new Error(`Invalid image dimensions: ${meta.width}x${meta.height}`);
    }
    const crop = await computeSafeAlphaCrop(buf, meta);
    if (crop.emptyAlpha) {
        throw new Error("Fully transparent image detected");
    }

    const sourceSha = sha256Hex(buf);
    const assetKey = sourceSha.slice(0, 16);
    const basePipeline = () =>
        crop.trimmed
            ? sharp(buf).extract({ left: crop.left, top: crop.top, width: crop.width, height: crop.height })
            : sharp(buf);

    const thumbRes = await basePipeline()
        .resize({ width: 128, height: 128, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 84, alphaQuality: 92, effort: 4 })
        .toBuffer({ resolveWithObject: true });

    const thumbFile = `${assetKey}.webp`;
    fs.writeFileSync(path.join(MEDIA_OUT_DIR, thumbFile), thumbRes.data);

    let detailFile = null;
    let detailBytes = 0;
    let detailWidth = thumbRes.info.width;
    let detailHeight = thumbRes.info.height;
    let detailSha = sha256Hex(thumbRes.data);

    if (options.emitDetail && Math.max(crop.width, crop.height) > 152) {
        const detailRes = await basePipeline()
            .resize({ width: 288, height: 288, fit: "inside", withoutEnlargement: true })
            .webp({ quality: 85, alphaQuality: 94, effort: 4 })
            .toBuffer({ resolveWithObject: true });
        if (detailRes.data.length > thumbRes.data.length * 1.08 && Math.max(detailRes.info.width, detailRes.info.height) > Math.max(thumbRes.info.width, thumbRes.info.height)) {
            detailFile = `${assetKey}@2x.webp`;
            fs.writeFileSync(path.join(MEDIA_OUT_DIR, detailFile), detailRes.data);
            detailBytes = detailRes.data.length;
            detailWidth = detailRes.info.width;
            detailHeight = detailRes.info.height;
            detailSha = sha256Hex(detailRes.data);
        }
    }

    return {
        assetKey,
        sourceSha256: sourceSha,
        sourceFormat: meta.format || "unknown",
        sourceWidth: meta.width,
        sourceHeight: meta.height,
        hasAlpha: Boolean(meta.hasAlpha),
        trimmed: crop.trimmed,
        cropWidth: crop.width,
        cropHeight: crop.height,
        thumbFile,
        thumbWidth: thumbRes.info.width,
        thumbHeight: thumbRes.info.height,
        thumbBytes: thumbRes.data.length,
        thumbSha256: sha256Hex(thumbRes.data),
        detailFile,
        detailWidth,
        detailHeight,
        detailBytes,
        detailSha256: detailSha,
    };
}

async function fetchWithRetry(url, attempts = 4) {
    for (let i = 0; i < attempts; i += 1) {
        try {
            const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
            if (res.status === 404) return null;
            if (!res.ok) {
                await new Promise((r) => setTimeout(r, 400 * (i + 1)));
                continue;
            }
            return Buffer.from(await res.arrayBuffer());
        } catch {
            if (i + 1 < attempts) await new Promise((r) => setTimeout(r, 400 * (i + 1)));
        }
    }
    return null;
}

async function main() {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.mkdirSync(MEDIA_OUT_DIR, { recursive: true });

    const zlibMod = await import("node:zlib");
    const indexPath = path.join(CACHE_DIR, "wfcd-encoded-index.json");
    const committedGzPath = path.join(ROOT, "scripts/data/catalog-media/encoded-asset-index.v1.json.gz");
    const state = fs.existsSync(indexPath)
        ? JSON.parse(fs.readFileSync(indexPath, "utf8"))
        : fs.existsSync(committedGzPath)
            ? JSON.parse(zlibMod.gunzipSync(fs.readFileSync(committedGzPath)).toString("utf8"))
            : { byGitBlobSha: {}, wfcdFileToGitSha: {}, genesisAssets: {}, localAssets: {} };

    const wfcdSync = JSON.parse(fs.readFileSync(path.join(ROOT, "external/warframe-items/raw/.last-sync.json"), "utf8"));
    const allRaw = JSON.parse(fs.readFileSync(path.join(ROOT, "external/warframe-items/raw/All.json"), "utf8"));

    // Determine which WFCD imageNames need 288px detail renditions (equipment, mods, arcanes, quests, scenes, warframes, companions)
    // vs compact 128px-only renditions (skins/glyphs/sigils/honoria where 128px saves ~100MB while remaining crisp, EXCEPT anyone inspected in Dossier!).
    // Wait: Dossier (#search-detail) can inspect ANY entry! Let's check size: 288px only for primary equipment/mods/arcanes/companions/quests/resources/fish/relics/gear/railjack (~4,200 items -> ~50MB), while Skins/Glyphs/Sigils encode at crisp 192px single shared rendition (~8KB)!
    const heroCategories = new Set([
        "Warframes", "Primary", "Secondary", "Melee", "Archwing", "Arch-Gun", "Arch-Melee",
        "Sentinels", "SentinelWeapons", "Pets", "Mods", "Arcanes", "Relics", "Resources",
        "Fish", "Gear", "Railjack", "Quests", "Components", "Misc",
    ]);
    const heroImgNames = new Set();
    const cosmeticShared192Names = new Set();
    for (const r of allRaw) {
        if (!r.imageName) continue;
        if (heroCategories.has(r.category)) heroImgNames.add(r.imageName);
        else cosmeticShared192Names.add(r.imageName);
        for (const ab of r.abilities || []) {
            if (ab?.imageName) heroImgNames.add(ab.imageName);
        }
    }

    const treeRes = await fetch(
        `https://api.github.com/repos/WFCD/warframe-items/git/trees/${wfcdSync.sourceCommitSha}?recursive=1`,
        { headers: process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {} },
    );
    const treeJson = await treeRes.json();
    const blobs = (treeJson.tree || []).filter((t) => t.type === "blob" && t.path.startsWith("data/img/"));

    const uniqueByBlobSha = new Map();
    for (const b of blobs) {
        const fileName = b.path.slice("data/img/".length);
        if (fileName === "missing.png") continue;
        state.wfcdFileToGitSha[fileName] = b.sha;
        const prev = uniqueByBlobSha.get(b.sha);
        const emitDetail = heroImgNames.has(fileName) || Boolean(prev?.emitDetail);
        uniqueByBlobSha.set(b.sha, {
            gitSha: b.sha,
            sampleFileName: prev?.sampleFileName ?? fileName,
            emitDetail,
        });
    }

    const pending = [...uniqueByBlobSha.values()].filter((entry) => {
        const existing = state.byGitBlobSha[entry.gitSha];
        if (!existing) return true;
        if (!fs.existsSync(path.join(MEDIA_OUT_DIR, existing.thumbFile))) return true;
        if (existing.detailFile && !fs.existsSync(path.join(MEDIA_OUT_DIR, existing.detailFile))) return true;
        return false;
    });

    console.log(
        `WFCD image blobs: ${blobs.length} files, ${uniqueByBlobSha.size} unique Git SHAs, ${pending.length} to fetch & encode...`,
    );

    let cursor = 0;
    let doneCount = 0;
    const failures = [];
    const startMs = Date.now();

    async function worker() {
        while (true) {
            const idx = cursor;
            cursor += 1;
            if (idx >= pending.length) return;
            const item = pending[idx];
            const url = `https://raw.githubusercontent.com/WFCD/warframe-items/${wfcdSync.sourceCommitSha}/data/img/${encodeURIComponent(item.sampleFileName)}`;
            const buf = await fetchWithRetry(url);
            if (!buf) {
                failures.push({ fileName: item.sampleFileName, reason: "fetch_failed" });
                continue;
            }
            try {
                const encoded = await encodeSourceBufferToRenditions(buf, { emitDetail: item.emitDetail });
                state.byGitBlobSha[item.gitSha] = encoded;
                doneCount += 1;
                if (doneCount % 1000 === 0) {
                    const sec = ((Date.now() - startMs) / 1000).toFixed(1);
                    console.log(`  encoded ${doneCount}/${pending.length} (${sec}s)...`);
                    fs.writeFileSync(indexPath, JSON.stringify(state));
                }
            } catch (err) {
                failures.push({ fileName: item.sampleFileName, reason: err instanceof Error ? err.message : String(err) });
            }
        }
    }

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
    fs.writeFileSync(indexPath, JSON.stringify(state));

    // Also fetch verified currency icons from WFCD/genesis-assets pinned commit
    const genCommitBuf = await fetchWithRetry("https://api.github.com/repos/WFCD/genesis-assets/commits/master");
    const genCommitSha = genCommitBuf ? JSON.parse(genCommitBuf.toString("utf8")).sha : "HEAD";
    for (const emojiFile of ["credits.png", "platinum.png", "endo.png", "ducats.png"]) {
        const url = `https://raw.githubusercontent.com/WFCD/genesis-assets/${genCommitSha}/emoji/${emojiFile}`;
        const buf = await fetchWithRetry(url);
        if (buf) {
            state.genesisAssets[emojiFile] = {
                ...(await encodeSourceBufferToRenditions(buf, { emitDetail: false })),
                sourceCommitSha: genCommitSha,
                sourceUrl: url,
            };
        }
    }

    // Also encode local PNG/WebP assets (challenges, syndicates, statuses, rarity) into content-addressed WebPs
    for (const subDir of ["challenges", "syndicates", "statuses", "rarity"]) {
        const fullDir = path.join(ROOT, "src/assets", subDir);
        if (!fs.existsSync(fullDir)) continue;
        for (const fn of fs.readdirSync(fullDir)) {
            if (!/\.(png|jpg|jpeg|webp)$/i.test(fn)) continue;
            const relKey = `src/assets/${subDir}/${fn}`;
            const buf = fs.readFileSync(path.join(fullDir, fn));
            state.localAssets[relKey] = await encodeSourceBufferToRenditions(buf, { emitDetail: false });
        }
    }

    fs.writeFileSync(indexPath, JSON.stringify(state, null, 2));
    fs.mkdirSync(path.dirname(committedGzPath), { recursive: true });
    fs.writeFileSync(committedGzPath, zlibMod.gzipSync(Buffer.from(JSON.stringify(state)), { level: 9 }));
    const mediaFiles = fs.readdirSync(MEDIA_OUT_DIR);
    let totalBytes = 0;
    for (const fn of mediaFiles) {
        totalBytes += fs.statSync(path.join(MEDIA_OUT_DIR, fn)).size;
    }
    console.log(
        `WFCD + local media encoding complete: ${Object.keys(state.byGitBlobSha).length} unique WFCD blobs, ${mediaFiles.length} output WebP files (${(totalBytes / 1024 / 1024).toFixed(2)} MB), ${failures.length} failures.`,
    );
    if (failures.length > 0) {
        console.log("Sample failures:", failures.slice(0, 10));
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((err) => {
        console.error(err);
        process.exitCode = 1;
    });
}
