import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

import { FULL_CATALOG } from "../src/domain/catalog/loadFullCatalog";
import {
    buildCodexReleaseRegistry,
    matchesResolvedReleaseRange,
    resolveCodexReleaseFilter,
    searchCodexMajorFamilies,
    searchCodexReleases,
    type CodexReleaseRecord,
} from "../src/domain/codex/releaseVersion";
import { isInternalFarmingRecord, isMissionLaunchDescriptor } from "../src/domain/items/internalFarmingRecord";
import { getStandaloneCatalogRedirect } from "../src/domain/catalog/acquisitionEligibility";
import { isAdversaryBlueprintWrapperId } from "../src/domain/catalog/adversaryBlueprintWrappers";
import { isDeclaredQuarantinedHoldPath, isNonPlayableCatalogRecord } from "../src/domain/catalog/unreleasedCatalogRecords";
import { getResourceRewardInventoryId } from "../src/domain/catalog/resourceRewardRecords";
import { EXCLUDED_INVENTORY_PATHS } from "../src/pages/inventory/inventoryClassification";
import {
    classifyExclusionReason,
    generateCodexReleaseArtifacts,
    type CodexIndexEntry,
    type CodexProvenanceEntry,
} from "./generate/generateCodexReleaseIndex";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "..");

export interface CodexAuditFailure {
    code: string;
    message: string;
    remediation: string;
}

