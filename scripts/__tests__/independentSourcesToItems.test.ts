import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";

import {
    buildIndependentSourcesToItemsInventory,
    enumerateOfficialDropTableOccurrences,
    INDEPENDENT_INVENTORY_OUTPUT_PATH,
    INDEPENDENT_SUMMARY_OUTPUT_PATH,
    parseRewardQuantity,
    unwrapStoreItemPaths,
    type IndependentSourcesToItemsInventory,
} from "../buildIndependentSourcesToItemsInventory";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "../..");

describe("Independent Sources-to-Items Opportunity Inventory (Section 6.2)", () => {
    let inventory: IndependentSourcesToItemsInventory;

    beforeAll(() => {
        inventory = buildIndependentSourcesToItemsInventory(REPO_ROOT);
    }, 30_000);

    it("never imports or reads production acquisition routes, certifications, or review ledgers", () => {
        const scriptSource = readFileSync(
            path.join(REPO_ROOT, "scripts/buildIndependentSourcesToItemsInventory.ts"),
            "utf8",
        );
        expect(scriptSource).not.toContain("acquisition-routes.v2.auto.json");
        expect(scriptSource).not.toContain("acquisition-route-sources.v2.auto.json");
        expect(scriptSource).not.toContain("item-certifications.v1.json");
        expect(scriptSource).not.toContain("research-reviews.v1.json");
    });

    it("independently discovers Sedna Rathuum Nakki (0->10), Yam (10->15), Vodyanoi (15->25) KelaArenaToken payouts and Merrow 25 miscItemFee from ExportRegions.json", () => {
        const judgementPointsId = "items:/Lotus/Types/Items/MiscItems/KelaArenaToken";

        const regionRewards = inventory.occurrences.filter(
            (occ) =>
                occ.dataset === "public_export_regions" &&
                occ.section === "RegionMissionRewards" &&
                occ.canonicalId === judgementPointsId,
        );
        expect(regionRewards).toHaveLength(3);

        const byNodeTag = new Map(regionRewards.map((occ) => [occ.sourceId, occ]));

        // Nakki (SolNode190): 0 minimum balance -> 10 earned
        const nakki = byNodeTag.get("SolNode190");
        expect(nakki).toBeDefined();
        expect(nakki?.sourceLabel).toBe("Sedna / Nakki");
        expect(nakki?.resolutionStatus).toBe("resolved_exact");
        expect(nakki?.parsed.quantity).toBe(10);
        expect(nakki?.chance).toBe(1);
        expect(nakki?.entryFee).toEqual({
            itemPath: "/Lotus/Types/Items/MiscItems/KelaArenaToken",
            canonicalItemId: judgementPointsId,
            count: 0,
            consumed: false,
        });

        // Yam (SolNode199): 10 minimum non-consumed balance -> 15 earned
        const yam = byNodeTag.get("SolNode199");
        expect(yam).toBeDefined();
        expect(yam?.sourceLabel).toBe("Sedna / Yam");
        expect(yam?.resolutionStatus).toBe("resolved_exact");
        expect(yam?.parsed.quantity).toBe(15);
        expect(yam?.chance).toBe(1);
        expect(yam?.entryFee).toEqual({
            itemPath: "/Lotus/Types/Items/MiscItems/KelaArenaToken",
            canonicalItemId: judgementPointsId,
            count: 10,
            consumed: false,
        });

        // Vodyanoi (SolNode183): 15 minimum non-consumed balance -> 25 earned
        const vodyanoi = byNodeTag.get("SolNode183");
        expect(vodyanoi).toBeDefined();
        expect(vodyanoi?.sourceLabel).toBe("Sedna / Vodyanoi");
        expect(vodyanoi?.resolutionStatus).toBe("resolved_exact");
        expect(vodyanoi?.parsed.quantity).toBe(25);
        expect(vodyanoi?.chance).toBe(1);
        expect(vodyanoi?.entryFee).toEqual({
            itemPath: "/Lotus/Types/Items/MiscItems/KelaArenaToken",
            canonicalItemId: judgementPointsId,
            count: 15,
            consumed: false,
        });

        // Merrow (SolNode193): 25 KelaArenaToken miscItemFee assassination gate
        const merrowFee = inventory.occurrences.find(
            (occ) =>
                occ.dataset === "public_export_regions" &&
                occ.section === "RegionMiscItemFees" &&
                occ.sourceId === "SolNode193",
        );
        expect(merrowFee).toBeDefined();
        expect(merrowFee?.sourceLabel).toBe("Sedna / Merrow");
        expect(merrowFee?.canonicalId).toBe(judgementPointsId);
        expect(merrowFee?.chanceSemantics).toBe("entry_fee_gate");
        expect(merrowFee?.entryFee).toEqual({
            itemPath: "/Lotus/Types/Items/MiscItems/KelaArenaToken",
            canonicalItemId: judgementPointsId,
            count: 25,
            consumed: true,
        });
    });

    it("independently discovers Citrine's 4 blueprints on Mars/Tyana Pass Rotation C (8.62% / 5.65%) AND Otak's ExportSyndicates / vendor offers", () => {
        const expectedCitrineBps = [
            {
                id: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
                chance: 0.0862,
                belric: 500,
                rania: 500,
            },
            {
                id: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint",
                chance: 0.0565,
                belric: 350,
                rania: 350,
            },
            {
                id: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeHelmetBlueprint",
                chance: 0.0565,
                belric: 350,
                rania: 350,
            },
            {
                id: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeSystemsBlueprint",
                chance: 0.0565,
                belric: 300,
                rania: 350,
            },
        ] as const;

        const belricId = "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal";
        const raniaId = "items:/Lotus/Types/Items/MiscItems/LastWishItems/RedCrystal";

        let totalBelric = 0;
        let totalRania = 0;

        for (const expected of expectedCitrineBps) {
            // 1. Official DE Drop Tables: Mars / Tyana Pass Rotation C
            const tyanaHits = inventory.occurrences.filter(
                (occ) =>
                    occ.dataset === "official_drop_tables" &&
                    occ.section === "Missions" &&
                    occ.sourceId === "data:node/mars/tyana-pass" &&
                    occ.rotation === "C" &&
                    occ.canonicalId === expected.id,
            );
            expect(tyanaHits).toHaveLength(1);
            expect(tyanaHits[0]?.resolutionStatus).toBe("resolved_exact");
            expect(tyanaHits[0]?.chance).toBeCloseTo(expected.chance, 6);

            // 2. Otak's Unearth Citrine vendor exchange (Belric + Rania Crystal Fragments)
            const otakCitrineHits = inventory.occurrences.filter(
                (occ) =>
                    occ.dataset === "syndicate_vendor_catalog" &&
                    occ.section === "OtakCitrineExchange" &&
                    occ.sourceId === "data:vendor/deimos/otak" &&
                    occ.vendorSubId === "otak" &&
                    occ.canonicalId === expected.id,
            );
            expect(otakCitrineHits).toHaveLength(1);
            const costs = otakCitrineHits[0]?.costs ?? [];
            const belricCost = costs.find((c) => c.currencyOrItemId === belricId)?.amount ?? 0;
            const raniaCost = costs.find((c) => c.currencyOrItemId === raniaId)?.amount ?? 0;
            expect(belricCost).toBe(expected.belric);
            expect(raniaCost).toBe(expected.rania);
            totalBelric += belricCost;
            totalRania += raniaCost;
        }

        expect(totalBelric).toBe(1500);
        expect(totalRania).toBe(1550);

        // 3. Otak's ExportSyndicates (EntratiSyndicate) standing offers & SYNDICATE_VENDOR_CATALOG offerings
        const otakExportSyndicateFavours = inventory.occurrences.filter(
            (occ) =>
                occ.dataset === "public_export_syndicates" &&
                occ.section === "SyndicateFavours" &&
                occ.sourceId === "EntratiSyndicate" &&
                occ.vendorSubId === "otak",
        );
        expect(otakExportSyndicateFavours.length).toBeGreaterThanOrEqual(10);
        expect(
            otakExportSyndicateFavours.some(
                (occ) =>
                    occ.canonicalId ===
                        "items:/Lotus/Types/Recipes/DeimosRecipes/Prospecting/DeimosCommonGemACutBlueprint" &&
                    occ.standingCost === 1000 &&
                    occ.rankRequired === 0,
            ),
        ).toBe(true);

        const otakCatalogOfferings = inventory.occurrences.filter(
            (occ) =>
                occ.dataset === "syndicate_vendor_catalog" &&
                occ.section === "SyndicateVendorOfferings" &&
                occ.sourceId === "data:vendor/deimos/otak",
        );
        expect(otakCatalogOfferings.length).toBeGreaterThanOrEqual(10);
    });

    it("preserves exact slot multiplicity (slotCount >= 2) without collapsing identical-looking reward slots in official DE drop tables", () => {
        expect(inventory.summary.slotMultiplicity.multiSlotGroups).toBeGreaterThan(800);
        expect(inventory.summary.slotMultiplicity.multiSlotOccurrences).toBeGreaterThan(1800);

        // Real published item multi-slot example: Shell Rush on Mercury / Caduceus (2 distinct slots in same pool)
        const caduceusShellRush = inventory.occurrences.filter(
            (occ) =>
                occ.dataset === "official_drop_tables" &&
                occ.section === "Missions" &&
                occ.sourceId === "data:node/mercury/caduceus" &&
                occ.rawReward === "Shell Rush",
        );
        expect(caduceusShellRush).toHaveLength(2);
        expect(caduceusShellRush.map((s) => s.slotIndex)).toEqual([0, 1]);
        expect(caduceusShellRush.every((s) => s.slotCount === 2)).toBe(true);
        expect(caduceusShellRush[0]?.rowIndex).not.toBe(caduceusShellRush[1]?.rowIndex);

        // Real published cache Endo multi-slot example: 400 Endo on Mercury / Terminus (Caches) Rotation B (6 slots)
        const terminusEndoSlots = inventory.occurrences.filter(
            (occ) =>
                occ.dataset === "official_drop_tables" &&
                occ.section === "Missions" &&
                occ.sourceId === "data:node/mercury/terminus-caches" &&
                occ.rotation === "B" &&
                occ.rawReward === "400 Endo",
        );
        expect(terminusEndoSlots).toHaveLength(6);
        expect(terminusEndoSlots.map((s) => s.slotIndex)).toEqual([0, 1, 2, 3, 4, 5]);
        expect(terminusEndoSlots.every((s) => s.slotCount === 6 && s.parsed.quantity === 400)).toBe(true);
    });

    it("covers all required datasets, sections, relic refinement tiers, circuit tracks, parsing rules, and zero silent discards", () => {
        const { summary } = inventory;

        // Zero silent discards: statuses sum to exact totalOccurrences
        const statusSum =
            summary.countsByResolutionStatus.resolved_exact +
            summary.countsByResolutionStatus.resolved_multi_variant_explicit +
            summary.countsByResolutionStatus.ambiguous_candidates +
            summary.countsByResolutionStatus.unmatched_label;
        expect(statusSum).toBe(summary.totalOccurrences);

        // All 15+ official drop table sections are populated
        for (const officialSection of [
            "Missions",
            "Relics",
            "Keys",
            "Transient",
            "Sorties",
            "CetusBounties",
            "SolarisBounties",
            "DeimosBounties",
            "ZarimanBounties",
            "EntratiLabBounties",
            "HexBounties",
            "ModByAvatar",
            "BlueprintByAvatar",
            "ResourceByAvatar",
            "SigilByAvatar",
            "AdditionalItemByAvatar",
        ]) {
            expect(summary.countsBySection[officialSection], `Missing official section ${officialSection}`).toBeGreaterThan(
                0,
            );
        }

        // Enemy trigger chance vs conditional slot chance is separated and multiplied cleanly
        const enemyTriggerSample = inventory.occurrences.find(
            (occ) =>
                occ.dataset === "official_drop_tables" &&
                occ.section === "ModByAvatar" &&
                typeof occ.triggerChance === "number" &&
                occ.triggerChance < 1 &&
                typeof occ.chance === "number" &&
                occ.chance < 1,
        );
        expect(enemyTriggerSample).toBeDefined();
        expect(enemyTriggerSample?.chanceSemantics).toBe("enemy_trigger_x_conditional_slot");
        expect(enemyTriggerSample?.effectiveChance).toBeCloseTo(
            (enemyTriggerSample?.triggerChance ?? 0) * (enemyTriggerSample?.chance ?? 0),
            10,
        );

        // Relic manifests cover Void, Requiem, and Vanguard across Intact/Exceptional/Flawless/Radiant (25.33/11/2 .. 16.67/20/10)
        const vanguardIntact = inventory.occurrences.filter(
            (occ) =>
                occ.dataset === "public_export_relics" &&
                occ.sourceLabel === "Vanguard C1 Intact" &&
                occ.refinement === "intact",
        );
        expect(vanguardIntact).toHaveLength(6);
        expect(vanguardIntact.map((s) => s.chance).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([
            0.02, 0.11, 0.11, 0.2533, 0.2533, 0.2533,
        ]);

        const vanguardRadiant = inventory.occurrences.filter(
            (occ) =>
                occ.dataset === "public_export_relics" &&
                occ.sourceLabel === "Vanguard C1 Radiant" &&
                occ.refinement === "radiant",
        );
        expect(vanguardRadiant).toHaveLength(6);
        expect(vanguardRadiant.map((s) => s.chance).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([
            0.1, 0.1667, 0.1667, 0.1667, 0.2, 0.2,
        ]);

        // Wiki Circuit covers all 45 SP Incarnons and all 33 Normal Warframe tracks (33 * 5 = 165 occurrences)
        expect(summary.countsBySection.CircuitSteelPathIncarnons).toBe(45);
        expect(summary.countsBySection.CircuitNormalWarframes).toBe(165);
        const normalCircuitUnresolved = inventory.occurrences.filter(
            (occ) => occ.section === "CircuitNormalWarframes" && occ.resolutionStatus !== "resolved_exact",
        );
        expect(normalCircuitUnresolved).toHaveLength(0);

        // Quantity / StoreItems / annotation parsing helpers
        expect(parseRewardQuantity("50X Endo")).toEqual({ quantity: 50, baseLabel: "Endo" });
        expect(parseRewardQuantity("1,500 Credits Cache")).toEqual({ quantity: 1500, baseLabel: "Credits Cache" });
        expect(parseRewardQuantity("3X 1,500 Credits Cache")).toEqual({
            quantity: 4500,
            bundleMultiplier: 3,
            unitQuantity: 1500,
            baseLabel: "Credits Cache",
        });
        expect(parseRewardQuantity("Pyrotic Alloy Blueprint (x20)")).toEqual({
            quantity: 1,
            batchRecipeQuantity: 20,
            baseLabel: "Pyrotic Alloy Blueprint",
        });
        expect(parseRewardQuantity("Boot Trophy Blueprint (Hai-Luk)")).toEqual({
            quantity: 1,
            vendorAnnotation: "Hai-Luk",
            baseLabel: "Boot Trophy Blueprint (Hai-Luk)",
        });
        expect(unwrapStoreItemPaths("/Lotus/StoreItems/Types/Recipes/Weapons/GrenadeLauncherBlueprint").primaryUnwrapped).toBe(
            "/Lotus/Types/Recipes/Weapons/GrenadeLauncherBlueprint",
        );

        // Generated artifacts on disk match in-memory summary when present
        if (existsSync(INDEPENDENT_SUMMARY_OUTPUT_PATH) && existsSync(INDEPENDENT_INVENTORY_OUTPUT_PATH)) {
            const diskSummary = JSON.parse(readFileSync(INDEPENDENT_SUMMARY_OUTPUT_PATH, "utf8")) as {
                totalOccurrences: number;
            };
            const diskInv = JSON.parse(gunzipSync(readFileSync(INDEPENDENT_INVENTORY_OUTPUT_PATH)).toString("utf8")) as {
                occurrences: unknown[];
            };
            expect(diskSummary.totalOccurrences).toBe(summary.totalOccurrences);
            expect(diskInv.occurrences).toHaveLength(summary.totalOccurrences);
        }
    });

    it("never merges synthetic duplicate rows in enumerateOfficialDropTableOccurrences", () => {
        const fakeResolver = {
            catalog: {} as never,
            toCanonicalId: (id: string) => id,
            resolvePath: () => ({
                resolutionStatus: "resolved_exact" as const,
                canonicalId: "items:/Lotus/Test/Item",
                candidateIds: ["items:/Lotus/Test/Item"],
                resolutionNote: "test",
            }),
            resolveLabel: (label: string) => ({
                parsed: parseRewardQuantity(label),
                resolution: {
                    resolutionStatus: "resolved_exact" as const,
                    canonicalId: "items:/Lotus/Test/Item",
                    candidateIds: ["items:/Lotus/Test/Item"],
                    resolutionNote: "test",
                },
            }),
            recipeNumByCanonicalBpId: new Map(),
            syndicateSubVendorByPath: new Map(),
        };

        const occurrences = enumerateOfficialDropTableOccurrences({
            rows: [
                {
                    section: "Missions",
                    sourceId: "data:node/earth/everest",
                    label: "Vitality",
                    rotation: "A",
                    gameMode: "Excavation",
                    isEvent: false,
                    chance: 0.1,
                },
                {
                    section: "Missions",
                    sourceId: "data:node/earth/everest",
                    label: "Vitality",
                    rotation: "A",
                    gameMode: "Excavation",
                    isEvent: false,
                    chance: 0.1,
                },
            ],
            resolver: fakeResolver,
        });

        expect(occurrences).toHaveLength(2);
        expect(occurrences[0]?.slotIndex).toBe(0);
        expect(occurrences[1]?.slotIndex).toBe(1);
        expect(occurrences[0]?.slotCount).toBe(2);
        expect(occurrences[1]?.slotCount).toBe(2);
    });
});
