import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { isRouteFarmableNow } from "../../src/components/acquisition/acquisitionPresentation";
import { PR } from "../../src/domain/ids/prereqIds";
import { buildCatalogSharedRequirementPlan } from "../../src/domain/logic/sharedRequirementCatalog";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

const production = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"), "utf8")) as {
    acquisitionRoutes: AcquisitionRoute[];
};
function exactRoute(rewardItemId: string, sourceId: string): AcquisitionRoute {
    const matches = production.acquisitionRoutes.filter(r => r.rewardItemId === rewardItemId && r.sourceId === sourceId);
    expect(matches, `${rewardItemId} at ${sourceId}`).toHaveLength(1);
    return matches[0]!;
}

describe("high-impact production acquisition routes", () => {
    it("retains the 40 Platinum Greater Focus Lens offer", () => {
        const greaterLens = exactRoute("items:/Lotus/Types/Items/MiscItems/FocusLensGreater", "data:market/platinum");
        expect(greaterLens).toMatchObject({ sourceKind: "market", costs: [{ currencyId: "currency:platinum", amount: 40 }],
            availability: "available" });
    });

    it("retains the Oestrus enemy drop of seven Antiserum Injector Fragments without inventing odds", () => {
        const oestrus = "data:node/eris-mortem/oestrus";
        const fragments = exactRoute("items:/Lotus/Types/Items/MiscItems/SyringeComponent", oestrus);
        expect(fragments).toMatchObject({ sourceKind: "enemy", repeatability: "repeatable",
            context: { nodeId: oestrus, gameMode: "Infested Salvage", stageLabel: "Defeat an enemy" },
            chance: { kind: "unknown", reasonCode: "not-published" }, quantityMin: 7, quantityMax: 7,
            prerequisites: [expect.objectContaining({ id: PR.JUNCTION_PLUTO_SEDNA })],
            evidence: expect.arrayContaining([
                expect.objectContaining({ sourceRevision: "revid:2805229", locator: "Antiserum Injector Fragment#Lead",
                    field: "It is dropped by enemies during Infested Salvage mission. Found in quantities of 7." }),
                expect.objectContaining({ sourceRevision: "revid:2805229", locator: "Antiserum Injector Fragment#Farming_Locations",
                    field: expect.stringContaining("{{MissionTable|Oestrus}}") }),
                expect.objectContaining({ sourceRevision: "revid:2835364", locator: "Eris#Lead",
                    field: expect.stringContaining("Eris Junction]] on [[Pluto]]") }),
            ]),
        });
        expect(classifyRouteAvailability(fragments)).toBe("permanent");
        expect(isRouteFarmableNow(fragments)).toBe(true);
    });

    it("keeps the Trembera Essence payout historical, not an upcoming Pyrus rotation", () => {
        const trembera = exactRoute("items:/Lotus/Types/Items/RelayRebuild/PhaseThreeEarthEssence", "data:events/pyrus-project");
        expect(trembera).toMatchObject({ sourceKind: "event", context: { isEvent: true }, availability: "retired",
            chance: { kind: "unknown" }, evidence: expect.arrayContaining([
                expect.objectContaining({ sourceRevision: "revid:2660288", locator: "The Pyrus Project#Lead",
                    field: expect.stringContaining("active until September 13th, 2018 on PC") }),
            ]),
        });
        expect(classifyRouteAvailability(trembera)).toBe("retired");
    });

    it("does not turn the non-replayable Syrtis quest stage into a permanent Proof Fragment farm", () => {
        const proof = exactRoute("items:/Lotus/Types/Items/MiscItems/Beacon", "data:quest/the-limbo-theorem");
        expect(proof).toMatchObject({ sourceKind: "quest", availability: "unknown", chance: { kind: "unknown", reasonCode: "not-published" },
            quantityMin: null, quantityMax: null, repeatability: "repeatable", prerequisitesDisposition: "partially-known",
            context: { locationLabel: "Syrtis, Mars", gameMode: "Archwing Interception",
                availabilityWindow: expect.stringMatching(/before completing The Limbo Theorem/i) },
            prerequisites: expect.arrayContaining([
                expect.objectContaining({ id: PR.SYSTEM_ARCHWING_OWNED }), expect.objectContaining({ id: PR.JUNCTION_JUPITER_EUROPA }),
            ]),
            evidence: expect.arrayContaining([
                expect.objectContaining({ sourceRevision: "revid:2738648", locator: "The Limbo Theorem#Nonsense:_Syrtis,_Mars",
                    field: expect.stringContaining("repeat the mission until the quest is complete") }),
            ]),
        });
        expect(classifyRouteAvailability(proof)).toBe("unknown");
        expect(isRouteFarmableNow(proof)).toBe(false);
    });

    it("retains Brysko's one-time Tau inbox blueprint rather than a repeatable quest method", () => {
        const brysko = exactRoute("items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoBlueprint", "data:quest/tau");
        expect(brysko).toMatchObject({ sourceKind: "quest", context: { stageLabel: "Quest completion inbox" },
            repeatability: "one-time", chance: { kind: "known", value: 1, semantics: "guaranteed" }, quantityMin: 1, quantityMax: 1,
            evidence: expect.arrayContaining([
                expect.objectContaining({ source: "official", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/45-0-0",
                    locator: "Update 45: Tau#Inbox Message Rewards", field: expect.stringContaining("Brysko’s Blueprint") }),
                expect.objectContaining({ sourceRevision: "revid:2836974", locator: "Tau (Quest)#Conclusion" }),
            ]),
        });
        expect(isRouteFarmableNow(brysko)).toBe(false);
        const afterTau = buildCatalogSharedRequirementPlan({
            goals: [{ id: "g", type: "item", catalogId: brysko.rewardItemId, qty: 1, isActive: true }],
            inventory: {},
            completedPrereqs: { [PR.TAU_PROLOGUE_ERIS_MORTEM]: true, [PR.TAU_QUEST]: true },
            spoilerProtection: false,
        }).goals[0]!.root;
        expect(afterTau.sources.some(s => s.sourceId === "data:quest/tau" && s.state === "available")).toBe(false);
    });

    it("keeps the exact Hunhow Trinket blueprint exchange separate from mission rewards", () => {
        const trinket = exactRoute("items:/Lotus/Types/Recipes/HunhowTrinketBlueprint", "data:vendor/uranus-proxima/hunhow");
        expect(trinket).toMatchObject({ sourceKind: "vendor", availability: "available",
            prerequisites: [{ kind: "quest", id: PR.JADE_SHADOWS_CONSTELLATIONS }],
            evidence: expect.arrayContaining([
                expect.objectContaining({ sourceRevision: "revid:2790746", locator: "Hunhow's Trinket#Acquisition" }),
            ]),
        });
        expect(trinket.costs).toHaveLength(2);
        expect(trinket.costs).toEqual(expect.arrayContaining([
            { currencyId: "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/AshFavor", amount: 12 },
            { currencyId: "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/GarudaFavor", amount: 12 },
        ]));
    });

    it("does not claim immediate access to the weekly Fables & Frontiers blueprint after The Hex alone", () => {
        const surge = exactRoute("items:/Lotus/Types/Recipes/Components/SurgeEximusBallBlueprint", "data:activity/fables-frontiers/weekly-exterminate");
        expect(surge).toMatchObject({ sourceKind: "mission", repeatability: "weekly", prerequisitesDisposition: "partially-known",
            context: { stageLabel: "Oops! All Eximus!", gameMode: "Exterminate" },
            prerequisites: expect.arrayContaining([
                expect.objectContaining({ id: PR.THE_HEX_FINALE }), expect.objectContaining({ id: PR.SYNDICATE_HEX_RANK5 }),
            ]),
            evidence: expect.arrayContaining([
                expect.objectContaining({ sourceRevision: "revid:2825539", locator: "Fables & Frontiers#Rewards",
                    field: expect.stringContaining('Completion of the "Oops! All Eximus!" mission awards a blueprint') }),
                expect.objectContaining({ sourceRevision: "revid:2825539", locator: "Fables & Frontiers#Oops!_All_Eximus!",
                    field: expect.stringContaining("[[Reset|once per week]]") }),
                expect.objectContaining({ source: "official", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/43-5-0",
                    field: expect.stringContaining("Reach Chemistry Rank 5 (Close) with Amir") }),
            ]),
        });
        expect(surge.context.availabilityWindow).toMatch(/Close with Amir.*(?:six|6) campaign sessions.*once per week/i);
        expect(classifyRouteAvailability(surge)).toBe("rotational");
        expect(isRouteFarmableNow(surge)).toBe(false);
    });
});