export const REQUIRED_PRIMARY_ASSERTIONS: ReadonlyArray<{
    cid: string;
    expectedName: string;
    expectedPrecision: CodexIndexEntry["prec"];
    expectedReleaseId: string | null;
    expectedMajor: number | null;
    reason: string;
}> = [
    {
        cid: "items:/Lotus/Powersuits/Inkblot/Inkblot",
        expectedName: "Follie",
        expectedPrecision: "exact",
        expectedReleaseId: "u42.0",
        expectedMajor: 42,
        reason: "Update 42.0: The Shadowgrapher launch Warframe",
    },
    {
        cid: "items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherResource",
        expectedName: "Atramentum",
        expectedPrecision: "exact",
        expectedReleaseId: "u42.0",
        expectedMajor: 42,
        reason: "Update 42.0 resource without upstream WFCD introduced metadata",
    },
    {
        cid: "items:/Lotus/Types/Items/MiscItems/FoilModUnlocker",
        expectedName: "Chromatic Atramentum",
        expectedPrecision: "exact",
        expectedReleaseId: "u42.0",
        expectedMajor: 42,
        reason: "Update 42.0 resource/unlocker",
    },
    {
        cid: "items:/Lotus/Upgrades/Skins/Scarves/ZorbaScarf",
        expectedName: "Aspirant Syandana",
        expectedPrecision: "exact",
        expectedReleaseId: "u42.0.5",
        expectedMajor: 42,
        reason: "Preloaded in 42.0.2; first public availability in Operation: Atramentum (Hotfix 42.0.5)",
    },
    {
        cid: "items:/Lotus/Upgrades/Skins/Sigils/EventSigilZorba",
        expectedName: "Aspirant Sigil",
        expectedPrecision: "exact",
        expectedReleaseId: "u42.0.5",
        expectedMajor: 42,
        reason: "Preloaded in 42.0.2; first public availability in Operation: Atramentum (Hotfix 42.0.5)",
    },
    {
        cid: "items:/Lotus/Powersuits/Werewolf/VorunaPrime",
        expectedName: "Voruna Prime",
        expectedPrecision: "exact",
        expectedReleaseId: "u42.0.6",
        expectedMajor: 42,
        reason: "Hotfix 42.0.6 Prime Access (distinct from 42.0.6.1 on same page)",
    },
    {
        cid: "items:/Lotus/Weapons/Tenno/LongGuns/PrimePerigale/PrimePerigaleSniper",
        expectedName: "Perigale Prime",
        expectedPrecision: "exact",
        expectedReleaseId: "u42.0.6",
        expectedMajor: 42,
        reason: "Hotfix 42.0.6 Prime weapon",
    },
    {
        cid: "items:/Lotus/Weapons/Tenno/Melee/Axe/PrimeVorunaAxeWeapon",
        expectedName: "Sarofang Prime",
        expectedPrecision: "exact",
        expectedReleaseId: "u42.0.6",
        expectedMajor: 42,
        reason: "Hotfix 42.0.6 Prime weapon",
    },
    {
        cid: "mods:/Lotus/Upgrades/Mods/Pistol/Event/Nightwave/NightwaveVeloxAugmentMod",
        expectedName: "Velox Conclusion",
        expectedPrecision: "exact",
        expectedReleaseId: "u42.0.6",
        expectedMajor: 42,
        reason: "Hotfix 42.0.6 Nightwave augment",
    },
    {
        cid: "mods:/Lotus/Upgrades/Mods/Melee/Event/Nightwave/NightwaveVenatoAugmentMod",
        expectedName: "Sentient Incision",
        expectedPrecision: "exact",
        expectedReleaseId: "u42.0.6",
        expectedMajor: 42,
        reason: "Hotfix 42.0.6 Nightwave augment",
    },
    {
        cid: "items:/Lotus/Types/Game/Projections/T4VoidProjectionVorunaPrimeCBronze",
        expectedName: "Axi C11 Intact",
        expectedPrecision: "exact",
        expectedReleaseId: "u42.0.6",
        expectedMajor: 42,
        reason: "Hotfix 42.0.6 Voruna Prime Relic",
    },
    {
        cid: "items:/Lotus/Upgrades/Skins/Effects/TennoCon2026Ephemera",
        expectedName: "Hunhullus Ephemera",
        expectedPrecision: "exact",
        expectedReleaseId: "u42.0.9",
        expectedMajor: 42,
        reason: "Preloaded in 42.0.8; first public sale on 2026-05-04 (Hotfix 42.0.9)",
    },
    {
        cid: "mods:/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingWeaponFireDamageModExpert",
        expectedName: "Primed Combustion Rounds",
        expectedPrecision: "exact",
        expectedReleaseId: "u42.0.11",
        expectedMajor: 42,
        reason: "Hotfix 42.0.11 Baro Primed Arch-gun mod",
    },
    {
        cid: "items:/Lotus/Upgrades/CosmeticEnhancers/Offensive/MaxEnergyForArmor",
        expectedName: "Arcane Battery",
        expectedPrecision: "exact",
        expectedReleaseId: "u36.0",
        expectedMajor: 36,
        reason: "Bug fix in 42.0.0 must never reset Update 36.0 introduction",
    },
    {
        cid: "items:/Lotus/Weapons/Syndicates/PerrinSequence/Melee/PSLecta",
        expectedName: "Secura Lecta",
        expectedPrecision: "exact",
        expectedReleaseId: "u19.tsg.2",
        expectedMajor: 19,
        reason: "Credit change in 42.0.10 must never reset The Silver Grove 2.0 introduction",
    },
    {
        cid: "items:/Lotus/Powersuits/Hoplite/StyanaxPrime",
        expectedName: "Styanax Prime",
        expectedPrecision: "exact",
        expectedReleaseId: "u43.0",
        expectedMajor: 43,
        reason: "Update 43.0 boundary check (outside Update 42)",
    },
    {
        cid: "items:/Lotus/Upgrades/CosmeticEnhancers/Utility/AbilityEfficiencyOnAbilityObjectCreation",
        expectedName: "Arcane Sculptor",
        expectedPrecision: "exact",
        expectedReleaseId: "u43.0",
        expectedMajor: 43,
        reason: "Update 43.0 Arcane (outside Update 42)",
    },
    {
        cid: "mods:/Lotus/Upgrades/Mods/Pistol/Event/Nightwave/NightwaveLasGooPistolAugmentMod",
        expectedName: "Prototype Shock Coils",
        expectedPrecision: "exact",
        expectedReleaseId: "u43.5",
        expectedMajor: 43,
        reason: "Named mid-cycle Update 43.5 belongs inside Update 43 family",
    },
    {
        cid: "items:/Lotus/Types/Items/Ships/NoraShip",
        expectedName: "Nightwave",
        expectedPrecision: "exact",
        expectedReleaseId: "u27.5",
        expectedMajor: 27,
        reason: "Returning Nightwave Landing Craft in 43.5 Cred Offerings keeps original Update 27.5 introduction",
    },
    {
        cid: "items:/Lotus/Types/Recipes/LandingCraftRecipes/NightwaveShip/NoraShipBlueprint",
        expectedName: "Nightwave Landing Craft Blueprint",
        expectedPrecision: "exact",
        expectedReleaseId: "u27.5",
        expectedMajor: 27,
        reason: "Returning Nightwave Landing Craft Blueprint keeps original Update 27.5 introduction",
    },
    {
        cid: "items:/Lotus/Types/Gameplay/Zariman/Resources/EntropicKuvaItem",
        expectedName: "Entropic Kuva",
        expectedPrecision: "exact",
        expectedReleaseId: "u44.0",
        expectedMajor: 44,
        reason: "Path namespace sits under Zariman, but Entropic Kuva launched in Update 44.0",
    },
    {
        cid: "mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponCritChanceSPMod",
        expectedName: "Galvanized Steel",
        expectedPrecision: "exact",
        expectedReleaseId: "u37.0",
        expectedMajor: 37,
        reason: "Update 37.0 Arbitrations melee Galvanized mod under /Expert/ must never be excluded as a training duplicate",
    },
    {
        cid: "mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponHeavyAttackEfficiencySPMod",
        expectedName: "Galvanized Reflex",
        expectedPrecision: "exact",
        expectedReleaseId: "u37.0",
        expectedMajor: 37,
        reason: "Update 37.0 Arbitrations melee Galvanized mod under /Expert/ must never be excluded as a training duplicate",
    },
    {
        cid: "mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponMeleeStatusChanceSPMod",
        expectedName: "Galvanized Elementalist",
        expectedPrecision: "exact",
        expectedReleaseId: "u37.0",
        expectedMajor: 37,
        reason: "Update 37.0 Arbitrations melee Galvanized mod under /Expert/ must never be excluded as a training duplicate",
    },
    {
        cid: "items:/Lotus/Types/Recipes/WarframeRecipes/ExcaliburBlueprint",
        expectedName: "Excalibur Blueprint",
        expectedPrecision: "exact",
        expectedReleaseId: "u0.0",
        expectedMajor: 0,
        reason: "Historical Vanilla blueprint must never be stamped Update 36.0 by ExportRecipes debut",
    },
    {
        cid: "items:/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalAmar",
        expectedName: "Crimson Archon Shard",
        expectedPrecision: "exact",
        expectedReleaseId: "u32.0",
        expectedMajor: 32,
        reason: "Base Archon Shards launched in Update 32.0: Veilbreaker",
    },
    {
        cid: "items:/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalGreen",
        expectedName: "Emerald Archon Shard",
        expectedPrecision: "exact",
        expectedReleaseId: "u35.0",
        expectedMajor: 35,
        reason: "Coalescent Archon Shards launched in Update 35.0: Whispers in the Walls",
    },
    {
        cid: "items:/Lotus/Powersuits/EntratiMech/NechroTech",
        expectedName: "Voidrig",
        expectedPrecision: "exact",
        expectedReleaseId: "u29.0",
        expectedMajor: 29,
        reason: "Voidrig Necramech launched in Update 29.0: Heart of Deimos under vehicles",
    },
    {
        cid: "items:/Lotus/Types/Gameplay/TauPerita/Resources/TauPeritaResourceRare",
        expectedName: "Anarch Inductor",
        expectedPrecision: "exact",
        expectedReleaseId: "u45.0",
        expectedMajor: 45,
        reason: "Update 45.0 launch resource must resolve to u45.0, not same-day fix-only Hotfix 45.0.1",
    },
    {
        cid: "items:/Lotus/Types/Items/Emotes/LNY2027RamEmote",
        expectedName: "Dancing Ram Emote",
        expectedPrecision: "unverified",
        expectedReleaseId: null,
        expectedMajor: null,
        reason: "Preloaded future seasonal LNY2027 item must remain unverified",
    },
];

