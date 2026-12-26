import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability, type FarmingRouteAccess } from "../../src/domain/items/routeAvailabilityClassification";
import {
    evaluateFarmingRouteAccess,
    evaluateScopedFarmingPrerequisites,
    formatItemBalanceGateId,
} from "../../src/domain/logic/sourcePrerequisiteAccess";
import { auditPlatinumMarket, readPinnedPlatinumPrices } from "../lib/auditPlatinumMarket";
import { auditRegionalResourceFacts, loadIndependentRegionalMissionPickups } from "../lib/auditRegionalResourceFacts";
import {
    auditCitrineBlueprints,
    BELRIC_CRYSTAL_ITEM_ID,
    CITRINE_DISAGREEMENT_REVIEW_DATE,
    CITRINE_FINISHED_ITEM_ID,
    CITRINE_STANDALONE_PLATINUM_COST,
    CITRINE_TOTAL_BELRIC_COST,
    CITRINE_TOTAL_RANIA_COST,
    citrineBlueprints,
    computeRemainingCitrineFragmentCosts,
    CRYSTAL_BASTION_COLLECTION_PLATINUM_COST,
    CRYSTAL_BASTION_COLLECTION_ROUTE_ID,
    RANIA_CRYSTAL_ITEM_ID,
    reconcileCitrineBlueprints,
    verifyCitrineAcquisitionCompleteness,
} from "../lib/citrineBlueprints";
import {
    auditIdentifiedModRewards,
    buildIdentifiedModReviews,
    reconcileIdentifiedModRewards,
} from "../lib/identifiedModRewards";
import {
    auditJudgementPointsAndMerrowRoutes,
    BANNED_EVIDENCE_URL_RE,
    buildJudgementPointsAndMerrowRoutes,
    isMerrowOrKelaRoute,
    JUDGEMENT_POINTS_ITEM_ID,
    MERROW_ENTRY_BALANCE,
    MERROW_NET_CONSUMED_POINTS,
    MERROW_NODE_ID,
    MERROW_STAGE_LABEL,
    RATHUUM_ARENA_SPECS,
    reconcileMerrowJudgementPointGates,
    verifyJudgementPointsCompleteness,
} from "../lib/judgementPointsAcquisition";
import type { OfficialRow } from "../lib/officialDropTables";
import pools from "../data/region-resource-pools.v1.json";
import {
    auditRegionalBossResourceRoutes,
    buildRegionalBossResourceRoutes,
} from "../lib/regionalBossResourceRoutes";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "../..");

const parsedShippedDataset: { acquisitionRoutes: AcquisitionRoute[] } = JSON.parse(
    zlib.gunzipSync(fs.readFileSync(path.join(REPO_ROOT, "public/data/acquisition-routes.v2.auto.json.gz"))).toString("utf8"),
);
const shippedRoutes = parsedShippedDataset.acquisitionRoutes;

const officialSnapshot = JSON.parse(
    zlib.gunzipSync(fs.readFileSync(path.join(REPO_ROOT, "scripts/data/official-drop-rows.v1.json.gz"))).toString("utf8"),
) as {
    rows: OfficialRow[];
    sha256: string;
};

