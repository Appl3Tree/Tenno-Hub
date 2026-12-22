import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MEDIA_DIR = path.join(ROOT, "public/media/v1");
const MANIFEST_GZ = path.join(ROOT, "public/data/catalog-media.v1.auto.json.gz");
const META_JSON = path.join(ROOT, "src/data/_generated/catalog-media.v1.meta.json");
const PROVENANCE_GZ = path.join(ROOT, "scripts/data/catalog-media/provenance-ledger.v1.json.gz");
const BASELINE_GZ = path.join(ROOT, "scripts/data/catalog-media/baseline-entry-inventory.v1.json.gz");
const LOCK_JSON = path.join(ROOT, "scripts/data/catalog-media/pack-lock.v1.json");

interface ManifestDoc {
    schemaVersion: number;
    assets: string[];
    spoilerPrereqs: string[];
    relicEraAssets: Record<string, [number, number, number, number]>;
    entries: Record<string, [number, number, string?, number?]>;
    aliases: Record<string, string>;
    uniqueNames: Record<string, string>;
}

interface ProvenanceEntry {
    cid: string;
    name: string;
    kind: string;
    category: string;
    classification: string;
    treatment: string;
    assetKey: string;
    origin: string;
    badge?: string;
    spoilerPrereq?: string;
    rationale?: string;
}

export interface MediaAuditFailure {
    code: string;
    targetId: string;
    detail: string;
}

