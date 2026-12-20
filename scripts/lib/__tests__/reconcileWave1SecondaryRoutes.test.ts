import { describe, expect, it } from "vitest";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../../src/domain/items/normalizedFarmingData";
import { reconcileWave1SecondaryRoutes } from "../reconcileWave1SecondaryRoutes";

const secondaryEvidence = {
    source: "wfcd" as const,
    dataset: "fixture-secondary.json",
    sourceUrl: "https://github.com/WFCD/warframe-drop-data",
    confidence: "verified" as const,
};

function route(overrides: Partial<AcquisitionRoute> = {}): AcquisitionRoute {
    return AcquisitionRouteSchema.parse({
        id: "route:fixture/secondary",
        rewardItemId: "items:/Lotus/Types/Items/MiscItems/Fixture",
        rewardAlias: {
            value: "Fixture",
            scope: "exact-source",
            sourceDataset: secondaryEvidence.dataset,
            rationale: "Fixture route",
            evidence: secondaryEvidence,
        },
        sourceId: "data:node/fixture",
        sourceKind: "mission",
        context: {},
        quantityMin: 1,
        quantityMax: 1,
        chance: { kind: "unknown", reason: "Fixture probability is not published." },
        inputDisposition: "none",
        inputs: [],
        costsDisposition: "none",
        costs: [],
        prerequisitesDisposition: "none",
        prerequisites: [],
        availability: "unknown",
        evidence: [secondaryEvidence],
        ...overrides,
    });
}

function reconcile(routes: readonly AcquisitionRoute[], exportData: Record<string, unknown> = {}) {
    return reconcileWave1SecondaryRoutes({
        routes,
        officialRows: [],
        officialSha256: "a".repeat(64),
        exportData,
        catalogById: Object.fromEntries(routes.map((entry) => [entry.rewardItemId, {}])),
    });
}