function isRestrictedCodexPath(path: string): boolean {
    return isDeclaredQuarantinedHoldPath(path) || isNonPlayableCatalogRecord(path) || Boolean(getStandaloneCatalogRedirect(path));
}

export function auditCodexDataset(
    timeline: readonly CodexReleaseRecord[],
    entries: readonly CodexIndexEntry[],
): CodexAuditFailure[] {
    const failures: CodexAuditFailure[] = [];
    const registry = buildCodexReleaseRegistry(timeline);

    const entryByCid = new Map<string, CodexIndexEntry>();
    const entryByPath = new Map<string, CodexIndexEntry>();

    for (const e of entries) {
        if (isRestrictedCodexPath(e.path)) {
            failures.push({
                code: "NON_PLAYABLE_CODEX_LEAK",
                message: `Held, restricted or redirected record '${e.cid}' leaked into the playable Codex index.`,
                remediation: "Exclude the exact path from the playable index; keep its dossier available only under its eligibility restrictions.",
            });
        }
        if (entryByCid.has(e.cid)) {
            failures.push({
                code: "DUPLICATE_CID",
                message: `Duplicate canonical ID '${e.cid}' in Codex index.`,
                remediation: "Deduplicate canonical IDs in scripts/generate/generateCodexReleaseIndex.ts.",
            });
        }
        if (entryByPath.has(e.path)) {
            failures.push({
                code: "DUPLICATE_PATH",
                message: `Duplicate Lotus path '${e.path}' across '${entryByPath.get(e.path)!.cid}' and '${e.cid}'.`,
                remediation: "Keep items:<path> canonical for Arcanes/Items and mods:<path> canonical for Mods.",
            });
        }
        entryByCid.set(e.cid, e);
        entryByPath.set(e.path, e);
    }

    // Bidirectional reconciliation against Inventory displayable items
    for (const invCid of FULL_CATALOG.displayableInventoryItemIds) {
        const rec = FULL_CATALOG.recordsById[invCid];
        if (!rec || rec.displayAliasOf) continue;
        if (isRestrictedCodexPath(rec.path) || EXCLUDED_INVENTORY_PATHS.has(rec.path)) continue;
        if (isInternalFarmingRecord(invCid, rec.displayName) || isMissionLaunchDescriptor(invCid, rec.categories)) continue;
        if (isAdversaryBlueprintWrapperId(invCid) || getResourceRewardInventoryId(invCid)) continue;
        if (classifyExclusionReason(invCid, rec.path, rec.displayName, undefined, rec.categories)) continue;
        if (!entryByPath.has(rec.path)) {
            failures.push({
                code: "MISSING_INVENTORY_COLLECTIBLE",
                message: `Displayable Inventory item '${invCid}' (${rec.displayName}) is missing from Unified Codex.`,
                remediation: `Inspect classifyExclusionReason for '${rec.path}' in scripts/generate/generateCodexReleaseIndex.ts.`,
            });
        }
    }

    // Check all primary regression assertions
    for (const req of REQUIRED_PRIMARY_ASSERTIONS) {
        if (isRestrictedCodexPath(req.cid.slice(req.cid.indexOf(":") + 1))) continue;
        const actual = entryByCid.get(req.cid);
        if (!actual) {
            failures.push({
                code: "MISSING_REQUIRED_ENTITY",
                message: `Required regression entity '${req.cid}' (${req.expectedName}) is missing from Codex index.`,
                remediation: `Restore '${req.cid}' in generateCodexReleaseIndex.ts (${req.reason}).`,
            });
            continue;
        }
        if (actual.prec !== req.expectedPrecision || actual.relId !== req.expectedReleaseId || actual.major !== req.expectedMajor) {
            failures.push({
                code: "WRONG_RELEASE_CLASSIFICATION",
                message: `Entity '${req.cid}' (${actual.name}) classified as { prec: '${actual.prec}', relId: '${actual.relId}', major: ${actual.major} }, expected { prec: '${req.expectedPrecision}', relId: '${req.expectedReleaseId}', major: ${req.expectedMajor} } (${req.reason}).`,
                remediation: `Update exactPathOverrides in scripts/data/codex-releases/curated-historical-introductions.v1.json with primary patch-note/Wiki evidence.`,
            });
        }
    }

    // Chronological & range boundary checks
    const r4206 = registry.byId.get("u42.0.6");
    const r42061 = registry.byId.get("u42.0.6.1");
    const r4209 = registry.byId.get("u42.0.9");
    const r42010 = registry.byId.get("u42.0.10");
    if (!r4206 || !r42061 || r42061.chronologicalOrder <= r4206.chronologicalOrder) {
        failures.push({
            code: "BAD_HOTFIX_ORDER_42_0_6",
            message: "Hotfix 42.0.6.1 must strictly follow Hotfix 42.0.6.",
            remediation: "Check segments tuple sorting in releaseVersion.ts and generateCodexReleaseIndex.ts.",
        });
    }
    if (!r4209 || !r42010 || r42010.chronologicalOrder <= r4209.chronologicalOrder) {
        failures.push({
            code: "BAD_HOTFIX_ORDER_42_0_10",
            message: "Hotfix 42.0.10 must strictly follow Hotfix 42.0.9 (numeric tuple order, never string order).",
            remediation: "Use integer segment comparison in releaseVersion.ts.",
        });
    }

    const exact42061Range = resolveCodexReleaseFilter(registry, { mode: "exact", from: { kind: "release", value: "u42.0.6.1" } });
    const matches42061 = entries.filter((e) =>
        matchesResolvedReleaseRange(
            { precision: e.prec, releaseId: e.relId, majorFamily: e.major, minOrder: e.minOrd, maxOrder: e.maxOrd, releaseDate: e.relDate },
            exact42061Range,
        ),
    );
    if (matches42061.length !== 0) {
        failures.push({
            code: "FALSE_42_0_6_1_ADDITIONS",
            message: `Hotfix 42.0.6.1 was fix-only but matched ${matches42061.length} items.`,
            remediation: "Ensure 42.0.6 additions are assigned to u42.0.6 and not duplicated into u42.0.6.1.",
        });
    }

    // Search "4" and "4." must never match 14, 24, 34, or 40..49
    for (const q4 of ["4", "4.", "U4", "Update 4"]) {
        const famSearch4 = searchCodexMajorFamilies(registry, q4);
        if (famSearch4.length !== 1 || famSearch4[0]?.majorFamily !== 4) {
            failures.push({
                code: "SUBSTRING_RELEASE_SEARCH_LEAK",
                message: `Searching release families for '${q4}' matched [${famSearch4.map((f) => f.majorFamily).join(", ")}] instead of [4].`,
                remediation: "Fix numeric boundary matching in searchCodexMajorFamilies.",
            });
        }
        const relSearch4 = searchCodexReleases(registry, q4);
        if (relSearch4.some((r) => r.majorFamily !== 4)) {
            failures.push({
                code: "SUBSTRING_PATCH_SEARCH_LEAK",
                message: `Searching individual releases for '${q4}' leaked releases outside major family 4.`,
                remediation: "Fix numeric boundary matching in searchCodexReleases.",
            });
        }
    }

    // Data hygiene & unverified ceiling guards
    const bareBlueprints = entries.filter((e) => e.name.toLowerCase() === "blueprint");
    if (bareBlueprints.length > 0) {
        failures.push({
            code: "BARE_BLUEPRINT_NAMES",
            message: `Found ${bareBlueprints.length} bare 'Blueprint' entries without item context.`,
            remediation: "Qualify blueprint names via recipeOutputs or exclude dummy recipe templates.",
        });
    }
    const focusLeaks = entries.filter((e) => e.path.startsWith("/Lotus/Upgrades/Focus/"));
    if (focusLeaks.length > 0) {
        failures.push({
            code: "FOCUS_NODE_LEAK",
            message: `Found ${focusLeaks.length} Operator Focus tree nodes leaked into Codex.`,
            remediation: "Keep /Lotus/Upgrades/Focus/ excluded in classifyExclusionReason.",
        });
    }
    const unverifiedEntries = entries.filter((e) => e.prec === "unverified");
    if (unverifiedEntries.length > 10) {
        failures.push({
            code: "UNRESEARCHED_UNVERIFIED_SPIKE",
            message: `Found ${unverifiedEntries.length} unverified records (threshold <= 10): ${unverifiedEntries.slice(0, 5).map((e) => e.cid).join(", ")}.`,
            remediation: "Research newly discovered upstream items against DE patch notes / Warframe Wiki or mark genuinely unreleased TBA items explicitly.",
        });
    }

    return failures;
}