const exportRegionsBytes = fs.readFileSync(
    path.join(REPO_ROOT, "external/warframe-public-export-plus/raw/ExportRegions.json"),
);
const exportRecipesBytes = fs.readFileSync(
    path.join(REPO_ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json"),
);
const allItemsBytes = fs.readFileSync(path.join(REPO_ROOT, "external/warframe-items/raw/All.json"));
const platinumCrosswalk = fs.readFileSync(path.join(REPO_ROOT, "scripts/data/acquisition-overhaul/platinum-market-crosswalk.v1.auto.json"));
const platinumPrices = readPinnedPlatinumPrices(
    fs.readFileSync(path.join(REPO_ROOT, "external/warframe-public-export-plus/raw/ExportWeapons.json")),
    fs.readFileSync(path.join(REPO_ROOT, "external/warframe-public-export-plus/raw/ExportWarframes.json")),
);

const regionalCatalog = Object.fromEntries(
    Object.values(pools.ids).map((lotusSuffix) => [`items:/Lotus/Types/${lotusSuffix}`, {}]),
);

const TRACKED_TEST_GATES = new Set<string>([
    PR.JUNCTION_SEDNA_ERIS,
    PR.HEART_OF_DEIMOS,
    PR.ACTIVITY_STEEL_PATH,
    PR.ACTIVITY_CIRCUIT,
]);

describe("Section 3A: Judgement Points Rathuum arenas and Merrow Kela De Thaym reconciliation", () => {
    const freshBossRoutes = buildRegionalBossResourceRoutes(officialSnapshot.rows, regionalCatalog).routes;
    const baselineWithUpdatedBosses = [
        ...shippedRoutes.filter((r) => !r.id.startsWith("route:regional-boss-resource/")),
        ...freshBossRoutes,
    ];
    const reconciledRathuumSet = buildJudgementPointsAndMerrowRoutes(
        baselineWithUpdatedBosses,
        exportRegionsBytes,
        officialSnapshot.sha256,
    );

    it("emits 3 distinct guaranteed Rathuum arena routes (0->10, 10->15, 15->25) verified across all 3 online sources and ExportRegions", () => {
        const arenaOnly = buildJudgementPointsAndMerrowRoutes(exportRegionsBytes, officialSnapshot.sha256);
        expect(arenaOnly).toHaveLength(3);

        const jpRoutes = reconciledRathuumSet.filter((r) => r.rewardItemId === JUDGEMENT_POINTS_ITEM_ID);
        expect(jpRoutes).toHaveLength(3);

        const nakki = jpRoutes.find((r) => r.sourceId === "data:node/sedna/nakki")!;
        const yam = jpRoutes.find((r) => r.sourceId === "data:node/sedna/yam")!;
        const vodyanoi = jpRoutes.find((r) => r.sourceId === "data:node/sedna/vodyanoi")!;

        expect(nakki).toMatchObject({
            sourceKind: "mission",
            quantityMin: 10,
            quantityMax: 10,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "node", id: PR.JUNCTION_SEDNA_ERIS }],
        });

        expect(yam).toMatchObject({
            sourceKind: "mission",
            quantityMin: 15,
            quantityMax: 15,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [
                { kind: "node", id: PR.JUNCTION_SEDNA_ERIS },
                { kind: "item-balance", id: JUDGEMENT_POINTS_ITEM_ID, minimum: 10 },
            ],
        });

        expect(vodyanoi).toMatchObject({
            sourceKind: "mission",
            quantityMin: 25,
            quantityMax: 25,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [
                { kind: "node", id: PR.JUNCTION_SEDNA_ERIS },
                { kind: "item-balance", id: JUDGEMENT_POINTS_ITEM_ID, minimum: 15 },
            ],
        });

        for (const route of [nakki, yam, vodyanoi]) {
            expect(classifyRouteAvailability(route)).toBe("permanent");
            const authorities = new Set(route.evidence.map((e) => e.authorityLabel));
            expect(authorities.has("DE Public Export")).toBe(true);
            expect(authorities.has("Warframe Wiki")).toBe(true);
            expect(authorities.has("Fandom archive")).toBe(true);
            expect(authorities.has("Update notes")).toBe(true);
            expect(authorities.has("DE drop table")).toBe(true);
            for (const ev of route.evidence) {
                expect(ev.sourceRevision).toBeTruthy();
                expect(ev.retrievedAt).toBeTruthy();
                expect(ev.locator).toBeTruthy();
                if (ev.sourceUrl) {
                    expect(BANNED_EVIDENCE_URL_RE.test(ev.sourceUrl)).toBe(false);
                }
            }
        }
    });

    it("evaluates starting balances 0, 9, 10, 14, 15, 24, 25 and unavailable profile state without circular dependency", () => {
        const jpRoutes = reconciledRathuumSet.filter((r) => r.rewardItemId === JUDGEMENT_POINTS_ITEM_ID);
        const merrowSaryn = reconciledRathuumSet.find(
            (r) =>
                r.sourceId === MERROW_NODE_ID &&
                r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/SarynSystemsBlueprint",
        )!;

        const toAccessRow = (route: AcquisitionRoute): FarmingRouteAccess => ({
            sourceId: route.sourceId,
            availability: classifyRouteAvailability(route),
            prerequisitesDisposition: route.prerequisitesDisposition,
            prerequisites: route.prerequisites,
        });

        const nakkiRow = toAccessRow(jpRoutes.find((r) => r.sourceId === "data:node/sedna/nakki")!);
        const yamRow = toAccessRow(jpRoutes.find((r) => r.sourceId === "data:node/sedna/yam")!);
        const vodyanoiRow = toAccessRow(jpRoutes.find((r) => r.sourceId === "data:node/sedna/vodyanoi")!);
        const merrowRow = toAccessRow(merrowSaryn);
        const sednaUnlocked = { [PR.JUNCTION_SEDNA_ERIS]: true };

        const expectations: Array<{
            balance: number;
            nakki: "available" | "progression-locked";
            yam: "available" | "progression-locked";
            vodyanoi: "available" | "progression-locked";
            merrow: "available" | "progression-locked";
        }> = [
            { balance: 0, nakki: "available", yam: "progression-locked", vodyanoi: "progression-locked", merrow: "progression-locked" },
            { balance: 9, nakki: "available", yam: "progression-locked", vodyanoi: "progression-locked", merrow: "progression-locked" },
            { balance: 10, nakki: "available", yam: "available", vodyanoi: "progression-locked", merrow: "progression-locked" },
            { balance: 14, nakki: "available", yam: "available", vodyanoi: "progression-locked", merrow: "progression-locked" },
            { balance: 15, nakki: "available", yam: "available", vodyanoi: "available", merrow: "progression-locked" },
            { balance: 24, nakki: "available", yam: "available", vodyanoi: "available", merrow: "progression-locked" },
            { balance: 25, nakki: "available", yam: "available", vodyanoi: "available", merrow: "available" },
        ];

        for (const tc of expectations) {
            const inv = {
                inventoryCounts: { [JUDGEMENT_POINTS_ITEM_ID]: tc.balance },
                hasInventorySnapshot: true,
            };
            const nakkiEval = evaluateFarmingRouteAccess([], [nakkiRow], sednaUnlocked, TRACKED_TEST_GATES, inv);
            const yamEval = evaluateFarmingRouteAccess([], [yamRow], sednaUnlocked, TRACKED_TEST_GATES, inv);
            const vodyanoiEval = evaluateFarmingRouteAccess([], [vodyanoiRow], sednaUnlocked, TRACKED_TEST_GATES, inv);
            const merrowEval = evaluateFarmingRouteAccess([], [merrowRow], sednaUnlocked, TRACKED_TEST_GATES, inv);

            expect(nakkiEval.state).toBe(tc.nakki);
            expect(yamEval.state).toBe(tc.yam);
            expect(vodyanoiEval.state).toBe(tc.vodyanoi);
            expect(merrowEval.state).toBe(tc.merrow);

            if (tc.merrow === "progression-locked") {
                expect(merrowEval.missing).toContain(formatItemBalanceGateId(JUDGEMENT_POINTS_ITEM_ID, 25));
                expect(
                    merrowEval.explanations?.[formatItemBalanceGateId(JUDGEMENT_POINTS_ITEM_ID, 25)],
                ).toBe(`Requires at least 25 held (you have ${tc.balance}; not consumed)`);
            }

            // Overall Judgement Points item access is NEVER locked at any balance >= 0 once Sedna is unlocked (Nakki OR-branch)
            const overallJp = evaluateScopedFarmingPrerequisites(
                [nakkiRow, yamRow, vodyanoiRow],
                sednaUnlocked,
                TRACKED_TEST_GATES,
                inv,
            );
            expect(overallJp.locked).toBe(false);
            expect(overallJp.completeAccessible).toBe(true);
        }

        // Profile whose inventory balance is unavailable (signed out / no snapshot)
        const unknownProfileInv = { hasInventorySnapshot: false };
        expect(
            evaluateFarmingRouteAccess([], [nakkiRow], sednaUnlocked, TRACKED_TEST_GATES, unknownProfileInv).state,
        ).toBe("available");
        const yamUnknown = evaluateFarmingRouteAccess([], [yamRow], sednaUnlocked, TRACKED_TEST_GATES, unknownProfileInv);
        const vodyanoiUnknown = evaluateFarmingRouteAccess(
            [],
            [vodyanoiRow],
            sednaUnlocked,
            TRACKED_TEST_GATES,
            unknownProfileInv,
        );
        const merrowUnknown = evaluateFarmingRouteAccess(
            [],
            [merrowRow],
            sednaUnlocked,
            TRACKED_TEST_GATES,
            unknownProfileInv,
        );
        expect(yamUnknown.state).toBe("unknown");
        expect(yamUnknown.unconfirmed).toContain(formatItemBalanceGateId(JUDGEMENT_POINTS_ITEM_ID, 10));
        expect(vodyanoiUnknown.state).toBe("unknown");
        expect(vodyanoiUnknown.unconfirmed).toContain(formatItemBalanceGateId(JUDGEMENT_POINTS_ITEM_ID, 15));
        expect(merrowUnknown.state).toBe("unknown");
        expect(merrowUnknown.unconfirmed).toContain(formatItemBalanceGateId(JUDGEMENT_POINTS_ITEM_ID, 25));
    });

    it("reconciles every Merrow / Kela De Thaym route (Saryn parts, Twin Kohmak, Kela Sigil, 9 mods, regional resources) to 25 held / 12 consumed", () => {
        expect(() =>
            auditJudgementPointsAndMerrowRoutes(reconciledRathuumSet, exportRegionsBytes, officialSnapshot.sha256),
        ).not.toThrow();
        expect(() =>
            auditRegionalBossResourceRoutes(reconciledRathuumSet, officialSnapshot.rows, regionalCatalog),
        ).not.toThrow();
        expect(() => auditRegionalResourceFacts(reconciledRathuumSet, { independentPickups: loadIndependentRegionalMissionPickups() })).not.toThrow();

        const merrowAndKela = reconciledRathuumSet.filter(isMerrowOrKelaRoute);
        const merrowPickups = merrowAndKela.filter(r => r.sourceId === MERROW_NODE_ID && r.chance.kind === "conditional");
        // These are ground pickups, distinct from Kela's own published resource drops.
        expect(merrowPickups.map(r => r.rewardItemId).sort()).toEqual([
            "items:/Lotus/Types/Items/MiscItems/AlloyPlate",
            "items:/Lotus/Types/Items/MiscItems/Rubedo",
            "items:/Lotus/Types/Items/MiscItems/Salvage",
            "items:/Lotus/Types/Items/Research/ChemFragment",
        ]);
        // 3 Saryn parts + 4 Merrow pickups + Twin Kohmak BP + Kela Sigil + 9 Kela mods + 5 Kela boss resources = 23 routes.
        expect(merrowAndKela.length).toBeGreaterThanOrEqual(23);

        const sarynParts = merrowAndKela.filter((r) => r.rewardItemId.includes("Saryn"));
        const twinKohmak = merrowAndKela.filter(
            (r) => r.rewardItemId === "items:/Lotus/Types/Recipes/Weapons/TwinKohmakBlueprint",
        );
        const kelaMods = merrowAndKela.filter((r) => r.sourceId === "data:enemymod/kela-de-thaym");
        const kelaBossResources = merrowAndKela.filter((r) => r.sourceId === "data:resourcebyavatar/kela-de-thaym");

        expect(sarynParts).toHaveLength(3);
        expect(twinKohmak).toHaveLength(1);
        expect(kelaMods).toHaveLength(9);
        expect(kelaBossResources).toHaveLength(5);

        for (const route of merrowAndKela) {
            expect(route.context.nodeId).toBe(MERROW_NODE_ID);
            expect(route.context.stageLabel).toBe(MERROW_STAGE_LABEL);
            expect(route.inputDisposition).toBe("known");
            expect(route.inputs).toEqual([{ itemId: JUDGEMENT_POINTS_ITEM_ID, count: MERROW_NET_CONSUMED_POINTS }]);
            expect(route.costs).toEqual([]);
            expect(route.prerequisites).toContainEqual({ kind: "node", id: PR.JUNCTION_SEDNA_ERIS });
            expect(route.prerequisites).toContainEqual({
                kind: "item-balance",
                id: JUDGEMENT_POINTS_ITEM_ID,
                minimum: MERROW_ENTRY_BALANCE,
            });
            for (const ev of route.evidence) {
                if (ev.sourceUrl) {
                    expect(BANNED_EVIDENCE_URL_RE.test(ev.sourceUrl)).toBe(false);
                }
            }
        }
    });
});