export function auditManifestAndProvenanceRules(
    manifest: ManifestDoc,
    provenanceRecords: Record<string, ProvenanceEntry>,
    excludedIds: ReadonlyArray<{ cid: string }>,
    baselineEntries: ReadonlyArray<{ canonicalId: string }>,
): MediaAuditFailure[] {
    const failures: MediaAuditFailure[] = [];

    // 1. Exact baseline population reconciliation
    const resolvedSet = new Set(Object.keys(manifest.entries));
    const excludedSet = new Set(excludedIds.map((x) => x.cid));
    for (const b of baselineEntries) {
        if (!resolvedSet.has(b.canonicalId) && !excludedSet.has(b.canonicalId)) {
            failures.push({
                code: "MISSING_EXPECTED_ENTRY",
                targetId: b.canonicalId,
                detail: "Expected baseline entry is neither resolved in manifest nor documented in excludedInternalIds.",
            });
        }
        if (resolvedSet.has(b.canonicalId) && excludedSet.has(b.canonicalId)) {
            failures.push({
                code: "OVERLAPPING_RESOLVED_AND_EXCLUDED",
                targetId: b.canonicalId,
                detail: "Entry appears in both resolved manifest and excludedInternalIds.",
            });
        }
    }

    // 2. Bi-directional provenance parity
    for (const cid of resolvedSet) {
        if (!provenanceRecords[cid]) {
            failures.push({
                code: "MISSING_PROVENANCE_RECORD",
                targetId: cid,
                detail: "Manifest entry has no corresponding build-time provenance record.",
            });
        }
    }

    // 3. Critical reference assertions (Prime vs Base distinctness, Blueprint compositions, Mod identity)
    const ashTuple = manifest.entries["items:/Lotus/Powersuits/Ninja/Ninja"];
    const ashPrimeTuple = manifest.entries["items:/Lotus/Powersuits/Ninja/AshPrime"];
    if (!ashTuple || !ashPrimeTuple || ashTuple[0] === ashPrimeTuple[0]) {
        failures.push({
            code: "VARIANT_ART_COLLISION",
            targetId: "items:/Lotus/Powersuits/Ninja/AshPrime",
            detail: "Ash and Ash Prime must resolve to distinct verified portrait assets.",
        });
    }
    const ashProv = provenanceRecords["items:/Lotus/Powersuits/Ninja/Ninja"];
    const ashPrimeProv = provenanceRecords["items:/Lotus/Powersuits/Ninja/AshPrime"];
    if (ashProv?.origin !== "wfcd:Ash.png" || ashPrimeProv?.origin !== "wfcd:AshPrime.png") {
        failures.push({
            code: "VARIANT_PORTRAIT_SWAPPED",
            targetId: "items:/Lotus/Powersuits/Ninja/AshPrime",
            detail: `Expected Ash->wfcd:Ash.png and AshPrime->wfcd:AshPrime.png, got ${ashProv?.origin} / ${ashPrimeProv?.origin}.`,
        });
    }

    // Blueprint composition rules (100x Cipher BP, 4x 100x Squad Restores, Brysko BP, Dabormu BP, Ash Prime Chassis BP)
    const requiredBlueprintCompositions: ReadonlyArray<{ cid: string; expectedTreatment: number; expectedBadge?: string }> = [
        { cid: "items:/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint", expectedTreatment: 1, expectedBadge: "100×" },
        { cid: "items:/Lotus/Types/StoreItems/Consumables/TenCipherBlueprint", expectedTreatment: 1, expectedBadge: "10×" },
        { cid: "items:/Lotus/Weapons/ClanTech/Chemical/LargeHundredTeamAmmoBlueprint", expectedTreatment: 1, expectedBadge: "100×" },
        { cid: "items:/Lotus/Weapons/ClanTech/Energy/LargeHundredTeamEnergyBlueprint", expectedTreatment: 1, expectedBadge: "100×" },
        { cid: "items:/Lotus/Weapons/ClanTech/Bio/LargeHundredTeamHealBlueprint", expectedTreatment: 1, expectedBadge: "100×" },
        { cid: "items:/Lotus/Weapons/ClanTech/Energy/LargeHundredTeamShieldBlueprint", expectedTreatment: 1, expectedBadge: "100×" },
        { cid: "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoBlueprint", expectedTreatment: 1 },
        { cid: "items:/Lotus/Types/Recipes/Weapons/SentEntTonfaBlueprint", expectedTreatment: 1 },
        { cid: "items:/Lotus/Types/Recipes/WarframeRecipes/AshPrimeChassisBlueprint", expectedTreatment: 2 },
    ];
    for (const req of requiredBlueprintCompositions) {
        const tuple = manifest.entries[req.cid];
        if (!tuple) {
            failures.push({ code: "MISSING_BLUEPRINT_ENTRY", targetId: req.cid, detail: "Required blueprint entry missing." });
            continue;
        }
        if (tuple[1] !== req.expectedTreatment) {
            failures.push({
                code: "MISSING_BLUEPRINT_LAYER",
                targetId: req.cid,
                detail: `Expected treatment=${req.expectedTreatment}, got ${tuple[1]}.`,
            });
        }
        if (req.expectedBadge && tuple[2] !== req.expectedBadge) {
            failures.push({
                code: "MISSING_BATCH_BADGE",
                targetId: req.cid,
                detail: `Expected batch badge '${req.expectedBadge}', got '${tuple[2] ?? ""}'.`,
            });
        }
    }

    const bryskoBp = manifest.entries["items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoBlueprint"];
    const dabormuBp = manifest.entries["items:/Lotus/Types/Recipes/Weapons/SentEntTonfaBlueprint"];
    if (bryskoBp && dabormuBp && bryskoBp[0] === dabormuBp[0]) {
        failures.push({
            code: "GENERIC_BLUEPRINT_SUBSTITUTION",
            targetId: "items:/Lotus/Types/Recipes/Weapons/SentEntTonfaBlueprint",
            detail: "Brysko Blueprint and Dabormu Blueprint resolved to the same asset instead of their distinct product layers.",
        });
    }

    // Mod origin sanity check (Serration must resolve to Serration/RifleDamageMod, never unrelated item art)
    const serrationProv = provenanceRecords["mods:/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod"];
    if (!serrationProv || !/Serration|RifleDamageAmount/i.test(serrationProv.origin)) {
        failures.push({
            code: "UNRELATED_MOD_ART",
            targetId: "mods:/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod",
            detail: `Serration resolved to unexpected origin '${serrationProv?.origin ?? "missing"}'.`,
        });
    }

    return failures;
}

export async function decodeAndVerifyWebpBuffer(buf: Buffer, fileLabel: string): Promise<MediaAuditFailure | null> {
    if (buf.length < 32) {
        return { code: "TRUNCATED_ASSET", targetId: fileLabel, detail: `Asset is only ${buf.length} bytes.` };
    }
    const headAscii = buf.subarray(0, 64).toString("utf8").trimStart().toLowerCase();
    if (headAscii.startsWith("<!doctype") || headAscii.startsWith("<html") || headAscii.startsWith("{\"error")) {
        return { code: "HTML_OR_JSON_ERROR_PAYLOAD", targetId: fileLabel, detail: "Served HTML/JSON error payload instead of image bytes." };
    }
    try {
        const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        if (info.format !== "raw" || info.width < 8 || info.height < 8 || info.width > 1024 || info.height > 1024) {
            return { code: "INVALID_DIMENSIONS", targetId: fileLabel, detail: `Unexpected dimensions ${info.width}x${info.height}.` };
        }
        let nonZeroAlphaPixels = 0;
        for (let i = 3; i < data.length; i += 4) {
            if (data[i] > 8) {
                nonZeroAlphaPixels += 1;
                if (nonZeroAlphaPixels >= 16) break;
            }
        }
        if (nonZeroAlphaPixels < 16) {
            return { code: "BLANK_TRANSPARENT_IMAGE", targetId: fileLabel, detail: "Decoded image has < 16 visible pixels." };
        }
        return null;
    } catch (err) {
        return {
            code: "DECODE_FAILURE",
            targetId: fileLabel,
            detail: err instanceof Error ? err.message : String(err),
        };
    }
}