async function main(): Promise<void> {
    await generateCodexReleaseArtifacts({ checkOnly: true });

    const timeline = JSON.parse(
        fs.readFileSync(path.join(ROOT, "src/data/_generated/codex-release-timeline.v1.auto.json"), "utf8"),
    ) as CodexReleaseRecord[];
    const indexDoc = JSON.parse(
        gunzipSync(fs.readFileSync(path.join(ROOT, "public/data/codex-index.v1.auto.json.gz"))).toString("utf8"),
    ) as { entries: CodexIndexEntry[] };

    const failures = auditCodexDataset(timeline, indexDoc.entries);

    // Verify all 64 provenance shards exist and match content sha256 fingerprints
    const provByCid = new Map<string, CodexProvenanceEntry>();
    for (let b = 0; b < 64; b += 1) {
        const bucketPath = path.join(ROOT, "public/data/codex-provenance/v1", `bucket-${String(b).padStart(3, "0")}.json`);
        const bucket = JSON.parse(fs.readFileSync(bucketPath, "utf8")) as Record<string, CodexProvenanceEntry>;
        for (const [cid, prov] of Object.entries(bucket)) {
            provByCid.set(cid, prov);
            const expectedFp = createHash("sha256")
                .update(`${prov.cid}|${prov.precision}|${prov.releaseId ?? ""}|${prov.releaseDate ?? ""}|${prov.evidenceUrl}|${prov.derivation}`)
                .digest("hex")
                .slice(0, 16);
            if (prov.fingerprint !== expectedFp) {
                failures.push({
                    code: "STALE_PROVENANCE_FINGERPRINT",
                    message: `Provenance fingerprint drift for '${cid}': stored '${prov.fingerprint}', expected '${expectedFp}'.`,
                    remediation: "Run `npm run generate:codex-releases` to refresh provenance shards.",
                });
            }
        }
    }
    if (provByCid.size !== indexDoc.entries.length) {
        failures.push({
            code: "PROVENANCE_COUNT_MISMATCH",
            message: `Provenance shard count (${provByCid.size}) != Codex index count (${indexDoc.entries.length}).`,
            remediation: "Run `npm run generate:codex-releases` to synchronize provenance buckets.",
        });
    }
    if (failures.length > 0) {
        console.error(`Codex release audit FAILED (${failures.length} issue(s)):`);
        for (const f of failures) {
            console.error(`  [${f.code}] ${f.message}\n    Remediation: ${f.remediation}`);
        }
        process.exitCode = 1;
        return;
    }

    // Self-check mutation injections: verify missing-record and wrong-patch injections are caught!
    const missingMutated = indexDoc.entries.filter((e) => e.cid !== "items:/Lotus/Powersuits/Inkblot/Inkblot");
    const missingCheck = auditCodexDataset(timeline, missingMutated);
    if (!missingCheck.some((f) => f.code === "MISSING_INVENTORY_COLLECTIBLE" || f.code === "MISSING_REQUIRED_ENTITY")) {
        throw new Error("Self-check failed: auditCodexDataset did not catch injected missing record.");
    }

    const wrongPatchMutated = indexDoc.entries.map((e) =>
        e.cid === "items:/Lotus/Weapons/Syndicates/PerrinSequence/Melee/PSLecta"
            ? { ...e, relId: "u42.0.10", major: 42 }
            : e,
    );
    const wrongPatchCheck = auditCodexDataset(timeline, wrongPatchMutated);
    if (!wrongPatchCheck.some((f) => f.code === "WRONG_RELEASE_CLASSIFICATION")) {
        throw new Error("Self-check failed: auditCodexDataset did not catch injected wrong patch.");
    }

    console.log(
        `Codex release audit PASSED: ${timeline.length} ordered releases, ${indexDoc.entries.length} reconciled collectibles, ${REQUIRED_PRIMARY_ASSERTIONS.length} primary regression assertions, and 2 mutation-injection traps verified.`,
    );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((err) => {
        console.error(err);
        process.exitCode = 1;
    });
}