describe("Section 3B: Citrine blueprints, DE vs Wiki odds disagreements, Otak exchange, Market + Crystal Bastion Collection, and Crystal Fragments", () => {
    // Strip pre-existing tyana-fragment and arcane-steadfast/otak routes so reconcileIdentifiedModRewards runs cleanly from raw inputs
    const baseWithoutCuratedTyana = shippedRoutes.filter(
        (r) => !r.id.startsWith("route:tyana-fragment/") && r.id !== "route:arcane-steadfast/otak",
    );
    const withIdentifiedAndFragments = reconcileIdentifiedModRewards(baseWithoutCuratedTyana, officialSnapshot.rows);
    const reconciledCitrineRoutes = reconcileCitrineBlueprints(
        withIdentifiedAndFragments,
        exportRecipesBytes,
        officialSnapshot.rows,
        officialSnapshot.sha256,
    );

    it("verifies all 4 Citrine blueprints with 8.62%/5.65% DE odds, explicit 9.30%/6.10% disagreements, Otak 1,500/1,550 costs, and zero banned URLs", () => {
        expect(() =>
            auditCitrineBlueprints(
                reconciledCitrineRoutes,
                exportRecipesBytes,
                officialSnapshot.rows,
                officialSnapshot.sha256,
            ),
        ).not.toThrow();

        let sumBelric = 0;
        let sumRania = 0;

        for (const entry of citrineBlueprints) {
            const bpId = `items:/Lotus/Types/Recipes/WarframeRecipes/${entry.stem}Blueprint`;
            const bpRoutes = reconciledCitrineRoutes.filter((r) => r.rewardItemId === bpId);
            expect(bpRoutes).toHaveLength(2);
            expect(bpRoutes.every((r) => classifyRouteAvailability(r) === "permanent")).toBe(true);

            const tyana = bpRoutes.find((r) => r.sourceId === "data:node/mars/tyana-pass")!;
            expect(tyana.chance).toEqual({ kind: "known", value: entry.chance, semantics: "table-slot" });
            expect(tyana.disagreements).toHaveLength(1);
            expect(tyana.disagreements?.[0]).toMatchObject({
                field: "chance.value",
                acceptedValue: entry.acceptedOdds,
                acceptedAuthority: "Digital Extremes Official PC Drop Tables (16 December, 2026)",
                competingValue: entry.competingWikiOdds,
                competingSources: [
                    "Warframe Wiki (Citrine / Mirror Defense)",
                    "Warframe Fandom Wiki (Citrine)",
                ],
                reviewedDate: CITRINE_DISAGREEMENT_REVIEW_DATE,
            });
            expect(tyana.disagreements?.[0]?.rationale).toContain("7.32%");

            const tyanaAuthorities = new Set(tyana.evidence.map((e) => e.authorityLabel));
            expect(tyanaAuthorities.has("DE drop table")).toBe(true);
            expect(tyanaAuthorities.has("Update notes")).toBe(true);
            expect(tyanaAuthorities.has("Warframe Wiki")).toBe(true);
            expect(tyanaAuthorities.has("Fandom archive")).toBe(true);

            const otak = bpRoutes.find((r) => r.sourceId === "data:vendor/deimos/otak")!;
            expect(otak.context.variant).toBe("Unearth Citrine");
            expect(otak.costs).toEqual([
                { currencyId: BELRIC_CRYSTAL_ITEM_ID, amount: entry.belric },
                { currencyId: RANIA_CRYSTAL_ITEM_ID, amount: entry.rania },
            ]);
            sumBelric += entry.belric;
            sumRania += entry.rania;

            const otakAuthorities = new Set(otak.evidence.map((e) => e.authorityLabel));
            expect(otakAuthorities.has("Update notes")).toBe(true);
            expect(otakAuthorities.has("Warframe Wiki")).toBe(true);
            expect(otakAuthorities.has("Fandom archive")).toBe(true);

            for (const route of [tyana, otak]) {
                if (route.rewardAlias.evidence.sourceUrl) {
                    expect(BANNED_EVIDENCE_URL_RE.test(route.rewardAlias.evidence.sourceUrl)).toBe(false);
                }
                for (const ev of route.evidence) {
                    if (ev.sourceUrl) {
                        expect(BANNED_EVIDENCE_URL_RE.test(ev.sourceUrl)).toBe(false);
                    }
                }
            }
        }

        expect(sumBelric).toBe(CITRINE_TOTAL_BELRIC_COST);
        expect(sumRania).toBe(CITRINE_TOTAL_RANIA_COST);
    });

    it("reduces remaining Belric/Rania fragment requirements accurately under partial blueprint, crafted component, fragment, and Warframe ownership", () => {
        expect(computeRemainingCitrineFragmentCosts({})).toEqual({
            belric: 1500,
            rania: 1550,
            netBelric: 1500,
            netRania: 1550,
            missingBlueprints: [
                "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
                "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint",
                "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeHelmetBlueprint",
                "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeSystemsBlueprint",
            ],
        });

        // Player earned main blueprint (500/500) + Systems blueprint (300/350) from Rotation C and holds 200 Belric + 150 Rania
        expect(
            computeRemainingCitrineFragmentCosts({
                "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint": 1,
                "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeSystemsBlueprint": 1,
                [BELRIC_CRYSTAL_ITEM_ID]: 200,
                [RANIA_CRYSTAL_ITEM_ID]: 150,
            }),
        ).toEqual({
            belric: 700,
            rania: 700,
            netBelric: 500,
            netRania: 550,
            missingBlueprints: [
                "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint",
                "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeHelmetBlueprint",
            ],
        });

        // Player already crafted Citrine Chassis component (350/350) and owns Citrine Neuroptics Blueprint (350/350)
        expect(
            computeRemainingCitrineFragmentCosts({
                "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisComponent": 1,
                "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeHelmetBlueprint": 1,
            }),
        ).toEqual({
            belric: 800,
            rania: 850,
            netBelric: 800,
            netRania: 850,
            missingBlueprints: [
                "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
                "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeSystemsBlueprint",
            ],
        });

        // Player already owns finished Citrine Warframe
        expect(
            computeRemainingCitrineFragmentCosts({
                [CITRINE_FINISHED_ITEM_ID]: 1,
            }),
        ).toEqual({
            belric: 0,
            rania: 0,
            netBelric: 0,
            netRania: 0,
            missingBlueprints: [],
        });
    });

    it("emits both standalone 325 Platinum Market offer and 740 Platinum Crystal Bastion Collection paid Market bundle on finished Citrine while preserving Platinum Market crosswalk invariants", () => {
        const finishedRoutes = reconciledCitrineRoutes.filter((r) => r.rewardItemId === CITRINE_FINISHED_ITEM_ID);
        expect(finishedRoutes).toHaveLength(2);
        expect(finishedRoutes.every((r) => classifyRouteAvailability(r) === "permanent")).toBe(true);

        const standalone = finishedRoutes.find((r) => r.id !== CRYSTAL_BASTION_COLLECTION_ROUTE_ID)!;
        const bundle = finishedRoutes.find((r) => r.id === CRYSTAL_BASTION_COLLECTION_ROUTE_ID)!;

        expect(standalone.sourceId).toBe("data:market/platinum");
        expect(standalone.costs).toEqual([{ currencyId: "currency:platinum", amount: CITRINE_STANDALONE_PLATINUM_COST }]);

        expect(bundle.sourceId).toBe("data:market/platinum");
        expect(bundle.costs).toEqual([
            { currencyId: "currency:platinum", amount: CRYSTAL_BASTION_COLLECTION_PLATINUM_COST },
        ]);
        expect(bundle.context.variant).toContain("Crystal Bastion Collection");
        expect(bundle.context.variant?.toLowerCase()).toContain("paid market bundle");

        const bundleAuthorities = new Set(bundle.evidence.map((e) => e.authorityLabel));
        expect(bundleAuthorities.has("Update notes")).toBe(true);
        expect(bundleAuthorities.has("Warframe Wiki")).toBe(true);
        expect(bundleAuthorities.has("Fandom archive")).toBe(true);

        // Verify global Platinum Market audit remains 100% intact
        expect(() => auditPlatinumMarket(reconciledCitrineRoutes, allItemsBytes, platinumCrosswalk, platinumPrices)).not.toThrow();
    });

    it("verifies Belric and Rania Crystal Fragment Normal vs Steel Path rotation (10/15) and Citrine's Remnants (5/7) routes with all 3 online sources", () => {
        expect(() => auditIdentifiedModRewards(reconciledCitrineRoutes, officialSnapshot.rows)).not.toThrow();
        expect(buildIdentifiedModReviews(reconciledCitrineRoutes)).toHaveLength(15);

        for (const fragmentId of [BELRIC_CRYSTAL_ITEM_ID, RANIA_CRYSTAL_ITEM_ID]) {
            const fragRoutes = reconciledCitrineRoutes.filter(
                (r) => r.rewardItemId === fragmentId && r.sourceId === "data:node/mars/tyana-pass",
            );
            expect(fragRoutes).toHaveLength(4);
            expect(fragRoutes.every((r) => classifyRouteAvailability(r) === "permanent")).toBe(true);

            const rotNormal = fragRoutes.find(
                (r) => r.context.stageLabel === "Completed rotation" && r.context.difficulty === "Normal",
            )!;
            const rotSp = fragRoutes.find(
                (r) => r.context.stageLabel === "Completed rotation" && r.context.difficulty === "Steel Path",
            )!;
            const remNormal = fragRoutes.find(
                (r) => r.context.stageLabel === "Citrine's Remnants" && r.context.difficulty === "Normal",
            )!;
            const remSp = fragRoutes.find(
                (r) => r.context.stageLabel === "Citrine's Remnants" && r.context.difficulty === "Steel Path",
            )!;

            expect(rotNormal.quantityMin).toBe(10);
            expect(rotNormal.chance).toEqual({ kind: "known", value: 1, semantics: "guaranteed" });
            expect(rotSp.quantityMin).toBe(15);
            expect(rotSp.prerequisites).toContainEqual({ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH });

            expect(remNormal.quantityMin).toBe(5);
            expect(remNormal.chance.kind).toBe("conditional");
            expect(remSp.quantityMin).toBe(7);
            expect(remSp.prerequisites).toContainEqual({ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH });

            for (const route of [rotNormal, rotSp, remNormal, remSp]) {
                const authorities = new Set(route.evidence.map((e) => e.authorityLabel));
                expect(authorities.has("Update notes")).toBe(true);
                expect(authorities.has("Warframe Wiki")).toBe(true);
                expect(authorities.has("Fandom archive")).toBe(true);
            }
        }
    });
});