async function runNegativeControlSelfTests(
    manifest: ManifestDoc,
    provenanceRecords: Record<string, ProvenanceEntry>,
    excludedIds: ReadonlyArray<{ cid: string }>,
    baselineEntries: ReadonlyArray<{ canonicalId: string }>,
) {
    // Trap 1: Swapped Ash and Ash Prime portraits
    const swappedProv = {
        ...provenanceRecords,
        "items:/Lotus/Powersuits/Ninja/Ninja": { ...provenanceRecords["items:/Lotus/Powersuits/Ninja/Ninja"], origin: "wfcd:AshPrime.png" },
        "items:/Lotus/Powersuits/Ninja/AshPrime": { ...provenanceRecords["items:/Lotus/Powersuits/Ninja/AshPrime"], origin: "wfcd:Ash.png" },
    };
    const t1 = auditManifestAndProvenanceRules(manifest, swappedProv, excludedIds, baselineEntries);
    if (!t1.some((f) => f.code === "VARIANT_PORTRAIT_SWAPPED")) {
        throw new Error("Self-test failed: Trap 1 (swapped Prime/base portraits) was not caught.");
    }

    // Trap 2: Mod pointed at valid but unrelated art
    const wrongModProv = {
        ...provenanceRecords,
        "mods:/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod": {
            ...provenanceRecords["mods:/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod"],
            origin: "wfcd:Ash.png",
        },
    };
    const t2 = auditManifestAndProvenanceRules(manifest, wrongModProv, excludedIds, baselineEntries);
    if (!t2.some((f) => f.code === "UNRELATED_MOD_ART")) {
        throw new Error("Self-test failed: Trap 2 (unrelated Mod art) was not caught.");
    }

    // Trap 3: Blueprint layer removed (set to direct=0)
    const strippedBpManifest: ManifestDoc = {
        ...manifest,
        entries: {
            ...manifest.entries,
            "items:/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint": [
                manifest.entries["items:/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint"][0],
                0,
                "100×",
            ],
        },
    };
    const t3 = auditManifestAndProvenanceRules(strippedBpManifest, provenanceRecords, excludedIds, baselineEntries);
    if (!t3.some((f) => f.code === "MISSING_BLUEPRINT_LAYER")) {
        throw new Error("Self-test failed: Trap 3 (removed blueprint layer) was not caught.");
    }

    // Trap 4: Generic blueprint collision (Brysko BP == Dabormu BP)
    const genericBpManifest: ManifestDoc = {
        ...manifest,
        entries: {
            ...manifest.entries,
            "items:/Lotus/Types/Recipes/Weapons/SentEntTonfaBlueprint": [
                manifest.entries["items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoBlueprint"][0],
                1,
            ],
        },
    };
    const t4 = auditManifestAndProvenanceRules(genericBpManifest, provenanceRecords, excludedIds, baselineEntries);
    if (!t4.some((f) => f.code === "GENERIC_BLUEPRINT_SUBSTITUTION")) {
        throw new Error("Self-test failed: Trap 4 (generic blueprint substitution) was not caught.");
    }

    // Trap 5: HTML error body served with HTTP 200
    const htmlErr = await decodeAndVerifyWebpBuffer(
        Buffer.from("<!DOCTYPE html><html><body>Rate limit exceeded</body></html>", "utf8"),
        "simulated-200-html.webp",
    );
    if (htmlErr?.code !== "HTML_OR_JSON_ERROR_PAYLOAD") {
        throw new Error("Self-test failed: Trap 5 (HTML error payload) was not caught.");
    }

    // Trap 6: Fully transparent 64x64 image
    const blankWebp = await sharp({
        create: { width: 64, height: 64, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
        .webp()
        .toBuffer();
    const blankErr = await decodeAndVerifyWebpBuffer(blankWebp, "simulated-blank.webp");
    if (blankErr?.code !== "BLANK_TRANSPARENT_IMAGE") {
        throw new Error("Self-test failed: Trap 6 (blank transparent image) was not caught.");
    }

    // Trap 7: Simulated new patch unseen entry missing from manifest
    const unseenBaseline = [...baselineEntries, { canonicalId: "items:/Lotus/Powersuits/FutureFrameU46/FutureFrame" }];
    const t7 = auditManifestAndProvenanceRules(manifest, provenanceRecords, excludedIds, unseenBaseline);
    if (!t7.some((f) => f.code === "MISSING_EXPECTED_ENTRY" && f.targetId === "items:/Lotus/Powersuits/FutureFrameU46/FutureFrame")) {
        throw new Error("Self-test failed: Trap 7 (unseen new-patch entry) was not caught.");
    }
}

async function main() {
    const manifestBytes = fs.readFileSync(MANIFEST_GZ);
    const meta = JSON.parse(fs.readFileSync(META_JSON, "utf8")) as { manifestSha256: string };
    const actualManifestSha = crypto.createHash("sha256").update(manifestBytes).digest("hex");
    if (actualManifestSha !== meta.manifestSha256) {
        throw new Error(`Manifest SHA-256 mismatch vs meta: ${actualManifestSha} !== ${meta.manifestSha256}`);
    }

    const manifest = JSON.parse(zlib.gunzipSync(manifestBytes).toString("utf8")) as ManifestDoc;
    const provDoc = JSON.parse(zlib.gunzipSync(fs.readFileSync(PROVENANCE_GZ)).toString("utf8")) as {
        provenanceRecords: Record<string, ProvenanceEntry>;
        excludedInternalIds: Array<{ cid: string }>;
    };
    const baselineDoc = JSON.parse(zlib.gunzipSync(fs.readFileSync(BASELINE_GZ)).toString("utf8")) as {
        entries: Array<{ canonicalId: string }>;
    };

    const ruleFailures = auditManifestAndProvenanceRules(
        manifest,
        provDoc.provenanceRecords,
        provDoc.excludedInternalIds,
        baselineDoc.entries,
    );
    if (ruleFailures.length > 0) {
        console.error("Rule failures:", ruleFailures.slice(0, 20));
        process.exitCode = 1;
        return;
    }

    // Verify all referenced files in public/media/v1 decode cleanly with visible pixels, and zero orphans exist
    const expectedFiles = new Set<string>();
    for (const token of manifest.assets) {
        const hasDetail = token.endsWith("+");
        const key = hasDetail ? token.slice(0, -1) : token;
        expectedFiles.add(`${key}.webp`);
        if (hasDetail) expectedFiles.add(`${key}@2x.webp`);
    }

    const diskFiles = fs.readdirSync(MEDIA_DIR);
    const diskSet = new Set(diskFiles);
    for (const fn of expectedFiles) {
        if (!diskSet.has(fn)) {
            throw new Error(`Missing expected WebP file in public/media/v1: ${fn}`);
        }
    }
    for (const fn of diskFiles) {
        if (!expectedFiles.has(fn)) {
            throw new Error(`Orphaned unreferenced file in public/media/v1: ${fn}`);
        }
    }

    const filesArr = [...expectedFiles];
    let cursor = 0;
    const decodeFailures: MediaAuditFailure[] = [];
    async function worker() {
        while (true) {
            const idx = cursor;
            cursor += 1;
            if (idx >= filesArr.length) return;
            const fn = filesArr[idx];
            const buf = fs.readFileSync(path.join(MEDIA_DIR, fn));
            const err = await decodeAndVerifyWebpBuffer(buf, fn);
            if (err) decodeFailures.push(err);
        }
    }
    await Promise.all(Array.from({ length: 32 }, () => worker()));
    if (decodeFailures.length > 0) {
        console.error("Asset decode failures:", decodeFailures.slice(0, 20));
        process.exitCode = 1;
        return;
    }

    if (fs.existsSync(LOCK_JSON)) {
        const lock = JSON.parse(fs.readFileSync(LOCK_JSON, "utf8")) as { fileCount: number; manifestSha256: string };
        if (lock.fileCount !== expectedFiles.size) {
            throw new Error(`pack-lock.v1.json fileCount (${lock.fileCount}) !== expectedFiles (${expectedFiles.size})`);
        }
        if (lock.manifestSha256 && lock.manifestSha256 !== actualManifestSha) {
            throw new Error(`pack-lock.v1.json manifestSha256 (${lock.manifestSha256}) !== actual (${actualManifestSha})`);
        }
    }

    await runNegativeControlSelfTests(manifest, provDoc.provenanceRecords, provDoc.excludedInternalIds, baselineDoc.entries);

    console.log(
        `Catalog media validation PASSED: ${Object.keys(manifest.entries).length} resolved entries, ${expectedFiles.size} decoded WebP files, 0 orphans, and 7 negative-control mutation traps verified.`,
    );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((err) => {
        console.error(err);
        process.exitCode = 1;
    });
}