describe("reconcileWave1SecondaryRoutes", () => {
    it("upgrades a matching official drop row without changing chance or quantity", () => {
        const original = route({
            sourceId: "data:node/fixture",
            rewardAlias: { ...route().rewardAlias, value: "Fixture Reward" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.25, semantics: "table-slot" },
        });
        const result = reconcileWave1SecondaryRoutes({
            routes: [original],
            officialRows: [{ section: "Missions", sourceId: "data:node/fixture", label: "1X Fixture Reward", chance: 0.25 }],
            officialSha256: "a".repeat(64),
            exportData: {},
            catalogById: { [original.rewardItemId]: {} },
        });
        expect(result.routes).toHaveLength(1);
        expect(result.routes[0]?.chance).toEqual(original.chance);
        expect(result.routes[0]?.quantityMin).toBe(1);
        expect(result.routes[0]?.evidence.some((entry) => entry.source === "official")).toBe(true);
    });

    it("upgrades syndicate and recipe identities from public exports", () => {
        const syndicate = route({ id: "route:fixture/syndicate", sourceId: "data:vendor/syndicate/cephalon-suda", sourceKind: "vendor", rewardItemId: "items:/Lotus/StoreItems/Fixture", rewardAlias: { ...route().rewardAlias, value: "Fixture Offer" } });
        const recipe = route({ id: "route:fixture/recipe", sourceId: "data:dojo/research", sourceKind: "clan", rewardItemId: "items:/Lotus/Types/Recipes/FixtureBlueprint", rewardAlias: { ...route().rewardAlias, value: "Fixture Blueprint" } });
        const result = reconcile([syndicate, recipe], {
            ExportSyndicates: { CephalonSudaSyndicate: { favours: [{ storeItem: "/Lotus/StoreItems/Fixture" }] } },
            ExportRecipes: { "/Lotus/Types/Recipes/FixtureBlueprint": { resultType: "/Lotus/Types/Items/Fixture", excludeFromMarket: true } },
        });
        expect(result.routes).toHaveLength(2);
        expect(result.routes.every((entry) => entry.evidence.some((proof) => proof.source === "public-export"))).toBe(true);
    });

    it("quarantines flawed mods and creates the Iron Wake replacement", () => {
        const flawedId = "mods:/Lotus/Upgrades/Mods/Warframe/Beginner/FixtureBeginner";
        const result = reconcile([route({ rewardItemId: flawedId, rewardAlias: { ...route().rewardAlias, value: "Fixture Flawed Mod" } })]);
        expect(result.quarantined[0]?.reason).toBe("retired-replaced");
        expect(result.quarantined[0]?.replacementSourceId).toBe("data:vendor/iron-wake/dumpster");
        expect(result.routes[0]?.sourceId).toBe("data:vendor/iron-wake/palladino");
        expect(result.routes[0]?.evidence.some((entry) => entry.source === "warframe-wiki")).toBe(true);
    });

    it("quarantines Vesper Relay ghost medallions and obsolete Derelict routes", () => {
        const medallion = route({ id: "route:fixture/medallion", sourceId: "data:node/venus/vesper-relay", rewardItemId: "items:/Lotus/Types/Items/SyndicateDogTags/Fixture", rewardAlias: { ...route().rewardAlias, value: "Lawful Medallion" } });
        const derelict = route({ id: "route:fixture/derelict", sourceId: "data:key/orokin-derelict-assassinate", rewardAlias: { ...route().rewardAlias, value: "Fixture Blueprint" } });
        const result = reconcile([medallion, derelict]);
        expect(result.quarantined.map((entry) => entry.reason)).toEqual(["retired-replaced", "invalid-source"]);
        expect(result.quarantined.find((entry) => entry.sourceId === medallion.sourceId)?.reason).toBe("invalid-source");
        expect(result.quarantined.find((entry) => entry.sourceId === derelict.sourceId)?.replacementSourceId).toBe("data:node/deimos/magnacidium");
    });

    it("deduplicates Iron Wake replacement routes across multiple flawed drop rows and preserves protected items", () => {
        const flawedId = "mods:/Lotus/Upgrades/Mods/Warframe/Beginner/MaglevBeginner";
        const protectedId = "items:/Lotus/Types/Items/MiscItems/Circuits";
        const r1 = route({ id: "route:fixture/flawed-1", sourceId: "data:node/duviri/endless-tier-1", rewardItemId: flawedId });
        const r2 = route({ id: "route:fixture/flawed-2", sourceId: "data:enemymod/corrupted-ancient", rewardItemId: flawedId });
        const r3 = route({ id: "route:fixture/protected", sourceId: "data:enemyitem/turret", rewardItemId: protectedId, availability: "unknown" });
        const result = reconcileWave1SecondaryRoutes({
            routes: [r1, r2, r3],
            officialRows: [],
            officialSha256: "a".repeat(64),
            exportData: {},
            catalogById: { [flawedId]: {}, [protectedId]: {} },
            protectedItems: new Set([protectedId]),
        });
        expect(result.quarantined).toHaveLength(3);
        expect(result.routes.filter((entry) => entry.rewardItemId === flawedId)).toHaveLength(1);
        expect(result.routes.find((entry) => entry.rewardItemId === protectedId)).toBeUndefined();
        expect(result.stats.certificationConflicts).toBe(1);
    });

    it("marks old Nightwave Creds retired with an exact Nightwave Wiki page", () => {
        const result = reconcile([route({ sourceId: "data:nightwave/rank-reward", sourceKind: "nightwave", rewardAlias: { ...route().rewardAlias, value: "Nora Season Three Cred" } })]);
        expect(result.routes[0]?.availability).toBe("retired");
        expect(result.routes[0]?.evidence.at(-1)?.sourceUrl).toBe("https://wiki.warframe.com/w/Nightwave");
    });

    it("rejects fuzzy labels, source mismatches, rotation mismatches, chance mismatches, and quantities", () => {
        const original = route({
            rewardAlias: { ...route().rewardAlias, value: "Fixture" },
            chance: { kind: "known", value: 0.2, semantics: "table-slot" },
            context: { rotation: "B" },
            quantityMin: 2,
            quantityMax: 2,
        });
        const result = reconcileWave1SecondaryRoutes({
            routes: [original],
            officialRows: [{ section: "Missions", sourceId: "data:other", label: "Fixture Extended", rotation: "A", chance: 0.25 }],
            officialSha256: "a".repeat(64),
            exportData: {},
            catalogById: { [original.rewardItemId]: {} },
        });
        expect(result.routes).toHaveLength(0);
        expect(result.quarantined[0]?.reason).toBe("uncorroborated-secondary");
    });

    it("rejects generic ExportWeapons and ExportRecipes identity presence", () => {
        const weapon = route({ id: "route:fixture/weapon", sourceId: "data:vendor/unknown", sourceKind: "vendor", rewardItemId: "items:/Lotus/Weapons/Fixture", rewardAlias: { ...route().rewardAlias, value: "Fixture Weapon" } });
        const recipe = route({ id: "route:fixture/recipe-generic", sourceId: "data:node/fixture", rewardItemId: "items:/Lotus/Types/Items/Fixture", rewardAlias: { ...route().rewardAlias, value: "Fixture Item" } });
        const result = reconcileWave1SecondaryRoutes({
            routes: [weapon, recipe],
            officialRows: [],
            officialSha256: "a".repeat(64),
            exportData: {
                ExportWeapons: { "/Lotus/Weapons/Fixture": { name: "Fixture" } },
                ExportRecipes: { "/Lotus/Types/Recipes/FixtureBlueprint": { resultType: "/Lotus/Types/Items/Fixture", excludeFromMarket: true } },
            },
            catalogById: { [weapon.rewardItemId]: {}, [recipe.rewardItemId]: {} },
        });
        expect(result.routes).toHaveLength(0);
        expect(result.quarantined).toHaveLength(2);
    });

    it("quarantines unmapped generated Wiki URLs", () => {
        const result = reconcile([route()]);
        expect(result.routes).toHaveLength(0);
        expect(result.quarantined[0]?.reason).toBe("uncorroborated-secondary");
    });
});
