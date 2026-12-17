import { describe, expect, it } from "vitest";
import {
    buildExactCatalogAliasIndex,
    buildNormalizedMarketRoutes,
    buildNormalizedResearchRoutes,
    buildMaintainerSourceRoutes,
    buildNormalizedAcquisitionRoutes,
    dataSourceId,
    modDropIdentityKey,
    reconcileSemanticRouteDuplicates,
    resolveExactCatalogAlias,
    vendorListingAliasCandidates,
    vendorListingPrerequisites,
    type CatalogAliasCandidate,
} from "../lib/normalizedAcquisitionRoutes";

function alias(catalogId: string, name: string): CatalogAliasCandidate {
    return {
        catalogId,
        lotusPath: catalogId.slice(catalogId.indexOf(":") + 1),
        alias: name,
        evidence: {
            source: "wfcd",
            dataset: "warframe-items/fixture.json",
            recordPath: catalogId.slice(catalogId.indexOf(":") + 1),
            field: "name",
            confidence: "inferred",
        },
    };
}

describe("normalized acquisition routes", () => {
    it("uses tracked syndicate rank milestones for explicit vendor tiers", () => {
        expect(vendorListingPrerequisites("The Holdfasts", "The Holdfasts (Hombask), Angel")).toEqual([
            { kind: "syndicate-rank", id: "syndicate_holdfasts_rank5" },
        ]);
        expect(vendorListingPrerequisites("The Quills", "The Quills, Mote")).toEqual([
            { kind: "syndicate-rank", id: "syndicate_quills_rank1" },
        ]);
        expect(vendorListingPrerequisites("The Holdfasts", "The Holdfasts (Hombask), Unknown")).toEqual([]);
        expect(vendorListingPrerequisites("Cephalon Simaris", "Cephalon Simaris")).toEqual([]);
    });
    it("preserves partial rank evidence when duplicate routes reconcile", () => {
        const index = buildExactCatalogAliasIndex([alias("items:/Lotus/Test/Reward", "Reward")]);
        const result = buildNormalizedAcquisitionRoutes({
            "syndicates.json": { syndicates: { "The Holdfasts": [
                { _id: "one", item: "Reward", place: "The Holdfasts (Hombask), Angel" },
                { _id: "two", item: "Reward", place: "The Holdfasts (Hombask), Angel" },
            ] } },
        }, index);
        const reconciled = reconcileSemanticRouteDuplicates(result.acquisitionRoutes).acquisitionRoutes;
        expect(reconciled).toHaveLength(1);
        expect(reconciled[0]).toMatchObject({
            prerequisitesDisposition: "partially-known",
            prerequisites: [{ kind: "syndicate-rank", id: "syndicate_holdfasts_rank5" }],
        });
    });
    it("distinguishes syndicate ten-packs from same-name Clan research blueprints", () => {
        const name = "Squad Ammo Restore (Large) Blueprint";
        const ten = "items:/Lotus/Types/StoreItems/Consumables/Restoratives/SyndicateTeamAmmoTenPackBlueprint";
        const hundred = "items:/Lotus/Weapons/ClanTech/Chemical/LargeHundredTeamAmmoBlueprint";
        const index = buildExactCatalogAliasIndex([alias(ten, name), alias(hundred, name)]);
        expect(resolveExactCatalogAlias(index, name).kind).toBe("ambiguous");
        expect(vendorListingAliasCandidates(index, name)?.map((entry) => entry.catalogId)).toEqual([ten]);
        expect(() => vendorListingAliasCandidates(buildExactCatalogAliasIndex([alias(hundred, name)]), name)).toThrow("Stale");
        expect(vendorListingAliasCandidates(index, "Other")).toBeUndefined();
    });
    it("uses exact Clan research ingredients without inferring research from names or incomplete data", () => {
        const ingredient = { ItemType: "/Lotus/Test/Resource", ItemCount: 10 };
        const routes = buildNormalizedResearchRoutes({
            "/Lotus/Weapons/ClanTech/Energy/Test": { data: { ResearchIngredients: [ingredient] } },
            "/Lotus/Test/Generic": { data: { ResearchIngredients: [ingredient] } },
            "/Lotus/Test/NoResearch": { data: { Ingredients: [ingredient] } },
            "/Lotus/Test/Invalid": { data: { ResearchIngredients: [{ ItemType: "/Lotus/Test/Resource", ItemCount: 0 }] } },
            "/Lotus/Test/Unknown": { data: { ResearchIngredients: [ingredient] } },
        }, new Set(["items:/Lotus/Weapons/ClanTech/Energy/Test", "items:/Lotus/Test/Generic", "items:/Lotus/Test/NoResearch", "items:/Lotus/Test/Invalid"]));
        expect(routes).toHaveLength(2);
        expect(routes).toEqual(expect.arrayContaining([
            expect.objectContaining({ sourceId: "data:dojo/energy-lab", sourceKind: "clan", costs: [], prerequisites: [{ kind: "other", id: "system_clan_dojo_access" }] }),
            expect.objectContaining({ sourceId: "data:dojo/research", evidence: [expect.objectContaining({ source: "overframe", field: "data.ResearchIngredients" })] }),
        ]));
    });

    it("models explicit visible Market prices as known costs without treating resale values as prices", () => {
        const routes = buildNormalizedMarketRoutes({
            "/Lotus/Test/Visible": {
                name: "Visible Item",
                data: { MarketMode: "MM_VISIBLE", RegularPrice: 250, PremiumPrice: 35, SellingPrice: 100 },
            },
            "/Lotus/Test/Hidden": {
                name: "Hidden Item",
                data: { MarketMode: "MM_HIDDEN", PremiumPrice: 40 },
            },
            "/Lotus/Test/ResaleOnly": {
                name: "Resale Only",
                data: { MarketMode: "MM_VISIBLE", SellingPrice: 100 },
            },
            "/Lotus/Test/NotCatalogued": {
                name: "Not in Catalog",
                data: { MarketMode: "MM_VISIBLE", PremiumPrice: 99 },
            },
        }, new Set(["items:/Lotus/Test/Visible", "items:/Lotus/Test/Hidden", "items:/Lotus/Test/ResaleOnly"]));

        expect(routes).toHaveLength(2);
        expect(routes).toEqual(expect.arrayContaining([
            expect.objectContaining({
                rewardItemId: "items:/Lotus/Test/Visible",
                sourceKind: "market",
                sourceId: "data:market/credits",
                chance: { kind: "unknown", reason: expect.any(String) },
                costsDisposition: "known",
                costs: [{ currencyId: "currency:credits", amount: 250 }],
                availability: "unknown",
            }),
            expect.objectContaining({
                rewardItemId: "items:/Lotus/Test/Visible",
                sourceKind: "market",
                sourceId: "data:market/platinum",
                costs: [{ currencyId: "currency:platinum", amount: 35 }],
            }),
        ]));
        expect(routes.every((route) => route.evidence.every((row) => row.dataset === "external/overframe-gg/items.json"))).toBe(true);
    });

    it("retains exact maintainer quest, clan and retired routes without inventing prices or probabilities", () => {
        const itemId = "items:/Lotus/Test/Reward";
        const routes = buildMaintainerSourceRoutes({
            [itemId]: [
                "data:quest/test-quest",
                "data:clan/tenno-lab",
                "data:legacy/test-source",
                "data:crafting",
                "data:system/set-bonus-record",
            ],
        }, {
            "data:quest/test-quest": { label: "Earn from the Test Quest", type: "other", prereqIds: ["quest_awakening"] },
            "data:clan/tenno-lab": { label: "Research in the Tenno Lab", type: "vendor", prereqIds: ["hub_dojo"] },
            "data:legacy/test-source": { label: "Removed from current game", type: "drop" },
            "data:crafting": { label: "Craft in the Foundry", type: "crafting" },
            "data:system/set-bonus-record": { label: "Internal set record", type: "other" },
        }, {
            [itemId]: { displayName: "Reward", path: "/Lotus/Test/Reward" },
        });

        expect(routes).toHaveLength(3);
        expect(routes).toEqual(expect.arrayContaining([
            expect.objectContaining({
                rewardItemId: itemId,
                sourceId: "data:quest/test-quest",
                sourceKind: "quest",
                chance: { kind: "unknown", reason: expect.any(String) },
                prerequisitesDisposition: "partially-known",
                prerequisites: [{ kind: "quest", id: "quest_awakening" }],
            }),
            expect.objectContaining({
                sourceId: "data:clan/tenno-lab",
                sourceKind: "clan",
                costsDisposition: "unknown",
                costs: [],
            }),
            expect.objectContaining({
                sourceId: "data:legacy/test-source",
                availability: "retired",
            }),
        ]));
    });

    it("uses a scoped exact alias and leaves ambiguous display labels unresolved", () => {
        const aliases = buildExactCatalogAliasIndex([
            alias("items:/Lotus/Test/First", "Shared Part"),
            alias("items:/Lotus/Test/Second", "Shared Part"),
            alias("items:/Lotus/Test/Unique", "Unique Part"),
        ]);

        expect(resolveExactCatalogAlias(aliases, "Shared Part")).toEqual({
            kind: "ambiguous", candidateCount: 2,
            candidateIds: ["items:/Lotus/Test/First", "items:/Lotus/Test/Second"],
        });
        expect(resolveExactCatalogAlias(aliases, "Unique Part")).toMatchObject({ kind: "resolved", candidate: { catalogId: "items:/Lotus/Test/Unique" } });
        expect(resolveExactCatalogAlias(aliases, "unique-part")).toEqual({ kind: "missing" });
        const crossCategory = buildExactCatalogAliasIndex([
            alias("items:/Lotus/Test/SharedReward", "Shared Reward"),
            alias("mods:/Lotus/Test/SharedRewardMod", "Shared Reward"),
        ]);
        expect(resolveExactCatalogAlias(crossCategory, "Shared Reward").kind).toBe("ambiguous");
        expect(resolveExactCatalogAlias(crossCategory, "Shared Reward", (candidate) => candidate.catalogId.startsWith("mods:/")))
            .toMatchObject({ kind: "resolved", candidate: { catalogId: "mods:/Lotus/Test/SharedRewardMod" } });
        expect(dataSourceId(["node", "Earth", "Hydron"])).toBe("data:node/earth/hydron");
    });

    it("preserves mission rotation, stage, table and exact reward IDs", () => {
        const aliases = buildExactCatalogAliasIndex([
            alias("items:/Lotus/Test/Reward", "Reward Part"),
            alias("items:/Lotus/Test/AmbiguousA", "Ambiguous Part"),
            alias("items:/Lotus/Test/AmbiguousB", "Ambiguous Part"),
        ]);
        const result = buildNormalizedAcquisitionRoutes({
            "missionRewards.json": {
                missionRewards: {
                    Earth: {
                        Hydron: {
                            gameMode: "Defense",
                            isEvent: false,
                            rewards: {
                                A: [
                                    { _id: "row-a", itemName: "Reward Part", chance: 12.5 },
                                    { _id: "row-b", itemName: "Ambiguous Part", chance: 50 },
                                ],
                            },
                        },
                    },
                },
            },
        }, aliases);

        expect(result.acquisitionRoutes).toHaveLength(1);
        expect(result.acquisitionRoutes[0]).toMatchObject({
            rewardItemId: "items:/Lotus/Test/Reward",
            sourceId: "data:node/earth/hydron",
            sourceKind: "mission",
            context: { nodeId: "data:node/earth/hydron", rotation: "A", gameMode: "Defense", isEvent: false },
            chance: { kind: "known", value: 0.125, semantics: "table-slot" },
            inputDisposition: "none",
            costsDisposition: "none",
            quantityMin: null,
            quantityMax: null,
        });
        expect(result.diagnosticsByDataset["external/warframe-drop-data/raw/missionRewards.json"]).toMatchObject({ rows: 2, resolved: 1, ambiguous: 1 });
    });

    it("deduplicates only identical scoped rows, retains their evidence, and makes conflicting probabilities unknown", () => {
        const aliases = buildExactCatalogAliasIndex([alias("items:/Lotus/Test/Reward", "Reward Part")]);
        const build = (rows: Array<{ _id: string; chance: number; rotation?: string }>) => buildNormalizedAcquisitionRoutes({
            "missionRewards.json": {
                missionRewards: {
                    Earth: {
                        Hydron: {
                            gameMode: "Defense",
                            rewards: {
                                A: rows.filter((row) => !row.rotation || row.rotation === "A").map(({ _id, chance }) => ({ _id, itemName: "Reward Part", chance })),
                                B: rows.filter((row) => row.rotation === "B").map(({ _id, chance }) => ({ _id, itemName: "Reward Part", chance })),
                            },
                        },
                    },
                },
            },
        }, aliases);

        const exactDuplicates = build([
            { _id: "row-a", chance: 12.5 },
            { _id: "row-b", chance: 12.5 },
            { _id: "row-c", chance: 12.5, rotation: "B" },
        ]);
        const collapsed = reconcileSemanticRouteDuplicates(exactDuplicates.acquisitionRoutes);
        expect(collapsed.duplicateRowsRemoved).toBe(1);
        expect(collapsed.acquisitionRoutes).toHaveLength(2);
        const rotationA = collapsed.acquisitionRoutes.find((route) => route.context.rotation === "A");
        expect(rotationA?.chance).toEqual({ kind: "known", value: 0.125, semantics: "table-slot" });
        expect(new Set(rotationA?.evidence.filter((row) => row.field === "itemName").map((row) => row.recordKey))).toEqual(new Set(["row-a", "row-b"]));

        const conflicting = build([
            { _id: "row-a", chance: 12.5 },
            { _id: "row-b", chance: 25 },
        ]);
        const conflictResult = reconcileSemanticRouteDuplicates(conflicting.acquisitionRoutes);
        expect(conflictResult.acquisitionRoutes).toHaveLength(1);
        expect(conflictResult.probabilityConflicts).toBe(1);
        expect(conflictResult.acquisitionRoutes[0]?.chance).toMatchObject({ kind: "unknown", reason: expect.any(String) });
        expect(conflictResult.acquisitionRoutes[0]?.evidence.filter((row) => row.field === "itemName")).toHaveLength(2);
    });

    it("merges resolved aliases of one opportunity without merging different rotations", () => {
        const aliases = buildExactCatalogAliasIndex([alias("items:/Lotus/Test/Reward", "Reward Part")]);
        const routes = buildNormalizedAcquisitionRoutes({
            "missionRewards.json": { missionRewards: { Earth: { Hydron: { rewards: {
                A: [{ _id: "row-a", itemName: "Reward Part", chance: 12.5 }],
                B: [{ _id: "row-b", itemName: "Reward Part", chance: 12.5 }],
            } } } } },
        }, aliases).acquisitionRoutes;
        const first = routes.find(r => r.context.rotation === "A")!;
        const copy = { ...first, id: "route:alias-copy", rewardAlias: { ...first.rewardAlias, value: "Alternate name" } };
        const result = reconcileSemanticRouteDuplicates([...routes, copy]);
        expect(result.duplicateRowsRemoved).toBe(1);
        expect(result.acquisitionRoutes).toHaveLength(2);
        expect(result.acquisitionRoutes.every(r => r.chance.kind === "known")).toBe(true);
    });

    it("uses the documented source priority for comparable route fields", () => {
        const aliases = buildExactCatalogAliasIndex([alias("items:/Lotus/Test/Reward", "Reward Part")]);
        const sourceRows = buildNormalizedAcquisitionRoutes({
            "missionRewards.json": {
                missionRewards: { Earth: { Hydron: { rewards: { A: [{ _id: "row-a", itemName: "Reward Part", chance: 12.5 }] } } } },
            },
        }, aliases).acquisitionRoutes;
        const wfcdRoute = sourceRows[0]!;
        const wikiRoute = {
            ...wfcdRoute,
            id: "route:wiki-copy",
            chance: { kind: "known" as const, value: 0.25, semantics: "table-slot" as const },
            evidence: wfcdRoute.evidence.map((evidence) => evidence.field === "chance"
                ? { ...evidence, source: "warframe-wiki" as const, dataset: "Wiki fixture" }
                : evidence),
        };

        const reconciled = reconcileSemanticRouteDuplicates([wfcdRoute, wikiRoute]);
        expect(reconciled.probabilityConflicts).toBe(0);
        expect(reconciled.probabilityConflictsResolvedByPriority).toBe(1);
        expect(reconciled.acquisitionRoutes[0]?.chance).toEqual({ kind: "known", value: 0.25, semantics: "table-slot" });
    });

    it("does not display conflicting vendor prices as free or pick one arbitrarily", () => {
        const aliases = buildExactCatalogAliasIndex([alias("items:/Lotus/Test/VendorItem", "Vendor Item")]);
        const result = buildNormalizedAcquisitionRoutes({
            "syndicates.json": {
                syndicates: {
                    "Test Syndicate": [
                        { _id: "first-price", item: "Vendor Item", place: "Rank 1", standing: 500 },
                        { _id: "second-price", item: "Vendor Item", place: "Rank 1", standing: 600 },
                    ],
                },
            },
        }, aliases);

        const reconciled = reconcileSemanticRouteDuplicates(result.acquisitionRoutes);
        expect(reconciled.costConflicts).toBe(1);
        expect(reconciled.acquisitionRoutes).toHaveLength(1);
        expect(reconciled.acquisitionRoutes[0]).toMatchObject({ costsDisposition: "unknown", costs: [] });
        expect(reconciled.acquisitionRoutes[0]?.evidence.some((row) => row.field === "standing")).toBe(true);
    });

    it("resolves an exact vendor item name while retaining its parenthesized seller annotation", () => {
        const aliases = buildExactCatalogAliasIndex([alias("items:/Lotus/Test/VendorSpear", "Vendor Spear")]);
        const result = buildNormalizedAcquisitionRoutes({
            "syndicates.json": {
                syndicates: {
                    Ostron: [{ _id: "vendor-spear", item: "Vendor Spear(Hai-Luk)", place: "Ostron (Hok), Neutral", standing: 500 }],
                },
            },
        }, aliases);

        expect(result.acquisitionRoutes).toHaveLength(1);
        expect(result.acquisitionRoutes[0]).toMatchObject({
            rewardItemId: "items:/Lotus/Test/VendorSpear",
            rewardAlias: { value: "Vendor Spear(Hai-Luk)", rationale: expect.stringContaining("vendor annotation") },
            context: { variant: "Hai-Luk" },
            costs: [{ currencyId: "currency:standing/ostron", amount: 500 }],
        });
    });

    it("keeps relic refinement and consumed relic distinct without summing reward chances", () => {
        const aliases = buildExactCatalogAliasIndex([
            alias("items:/Lotus/Test/LithL1", "Lith L1 Intact"),
            alias("items:/Lotus/Test/Reward", "Reward Part"),
        ]);
        const result = buildNormalizedAcquisitionRoutes({
            "relics.json": {
                relics: [
                    { tier: "Lith", relicName: "L1", state: "Intact", rewards: [{ _id: "intact", itemName: "Reward Part", chance: 25 }] },
                    { tier: "Lith", relicName: "L1", state: "Radiant", rewards: [{ _id: "radiant", itemName: "Reward Part", chance: 50 }] },
                ],
            },
        }, aliases);

        expect(result.acquisitionRoutes).toHaveLength(2);
        const intact = result.acquisitionRoutes.find((route) => route.context.refinement === "intact");
        const radiant = result.acquisitionRoutes.find((route) => route.context.refinement === "radiant");
        expect(intact?.chance).toEqual({ kind: "known", value: 0.25, semantics: "table-slot" });
        expect(radiant?.chance).toEqual({ kind: "known", value: 0.5, semantics: "table-slot" });
        expect(intact).toMatchObject({
            context: { baseRelicId: "items:/Lotus/Test/LithL1", refinement: "intact" },
            inputs: [{ itemId: "items:/Lotus/Test/LithL1", count: 1 }],
            inputDisposition: "known",
            costsDisposition: "none",
        });
        expect(radiant).toMatchObject({
            context: { baseRelicId: "items:/Lotus/Test/LithL1", refinement: "radiant" },
            inputDisposition: "known",
            costsDisposition: "unknown",
            costs: [],
        });
        expect(intact!.id).not.toBe(radiant!.id);
    });

    it("models enemy reward chance as conditional and keeps vendor chance separate from price", () => {
        const aliases = buildExactCatalogAliasIndex([
            alias("items:/Lotus/Test/EnemyDrop", "Enemy Drop"),
            alias("items:/Lotus/Test/VendorItem", "Vendor Item"),
            alias("items:/Lotus/Test/UnknownPrice", "Unknown Price"),
        ]);
        const result = buildNormalizedAcquisitionRoutes({
            "miscItems.json": {
                miscItems: [{
                    _id: "enemy-table",
                    enemyName: "Example Enemy",
                    enemyItemDropChance: "70.00",
                    items: [{ _id: "enemy-row", itemName: "Enemy Drop", chance: 25 }],
                }],
            },
            "syndicates.json": {
                syndicates: {
                    "Test Syndicate": [
                        { _id: "priced", item: "Vendor Item", place: "Rank 1", chance: 100, standing: 500 },
                        { _id: "unknown", item: "Unknown Price", place: "Rank 1", chance: 100 },
                    ],
                },
            },
        }, aliases);

        const enemy = result.acquisitionRoutes.find((route) => route.rewardItemId.endsWith("EnemyDrop"));
        expect(enemy?.chance).toEqual({
            kind: "conditional",
            value: 0.25,
            semantics: "table-slot",
            condition: "The enemy drop-table roll occurs.",
            trigger: { kind: "known", value: 0.7, semantics: "independent-roll" },
        });
        const priced = result.acquisitionRoutes.find((route) => route.rewardItemId.endsWith("VendorItem"));
        expect(priced).toMatchObject({
            chance: { kind: "unknown" },
            costsDisposition: "known",
            costs: [{ currencyId: "currency:standing/test-syndicate", amount: 500 }],
        });
        const unknownPrice = result.acquisitionRoutes.find((route) => route.rewardItemId.endsWith("UnknownPrice"));
        expect(unknownPrice).toMatchObject({ chance: { kind: "unknown" }, costsDisposition: "unknown", costs: [] });
    });

    it("resolves stripped mod names only for the officially confirmed enemy", () => {
        const name = "Fury";
        const standard = "mods:/Lotus/Upgrades/Mods/Melee/WeaponFireRateMod";
        const flawed = "mods:/Lotus/Upgrades/Mods/Melee/Beginner/WeaponFireRateModBeginner";
        const index = buildExactCatalogAliasIndex([alias(standard, name), alias(flawed, name)]);
        const raw = { "modLocations.json": { modLocations: [{ modName: name, enemies: [
            { enemyName: "Test Enemy", enemyModDropChance: 10, chance: 5 },
        ] }] } };
        const source = dataSourceId(["enemy-mod", "Test Enemy"]);
        expect(buildNormalizedAcquisitionRoutes(raw, index).acquisitionRoutes).toHaveLength(0);
        expect(buildNormalizedAcquisitionRoutes(raw, index, new Set([modDropIdentityKey("data:other", name)])).acquisitionRoutes).toHaveLength(0);
        const routes = buildNormalizedAcquisitionRoutes(raw, index, new Set([modDropIdentityKey(source, name)])).acquisitionRoutes;
        expect(routes).toHaveLength(1);
        expect(routes[0]).toMatchObject({ rewardItemId: standard, rewardAlias: { evidence: { source: "warframe-wiki" } } });
    });
    it("keeps same-name enemy table variants separate when their exact records have different trigger rates", () => {
        const aliases = buildExactCatalogAliasIndex([
            alias("items:/Lotus/Test/EnemyModItem", "Variant Mod"),
            alias("mods:/Lotus/Upgrades/Mods/EnemyMod", "Variant Mod"),
        ]);
        const result = buildNormalizedAcquisitionRoutes({
            "modLocations.json": {
                modLocations: [{
                    _id: "mod-record",
                    modName: "Variant Mod",
                    enemies: [
                        { _id: "enemy-variant-low", enemyName: "Same Name Crewman", enemyModDropChance: 5, chance: 0.5 },
                        { _id: "enemy-variant-high", enemyName: "Same Name Crewman", enemyModDropChance: 20, chance: 0.5 },
                    ],
                }],
            },
        }, aliases);

        const reconciled = reconcileSemanticRouteDuplicates(result.acquisitionRoutes);
        expect(reconciled.probabilityConflicts).toBe(0);
        expect(reconciled.acquisitionRoutes).toHaveLength(2);
        expect(reconciled.acquisitionRoutes.every((route) => route.rewardItemId === "mods:/Lotus/Upgrades/Mods/EnemyMod")).toBe(true);
        expect(new Set(reconciled.acquisitionRoutes.map((route) => route.context.tableId))).toEqual(new Set([
            "modLocations/Same Name Crewman/enemy-variant-low",
            "modLocations/Same Name Crewman/enemy-variant-high",
        ]));
        const variants = [...reconciled.acquisitionRoutes].sort((a, b) => a.context.tableId!.localeCompare(b.context.tableId!));
        expect(variants.map((route) => route.chance)).toEqual([
            {
                kind: "conditional",
                value: 0.005,
                semantics: "table-slot",
                condition: "The enemy drop-table roll occurs.",
                trigger: { kind: "known", value: 0.2, semantics: "independent-roll" },
            },
            {
                kind: "conditional",
                value: 0.005,
                semantics: "table-slot",
                condition: "The enemy drop-table roll occurs.",
                trigger: { kind: "known", value: 0.05, semantics: "independent-roll" },
            },
        ]);
    });

    it("preserves rotation carried on a flat transient reward row", () => {
        const aliases = buildExactCatalogAliasIndex([alias("items:/Lotus/Test/RotationReward", "Rotation Reward")]);
        const result = buildNormalizedAcquisitionRoutes({
            "transientRewards.json": {
                transientRewards: [{
                    _id: "flat-activity-table",
                    objectiveName: "Example Event Reward Table",
                    rewards: [
                        { _id: "rotation-a-row", rotation: "A", itemName: "Rotation Reward", chance: 25 },
                        { _id: "rotation-b-row", rotation: "B", itemName: "Rotation Reward", chance: 50 },
                    ],
                }],
            },
        }, aliases);

        expect(result.acquisitionRoutes).toHaveLength(2);
        const reconciled = reconcileSemanticRouteDuplicates(result.acquisitionRoutes);
        expect(reconciled.probabilityConflicts).toBe(0);
        expect(reconciled.acquisitionRoutes.map((route) => route.context)).toEqual(expect.arrayContaining([
            expect.objectContaining({ rotation: "A", tableId: "transientRewards/Example Event Reward Table/A" }),
            expect.objectContaining({ rotation: "B", tableId: "transientRewards/Example Event Reward Table/B" }),
        ]));
        expect(reconciled.acquisitionRoutes.map((route) => route.chance)).toEqual(expect.arrayContaining([
            { kind: "known", value: 0.25, semantics: "table-slot" },
            { kind: "known", value: 0.5, semantics: "table-slot" },
        ]));
    });

    it("classifies event, Circuit and invasion routes without flattening them into generic missions", () => {
        const aliases = buildExactCatalogAliasIndex([
            alias("items:/Lotus/Test/EventReward", "Event Reward"),
            alias("items:/Lotus/Test/CircuitReward", "Circuit Reward"),
            alias("items:/Lotus/Test/InvasionReward", "Invasion Reward"),
        ]);
        const result = buildNormalizedAcquisitionRoutes({
            "transientRewards.json": {
                transientRewards: [
                    { _id: "event", objectiveName: "Hallowed Flame Mission Caches", rewards: [{ itemName: "Event Reward", chance: 25 }] },
                    { _id: "circuit", objectiveName: "Duviri Circuit", rewards: [{ itemName: "Circuit Reward", chance: 25 }] },
                    { _id: "invasion", objectiveName: "Razorback", rewards: [{ itemName: "Invasion Reward", chance: 25 }] },
                ],
            },
        }, aliases);

        expect(Object.fromEntries(result.acquisitionRoutes.map((route) => [route.rewardAlias.value, route.sourceKind]))).toEqual({
            "Event Reward": "event",
            "Circuit Reward": "circuit",
            "Invasion Reward": "invasion",
        });
    });

    it("parses explicit quantities and records invalid upstream chance as unknown", () => {
        const aliases = buildExactCatalogAliasIndex([
            alias("items:/Lotus/Test/Resource", "Ferrite"),
            alias("items:/Lotus/Test/Named1999", "1999 Item"),
        ]);
        const result = buildNormalizedAcquisitionRoutes({
            "resourceByAvatar.json": {
                resourceByAvatar: [{
                    _id: "source",
                    source: "Example Avatar",
                    items: [
                        { _id: "quantity", item: "300x Ferrite", chance: 12 },
                        { _id: "invalid", item: "Ferrite", chance: "NaN" },
                    ],
                }],
            },
        }, aliases);

        expect(result.acquisitionRoutes).toHaveLength(2);
        expect(result.acquisitionRoutes).toEqual(expect.arrayContaining([
            expect.objectContaining({ rewardItemId: "items:/Lotus/Test/Resource", quantityMin: 300, quantityMax: 300, chance: { kind: "known", value: 0.12, semantics: "independent-roll" } }),
            expect.objectContaining({ rewardItemId: "items:/Lotus/Test/Resource", chance: { kind: "unknown", reason: expect.any(String) } }),
        ]));
        expect(result.diagnosticsByDataset["external/warframe-drop-data/raw/resourceByAvatar.json"]).toMatchObject({ rows: 2, resolved: 2, missing: 0 });
    });
});