describe("Section 10: Fault-injection completeness and provenance tests", () => {
    const freshBossRoutes = buildRegionalBossResourceRoutes(officialSnapshot.rows, regionalCatalog).routes;
    const baseWithoutCuratedTyana = shippedRoutes
        .filter((r) => !r.id.startsWith("route:regional-boss-resource/"))
        .filter((r) => !r.id.startsWith("route:tyana-fragment/") && r.id !== "route:arcane-steadfast/otak")
        .concat(freshBossRoutes);
    const validAll = buildJudgementPointsAndMerrowRoutes(
        reconcileCitrineBlueprints(
            reconcileIdentifiedModRewards(baseWithoutCuratedTyana, officialSnapshot.rows),
            exportRecipesBytes,
            officialSnapshot.rows,
            officialSnapshot.sha256,
        ),
        exportRegionsBytes,
        officialSnapshot.sha256,
    );

    it("fails completeness when Otak exchange is removed while Tyana Pass Rotation C remains valid", () => {
        const missingMainOtak = validAll.filter(
            (r) =>
                !(
                    r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint" &&
                    r.sourceId === "data:vendor/deimos/otak"
                ),
        );
        expect(() => verifyCitrineAcquisitionCompleteness(missingMainOtak)).toThrow(
            /Missing or duplicate Otak Unearth Citrine vendor route for items:\/Lotus\/Types\/Recipes\/WarframeRecipes\/GeodeBlueprint/,
        );
    });

    it("fails completeness when Tyana Pass Rotation C is removed, Crystal Bastion Collection is dropped, or blueprint/finished methods are swapped", () => {
        const missingSystemsTyana = validAll.filter(
            (r) =>
                !(
                    r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeSystemsBlueprint" &&
                    r.sourceId === "data:node/mars/tyana-pass"
                ),
        );
        expect(() => verifyCitrineAcquisitionCompleteness(missingSystemsTyana)).toThrow(
            /Missing or duplicate Tyana Pass Rotation C route for items:\/Lotus\/Types\/Recipes\/WarframeRecipes\/GeodeSystemsBlueprint/,
        );

        const missingBundle = validAll.filter((r) => r.id !== CRYSTAL_BASTION_COLLECTION_ROUTE_ID);
        expect(() => verifyCitrineAcquisitionCompleteness(missingBundle)).toThrow(
            /Crystal Bastion Collection/,
        );

        const swappedBlueprintToFinished = validAll.map((r) =>
            r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint" &&
            r.sourceId === "data:node/mars/tyana-pass"
                ? { ...r, rewardItemId: CITRINE_FINISHED_ITEM_ID }
                : r,
        );
        expect(() => verifyCitrineAcquisitionCompleteness(swappedBlueprintToFinished)).toThrow();
    });

    it("fails completeness when disagreements are stripped or a banned Warplan / repo / WFCD URL is injected", () => {
        const strippedDisagreement = validAll.map((r) =>
            r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint" &&
            r.sourceId === "data:node/mars/tyana-pass"
                ? { ...r, disagreements: undefined }
                : r,
        );
        expect(() => verifyCitrineAcquisitionCompleteness(strippedDisagreement)).toThrow(
            /Missing or incomplete Rotation C odds disagreement record/,
        );

        const injectedWarplanUrl = validAll.map((r) =>
            r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint" &&
            r.sourceId === "data:vendor/deimos/otak"
                ? {
                      ...r,
                      evidence: [
                          ...r.evidence,
                          {
                              source: "maintainer" as const,
                              dataset: "Warplan",
                              field: "Fragment cost",
                              sourceUrl: "https://warplantool.com/warframes/citrine",
                              confidence: "inferred" as const,
                          },
                      ],
                  }
                : r,
        );
        expect(() => verifyCitrineAcquisitionCompleteness(injectedWarplanUrl)).toThrow(/Banned evidence URL/);
    });

    it("fails Judgement Points completeness when Nakki is omitted, arena entry threshold is treated as a charge, or Merrow loses its 25/12 rules", () => {
        expect(RATHUUM_ARENA_SPECS).toHaveLength(3);

        const missingNakki = validAll.filter(
            (r) => !(r.rewardItemId === JUDGEMENT_POINTS_ITEM_ID && r.sourceId === "data:node/sedna/nakki"),
        );
        expect(() => verifyJudgementPointsCompleteness(missingNakki)).toThrow(/Judgement Points/);

        const yamChargedAsInput = validAll.map((r) =>
            r.rewardItemId === JUDGEMENT_POINTS_ITEM_ID && r.sourceId === "data:node/sedna/yam"
                ? {
                      ...r,
                      inputDisposition: "known" as const,
                      inputs: [{ itemId: JUDGEMENT_POINTS_ITEM_ID, count: 10 }],
                  }
                : r,
        );
        expect(() => verifyJudgementPointsCompleteness(yamChargedAsInput)).toThrow(
            /must retain entry points and never charge inputs or costs/,
        );

        const unreconciledMerrow = reconcileMerrowJudgementPointGates(
            validAll,
            exportRegionsBytes,
            officialSnapshot.sha256,
        ).map((r) =>
            r.rewardItemId === "items:/Lotus/Types/Recipes/Weapons/TwinKohmakBlueprint"
                ? { ...r, inputDisposition: "none" as const, inputs: [] }
                : r,
        );
        expect(() => verifyJudgementPointsCompleteness(unreconciledMerrow)).toThrow(
            /TwinKohmakBlueprint\|data:enemydrop\/kela-de-thaym/,
        );
    });
});
