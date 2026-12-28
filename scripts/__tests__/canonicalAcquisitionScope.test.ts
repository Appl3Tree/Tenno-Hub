import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";

import {
    CANONICAL_ID_PREFIXES,
    SOURCE_FAMILIES,
    UI_SURFACES,
    buildAcquisitionScopeSummary,
    buildCanonicalAcquisitionScopeInventory,
    validateCanonicalAcquisitionScopeAccounting,
    type AcquisitionScopeSummary,
    type BaselineArchiveDoc,
    type CanonicalAcquisitionScopeInventory,
} from "../auditCanonicalAcquisitionScope";

const SCRIPT_TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_TEST_DIR, "../..");

describe("canonical acquisition scope inventory (Section 4)", () => {
    const inventory = buildCanonicalAcquisitionScopeInventory();
    const byId = new Map(inventory.canonicalEntries.map((entry) => [entry.canonicalId, entry]));

    it("does not read production acquisition-routes.v2 or acquisition-route-sources.v2 to filter scope", () => {
        const scriptSource = fs.readFileSync(
            path.join(ROOT, "scripts/auditCanonicalAcquisitionScope.ts"),
            "utf8",
        );
        expect(scriptSource).not.toMatch(/acquisition-routes\.v2\.auto\.json/);
        expect(scriptSource).not.toMatch(/acquisition-route-sources\.v2\.auto\.json/);
    });

    it("accounts for 100% of raw input IDs exactly once across canonicalEntries, aliases, and excludedInternal", () => {
        const report = validateCanonicalAcquisitionScopeAccounting(inventory);
        expect(report.unaccountedIds).toEqual([]);
        expect(report.duplicateIds).toEqual([]);
        expect(report.orphanOutputIds).toEqual([]);
        expect(report.brokenAliases).toEqual([]);
        expect(report.brokenRedirects).toEqual([]);
        expect(report.invalidPrefixes).toEqual([]);
        expect(report.missingExclusionEvidence).toEqual([]);

        const totalAccounted =
            inventory.canonicalEntries.length +
            Object.keys(inventory.aliases).length +
            inventory.excludedInternal.length;
        expect(totalAccounted).toBe(inventory.rawInputIds.length);
        expect(inventory.rawInputIds.length).toBeGreaterThan(30_000);
    });

    it("archives the exact weapon base with the pinned inheritance proof and keeps its playable child", () => {
        const base = "/Lotus/Weapons/Tenno/Akimbo/LotusAkimboOther";
        const entry = inventory.excludedInternal.find(({ id }) => id === `items:${base}`);
        expect(entry?.exclusionEvidence).toMatchObject({
            ruleId: "internal_engine_record",
            sourceProof: {
                locator: `ExportVirtuals.json#${base}`,
                excerpt: expect.stringContaining(`"parentName": "${base}"`),
                contentSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
            },
        });
        expect(byId.has(`items:${base}`)).toBe(false);
        expect(byId.get("items:/Lotus/Weapons/Tenno/ThrowingWeapons/TnOraxiaFlechette/TnOraxiaFlechette")?.displayName).toBe("Scyotid");
    });

    it("preserves separate acquisition_bearing identities for Citrine, Citrine Blueprint, and all three component pairs", () => {
        const expectedCitrineRecords: ReadonlyArray<readonly [string, string]> = [
            ["items:/Lotus/Powersuits/Geode/Geode", "Citrine"],
            ["items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint", "Citrine Blueprint"],
            ["items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisComponent", "Citrine Chassis"],
            ["items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint", "Citrine Chassis Blueprint"],
            ["items:/Lotus/Types/Recipes/WarframeRecipes/GeodeHelmetComponent", "Citrine Neuroptics"],
            ["items:/Lotus/Types/Recipes/WarframeRecipes/GeodeHelmetBlueprint", "Citrine Neuroptics Blueprint"],
            ["items:/Lotus/Types/Recipes/WarframeRecipes/GeodeSystemsComponent", "Citrine Systems"],
            ["items:/Lotus/Types/Recipes/WarframeRecipes/GeodeSystemsBlueprint", "Citrine Systems Blueprint"],
        ];

        const seenIds = new Set<string>();
        for (const [id, expectedName] of expectedCitrineRecords) {
            expect(seenIds.has(id)).toBe(false);
            seenIds.add(id);

            const rec = byId.get(id);
            expect(rec, `Missing canonical Citrine record ${id}`).toBeDefined();
            expect(rec!.displayName).toBe(expectedName);
            expect(rec!.scopeDecision).toBe("acquisition_bearing");
            expect(rec!.tradable).toBe("untradable");
            expect(rec!.wikiCandidateTitles).toContain("Citrine");
            expect(rec!.applicableSourceFamilies).toContain("missions");
            expect(rec!.applicableSourceFamilies).toContain("shops_vendors_syndicates");
        }

        // Verify Belric & Rania Crystal Fragments are also tracked as distinct acquisition_bearing entries
        expect(byId.get("items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal")?.scopeDecision).toBe(
            "acquisition_bearing",
        );
        expect(byId.get("items:/Lotus/Types/Items/MiscItems/LastWishItems/RedCrystal")?.scopeDecision).toBe(
            "acquisition_bearing",
        );
    });

    it("tracks Judgement Points as acquisition_bearing with currency:judgement-points as reverse alias", () => {
        const jp = byId.get("items:/Lotus/Types/Items/MiscItems/KelaArenaToken");
        expect(jp).toBeDefined();
        expect(jp!.displayName).toBe("Judgement Points");
        expect(jp!.scopeDecision).toBe("acquisition_bearing");
        expect(jp!.tradable).toBe("untradable");
        expect(jp!.aliasIds).toContain("currency:judgement-points");
        expect(jp!.aliases).toContain("currency:judgement-points");
        expect(jp!.wikiCandidateTitles).toContain("Judgement Points");
        expect(jp!.wikiCandidateTitles).toContain("Rathuum");
        expect(jp!.applicableSourceFamilies).toContain("missions");
        expect(jp!.uiSurfaces).toEqual(expect.arrayContaining(["codex", "inventory", "search", "dossier", "requirements"]));

        const aliasRec = inventory.aliases["currency:judgement-points"];
        expect(aliasRec).toBeDefined();
        expect(aliasRec!.canonicalId).toBe("items:/Lotus/Types/Items/MiscItems/KelaArenaToken");
    });

    it("redirects adversary blueprint wrappers, resource reward wrappers, and store wrappers with valid targets and explanations", () => {
        const wrappers = inventory.canonicalEntries.filter(
            (entry) => entry.scopeDecision === "redirected_wrapper",
        );
        expect(wrappers.length).toBeGreaterThanOrEqual(50);

        for (const wrapper of wrappers) {
            expect(wrapper.redirectTargetId).toBeTruthy();
            expect(wrapper.redirectExplanation?.trim().length).toBeGreaterThan(15);
            const target = byId.get(wrapper.redirectTargetId!);
            expect(target, `Redirect target missing for ${wrapper.canonicalId}`).toBeDefined();
            expect(target!.scopeDecision).not.toBe("redirected_wrapper");
        }

        // Spot-check adversary wrapper (Kuva Bramma) and resource reward wrapper (Salvage1000JunctionReward)
        const brammaWrapper = byId.get("items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaGrnBowBlueprint");
        expect(brammaWrapper?.scopeDecision).toBe("redirected_wrapper");
        expect(brammaWrapper?.redirectTargetId).toBe("items:/Lotus/Weapons/Grineer/Bows/GrnBow/GrnBowWeapon");

        const salvageWrapper = byId.get("items:/Lotus/Types/Items/MiscItems/Salvage1000JunctionReward");
        expect(salvageWrapper?.scopeDecision).toBe("redirected_wrapper");
        expect(salvageWrapper?.redirectTargetId).toBe("items:/Lotus/Types/Items/MiscItems/Salvage");
    });

    it("records reverse aliases for items:/mods: counterparts, data:relic/* source IDs, and Lith G12 pairs", () => {
        // Mod items: -> mods: counterpart
        const vitalityAlias = inventory.aliases["items:/Lotus/Upgrades/Mods/Warframe/AvatarHealthMaxMod"];
        expect(vitalityAlias?.canonicalId).toBe("mods:/Lotus/Upgrades/Mods/Warframe/AvatarHealthMaxMod");
        expect(byId.get("mods:/Lotus/Upgrades/Mods/Warframe/AvatarHealthMaxMod")?.aliasIds).toContain(
            "items:/Lotus/Upgrades/Mods/Warframe/AvatarHealthMaxMod",
        );

        // Base relic data:relic/* -> relic:*
        const relicAlias = inventory.aliases["data:relic/axi/a1"];
        expect(relicAlias?.canonicalId).toBe("relic:axi/a1");
        expect(byId.get("relic:axi/a1")?.aliasIds).toContain("data:relic/axi/a1");

        // Lith G12 alternate projection -> primary projection
        const lithG12Alias =
            inventory.aliases["items:/Lotus/Types/Game/Projections/T1VoidProjectionSevagothPrimeEBronze"];
        expect(lithG12Alias?.canonicalId).toBe(
            "items:/Lotus/Types/Game/Projections/T1VoidProjectionSevagothPrimeDBronze",
        );
    });

    it("covers all 15 canonical ID prefixes and populates valid source families, UI surfaces, and wiki titles on every entry", () => {
        const presentPrefixes = new Set(
            inventory.canonicalEntries.map((entry) => `${entry.canonicalId.split(":")[0]}:`),
        );
        for (const prefix of CANONICAL_ID_PREFIXES) {
            expect(presentPrefixes.has(prefix), `Missing canonical prefix ${prefix}`).toBe(true);
        }

        const validSurfaces = new Set<string>(UI_SURFACES);
        const validFamilies = new Set<string>(SOURCE_FAMILIES);
        for (const entry of inventory.canonicalEntries) {
            expect(entry.displayName.trim().length).toBeGreaterThan(0);
            expect(entry.gamePath.trim().length).toBeGreaterThan(0);
            expect(entry.wikiCandidateTitles.length).toBeGreaterThan(0);
            for (const surf of entry.uiSurfaces) {
                expect(validSurfaces.has(surf)).toBe(true);
            }
            for (const fam of entry.applicableSourceFamilies) {
                expect(validFamilies.has(fam)).toBe(true);
            }
            // Every inapplicable source family must carry an explicit defensible reason
            const applicableSet = new Set(entry.applicableSourceFamilies);
            for (const fam of SOURCE_FAMILIES) {
                if (!applicableSet.has(fam)) {
                    expect(
                        entry.inapplicableSourceFamilyReasons[fam]?.trim().length,
                        `Missing inapplicable reason for ${entry.canonicalId} family ${fam}`,
                    ).toBeGreaterThan(10);
                }
            }
        }
    });

    it("matches the checked-in gzipped inventory and summary artifacts deterministically", () => {
        const gzPath = path.join(
            ROOT,
            "scripts/data/acquisition-verification/canonical-entry-inventory.v1.json.gz",
        );
        const summaryPath = path.join(
            ROOT,
            "src/data/_generated/acquisition-scope-summary.v1.auto.json",
        );

        expect(fs.existsSync(gzPath)).toBe(true);
        expect(fs.existsSync(summaryPath)).toBe(true);

        const diskInventoryBytes = zlib.gunzipSync(fs.readFileSync(gzPath));
        const diskInventory = JSON.parse(diskInventoryBytes.toString("utf8")) as CanonicalAcquisitionScopeInventory;
        const diskSummary = JSON.parse(fs.readFileSync(summaryPath, "utf8")) as AcquisitionScopeSummary;

        const freshBytes = Buffer.from(`${JSON.stringify(inventory, null, 2)}\n`, "utf8");
        const freshSummary = buildAcquisitionScopeSummary(inventory, freshBytes);

        expect(diskSummary.accounting.unaccountedCount).toBe(0);
        expect(diskSummary.accounting.duplicateAccountingCount).toBe(0);
        expect(diskSummary.inventorySha256).toBe(freshSummary.inventorySha256);
        expect(diskInventory.canonicalEntries.length).toBe(inventory.canonicalEntries.length);
        expect(Object.keys(diskInventory.aliases).length).toBe(Object.keys(inventory.aliases).length);
        expect(diskInventory.excludedInternal.length).toBe(inventory.excludedInternal.length);
    });

    it("retains raw quarantined scans, indirect held-target agents, and held challenges when the media baseline omits runtime-filtered records", () => {
        const baselineSummary = JSON.parse(
            fs.readFileSync(path.join(ROOT, "docs/product/evidence/catalog-entry-inventory.baseline.json"), "utf8"),
        ) as { fullInventoryArchive: string };
        const fullBaseline = JSON.parse(
            zlib.gunzipSync(fs.readFileSync(path.join(ROOT, baselineSummary.fullInventoryArchive))).toString("utf8"),
        ) as BaselineArchiveDoc;
        const runtimeScans = JSON.parse(
            fs.readFileSync(path.join(ROOT, "src/data/_generated/codex-scan-identities.auto.json"), "utf8"),
        ) as Record<string, unknown>;
        const runtimeChallenges = JSON.parse(
            fs.readFileSync(path.join(ROOT, "src/data/_generated/challenges-lean.auto.json"), "utf8"),
        ) as Record<string, { uniqueName: string; name?: string; hidden?: boolean }>;
        const visibleChallenges = new Set(
            Object.values(runtimeChallenges)
                .filter((entry) => !entry.hidden && Boolean(entry.name))
                .map((entry) => entry.uniqueName),
        );

        const filteredBaseline: BaselineArchiveDoc = {
            ...fullBaseline,
            entries: fullBaseline.entries.filter((entry) => {
                if (entry.entityKind === "codex_scan") return entry.rawPathOrKey in runtimeScans;
                if (entry.entityKind === "challenge") return visibleChallenges.has(entry.rawPathOrKey);
                return true;
            }),
        };

        const requiredRetainedIds = [
            "scan:/Lotus/Types/Enemies/Corpus/Dropship/CorpusDropshipTurretAgent",
            "scan:/Lotus/Types/Enemies/Sentients/Clotholyst/SentientClotholystAgent",
            "scan:/Lotus/Types/Enemies/SpaceBattles/Sentient/SentientRamSledAgent",
            "challenge:/Lotus/Types/Challenges/DeathFromAbove",
            "challenge:/Lotus/Types/Challenges/DedicationToTheCause",
            "challenge:/Lotus/Types/Challenges/GunningForPromotion",
            "challenge:/Lotus/Types/Challenges/Mercenary",
            "challenge:/Lotus/Types/Challenges/NoBrainer",
            "challenge:/Lotus/Types/Challenges/SevenPrinciples",
            "challenge:/Lotus/Types/Challenges/StealthyHacking",
        ] as const;

        // Sanity-check that runtime files and filtered media baseline keep quarantined records off shipped surfaces.
        const filteredIds = new Set(filteredBaseline.entries.map((entry) => entry.canonicalId));
        expect(runtimeScans["/Lotus/Types/Enemies/Corpus/Dropship/CorpusDropshipTurretAgent"]).toBeUndefined();
        expect(visibleChallenges.has("/Lotus/Types/Challenges/DeathFromAbove")).toBe(false);
        for (const requiredId of requiredRetainedIds) {
            expect(filteredIds.has(requiredId), `Filtered baseline should omit ${requiredId}`).toBe(false);
        }

        const refreshed = buildCanonicalAcquisitionScopeInventory({ baselineArchiveOverride: filteredBaseline });
        const accounting = validateCanonicalAcquisitionScopeAccounting(refreshed);
        expect(accounting.unaccountedIds).toEqual([]);
        expect(accounting.duplicateIds).toEqual([]);
        expect(accounting.orphanOutputIds).toEqual([]);
        expect(accounting.brokenAliases).toEqual([]);
        expect(accounting.brokenRedirects).toEqual([]);
        expect(accounting.invalidPrefixes).toEqual([]);
        expect(accounting.missingExclusionEvidence).toEqual([]);

        const refreshedById = new Map(refreshed.canonicalEntries.map((entry) => [entry.canonicalId, entry]));
        for (const requiredId of requiredRetainedIds) {
            expect(refreshedById.get(requiredId), `Missing retained audit entry ${requiredId}`).toBeDefined();
            expect(refreshedById.get(requiredId)!.scopeDecision).toBe("acquisition_bearing");
        }
        expect(refreshed.canonicalEntries.length).toBe(inventory.canonicalEntries.length);
    });
});
